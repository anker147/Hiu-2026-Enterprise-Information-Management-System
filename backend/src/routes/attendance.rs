//! 考勤：个人月度日历、签到、全员概览。
//! 契约：docs/openapi.yaml → tag「考勤」
//!
//! 口径：
//! - `days` 必须覆盖整月（含周末与未来），前端直接按它铺日历，缺一天就会错位。
//! - `summary` 只统计**已过去的工作日**（不含周末与未来），`rate` 为整数百分比。
//! - 概要（overview）的 `stats` 始终按权限范围内的全量名册算，不受 `view` / `keyword` 影响。

use crate::{
    auth::CurrentUser,
    common::{load_employee, map_employee, need, param, param_i64, EmployeeDto, Paging, EMP_COLS, EMP_FROM},
    error::{ApiError, ApiResult},
    perm::Scope,
    state::AppState,
    util,
};
use axum::{
    extract::{Extension, Query, State},
    http::StatusCode,
    Json,
};
use chrono::{Datelike, Duration, NaiveDate};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

const LATE_AFTER: &str = "09:00";

#[derive(Debug, Serialize)]
pub struct AttendanceDay {
    pub date: String,
    pub day: u32,
    pub time: Option<String>,
    pub future: bool,
    /// ok / miss / rest / future
    pub state: &'static str,
}

#[derive(Debug, Serialize)]
pub struct AttendanceSummary {
    pub workdays: i64,
    pub signed: i64,
    pub missed: i64,
    pub late: i64,
    pub rate: i64,
}

fn month_range(month: &str) -> ApiResult<(NaiveDate, NaiveDate)> {
    let first = NaiveDate::parse_from_str(&format!("{month}-01"), "%Y-%m-%d")
        .map_err(|_| ApiError::bad_request("VALIDATION_ERROR", "month 格式应为 YYYY-MM"))?;
    let next_month = if first.month() == 12 {
        NaiveDate::from_ymd_opt(first.year() + 1, 1, 1)
    } else {
        NaiveDate::from_ymd_opt(first.year(), first.month() + 1, 1)
    }
    .ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "month 超出可用范围"))?;
    Ok((first, next_month - Duration::days(1)))
}

fn load_month(conn: &crate::db::Conn, emp_id: i64, month: &str) -> ApiResult<serde_json::Value> {
    let (first, last) = month_range(month)?;
    let today = util::today();

    let mut records: HashMap<String, String> = HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT date, time FROM attendance WHERE employee_id = ?1 AND date LIKE ?2",
        )?;
        let rows = stmt.query_map(rusqlite::params![emp_id, format!("{month}%")], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })?;
        for row in rows {
            let (d, t) = row?;
            records.insert(d, t);
        }
    }

    let mut days = Vec::new();
    let mut workdays = 0i64;
    let mut signed = 0i64;
    let mut late = 0i64;

    let mut cursor = first;
    while cursor <= last {
        let date = cursor.format("%Y-%m-%d").to_string();
        let future = date > today;
        let rest = util::is_weekend(cursor);
        let time = records.get(&date).cloned();

        let state = if future {
            "future"
        } else if rest {
            "rest"
        } else if time.is_some() {
            "ok"
        } else {
            "miss"
        };

        if !future && !rest {
            workdays += 1;
            if let Some(t) = &time {
                signed += 1;
                if t.as_str() > LATE_AFTER {
                    late += 1;
                }
            }
        }

        days.push(AttendanceDay {
            date,
            day: cursor.day(),
            time,
            future,
            state,
        });
        cursor += Duration::days(1);
    }

    let summary = AttendanceSummary {
        workdays,
        signed,
        missed: workdays - signed,
        late,
        rate: if workdays > 0 { (signed * 100 + workdays / 2) / workdays } else { 0 },
    };

    Ok(serde_json::json!({ "month": month, "summary": summary, "days": days }))
}

#[derive(Debug, Deserialize)]
pub struct MineQuery {
    pub month: Option<String>,
    pub emp_id: Option<String>,
}

/// GET /api/v1/attendance/mine
pub async fn mine(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<MineQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let month = param(q.month.as_deref()).unwrap_or_else(util::this_month);
    // 先校验格式，避免把非法字符串带进 SQL 的 LIKE
    month_range(&month)?;

    let target = param_i64(q.emp_id.as_deref()).unwrap_or(user.id);
    let conn = state.pool.get()?;
    if target != user.id {
        let scope = need(&user, "attendance.overview")?;
        let emp = load_employee(&conn, target)?;
        let allowed = match scope {
            Scope::All => true,
            Scope::Dept => user.dept_id.is_some() && user.dept_id == emp.dept_id,
            Scope::Mine => false,
        };
        if !allowed {
            return Err(ApiError::forbidden("OUT_OF_SCOPE", "无权查看该员工的考勤"));
        }
    }

    Ok(Json(load_month(&conn, target, &month)?))
}

