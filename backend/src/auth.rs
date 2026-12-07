//! 认证：Argon2id 口令、服务端会话、Cookie 中间件。
//!
//! 安全取舍：
//! - 会话 token 32 字节随机，库里只存 SHA-256 摘要 —— 即使 db 文件泄露也无法直接冒用 Cookie。
//! - Cookie 默认 `HttpOnly; SameSite=Lax; Path=/`；勾选"记住"才写 Max-Age，否则是会话 Cookie。
//! - 所有鉴权在服务端完成，前端 `lib/permissions.js` 只做展示裁剪（AGENTS.md 约定）。

use crate::{
    db::Conn,
    error::{ApiError, ApiResult},
    state::AppState,
    util,
};
use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use axum::{
    extract::{Request, State},
    middleware::Next,
    response::Response,
};
use axum_extra::extract::cookie::CookieJar;
use rand::RngCore;
use serde::Serialize;
use sha2::{Digest, Sha256};

pub const COOKIE_NAME: &str = "eims_sid";
/// 会话上限：记住登录 12 小时（契约值），普通会话 Cookie 关浏览器即失效，同样封顶 12 小时
pub const SESSION_HOURS: i64 = 12;

pub fn hash_password(pw: &str) -> Result<String, String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(pw.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| e.to_string())
}

pub fn verify_password(pw: &str, phc: &str) -> bool {
    match PasswordHash::new(phc) {
        Ok(parsed) => Argon2::default().verify_password(pw.as_bytes(), &parsed).is_ok(),
        Err(_) => false,
    }
}

pub fn new_token() -> String {
    let mut buf = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut buf);
    hex::encode(buf)
}

pub fn token_digest(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex::encode(hasher.finalize())
}

/// 契约里的 `User` 对象（登录 / me 返回）
#[derive(Debug, Clone, Serialize)]
pub struct UserDto {
    pub id: i64,
    pub name: String,
    pub role: String,
    pub role_label: String,
    pub dept_name: String,
    pub position: String,
    pub username: String,
    /// 头像 URL（可为空）。会话对象必须带上它：无 people.view 的角色（dev / teacher）
    /// 拉不到员工列表，个人中心与顶栏只能从 /auth/me 拿到自己的头像。
    pub avatar: Option<String>,
}

/// 请求级登录态：中间件从 Cookie 解出后塞进 extensions
#[derive(Debug, Clone)]
pub struct CurrentUser {
    pub id: i64,
    pub name: String,
    pub role: String,
    pub dept_id: Option<i64>,
    pub dept_name: String,
    pub username: String,
    pub must_change_pwd: bool,
}

impl CurrentUser {
    pub fn to_dto(&self) -> UserDto {
        UserDto {
            id: self.id,
            name: self.name.clone(),
            role: self.role.clone(),
            role_label: crate::perm::role_label(&self.role).to_string(),
            dept_name: self.dept_name.clone(),
            position: String::new(),
            username: self.username.clone(),
            avatar: None,
        }
    }

    /// 完整 User 需要 position / avatar，单独查一次；登录/me 都走这里
    pub fn load_dto(&self, conn: &Conn) -> ApiResult<UserDto> {
        let (position, avatar): (String, Option<String>) = conn
            .query_row(
                "SELECT COALESCE(position, ''), avatar FROM employees WHERE id = ?1",
                [self.id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap_or_default();
        Ok(UserDto { position, avatar, ..self.to_dto() })
    }
}

/// 用 token 换登录态；同时校验账号可用性（停用 / 离职立即失效）
pub fn resolve_session(conn: &Conn, token: &str) -> ApiResult<CurrentUser> {
    let digest = token_digest(token);
    let row = conn.query_row(
        "SELECT e.id, e.name, e.role, e.dept_id, COALESCE(d.name, ''), COALESCE(e.username, ''),
                e.must_change_pwd, e.account_state, e.state, s.expires_at
           FROM sessions s
           JOIN employees e ON e.id = s.employee_id
           LEFT JOIN departments d ON d.id = e.dept_id
          WHERE s.token_hash = ?1",
        [digest],
        |r| {
            Ok((
                CurrentUser {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    role: r.get(2)?,
                    dept_id: r.get(3)?,
                    dept_name: r.get(4)?,
                    username: r.get(5)?,
                    must_change_pwd: r.get::<_, i64>(6)? != 0,
                },
                r.get::<_, String>(7)?,
                r.get::<_, String>(8)?,
                r.get::<_, String>(9)?,
            ))
        },
    );

    let (user, account_state, emp_state, expires_at) = match row {
        Ok(v) => v,
        Err(rusqlite::Error::QueryReturnedNoRows) => {
            return Err(ApiError::unauthorized("登录状态已失效，请重新登录"))
        }
        Err(e) => return Err(e.into()),
    };

    // 定长时间戳可以直接字典序比较
    if expires_at <= util::now_ts() {
        let _ = conn.execute("DELETE FROM sessions WHERE token_hash = ?1", [token_digest(token)]);
        return Err(ApiError::unauthorized("登录状态已过期，请重新登录"));
    }
    if account_state != "enabled" {
        return Err(ApiError::new(
            axum::http::StatusCode::UNAUTHORIZED,
            "ACCOUNT_DISABLED",
            "账号已被停用，请联系管理员",
        ));
    }
    if emp_state == "离职" {
        return Err(ApiError::new(
            axum::http::StatusCode::UNAUTHORIZED,
            "EMPLOYEE_LEFT",
            "该员工已离职，账号不可用",
        ));
    }

    Ok(user)
}

/// 鉴权中间件：挂在除 `/auth/login` 外的所有 `/api/v1` 路由上
pub async fn require_auth(
    State(state): State<AppState>,
    mut req: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let jar = CookieJar::from_headers(req.headers());
    let token = jar
        .get(COOKIE_NAME)
        .map(|c| c.value().to_string())
        .ok_or_else(|| ApiError::unauthorized("请先登录"))?;

    let conn = state.pool.get()?;
    let user = resolve_session(&conn, &token)?;

    req.extensions_mut().insert(user);
    Ok(next.run(req).await)
}

/// 会话落库：返回明文 token（只在此刻存在，之后只剩摘要）
pub fn create_session(
    conn: &Conn,
    employee_id: i64,
    remember: bool,
    ip: Option<&str>,
    ua: Option<&str>,
) -> ApiResult<String> {
    let token = new_token();
    let now = util::now();
    let expires = now + chrono::Duration::hours(SESSION_HOURS);
    let _ = remember; // 两者有效期一致，仅 Cookie 的持久化方式不同

    conn.execute("DELETE FROM sessions WHERE employee_id = ?1 AND expires_at <= ?2", rusqlite::params![employee_id, util::now_ts()])?;
    conn.execute(
        "INSERT INTO sessions (token_hash, employee_id, created_at, expires_at, ip, user_agent)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        rusqlite::params![
            token_digest(&token),
            employee_id,
            now.format("%Y-%m-%d %H:%M").to_string(),
            expires.format("%Y-%m-%d %H:%M").to_string(),
            ip,
            ua
        ],
    )?;
    Ok(token)
}

pub fn revoke_session(conn: &Conn, token: &str) -> ApiResult<()> {
    conn.execute("DELETE FROM sessions WHERE token_hash = ?1", [token_digest(token)])?;
    Ok(())
}

pub fn revoke_all_sessions(conn: &Conn, employee_id: i64) -> ApiResult<()> {
    conn.execute("DELETE FROM sessions WHERE employee_id = ?1", [employee_id])?;
    Ok(())
}
