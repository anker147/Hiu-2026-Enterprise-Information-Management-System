//! 顶栏全局搜索：员工 / 任务 / 公告三路聚合。
//! 契约：docs/openapi.yaml → tag「搜索」
//!
//! - 每组最多 4 条（前端下拉固定容量），不是分页接口。
//! - 必须按数据范围裁剪：无 `people.view` 时 `employees_allowed=false` 且数组为空，
//!   前端据此隐藏员工分组，而不是显示"没有结果"。

use crate::{
    auth::CurrentUser,
    common::{map_employee, need_optional, param, EMP_COLS, EMP_FROM},
    error::ApiResult,
    perm::{scope_of, Scope},
    state::AppState,
};
use axum::{
    extract::{Extension, Query, State},
    Json,
};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct SearchQuery {
    pub q: Option<String>,
}

const LIMIT: i64 = 4;

/// GET /api/v1/search
pub async fn search(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<SearchQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let conn = state.pool.get()?;
    let raw = param(q.q.as_deref()).unwrap_or_default();
    if raw.is_empty() {
        return Ok(Json(serde_json::json!({
            "employees": [],
            "employees_allowed": crate::common::has(&user, "people.view"),
            "tasks": [],
            "notices": [],
        })));
    }
    let like = format!("%{raw}%");

    // ---- 员工 ----
    let people_scope = need_optional(&user, "people.view");
    let employees_allowed = people_scope.is_some();
    let mut employees: Vec<crate::common::EmployeeDto> = Vec::new();
    if let Some(scope) = people_scope {
        let dept_filter = match scope {
            Scope::Dept => Some(user.dept_id.unwrap_or(-1)),
            Scope::Mine => None,
            Scope::All => None,
        };
        let self_filter = if scope == Scope::Mine { Some(user.id) } else { None };
        let mut stmt = conn.prepare(&format!(
            "SELECT {EMP_COLS} {EMP_FROM}
              WHERE (?1 IS NULL OR e.dept_id = ?1)
                AND (?2 IS NULL OR e.id = ?2)
                AND (e.name LIKE ?3 OR printf('%04d', e.id) LIKE ?3
                     OR e.position LIKE ?3 OR COALESCE(e.username, '') LIKE ?3
                     OR COALESCE(d.name, '') LIKE ?3)
              ORDER BY e.id LIMIT {LIMIT}"
        ))?;
        employees = stmt
            .query_map(rusqlite::params![dept_filter, self_filter, like], map_employee)?
            .collect::<Result<Vec<_>, _>>()?;
        for e in &mut employees {
            e.mask_phone();
        }
    }

    // ---- 任务 ----
    let task_scope = scope_of(&user.role, "task.view.all");
    let mut task_where = String::from("WHERE ae.state <> '离职' AND (t.title LIKE ?1 OR t.content LIKE ?1)");
    let mut task_vals: Vec<rusqlite::types::Value> =
        vec![rusqlite::types::Value::Text(like.clone())];
    match task_scope {
        Some(Scope::All) => {}
        Some(Scope::Dept) => {
            task_vals.push(rusqlite::types::Value::Integer(user.dept_id.unwrap_or(-1)));
            task_where.push_str(&format!(" AND ae.dept_id = ?{}", task_vals.len()));
        }
        _ => {
            task_vals.push(rusqlite::types::Value::Integer(user.id));
            task_where.push_str(&format!(" AND t.assignee_id = ?{}", task_vals.len()));
        }
    }
    let mut stmt = conn.prepare(&format!(
        "{} {task_where} ORDER BY COALESCE(t.last_report_at, t.created_at) DESC LIMIT {LIMIT}",
        crate::routes::tasks::TASK_SELECT
    ))?;
    let tasks: Vec<crate::routes::tasks::Task> = stmt
        .query_map(
            rusqlite::params_from_iter(task_vals.iter()),
            crate::routes::tasks::map_row,
        )?
        .collect::<Result<Vec<_>, _>>()?;

    // ---- 公告 ----
    let mut stmt = conn.prepare(&format!(
        "{} WHERE n.revoked_at IS NULL
            AND (n.title LIKE ?2 OR n.content LIKE ?2)
          ORDER BY n.pinned DESC, n.at DESC LIMIT {LIMIT}",
        crate::routes::notices::NOTICE_SELECT
    ))?;
    let notices: Vec<crate::routes::notices::Notice> = stmt
        .query_map(
            rusqlite::params![user.id, like],
            crate::routes::notices::map_row,
        )?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(Json(serde_json::json!({
        "employees": employees,
        "employees_allowed": employees_allowed,
        "tasks": tasks,
        "notices": notices,
    })))
}
