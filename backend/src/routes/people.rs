//! 人员档案与账号。
//! 契约：docs/openapi.yaml → tag「人员」
//!
//! 安全要点：
//! - 列表与详情**永不返回口令**；手机号在无 `people.manage` 时脱敏。
//! - `state=离职` 是软删除：保留档案与历史，同时账号置停用并吊销全部会话。
//! - 修改部门 / 岗位 / 角色 / 在职状态必须写一条 history，前端的员工详情抽屉依赖它。

use crate::{
    audit, auth,
    auth::CurrentUser,
    common::{
        load_employee, map_employee, need, param, param_i64, push_history, EmployeeDto, Paging,
        EMP_COLS, EMP_FROM,
    },
    error::{ApiError, ApiResult},
    perm::Scope,
    state::AppState,
    util,
};
use axum::{
    extract::{Extension, Multipart, Path, Query, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use std::path::PathBuf;

const ROLES: [&str; 7] = ["admin", "gm", "manager", "hr", "finance", "dev", "teacher"];
const STATES: [&str; 3] = ["在职", "试用期", "离职"];
const MAX_AVATAR_BYTES: usize = 512 * 1024;

// ---------------------------------------------------------------------------
// 列表
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    pub keyword: Option<String>,
    pub dept_id: Option<String>,
    pub role: Option<String>,
    pub state: Option<String>,
    pub page: Option<String>,
    pub page_size: Option<String>,
}

const FILTER: &str = "WHERE (?1 IS NULL OR e.dept_id = ?1)
       AND (?2 IS NULL OR e.role = ?2)
       AND (?3 IS NULL OR e.state = ?3)
       AND (?4 IS NULL OR e.name LIKE ?4
            OR printf('%04d', e.id) LIKE ?4
            OR COALESCE(e.phone, '') LIKE ?4
            OR e.position LIKE ?4
            OR COALESCE(e.username, '') LIKE ?4)";

/// GET /api/v1/employees
pub async fn list(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<ListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let scope = need(&user, "people.view")?;
    let paging = Paging::new(q.page.as_deref(), q.page_size.as_deref());
    let conn = state.pool.get()?;

    let keyword = param(q.keyword.as_deref()).map(|k| format!("%{k}%"));
    let role = param(q.role.as_deref());
    let emp_state = param(q.state.as_deref());
    if let Some(r) = &role {
        if !ROLES.contains(&r.as_str()) {
            return Err(ApiError::bad_request("VALIDATION_ERROR", "角色取值不合法"));
        }
    }
    if let Some(s) = &emp_state {
        if !STATES.contains(&s.as_str()) {
            return Err(ApiError::bad_request("VALIDATION_ERROR", "在职状态取值不合法"));
        }
    }

    // manager 强制收敛到本部门；没有部门的 manager 用 -1 兜底（结果为空）
    let dept_filter = match scope {
        Scope::Dept => Some(user.dept_id.unwrap_or(-1)),
        _ => param_i64(q.dept_id.as_deref()),
    };

    let total: i64 = conn.query_row(
        &format!("SELECT COUNT(*) {EMP_FROM} {FILTER}"),
        rusqlite::params![dept_filter, role, emp_state, keyword],
        |r| r.get(0),
    )?;

    let mut stmt = conn.prepare(&format!(
        "SELECT {EMP_COLS} {EMP_FROM} {FILTER} ORDER BY e.id LIMIT ?5 OFFSET ?6"
    ))?;
    let mut items: Vec<EmployeeDto> = stmt
        .query_map(
            rusqlite::params![dept_filter, role, emp_state, keyword, paging.limit(), paging.offset()],
            map_employee,
        )?
        .collect::<Result<Vec<_>, _>>()?;

    let can_manage = crate::common::has(&user, "people.manage");
    if !can_manage {
        for e in &mut items {
            e.mask_phone();
        }
    }

    Ok(Json(serde_json::json!({ "total": total, "items": items })))
}

// ---------------------------------------------------------------------------
// 详情
// ---------------------------------------------------------------------------

fn visible(user: &CurrentUser, scope: Scope, emp: &EmployeeDto) -> bool {
    match scope {
        Scope::All => true,
        Scope::Dept => user.dept_id.is_some() && user.dept_id == emp.dept_id,
        Scope::Mine => emp.id == user.id,
    }
}

/// GET /api/v1/employees/{id}
pub async fn get(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
) -> ApiResult<Json<EmployeeDto>> {
    let conn = state.pool.get()?;
    let mut emp = load_employee(&conn, id)?;
    // 本人档案不受 people.view 限制：dev / teacher 没有人员查看权限，
    // 但个人中心仍需读取自己的头像、手机号、入职日期等资料。
    if emp.id != user.id {
        let scope = need(&user, "people.view")?;
        if !visible(&user, scope, &emp) {
            return Err(ApiError::forbidden("OUT_OF_SCOPE", "无权查看该员工档案"));
        }
        if !crate::common::has(&user, "people.manage") {
            emp.mask_phone();
        }
    }
    Ok(Json(emp))
}

// ---------------------------------------------------------------------------
// 新建 / 更新
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct EmployeeCreate {
    pub name: String,
    pub dept_id: i64,
    pub role: String,
    pub hired: String,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub position: Option<String>,
    pub state: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub must_change_pwd: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct EmployeeUpdate {
    pub name: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub dept_id: Option<i64>,
    pub position: Option<String>,
    pub role: Option<String>,
    pub state: Option<String>,
    pub hired: Option<String>,
}

fn valid_date(s: &str) -> bool {
    util::parse_date(s).is_some()
}

fn dept_exists(conn: &crate::db::Conn, id: i64) -> ApiResult<String> {
    conn.query_row("SELECT name FROM departments WHERE id = ?1", [id], |r| r.get(0))
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                ApiError::bad_request("VALIDATION_ERROR", "所选部门不存在")
            }
            other => other.into(),
        })
}

