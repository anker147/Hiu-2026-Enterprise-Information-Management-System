import { reactive } from 'vue';

/**
 * 系统调色板（深色系）：预设 + 自定义，按账号保存（stores/prefs.js 的 theme 段）。
 * - 默认预设「极光蓝」= PRD §6.2 的原值。默认状态下不下发任何行内变量，页面与接入前完全一致
 * - 非默认时把强调色、极光光斑、强调色上的文字色、关联线色、玻璃浓度、圆角倍率
 *   写到 <html> 的行内变量上，所有消费 tokens.css 变量的样式与 JS 侧（粒子 / 流体卡）随之变化
 * - 强调色上的文字按亮度自动取深 / 浅，并给出实际对比度（面板用来提示是否达到 4.5:1）
 * - 不随调色板变化：成功 / 警告 / 危险语义色、头像与文件夹的分类色、资料库图谱的独立配色
 */

export const DEFAULT_THEME = Object.freeze({ preset: 'aurora', custom: null, glass: 1, radius: 'std' });

/** 预设：from / to 为强调色渐变的起止，aurora 为三个极光光斑色 */
export const PRESETS = Object.freeze([
  { key: 'aurora', label: '极光蓝', from: '#5B8CFF', to: '#38BDF8', aurora: ['#38BDF8', '#8B5CF6', '#F472B6'] },
  { key: 'emerald', label: '翡翠', from: '#10B981', to: '#5EEAD4', aurora: ['#2DD4BF', '#4ADE80', '#A3E635'] },
  { key: 'violet', label: '暮紫', from: '#A78BFA', to: '#E879F9', aurora: ['#A78BFA', '#F472B6', '#7DD3FC'] },
  { key: 'amber', label: '琥珀', from: '#F59E0B', to: '#FCD34D', aurora: ['#FBBF24', '#FB923C', '#F0ABFC'] },
  { key: 'rose', label: '玫瑰', from: '#FB7185', to: '#F0ABFC', aurora: ['#FB7185', '#F472B6', '#C084FC'] },
  { key: 'silver', label: '月银', from: '#94A3B8', to: '#E2E8F0', aurora: ['#94A3B8', '#CBD5E1', '#38BDF8'] },
]);

/** 圆角三档：倍率作用于 tokens.css 的全部圆角 */
export const RADIUS_OPTIONS = Object.freeze([
  { key: 'sharp', label: '利落', scale: 0.6 },
  { key: 'std', label: '标准', scale: 1 },
  { key: 'soft', label: '圆润', scale: 1.4 },
]);

const ON_DARK = '#0B0F1E';
const ON_LIGHT = '#F2F5FA';
const isHex = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

