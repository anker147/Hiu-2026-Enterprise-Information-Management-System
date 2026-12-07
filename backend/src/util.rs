//! 时间与格式化工具。
//!
//! 契约要求所有时间字段定长零填充，前端会直接做字符串比较/排序，因此这里统一出口，
//! 禁止在业务代码里各自 `format!`，避免出现 `2026-1-5` 这类破坏字典序的写法。

use chrono::{DateTime, Datelike, Duration, FixedOffset, NaiveDate, TimeZone, Utc};

/// 业务时区固定东八区：服务器可能跑在 UTC，但"今天""本月"必须按北京时间算
pub fn tz() -> FixedOffset {
    FixedOffset::east_opt(8 * 3600).expect("+08:00 时区常量合法")
}

pub fn now() -> DateTime<FixedOffset> {
    Utc::now().with_timezone(&tz())
}

/// 时间戳 `YYYY-MM-DD HH:mm`
pub fn now_ts() -> String {
    now().format("%Y-%m-%d %H:%M").to_string()
}

/// 日期 `YYYY-MM-DD`
pub fn today() -> String {
    now().format("%Y-%m-%d").to_string()
}

/// 时刻 `HH:mm`
pub fn now_hm() -> String {
    now().format("%H:%M").to_string()
}

/// 本月前缀 `YYYY-MM`
pub fn this_month() -> String {
    now().format("%Y-%m").to_string()
}

pub fn parse_date(s: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()
}

/// 解析 `YYYY-MM-DD HH:mm` 或 `YYYY-MM-DDTHH:mm`（前端 `datetime-local` 原生值）
pub fn parse_ts(s: &str) -> Option<DateTime<FixedOffset>> {
    for fmt in ["%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M:%S"] {
        if let Ok(naive) = chrono::NaiveDateTime::parse_from_str(s, fmt) {
            return tz().from_local_datetime(&naive).single();
        }
    }
    None
}

/// 便捷：`n` 天前的日期字符串
pub fn days_ago(n: i64) -> String {
    (now() - Duration::days(n)).format("%Y-%m-%d").to_string()
}

/// 两个 `YYYY-MM-DD` 之间相差的天数（含首尾，用于请假天数）
pub fn days_inclusive(start: &str, end: &str) -> i64 {
    match (parse_date(start), parse_date(end)) {
        (Some(a), Some(b)) => (b - a).num_days() + 1,
        _ => 0,
    }
}

pub fn is_weekend(d: NaiveDate) -> bool {
    matches!(d.weekday().number_from_monday(), 6 | 7)
}
