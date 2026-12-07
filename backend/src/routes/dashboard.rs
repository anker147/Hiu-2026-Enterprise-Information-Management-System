//! 工作台汇总：首屏四张卡 + 签到状态 + 容量水位，一次原子返回。
//! 契约：GET /api/v1/dashboard/summary
//!
//! 口径（与契约描述逐条对齐）：
//! - `approvals.pending` 只统计"有权审批 + 非本人提交"的待审批单；
//! - `my_tasks` 只统计 `assignee_id = 当前用户`；
//! - `attendance` 有 `attendance.overview` 权限时按全量/本部门，否则只算本人；
//! - `capacity` 仅 admin 返回，其余角色为 null。

use crate::{
    auth::CurrentUser,
    error::ApiResult,
    perm::{scope_of, Scope},
    state::AppState,
    util,
};
use axum::{
    extract::{Extension, State},
    Json,
};
use serde::Serialize;

#[derive(Serialize)]
pub struct Headcount {
    planned: i64,
    active: i64,
}

#[derive(Serialize)]
pub struct MyTasks {
    total: i64,
    active: i64,
}

#[derive(Serialize)]
pub struct Approvals {
    pending: i64,
    month_leave: i64,
}

#[derive(Serialize)]
pub struct AttendanceCard {
    checked: i64,
    total: i64,
    my_checkin_at: Option<String>,
}

#[derive(Serialize)]
pub struct Capacity {
    used_bytes: i64,
    total_bytes: i64,
    pct: f64,
    level: &'static str,
}

#[derive(Serialize)]
pub struct Summary {
    headcount: Headcount,
    my_tasks: MyTasks,
    approvals: Approvals,
    attendance: AttendanceCard,
    capacity: Option<Capacity>,
}

/// 资料库配额：与前端 `lib/files.js` 的 `CAPACITY_BYTES` 及契约示例保持 1 GiB
pub const QUOTA_BYTES: i64 = 1024 * 1024 * 1024;

pub async fn summary(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
) -> ApiResult<Json<Summary>> {
    let conn = state.pool.get()?;
    let today = util::today();
    let month_prefix = format!("{}%", util::this_month());

    // ---- 人数 ----
    let planned: i64 = conn.query_row(
        "SELECT COALESCE(SUM(
                    CASE WHEN d.planned = 1 THEN d.planned_count
                         ELSE (SELECT COUNT(*) FROM employees e
                                WHERE e.dept_id = d.id AND e.state IN ('在职','试用期'))
                    END), 0)
           FROM departments d",
        [],
        |r| r.get(0),
    )?;
    let active: i64 = conn.query_row(
        "SELECT COUNT(*) FROM employees WHERE state IN ('在职','试用期')",
        [],
        |r| r.get(0),
    )?;

    // ---- 我的任务 ----
    let (task_total, task_active): (i64, i64) = conn.query_row(
        "SELECT COUNT(*), COALESCE(SUM(CASE WHEN progress < 100 THEN 1 ELSE 0 END), 0)
           FROM tasks WHERE assignee_id = ?1",
        [user.id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;

    // ---- 待我审批 ----
    let review_scope = scope_of(&user.role, "approval.review");
    let pending = match review_scope {
        None => 0,
        Some(Scope::All) => conn.query_row(
            "SELECT COUNT(*) FROM applications WHERE status = '待审批' AND applicant_id <> ?1",
            [user.id],
            |r| r.get::<_, i64>(0),
        )?,
        Some(Scope::Dept) => conn.query_row(
            "SELECT COUNT(*) FROM applications a
               JOIN employees e ON e.id = a.applicant_id
              WHERE a.status = '待审批' AND a.applicant_id <> ?1 AND e.dept_id = ?2",
            rusqlite::params![user.id, user.dept_id],
            |r| r.get::<_, i64>(0),
        )?,
        Some(Scope::Mine) => 0,
    };

    // 本月请假条数（按提交时间落在当月，范围随数据权限）
    let month_leave = match review_scope {
        None | Some(Scope::Mine) => conn.query_row(
            "SELECT COUNT(*) FROM applications
              WHERE type = '请假' AND applicant_id = ?1 AND submitted_at LIKE ?2",
            rusqlite::params![user.id, month_prefix],
            |r| r.get::<_, i64>(0),
        )?,
        Some(Scope::All) => conn.query_row(
            "SELECT COUNT(*) FROM applications WHERE type = '请假' AND submitted_at LIKE ?1",
            [&month_prefix],
            |r| r.get::<_, i64>(0),
        )?,
        Some(Scope::Dept) => conn.query_row(
            "SELECT COUNT(*) FROM applications a
               JOIN employees e ON e.id = a.applicant_id
              WHERE a.type = '请假' AND a.submitted_at LIKE ?1 AND e.dept_id = ?2",
            rusqlite::params![month_prefix, user.dept_id],
            |r| r.get::<_, i64>(0),
        )?,
    };

    // ---- 今日签到 ----
    let my_checkin_at: Option<String> = conn
        .query_row(
            "SELECT time FROM attendance WHERE employee_id = ?1 AND date = ?2",
            rusqlite::params![user.id, today],
            |r| r.get(0),
        )
        .ok();

    let att_scope = scope_of(&user.role, "attendance.overview");
    let (checked, total) = match att_scope {
        None => (if my_checkin_at.is_some() { 1 } else { 0 }, 1),
        Some(Scope::All) => {
            let total = active;
            let checked = conn.query_row(
                "SELECT COUNT(*) FROM attendance a
                   JOIN employees e ON e.id = a.employee_id
                  WHERE a.date = ?1 AND e.state IN ('在职','试用期')",
                [&today],
                |r| r.get::<_, i64>(0),
            )?;
            (checked, total)
        }
        Some(Scope::Dept) => {
            let total = conn.query_row(
                "SELECT COUNT(*) FROM employees
                  WHERE dept_id = ?1 AND state IN ('在职','试用期')",
                [user.dept_id],
                |r| r.get::<_, i64>(0),
            )?;
            let checked = conn.query_row(
                "SELECT COUNT(*) FROM attendance a
                   JOIN employees e ON e.id = a.employee_id
                  WHERE a.date = ?1 AND e.dept_id = ?2 AND e.state IN ('在职','试用期')",
                rusqlite::params![today, user.dept_id],
                |r| r.get::<_, i64>(0),
            )?;
            (checked, total)
        }
        Some(Scope::Mine) => (if my_checkin_at.is_some() { 1 } else { 0 }, 1),
    };

    // ---- 容量（仅 admin）----
    let capacity = if user.role == "admin" {
        let used: i64 = conn.query_row(
            "SELECT COALESCE(SUM(bytes), 0) FROM files WHERE deleted_at IS NULL",
            [],
            |r| r.get(0),
        )?;
        let pct = if QUOTA_BYTES > 0 {
            ((used as f64 / QUOTA_BYTES as f64) * 1000.0).round() / 10.0
        } else {
            0.0
        };
        let level = if pct >= 90.0 {
            "danger"
        } else if pct >= 80.0 {
            "warn"
        } else {
            "ok"
        };
        Some(Capacity { used_bytes: used, total_bytes: QUOTA_BYTES, pct, level })
    } else {
        None
    };

    Ok(Json(Summary {
        headcount: Headcount { planned, active },
        my_tasks: MyTasks { total: task_total, active: task_active },
        approvals: Approvals { pending, month_leave },
        attendance: AttendanceCard { checked, total, my_checkin_at },
        capacity,
    }))
}