/* ── 颜色运算（无依赖） ── */
export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = (r, g, b) =>
  `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;

function rgbToHsl([r, g, b]) {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === rr) h = ((gg - bb) / d) % 6;
    else if (max === gg) h = (bb - rr) / d + 2;
    else h = (rr - gg) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return [h, s, l];
}
function hslToRgb([h, s, l]) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/**
 * 派生色阶：统计 / 个人中心 / 考勤页的深色面板与浅色文字。
 * 每项 [颜色变量名或 null, rgb 三元组变量名或 null, 默认值]；默认值与 tokens.css 保持一致
 */
const DERIVED = [
  ['--accent-2', '--accent-2-rgb', '#3688FF'],
  ['--accent-mid', null, '#3E6FD8'],
  ['--accent-deep', '--accent-deep-rgb', '#163D8A'],
  [null, '--accent-deep-2-rgb', '#203D80'],
  [null, '--accent-deep-3-rgb', '#1C3778'],
  [null, '--accent-deep-4-rgb', '#19326E'],
  ['--accent-tint', null, '#C9DFFF'],
  ['--accent-tint-2', null, '#D6E6FF'],
  ['--accent-soft-2', null, '#8FBCFF'],
  ['--accent-soft-3', null, '#7FB0FF'],
  ['--accent-soft-4', null, '#6FA8FF'],
  ['--ink-panel', '--ink-panel-rgb', '#0D1B3D'],
];

/** 色相旋转（饱和度与亮度不变）：把一套配色整体「搬」到另一个色相上 */
export function rotateHue(hex, deg) {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  return toHex(...hslToRgb([(h + deg + 360) % 360, s, l]));
}
export const hueOf = (hex) => rgbToHsl(hexToRgb(hex))[0];
export const mixHex = (a, b, t) => toHex(...hexToRgb(a).map((v, i) => v + (hexToRgb(b)[i] - v) * t));
/** 「r, g, b」三元组，供 rgba(var(--x), a) 与 canvas 填充使用 */
export const rgbTriplet = (hex) => hexToRgb(hex).join(', ');

export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** 强调色渐变上的文字：深 / 浅各算一次（取渐变两端里较低的那个），用对比度高的一档 */
export function pickOnAccent(from, to) {
  const dark = Math.min(contrast(ON_DARK, from), contrast(ON_DARK, to));
  const light = Math.min(contrast(ON_LIGHT, from), contrast(ON_LIGHT, to));
  return { color: dark >= light ? ON_DARK : ON_LIGHT, ratio: Math.max(dark, light) };
}

/** 把一份个人偏好解析成实际取值 */
export function resolveTheme(theme) {
  const t = theme || DEFAULT_THEME;
  const isCustom = t.preset === 'custom';
  let from;
  let to;
  let aurora;
  if (isCustom) {
    // 自定义：只选强调色起止；极光光斑按「起点相对默认值的色相偏移」整体旋转得到
    from = isHex(t.custom?.from) ? t.custom.from : PRESETS[0].from;
    to = isHex(t.custom?.to) ? t.custom.to : PRESETS[0].to;
    aurora = PRESETS[0].aurora.map((c) => rotateHue(c, hueOf(from) - hueOf(PRESETS[0].from)));
  } else {
    const p = PRESETS.find((x) => x.key === t.preset) || PRESETS[0];
    ({ from, to, aurora } = p);
  }
  const glass = Math.round(Math.min(1.5, Math.max(0.5, Number(t.glass) || 1)) * 100) / 100;
  const radius = RADIUS_OPTIONS.find((r) => r.key === t.radius) || RADIUS_OPTIONS[1];
  const on = pickOnAccent(from, to);
  // 色相偏移：起点相对默认强调色；统计卡等「各自专属配色」与派生色阶按它整体旋转
  const shift = hueOf(from) - hueOf(PRESETS[0].from);
  const isDefault = !isCustom && (t.preset || 'aurora') === 'aurora' && glass === 1 && radius.key === 'std';
  return {
    from,
    to,
    aurora: [...aurora],
    isCustom,
    // 深一档（面板 / 主图表色）：默认主题保持原值；否则把默认色旋转后向强调色收两成半
    deep: isDefault ? '#163D8A' : mixHex(rotateHue('#163D8A', shift), from, 0.25),
    glass,
    radiusScale: radius.scale,
    onAccent: on.color,
    onAccentRatio: Math.round(on.ratio * 100) / 100,
    shift,
    isDefault,
  };
}

/** 当前生效的取值（响应式）：JS 侧的粒子场、流体统计卡从这里读 */
export const activeTheme = reactive({ ...resolveTheme(DEFAULT_THEME) });

const VARS = [
  ...DERIVED.flatMap(([v, rgb]) => [v, rgb]).filter(Boolean),
  '--accent-from',
  '--accent-to',
  '--accent',
  '--accent-rgb',
  '--accent-to-rgb',
  '--accent-soft',
  '--accent-line',
  '--accent-line-hi',
  '--on-accent',
  '--on-accent-rgb',
  '--aurora-1',
  '--aurora-2',
  '--aurora-3',
  '--glass-alpha',
  '--radius-scale',
];

/**
 * 应用到页面：默认状态清掉全部行内变量（回到 tokens.css 的原值），否则写入派生结果。
 * 需在挂载前同步调用一次，避免刷新时闪色。
 */
export function applyTheme(theme) {
  const r = resolveTheme(theme);
  Object.assign(activeTheme, r);
  const s = document.documentElement.style;
  if (r.isDefault) {
    VARS.forEach((v) => s.removeProperty(v));
    return r;
  }
  s.setProperty('--accent-from', r.from);
  s.setProperty('--accent-to', r.to);
  s.setProperty('--accent', `linear-gradient(135deg, ${r.from}, ${r.to})`);
  s.setProperty('--accent-rgb', rgbTriplet(r.from));
  s.setProperty('--accent-to-rgb', rgbTriplet(r.to));
  s.setProperty('--accent-soft', mixHex(r.to, '#FFFFFF', 0.3));
  s.setProperty('--accent-line', rgbTriplet(mixHex(r.from, '#FFFFFF', 0.22)));
  s.setProperty('--accent-line-hi', rgbTriplet(mixHex(r.to, '#FFFFFF', 0.5)));
  s.setProperty('--on-accent', r.onAccent);
  s.setProperty('--on-accent-rgb', rgbTriplet(r.onAccent));
  // 派生色阶：墨色面板保持深（向深一档靠），其余向强调色收两成半
  for (const [v, rgb, base] of DERIVED) {
    const ink = v === '--ink-panel';
    const value = mixHex(rotateHue(base, r.shift), ink ? r.deep : r.from, ink ? 0.35 : 0.25);
    if (v) s.setProperty(v, value);
    if (rgb) s.setProperty(rgb, rgbTriplet(value));
  }
  r.aurora.forEach((c, i) => s.setProperty(`--aurora-${i + 1}`, c));
  s.setProperty('--glass-alpha', String(r.glass));
  s.setProperty('--radius-scale', String(r.radiusScale));
  return r;
}
