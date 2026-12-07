//! 任务：指派、进度上报、派生状态。
//! 契约：docs/openapi.yaml → tag「任务」
//!
//! 关键口径（AGENTS.md 第 2 条）：
//! - `status` 是**派生值**，服务端按 `progress` 与 `due` 现算，不入库；
//!   前端也独立算一遍，两边口径必须一致：`progress>=100 → 已完成`，
//!   `due < 今天 且未完成 → 已逾期`，否则 `进行中`。
//! - `POST /tasks/{id}/reports` 只有被指派人可调，服务端独立校验 `NOT_ASSIGNEE`。
//! - 指派人已离职的任务不再出现在范围列表里。

use crate::{
    audit,
    auth::CurrentUser,
    common::{need, notify, param, param_i64, Paging},
    error::{ApiError, ApiResult},
    perm::{scope_of, Scope},
    state::AppState,
    util,
};
use axum::{
    extract::{Extension, Path, Query, State},
    http::StatusCode,
    Json,
};
use rusqlite::types::Value;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
pub struct TaskReport {
    pub at: String,
    pub progress: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Task {
    pub id: i64,
    pub title: String,
    pub content: String,
    pub assignee_id: i64,
    pub assignee: String,
    pub dept: String,
    pub publisher_id: i64,
    pub publisher: String,
    pub start: String,
    pub due: String,
    pub progress: i64,
    pub status: String,
    pub note: String,
    pub attachments: Vec<serde_json::Value>,
    pub created_at: String,
    pub last_report_at: Option<String>,
    pub reports: Vec<TaskReport>,
}

pub fn derived_status(progress: i64, due: &str) -> &'static str {
    if progress >= 100 {
        "已完成"
    } else if due < util::today().as_str() {
        "已逾期"
    } else {
        "进行中"
    }
}

pub(crate) const TASK_SELECT: &str = "SELECT t.id, t.title, t.content, t.assignee_id, ae.name, COALESCE(d.name, ''),
        t.publisher_id, pe.name, t.start_date, t.due, t.progress, t.note, t.created_at, t.last_report_at
   FROM tasks t
   JOIN employees ae ON ae.id = t.assignee_id
   LEFT JOIN departments d ON d.id = ae.dept_id
   JOIN employees pe ON pe.id = t.publisher_id";

pub(crate) fn map_row(r: &rusqlite::Row) -> rusqlite::Result<Task> {
    let progress: i64 = r.get(10)?;
    let due: String = r.get(9)?;
    Ok(Task {
        id: r.get(0)?,
        title: r.get(1)?,
        content: r.get(2)?,
        assignee_id: r.get(3)?,
        assignee: r.get(4)?,
        dept: r.get(5)?,
        publisher_id: r.get(6)?,
        publisher: r.get(7)?,
        start: r.get(8)?,
        status: derived_status(progress, &due).to_string(),
        due,
        progress,
        note: r.get::<_, Option<String>>(11)?.unwrap_or_default(),
        attachments: Vec::new(),
        created_at: r.get(12)?,
        last_report_at: r.get(13)?,
        reports: Vec::new(),
    })
}

pub(crate) fn load_reports(conn: &crate::db::Conn, id: i64) -> ApiResult<Vec<TaskReport>> {
    let mut stmt = conn.prepare(
        "SELECT at, progress, note FROM task_reports WHERE task_id = ?1 ORDER BY at ASC, id ASC",
    )?;
    let rows = stmt.query_map([id], |r| {
        Ok(TaskReport { at: r.get(0)?, progress: r.get(1)?, note: r.get(2)? })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

fn load(conn: &crate::db::Conn, id: i64) -> ApiResult<Task> {
    let mut task = conn
        .query_row(&format!("{TASK_SELECT} WHERE t.id = ?1"), [id], map_row)
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => ApiError::not_found("任务不存在"),
            other => other.into(),
        })?;
    task.reports = load_reports(conn, id)?;
    Ok(task)
}

// ---------------------------------------------------------------------------
// 列表
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    pub scope: Option<String>,
    pub status: Option<String>,
    pub keyword: Option<String>,
    pub assignee_id: Option<String>,
    pub page: Option<String>,
    pub page_size: Option<String>,
}