#[derive(Debug, Deserialize)]
pub struct CheckInInput {
    pub note: Option<String>,
}

/// POST /api/v1/attendance/check-in
pub async fn check_in(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Json(body): Json<CheckInInput>,
) -> ApiResult<(StatusCode, Json<AttendanceDay>)> {
    if body.note.as_deref().map(|n| n.chars().count() > 100).unwrap_or(false) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "备注最多 100 个字符"));
    }
    let conn = state.pool.get()?;
    let today = util::today();
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM attendance WHERE employee_id = ?1 AND date = ?2",
        rusqlite::params![user.id, today],
        |r| r.get(0),
    )?;
    if exists > 0 {
        return Err(ApiError::conflict("ALREADY_CHECKED_IN", "今日已签到"));
    }

    let time = util::now_hm();
    conn.execute(
        "INSERT INTO attendance (employee_id, date, time) VALUES (?1, ?2, ?3)",
        rusqlite::params![user.id, today, time],
    )?;
    crate::audit::write(
        &conn,
        "system",
        Some(user.id),
        &user.name,
        "签到打卡",
        None,
    );

    let day: u32 = util::parse_date(&today).map(|d| d.day()).unwrap_or(1);
    Ok((
        StatusCode::CREATED,
        Json(AttendanceDay { date: today, day, time: Some(time), future: false, state: "ok" }),
    ))
}

#[derive(Debug, Deserialize)]
pub struct OverviewQuery {
    pub date: Option<String>,
    pub dept_id: Option<String>,
    pub view: Option<String>,
    pub keyword: Option<String>,
    pub page: Option<String>,
    pub page_size: Option<String>,
}

/// GET /api/v1/attendance/overview
pub async fn overview(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<OverviewQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let scope = need(&user, "attendance.overview")?;
    let date = param(q.date.as_deref()).unwrap_or_else(util::today);
    if util::parse_date(&date).is_none() {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "date 格式应为 YYYY-MM-DD"));
    }
    let view = param(q.view.as_deref()).unwrap_or_else(|| "all".to_string());
    if !["all", "signed", "unsigned"].contains(&view.as_str()) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "view 取值不合法"));
    }
    let paging = Paging::new(q.page.as_deref(), q.page_size.as_deref());
    let conn = state.pool.get()?;

    let dept_filter = match scope {
        Scope::Dept => Some(user.dept_id.unwrap_or(-1)),
        _ => param_i64(q.dept_id.as_deref()),
    };
    let keyword = param(q.keyword.as_deref()).map(|k| format!("%{k}%"));

    // 名册：当日已入职且未离职
    let roster_sql = format!(
        "SELECT {EMP_COLS}, a.time {EMP_FROM}
           LEFT JOIN attendance a ON a.employee_id = e.id AND a.date = ?1
          WHERE e.state <> '离职' AND e.hired <= ?1
            AND (?2 IS NULL OR e.dept_id = ?2)"
    );

    let mut stmt = conn.prepare(&roster_sql)?;
    let mut roster: Vec<(EmployeeDto, Option<String>)> = stmt
        .query_map(rusqlite::params![date, dept_filter], |r| {
            Ok((map_employee(r)?, r.get::<_, Option<String>>(15)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    // stats 用全量名册（不受 view / keyword 影响）
    let total = roster.len() as i64;
    let checked = roster.iter().filter(|(_, t)| t.is_some()).count() as i64;
    let stats = serde_json::json!({
        "total": total,
        "checked": checked,
        "unsigned": total - checked,
        "rate": if total > 0 { (checked * 100 + total / 2) / total } else { 0 },
    });

    if let Some(kw) = &keyword {
        let needle = kw.trim_matches('%').to_lowercase();
        roster.retain(|(e, _)| {
            e.name.to_lowercase().contains(&needle)
                || e.username.as_deref().unwrap_or("").to_lowercase().contains(&needle)
                || e.position.to_lowercase().contains(&needle)
        });
    }
    match view.as_str() {
        "signed" => roster.retain(|(_, t)| t.is_some()),
        "unsigned" => roster.retain(|(_, t)| t.is_none()),
        _ => {}
    }

    let filtered_total = roster.len() as i64;
    let items: Vec<serde_json::Value> = roster
        .into_iter()
        .skip(paging.offset() as usize)
        .take(paging.limit() as usize)
        .map(|(mut emp, time)| {
            if !crate::common::has(&user, "people.manage") {
                emp.mask_phone();
            }
            serde_json::json!({ "emp": emp, "time": time })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "date": date,
        "stats": stats,
        "total": filtered_total,
        "items": items,
    })))
}
