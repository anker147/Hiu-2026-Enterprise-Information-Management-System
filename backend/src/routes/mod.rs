//! 路由装配。
//!
//! 只有 `/api/v1/auth/login` 是公开的；其余接口统一挂在 `require_auth` 中间件之后，
//! 与契约的全局 `security: [{ cookieAuth: [] }]` 对应（fail-closed：
//! 新加的路由默认进 protected 分组，忘记鉴权也不会裸奔）。
//!
//! 权限点不在路由层做匹配，而是在每个 handler 内用 `common::need(role, key)` 断言——
//! 因为同一个路径下不同动作的范围可能不同（如 `/applications` 的 `mine` 对所有人开放，
//! 而 `inbox` 只有审批权角色可用）。

pub mod apps;
pub mod attendance;
pub mod auth;
pub mod dashboard;
pub mod files;
pub mod logs;
pub mod notices;
pub mod org;
pub mod people;
pub mod prefs;
pub mod search;
pub mod stats;
pub mod system;
pub mod tasks;

use crate::{auth::require_auth, error::ApiError, state::AppState};
use axum::{
    extract::DefaultBodyLimit,
    middleware,
    routing::{delete, get, patch, post, put},
    Router,
};

pub fn build(state: AppState) -> Router {
    let protected = Router::new()
        // ---- 认证 ----
        .route("/api/v1/auth/me", get(auth::me))
        .route("/api/v1/auth/password", post(auth::change_password))
        // ---- 偏好 ----
        .route("/api/v1/users/me/preferences", get(prefs::get).put(prefs::update))
        // ---- 工作台 ----
        .route("/api/v1/dashboard/summary", get(dashboard::summary))
        // ---- 组织 ----
        .route(
            "/api/v1/departments",
            get(org::list).post(org::create),
        )
        .route(
            "/api/v1/departments/:id",
            put(org::update).delete(org::delete),
        )
        // ---- 人员 ----
        .route("/api/v1/employees", get(people::list).post(people::create))
        .route(
            "/api/v1/employees/:id",
            get(people::get).put(people::update),
        )
        .route("/api/v1/employees/:id/dismiss", post(people::dismiss))
        .route("/api/v1/employees/:id/account", patch(people::account))
        .route("/api/v1/employees/:id/avatar", put(people::avatar))
        .route("/api/v1/avatars/:name", get(people::avatar_file))
        // ---- 审批 ----
        .route(
            "/api/v1/applications",
            get(apps::list).post(apps::create),
        )
        .route(
            "/api/v1/applications/:id",
            get(apps::get).put(apps::update).delete(apps::delete),
        )
        .route("/api/v1/applications/:id/submit", post(apps::submit))
        .route("/api/v1/applications/:id/withdraw", post(apps::withdraw))
        .route("/api/v1/applications/:id/decision", post(apps::decide))
        // ---- 任务 ----
        .route("/api/v1/tasks", get(tasks::list).post(tasks::create))
        .route("/api/v1/tasks/:id", get(tasks::get))
        .route(
            "/api/v1/tasks/:id/reports",
            get(tasks::reports).post(tasks::report),
        )
        // ---- 公告 / 通知 ----
        .route("/api/v1/notices", get(notices::list).post(notices::create))
        .route("/api/v1/notices/read-all", post(notices::read_all))
        .route("/api/v1/notices/:id", delete(notices::revoke))
        .route("/api/v1/notices/:id/pin", patch(notices::pin))
        .route("/api/v1/notices/:id/read", post(notices::read))
        .route("/api/v1/notifications", get(notices::notifications))
        // ---- 考勤 ----
        .route("/api/v1/attendance/mine", get(attendance::mine))
        .route("/api/v1/attendance/check-in", post(attendance::check_in))
        .route("/api/v1/attendance/overview", get(attendance::overview))
        // ---- 统计 ----
        .route("/api/v1/stats/attendance", get(stats::attendance))
        .route("/api/v1/stats/departments", get(stats::departments))
        .route(
            "/api/v1/stats/attendance-abnormal",
            get(stats::abnormal),
        )
        .route("/api/v1/stats/tasks", get(stats::tasks))
        .route("/api/v1/stats/applications", get(stats::applications))
        .route("/api/v1/stats/monthly", get(stats::monthly))
        // ---- 资料库 ----
        .route("/api/v1/files", get(files::list).post(files::upload))
        .route("/api/v1/files/summary", get(files::summary))
        .route("/api/v1/files/graph", get(files::graph))
        .route("/api/v1/files/:id/raw", get(files::download))
        .route("/api/v1/files/:id", delete(files::delete))
        .route("/api/v1/folders", post(files::create_folder))
        // ---- 日志 / 搜索 ----
        .route("/api/v1/logs", get(logs::list))
        .route("/api/v1/search", get(search::search))
        // ---- 运维 ----
        .route("/api/v1/system/reset-demo", post(system::reset_demo))
        // 上传走 multipart，axum 默认 2MB 不够（单文件上限 20MB）
        .layer(DefaultBodyLimit::max(25 * 1024 * 1024))
        .layer(middleware::from_fn_with_state(state.clone(), require_auth))
        .with_state(state.clone());

    let public = Router::new()
        .route("/api/v1/auth/login", post(auth::login))
        // 登出必须幂等：无 Cookie / 已失效会话也要 204，因此放在鉴权中间件之外
        .route("/api/v1/auth/logout", post(auth::logout))
        .with_state(state);

    public
        .merge(protected)
        // 未知接口也返回统一错误结构，避免前端拿到 HTML
        .fallback(|| async { ApiError::not_found("接口不存在") })
}
