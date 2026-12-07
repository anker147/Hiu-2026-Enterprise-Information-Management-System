//! 认证接口：登录 / 登出 / 取当前用户 / 改密。
//! 契约：docs/openapi.yaml → tag「认证」

use crate::{
    audit, auth,
    auth::CurrentUser,
    error::{ApiError, ApiResult},
    state::AppState,
    util,
};
use axum::{
    extract::{Extension, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use serde::{Deserialize, Serialize};

const MAX_FAILS: i64 = 5;
const LOCK_MINUTES: i64 = 10;

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub username: String,
    pub password: String,
    #[serde(default)]
    pub remember: bool,
}

#[derive(Debug, Serialize)]
pub struct LoginResponse {
    pub user: auth::UserDto,
    pub must_change_pwd: bool,
}

#[derive(Debug, Deserialize)]
pub struct ChangePasswordRequest {
    pub old_password: String,
    pub new_password: String,
}

fn session_cookie(token: String, remember: bool) -> Cookie<'static> {
    let mut c = Cookie::build((auth::COOKIE_NAME, token))
        .path("/")
        .http_only(true)
        .same_site(SameSite::Lax);
    if remember {
        c = c.max_age(cookie::time::Duration::hours(auth::SESSION_HOURS));
    }
    c.build()
}

/// POST /api/v1/auth/login
pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    jar: CookieJar,
    Json(body): Json<LoginRequest>,
) -> ApiResult<impl IntoResponse> {
    let username = body.username.trim().to_string();
    if username.is_empty() || body.password.is_empty() {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "请输入账号和密码"));
    }

    let ip = audit::client_ip(&headers);
    let conn = state.pool.get()?;

    // ① 锁定检查（连续 5 次失败锁 10 分钟）
    let attempt: Option<(i64, Option<String>)> = conn
        .query_row(
            "SELECT fails, locked_until FROM login_attempts WHERE username = ?1",
            [&username],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .ok();

    if let Some((_, Some(until))) = &attempt {
        if until.as_str() > util::now_ts().as_str() {
            let remain = util::parse_ts(until)
                .map(|t| (t - util::now()).num_seconds().max(1))
                .unwrap_or(LOCK_MINUTES * 60) as u64;
            audit::write(
                &conn,
                "auth",
                None,
                &username,
                "登录被拒：账号处于锁定期",
                ip.as_deref(),
            );
            return Err(ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "LOGIN_LOCKED",
                format!("连续输错次数过多，请 {remain} 秒后再试"),
            )
            .with_details(serde_json::json!({ "retry_after": remain }))
            .with_retry_after(remain));
        }
    }

    // ② 取账号
    type Row = (i64, String, String, Option<String>, String, String, i64, Option<i64>, String);
    let found: Result<Row, rusqlite::Error> = conn.query_row(
        "SELECT e.id, e.name, e.role, e.password_hash, e.account_state, e.state, e.must_change_pwd,
                e.dept_id, COALESCE(d.name, '')
           FROM employees e
           LEFT JOIN departments d ON d.id = e.dept_id
          WHERE e.username = ?1 COLLATE NOCASE",
        [&username],
        |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
                r.get(7)?,
                r.get(8)?,
            ))
        },
    );

    let (id, name, role, hash, account_state, emp_state, must_change, _dept_id, _dept_name) =
        match found {
            Ok(v) => v,
            Err(rusqlite::Error::QueryReturnedNoRows) => {
                bump_failure(&conn, &username);
                audit::write(&conn, "auth", None, &username, "登录失败：账号不存在", ip.as_deref());
                return Err(ApiError::new(
                    StatusCode::UNAUTHORIZED,
                    "INVALID_CREDENTIALS",
                    "账号或密码错误",
                ));
            }
            Err(e) => return Err(e.into()),
        };

    // ③ 口令校验（Argon2id）
    let ok = hash
        .as_deref()
        .map(|h| auth::verify_password(&body.password, h))
        .unwrap_or(false);

    if !ok {
        bump_failure(&conn, &username);
        audit::write(&conn, "auth", Some(id), &name, "登录失败：口令错误", ip.as_deref());
        return Err(ApiError::new(
            StatusCode::UNAUTHORIZED,
            "INVALID_CREDENTIALS",
            "账号或密码错误",
        ));
    }

    // ④ 账号可用性：停用 / 离职必须与"密码错误"区分，避免用户反复试密码
    if account_state != "enabled" {
        audit::write(&conn, "auth", Some(id), &name, "登录被拒：账号已停用", ip.as_deref());
        return Err(ApiError::forbidden("ACCOUNT_DISABLED", "账号已被停用，请联系管理员"));
    }
    if emp_state == "离职" {
        audit::write(&conn, "auth", Some(id), &name, "登录被拒：员工已离职", ip.as_deref());
        return Err(ApiError::forbidden("EMPLOYEE_LEFT", "该员工已离职，账号不可用"));
    }

    // ⑤ 建会话
    let ua = headers.get(axum::http::header::USER_AGENT).and_then(|v| v.to_str().ok());
    let token = auth::create_session(&conn, id, body.remember, ip.as_deref(), ua)?;
    conn.execute("DELETE FROM login_attempts WHERE username = ?1", [&username])?;
    audit::write(&conn, "auth", Some(id), &name, "登录成功", ip.as_deref());

    let user = CurrentUser {
        id,
        name,
        role: role.clone(),
        dept_id: _dept_id,
        dept_name: _dept_name,
        username,
        must_change_pwd: must_change != 0,
    };
    let dto = user.load_dto(&conn)?;

    let jar = jar.add(session_cookie(token, body.remember));
    Ok((
        jar,
        Json(LoginResponse { must_change_pwd: must_change != 0, user: dto }),
    ))
}

