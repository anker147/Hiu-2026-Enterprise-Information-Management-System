//! 权限矩阵 —— 与 `frontend/src/lib/permissions.js` 一一对应（PRD §3.1 / §3.3）。
//!
//! 前端那份只用于隐藏按钮；这里是唯一权威。未登记的权限点一律 `None`（fail-closed），
//! 与前端 `scopeOf` 的默认拒绝保持一致，避免"前端藏了、后端放行"。

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scope {
    All,
    Dept,
    /// 仅本人数据
    Mine,
}

use Scope::{All as A, Dept as D, Mine as S};

/// 角色顺序固定：admin / gm / manager / hr / finance / dev / teacher
pub const ROLE_ORDER: [&str; 7] = ["admin", "gm", "manager", "hr", "finance", "dev", "teacher"];

const PERMISSIONS: [(&str, [Option<Scope>; 7]); 14] = [
    ("org.view", [Some(A), Some(A), Some(D), Some(A), Some(A), Some(A), Some(A)]),
    ("org.manage", [Some(A), None, None, None, None, None, None]),
    ("people.view", [Some(A), Some(A), Some(D), Some(A), Some(A), None, None]),
    ("people.manage", [Some(A), None, None, Some(A), None, None, None]),
    ("people.dismiss", [Some(A), None, None, None, None, None, None]),
    ("task.view.all", [Some(A), Some(A), Some(D), None, None, None, None]),
    ("task.assign", [Some(A), Some(A), Some(D), None, None, None, None]),
    ("approval.review", [Some(A), Some(A), Some(D), None, None, None, None]),
    ("notice.publish", [Some(A), Some(A), None, None, None, None, None]),
    ("files.manage", [Some(A), Some(A), None, Some(A), None, None, None]),
    ("attendance.overview", [Some(A), Some(A), Some(D), Some(A), None, None, None]),
    ("stats.view", [Some(A), Some(A), Some(D), Some(A), Some(A), Some(S), Some(S)]),
    ("logs.view", [Some(A), None, None, None, None, None, None]),
    ("accounts.manage", [Some(A), None, None, None, None, None, None]),
];

pub fn scope_of(role: &str, key: &str) -> Option<Scope> {
    let idx = ROLE_ORDER.iter().position(|r| *r == role)?;
    PERMISSIONS
        .iter()
        .find(|(k, _)| *k == key)
        .and_then(|(_, scopes)| scopes[idx])
}

#[allow(dead_code)]
pub fn can(role: &str, key: &str) -> bool {
    scope_of(role, key).is_some()
}

pub fn role_label(role: &str) -> &'static str {
    match role {
        "admin" => "管理员",
        "gm" => "总经理",
        "manager" => "部门经理",
        "hr" => "人力",
        "finance" => "财务",
        "dev" => "程序员",
        "teacher" => "教师",
        _ => "未知角色",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matrix_matches_frontend() {
        // 抽查几条最容易写错的边界
        assert_eq!(scope_of("manager", "people.view"), Some(Scope::Dept));
        assert_eq!(scope_of("manager", "people.manage"), None);
        assert_eq!(scope_of("dev", "people.view"), None);
        assert_eq!(scope_of("finance", "stats.view"), Some(Scope::All));
        assert_eq!(scope_of("dev", "stats.view"), Some(Scope::Mine));
        assert_eq!(scope_of("hr", "logs.view"), None);
        assert_eq!(scope_of("admin", "unknown.key"), None);
        assert_eq!(scope_of("ghost", "org.view"), None);
    }
}
