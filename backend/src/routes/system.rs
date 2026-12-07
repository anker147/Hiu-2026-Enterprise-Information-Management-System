//! 运维：演示数据重置。
//! 契约：docs/openapi.yaml → tag「运维」
//!
//! 重置会清空业务表并重新灌种子，但必须保住调用者的登录态与习惯：
//! 口令、`must_change_pwd`、个人偏好、当前会话都要在重置后原样回填，
//! 否则 admin 点一下"重置演示数据"就把自己踢出系统了。

use crate::{
    audit, auth,
    auth::{CurrentUser, COOKIE_NAME},
    common::need,
    error::{ApiError, ApiResult},
    state::AppState,
    util,
};
use axum::{
    extract::{Extension, State},
    http::{HeaderMap, StatusCode},
};
use axum_extra::extract::cookie::CookieJar;

/// POST /api/v1/system/reset-demo
pub async fn reset_demo(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    headers: HeaderMap,
    jar: CookieJar,
) -> ApiResult<StatusCode> {
    need(&user, "accounts.manage")?;

    // 生产演示可以一键关掉这个入口（契约允许返回 404）
    if std::env::var("EIMS_DISABLE_RESET").is_ok() {
        return Err(ApiError::not_found("该环境已禁用重置功能"));
    }

    let mut conn = state.pool.get()?;

    // ---- 先备份调用者身份相关的数据 ----
    let username = user.username.clone();
    let (password_hash, must_change): (Option<String>, i64) = conn.query_row(
        "SELECT password_hash, must_change_pwd FROM employees WHERE id = ?1",
        [user.id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let prefs: Option<String> = conn
        .query_row(
            "SELECT data_json FROM preferences WHERE employee_id = ?1",
            [user.id],
            |r| r.get(0),
        )
        .ok();
    let token = jar.get(COOKIE_NAME).map(|c| c.value().to_string());
    let ip = audit::client_ip(&headers);
    let ua = headers
        .get(axum::http::header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    // ---- 清空并重灌 ----
    crate::seed::reset(&mut conn)?;
    crate::seed::ensure(&mut conn)?;

    // ---- 回填口令与偏好 ----
    let new_id: Option<i64> = conn
        .query_row(
            "SELECT id FROM employees WHERE username = ?1 COLLATE NOCASE",
            [&username],
            |r| r.get(0),
        )
        .ok();
    let Some(new_id) = new_id else {
        return Err(ApiError::internal("重置后未能恢复当前账号"));
    };

    conn.execute(
        "UPDATE employees SET password_hash = ?1, must_change_pwd = ?2 WHERE id = ?3",
        rusqlite::params![password_hash, must_change, new_id],
    )?;
    if let Some(json) = prefs {
        conn.execute(
            "INSERT INTO preferences (employee_id, data_json, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(employee_id) DO UPDATE SET data_json = ?2, updated_at = ?3",
            rusqlite::params![new_id, json, util::now_ts()],
        )?;
    }

    // ---- 恢复当前会话，避免重置后立刻 401 ----
    if let Some(token) = token {
        let expires = (util::now() + chrono::Duration::hours(auth::SESSION_HOURS))
            .format("%Y-%m-%d %H:%M")
            .to_string();
        conn.execute(
            "INSERT OR REPLACE INTO sessions (token_hash, employee_id, created_at, expires_at, ip, user_agent)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            rusqlite::params![
                auth::token_digest(&token),
                new_id,
                util::now_ts(),
                expires,
                ip,
                ua
            ],
        )?;
    }

    audit::write(
        &conn,
        "system",
        Some(new_id),
        &user.name,
        "重置演示数据（保留当前账号口令与偏好）",
        ip.as_deref(),
    );

    Ok(StatusCode::NO_CONTENT)
}
