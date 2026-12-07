//! 资料库：文件元数据、上传下载、容量水位、关联图谱、自建文件夹。
//! 契约：docs/openapi.yaml → tag「资料库」
//!
//! 上传校验全部在服务端复核，不信任前端结论：
//! 扩展名白名单 → 体积 → 文件名合法性 → 分类存在 → 容量 → 魔数嗅探。
//! 落盘用 UUID 文件名，原始文件名只存库；下载必须走会话校验，不暴露裸链。

use crate::{
    audit,
    auth::CurrentUser,
    common::{need, param, rfc5987, Paging},
    error::{ApiError, ApiResult},
    perm::Scope,
    state::AppState,
    util,
};
use axum::{
    body::Body,
    extract::{Extension, Multipart, Path, Query, State},
    http::{header, StatusCode},
    response::Response,
    Json,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

const QUOTA_BYTES: i64 = 1024 * 1024 * 1024;
const MAX_FILE_BYTES: usize = 20 * 1024 * 1024;
const ALLOWED_EXT: [&str; 18] = [
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "csv", "png", "jpg", "jpeg",
    "webp", "gif", "zip", "7z", "mp4",
];

#[derive(Debug, Serialize)]
pub struct FileRecord {
    pub id: i64,
    pub name: String,
    pub cat: String,
    pub bytes: i64,
    pub owner_id: Option<i64>,
    pub owner: String,
    pub at: String,
    pub tags: Vec<String>,
    pub refs: Vec<i64>,
}

fn tags_of(conn: &crate::db::Conn, id: i64) -> ApiResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT tag FROM file_tags WHERE file_id = ?1 ORDER BY tag")?;
    let rows = stmt.query_map([id], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

fn refs_of(conn: &crate::db::Conn, id: i64) -> ApiResult<Vec<i64>> {
    let mut stmt = conn.prepare("SELECT ref FROM file_refs WHERE file_id = ?1 ORDER BY ref")?;
    let rows = stmt.query_map([id], |r| r.get::<_, i64>(0))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

fn load(conn: &crate::db::Conn, id: i64) -> ApiResult<FileRecord> {
    let rec = conn
        .query_row(
            "SELECT f.id, f.name, f.cat, f.bytes, f.owner_id, COALESCE(e.name, '系统'), f.at
               FROM files f LEFT JOIN employees e ON e.id = f.owner_id
              WHERE f.id = ?1 AND f.deleted_at IS NULL",
            [id],
            |r| {
                Ok(FileRecord {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    cat: r.get(2)?,
                    bytes: r.get(3)?,
                    owner_id: r.get(4)?,
                    owner: r.get(5)?,
                    at: r.get(6)?,
                    tags: Vec::new(),
                    refs: Vec::new(),
                })
            },
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => ApiError::not_found("文件不存在"),
            other => other.into(),
        })?;
    let mut rec = rec;
    rec.tags = tags_of(conn, id)?;
    rec.refs = refs_of(conn, id)?;
    Ok(rec)
}

// ---------------------------------------------------------------------------
// 列表
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    pub cat: Option<String>,
    pub keyword: Option<String>,
    pub page: Option<String>,
    pub page_size: Option<String>,
}

/// GET /api/v1/files
pub async fn list(
    State(state): State<AppState>,
    Extension(_user): Extension<CurrentUser>,
    Query(q): Query<ListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let paging = Paging::new(q.page.as_deref(), q.page_size.as_deref());
    let cat = param(q.cat.as_deref());
    let keyword = param(q.keyword.as_deref()).map(|k| format!("%{k}%"));

    let conn = state.pool.get()?;
    let total: i64 = conn.query_row(
        "SELECT COUNT(*) FROM files f LEFT JOIN employees e ON e.id = f.owner_id
          WHERE f.deleted_at IS NULL
            AND (?1 IS NULL OR f.cat = ?1)
            AND (?2 IS NULL OR f.name LIKE ?2 OR COALESCE(e.name, '') LIKE ?2)",
        rusqlite::params![cat, keyword],
        |r| r.get(0),
    )?;

    let mut stmt = conn.prepare(
        "SELECT f.id, f.name, f.cat, f.bytes, f.owner_id, COALESCE(e.name, '系统'), f.at
           FROM files f LEFT JOIN employees e ON e.id = f.owner_id
          WHERE f.deleted_at IS NULL
            AND (?1 IS NULL OR f.cat = ?1)
            AND (?2 IS NULL OR f.name LIKE ?2 OR COALESCE(e.name, '') LIKE ?2)
          ORDER BY f.at DESC, f.id DESC
          LIMIT ?3 OFFSET ?4",
    )?;
    let mut items: Vec<FileRecord> = stmt
        .query_map(
            rusqlite::params![cat, keyword, paging.limit(), paging.offset()],
            |r| {
                Ok(FileRecord {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    cat: r.get(2)?,
                    bytes: r.get(3)?,
                    owner_id: r.get(4)?,
                    owner: r.get(5)?,
                    at: r.get(6)?,
                    tags: Vec::new(),
                    refs: Vec::new(),
                })
            },
        )?
        .collect::<Result<Vec<_>, _>>()?;
    for item in &mut items {
        item.tags = tags_of(&conn, item.id)?;
        item.refs = refs_of(&conn, item.id)?;
    }

    Ok(Json(serde_json::json!({ "total": total, "items": items })))
}

// ---------------------------------------------------------------------------
// 容量与分类
// ---------------------------------------------------------------------------

/// GET /api/v1/files/summary
pub async fn summary(
    State(state): State<AppState>,
    Extension(_user): Extension<CurrentUser>,
) -> ApiResult<Json<serde_json::Value>> {
    let conn = state.pool.get()?;
    let used: i64 = conn.query_row(
        "SELECT COALESCE(SUM(bytes), 0) FROM files WHERE deleted_at IS NULL",
        [],
        |r| r.get(0),
    )?;
    let pct = ((used as f64 / QUOTA_BYTES as f64) * 1000.0).round() / 10.0;
    let level = if pct >= 90.0 {
        "danger"
    } else if pct >= 80.0 {
        "warn"
    } else {
        "ok"
    };

    let mut folders: Vec<serde_json::Value> = Vec::new();
    // 系统分类：来自已上传文件的 cat（整数 id 由服务端稳定下发）
    {
        let mut stmt = conn.prepare(
            "SELECT cat, COUNT(*), MAX(substr(at, 1, 10)) FROM files
              WHERE deleted_at IS NULL AND cat <> ''
              GROUP BY cat ORDER BY COUNT(*) DESC, cat ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, Option<String>>(2)?,
            ))
        })?;
        for (idx, row) in rows.enumerate() {
            let (name, count, updated) = row?;
            folders.push(serde_json::json!({
                "id": (idx + 1) as i64,
                "name": name,
                "count": count,
                "updated": updated,
            }));
        }
    }
    // 自建文件夹：id 用 `custom:<id>`
    {
        let mut stmt = conn.prepare("SELECT id, name, created_at FROM folders ORDER BY id")?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        for row in rows {
            let (id, name, created) = row?;
            let (count, updated): (i64, Option<String>) = conn.query_row(
                "SELECT COUNT(*), MAX(substr(at, 1, 10)) FROM files
                  WHERE deleted_at IS NULL AND cat = ?1",
                [&name],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            folders.push(serde_json::json!({
                "id": format!("custom:{id}"),
                "name": name,
                "count": count,
                "updated": updated.unwrap_or_else(|| created.chars().take(10).collect()),
            }));
        }
    }

    Ok(Json(serde_json::json!({
        "used_bytes": used,
        "total_bytes": QUOTA_BYTES,
        "pct": pct,
        "level": level,
        "folders": folders,
    })))
}