/// POST /api/v1/employees
pub async fn create(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Json(body): Json<EmployeeCreate>,
) -> ApiResult<(StatusCode, Json<EmployeeDto>)> {
    need(&user, "people.manage")?;

    let name = body.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 32 {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "姓名需为 1–32 个字符"));
    }
    if !ROLES.contains(&body.role.as_str()) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "角色取值不合法"));
    }
    let emp_state = body.state.as_deref().unwrap_or("在职");
    if !STATES.contains(&emp_state) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "在职状态取值不合法"));
    }
    if !valid_date(&body.hired) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "入职日期格式应为 YYYY-MM-DD"));
    }
    let dept_name = dept_exists(&state.pool.get()?, body.dept_id)?;

    let username = param(body.username.as_deref());
    let password = param(body.password.as_deref());
    if username.is_some() && password.is_none() {
        return Err(ApiError::bad_request(
            "VALIDATION_ERROR",
            "创建登录账号时必须同时设置初始密码",
        ));
    }
    if let Some(pw) = &password {
        if pw.chars().count() < 8 {
            return Err(ApiError::bad_request("VALIDATION_ERROR", "初始密码至少 8 位"));
        }
    }

    let conn = state.pool.get()?;
    if let Some(u) = &username {
        let dup: i64 = conn.query_row(
            "SELECT COUNT(*) FROM employees WHERE username = ?1 COLLATE NOCASE",
            [u],
            |r| r.get(0),
        )?;
        if dup > 0 {
            return Err(ApiError::conflict("USERNAME_TAKEN", "该登录账号已被占用"));
        }
    }

    let hash = match &password {
        Some(pw) => Some(
            auth::hash_password(pw)
                .map_err(|e| ApiError::internal(format!("口令摘要失败: {e}")))?,
        ),
        None => None,
    };
    let now = util::now_ts();
    // 账号状态与在职状态联动：新建即离职的档案不保留可登录账号
    let account_state = if emp_state == "离职" { "disabled" } else { "enabled" };

    conn.execute(
        "INSERT INTO employees
           (name, role, role_label, dept_id, position, state, hired, username, phone, email,
            account_state, must_change_pwd, password_hash, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14)",
        rusqlite::params![
            name,
            body.role,
            crate::perm::role_label(&body.role),
            body.dept_id,
            body.position.as_deref().unwrap_or("").trim(),
            emp_state,
            body.hired,
            username,
            param(body.phone.as_deref()),
            param(body.email.as_deref()),
            account_state,
            body.must_change_pwd.unwrap_or(true) as i64,
            hash,
            now
        ],
    )?;
    let id = conn.last_insert_rowid();

    push_history(
        &conn,
        id,
        &format!(
            "入职 {} · {dept_name}{}",
            util::today(),
            body.position
                .as_deref()
                .filter(|p| !p.trim().is_empty())
                .map(|p| format!(" · {}", p.trim()))
                .unwrap_or_default()
        ),
    )?;

    audit::write(
        &conn,
        "org",
        Some(user.id),
        &user.name,
        &format!("新增员工「{name}」"),
        None,
    );

    Ok((StatusCode::CREATED, Json(load_employee(&conn, id)?)))
}

