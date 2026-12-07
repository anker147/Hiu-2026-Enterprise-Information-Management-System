//! 请假审批：单级状态机 + 时间线。
//! 契约：docs/openapi.yaml → tag「审批」
//!
//! 三条硬约束（AGENTS.md 里点名的第 1 条）：
//! 1. `tab=inbox` 必须排除本人申请；审批自己的申请一律 403 `SELF_REVIEW_FORBIDDEN`，
//!    不能只靠前端 `mayReview` 隐藏按钮。
//! 2. 只有草稿可改 / 可删 / 可提交；状态不符返回 409，不做"静默容忍"。
//! 3. 裁决后必须给申请人写通知，否则顶栏角标与通知中心会缺一条。

use crate::{
    audit,
    auth::CurrentUser,
    common::{in_scope, need, notify, param, param_i64, Paging},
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

const LEAVE_TYPES: [&str; 6] = ["年假", "事假", "病假", "串休", "婚假", "其他"];

#[derive(Debug, Serialize)]
pub struct Attachment {
    pub file_id: i64,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bytes: Option<i64>,
}

#[derive(Debug, Serialize)]
pub struct TimelineEntry {
    pub at: String,
    pub actor: String,
    pub action: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Application {
    pub id: i64,
    pub code: Option<String>,
    pub applicant_id: i64,
    pub applicant: String,
    pub dept: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub start: String,
    pub end: String,
    pub days: i64,
    pub reason: String,
    pub attachment: Option<Attachment>,
    pub status: String,
    pub created_at: String,
    pub submitted_at: Option<String>,
    pub approver: Option<String>,
    pub comment: String,
    pub decided_at: Option<String>,
    pub timeline: Vec<TimelineEntry>,
}

const APP_SELECT: &str = "SELECT a.id, a.code, a.applicant_id, e.name, COALESCE(d.name, ''), a.type,
        a.start_date, a.end_date, a.days, a.reason, a.attachment_id, f.name, f.bytes,
        a.status, a.created_at, a.submitted_at, ap.name, a.comment, a.decided_at
   FROM applications a
   JOIN employees e ON e.id = a.applicant_id
   LEFT JOIN departments d ON d.id = e.dept_id
   LEFT JOIN employees ap ON ap.id = a.approver_id
   LEFT JOIN files f ON f.id = a.attachment_id";

fn map_row(r: &rusqlite::Row) -> rusqlite::Result<Application> {
    let attachment_id: Option<i64> = r.get(10)?;
    let attachment = attachment_id.map(|file_id| Attachment {
        file_id,
        name: r.get::<_, Option<String>>(11).unwrap_or_default().unwrap_or_default(),
        bytes: r.get(12).ok().flatten(),
    });
    Ok(Application {
        id: r.get(0)?,
        code: r.get(1)?,
        applicant_id: r.get(2)?,
        applicant: r.get(3)?,
        dept: r.get(4)?,
        kind: r.get(5)?,
        start: r.get(6)?,
        end: r.get(7)?,
        days: r.get(8)?,
        reason: r.get(9)?,
        attachment,
        status: r.get(13)?,
        created_at: r.get(14)?,
        submitted_at: r.get(15)?,
        approver: r.get(16)?,
        comment: r.get::<_, Option<String>>(17)?.unwrap_or_default(),
        decided_at: r.get(18)?,
        timeline: Vec::new(),
    })
}

fn load_timeline(conn: &crate::db::Conn, id: i64) -> ApiResult<Vec<TimelineEntry>> {
    let mut stmt = conn.prepare(
        "SELECT at, actor, action, comment FROM application_timeline
          WHERE application_id = ?1 ORDER BY at ASC, id ASC",
    )?;
    let rows = stmt.query_map([id], |r| {
        Ok(TimelineEntry {
            at: r.get(0)?,
            actor: r.get(1)?,
            action: r.get(2)?,
            comment: r.get(3)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

fn load(conn: &crate::db::Conn, id: i64) -> ApiResult<Application> {
    let mut app = conn
        .query_row(&format!("{APP_SELECT} WHERE a.id = ?1"), [id], map_row)
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => ApiError::not_found("申请单不存在"),
            other => other.into(),
        })?;
    app.timeline = load_timeline(conn, id)?;
    Ok(app)
}

fn add_timeline(
    conn: &crate::db::Conn,
    id: i64,
    actor: &str,
    action: &str,
    comment: Option<&str>,
) -> ApiResult<()> {
    conn.execute(
        "INSERT INTO application_timeline (application_id, at, actor, action, comment)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        rusqlite::params![id, util::now_ts(), actor, action, comment],
    )?;
    Ok(())
}

fn next_code(conn: &crate::db::Conn, date: &str) -> ApiResult<String> {
    for seq in 1..=999 {
        let code = format!("LV{date}{seq:03}");
        let exists: i64 = conn.query_row(
            "SELECT COUNT(*) FROM applications WHERE code = ?1",
            [&code],
            |r| r.get(0),
        )?;
        if exists == 0 {
            return Ok(code);
        }
    }
    Err(ApiError::internal("当日申请编号已用尽"))
}

// ---------------------------------------------------------------------------
// 列表
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    pub tab: Option<String>,
    pub status: Option<String>,
    pub applicant_id: Option<String>,
    pub page: Option<String>,
    pub page_size: Option<String>,
}

/// GET /api/v1/applications
pub async fn list(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Query(q): Query<ListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let tab = param(q.tab.as_deref()).unwrap_or_else(|| "mine".to_string());
    if !["mine", "inbox", "records"].contains(&tab.as_str()) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "tab 取值不合法"));
    }
    let review = scope_of(&user.role, "approval.review");
    let paging = Paging::new(q.page.as_deref(), q.page_size.as_deref());
    let conn = state.pool.get()?;

    let mut wh: Vec<String> = Vec::new();
    let mut vals: Vec<Value> = Vec::new();

    let at = param_i64(q.applicant_id.as_deref());
    match tab.as_str() {
        "mine" => {
            let target = at.unwrap_or(user.id);
            if target != user.id {
                // 查别人的申请必须落在审批范围内（员工详情抽屉场景）
                let scope = review.ok_or_else(|| {
                    ApiError::forbidden("OUT_OF_SCOPE", "无权查看他人的申请记录")
                })?;
                let dept: Option<i64> = conn
                    .query_row("SELECT dept_id FROM employees WHERE id = ?1", [target], |r| r.get(0))
                    .unwrap_or(None);
                if !in_scope(scope, &user, dept) {
                    return Err(ApiError::forbidden("OUT_OF_SCOPE", "该员工不在你的审批范围内"));
                }
            }
            vals.push(Value::Integer(target));
            wh.push(format!("a.applicant_id = ?{}", vals.len()));
        }
        "inbox" => {
            let scope = review.ok_or_else(|| {
                ApiError::forbidden("OUT_OF_SCOPE", "当前角色没有审批权限")
            })?;
            vals.push(Value::Text("待审批".into()));
            wh.push(format!("a.status = ?{}", vals.len()));
            vals.push(Value::Integer(user.id));
            wh.push(format!("a.applicant_id <> ?{}", vals.len()));
            match scope {
                Scope::All => {}
                Scope::Dept => {
                    vals.push(Value::Integer(user.dept_id.unwrap_or(-1)));
                    wh.push(format!("e.dept_id = ?{}", vals.len()));
                }
                Scope::Mine => {
                    return Err(ApiError::forbidden("OUT_OF_SCOPE", "当前角色没有审批权限"))
                }
            }
        }
        _ => {
            // records：已终结 + 审批范围内（不含本人，本人记录在「我的申请」里）
            let scope = review.ok_or_else(|| {
                ApiError::forbidden("OUT_OF_SCOPE", "当前角色没有审批权限")
            })?;
            vals.push(Value::Text("已通过".into()));
            vals.push(Value::Text("已驳回".into()));
            vals.push(Value::Text("已撤回".into()));
            let n = vals.len();
            wh.push(format!("a.status IN (?{}, ?{}, ?{})", n - 2, n - 1, n));
            vals.push(Value::Integer(user.id));
            wh.push(format!("a.applicant_id <> ?{}", vals.len()));
            match scope {
                Scope::All => {}
                Scope::Dept => {
                    vals.push(Value::Integer(user.dept_id.unwrap_or(-1)));
                    wh.push(format!("e.dept_id = ?{}", vals.len()));
                }
                Scope::Mine => {
                    return Err(ApiError::forbidden("OUT_OF_SCOPE", "当前角色没有审批权限"))
                }
            }
        }
    }

    if let Some(status) = param(q.status.as_deref()) {
        if !["草稿", "待审批", "已通过", "已驳回", "已撤回"].contains(&status.as_str()) {
            return Err(ApiError::bad_request("VALIDATION_ERROR", "状态取值不合法"));
        }
        vals.push(Value::Text(status));
        wh.push(format!("a.status = ?{}", vals.len()));
    }

    let where_sql = if wh.is_empty() { String::new() } else { format!("WHERE {}", wh.join(" AND ")) };

    let total: i64 = conn.query_row(
        &format!(
            "SELECT COUNT(*) FROM applications a JOIN employees e ON e.id = a.applicant_id {where_sql}"
        ),
        rusqlite::params_from_iter(vals.iter()),
        |r| r.get(0),
    )?;

    let mut page_vals = vals.clone();
    page_vals.push(Value::Integer(paging.limit()));
    page_vals.push(Value::Integer(paging.offset()));
    let sql = format!(
        "{APP_SELECT} {where_sql} ORDER BY a.created_at DESC, a.id DESC LIMIT ?{} OFFSET ?{}",
        page_vals.len() - 1,
        page_vals.len()
    );
    let mut stmt = conn.prepare(&sql)?;
    let mut items: Vec<Application> = stmt
        .query_map(rusqlite::params_from_iter(page_vals.iter()), map_row)?
        .collect::<Result<Vec<_>, _>>()?;
    for item in &mut items {
        item.timeline = load_timeline(&conn, item.id)?;
    }

    Ok(Json(serde_json::json!({ "total": total, "items": items })))
}

/// GET /api/v1/applications/{id}
pub async fn get(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
) -> ApiResult<Json<Application>> {
    let conn = state.pool.get()?;
    let app = load(&conn, id)?;
    if app.applicant_id != user.id {
        let scope = scope_of(&user.role, "approval.review")
            .ok_or_else(|| ApiError::forbidden("OUT_OF_SCOPE", "无权查看该申请单"))?;
        let dept: Option<i64> = conn
            .query_row("SELECT dept_id FROM employees WHERE id = ?1", [app.applicant_id], |r| r.get(0))
            .unwrap_or(None);
        if !in_scope(scope, &user, dept) {
            return Err(ApiError::forbidden("OUT_OF_SCOPE", "该申请单不在你的审批范围内"));
        }
    }
    Ok(Json(app))
}

// ---------------------------------------------------------------------------
// 新建 / 修改 / 删除
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct ApplicationInput {
    #[serde(rename = "type")]
    pub kind: String,
    pub start: String,
    pub end: String,
    pub reason: String,
    pub attachment_id: Option<i64>,
    pub submit: Option<bool>,
}

fn validate(input: &ApplicationInput) -> ApiResult<i64> {
    if !LEAVE_TYPES.contains(&input.kind.as_str()) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "申请类型不合法"));
    }
    if util::parse_date(&input.start).is_none() || util::parse_date(&input.end).is_none() {
        return Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "INVALID_DATE_RANGE",
            "日期格式应为 YYYY-MM-DD",
        ));
    }
    if input.end < input.start {
        return Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "INVALID_DATE_RANGE",
            "结束日期不能早于开始日期",
        ));
    }
    let chars = input.reason.trim().chars().count();
    if chars < 2 {
        return Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "REASON_TOO_SHORT",
            "申请事由至少 2 个字",
        ));
    }
    if chars > 500 {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "申请事由最多 500 个字"));
    }
    Ok(util::days_inclusive(&input.start, &input.end).max(1))
}

