//! 统计聚合：6 个只读看板接口。
//! 契约：docs/openapi.yaml → tag「统计」
//!
//! 前端不做二次计算，所有数字都在这里算好。范围跟随 `stats.view`：
//! admin / gm / hr / finance 全局，manager 本部门，dev / teacher 只看本人。
//!
//! 两个容易踩的点：
//! - 考勤折线必须**按日期升序且包含周末**（`signed=0`），缺点位会让曲线错位；
//! - `status` / `by_type` / `by_status` 的每个桶都必须出现，无数据补 0，
//!   否则前端图例数量会跳变。

use crate::{
    auth::CurrentUser,
    common::{need, param, param_i64, pct_int},
    error::{ApiError, ApiResult},
    perm::Scope,
    state::AppState,
    util,
};
use axum::{
    extract::{Extension, Query, State},
    Json,
};
use chrono::{Datelike, Duration, NaiveDate};
use serde::Deserialize;
use std::collections::HashMap;

const LEAVE_TYPES: [&str; 6] = ["年假", "事假", "病假", "串休", "婚假", "其他"];
const APP_STATUS: [&str; 5] = ["草稿", "待审批", "已通过", "已驳回", "已撤回"];

#[derive(Clone, Copy)]
struct Ctx {
    /// 部门过滤；`None` 表示全部
    dept: Option<i64>,
    /// 只看本人（dev / teacher）
    emp: Option<i64>,
}

fn ctx_of(user: &CurrentUser, scope: Scope, dept_param: Option<i64>) -> Ctx {
    match scope {
        Scope::All => Ctx { dept: dept_param, emp: None },
        Scope::Dept => Ctx { dept: Some(user.dept_id.unwrap_or(-1)), emp: None },
        Scope::Mine => Ctx { dept: None, emp: Some(user.id) },
    }
}

// ---------------------------------------------------------------------------
// 考勤折线
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct AttendanceQuery {
    pub range: Option<String>,
    pub dept_id: Option<String>,
}

