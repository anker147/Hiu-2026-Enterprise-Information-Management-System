//! 公告：发布 / 撤回 / 置顶 / 已读。
//! 契约：docs/openapi.yaml → tag「公告」
//!
//! - 排序固定「置顶优先 + 发布时间倒序」，`at` 是定长时间戳，可直接字典序比较。
//! - `unread` / `unread_count` 按当前用户计算；发布者本人发布时即视为已读。
//! - 撤回是软删除（`revoked_at`），列表不再出现但留审计。

use crate::{
    audit,
    auth::CurrentUser,
    common::{need, notify, param, Paging},
    error::{ApiError, ApiResult},
    state::AppState,
    util,
};
use axum::{
    extract::{Extension, Path, Query, State},
    http::StatusCode,
    Json,
};
use serde::{Deserialize, Serialize};

const TYPES: [&str; 4] = ["通知", "公告", "制度", "活动"];

#[derive(Debug, Serialize)]
pub struct Notice {
    pub id: i64,
    pub title: String,
    pub content: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub pinned: bool,
    pub dept: String,
    pub publisher: String,
    pub at: String,
    pub unread: bool,
}

pub(crate) const NOTICE_SELECT: &str = "SELECT n.id, n.title, n.content, n.type, n.pinned,
        COALESCE(d.name, ''), COALESCE(e.name, '系统'), n.at,
        CASE WHEN r.notice_id IS NULL THEN 1 ELSE 0 END
   FROM notices n
   LEFT JOIN departments d ON d.id = n.dept_id
   LEFT JOIN employees e ON e.id = n.publisher_id
   LEFT JOIN notice_reads r ON r.notice_id = n.id AND r.employee_id = ?1";

pub(crate) fn map_row(r: &rusqlite::Row) -> rusqlite::Result<Notice> {
    Ok(Notice {
        id: r.get(0)?,
        title: r.get(1)?,
        content: r.get(2)?,
        kind: r.get(3)?,
        pinned: r.get::<_, i64>(4)? != 0,
        dept: r.get(5)?,
        publisher: r.get(6)?,
        at: r.get(7)?,
        unread: r.get::<_, i64>(8)? != 0,
    })
}

fn load(conn: &crate::db::Conn, id: i64, me: i64) -> ApiResult<Notice> {
    conn.query_row(
        &format!("{NOTICE_SELECT} WHERE n.id = ?2 AND n.revoked_at IS NULL"),
        rusqlite::params![me, id],
        map_row,
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => ApiError::not_found("公告不存在"),
        other => other.into(),
    })
}

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    #[serde(rename = "type")]
    pub kind: Option<String>,
    pub keyword: Option<String>,
    pub page: Option<String>,
    pub page_size: Option<String>,
}

/// GET /api/v1/notices
pub async fn list(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<ListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let paging = Paging::new(q.page.as_deref(), q.page_size.as_deref());
    let conn = state.pool.get()?;

    // 简化为固定两条可选条件：用 Option 参数 + SQL 里的 IS NULL 判定，避免动态占位符
    let kind = param(q.kind.as_deref());
    let keyword = param(q.keyword.as_deref()).map(|k| format!("%{k}%"));

    let total: i64 = conn.query_row(
        "SELECT COUNT(*) FROM notices n
          WHERE n.revoked_at IS NULL
            AND (?2 IS NULL OR n.type = ?2)
            AND (?3 IS NULL OR n.title LIKE ?3 OR n.content LIKE ?3)",
        rusqlite::params![user.id, kind, keyword],
        |r| r.get(0),
    )?;

    let unread_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM notices n
          WHERE n.revoked_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM notice_reads r
                             WHERE r.notice_id = n.id AND r.employee_id = ?1)",
        [user.id],
        |r| r.get(0),
    )?;

    let mut stmt = conn.prepare(&format!(
        "{NOTICE_SELECT}
          WHERE n.revoked_at IS NULL
            AND (?2 IS NULL OR n.type = ?2)
            AND (?3 IS NULL OR n.title LIKE ?3 OR n.content LIKE ?3)
          ORDER BY n.pinned DESC, n.at DESC, n.id DESC
          LIMIT ?4 OFFSET ?5"
    ))?;
    let items: Vec<Notice> = stmt
        .query_map(
            rusqlite::params![user.id, kind, keyword, paging.limit(), paging.offset()],
            map_row,
        )?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(Json(serde_json::json!({
        "total": total,
        "unread_count": unread_count,
        "items": items,
    })))
}

