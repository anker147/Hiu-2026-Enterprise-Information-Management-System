//! 审计日志写入。
//!
//! 契约里 `/logs` 只有 GET，没有任何"前端写日志"的接口——所有留痕由业务接口内部落库，
//! 前端 `stores/logs.js` 的 `write()` 接 API 后必须删掉（见 AGENTS.md 与接口清单第 3 条）。
//!
//! 这里刻意做成 best-effort：写日志失败不能让主业务失败，但会打 warn。

use crate::{db::Conn, util};

pub fn write(conn: &Conn, domain: &str, actor_id: Option<i64>, actor: &str, text: &str, ip: Option<&str>) {
    let result = conn.execute(
        "INSERT INTO logs (domain, actor_id, actor, text, ip, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        rusqlite::params![domain, actor_id, actor, text, ip, util::now_ts()],
    );
    if let Err(e) = result {
        tracing::warn!(error = %e, domain, "审计日志写入失败");
    }
}

/// 从请求头取客户端 IP（直连取 socket，代理场景取 X-Forwarded-For 首段）
pub fn client_ip(headers: &axum::http::HeaderMap) -> Option<String> {
    headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(|s| s.trim().to_string())
        .or_else(|| {
            headers
                .get("x-real-ip")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string())
        })
}
