/** 日期与展示格式化工具（全站 mock 数据口径：日期 YYYY-MM-DD，时间 HH:mm） */
const pad = (n) => String(n).padStart(2, '0');

export const toDateInput = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 'YYYY-MM-DD HH:mm' */
export const toDateTime = (d = new Date()) =>
  `${toDateInput(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** 'YYYY-MM-DD' → 'MM-DD'（列表短日期） */
export const toShortDate = (iso) => (iso ? iso.slice(5) : '');

/** 含首尾的自然日天数；非法区间返回 0 */
export function daysBetween(start, end) {
  if (!start || !end) return 0;
  const a = new Date(`${start}T00:00:00`);
  const b = new Date(`${end}T00:00:00`);
  const n = Math.round((b - a) / 86400000) + 1;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** 时间戳 → '今天 HH:mm' / '昨天 HH:mm' / 'MM-DD HH:mm'（与示例日志的写法一致） */
export function relativeStamp(at) {
  const d = new Date(at);
  const t = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(t) - day(d)) / 86400000);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (diff === 0) return `今天 ${hm}`;
  if (diff === 1) return `昨天 ${hm}`;
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
}

/** 'HH:mm' */
export const toTime = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** 'YYYY-MM' */
export const toMonthInput = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

/** 'YYYY-MM' → '2026 年 12 月' */
export const monthLabel = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return `${y} 年 ${m} 月`;
};

/** 'YYYY-MM' 前后移动 n 个月（跨年安全） */
export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  return toMonthInput(new Date(y, m - 1 + n, 1));
}

/** 某个月的全部日期 ['YYYY-MM-DD', …] */
export function monthDates(ym) {
  const [y, m] = ym.split('-').map(Number);
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`);
}

/** 'YYYY-MM-DD' ± n 天 */
export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return toDateInput(d);
}

export const isWeekend = (iso) => {
  const dow = new Date(`${iso}T00:00:00`).getDay();
  return dow === 0 || dow === 6;
};

/** 示例数据里的日期偏移：种子按某个基准日书写，这里整体平移到「今天」，保证逾期 / 未来等相对关系不随时间漂移 */
export function shiftDay(iso, fromRef, toRef = toDateInput()) {
  const n = Math.round((new Date(`${toRef}T00:00:00`) - new Date(`${fromRef}T00:00:00`)) / 86400000);
  return n ? addDays(iso, n) : iso;
}

/** 'YYYY-MM-DD' 或 'YYYY-MM-DD HH:mm' 按基准日整体平移（时间部分不变） */
export function shiftStamp(text, fromRef) {
  const [date, time] = String(text).split(' ');
  const d = shiftDay(date, fromRef);
  return time ? `${d} ${time}` : d;
}

/** 手机号脱敏：138 **** 6621 */
export const maskPhone = (p = '') => (p && p.length >= 7 ? `${p.slice(0, 3)} **** ${p.slice(-4)}` : p || '—');

/** 文件大小（字节）→ 可读文本 */
export function prettySize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const v = bytes / 1024 ** i;
  return `${i === 0 ? v : parseFloat(v.toFixed(1))} ${units[i]}`; // 2 MB / 2.4 MB，不显示 2.0
}