#[derive(Debug, Deserialize)]
pub struct NoticeInput {
    pub title: String,
    pub content: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub pinned: Option<bool>,
}

/// POST /api/v1/notices
pub async fn create(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Json(body): Json<NoticeInput>,
) -> ApiResult<(StatusCode, Json<Notice>)> {
    need(&user, "notice.publish")?;
    let title = body.title.trim().to_string();
    let content = body.content.trim().to_string();
    if title.is_empty() || title.chars().count() > 100 {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "标题需为 1–100 个字符"));
    }
    if content.is_empty() || content.chars().count() > 5000 {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "正文需为 1–5000 个字符"));
    }
    if !TYPES.contains(&body.kind.as_str()) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "公告类型不合法"));
    }

    let conn = state.pool.get()?;
    let now = util::now_ts();
    conn.execute(
        "INSERT INTO notices (title, content, type, pinned, dept_id, publisher_id, at, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
        rusqlite::params![
            title,
            content,
            body.kind,
            body.pinned.unwrap_or(false) as i64,
            user.dept_id,
            user.id,
            now
        ],
    )?;
    let id = conn.last_insert_rowid();

    // 发布者视为已读（与前端一致：自己发的公告不点亮角标）
    conn.execute(
        "INSERT OR IGNORE INTO notice_reads (notice_id, employee_id, read_at) VALUES (?1, ?2, ?3)",
        rusqlite::params![id, user.id, now],
    )?;

    // 进入所有在职员工的通知中心
    let recipients: Vec<i64> = {
        let mut stmt = conn.prepare(
            "SELECT id FROM employees WHERE state IN ('在职','试用期') AND id <> ?1",
        )?;
        let rows = stmt.query_map([user.id], |r| r.get(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    for emp in recipients {
        notify(&conn, emp, "notice", &title, "notice", id)?;
    }

    audit::write(
        &conn,
        "system",
        Some(user.id),
        &user.name,
        &format!("发布{}「{title}」", body.kind),
        None,
    );

    Ok((StatusCode::CREATED, Json(load(&conn, id, user.id)?)))
}

/// DELETE /api/v1/notices/{id}
pub async fn revoke(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    need(&user, "notice.publish")?;
    let conn = state.pool.get()?;
    let publisher_id: Option<i64> = conn
        .query_row(
            "SELECT publisher_id FROM notices WHERE id = ?1 AND revoked_at IS NULL",
            [id],
            |r| r.get(0),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => ApiError::not_found("公告不存在"),
            other => other.into(),
        })?;

    let privileged = matches!(user.role.as_str(), "admin" | "gm");
    if publisher_id != Some(user.id) && !privileged {
        return Err(ApiError::forbidden(
            "OUT_OF_SCOPE",
            "只能撤回本人发布的公告",
        ));
    }

    conn.execute(
        "UPDATE notices SET revoked_at = ?1 WHERE id = ?2",
        rusqlite::params![util::now_ts(), id],
    )?;
    audit::write(
        &conn,
        "system",
        Some(user.id),
        &user.name,
        &format!("撤回公告 #{id}"),
        None,
    );
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct PinInput {
    pub pinned: bool,
}

/// PATCH /api/v1/notices/{id}/pin
pub async fn pin(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
    Json(body): Json<PinInput>,
) -> ApiResult<Json<Notice>> {
    need(&user, "notice.publish")?;
    let conn = state.pool.get()?;
    let publisher_id: Option<i64> = conn
        .query_row(
            "SELECT publisher_id FROM notices WHERE id = ?1 AND revoked_at IS NULL",
            [id],
            |r| r.get(0),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => ApiError::not_found("公告不存在"),
            other => other.into(),
        })?;
    let privileged = matches!(user.role.as_str(), "admin" | "gm");
    if publisher_id != Some(user.id) && !privileged {
        return Err(ApiError::forbidden("OUT_OF_SCOPE", "只能置顶本人发布的公告"));
    }

    conn.execute(
        "UPDATE notices SET pinned = ?1 WHERE id = ?2",
        rusqlite::params![body.pinned as i64, id],
    )?;
    audit::write(
        &conn,
        "system",
        Some(user.id),
        &user.name,
        &format!("{}公告 #{id}", if body.pinned { "置顶" } else { "取消置顶" }),
        None,
    );
    Ok(Json(load(&conn, id, user.id)?))
}

/// POST /api/v1/notices/{id}/read —— 幂等
pub async fn read(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let conn = state.pool.get()?;
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM notices WHERE id = ?1 AND revoked_at IS NULL",
        [id],
        |r| r.get(0),
    )?;
    if exists == 0 {
        return Err(ApiError::not_found("公告不存在"));
    }
    conn.execute(
        "INSERT OR IGNORE INTO notice_reads (notice_id, employee_id, read_at) VALUES (?1, ?2, ?3)",
        rusqlite::params![id, user.id, util::now_ts()],
    )?;
    Ok(StatusCode::NO_CONTENT)
}