/// PUT /api/v1/employees/{id}
pub async fn update(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
    Json(body): Json<EmployeeUpdate>,
) -> ApiResult<Json<EmployeeDto>> {
    need(&user, "people.manage")?;
    let conn = state.pool.get()?;
    let before = load_employee(&conn, id)?;

    let name = match &body.name {
        Some(n) => {
            let n = n.trim().to_string();
            if n.is_empty() || n.chars().count() > 32 {
                return Err(ApiError::bad_request("VALIDATION_ERROR", "姓名需为 1–32 个字符"));
            }
            n
        }
        None => before.name.clone(),
    };
    let role = body.role.clone().unwrap_or(before.role.clone());
    if !ROLES.contains(&role.as_str()) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "角色取值不合法"));
    }
    let emp_state = body.state.clone().unwrap_or(before.state.clone());
    if !STATES.contains(&emp_state.as_str()) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "在职状态取值不合法"));
    }
    let hired = body.hired.clone().unwrap_or(before.hired.clone());
    if !valid_date(&hired) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "入职日期格式应为 YYYY-MM-DD"));
    }

    let dept_id = body.dept_id.or(before.dept_id);
    let dept_name = match dept_id {
        Some(d) => dept_exists(&conn, d)?,
        None => String::new(),
    };

    let position = body
        .position
        .as_deref()
        .map(str::trim)
        .map(|s| s.to_string())
        .unwrap_or_else(|| before.position.clone());

    let account_state = if emp_state == "离职" {
        "disabled"
    } else {
        before.account_state.as_str()
    };
    conn.execute(
        "UPDATE employees SET name = ?1, role = ?2, role_label = ?3, dept_id = ?4, position = ?5,
                state = ?6, hired = ?7, phone = ?8, email = ?9, account_state = ?10, updated_at = ?11
          WHERE id = ?12",
        rusqlite::params![
            name,
            role,
            crate::perm::role_label(&role),
            dept_id,
            position,
            emp_state,
            hired,
            body.phone.as_deref().map(str::trim).map(|s| s.to_string()).or(before.phone.clone()),
            body.email.as_deref().map(str::trim).map(|s| s.to_string()).or(before.email.clone()),
            account_state,
            util::now_ts(),
            id
        ],
    )?;

    // ---- history：只记录真正发生变化的维度 ----
    let mut notes: Vec<String> = Vec::new();
    if before.dept != dept_name {
        notes.push(format!("部门由 {} 调整为 {dept_name}", if before.dept.is_empty() { "—" } else { &before.dept }));
    }
    if before.position != position {
        notes.push(format!("岗位由 {} 调整为 {position}", if before.position.is_empty() { "—" } else { &before.position }));
    }
    if before.role != role {
        notes.push(format!("角色调整为 {}", crate::perm::role_label(&role)));
    }
    if before.state != emp_state {
        notes.push(if emp_state == "离职" {
            "办理离职".to_string()
        } else {
            format!("状态调整为 {emp_state}")
        });
    }
    for n in notes {
        push_history(&conn, id, &n)?;
    }

    let mut emp = load_employee(&conn, id)?;
    if !crate::common::has(&user, "people.manage") {
        emp.mask_phone();
    }

    if emp_state == "离职" && before.state != "离职" {
        conn.execute(
            "UPDATE employees SET dismissed_at = ?1 WHERE id = ?2 AND dismissed_at IS NULL",
            rusqlite::params![util::now_ts(), id],
        )?;
        auth::revoke_all_sessions(&conn, id)?;
    }

    audit::write(
        &conn,
        "org",
        Some(user.id),
        &user.name,
        &format!("更新员工档案「{name}」"),
        None,
    );

    Ok(Json(emp))
}

