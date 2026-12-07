//! 审计日志：只读。
//! 契约：docs/openapi.yaml → tag「审计」
//!
//! 这里**只有 GET**。所有留痕由业务接口内部调用 `audit::write` 落库，
//! 不提供任何写入接口，前端 `stores/logs.js` 的 `write()` 接 API 后必须删掉。

use crate::{
    auth::CurrentUser,
    common::{need, param, Paging},
    error::{ApiError, ApiResult},
    state::AppState,
};
use axum::{
    extract::{Extension, Query, State},
    Json,
};
use serde::Deserialize;

const DOMAINS: [&str; 5] = ["auth", "org", "task", "approval", "system"];

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    pub domain: Option<String>,
    pub keyword: Option<String>,
    pub page: Option<String>,
    pub page_size: Option<String>,
}

/// GET /api/v1/logs
pub async fn list(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<ListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    need(&user, "logs.view")?;
    let paging = Paging::new(q.page.as_deref(), q.page_size.as_deref());
    let domain = param(q.domain.as_deref());
    if let Some(d) = &domain {
        if !DOMAINS.contains(&d.as_str()) {
            return Err(ApiError::bad_request("VALIDATION_ERROR", "日志域取值不合法"));
        }
    }
    let keyword = param(q.keyword.as_deref()).map(|k| format!("%{k}%"));

    let conn = state.pool.get()?;
    let total: i64 = conn.query_row(
        "SELECT COUNT(*) FROM logs
          WHERE (?1 IS NULL OR domain = ?1)
            AND (?2 IS NULL OR actor LIKE ?2 OR text LIKE ?2 OR COALESCE(ip, '') LIKE ?2)",
        rusqlite::params![domain, keyword],
        |r| r.get(0),
    )?;

    let mut stmt = conn.prepare(
        "SELECT id, domain, actor, text, COALESCE(ip, ''), at FROM logs
          WHERE (?1 IS NULL OR domain = ?1)
            AND (?2 IS NULL OR actor LIKE ?2 OR text LIKE ?2 OR COALESCE(ip, '') LIKE ?2)
          ORDER BY at DESC, id DESC
          LIMIT ?3 OFFSET ?4",
    )?;
    let items: Vec<serde_json::Value> = stmt
        .query_map(
            rusqlite::params![domain, keyword, paging.limit(), paging.offset()],
            |r| {
                Ok(serde_json::json!({
                    "id": r.get::<_, i64>(0)?,
                    "domain": r.get::<_, String>(1)?,
                    "actor": r.get::<_, String>(2)?,
                    "text": r.get::<_, String>(3)?,
                    "ip": r.get::<_, String>(4)?,
                    "at": r.get::<_, String>(5)?,
                }))
            },
        )?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(Json(serde_json::json!({ "total": total, "items": items })))
}