/// GET /api/v1/files/graph
pub async fn graph(
    State(state): State<AppState>,
    Extension(_user): Extension<CurrentUser>,
) -> ApiResult<Json<serde_json::Value>> {
    let conn = state.pool.get()?;
    let mut stmt = conn.prepare(
        "SELECT id, name, cat FROM files WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 40",
    )?;
    let nodes: Vec<(i64, String, String)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    let ids: Vec<i64> = nodes.iter().map(|(id, _, _)| *id).collect();

    let mut edges: Vec<serde_json::Value> = Vec::new();
    let mut seen: HashMap<(i64, i64), ()> = HashMap::new();
    let mut push_edge = |a: i64, b: i64, w: f64, label: &str, edges: &mut Vec<serde_json::Value>| {
        if a == b || !ids.contains(&a) || !ids.contains(&b) {
            return;
        }
        let key = if a < b { (a, b) } else { (b, a) };
        if seen.insert(key, ()).is_none() {
            edges.push(serde_json::json!({
                "source": key.0, "target": key.1, "w": w, "label": label,
            }));
        }
    };

    // 1) 显式引用
    {
        let mut ref_stmt = conn.prepare("SELECT r.file_id, r.ref FROM file_refs r
              JOIN files f ON f.id = r.file_id AND f.deleted_at IS NULL")?;
        let rows = ref_stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))?;
        for row in rows {
            let (a, b) = row?;
            push_edge(a, b, 1.0, "引用", &mut edges);
        }
    }

    // 2) 共同标签（同标签的文件两两相连，强度随标签命中数递增）
    {
        let mut tag_stmt = conn.prepare(
            "SELECT t.tag, t.file_id FROM file_tags t
               JOIN files f ON f.id = t.file_id AND f.deleted_at IS NULL
              ORDER BY t.tag",
        )?;
        let rows = tag_stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?;
        let mut by_tag: HashMap<String, Vec<i64>> = HashMap::new();
        for row in rows {
            let (tag, id) = row?;
            by_tag.entry(tag).or_default().push(id);
        }
        for (tag, list) in by_tag {
            if list.len() < 2 {
                continue;
            }
            let w = ((0.4 + 0.1 * list.len() as f64) * 10.0).min(10.0).round() / 10.0;
            for i in 0..list.len() {
                for j in (i + 1)..list.len() {
                    let label = format!("标签：{tag}");
                    push_edge(list[i], list[j], w.min(1.0), &label, &mut edges);
                }
            }
        }
    }

    let nodes: Vec<serde_json::Value> = nodes
        .into_iter()
        .map(|(id, name, cat)| serde_json::json!({ "id": id, "name": name, "cat": cat }))
        .collect();

    Ok(Json(serde_json::json!({ "nodes": nodes, "edges": edges })))
}