fn attachment_exists(conn: &crate::db::Conn, id: Option<i64>) -> ApiResult<Option<i64>> {
    let Some(id) = id else { return Ok(None) };
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM files WHERE id = ?1 AND deleted_at IS NULL",
        [id],
        |r| r.get(0),
    )?;
    if exists == 0 {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "附件不存在或已删除"));
    }
    Ok(Some(id))
}

/// POST /api/v1/applications
pub async fn create(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Json(body): Json<ApplicationInput>,
) -> ApiResult<(StatusCode, Json<Application>)> {
    let days = validate(&body)?;
    let submit = body.submit.unwrap_or(true);
    let conn = state.pool.get()?;
    let attachment = attachment_exists(&conn, body.attachment_id)?;
    let now = util::now_ts();

    let code = if submit {
        Some(next_code(&conn, &util::today().replace('-', ""))?)
    } else {
        None
    };
    let status = if submit { "待审批" } else { "草稿" };

    conn.execute(
        "INSERT INTO applications
           (code, applicant_id, type, start_date, end_date, days, reason, attachment_id, status,
            created_at, submitted_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        rusqlite::params![
            code,
            user.id,
            body.kind,
            body.start,
            body.end,
            days,
            body.reason.trim(),
            attachment,
            status,
            now,
            if submit { Some(now.clone()) } else { None }
        ],
    )?;
    let id = conn.last_insert_rowid();
    add_timeline(
        &conn,
        id,
        &user.name,
        if submit { "提交申请" } else { "保存草稿" },
        None,
    )?;

    audit::write(
        &conn,
        "approval",
        Some(user.id),
        &user.name,
        &format!(
            "{}「{}」{}天",
            if submit { "提交" } else { "保存" },
            body.kind,
            days
        ),
        None,
    );

    Ok((StatusCode::CREATED, Json(load(&conn, id)?)))
}

/// PUT /api/v1/applications/{id}
pub async fn update(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
    Json(body): Json<ApplicationInput>,
) -> ApiResult<Json<Application>> {
    let conn = state.pool.get()?;
    let before = load(&conn, id)?;
    if before.applicant_id != user.id {
        return Err(ApiError::forbidden("NOT_APPLICANT", "只能修改本人提交的申请"));
    }
    if before.status != "草稿" {
        return Err(ApiError::conflict("NOT_DRAFT", "只有草稿状态的申请可以修改"));
    }
    let days = validate(&body)?;
    let attachment = attachment_exists(&conn, body.attachment_id)?;

    conn.execute(
        "UPDATE applications
            SET type = ?1, start_date = ?2, end_date = ?3, days = ?4, reason = ?5, attachment_id = ?6
          WHERE id = ?7",
        rusqlite::params![
            body.kind,
            body.start,
            body.end,
            days,
            body.reason.trim(),
            attachment,
            id
        ],
    )?;
    add_timeline(&conn, id, &user.name, "修改草稿", None)?;

    // 契约里 submit 默认为 true：显式传 true 时顺手提交
    if body.submit == Some(true) {
        submit_inner(&conn, &user, id)?;
    }

    audit::write(
        &conn,
        "approval",
        Some(user.id),
        &user.name,
        &format!("修改申请单 #{}", before.code.clone().unwrap_or_else(|| id.to_string())),
        None,
    );

    Ok(Json(load(&conn, id)?))
}

/// DELETE /api/v1/applications/{id}
pub async fn delete(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let conn = state.pool.get()?;
    let app = load(&conn, id)?;
    if app.applicant_id != user.id {
        return Err(ApiError::forbidden("NOT_APPLICANT", "只能删除本人提交的申请"));
    }
    if app.status != "草稿" {
        return Err(ApiError::conflict("NOT_DRAFT", "只有草稿状态的申请可以删除"));
    }
    conn.execute("DELETE FROM applications WHERE id = ?1", [id])?;
    audit::write(
        &conn,
        "approval",
        Some(user.id),
        &user.name,
        &format!("删除申请草稿 #{}", id),
        None,
    );
    Ok(StatusCode::NO_CONTENT)
}

fn submit_inner(conn: &crate::db::Conn, user: &CurrentUser, id: i64) -> ApiResult<()> {
    let app = load(conn, id)?;
    if app.status != "草稿" {
        return Err(ApiError::conflict("NOT_DRAFT", "只有草稿可以提交"));
    }
    let days = util::days_inclusive(&app.start, &app.end).max(1);
    let code = next_code(conn, &util::today().replace('-', ""))?;
    let now = util::now_ts();
    conn.execute(
        "UPDATE applications SET code = ?1, status = '待审批', days = ?2, submitted_at = ?3 WHERE id = ?4",
        rusqlite::params![code, days, now, id],
    )?;
    // 草稿阶段可能留过"保存草稿"节点，提交时清掉，时间线只保留提交之后的动作
    conn.execute(
        "DELETE FROM application_timeline WHERE application_id = ?1 AND action = '保存草稿'",
        [id],
    )?;
    add_timeline(conn, id, &user.name, "提交申请", None)?;
    Ok(())
}

/// POST /api/v1/applications/{id}/submit
pub async fn submit(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
) -> ApiResult<Json<Application>> {
    let conn = state.pool.get()?;
    let app = load(&conn, id)?;
    if app.applicant_id != user.id {
        return Err(ApiError::forbidden("NOT_APPLICANT", "只能提交本人的申请"));
    }
    if app.status != "草稿" {
        return Err(ApiError::conflict("NOT_DRAFT", "只有草稿可以提交"));
    }
    if util::parse_date(&app.start).is_none()
        || util::parse_date(&app.end).is_none()
        || app.end < app.start
    {
        return Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "INVALID_DATE_RANGE",
            "草稿的日期区间不合法，请先修改",
        ));
    }
    if app.reason.trim().chars().count() < 2 {
        return Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "REASON_TOO_SHORT",
            "申请事由至少 2 个字",
        ));
    }
    submit_inner(&conn, &user, id)?;
    audit::write(
        &conn,
        "approval",
        Some(user.id),
        &user.name,
        &format!("提交申请单 #{}", id),
        None,
    );
    Ok(Json(load(&conn, id)?))
}

