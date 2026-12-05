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

/** 手机号脱敏：138 **** 6621 */
export const maskPhone = (p = '') => (p && p.length >= 7 ? `${p.slice(0, 3)} **** ${p.slice(-4)}` : p || '—');

/** 文件大小（字节）→ 可读文本 */
export function prettySize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