// ---------------------------------------------------------------------------
// 上传 / 下载 / 删除
// ---------------------------------------------------------------------------

fn ext_of(name: &str) -> Option<String> {
    name.rsplit('.').next().map(|e| e.to_lowercase()).filter(|e| e != name)
}

fn filename_ok(name: &str) -> bool {
    if name.is_empty() || name.chars().count() > 255 {
        return false;
    }
    if name.ends_with('.') || name.ends_with(' ') {
        return false;
    }
    !name.chars().any(|c| {
        matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control()
    })
}

/// 魔数嗅探：返回声明的 MIME 是否与内容一致。纯文本类没有魔数，直接放行。
fn sniff_ok(ext: &str, b: &[u8]) -> bool {
    match ext {
        "pdf" => b.starts_with(b"%PDF"),
        "png" => b.starts_with(b"\x89PNG"),
        "jpg" | "jpeg" => b.starts_with(&[0xFF, 0xD8, 0xFF]),
        "gif" => b.starts_with(b"GIF8"),
        "webp" => b.len() > 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP",
        "zip" | "docx" | "xlsx" | "pptx" => b.starts_with(b"PK\x03\x04") || b.starts_with(b"PK\x05\x06"),
        "7z" => b.starts_with(&[0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C]),
        "mp4" => b.len() > 12 && &b[4..8] == b"ftyp",
        // doc/xls/ppt 是 OLE 复合文档
        "doc" | "xls" | "ppt" => b.starts_with(&[0xD0, 0xCF, 0x11, 0xE0]),
        // 文本类无固定魔数
        _ => true,
    }
}

fn mime_of(ext: &str) -> &'static str {
    match ext {
        "pdf" => "application/pdf",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "mp4" => "video/mp4",
        "zip" => "application/zip",
        "7z" => "application/x-7z-compressed",
        "txt" | "md" => "text/plain; charset=utf-8",
        "csv" => "text/csv; charset=utf-8",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "ppt" => "application/vnd.ms-powerpoint",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        _ => "application/octet-stream",
    }
}

