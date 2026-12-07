//! SQLite 连接池与建库。
//!
//! 设计取舍：
//! - 用 r2d2 做池，一次请求拿一条连接；SQLite 单写多读，WAL 模式下读写不互斥。
//! - 启动时执行 `migrations/001_init.sql`（全部 `IF NOT EXISTS`，可重复执行）。
//! - 表为空时灌入演示数据，保证前端一接上就有内容，不用先手工造数。

use r2d2_sqlite::SqliteConnectionManager;
use std::path::{Path, PathBuf};

pub type Pool = r2d2::Pool<SqliteConnectionManager>;
pub type Conn = r2d2::PooledConnection<SqliteConnectionManager>;

pub fn init(db_path: &Path) -> Result<Pool, Box<dyn std::error::Error>> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent)?;
    }

    let manager = SqliteConnectionManager::file(db_path).with_init(|c| {
        c.execute_batch(
            "PRAGMA foreign_keys = ON;
             PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA busy_timeout = 5000;",
        )
    });

    let pool = r2d2::Pool::builder().max_size(8).build(manager)?;

    {
        let conn = pool.get()?;
        conn.execute_batch(include_str!("../migrations/001_init.sql"))?;
    }

    Ok(pool)
}

/// 数据库文件默认位置：`backend/data/eims.db`（相对 `backend/` 运行目录）。
/// 可用 `EIMS_DB` 覆盖，测试时指向临时文件。
pub fn default_path() -> PathBuf {
    if let Ok(p) = std::env::var("EIMS_DB") {
        return PathBuf::from(p);
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("data")
        .join("eims.db")
}

/// 运行期数据目录（与 db 同级），存放上传文件与头像
pub fn data_dir() -> PathBuf {
    default_path()
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("data"))
}

pub fn upload_dir() -> PathBuf {
    data_dir().join("uploads")
}

pub fn avatar_dir() -> PathBuf {
    data_dir().join("avatars")
}

/// 首次使用时建目录，失败不致命（上传时会再报具体错误）
pub fn ensure_dirs() {
    let _ = std::fs::create_dir_all(upload_dir());
    let _ = std::fs::create_dir_all(avatar_dir());
}