/// GET /api/v1/tasks
pub async fn list(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<ListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let requested = param(q.scope.as_deref()).unwrap_or_else(|| "mine".to_string());
    if !["mine", "all"].contains(&requested.as_str()) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "scope 取值不合法"));
    }
    let all_scope = scope_of(&user.role, "task.view.all");
    // 无 task.view.all 权限时请求 all 退化为 mine，不报错（契约明确）
    let effective_all = requested == "all" && all_scope.is_some();
    let paging = Paging::new(q.page.as_deref(), q.page_size.as_deref());
    let conn = state.pool.get()?;

    let today = util::today();
    // 今天是服务端自己生成的定长日期（`YYYY-MM-DD`，无引号），直接内联，
    // 避免在「不按状态筛选」时留下未使用的绑定参数（SQLite 会因此报参数个数不匹配）
    let status_expr = format!(
        "CASE WHEN t.progress >= 100 THEN '已完成' \
           WHEN t.due < '{today}' THEN '已逾期' ELSE '进行中' END"
    );

    let mut wh: Vec<String> = vec!["ae.state <> '离职'".to_string()];
    let mut vals: Vec<Value> = Vec::new();

    if effective_all {
        match all_scope {
            Some(Scope::Dept) => {
                vals.push(Value::Integer(user.dept_id.unwrap_or(-1)));
                wh.push(format!("ae.dept_id = ?{}", vals.len()));
            }
            _ => {}
        }
    } else {
        vals.push(Value::Integer(user.id));
        wh.push(format!("t.assignee_id = ?{}", vals.len()));
    }

    if let Some(assignee) = param_i64(q.assignee_id.as_deref()) {
        vals.push(Value::Integer(assignee));
        wh.push(format!("t.assignee_id = ?{}", vals.len()));
    }
    if let Some(kw) = param(q.keyword.as_deref()) {
        vals.push(Value::Text(format!("%{kw}%")));
        let n = vals.len();
        wh.push(format!(
            "(t.title LIKE ?{n} OR t.content LIKE ?{n} OR ae.name LIKE ?{n} OR pe.name LIKE ?{n})"
        ));
    }
    if let Some(status) = param(q.status.as_deref()) {
        if !["进行中", "已完成", "已逾期"].contains(&status.as_str()) {
            return Err(ApiError::bad_request("VALIDATION_ERROR", "状态取值不合法"));
        }
        vals.push(Value::Text(status));
        wh.push(format!("{status_expr} = ?{}", vals.len()));
    }

    let where_sql = format!("WHERE {}", wh.join(" AND "));
    let total: i64 = conn.query_row(
        &format!(
            "SELECT COUNT(*) FROM tasks t
               JOIN employees ae ON ae.id = t.assignee_id
               JOIN employees pe ON pe.id = t.publisher_id
             {where_sql}"
        ),
        rusqlite::params_from_iter(vals.iter()),
        |r| r.get(0),
    )?;

    let mut page_vals = vals.clone();
    page_vals.push(Value::Integer(paging.limit()));
    page_vals.push(Value::Integer(paging.offset()));
    let sql = format!(
        "{TASK_SELECT} {where_sql} ORDER BY COALESCE(t.last_report_at, t.created_at) DESC, t.id DESC \
         LIMIT ?{} OFFSET ?{}",
        page_vals.len() - 1,
        page_vals.len()
    );
    let mut stmt = conn.prepare(&sql)?;
    let mut items: Vec<Task> = stmt
        .query_map(rusqlite::params_from_iter(page_vals.iter()), map_row)?
        .collect::<Result<Vec<_>, _>>()?;
    for item in &mut items {
        item.reports = load_reports(&conn, item.id)?;
    }

    Ok(Json(serde_json::json!({ "total": total, "items": items })))
}

/// GET /api/v1/tasks/{id}
pub async fn get(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
) -> ApiResult<Json<Task>> {
    let conn = state.pool.get()?;
    let task = load(&conn, id)?;
    let visible = task.assignee_id == user.id
        || task.publisher_id == user.id
        || match scope_of(&user.role, "task.view.all") {
            Some(Scope::All) => true,
            Some(Scope::Dept) => {
                user.dept_id.is_some() && user.dept_id == Some(task_dept_id(&conn, id)?)
            }
            _ => false,
        };
    if !visible {
        return Err(ApiError::forbidden("OUT_OF_SCOPE", "无权查看该任务"));
    }
    Ok(Json(task))
}

fn task_dept_id(conn: &crate::db::Conn, id: i64) -> ApiResult<i64> {
    let dept: Option<i64> = conn.query_row(
        "SELECT e.dept_id FROM tasks t JOIN employees e ON e.id = t.assignee_id WHERE t.id = ?1",
        [id],
        |r| r.get(0),
    )?;
    Ok(dept.unwrap_or(-1))
}

// ---------------------------------------------------------------------------
// 新建 / 上报
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct TaskInput {
    pub title: String,
    pub content: Option<String>,
    pub assignee_id: i64,
    pub start: String,
    pub due: String,
    pub note: Option<String>,
    /// 契约预留：附件暂不落库（无 task_attachments 表），接受但忽略
    #[allow(dead_code)]
    pub attachment_ids: Option<Vec<i64>>,
}