// ---------------------------------------------------------------------------
// 离职 / 账号 / 头像
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct DismissInput {
    pub note: Option<String>,
}

/// POST /api/v1/employees/{id}/dismiss
pub async fn dismiss(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
    Json(body): Json<DismissInput>,
) -> ApiResult<Json<EmployeeDto>> {
    need(&user, "people.dismiss")?;
    let conn = state.pool.get()?;
    let before = load_employee(&conn, id)?;
    if before.state == "离职" {
        return Err(ApiError::conflict("ALREADY_DISMISSED", "该员工已处于离职状态"));
    }

    let note = body.note.as_deref().map(str::trim).filter(|s| !s.is_empty());
    conn.execute(
        "UPDATE employees
            SET state = '离职', account_state = 'disabled', dismissed_at = ?1, dismiss_note = ?2,
                updated_at = ?1
          WHERE id = ?3",
        rusqlite::params![util::now_ts(), note, id],
    )?;
    auth::revoke_all_sessions(&conn, id)?;
    push_history(
        &conn,
        id,
        &match note {
            Some(n) => format!("办理离职：{n}"),
            None => "办理离职".to_string(),
        },
    )?;

    audit::write(
        &conn,
        "org",
        Some(user.id),
        &user.name,
        &format!("办理员工「{}」离职", before.name),
        None,
    );

    Ok(Json(load_employee(&conn, id)?))
}

#[derive(Debug, Deserialize)]
pub struct AccountInput {
    pub role: Option<String>,
    pub account_state: Option<String>,
}

/// PATCH /api/v1/employees/{id}/account
pub async fn account(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
    Json(body): Json<AccountInput>,
) -> ApiResult<Json<EmployeeDto>> {
    need(&user, "accounts.manage")?;
    if body.role.is_none() && body.account_state.is_none() {
        return Err(ApiError::bad_request(
            "VALIDATION_ERROR",
            "至少需要提供 role 或 account_state",
        ));
    }
    let conn = state.pool.get()?;
    let before = load_employee(&conn, id)?;

    let role = body.role.clone().unwrap_or(before.role.clone());
    if !ROLES.contains(&role.as_str()) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "角色取值不合法"));
    }
    let account_state = body
        .account_state
        .clone()
        .unwrap_or(before.account_state.clone());
    if !["enabled", "disabled"].contains(&account_state.as_str()) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "账号状态取值不合法"));
    }

    // 不能把自己停用或降级，否则会把自己锁在门外
    if id == user.id {
        if account_state == "disabled" {
            return Err(ApiError::conflict("CANNOT_MODIFY_SELF", "不能停用自己的账号"));
        }
        if role != before.role {
            return Err(ApiError::conflict("CANNOT_MODIFY_SELF", "不能修改自己的角色"));
        }
    }

    conn.execute(
        "UPDATE employees SET role = ?1, role_label = ?2, account_state = ?3, updated_at = ?4
          WHERE id = ?5",
        rusqlite::params![
            role,
            crate::perm::role_label(&role),
            account_state,
            util::now_ts(),
            id
        ],
    )?;

    if role != before.role {
        push_history(
            &conn,
            id,
            &format!("角色调整为 {}", crate::perm::role_label(&role)),
        )?;
    }
    if before.account_state != account_state {
        push_history(
            &conn,
            id,
            if account_state == "disabled" { "停用账号" } else { "启用账号" },
        )?;
    }
    if account_state == "disabled" {
        // 停用必须立即生效：下一次请求就该被踢下线
        auth::revoke_all_sessions(&conn, id)?;
    }

    audit::write(
        &conn,
        "system",
        Some(user.id),
        &user.name,
        &format!(
            "调整账号「{}」：角色 {} → {}，状态 {} → {}",
            before.name, before.role, role, before.account_state, account_state
        ),
        None,
    );

    Ok(Json(load_employee(&conn, id)?))
}

