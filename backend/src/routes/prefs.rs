//! 个人偏好：工作台布局 + 主题（按账号保存）。
//! 契约：GET/PUT /api/v1/users/me/preferences
//!
//! 存整份 JSON 而不是拆列：偏好结构会随 UI 迭代增删字段，拆列每次都要迁移，
//! 而服务端只做"结构校验 + 合并"，不关心具体 key。

use crate::{
    auth::CurrentUser,
    error::{ApiError, ApiResult},
    state::AppState,
    util,
};
use axum::{
    extract::{Extension, State},
    http::StatusCode,
    Json,
};
use serde_json::{json, Map, Value};

fn defaults() -> Value {
    json!({
        "dashboard": { "preset": "balanced", "hidden": [], "sizes": {} },
        "theme": { "preset": "aurora", "custom": null, "glass": 1.0, "radius": "std" }
    })
}

/// 把存量值与默认值做"补缺不覆盖"的合并
fn with_defaults(stored: Option<Value>) -> Value {
    let mut base = defaults();
    if let Some(Value::Object(saved)) = stored {
        for (section, value) in saved {
            if let (Some(Value::Object(target)), Value::Object(src)) =
                (base.get_mut(&section), value.clone())
            {
                for (k, v) in src {
                    target.insert(k, v);
                }
            } else {
                base[&section] = value;
            }
        }
    }
    base
}

fn load(conn: &crate::db::Conn, employee_id: i64) -> ApiResult<Value> {
    let stored: Option<String> = conn
        .query_row(
            "SELECT data_json FROM preferences WHERE employee_id = ?1",
            [employee_id],
            |r| r.get(0),
        )
        .ok();
    let parsed = stored.and_then(|s| serde_json::from_str::<Value>(&s).ok());
    Ok(with_defaults(parsed))
}

pub async fn get(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
) -> ApiResult<Json<Value>> {
    let conn = state.pool.get()?;
    Ok(Json(load(&conn, user.id)?))
}

fn is_hex_color(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s[1..].chars().all(|c| c.is_ascii_hexdigit())
}

fn validate_dashboard(v: &Value) -> Result<(), ApiError> {
    let obj = v
        .as_object()
        .ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "dashboard 必须是对象"))?;
    if let Some(p) = obj.get("preset") {
        let preset = p
            .as_str()
            .ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "dashboard.preset 必须是字符串"))?;
        if !["balanced", "focus", "library"].contains(&preset) {
            return Err(ApiError::bad_request(
                "VALIDATION_ERROR",
                "dashboard.preset 只能是 balanced / focus / library",
            ));
        }
    }
    if let Some(h) = obj.get("hidden") {
        let arr = h.as_array().ok_or_else(|| {
            ApiError::bad_request("VALIDATION_ERROR", "dashboard.hidden 必须是字符串数组")
        })?;
        if arr.iter().any(|x| !x.is_string()) {
            return Err(ApiError::bad_request(
                "VALIDATION_ERROR",
                "dashboard.hidden 必须是字符串数组",
            ));
        }
    }
    if let Some(s) = obj.get("sizes") {
        let m = s
            .as_object()
            .ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "dashboard.sizes 必须是对象"))?;
        for (k, v) in m {
            let val = v.as_str().ok_or_else(|| {
                ApiError::bad_request("VALIDATION_ERROR", "dashboard.sizes 的值必须是字符串")
            })?;
            if !["compact", "wide", "tall"].contains(&val) {
                return Err(ApiError::bad_request(
                    "VALIDATION_ERROR",
                    format!("dashboard.sizes.{k} 只能是 compact / wide / tall"),
                ));
            }
        }
    }
    Ok(())
}

fn validate_theme(v: &Value) -> Result<(), ApiError> {
    let obj = v
        .as_object()
        .ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "theme 必须是对象"))?;

    if let Some(p) = obj.get("preset") {
        let preset = p
            .as_str()
            .ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "theme.preset 必须是字符串"))?;
        if preset.trim().is_empty() || preset.len() > 32 {
            return Err(ApiError::bad_request("VALIDATION_ERROR", "theme.preset 非法"));
        }
    }

    if let Some(g) = obj.get("glass") {
        let n = g
            .as_f64()
            .ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "theme.glass 必须是数字"))?;
        if !(0.5..=1.5).contains(&n) {
            return Err(ApiError::bad_request("VALIDATION_ERROR", "theme.glass 需在 0.5 ~ 1.5 之间"));
        }
    }

    if let Some(r) = obj.get("radius") {
        let radius = r
            .as_str()
            .ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "theme.radius 必须是字符串"))?;
        if !["sm", "std", "lg"].contains(&radius) {
            return Err(ApiError::bad_request(
                "VALIDATION_ERROR",
                "theme.radius 只能是 sm / std / lg",
            ));
        }
    }

    if let Some(c) = obj.get("custom") {
        if !c.is_null() {
            let co = c
                .as_object()
                .ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "theme.custom 必须是对象"))?;
            for key in ["from", "to"] {
                let s = co
                    .get(key)
                    .and_then(|x| x.as_str())
                    .ok_or_else(|| {
                        ApiError::bad_request(
                            "VALIDATION_ERROR",
                            format!("theme.custom.{key} 必须是 #RRGGBB"),
                        )
                    })?;
                if !is_hex_color(s) {
                    return Err(ApiError::bad_request(
                        "VALIDATION_ERROR",
                        format!("theme.custom.{key} 必须是 #RRGGBB"),
                    ));
                }
            }
        }
    }

    // preset=custom 时两个端点必填（契约约束）
    let preset_is_custom = obj.get("preset").and_then(|p| p.as_str()) == Some("custom");
    if preset_is_custom && obj.get("custom").map(Value::is_null).unwrap_or(true) {
        return Err(ApiError::bad_request(
            "VALIDATION_ERROR",
            "preset=custom 时必须提供 custom.from / custom.to",
        ));
    }

    Ok(())
}

/// 局部更新：只覆盖请求里出现的字段，未出现的保持原值
fn merge_section(current: &mut Map<String, Value>, patch: &Map<String, Value>) {
    for (k, v) in patch {
        current.insert(k.clone(), v.clone());
    }
}

pub async fn update(
    State(state): State<AppState>,
    Extension(user): Extension<CurrentUser>,
    Json(body): Json<Value>,
) -> ApiResult<StatusCode> {
    let obj = body
        .as_object()
        .ok_or_else(|| ApiError::bad_request("VALIDATION_ERROR", "请求体必须是对象"))?;

    if let Some(d) = obj.get("dashboard") {
        validate_dashboard(d)?;
    }
    if let Some(t) = obj.get("theme") {
        validate_theme(t)?;
    }
    if !obj.contains_key("dashboard") && !obj.contains_key("theme") {
        return Err(ApiError::bad_request(
            "VALIDATION_ERROR",
            "至少需要提供 dashboard 或 theme",
        ));
    }

    let conn = state.pool.get()?;
    let mut merged = load(&conn, user.id)?;
    let root = merged
        .as_object_mut()
        .ok_or_else(|| ApiError::internal("偏好数据结构异常"))?;

    for section in ["dashboard", "theme"] {
        if let Some(Value::Object(patch)) = obj.get(section) {
            if let Some(Value::Object(current)) = root.get_mut(section) {
                merge_section(current, patch);
            }
        }
    }

    conn.execute(
        "INSERT INTO preferences (employee_id, data_json, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(employee_id) DO UPDATE SET data_json = ?2, updated_at = ?3",
        rusqlite::params![user.id, merged.to_string(), util::now_ts()],
    )?;

    Ok(StatusCode::NO_CONTENT)
}