fn roster(conn: &crate::db::Conn, ctx: Ctx) -> ApiResult<Vec<(String, i64)>> {
    // (入职日期, 部门 id) —— 用来按日推算"当天应到人数"
    let mut stmt = conn.prepare(
        "SELECT hired, COALESCE(dept_id, -1) FROM employees
          WHERE state <> '离职' AND (?1 IS NULL OR dept_id = ?1)",
    )?;
    let rows = stmt.query_map(rusqlite::params![ctx.dept], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// 某日应到人数
fn expected_on(roster: &[(String, i64)], date: &str) -> i64 {
    roster.iter().filter(|(hired, _)| hired.as_str() <= date).count() as i64
}

fn signed_by_date(
    conn: &crate::db::Conn,
    ctx: Ctx,
    start: &str,
    end: &str,
) -> ApiResult<HashMap<String, i64>> {
    let mut map = HashMap::new();
    if let Some(emp) = ctx.emp {
        let mut stmt = conn.prepare(
            "SELECT date FROM attendance WHERE employee_id = ?1 AND date BETWEEN ?2 AND ?3",
        )?;
        let rows = stmt.query_map(rusqlite::params![emp, start, end], |r| r.get::<_, String>(0))?;
        for row in rows {
            map.insert(row?, 1i64);
        }
        return Ok(map);
    }

    let mut stmt = conn.prepare(
        "SELECT a.date, COUNT(*) FROM attendance a
           JOIN employees e ON e.id = a.employee_id
          WHERE a.date BETWEEN ?1 AND ?2 AND e.state <> '离职'
            AND (?3 IS NULL OR e.dept_id = ?3)
          GROUP BY a.date",
    )?;
    let rows = stmt.query_map(rusqlite::params![start, end, ctx.dept], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
    })?;
    for row in rows {
        let (d, n) = row?;
        map.insert(d, n);
    }
    Ok(map)
}

fn date_iter(start: NaiveDate, end: NaiveDate) -> Vec<NaiveDate> {
    let mut out = Vec::new();
    let mut cur = start;
    while cur <= end {
        out.push(cur);
        cur += Duration::days(1);
    }
    out
}

/// GET /api/v1/stats/attendance
pub async fn attendance(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<AttendanceQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let scope = need(&user, "stats.view")?;
    let ctx = ctx_of(&user, scope, param_i64(q.dept_id.as_deref()));
    let range = param(q.range.as_deref()).unwrap_or_else(|| "14".to_string());
    if !["14", "30", "month"].contains(&range.as_str()) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "range 只能是 14 / 30 / month"));
    }

    let conn = state.pool.get()?;
    let today = util::today();
    let today_date = util::parse_date(&today).ok_or_else(|| ApiError::internal("日期异常"))?;

    let start = if range == "month" {
        NaiveDate::from_ymd_opt(today_date.year(), today_date.month(), 1)
            .ok_or_else(|| ApiError::internal("日期异常"))?
    } else {
        let days: i64 = range.parse().unwrap_or(14);
        today_date - Duration::days(days - 1)
    };
    let start_s = start.format("%Y-%m-%d").to_string();

    let signed = signed_by_date(&conn, ctx, &start_s, &today)?;
    let roster = match ctx.emp {
        Some(emp) => {
            let hired: String = conn.query_row(
                "SELECT hired FROM employees WHERE id = ?1",
                [emp],
                |r| r.get(0),
            )?;
            vec![(hired, 0i64)]
        }
        None => roster(&conn, ctx)?,
    };

    let mut series = Vec::new();
    let mut rate_sum = 0.0f64;
    let mut rate_days = 0i64;
    for d in date_iter(start, today_date) {
        let date = d.format("%Y-%m-%d").to_string();
        let total = expected_on(&roster, &date);
        let s = signed.get(&date).copied().unwrap_or(0);
        if !util::is_weekend(d) && total > 0 {
            rate_sum += s as f64 / total as f64;
            rate_days += 1;
        }
        series.push(serde_json::json!({ "date": date, "signed": s, "total": total }));
    }

    let latest_signed = signed.get(&today).copied().unwrap_or(0);
    let latest_total = expected_on(&roster, &today);
    let avg_rate = if rate_days > 0 {
        ((rate_sum / rate_days as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    Ok(Json(serde_json::json!({
        "series": series,
        "avg_rate": avg_rate,
        "latest": { "date": today, "signed": latest_signed, "total": latest_total },
    })))
}

// ---------------------------------------------------------------------------
// 部门人数
// ---------------------------------------------------------------------------

/// GET /api/v1/stats/departments
pub async fn departments(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
) -> ApiResult<Json<serde_json::Value>> {
    let scope = need(&user, "stats.view")?;
    let conn = state.pool.get()?;

    let dept_filter = match scope {
        Scope::Dept | Scope::Mine => user.dept_id,
        Scope::All => None,
    };

    let mut stmt = conn.prepare(
        "SELECT d.name, COUNT(e.id)
           FROM departments d
           LEFT JOIN employees e ON e.dept_id = d.id AND e.state <> '离职'
          WHERE (?1 IS NULL OR d.id = ?1)
          GROUP BY d.id
          ORDER BY COUNT(e.id) DESC, d.id ASC",
    )?;
    let items: Vec<serde_json::Value> = stmt
        .query_map(rusqlite::params![dept_filter], |r| {
            Ok(serde_json::json!({
                "name": r.get::<_, String>(0)?,
                "headcount": r.get::<_, i64>(1)?,
            }))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let total: i64 = items
        .iter()
        .filter_map(|v| v.get("headcount").and_then(|x| x.as_i64()))
        .sum();

    Ok(Json(serde_json::json!({ "total": total, "items": items })))
}

// ---------------------------------------------------------------------------
// 异常打卡（近 30 天）
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct AbnormalQuery {
    pub date: Option<String>,
    pub dept_id: Option<String>,
}

/// GET /api/v1/stats/attendance-abnormal
///
/// 口径：以 `date`（默认今天）为终点，向前 30 个自然日。
/// - 迟到：有签到但 `time > 09:00`
/// - 缺卡：工作日无签到，且该日未被「已通过」的请假覆盖（与前端一致）
pub async fn abnormal(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<AbnormalQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let scope = need(&user, "stats.view")?;
    let ctx = ctx_of(&user, scope, param_i64(q.dept_id.as_deref()));
    let end = param(q.date.as_deref()).unwrap_or_else(util::today);
    let end_date = util::parse_date(&end)
        .ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "date 格式应为 YYYY-MM-DD"))?;
    let start = end_date - Duration::days(29);
    let start_s = start.format("%Y-%m-%d").to_string();

    let conn = state.pool.get()?;

    // 员工：id / 姓名 / 入职日期
    let mut emp_stmt = conn.prepare(
        "SELECT id, name, hired FROM employees
          WHERE state <> '离职' AND (?1 IS NULL OR id = ?1) AND (?2 IS NULL OR dept_id = ?2)",
    )?;
    let employees: Vec<(i64, String, String)> = emp_stmt
        .query_map(rusqlite::params![ctx.emp, ctx.dept], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    // 签到时间：(emp, date) -> time
    let mut att_stmt = conn.prepare(
        "SELECT employee_id, date, time FROM attendance WHERE date BETWEEN ?1 AND ?2",
    )?;
    let mut att: HashMap<(i64, String), String> = HashMap::new();
    let rows = att_stmt.query_map(rusqlite::params![start_s, end], |r| {
        Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
    })?;
    for row in rows {
        let (e, d, t) = row?;
        att.insert((e, d), t);
    }

    // 已通过请假的覆盖日期：(emp, date)
    let mut leave_stmt = conn.prepare(
        "SELECT applicant_id, start_date, end_date FROM applications
          WHERE status = '已通过' AND end_date >= ?1 AND start_date <= ?2",
    )?;
    let mut leave: HashMap<(i64, String), ()> = HashMap::new();
    let rows = leave_stmt.query_map(rusqlite::params![start_s, end], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
        ))
    })?;
    for row in rows {
        let (emp, s, e) = row?;
        if let (Some(sd), Some(ed)) = (util::parse_date(&s), util::parse_date(&e)) {
            for d in date_iter(sd, ed) {
                let ds = d.format("%Y-%m-%d").to_string();
                if ds.as_str() >= start_s.as_str() && ds.as_str() <= end.as_str() {
                    leave.insert((emp, ds), ());
                }
            }
        }
    }

    let workdays: Vec<String> = date_iter(start, end_date)
        .into_iter()
        .filter(|d| !util::is_weekend(*d))
        .map(|d| d.format("%Y-%m-%d").to_string())
        .collect();

    let mut counters: HashMap<(String, &'static str), i64> = HashMap::new();
    for (id, name, hired) in &employees {
        for d in &workdays {
            if *d < *hired {
                continue;
            }
            match att.get(&(*id, d.clone())) {
                Some(t) if t.as_str() > "09:00" => {
                    *counters.entry((name.clone(), "迟到")).or_insert(0) += 1;
                }
                Some(_) => {}
                None => {
                    if leave.contains_key(&(*id, d.clone())) {
                        continue;
                    }
                    *counters.entry((name.clone(), "缺卡")).or_insert(0) += 1;
                }
            }
        }
    }

    let mut items: Vec<(&String, &'static str, i64)> = counters
        .iter()
        .map(|((name, kind), count)| (name, *kind, *count))
        .collect();
    items.sort_by(|a, b| b.2.cmp(&a.2).then(a.0.cmp(b.0)));

    let total: i64 = items.iter().map(|(_, _, c)| *c).sum();
    let payload: Vec<serde_json::Value> = items
        .into_iter()
        .map(|(name, kind, count)| {
            serde_json::json!({ "name": name, "type": kind, "count": count })
        })
        .collect();

    Ok(Json(serde_json::json!({ "total": total, "items": payload })))
}

// ---------------------------------------------------------------------------
// 任务统计
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct DeptQuery {
    pub dept_id: Option<String>,
}

/// GET /api/v1/stats/tasks
pub async fn tasks(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<DeptQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let scope = need(&user, "stats.view")?;
    let ctx = ctx_of(&user, scope, param_i64(q.dept_id.as_deref()));
    let conn = state.pool.get()?;
    let today = util::today();

    let mut stmt = conn.prepare(
        "SELECT t.progress, t.due, COALESCE(d.name, '未分配')
           FROM tasks t
           JOIN employees e ON e.id = t.assignee_id
           LEFT JOIN departments d ON d.id = e.dept_id
          WHERE e.state <> '离职'
            AND (?1 IS NULL OR e.dept_id = ?1)
            AND (?2 IS NULL OR t.assignee_id = ?2)",
    )?;
    let rows: Vec<(i64, String, String)> = stmt
        .query_map(rusqlite::params![ctx.dept, ctx.emp], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let total = rows.len() as i64;
    let mut done = 0i64;
    let mut overdue = 0i64;
    let mut doing = 0i64;
    let mut progress_sum = 0i64;
    let mut dept_stats: HashMap<String, (i64, i64)> = HashMap::new();

    for (progress, due, dept) in &rows {
        progress_sum += *progress;
        let entry = dept_stats.entry(dept.clone()).or_insert((0, 0));
        entry.1 += 1;
        if *progress >= 100 {
            done += 1;
            entry.0 += 1;
        } else if due.as_str() < today.as_str() {
            overdue += 1;
        } else {
            doing += 1;
        }
    }

    let by_dept: Vec<serde_json::Value> = {
        let mut list: Vec<(String, i64, i64)> = dept_stats
            .into_iter()
            .map(|(name, (d, t))| (name, d, t))
            .collect();
        list.sort_by(|a, b| b.2.cmp(&a.2).then(a.0.cmp(&b.0)));
        list.into_iter()
            .map(|(name, d, t)| serde_json::json!({ "name": name, "rate": pct_int(d, t) }))
            .collect()
    };

    Ok(Json(serde_json::json!({
        "total": total,
        "done": done,
        "overdue": overdue,
        "avg_rate": if total > 0 { progress_sum / total } else { 0 },
        "status": [
            { "label": "进行中", "value": doing },
            { "label": "已完成", "value": done },
            { "label": "已逾期", "value": overdue },
        ],
        "by_dept": by_dept,
    })))
}

// ---------------------------------------------------------------------------
// 申请统计
// ---------------------------------------------------------------------------

/// GET /api/v1/stats/applications
pub async fn applications(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<DeptQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let scope = need(&user, "stats.view")?;
    let ctx = ctx_of(&user, scope, param_i64(q.dept_id.as_deref()));
    let conn = state.pool.get()?;

    let mut stmt = conn.prepare(
        "SELECT a.type, a.status, a.days
           FROM applications a
           JOIN employees e ON e.id = a.applicant_id
          WHERE (?1 IS NULL OR e.dept_id = ?1)
            AND (?2 IS NULL OR a.applicant_id = ?2)",
    )?;
    let rows: Vec<(String, String, i64)> = stmt
        .query_map(rusqlite::params![ctx.dept, ctx.emp], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let total = rows.len() as i64;
    let mut pending = 0i64;
    let mut decided = 0i64;
    let mut passed = 0i64;
    let mut rejected = 0i64;
    let mut leave_days = 0i64;

    let mut by_type: HashMap<&str, i64> = LEAVE_TYPES.iter().map(|t| (*t, 0)).collect();
    let mut by_status: HashMap<&str, i64> = APP_STATUS.iter().map(|s| (*s, 0)).collect();

    for (kind, status, days) in &rows {
        if let Some(v) = by_type.get_mut(kind.as_str()) {
            *v += 1;
        }
        if let Some(v) = by_status.get_mut(status.as_str()) {
            *v += 1;
        }
        match status.as_str() {
            "待审批" => pending += 1,
            "已通过" => {
                passed += 1;
                decided += 1;
                leave_days += days;
            }
            "已驳回" => {
                rejected += 1;
                decided += 1;
            }
            _ => {}
        }
    }

    let by_type: Vec<serde_json::Value> = LEAVE_TYPES
        .iter()
        .map(|t| serde_json::json!({ "name": t, "v": by_type.get(t).copied().unwrap_or(0) }))
        .collect();
    let by_status: Vec<serde_json::Value> = APP_STATUS
        .iter()
        .map(|s| serde_json::json!({ "name": s, "v": by_status.get(s).copied().unwrap_or(0) }))
        .collect();

    Ok(Json(serde_json::json!({
        "total": total,
        "pending": pending,
        "decided": decided,
        "pass_rate": pct_int(passed, passed + rejected),
        "leave_days": leave_days,
        "by_type": by_type,
        "by_status": by_status,
    })))
}

// ---------------------------------------------------------------------------
// 月度出勤
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct MonthQuery {
    pub month: Option<String>,
}

fn month_bounds(month: &str) -> ApiResult<(NaiveDate, NaiveDate)> {
    let first = NaiveDate::parse_from_str(&format!("{month}-01"), "%Y-%m-%d")
        .map_err(|_| ApiError::bad_request("VALIDATION_ERROR", "month 格式应为 YYYY-MM"))?;
    let next = if first.month() == 12 {
        NaiveDate::from_ymd_opt(first.year() + 1, 1, 1)
    } else {
        NaiveDate::from_ymd_opt(first.year(), first.month() + 1, 1)
    }
    .ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "month 超出可用范围"))?;
    Ok((first, next - Duration::days(1)))
}

struct MonthMetrics {
    rate: f64,
    avg_present: f64,
    avg_absent: f64,
    weekly: Vec<f64>,
}

fn month_metrics(
    conn: &crate::db::Conn,
    ctx: Ctx,
    month: &str,
    cap_today: bool,
) -> ApiResult<Option<MonthMetrics>> {
    let (first, last) = month_bounds(month)?;
    let today = util::today();
    let last = if cap_today && last.format("%Y-%m-%d").to_string().as_str() > today.as_str() {
        util::parse_date(&today).unwrap_or(last)
    } else {
        last
    };
    if first > last {
        return Ok(None);
    }

    let start_s = first.format("%Y-%m-%d").to_string();
    let end_s = last.format("%Y-%m-%d").to_string();
    let signed = signed_by_date(conn, ctx, &start_s, &end_s)?;
    let roster = match ctx.emp {
        Some(emp) => {
            let hired: String =
                conn.query_row("SELECT hired FROM employees WHERE id = ?1", [emp], |r| r.get(0))?;
            vec![(hired, 0i64)]
        }
        None => roster(conn, ctx)?,
    };

    let mut weeks = [0.0f64; 5];
    let mut week_days = [0i64; 5];
    let mut rate_sum = 0.0;
    let mut rate_days = 0i64;
    let mut present_sum = 0i64;
    let mut expected_sum = 0i64;

    for d in date_iter(first, last) {
        if util::is_weekend(d) {
            continue;
        }
        let date = d.format("%Y-%m-%d").to_string();
        let total = expected_on(&roster, &date);
        if total == 0 {
            continue;
        }
        let s = signed.get(&date).copied().unwrap_or(0);
        let ratio = s as f64 / total as f64;
        rate_sum += ratio;
        rate_days += 1;
        present_sum += s;
        expected_sum += total;

        let w = (((d.day() - 1) / 7) as usize).min(4);
        weeks[w] += ratio;
        week_days[w] += 1;
    }

    let weekly: Vec<f64> = weeks
        .iter()
        .zip(week_days.iter())
        .enumerate()
        .filter(|(_, (_, n))| **n > 0)
        .map(|(_, (sum, n))| ((sum / *n as f64) * 1000.0).round() / 10.0)
        .collect();

    Ok(Some(MonthMetrics {
        rate: if rate_days > 0 {
            ((rate_sum / rate_days as f64) * 1000.0).round() / 10.0
        } else {
            0.0
        },
        avg_present: if rate_days > 0 {
            ((present_sum as f64 / rate_days as f64) * 10.0).round() / 10.0
        } else {
            0.0
        },
        avg_absent: if rate_days > 0 {
            (((expected_sum - present_sum) as f64 / rate_days as f64) * 10.0).round() / 10.0
        } else {
            0.0
        },
        weekly,
    }))
}

/// GET /api/v1/stats/monthly
pub async fn monthly(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<MonthQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let scope = need(&user, "stats.view")?;
    let ctx = ctx_of(&user, scope, None);
    let month = param(q.month.as_deref()).unwrap_or_else(util::this_month);
    let (first, _) = month_bounds(&month)?;

    let prev_first = if first.month() == 1 {
        NaiveDate::from_ymd_opt(first.year() - 1, 12, 1)
    } else {
        NaiveDate::from_ymd_opt(first.year(), first.month() - 1, 1)
    }
    .ok_or_else(|| ApiError::internal("日期异常"))?;
    let prev_month = prev_first.format("%Y-%m").to_string();

    let conn = state.pool.get()?;
    let current = month_metrics(&conn, ctx, &month, true)?
        .ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "该月尚未开始"))?;
    let prev = month_metrics(&conn, ctx, &prev_month, false)?;

    let prev_rate = prev.as_ref().map(|p| p.rate).unwrap_or(0.0);
    let diff = ((current.rate - prev_rate) * 10.0).round() / 10.0;

    let weekly: Vec<serde_json::Value> = current
        .weekly
        .iter()
        .enumerate()
        .map(|(i, r)| serde_json::json!({ "label": format!("第 {} 周", i + 1), "rate": r }))
        .collect();

    Ok(Json(serde_json::json!({
        "month": month,
        "rate": current.rate,
        "prev_rate": prev_rate,
        "diff": diff,
        "avg_present": current.avg_present,
        "avg_absent": current.avg_absent,
        "weekly": weekly,
    })))
}