/// POST /api/v1/applications/{id}/withdraw
pub async fn withdraw(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
) -> ApiResult<Json<Application>> {
    let conn = state.pool.get()?;
    let app = load(&conn, id)?;
    if app.applicant_id != user.id {
        return Err(ApiError::forbidden("NOT_APPLICANT", "只能撤回本人的申请"));
    }
    if app.status != "待审批" {
        return Err(ApiError::conflict("NOT_WITHDRAWABLE", "只有待审批的申请可以撤回"));
    }
    conn.execute(
        "UPDATE applications SET status = '已撤回', decided_at = ?1 WHERE id = ?2",
        rusqlite::params![util::now_ts(), id],
    )?;
    add_timeline(&conn, id, &user.name, "撤回申请", None)?;
    audit::write(
        &conn,
        "approval",
        Some(user.id),
        &user.name,
        &format!("撤回申请单 #{}", id),
        None,
    );
    Ok(Json(load(&conn, id)?))
}

#[derive(Debug, Deserialize)]
pub struct DecisionInput {
    pub pass: bool,
    pub comment: Option<String>,
}

/// POST /api/v1/applications/{id}/decision
pub async fn decide(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
    Json(body): Json<DecisionInput>,
) -> ApiResult<Json<Application>> {
    let scope = need(&user, "approval.review")?;
    let conn = state.pool.get()?;
    let app = load(&conn, id)?;

    // 自审：即使有审批权也必须拒绝
    if app.applicant_id == user.id {
        return Err(ApiError::forbidden(
            "SELF_REVIEW_FORBIDDEN",
            "不能审批自己提交的申请",
        ));
    }
    let dept: Option<i64> = conn
        .query_row("SELECT dept_id FROM employees WHERE id = ?1", [app.applicant_id], |r| r.get(0))
        .unwrap_or(None);
    if !in_scope(scope, &user, dept) {
        return Err(ApiError::forbidden("OUT_OF_SCOPE", "该申请单不在你的审批范围内"));
    }
    if app.status != "待审批" {
        return Err(ApiError::conflict("ALREADY_DECIDED", "该申请单已被处理"));
    }

    let comment = body.comment.as_deref().map(str::trim).filter(|s| !s.is_empty());
    if !body.pass && comment.is_none() {
        return Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "COMMENT_REQUIRED",
            "驳回时必须填写审批意见",
        ));
    }
    if comment.map(|c| c.chars().count() > 200).unwrap_or(false) {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "审批意见最多 200 个字"));
    }

    let status = if body.pass { "已通过" } else { "已驳回" };
    let now = util::now_ts();
    conn.execute(
        "UPDATE applications SET status = ?1, approver_id = ?2, comment = ?3, decided_at = ?4
          WHERE id = ?5",
        rusqlite::params![status, user.id, comment, now, id],
    )?;
    add_timeline(&conn, id, &user.name, status, comment)?;

    notify(
        &conn,
        app.applicant_id,
        if body.pass { "approved" } else { "rejected" },
        &format!("你的{}申请已{}", app.kind, if body.pass { "通过" } else { "驳回" }),
        "application",
        id,
    )?;

    audit::write(
        &conn,
        "approval",
        Some(user.id),
        &user.name,
        &format!("{status}「{}」的{}申请", app.applicant, app.kind),
        None,
    );

    Ok(Json(load(&conn, id)?))
}