fn folder_names(conn: &crate::db::Conn) -> ApiResult<Vec<String>> {
    let mut names: Vec<String> = {
        let mut stmt =
            conn.prepare("SELECT DISTINCT cat FROM files WHERE deleted_at IS NULL AND cat <> ''")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    {
        let mut stmt = conn.prepare("SELECT name FROM folders")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        names.extend(rows.collect::<Result<Vec<_>, _>>()?);
    }
    Ok(names)
}

/// POST /api/v1/files
pub async fn upload(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    mut multipart: Multipart,
) -> ApiResult<(StatusCode, Json<FileRecord>)> {
    need(&user, "files.manage")?;

    let mut payload: Option<(String, Vec<u8>)> = None;
    let mut category = String::new();
    while let Some(field) = multipart.next_field().await.map_err(|e| {
        ApiError::bad_request("INVALID_MULTIPART", format!("表单解析失败：{e}"))
    })? {
        match field.name() {
            Some("file") => {
                let name = field.file_name().unwrap_or("").to_string();
                let bytes = field.bytes().await.map_err(|e| {
                    ApiError::bad_request("INVALID_MULTIPART", format!("读取文件失败：{e}"))
                })?;
                payload = Some((name, bytes.to_vec()));
            }
            Some("category") => {
                category = field.text().await.unwrap_or_default().trim().to_string();
            }
            _ => {}
        }
    }

    let (name, bytes) =
        payload.ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "缺少 file 字段"))?;
    if bytes.is_empty() {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "文件内容为空"));
    }
    if bytes.len() > MAX_FILE_BYTES {
        return Err(ApiError::bad_request(
            "FILE_TOO_LARGE",
            format!("单文件不得超过 20MB（当前 {}MB）", bytes.len() / 1024 / 1024),
        ));
    }
    if !filename_ok(&name) {
        return Err(ApiError::bad_request("INVALID_FILENAME", "文件名包含非法字符"));
    }
    let ext = ext_of(&name).ok_or_else(|| {
        ApiError::bad_request("UNSUPPORTED_TYPE", "文件缺少扩展名")
    })?;
    if !ALLOWED_EXT.contains(&ext.as_str()) {
        return Err(ApiError::bad_request(
            "UNSUPPORTED_TYPE",
            format!("不支持的文件类型 .{ext}"),
        ));
    }
    if !sniff_ok(&ext, &bytes) {
        return Err(ApiError::bad_request(
            "UNSUPPORTED_TYPE",
            "文件内容与扩展名不一致",
        ));
    }

    let conn = state.pool.get()?;
    let cats = folder_names(&conn)?;
    if category.is_empty() || !cats.iter().any(|c| c == &category) {
        return Err(ApiError::bad_request(
            "VALIDATION_ERROR",
            "目标分类不存在，请先在资料库中创建",
        ));
    }

    let used: i64 = conn.query_row(
        "SELECT COALESCE(SUM(bytes), 0) FROM files WHERE deleted_at IS NULL",
        [],
        |r| r.get(0),
    )?;
    if used + bytes.len() as i64 > QUOTA_BYTES {
        return Err(ApiError::conflict("CAPACITY_EXCEEDED", "资料库容量不足"));
    }

    let _ = std::fs::create_dir_all(crate::db::upload_dir());
    let stored = format!("{}.{ext}", uuid::Uuid::new_v4());
    let path = crate::db::upload_dir().join(&stored);
    std::fs::write(&path, &bytes)
        .map_err(|e| ApiError::internal(format!("文件落盘失败: {e}")))?;

    conn.execute(
        "INSERT INTO files (name, cat, bytes, owner_id, at, storage_path, mime)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        rusqlite::params![
            name,
            category,
            bytes.len() as i64,
            user.id,
            util::now_ts(),
            stored,
            mime_of(&ext)
        ],
    )?;
    let id = conn.last_insert_rowid();

    audit::write(
        &conn,
        "system",
        Some(user.id),
        &user.name,
        &format!("上传文件「{name}」到「{category}」"),
        None,
    );

    Ok((StatusCode::CREATED, Json(load(&conn, id)?)))
}

