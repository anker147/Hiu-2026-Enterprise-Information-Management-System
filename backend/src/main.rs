//! Hiu EIMS 后端入口。
//!
//! 启动：`cargo run`（默认监听 127.0.0.1:8080）
//! 环境变量：
//!   EIMS_ADDR          监听地址，默认 127.0.0.1:8080
//!   EIMS_DB            SQLite 文件路径，默认 backend/data/eims.db
//!   EIMS_CORS_ORIGINS  允许的前端源，逗号分隔，默认 http://localhost:5173,http://127.0.0.1:5173
//!   RUST_LOG           日志级别，默认 info

mod audit;
mod auth;
mod common;
mod db;
mod error;
mod perm;
mod routes;
mod seed;
mod state;
mod util;

use axum::http::{header, HeaderValue, Method};
use state::AppState;
use tower_http::{
    cors::CorsLayer,
    trace::{DefaultMakeSpan, DefaultOnResponse, TraceLayer},
};
use tracing::Level;

fn cors_layer() -> CorsLayer {
    let raw = std::env::var("EIMS_CORS_ORIGINS")
        .unwrap_or_else(|_| "http://localhost:5173,http://127.0.0.1:5173".to_string());

    let origins: Vec<HeaderValue> = raw
        .split(',')
        .filter_map(|s| s.trim().parse::<HeaderValue>().ok())
        .collect();

    // 带 Cookie 的跨域不能把 method/header 写成 `*`，必须显式列举，否则浏览器直接拒。
    CorsLayer::new()
        .allow_origin(origins)
        .allow_credentials(true)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            header::CONTENT_TYPE,
            header::ACCEPT,
            header::AUTHORIZATION,
            header::HeaderName::from_static("x-requested-with"),
        ])
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,tower_http=info".into()),
        )
        .with_target(false)
        .init();

    let db_path = db::default_path();
    let pool = db::init(&db_path)?;
    db::ensure_dirs();
    {
        let mut conn = pool.get()?;
        seed::ensure(&mut conn)?;
    }

    let addr = std::env::var("EIMS_ADDR").unwrap_or_else(|_| "127.0.0.1:8080".to_string());
    let app = routes::build(AppState { pool })
        .layer(cors_layer())
        .layer(
            TraceLayer::new_for_http()
                .make_span_with(DefaultMakeSpan::new().level(Level::INFO))
                .on_response(DefaultOnResponse::new().level(Level::INFO)),
        );

    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!("数据库: {}", db_path.display());
    tracing::info!("EIMS 后端已启动: http://{addr}/api/v1");
    tracing::info!("演示账号: admin / manager / hr / gm / finance / dev / teacher，口令均为 admin123");

    axum::serve(listener, app).await?;
    Ok(())
}
