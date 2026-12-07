//! 组织架构：部门的增删改查。
//! 契约：docs/openapi.yaml → tag「组织」
//!
//! 口径要点：
//! - `count`：`planned=true` 的部门取编制数，否则实时统计在职 + 试用期人数（不含离职）。
//! - 改名不需要级联写员工表：员工与部门是 `dept_id` 外键关联，部门名是 join 出来的，
//!   天然跟随改名（契约里"级联更新 dept 字段"是数据模型层面的要求，这里已由规范化满足）。
//! - 删除保护：仍有在职 / 试用期员工时 409；只剩离职员工时先把 `dept_id` 置空再删，避免外键炸掉。

use crate::{
    auth::CurrentUser,
    common::need,
    error::{ApiError, ApiResult},
    perm::Scope,
    state::AppState,
    util,
};
use axum::{
    extract::{Extension, Path, State},
    http::StatusCode,
    Json,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
pub struct Department {
    pub id: i64,
    pub name: String,
    pub count: i64,
    pub planned: bool,
    pub location: String,
    pub duty: String,
    pub leader: String,
}

#[derive(Debug, Deserialize)]
pub struct DepartmentCreate {
    pub name: String,
    #[serde(default)]
    pub location: String,
    #[serde(default)]
    pub duty: String,
    #[serde(default)]
    pub leader: String,
}

#[derive(Debug, Deserialize)]
pub struct DepartmentUpdate {
    pub name: Option<String>,
    pub location: Option<String>,
    pub duty: Option<String>,
    pub leader: Option<String>,
}

fn row(r: &rusqlite::Row) -> rusqlite::Result<Department> {
    let planned: i64 = r.get(2)?;
    let planned_count: i64 = r.get(3)?;
    let live: i64 = r.get(6)?;
    Ok(Department {
        id: r.get(0)?,
        name: r.get(1)?,
        planned: planned != 0,
        count: if planned != 0 { planned_count } else { live },
        location: r.get(4)?,
        duty: r.get(5)?,
        leader: r.get(7)?,
    })
}

const DEPT_SQL: &str = "SELECT d.id, d.name, d.planned, d.planned_count, d.location, d.duty,
        (SELECT COUNT(*) FROM employees e
          WHERE e.dept_id = d.id AND e.state IN ('在职','试用期')) AS live,
        d.leader
   FROM departments d";

fn load(conn: &crate::db::Conn, id: i64) -> ApiResult<Department> {
    conn.query_row(&format!("{DEPT_SQL} WHERE d.id = ?1"), [id], row)
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => ApiError::not_found("部门不存在"),
            other => other.into(),
        })
}

fn clean_name(raw: &str) -> ApiResult<String> {
    let name = raw.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "部门名称不能为空"));
    }
    if name.chars().count() > 32 {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "部门名称最多 32 个字符"));
    }
    Ok(name)
}

fn too_long(value: &str, limit: usize, label: &str) -> ApiResult<()> {
    if value.chars().count() > limit {
        return Err(ApiError::bad_request(
            "VALIDATION_ERROR",
            format!("{label}最多 {limit} 个字符"),
        ));
    }
    Ok(())
}

/// GET /api/v1/departments
pub async fn list(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
) -> ApiResult<Json<serde_json::Value>> {
    let scope = need(&user, "org.view")?;
    let conn = state.pool.get()?;

    let mut items: Vec<Department> = match scope {
        // manager 只看本部门；本部门为空时返回空数组而不是全量
        Scope::Dept => {
            let Some(dept_id) = user.dept_id else {
                return Ok(Json(serde_json::json!({ "items": [] })));
            };
            let mut stmt = conn.prepare(&format!("{DEPT_SQL} WHERE d.id = ?1 ORDER BY d.id"))?;
            let rows = stmt.query_map([dept_id], row)?;
            rows.collect::<Result<Vec<_>, _>>()?
        }
        _ => {
            let mut stmt = conn.prepare(&format!("{DEPT_SQL} ORDER BY d.id"))?;
            let rows = stmt.query_map([], row)?;
            rows.collect::<Result<Vec<_>, _>>()?
        }
    };
    items.shrink_to_fit();

    Ok(Json(serde_json::json!({ "items": items })))
}

