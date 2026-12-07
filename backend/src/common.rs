//! 跨模块共用的小工具：分页、权限断言、员工 DTO、通知落库、文件名编码。
//!
//! 放在一处的原因：这些口径一旦分散实现就一定会漂移。尤其是
//! - 分页：契约统一 `?page=&page_size=` → `{ total, items }`
//! - 权限：未登记权限点必须拒绝，不能用 `unwrap_or(false)` 蒙混
//! - 员工：列表 / 详情 / 考勤名册 / 搜索四处返回同一形状，只允许脱敏策略不同

use crate::{
    auth::CurrentUser,
    db::Conn,
    error::{ApiError, ApiResult},
    perm::{scope_of, Scope},
    util,
};
use rusqlite::Row;
use serde::Serialize;

// ---------------------------------------------------------------------------
// 查询参数
// ---------------------------------------------------------------------------

/// 把 `?x=` 的空串统一视为"未提供"，避免前端清空筛选时触发 400
pub fn param(v: Option<&str>) -> Option<String> {
    v.map(str::trim).filter(|s| !s.is_empty()).map(|s| s.to_string())
}

pub fn param_i64(v: Option<&str>) -> Option<i64> {
    param(v).and_then(|s| s.parse::<i64>().ok())
}

pub fn param_bool(v: Option<&str>) -> Option<bool> {
    match param(v).as_deref() {
        Some("true") | Some("1") => Some(true),
        Some("false") | Some("0") => Some(false),
        _ => None,
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Paging {
    pub page: i64,
    pub page_size: i64,
}

impl Paging {
    pub fn new(page: Option<&str>, page_size: Option<&str>) -> Self {
        let page = param_i64(page).unwrap_or(1).clamp(1, 100_000);
        let page_size = param_i64(page_size).unwrap_or(10).clamp(1, 100);
        Self { page, page_size }
    }

    pub fn limit(&self) -> i64 {
        self.page_size
    }

    pub fn offset(&self) -> i64 {
        (self.page - 1) * self.page_size
    }
}

// ---------------------------------------------------------------------------
// 权限
// ---------------------------------------------------------------------------

/// 取权限范围；无权限直接 403（fail-closed）。
pub fn need(user: &CurrentUser, key: &str) -> ApiResult<Scope> {
    scope_of(&user.role, key)
        .ok_or_else(|| ApiError::forbidden("OUT_OF_SCOPE", "当前角色无权访问该资源"))
}

pub fn has(user: &CurrentUser, key: &str) -> bool {
    scope_of(&user.role, key).is_some()
}

/// 不报错的版本：供搜索这类"没权限就少一组结果"的场景
pub fn need_optional(user: &CurrentUser, key: &str) -> Option<Scope> {
    scope_of(&user.role, key)
}

/// 审批 / 任务的数据范围判定：`all` 全放行，`department` 比对部门，其余拒绝
pub fn in_scope(scope: Scope, user: &CurrentUser, dept_id: Option<i64>) -> bool {
    match scope {
        Scope::All => true,
        Scope::Dept => match (user.dept_id, dept_id) {
            (Some(a), Some(b)) => a == b,
            _ => false,
        },
        Scope::Mine => false,
    }
}

// ---------------------------------------------------------------------------
// 员工 DTO
// ---------------------------------------------------------------------------

/// 员工列表 / 详情 / 名册统一列顺序，配套 `map_employee`
pub const EMP_COLS: &str = "e.id, e.name, e.role, e.role_label, e.dept_id, COALESCE(d.name, ''),
     e.position, e.state, e.hired, e.username, e.phone, e.email, e.avatar, e.account_state,
     e.must_change_pwd";
pub const EMP_FROM: &str = "FROM employees e LEFT JOIN departments d ON d.id = e.dept_id";

#[derive(Debug, Serialize)]
pub struct HistoryEntry {
    pub at: String,
    pub text: String,
}

#[derive(Debug, Serialize)]
pub struct EmployeeDto {
    pub id: i64,
    pub name: String,
    pub role: String,
    pub role_label: String,
    pub dept_id: Option<i64>,
    pub dept: String,
    pub position: String,
    pub state: String,
    pub hired: String,
    pub username: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub avatar: Option<String>,
    pub account_state: String,
    pub must_change_pwd: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub history: Option<Vec<HistoryEntry>>,
}

impl EmployeeDto {
    /// 无 `people.manage` 权限时手机号脱敏（契约要求 `138****6621`）
    pub fn mask_phone(&mut self) {
        if let Some(p) = &self.phone {
            let digits: Vec<char> = p.chars().collect();
            if digits.len() >= 7 {
                let head: String = digits.iter().take(3).collect();
                let tail: String = digits.iter().skip(digits.len() - 4).collect();
                self.phone = Some(format!("{head}****{tail}"));
            }
        }
    }
}

pub fn map_employee(r: &Row) -> rusqlite::Result<EmployeeDto> {
    Ok(EmployeeDto {
        id: r.get(0)?,
        name: r.get(1)?,
        role: r.get(2)?,
        role_label: r.get(3)?,
        dept_id: r.get(4)?,
        dept: r.get(5)?,
        position: r.get(6)?,
        state: r.get(7)?,
        hired: r.get(8)?,
        username: r.get(9)?,
        phone: r.get(10)?,
        email: r.get(11)?,
        avatar: r.get(12)?,
        account_state: r.get(13)?,
        must_change_pwd: r.get::<_, i64>(14)? != 0,
        history: None,
    })
}

pub fn load_employee(conn: &Conn, id: i64) -> ApiResult<EmployeeDto> {
    let mut emp = conn
        .query_row(
            &format!("SELECT {EMP_COLS} {EMP_FROM} WHERE e.id = ?1"),
            [id],
            map_employee,
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => ApiError::not_found("员工不存在"),
            other => other.into(),
        })?;

    let mut stmt = conn.prepare(
        "SELECT at, text FROM employee_history WHERE employee_id = ?1 ORDER BY at ASC, id ASC",
    )?;
    let rows = stmt.query_map([id], |r| {
        Ok(HistoryEntry { at: r.get(0)?, text: r.get(1)? })
    })?;
    emp.history = Some(rows.collect::<Result<Vec<_>, _>>()?);
    Ok(emp)
}

pub fn push_history(conn: &Conn, employee_id: i64, text: &str) -> ApiResult<()> {
    conn.execute(
        "INSERT INTO employee_history (employee_id, at, text) VALUES (?1, ?2, ?3)",
        rusqlite::params![employee_id, util::today(), text],
    )?;
    Ok(())
}

// ---------------------------------------------------------------------------
// 通知
// ---------------------------------------------------------------------------

pub fn notify(
    conn: &Conn,
    employee_id: i64,
    kind: &str,
    title: &str,
    ref_type: &str,
    ref_id: i64,
) -> ApiResult<()> {
    conn.execute(
        "INSERT INTO notifications (employee_id, kind, title, ref_type, ref_id, at, read)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0)",
        rusqlite::params![employee_id, kind, title, ref_type, ref_id, util::now_ts()],
    )?;
    Ok(())
}

// ---------------------------------------------------------------------------
// 文本 / 编码
// ---------------------------------------------------------------------------

/// RFC 5987 的 `filename*=UTF-8''...`，中文文件名下载时不能直接塞进 header
pub fn rfc5987(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 3);
    for b in input.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                out.push(*b as char)
            }
            other => out.push_str(&format!("%{other:02X}")),
        }
    }
    out
}

/// 整数百分比（四舍五入），除零返回 0
pub fn pct_int(part: i64, whole: i64) -> i64 {
    if whole <= 0 {
        0
    } else {
        ((part as f64 / whole as f64) * 100.0).round() as i64
    }
}