/// GET /api/v1/files/{id}/raw
pub async fn download(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
) -> ApiResult<Response> {
    let conn = state.pool.get()?;
    let (name, stored, mime): (String, Option<String>, Option<String>) = conn
        .query_row(
            "SELECT name, storage_path, mime FROM files WHERE id = ?1 AND deleted_at IS NULL",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => ApiError::not_found("文件不存在"),
            other => other.into(),
        })?;

    let Some(stored) = stored else {
        return Err(ApiError::not_found("该文件没有可下载的实体内容"));
    };
    if stored.contains("..") || stored.contains('/') || stored.contains('\\') {
        return Err(ApiError::not_found("文件不存在"));
    }
    let path = crate::db::upload_dir().join(&stored);
    let bytes = std::fs::read(&path).map_err(|_| ApiError::not_found("文件内容已丢失"))?;

    audit::write(
        &conn,
        "system",
        Some(user.id),
        &user.name,
        &format!("下载文件「{name}」"),
        None,
    );

    let content_type = mime.unwrap_or_else(|| "application/octet-stream".to_string());
    let disposition = format!(
        "attachment; filename=\"{}\"; filename*=UTF-8''{}",
        rfc5987(&name),
        rfc5987(&name)
    );

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CONTENT_DISPOSITION, disposition)
        .header(header::CONTENT_LENGTH, bytes.len())
        .body(Body::from(bytes))
        .map_err(|e| ApiError::internal(format!("构建响应失败: {e}")))
}

/// DELETE /api/v1/files/{id}
pub async fn delete(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    need(&user, "files.manage")?;
    let conn = state.pool.get()?;
    let (name, owner_id, stored): (String, Option<i64>, Option<String>) = conn
        .query_row(
            "SELECT name, owner_id, storage_path FROM files WHERE id = ?1 AND deleted_at IS NULL",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => ApiError::not_found("文件不存在"),
            other => other.into(),
        })?;

    if owner_id != Some(user.id) && !matches!(user.role.as_str(), "admin" | "hr") {
        return Err(ApiError::forbidden("OUT_OF_SCOPE", "只能删除本人上传的文件"));
    }

    conn.execute(
        "UPDATE files SET deleted_at = ?1 WHERE id = ?2",
        rusqlite::params![util::now_ts(), id],
    )?;
    if let Some(stored) = stored {
        if !stored.contains("..") && !stored.contains('/') && !stored.contains('\\') {
            let _ = std::fs::remove_file(crate::db::upload_dir().join(stored));
        }
    }

    audit::write(
        &conn,
        "system",
        Some(user.id),
        &user.name,
        &format!("删除文件「{name}」"),
        None,
    );
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------
// 自建文件夹
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct FolderInput {
    pub name: String,
}

/// POST /api/v1/folders
pub async fn create_folder(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Json(body): Json<FolderInput>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    let scope = need(&user, "files.manage")?;
    if scope != Scope::All {
        // admin / gm / hr 之外的角色没有建文件夹权限（矩阵里 files.manage 只有这三类）
        return Err(ApiError::forbidden("OUT_OF_SCOPE", "当前角色不能创建文件夹"));
    }
    let name = body.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 40 {
        return Err(ApiError::bad_request("VALIDATION_ERROR", "文件夹名称需为 1–40 个字符"));
    }
    if name.eq_ignore_ascii_case("all") {
        return Err(ApiError::conflict("FOLDER_NAME_TAKEN", "「all」是保留名称"));
    }

    let conn = state.pool.get()?;
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM folders WHERE name = ?1 COLLATE NOCASE",
        [&name],
        |r| r.get(0),
    )?;
    let in_files: i64 = conn.query_row(
        "SELECT COUNT(*) FROM files WHERE cat = ?1 COLLATE NOCASE AND deleted_at IS NULL",
        [&name],
        |r| r.get(0),
    )?;
    if exists > 0 || in_files > 0 {
        return Err(ApiError::conflict("FOLDER_NAME_TAKEN", "该分类名已存在"));
    }

    let now = util::now_ts();
    conn.execute(
        "INSERT INTO folders (name, created_at) VALUES (?1, ?2)",
        rusqlite::params![name, now],
    )?;
    let id = conn.last_insert_rowid();

    audit::write(
        &conn,
        "system",
        Some(user.id),
        &user.name,
        &format!("创建文件夹「{name}」"),
        None,
    );

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": format!("custom:{id}"),
            "name": name,
            "count": 0,
            "updated": now.chars().take(10).collect::<String>(),
        })),
    ))
}