/// POST /api/v1/departments
pub async fn create(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Json(body): Json<DepartmentCreate>,
) -> ApiResult<(StatusCode, Json<Department>)> {
    need(&user, "org.manage")?;
    let name = clean_name(&body.name)?;
    too_long(body.location.trim(), 64, "办公地点")?;
    too_long(body.duty.trim(), 200, "职责说明")?;
    too_long(body.leader.trim(), 32, "负责人")?;

    let conn = state.pool.get()?;
    let dup: i64 = conn.query_row(
        "SELECT COUNT(*) FROM departments WHERE name = ?1 COLLATE NOCASE",
        [&name],
        |r| r.get(0),
    )?;
    if dup > 0 {
        return Err(ApiError::conflict("DEPARTMENT_NAME_TAKEN", "部门名称已存在"));
    }

    conn.execute(
        "INSERT INTO departments (name, location, duty, leader, planned, planned_count, created_at)
         VALUES (?1, ?2, ?3, ?4, 0, 0, ?5)",
        rusqlite::params![
            name,
            body.location.trim(),
            body.duty.trim(),
            body.leader.trim(),
            util::now_ts()
        ],
    )?;
    let id = conn.last_insert_rowid();
    crate::audit::write(&conn, "org", Some(user.id), &user.name, &format!("新增部门「{name}」"), None);

    Ok((StatusCode::CREATED, Json(load(&conn, id)?)))
}

/// PUT /api/v1/departments/{id}
pub async fn update(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
    Json(body): Json<DepartmentUpdate>,
) -> ApiResult<Json<Department>> {
    need(&user, "org.manage")?;
    let conn = state.pool.get()?;
    let current = load(&conn, id)?;

    let name = match &body.name {
        Some(raw) => {
            let n = clean_name(raw)?;
            if n != current.name {
                let dup: i64 = conn.query_row(
                    "SELECT COUNT(*) FROM departments WHERE name = ?1 COLLATE NOCASE AND id <> ?2",
                    rusqlite::params![n, id],
                    |r| r.get(0),
                )?;
                if dup > 0 {
                    return Err(ApiError::conflict(
                        "DEPARTMENT_NAME_TAKEN",
                        "部门名称已存在",
                    ));
                }
            }
            n
        }
        None => current.name.clone(),
    };

    let location = body.location.as_deref().map(str::trim).unwrap_or(&current.location);
    let duty = body.duty.as_deref().map(str::trim).unwrap_or(&current.duty);
    let leader = body.leader.as_deref().map(str::trim).unwrap_or(&current.leader);
    too_long(location, 64, "办公地点")?;
    too_long(duty, 200, "职责说明")?;
    too_long(leader, 32, "负责人")?;

    conn.execute(
        "UPDATE departments SET name = ?1, location = ?2, duty = ?3, leader = ?4 WHERE id = ?5",
        rusqlite::params![name, location, duty, leader, id],
    )?;

    if name != current.name {
        crate::audit::write(
            &conn,
            "org",
            Some(user.id),
            &user.name,
            &format!("部门改名：{} → {}", current.name, name),
            None,
        );
    } else {
        crate::audit::write(
            &conn,
            "org",
            Some(user.id),
            &user.name,
            &format!("更新部门「{name}」"),
            None,
        );
    }

    Ok(Json(load(&conn, id)?))
}

/// DELETE /api/v1/departments/{id}
pub async fn delete(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    need(&user, "org.manage")?;
    let conn = state.pool.get()?;
    let dept = load(&conn, id)?;

    let active: i64 = conn.query_row(
        "SELECT COUNT(*) FROM employees WHERE dept_id = ?1 AND state IN ('在职','试用期')",
        [id],
        |r| r.get(0),
    )?;
    if active > 0 {
        return Err(ApiError::conflict(
            "DEPARTMENT_NOT_EMPTY",
            format!("部门「{}」仍有 {active} 名在职员工，无法删除", dept.name),
        )
        .with_details(serde_json::json!({ "count": active })));
    }

    // 只剩离职员工：解除引用后再删，避免 ON DELETE RESTRICT 报错
    conn.execute(
        "UPDATE employees SET dept_id = NULL WHERE dept_id = ?1",
        [id],
    )?;
    conn.execute("DELETE FROM departments WHERE id = ?1", [id])?;

    crate::audit::write(
        &conn,
        "org",
        Some(user.id),
        &user.name,
        &format!("删除部门「{}」", dept.name),
        None,
    );

    Ok(StatusCode::NO_CONTENT)
}
