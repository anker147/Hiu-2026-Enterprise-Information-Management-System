//! 全局应用状态。放在独立模块，避免 handler / 中间件互相引用 main。

use crate::db::Pool;

#[derive(Clone)]
pub struct AppState {
    pub pool: Pool,
}