/// POST /api/v1/notices/read-all
pub async fn read_all(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
) -> ApiResult<StatusCode> {
    let conn = state.pool.get()?;
    conn.execute(
        "INSERT OR IGNORE INTO notice_reads (notice_id, employee_id, read_at)
         SELECT n.id, ?1, ?2 FROM notices n WHERE n.revoked_at IS NULL",
        rusqlite::params![user.id, util::now_ts()],
    )?;
    audit::write(&conn, "system", Some(user.id), &user.name, "全部公告标记已读", None);
    Ok(StatusCode::NO_CONTENT)
}

/// GET /api/v1/notifications —— 前端 30s 轮询
#[derive(Debug, Deserialize)]
pub struct NotifQuery {
    pub since: Option<String>,
    pub unread_only: Option<String>,
}

pub async fn notifications(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<NotifQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let conn = state.pool.get()?;
    let unread_only = crate::common::param_bool(q.unread_only.as_deref()).unwrap_or(false);
    // `since` 既接受时间戳也接受数字 id，按"更新的那一条之后"增量拉取
    let since = param(q.since.as_deref());

    let mut stmt = conn.prepare(
        "SELECT id, kind, title, COALESCE(ref_type, ''), COALESCE(ref_id, 0), at, read
           FROM notifications
          WHERE employee_id = ?1
            AND (?2 IS NULL OR at > ?2)
            AND (?3 = 0 OR read = 0)
          ORDER BY at DESC, id DESC
          LIMIT 100",
    )?;
    let items: Vec<serde_json::Value> = stmt
        .query_map(
            rusqlite::params![user.id, since, unread_only as i64],
            |r| {
                Ok(serde_json::json!({
                    "id": r.get::<_, i64>(0)?,
                    "kind": r.get::<_, String>(1)?,
                    "title": r.get::<_, String>(2)?,
                    "ref_type": r.get::<_, String>(3)?,
                    "ref_id": r.get::<_, i64>(4)?,
                    "at": r.get::<_, String>(5)?,
                    "read": r.get::<_, i64>(6)? != 0,
                }))
            },
        )?
        .collect::<Result<Vec<_>, _>>()?;

    let unread_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM notifications WHERE employee_id = ?1 AND read = 0",
        [user.id],
        |r| r.get(0),
    )?;

    Ok(Json(serde_json::json!({ "items": items, "unread_count": unread_count })))
}