/// 校验图片魔数，返回扩展名；不信任客户端声明的 Content-Type
fn sniff_image(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some("jpg");
    }
    if bytes.len() >= 8 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" {
        return Some("png");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("webp");
    }
    None
}

/// PUT /api/v1/employees/{id}/avatar
pub async fn avatar(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
    mut multipart: Multipart,
) -> ApiResult<Json<serde_json::Value>> {
    // 本人可改自己的头像（dev / teacher 也需要）；改他人头像仍要求 people.manage。
    if id != user.id {
        need(&user, "people.manage")?;
    }
    let conn = state.pool.get()?;
    let before = load_employee(&conn, id)?;

    let mut payload: Option<(Vec<u8>, String)> = None;
    while let Some(field) = multipart.next_field().await.map_err(multipart_error)? {
        if field.name() != Some("file") {
            continue;
        }
        let filename = field.file_name().unwrap_or("avatar").to_string();
        let bytes = field.bytes().await.map_err(multipart_error)?.to_vec();
        payload = Some((bytes, filename));
        break;
    }

    // 传空文件 = 移除头像
    let avatar_url = match payload {
        Some((bytes, filename)) if !bytes.is_empty() => {
            if bytes.len() > MAX_AVATAR_BYTES {
                return Err(ApiError::bad_request(
                    "FILE_TOO_LARGE",
                    "头像不得超过 512KB",
                ));
            }
            let ext = sniff_image(&bytes).ok_or_else(|| {
                ApiError::bad_request("UNSUPPORTED_TYPE", "头像仅支持 JPG / PNG / WebP")
            })?;
            if filename.contains('/') || filename.contains('\\') {
                return Err(ApiError::bad_request("INVALID_FILENAME", "文件名不合法"));
            }
            let _ = std::fs::create_dir_all(crate::db::avatar_dir());
            let stored = format!("{}.{ext}", uuid::Uuid::new_v4());
            let path = crate::db::avatar_dir().join(&stored);
            std::fs::write(&path, &bytes)
                .map_err(|e| ApiError::internal(format!("头像落盘失败: {e}")))?;

            let url = format!("/api/v1/avatars/{stored}");
            conn.execute(
                "UPDATE employees SET avatar = ?1, updated_at = ?2 WHERE id = ?3",
                rusqlite::params![url, util::now_ts(), id],
            )?;
            remove_avatar_file(&before.avatar);
            push_history(&conn, id, "更新头像")?;
            Some(url)
        }
        _ => {
            conn.execute(
                "UPDATE employees SET avatar = NULL, updated_at = ?1 WHERE id = ?2",
                rusqlite::params![util::now_ts(), id],
            )?;
            remove_avatar_file(&before.avatar);
            push_history(&conn, id, "移除头像")?;
            None
        }
    };

    audit::write(
        &conn,
        "org",
        Some(user.id),
        &user.name,
        &format!("更新员工「{}」头像", before.name),
        None,
    );

    Ok(Json(serde_json::json!({ "avatar": avatar_url })))
}

fn remove_avatar_file(avatar: &Option<String>) {
    if let Some(url) = avatar {
        if let Some(name) = url.rsplit('/').next() {
            if name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-') {
                let _ = std::fs::remove_file(crate::db::avatar_dir().join(name));
            }
        }
    }
}

/// GET /api/v1/avatars/{name} —— `<img src>` 携带同源 Cookie，仍走会话校验
pub async fn avatar_file(
    Path(name): Path<String>,
    Extension(_user): Extension<CurrentUser>,
) -> ApiResult<Response> {
    if name.is_empty()
        || name.contains("..")
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
    {
        return Err(ApiError::not_found("头像不存在"));
    }
    let path: PathBuf = crate::db::avatar_dir().join(&name);
    let bytes = std::fs::read(&path).map_err(|_| ApiError::not_found("头像不存在"))?;
    let mime = match name.rsplit('.').next() {
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        _ => "image/jpeg",
    };
    Ok((
        [(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, "private, max-age=3600")],
        bytes,
    )
        .into_response())
}

fn multipart_error(e: axum::extract::multipart::MultipartError) -> ApiError {
    ApiError::bad_request("INVALID_MULTIPART", format!("表单解析失败：{e}"))
}