/// POST /api/v1/tasks
pub async fn create(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Json(body): Json<TaskInput>,
) -> ApiResult<(StatusCode, Json<Task>)> {
    let scope = need(&user, "task.assign")?;
    let title = body.title.trim().to_string();
    if title.is_empty() || title.chars().count() > 100 {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "任务标题需为 1–100 个字符"));
    }
    if body.content.as_deref().map(|c| c.chars().count() > 2000).unwrap_or(false) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "任务说明最多 2000 个字符"));
    }
    if util::parse_date(&body.start).is_none() || util::parse_date(&body.due).is_none() {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "日期格式应为 YYYY-MM-DD"));
    }
    if body.due < body.start {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "截止日期不能早于开始日期"));
    }

    let conn = state.pool.get()?;
    let (assignee_name, assignee_state, assignee_dept): (String, String, Option<i64>) = conn
        .query_row(
            "SELECT name, state, dept_id FROM employees WHERE id = ?1",
            [body.assignee_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                ApiError::new(StatusCode::NOT_FOUND, "ASSIGNEE_NOT_FOUND", "被指派人不存在")
            }
            other => other.into(),
        })?;
    if assignee_state == "离职" {
        return Err(ApiError::new(
            StatusCode::NOT_FOUND,
            "ASSIGNEE_NOT_FOUND",
            "被指派人已离职，无法指派",
        ));
    }
    // manager 只能指派本部门
    if scope == Scope::Dept && (user.dept_id.is_none() || user.dept_id != assignee_dept) {
        return Err(ApiError::forbidden("OUT_OF_SCOPE", "只能给本部门员工指派任务"));
    }

    conn.execute(
        "INSERT INTO tasks (title, content, assignee_id, publisher_id, start_date, due, progress, note, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8)",
        rusqlite::params![
            title,
            body.content.as_deref().unwrap_or("").trim(),
            body.assignee_id,
            user.id,
            body.start,
            body.due,
            body.note.as_deref().map(str::trim),
            util::now_ts()
        ],
    )?;
    let id = conn.last_insert_rowid();

    notify(
        &conn,
        body.assignee_id,
        "assigned",
        &format!("{title}（截止 {}）", body.due),
        "task",
        id,
    )?;
    audit::write(
        &conn,
        "task",
        Some(user.id),
        &user.name,
        &format!("指派任务「{title}」给 {assignee_name}"),
        None,
    );

    Ok((StatusCode::CREATED, Json(load(&conn, id)?)))
}

#[derive(Debug, Deserialize)]
pub struct ReportInput {
    pub progress: i64,
    pub note: Option<String>,
}

/// POST /api/v1/tasks/{id}/reports
pub async fn report(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
    Json(body): Json<ReportInput>,
) -> ApiResult<Json<Task>> {
    let conn = state.pool.get()?;
    let before = load(&conn, id)?;
    if before.assignee_id != user.id {
        return Err(ApiError::forbidden("NOT_ASSIGNEE", "只有被指派人可以上报进度"));
    }

    let progress = body.progress.clamp(0, 100);
    let note = body.note.as_deref().map(str::trim).filter(|s| !s.is_empty());
    if note.map(|n| n.chars().count() > 200).unwrap_or(false) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "备注最多 200 个字符"));
    }

    if progress != before.progress {
        let now = util::now_ts();
        conn.execute(
            "INSERT INTO task_reports (task_id, at, progress, note) VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![id, now, progress, note],
        )?;
        conn.execute(
            "UPDATE tasks SET progress = ?1, note = COALESCE(?2, note), last_report_at = ?3 WHERE id = ?4",
            rusqlite::params![progress, note, now, id],
        )?;

        if progress >= 100 && before.progress < 100 {
            notify(
                &conn,
                before.publisher_id,
                "done",
                &format!("任务「{}」已完成", before.title),
                "task",
                id,
            )?;
        }
        audit::write(
            &conn,
            "task",
            Some(user.id),
            &user.name,
            &format!("上报任务「{}」进度 {}%", before.title, progress),
            None,
        );
    }

    Ok(Json(load(&conn, id)?))
}

/// GET /api/v1/tasks/{id}/reports
pub async fn reports(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let conn = state.pool.get()?;
    let task = load(&conn, id)?;
    let visible = task.assignee_id == user.id
        || task.publisher_id == user.id
        || match scope_of(&user.role, "task.view.all") {
            Some(Scope::All) => true,
            Some(Scope::Dept) => {
                user.dept_id.is_some() && user.dept_id == Some(task_dept_id(&conn, id)?)
            }
            _ => false,
        };
    if !visible {
        return Err(ApiError::forbidden("OUT_OF_SCOPE", "无权查看该任务"));
    }
    Ok(Json(serde_json::json!({ "items": task.reports })))
}