/// 失败计数 + 触发锁定，best-effort
fn bump_failure(conn: &crate::db::Conn, username: &str) {
    let now = util::now();
    let current: i64 = conn
        .query_row(
            "SELECT fails FROM login_attempts WHERE username = ?1",
            [username],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let fails = current + 1;
    let locked_until = if fails >= MAX_FAILS {
        Some((now + chrono::Duration::minutes(LOCK_MINUTES)).format("%Y-%m-%d %H:%M").to_string())
    } else {
        None
    };
    let _ = conn.execute(
        "INSERT INTO login_attempts (username, fails, locked_until, updated_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(username) DO UPDATE SET fails = ?2, locked_until = ?3, updated_at = ?4",
        rusqlite::params![
            username,
            if locked_until.is_some() { 0 } else { fails }, // 锁定期把计数归零，解锁后重新累计
            locked_until,
            util::now_ts()
        ],
    );
}

/// POST /api/v1/auth/logout —— 幂等，重复调用仍 204
pub async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
    jar: CookieJar,
) -> ApiResult<impl IntoResponse> {
    if let Some(token) = jar.get(auth::COOKIE_NAME).map(|c| c.value().to_string()) {
        let conn = state.pool.get()?;
        if let Ok(user) = auth::resolve_session(&conn, &token) {
            audit::write(
                &conn,
                "auth",
                Some(user.id),
                &user.name,
                "登出",
                audit::client_ip(&headers).as_deref(),
            );
        }
        auth::revoke_session(&conn, &token)?;
    }
    let jar = jar.remove(Cookie::from(auth::COOKIE_NAME));
    Ok((jar, StatusCode::NO_CONTENT))
}

/// GET /api/v1/auth/me
pub async fn me(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
) -> ApiResult<Json<LoginResponse>> {
    let conn = state.pool.get()?;
    let dto = user.load_dto(&conn)?;
    Ok(Json(LoginResponse { must_change_pwd: user.must_change_pwd, user: dto }))
}

/// POST /api/v1/auth/password —— 成功后吊销该账号全部会话（含当前）
pub async fn change_password(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    headers: HeaderMap,
    jar: CookieJar,
    Json(body): Json<ChangePasswordRequest>,
) -> ApiResult<impl IntoResponse> {
    if body.new_password.chars().count() < 8 {
        return Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "WEAK_PASSWORD",
            "新密码至少 8 位",
        ));
    }
    if body.new_password == body.old_password {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "新密码不能与旧密码相同"));
    }

    let conn = state.pool.get()?;
    let hash: Option<String> = conn
        .query_row("SELECT password_hash FROM employees WHERE id = ?1", [user.id], |r| r.get(0))
        .map_err(|_| ApiError::unauthorized("登录状态已失效，请重新登录"))?;

    let ok = hash
        .as_deref()
        .map(|h| auth::verify_password(&body.old_password, h))
        .unwrap_or(false);
    if !ok {
        audit::write(
            &conn,
            "auth",
            Some(user.id),
            &user.name,
            "改密失败：旧密码错误",
            audit::client_ip(&headers).as_deref(),
        );
        return Err(ApiError::unauthorized("旧密码不正确"));
    }

    let new_hash = auth::hash_password(&body.new_password)
        .map_err(|e| ApiError::internal(format!("口令摘要失败: {e}")))?;
    conn.execute(
        "UPDATE employees SET password_hash = ?1, must_change_pwd = 0, pwd_changed_at = ?2, updated_at = ?2
          WHERE id = ?3",
        rusqlite::params![new_hash, util::now_ts(), user.id],
    )?;
    auth::revoke_all_sessions(&conn, user.id)?;

    audit::write(
        &conn,
        "auth",
        Some(user.id),
        &user.name,
        "修改本人密码，已吊销全部在线会话",
        audit::client_ip(&headers).as_deref(),
    );

    let jar = jar.remove(Cookie::from(auth::COOKIE_NAME));
    Ok((jar, StatusCode::NO_CONTENT))
}
