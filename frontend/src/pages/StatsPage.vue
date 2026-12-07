<script setup>
import { ref, computed, reactive, onMounted } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import PaneSwitch from '../components/PaneSwitch.vue';
import GlassButton from '../components/GlassButton.vue';
import AppIcon from '../components/AppIcon.vue';
import AppPager from '../components/AppPager.vue';
import EmptyState from '../components/EmptyState.vue';
import { activeTheme } from '../lib/theme';
import { useAppStore } from '../stores/app';
import { useOrgStore } from '../stores/org';
import { useTaskStore } from '../stores/tasks';
import { useApprovalStore } from '../stores/approvals';
import { useAttendanceStore } from '../stores/attendance';
import { useToastStore } from '../stores/toast';
import { scopeOf } from '../lib/permissions';
import { toDateInput, monthLabel, monthDates, addDays, addMonths, isWeekend } from '../lib/format';
import { downloadCsv } from '../lib/csv';
import { usePagination } from '../lib/pagination';
import * as api from '../api/endpoints';

/**
 * 统计分析（PRD §4.8）：左侧模块导航 + 右侧共用展示区，纯 SVG/CSS 图表。
 * 数据范围跟随 stats.view 的 scope：admin/gm/hr/finance 全局，manager 本部门，dev/teacher 为个人精简版。
 * 聚合口径全部来自 /api/v1/stats/*（一次并行拉齐，前端只做排版与坐标换算）：
 *   stats/attendance  → 签到序列 + 最近一日人次
 *   stats/departments → 部门人数分布
 *   stats/tasks       → 任务总数 / 完成率 / 状态分布 / 部门完成率
 *   stats/applications→ 申请类型、状态、通过率与请假天数
 *   stats/monthly     → 本月与上月签到率、日均出勤、按周汇总
 * 明细表（任务 / 申请清单）仍取自对应 store，那是列表接口的数据，不是聚合结果。
 */
const store = useAppStore();
const org = useOrgStore();
const tasks = useTaskStore();
const approvals = useApprovalStore();
const attendance = useAttendanceStore();
const toast = useToastStore();

/* ===================== 聚合接口（唯一数据源） ===================== */
const stats = reactive({
  attendance: null, // { series: [{date,signed,total}], avg_rate, latest }
  dept: null, // { total, items: [{name,headcount}] }
  task: null, // { total, done, overdue, avg_rate, status[], by_dept[] }
  app: null, // { total, pending, decided, pass_rate, leave_days, by_type[], by_status[] }
  monthly: null, // { month, rate, prev_rate, diff, avg_present, avg_absent, weekly[] }
});
const statsLoading = ref(false);
const range = ref('14');

const TODAY = toDateInput();
const THIS_MONTH = TODAY.slice(0, 7);
const WEEKDAY = '日一二三四五六';
const weekdayOf = (iso) => WEEKDAY[new Date(`${iso}T00:00:00`).getDay()];
const mmdd = (iso) => iso.slice(5);

/** 指定配色：主色 / 已签到 / 缺卡。主色与强调蓝随系统调色板（默认即原值），用取值器保持响应 */
const C = reactive({
  get primary() { return activeTheme.deep; },
  present: '#27C275',
  absent: '#F5A623',
  danger: '#F56C6C',
  get blue() { return activeTheme.from; },
  purple: '#8B5CF6',
  gray: '#94A3B8',
});

/* ===================== 数据范围 ===================== */
const statScope = computed(() => scopeOf(store.user?.role, 'stats.view') ?? 'self');
const isSelf = computed(() => statScope.value === 'self');
const me = computed(() => org.employees.find((e) => e.id === store.user?.id) || null);
const scopedEmployees = computed(() => {
  if (isSelf.value) return me.value ? [me.value] : [];
  return statScope.value === 'department' ? org.active.filter((e) => e.dept === store.user?.deptName) : org.active;
});
/** 部门经理看本部门，其余范围角色看各部门 / 全员 */
const deptWord = computed(() => (statScope.value === 'department' ? '本部门' : '各部门'));
const pageSub = computed(() => {
  if (isSelf.value) return `个人视图（${store.user?.role}）· 我的任务、申请与考勤`;
  return statScope.value === 'department'
    ? `部门视图（${store.user?.role}）· ${store.user?.deptName} · 聚合口径来自 /api/v1/stats`
    : `全局视图（${store.user?.role}）· 聚合口径来自 /api/v1/stats`;
});

const scopeTabs = (deptOnly) => [
  { key: 'attendance', label: '考勤统计', desc: `${deptOnly ? '本部门' : '全员'}出勤、签到趋势与异常明细` },
  { key: 'dept', label: '部门人员统计', desc: deptOnly ? '本部门人数、在岗与占比明细' : '各部门人员分布、人员占比分析' },
  { key: 'abnormal', label: '打卡异常统计', desc: '迟到、缺卡统计与异常人员清单' },
  { key: 'task', label: '任务统计', desc: `${deptOnly ? '本部门' : '各部门'}任务完成率、状态分布` },
  { key: 'approval', label: '申请统计', desc: '申请类型分布、状态与通过率' },
  { key: 'monthly', label: '月度汇总统计', desc: '月度考勤汇总、支持报表导出' },
];
const active = ref(isSelf.value ? 'task' : 'attendance');

/* ===================== 签到序列（考勤类模块共用） ===================== */
/** 服务端签到序列按日期索引（含周末，signed=0） */
const seriesMap = computed(() => {
  const map = new Map();
  (stats.attendance?.series || []).forEach((s) => map.set(s.date, s));
  return map;
});
/** 某天的应签到 / 实签人数；周末、未来日期与没有应签到人员的日期返回 null */
function countDay(date) {
  if (isWeekend(date) || date > TODAY) return null;
  const day = seriesMap.value.get(date);
  if (!day?.total) return null;
  return { date, total: day.total, signed: day.signed };
}
const lastDays = (n) => Array.from({ length: n }, (_, i) => addDays(TODAY, i - (n - 1)));
const round1 = (v) => Math.round(v * 10) / 10;
const rateOf = (days) => {
  const total = days.reduce((a, d) => a + d.total, 0);
  return total ? round1((days.reduce((a, d) => a + d.signed, 0) / total) * 100) : 0;
};

const LW = 600;
const LH = 190;
const TOP = 14;
const BOTTOM = 10;
function buildLine(values, max = 100) {
  const pts = values.map((v, i) => {
    const x = values.length === 1 ? LW / 2 : (i / (values.length - 1)) * LW;
    const y = LH - BOTTOM - (v / max) * (LH - TOP - BOTTOM);
    return { x, y, v };
  });
  const line = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  return { line, area: `0,${LH} ${line} ${LW},${LH}`, dots: pts };
}

/* ===================== 考勤统计（范围） ===================== */
/** 最近一个有应签到名册的工作日：优先用服务端给的 latest，落周末则回看序列 */
const latestDay = computed(() => {
  const l = stats.attendance?.latest;
  if (l?.date && !isWeekend(l.date) && l.date <= TODAY) return { date: l.date, total: l.total, signed: l.signed };
  for (let i = 0; i < 10; i += 1) {
    const c = countDay(addDays(TODAY, -i));
    if (c) return c;
  }
  return l?.date ? { date: l.date, total: l.total, signed: l.signed } : { date: TODAY, total: 0, signed: 0 };
});
const totalStaff = computed(() => latestDay.value.total);
const checkedToday = computed(() => latestDay.value.signed);
const absentToday = computed(() => totalStaff.value - checkedToday.value);
const dayLabel = computed(() => (latestDay.value.date === TODAY ? '今日' : mmdd(latestDay.value.date)));

const ranges = [
  { key: '7', label: '近 7 天' },
  { key: '14', label: '近 14 天' },
  { key: '30', label: '近 30 天' },
];
const rangeDays = computed(() => lastDays(Number(range.value)).map(countDay).filter(Boolean));
const avgRate = computed(() => rateOf(rangeDays.value));
const trendData = computed(() => lastDays(Number(range.value)).map((d) => countDay(d)?.signed ?? 0));
const trendLabels = computed(() => lastDays(Number(range.value)).map(mmdd));
const trendMax = computed(() => totalStaff.value || 1);
const attendanceLine = computed(() => buildLine(trendData.value, trendMax.value));
const trendX = computed(() => {
  const l = trendLabels.value;
  return [l[0], l[Math.floor(l.length / 2)], l[l.length - 1]];
});

/* ===================== 我的考勤（个人精简版） ===================== */
const mySummary = computed(() => attendance.summaryOf(me.value, THIS_MONTH));
const myTrendDays = computed(() => lastDays(14).map(countDay).filter(Boolean));
const myTrendLine = computed(() => buildLine(myTrendDays.value.map((d) => (d.signed ? 100 : 0))));
const myTrendX = computed(() => {
  const l = myTrendDays.value.map((d) => mmdd(d.date));
  return [l[0], l[Math.floor(l.length / 2)], l[l.length - 1]];
});
const myRecords = computed(() =>
  [...myTrendDays.value].reverse().map((d) => {
    const time = attendance.timeOf(me.value, d.date);
    return { date: d.date, time: time || '—', state: time ? (time > '09:00' ? '迟到' : '准时') : '缺卡' };
  }),
);
const RECORD_TAG = { 准时: 'tag-green', 迟到: 'tag-blue', 缺卡: 'tag-amber' };

/* ===================== 部门人员统计（范围） ===================== */
/** 服务端已按 stats.view 的 scope 裁剪：manager 只返回本部门一行 */
const deptStats = computed(() => (stats.dept?.items || []).map((d) => ({ name: d.name, v: d.headcount })));
const DEPT_COLORS = computed(() => [C.blue, C.present, C.absent, C.purple]);
const R = 52;
const CIRC = 2 * Math.PI * R;
/** 环形图分段：dash = 弧长 / 余长，offset = 起点回退 */
function donutOf(list, valueKey) {
  const total = list.reduce((a, b) => a + b[valueKey], 0) || 1;
  let acc = 0;
  return list.map((item, i) => {
    const frac = item[valueKey] / total;
    const seg = {
      ...item,
      pct: Math.round(frac * 1000) / 10,
      main: i === 0,
      dash: `${(frac * CIRC).toFixed(1)} ${(CIRC - frac * CIRC).toFixed(1)}`,
      offset: `${(-acc * CIRC).toFixed(1)}`,
    };
    acc += frac;
    return seg;
  });
}
const donutSegs = computed(() => donutOf(deptStats.value.map((d, i) => ({ ...d, color: DEPT_COLORS.value[i % DEPT_COLORS.value.length] })), 'v'));
const deptTotal = computed(() => stats.dept?.total ?? deptStats.value.reduce((a, b) => a + b.v, 0));
const deptRows = computed(() =>
  deptStats.value.map((d) => ({ ...d, pct: deptTotal.value ? Math.round((d.v / deptTotal.value) * 1000) / 10 : 0 })),
);
const dutyMax = computed(() => Math.max(1, ...deptStats.value.map((d) => d.v)));
const deptChip = computed(() =>
  deptStats.value.length === 1
    ? `${deptStats.value[0].name} · 在册 ${deptTotal.value} 人`
    : `在册 ${deptTotal.value} 人 · ${deptStats.value.length} 个部门`,
);

/* ===================== 打卡异常统计（范围） ===================== */
/** 已通过请假覆盖的日期不算缺卡 */
const leaveDays = computed(() => {
  const set = new Set();
  approvals.items
    .filter((a) => a.status === '已通过')
    .forEach((a) => {
      const end = a.end < TODAY ? a.end : TODAY;
      for (let d = a.start; d && d <= end; d = addDays(d, 1)) set.add(`${a.applicantId}|${d}`);
    });
  return set;
});
const AB_COLORS = computed(() => ({ 迟到: C.blue, 缺卡: C.absent }));
/** 近 30 天异常：迟到（09:00 后签到）/ 缺卡。PRD 没有下班打卡，所以不会有「早退」；当天尚未签到的不算缺卡 */
const abnormalRows = computed(() => {
  if (isSelf.value) return [];
  const out = [];
  lastDays(30).forEach((date) => {
    if (isWeekend(date)) return;
    attendance.rosterOn(date, scopedEmployees.value).forEach(({ emp, time }) => {
      if (time) {
        if (time > '09:00') out.push({ name: emp.name, dept: emp.dept, type: '迟到', date: mmdd(date), time, full: date });
      } else if (date !== TODAY && !leaveDays.value.has(`${emp.id}|${date}`)) {
        out.push({ name: emp.name, dept: emp.dept, type: '缺卡', date: mmdd(date), time: '—', full: date });
      }
    });
  });
  return out.sort((a, b) => (a.full < b.full ? 1 : -1));
});
/** 异常类型只列有数据的 */
const abnormalStats = computed(() =>
  Object.keys(AB_COLORS.value)
    .map((label) => ({ label, value: abnormalRows.value.filter((r) => r.type === label).length, color: AB_COLORS.value[label] }))
    .filter((s) => s.value > 0),
);
const abnormalTotal = computed(() => abnormalStats.value.reduce((a, b) => a + b.value, 0));
const abnormalTip = computed(() => {
  if (!abnormalTotal.value) return '近 30 天没有迟到或缺卡记录。';
  const late = abnormalRows.value.filter((r) => r.type === '迟到').length;
  const byDept = {};
  abnormalRows.value.filter((r) => r.type === '缺卡').forEach((r) => (byDept[r.dept] = (byDept[r.dept] || 0) + 1));
  const top = Object.entries(byDept).sort((a, b) => b[1] - a[1])[0];
  return top
    ? `近 30 天迟到 ${late} 次；缺卡最多的是${top[0]}（${top[1]} 次），建议复盘打卡提醒机制。`
    : `近 30 天迟到 ${late} 次，没有缺卡记录。`;
});

/** 实心饼图扇形路径 */
function pieSlice(a, b, r = 58) {
  if (b - a >= 0.9999) {
    // 单一类型占满时首尾重合，改用两段半弧画整圆
    return `M 70 ${70 - r} A ${r} ${r} 0 1 1 70 ${70 + r} A ${r} ${r} 0 1 1 70 ${70 - r} Z`;
  }
  const x0 = 70 + r * Math.cos(a * 2 * Math.PI - Math.PI / 2);
  const y0 = 70 + r * Math.sin(a * 2 * Math.PI - Math.PI / 2);
  const x1 = 70 + r * Math.cos(b * 2 * Math.PI - Math.PI / 2);
  const y1 = 70 + r * Math.sin(b * 2 * Math.PI - Math.PI / 2);
  const large = b - a > 0.5 ? 1 : 0;
  return `M 70 70 L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
}
const pieSlices = computed(() => {
  const total = abnormalTotal.value;
  if (!total) return [];
  let acc = 0;
  return abnormalStats.value.map((s) => {
    const slice = { ...s, pct: Math.round((s.value / total) * 1000) / 10, path: pieSlice(acc / total, (acc + s.value) / total) };
    acc += s.value;
    return slice;
  });
});
const AB_TAG = { 迟到: 'tag-blue', 缺卡: 'tag-amber' };

/* ===================== 任务统计（范围 / 个人） ===================== */
const STATUS_COLOR = computed(() => ({ 进行中: C.blue, 已完成: C.present, 已逾期: C.danger }));
const STATUS_TAG = { 进行中: 'tag-blue', 已完成: 'tag-green', 已逾期: 'tag-red' };
const taskRows = computed(() => {
  if (isSelf.value) return tasks.mine(me.value);
  const ids = new Set(scopedEmployees.value.map((e) => e.id));
  const list = scopeOf(store.user?.role, 'task.view.all') ? tasks.scoped(store.user) : tasks.items;
  return list.filter((t) => ids.has(t.assigneeId));
});
/** 明细表受 task.view.all 约束：hr / finance 只有聚合口径，不展示个人任务清单 */
const canListTasks = computed(() => isSelf.value || scopeOf(store.user?.role, 'task.view.all') !== null);
/** 状态分布、总数、完成率、逾期数全部取服务端聚合；明细表另用 taskRows */
const taskStatus = computed(() => {
  const list = stats.task?.status || [];
  return list.map((s) => ({ label: s.label, value: s.value, color: STATUS_COLOR.value[s.label] || C.gray }));
});
const taskDonut = computed(() => donutOf(taskStatus.value.filter((s) => s.value > 0), 'value'));
const taskTotal = computed(() => stats.task?.total ?? taskRows.value.length);
const taskDone = computed(() => stats.task?.done ?? taskRows.value.filter((t) => t.progress >= 100).length);
/** 平均完成率 = 服务端给出的 avg_rate（各项任务进度的均值） */
const taskRate = computed(() => stats.task?.avg_rate ?? 0);
const taskOverdue = computed(() => stats.task?.overdue ?? 0);
/** 各部门完成率：服务端按部门算好的百分比 */
const taskDepts = computed(() => (isSelf.value ? [] : (stats.task?.by_dept || []).map((d) => ({ name: d.name, rate: d.rate }))));
const taskDeptMax = computed(() => Math.max(1, ...taskDepts.value.map((d) => d.rate)));
/** 个人版：各项任务进度（最近截止的 6 项） */
const myTaskBars = computed(() =>
  [...taskRows.value].sort((a, b) => (a.dueFull || '').localeCompare(b.dueFull || '')).slice(0, 6),
);
const newestFirst = (key) => (a, b) => (a[key] < b[key] ? 1 : -1);
const {
  page: taskPage,
  pageList: taskPageList,
  total: taskPageTotal,
  totalPages: taskPages,
  items: taskPageRows,
} = usePagination(computed(() => [...taskRows.value].sort(newestFirst('createdAt'))), 8);

/* ===================== 申请统计（范围 / 个人） ===================== */
const TYPE_COLORS = computed(() => ({ 年假: C.blue, 事假: C.absent, 病假: C.danger, 串休: C.present, 婚假: C.purple, 其他: C.gray }));
const APP_STATUS_COLORS = computed(() => ({ 待审批: C.blue, 已通过: C.present, 已驳回: C.danger, 已撤回: C.gray, 草稿: C.gray }));
const APP_TAG = { 待审批: 'tag-blue', 已通过: 'tag-green', 已驳回: 'tag-red', 已撤回: 'tag-gray', 草稿: 'tag-gray' };
const appRows = computed(() => {
  if (isSelf.value) return approvals.mine(me.value);
  const ids = new Set(scopedEmployees.value.map((e) => e.id));
  return approvals.items.filter((a) => ids.has(a.applicantId));
});
/** 明细表受 approval.review 约束：hr / finance 只看聚合口径 */
const canListApps = computed(() => isSelf.value || scopeOf(store.user?.role, 'approval.review') !== null);
/** 类型 / 状态分布与通过率、请假天数全部取服务端聚合（无数据补 0 也由服务端保证） */
const appTypes = computed(() =>
  (stats.app?.by_type || []).map((t) => ({ name: t.name, v: t.v, color: TYPE_COLORS.value[t.name] || C.gray })),
);
const appStatus = computed(() =>
  (stats.app?.by_status || []).map((s) => ({ name: s.name, v: s.v, color: APP_STATUS_COLORS.value[s.name] || C.gray })),
);
const appDonut = computed(() => donutOf(appStatus.value.filter((s) => s.v > 0).map((s) => ({ ...s, label: s.name, value: s.v })), 'value'));
const appTypeMax = computed(() => Math.max(1, ...appTypes.value.map((t) => t.v)));
const appTotal = computed(() => stats.app?.total ?? 0);
const appPending = computed(() => stats.app?.pending ?? 0);
const appDecided = computed(() => stats.app?.decided ?? 0);
const appPassRate = computed(() => stats.app?.pass_rate ?? 0);
const appLeaveDays = computed(() => stats.app?.leave_days ?? 0);
const {
  page: appPage,
  pageList: appPageList,
  total: appPageTotal,
  totalPages: appPages,
  items: appPageRows,
} = usePagination(computed(() => [...appRows.value].sort(newestFirst('createdAt'))), 8);

/** 模块导航：个人精简版只有 3 张卡片，附一个关键数字；范围视图 6 张卡片只放标题与说明 */
const tabs = computed(() =>
  isSelf.value
    ? [
        { key: 'task', label: '我的任务', stat: `${taskDone.value} / ${taskTotal.value}`, desc: '项任务已完成' },
        { key: 'approval', label: '我的申请', stat: `${appTotal.value}`, desc: `条申请 · 待审批 ${appPending.value} 条` },
        { key: 'attendance', label: '我的考勤', stat: `${mySummary.value.rate}%`, desc: '本月签到率' },
      ]
    : scopeTabs(statScope.value === 'department'),
);

/* ===================== 月度汇总统计（范围） ===================== */
const monthSeries = computed(() => monthDates(THIS_MONTH).map(countDay).filter(Boolean));
/** 本月 / 上月签到率、环比、日均出勤与缺勤全部取 stats/monthly（服务端保留一位小数） */
const monthRate = computed(() => stats.monthly?.rate ?? rateOf(monthSeries.value));
const prevMonthRate = computed(() => stats.monthly?.prev_rate ?? 0);
const monthDiff = computed(() => stats.monthly?.diff ?? round1(monthRate.value - prevMonthRate.value));
const avgPresent = computed(() => {
  if (stats.monthly?.avg_present != null) return stats.monthly.avg_present;
  const s = monthSeries.value;
  return s.length ? round1(s.reduce((a, d) => a + d.signed, 0) / s.length) : 0;
});
const avgAbsent = computed(() => stats.monthly?.avg_absent ?? round1(Math.max(0, totalStaff.value - avgPresent.value)));
const monthlyLine = computed(() => buildLine(lastDays(30).map((d) => countDay(d)?.signed ?? 0), trendMax.value));
const monthX = computed(() => {
  const l = lastDays(30).map(mmdd);
  return [l[0], l[15], l[29]];
});
/** 按自然周（每月 1–7 / 8–14 …）汇总本月已过日期；周次与签到率优先取服务端 weekly */
const weeklyRows = computed(() => {
  const apiWeeks = stats.monthly?.weekly || [];
  const all = monthDates(THIS_MONTH);
  const out = [];
  for (let i = 0; i < all.length; i += 7) {
    const chunk = all.slice(i, i + 7);
    const days = chunk.map(countDay).filter(Boolean);
    if (!days.length) continue;
    const total = days.reduce((a, d) => a + d.total, 0);
    const signed = days.reduce((a, d) => a + d.signed, 0);
    const idx = i / 7;
    out.push({
      week: apiWeeks[idx]?.label || `第 ${idx + 1} 周`,
      range: `${mmdd(chunk[0])} ~ ${mmdd(chunk[chunk.length - 1])}`,
      present: round1(signed / days.length),
      absent: round1((total - signed) / days.length),
      rate: apiWeeks[idx]?.rate ?? round1((signed / total) * 100),
    });
  }
  return out;
});
function exportReport() {
  downloadCsv(`${THIS_MONTH.replaceAll('-', '')}-月度汇总`, weeklyRows.value, [
    { key: 'week', title: '周期' },
    { key: 'range', title: '日期范围' },
    { key: 'present', title: '日均出勤人数' },
    { key: 'absent', title: '日均缺勤人数' },
    { key: 'rate', title: '签到率（%）' },
  ]);
  toast.success('月度汇总报表已导出');
}

/* ===================== 拉取聚合数据 ===================== */
/** manager 只看本部门：把 dept_id 传给服务端，其余角色不传（服务端按权限自行裁剪） */
const scopeDeptId = computed(() => {
  if (statScope.value !== 'department') return undefined;
  return org.departments.find((d) => d.name === store.user?.deptName)?.id;
});

async function loadStats() {
  if (statsLoading.value) return;
  statsLoading.value = true;
  const deptId = scopeDeptId.value;
  const scoped = deptId ? { dept_id: deptId } : undefined;
  const [att, dep, tsk, app, mon] = await Promise.allSettled([
    // 一次取 30 天：7 / 14 / 30 三档都从这条序列切片，月度趋势也复用它
    api.stats.attendance({ range: '30', ...(scoped || {}) }),
    api.stats.departments(),
    api.stats.tasks(scoped),
    api.stats.applications(scoped),
    api.stats.monthly({ month: THIS_MONTH }),
  ]);
  if (att.status === 'fulfilled') stats.attendance = att.value;
  if (dep.status === 'fulfilled') stats.dept = dep.value;
  if (tsk.status === 'fulfilled') stats.task = tsk.value;
  if (app.status === 'fulfilled') stats.app = app.value;
  if (mon.status === 'fulfilled') stats.monthly = mon.value;
  statsLoading.value = false;
}

onMounted(loadStats);
</script>

<template>
  <div class="page stats-page">
    <div class="page-head">
      <div>
        <h1 class="page-title">统计分析</h1>
        <p class="page-sub text-tertiary">{{ pageSub }}</p>
      </div>
    </div>

    <div class="stats-layout">
      <!-- 左侧：无外层大框，独立毛玻璃卡片直接竖向排列（等高均分、不滚动） -->
      <div class="side-nav">
        <button
          v-for="t in tabs"
          :key="t.key"
          class="nav-card glass-card hoverable"
          :class="{ active: active === t.key }"
          :aria-pressed="active === t.key"
          @click="active = t.key"
        >
          <span class="nav-title">{{ t.label }}</span>
          <span v-if="t.stat" class="nav-stat num">{{ t.stat }}</span>
          <span class="nav-desc">{{ t.desc }}</span>
        </button>
      </div>

      <!-- 右侧：独立毛玻璃容器，内容区可上下滚动 -->
      <GlassCard class="main-panel" :hoverable="false">
        <div class="panel-scroll">
          <!-- 模块切换：新面板沿纵向从行进方向弹入（components/PaneSwitch.vue） -->
          <PaneSwitch :active="active" :order="tabs.map((t) => t.key)" axis="y">
            <div :key="active" class="pane-body">
            <!-- ========== 考勤统计 ========== -->
            <template v-if="active === 'attendance'">
              <!-- 个人精简版：我的考勤（PRD §4.8：dev / teacher 同款精简版） -->
              <template v-if="isSelf">
                <div class="module-head">
                  <div>
                    <h2 class="module-title">我的考勤</h2>
                    <p class="module-sub text-tertiary">{{ monthLabel(THIS_MONTH) }} · 本月签到率与近 14 天签到趋势</p>
                  </div>
                  <span class="module-chip num">已签 {{ mySummary.signed }} / {{ mySummary.workdays }} 天</span>
                </div>

                <div class="metric-row">
                  <div class="metric-card green">
                    <span class="metric-label">本月签到率</span>
                    <div><span class="metric-value">{{ mySummary.rate }}</span><span class="metric-unit">%</span></div>
                    <span class="metric-hint">已过工作日 {{ mySummary.workdays }} 天</span>
                  </div>
                  <div class="metric-card amber">
                    <span class="metric-label">本月迟到次数</span>
                    <div><span class="metric-value">{{ mySummary.late }}</span><span class="metric-unit">次</span></div>
                    <span class="metric-hint">09:00 后签到计为迟到</span>
                  </div>
                  <div class="metric-card blue">
                    <span class="metric-label">本月缺卡次数</span>
                    <div><span class="metric-value">{{ mySummary.missed }}</span><span class="metric-unit">次</span></div>
                    <span class="metric-hint">周末与已通过请假不计</span>
                  </div>
                </div>

                <div class="panel-card">
                  <h3 class="panel-title">近 14 天签到趋势<span class="panel-note text-tertiary">单位：% · 仅工作日</span></h3>
                  <svg :viewBox="`0 0 ${LW} ${LH}`" class="trend-svg" preserveAspectRatio="none" role="img" aria-label="近 14 天个人签到趋势">
                    <defs>
                      <linearGradient id="self-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" :stop-color="C.present" stop-opacity="0.35" />
                        <stop offset="1" :stop-color="C.present" stop-opacity="0" />
                      </linearGradient>
                    </defs>
                    <line v-for="g in 3" :key="g" x1="0" :y1="(g * LH) / 3" :x2="LW" :y2="(g * LH) / 3"
                      stroke="rgba(255,255,255,0.07)" stroke-dasharray="4 6" />
                    <polygon :points="myTrendLine.area" fill="url(#self-fill)" />
                    <polyline :points="myTrendLine.line" fill="none" :stroke="C.present" stroke-width="2.5"
                      stroke-linejoin="round" stroke-linecap="round" />
                    <circle v-for="(d, i) in myTrendLine.dots" :key="i" :cx="d.x" :cy="d.y" r="2.6" :fill="C.present" />
                  </svg>
                  <div class="chart-x text-tertiary num">
                    <span v-for="(l, i) in myTrendX" :key="i">{{ l }}</span>
                  </div>
                </div>

                <div class="panel-card">
                  <h3 class="panel-title">近期签到明细<span class="panel-note text-tertiary">近 14 天工作日</span></h3>
                  <div class="table-wrap">
                    <table class="data-table">
                      <thead><tr><th>日期</th><th>签到时间</th><th>状态</th></tr></thead>
                      <tbody>
                        <tr v-for="r in myRecords" :key="r.date">
                          <td class="td-strong num">{{ r.date }} · 周{{ weekdayOf(r.date) }}</td>
                          <td class="num text-secondary">{{ r.time }}</td>
                          <td><span class="tag" :class="RECORD_TAG[r.state]">{{ r.state }}</span></td>
                        </tr>
                      </tbody>
                    </table>
                    <EmptyState v-if="!myRecords.length" compact icon="checkin" title="近 14 天还没有签到记录" hint="可回看的日期从入职当天开始" />
                  </div>
                </div>
              </template>

              <template v-else>
                <div class="module-head">
                  <div>
                    <h2 class="module-title">考勤统计</h2>
                    <p class="module-sub text-tertiary">{{ deptWord }}出勤概况、签到率趋势与异常明细</p>
                  </div>
                  <div class="filter-group" role="group" aria-label="时间范围">
                    <button
                      v-for="r in ranges"
                      :key="r.key"
                      class="filter-btn"
                      :class="{ active: range === r.key }"
                      @click="range = r.key"
                    >{{ r.label }}</button>
                  </div>
                </div>

                <div class="metric-row">
                  <div class="metric-card green">
                    <span class="metric-label">总出勤人数</span>
                    <div><span class="metric-value">{{ checkedToday }}</span><span class="metric-unit">人</span></div>
                    <span class="metric-hint">{{ dayLabel }}已签到 · 在册 {{ totalStaff }} 人</span>
                  </div>
                  <div class="metric-card amber">
                    <span class="metric-label">总缺勤人数</span>
                    <div><span class="metric-value">{{ absentToday }}</span><span class="metric-unit">人</span></div>
                    <span class="metric-hint">含迟到未打卡与请假</span>
                  </div>
                  <div class="metric-card blue">
                    <span class="metric-label">平均签到率</span>
                    <div><span class="metric-value">{{ avgRate }}</span><span class="metric-unit">%</span></div>
                    <span class="metric-hint">近 {{ range }} 天签到率均值</span>
                  </div>
                </div>

                <div class="panel-card">
                  <h3 class="panel-title">签到率趋势<span class="panel-note text-tertiary">单位：人 / 日</span></h3>
                  <svg :viewBox="`0 0 ${LW} ${LH}`" class="trend-svg" preserveAspectRatio="none" role="img" aria-label="近段时间每日签到人数">
                    <defs>
                      <linearGradient id="att-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" :stop-color="C.present" stop-opacity="0.35" />
                        <stop offset="1" :stop-color="C.present" stop-opacity="0" />
                      </linearGradient>
                    </defs>
                    <line v-for="g in 3" :key="g" x1="0" :y1="(g * LH) / 3" :x2="LW" :y2="(g * LH) / 3"
                      stroke="rgba(255,255,255,0.07)" stroke-dasharray="4 6" />
                    <polygon :points="attendanceLine.area" fill="url(#att-fill)" />
                    <polyline :points="attendanceLine.line" fill="none" :stroke="C.present" stroke-width="2.5"
                      stroke-linejoin="round" stroke-linecap="round" />
                    <circle v-for="(d, i) in attendanceLine.dots" :key="i" :cx="d.x" :cy="d.y" r="2.6"
                      :fill="C.present" />
                  </svg>
                  <div class="chart-x text-tertiary num">
                    <span v-for="(l, i) in trendX" :key="i">{{ l }}</span>
                  </div>
                </div>

                <div class="panel-card">
                  <h3 class="panel-title">异常打卡明细<span class="panel-note text-tertiary">共 {{ abnormalRows.length }} 条</span></h3>
                  <div class="table-wrap">
                    <table class="data-table">
                      <thead><tr><th>人员</th><th>部门</th><th>异常类型</th><th>日期</th><th>打卡时间</th><th>状态</th></tr></thead>
                      <tbody>
                        <tr v-for="r in abnormalRows.slice(0, 6)" :key="r.full + r.name">
                          <td class="td-strong">{{ r.name }}</td>
                          <td class="text-secondary">{{ r.dept }}</td>
                          <td><span class="tag" :class="AB_TAG[r.type]">{{ r.type }}</span></td>
                          <td class="num text-secondary">{{ r.date }}</td>
                          <td class="num text-tertiary">{{ r.time }}</td>
                          <td class="text-tertiary">待确认</td>
                        </tr>
                      </tbody>
                    </table>
                    <EmptyState v-if="!abnormalRows.length" compact icon="checkin" title="近 30 天没有异常打卡记录" />
                  </div>
                </div>
              </template>
            </template>

            <!-- ========== 部门人员统计 ========== -->
            <template v-else-if="active === 'dept'">
              <div class="module-head">
                <div>
                  <h2 class="module-title">部门人员统计</h2>
                  <p class="module-sub text-tertiary">{{ statScope === 'department' ? '本部门' : '各部门' }}人数分布、在岗人数与占比明细</p>
                </div>
                <span class="module-chip num">{{ deptChip }}</span>
              </div>

              <div class="two-col">
                <div class="panel-card">
                  <h3 class="panel-title">{{ statScope === 'department' ? '本部门' : '各部门' }}人数环形图</h3>
                  <div class="chart-inline">
                    <svg viewBox="0 0 140 140" class="donut">
                      <defs>
                        <linearGradient id="dept-main-grad" x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0" :stop-color="C.primary" />
                          <stop offset="1" :stop-color="C.blue" />
                        </linearGradient>
                      </defs>
                      <circle cx="70" cy="70" :r="R" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="14" />
                      <circle v-for="(s, i) in donutSegs" :key="i" cx="70" cy="70" :r="R" fill="none"
                        :stroke="s.main ? 'url(#dept-main-grad)' : s.color" stroke-width="14" stroke-linecap="butt"
                        :stroke-dasharray="s.dash" :stroke-dashoffset="s.offset" transform="rotate(-90 70 70)" />
                      <text x="70" y="66" text-anchor="middle" class="donut-num">{{ deptTotal }}</text>
                      <text x="70" y="84" text-anchor="middle" class="donut-label">在册总人数</text>
                    </svg>
                    <ul class="chart-legend">
                      <li v-for="s in donutSegs" :key="s.name">
                        <i :class="{ 'legend-main': s.main }" :style="s.main ? {} : { background: s.color }"></i>
                        <span class="text-secondary">{{ s.name }}</span>
                        <span class="num text-tertiary">{{ s.v }} · {{ s.pct }}%</span>
                      </li>
                    </ul>
                  </div>
                </div>

                <div class="panel-card">
                  <h3 class="panel-title">{{ statScope === 'department' ? '本部门' : '各部门' }}在岗人数</h3>
                  <div class="bars">
                    <div v-for="d in deptRows" :key="d.name" class="bar-col">
                      <span class="bar-val num text-secondary">{{ d.v }}</span>
                      <div class="bar-track">
                        <div class="bar-v" :style="{ '--p': d.v / dutyMax }"></div>
                      </div>
                      <span class="bar-name text-tertiary">{{ d.name }}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div class="panel-card">
                <h3 class="panel-title">部门人数占比<span class="panel-note text-tertiary">按在册人数统计</span></h3>
                <div class="table-wrap">
                  <table class="data-table">
                    <thead><tr><th>部门</th><th>人数</th><th>占比</th><th>在岗人数</th><th>占比分布</th></tr></thead>
                    <tbody>
                      <tr v-for="d in deptRows" :key="d.name">
                        <td class="td-strong">{{ d.name }}</td>
                        <td class="num">{{ d.v }}</td>
                        <td class="num text-secondary">{{ d.pct }}%</td>
                        <td class="num text-secondary">{{ d.v }}</td>
                        <td>
                          <div class="inline-track"><div class="inline-fill" :style="{ transform: `scaleX(${d.pct / 100})` }"></div></div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </template>

            <!-- ========== 打卡异常统计 ========== -->
            <template v-else-if="active === 'abnormal'">
              <div class="module-head">
                <div>
                  <h2 class="module-title">打卡异常统计</h2>
                  <p class="module-sub text-tertiary">近 30 天异常类型分布与人员明细</p>
                </div>
                <span class="module-chip num">共 {{ abnormalTotal }} 条异常</span>
              </div>

              <EmptyState v-if="!abnormalTotal" icon="checkin" title="近 30 天没有迟到或缺卡记录" hint="已通过的请假不计入缺卡" />

              <template v-else>
                <div class="metric-row" :class="{ auto: abnormalStats.length !== 3 }">
                  <div
                    v-for="s in abnormalStats"
                    :key="s.label"
                    class="metric-card"
                    :class="s.label === '缺卡' ? 'amber' : 'blue'"
                  >
                    <span class="metric-label">{{ s.label }}</span>
                    <div><span class="metric-value">{{ s.value }}</span><span class="metric-unit">次</span></div>
                    <span class="metric-hint">占异常总数 {{ Math.round((s.value / abnormalTotal) * 100) }}%</span>
                  </div>
                </div>

                <div class="two-col">
                  <div class="panel-card">
                    <h3 class="panel-title">异常类型分布</h3>
                    <div class="chart-inline">
                      <svg viewBox="0 0 140 140" class="pie">
                        <path v-for="(s, i) in pieSlices" :key="i" :d="s.path" :fill="s.color"
                          stroke="rgba(11,15,30,0.6)" stroke-width="1.5" />
                        <circle cx="70" cy="70" r="30" fill="#101528" opacity="0.92" />
                        <text x="70" y="67" text-anchor="middle" class="donut-num">{{ abnormalTotal }}</text>
                        <text x="70" y="82" text-anchor="middle" class="donut-label">异常总数</text>
                      </svg>
                      <ul class="chart-legend">
                        <li v-for="s in pieSlices" :key="s.label">
                          <i :style="{ background: s.color }"></i>
                          <span class="text-secondary">{{ s.label }}</span>
                          <span class="num text-tertiary">{{ s.value }} · {{ s.pct }}%</span>
                        </li>
                      </ul>
                    </div>
                  </div>

                  <div class="panel-card">
                    <h3 class="panel-title">各类型数量对比</h3>
                    <div class="hbars">
                      <div v-for="s in abnormalStats" :key="s.label" class="hbar-row">
                        <span class="hbar-name text-secondary">{{ s.label }}</span>
                        <div class="hbar-track">
                          <div class="hbar-fill" :style="{ '--p': s.value / abnormalTotal, background: s.color }"></div>
                        </div>
                        <span class="hbar-val num text-tertiary">{{ s.value }}</span>
                      </div>
                    </div>
                    <p class="panel-tip text-tertiary">{{ abnormalTip }}</p>
                  </div>
                </div>

                <div class="panel-card">
                  <h3 class="panel-title">异常人员明细<span class="panel-note text-tertiary">人员 · 部门 · 异常类型 · 日期</span></h3>
                  <div class="table-wrap">
                    <table class="data-table">
                      <thead><tr><th>人员</th><th>部门</th><th>异常类型</th><th>日期</th><th>打卡时间</th><th>处理状态</th></tr></thead>
                      <tbody>
                        <tr v-for="r in abnormalRows" :key="r.full + r.name">
                          <td class="td-strong">{{ r.name }}</td>
                          <td class="text-secondary">{{ r.dept }}</td>
                          <td><span class="tag" :class="AB_TAG[r.type]">{{ r.type }}</span></td>
                          <td class="num text-secondary">{{ r.date }}</td>
                          <td class="num text-tertiary">{{ r.time }}</td>
                          <td class="text-tertiary">待确认</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </template>
            </template>

            <!-- ========== 任务统计（范围：各部门完成率 / 个人：各项任务进度） ========== -->
            <template v-else-if="active === 'task'">
              <div class="module-head">
                <div>
                  <h2 class="module-title">{{ isSelf ? '我的任务' : '任务统计' }}</h2>
                  <p class="module-sub text-tertiary">{{ isSelf ? '我的任务完成率、状态分布与明细' : `${deptWord}任务完成率、状态分布与明细` }}</p>
                </div>
                <span class="module-chip num">共 {{ taskTotal }} 项 · 已完成 {{ taskDone }} 项</span>
              </div>

              <div class="metric-row">
                <div class="metric-card blue">
                  <span class="metric-label">任务总数</span>
                  <div><span class="metric-value">{{ taskTotal }}</span><span class="metric-unit">项</span></div>
                  <span class="metric-hint">已完成 {{ taskDone }} 项</span>
                </div>
                <div class="metric-card green">
                  <span class="metric-label">平均完成率</span>
                  <div><span class="metric-value">{{ taskRate }}</span><span class="metric-unit">%</span></div>
                  <span class="metric-hint">按各项任务进度取均值</span>
                </div>
                <div class="metric-card amber">
                  <span class="metric-label">逾期任务</span>
                  <div><span class="metric-value">{{ taskOverdue }}</span><span class="metric-unit">项</span></div>
                  <span class="metric-hint">截止已过且进度未到 100%</span>
                </div>
              </div>

              <div class="two-col">
                <div v-if="!isSelf" class="panel-card">
                  <h3 class="panel-title">{{ deptWord }}任务完成率<span class="panel-note text-tertiary">单位：%</span></h3>
                  <div v-if="taskDepts.length" class="bars">
                    <div v-for="d in taskDepts" :key="d.name" class="bar-col">
                      <span class="bar-val num text-secondary">{{ d.rate }}%</span>
                      <div class="bar-track">
                        <div class="bar-v" :style="{ '--p': d.rate / taskDeptMax }"></div>
                      </div>
                      <span class="bar-name text-tertiary" :title="d.name">{{ d.name }}</span>
                    </div>
                  </div>
                  <EmptyState v-else compact icon="tasks" title="范围内还没有任务" />
                </div>
                <div v-else class="panel-card">
                  <h3 class="panel-title">各项任务进度<span class="panel-note text-tertiary">最近截止的 6 项</span></h3>
                  <div class="hbars">
                    <div v-for="t in myTaskBars" :key="t.id" class="hbar-row">
                      <span class="hbar-name wide text-secondary" :title="t.title">{{ t.title }}</span>
                      <div class="hbar-track">
                        <div class="hbar-fill" :style="{ '--p': Math.min(100, t.progress) / 100, background: STATUS_COLOR[tasks.statusOf(t)] }"></div>
                      </div>
                      <span class="hbar-val num text-tertiary">{{ Math.min(100, t.progress) }}%</span>
                    </div>
                  </div>
                  <EmptyState v-if="!myTaskBars.length" compact icon="tasks" title="你还没有被指派任务" />
                </div>

                <div class="panel-card">
                  <h3 class="panel-title">任务状态分布<span class="panel-note text-tertiary">共 {{ taskTotal }} 项</span></h3>
                  <div v-if="taskTotal" class="chart-inline">
                    <svg viewBox="0 0 140 140" class="donut">
                      <circle cx="70" cy="70" :r="R" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="14" />
                      <circle v-for="s in taskDonut" :key="s.label" cx="70" cy="70" :r="R" fill="none"
                        :stroke="s.color" stroke-width="14" stroke-linecap="butt"
                        :stroke-dasharray="s.dash" :stroke-dashoffset="s.offset" transform="rotate(-90 70 70)" />
                      <text x="70" y="66" text-anchor="middle" class="donut-num">{{ taskTotal }}</text>
                      <text x="70" y="84" text-anchor="middle" class="donut-label">任务总数</text>
                    </svg>
                    <ul class="chart-legend">
                      <li v-for="s in taskDonut" :key="s.label">
                        <i :style="{ background: s.color }"></i>
                        <span class="text-secondary">{{ s.label }}</span>
                        <span class="num text-tertiary">{{ s.value }} · {{ s.pct }}%</span>
                      </li>
                    </ul>
                  </div>
                  <EmptyState v-else compact icon="tasks" title="暂无任务" />
                </div>
              </div>

              <!-- 明细表只对有任务查看范围的角色展示（hr / finance 仅看聚合口径） -->
              <div v-if="canListTasks" class="panel-card">
                <h3 class="panel-title">任务明细<span class="panel-note text-tertiary">共 {{ taskPageTotal }} 项</span></h3>
                <div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>任务</th>
                        <th v-if="isSelf">发布人</th>
                        <template v-else><th>被指派人</th><th>部门</th></template>
                        <th>进度</th><th>状态</th><th>截止</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="t in taskPageRows" :key="t.id">
                        <td class="td-strong task-title-cell" :title="t.title">{{ t.title }}</td>
                        <td class="text-secondary">{{ isSelf ? t.publisher : t.assignee }}</td>
                        <td v-if="!isSelf" class="text-secondary">{{ t.dept }}</td>
                        <td>
                          <div class="progress-cell">
                            <div class="inline-track"><div class="inline-fill" :class="{ done: t.progress >= 100 }" :style="{ transform: `scaleX(${Math.min(100, t.progress) / 100})` }"></div></div>
                            <span class="num text-tertiary">{{ Math.min(100, t.progress) }}%</span>
                          </div>
                        </td>
                        <td><span class="tag" :class="STATUS_TAG[tasks.statusOf(t)]">{{ tasks.statusOf(t) }}</span></td>
                        <td class="num text-secondary">{{ t.due }}</td>
                      </tr>
                    </tbody>
                  </table>
                  <EmptyState v-if="!taskPageRows.length" compact icon="tasks" title="暂无任务" />
                </div>
                <AppPager
                  v-model:page="taskPage"
                  :page-list="taskPageList"
                  :total="taskPageTotal"
                  :total-pages="taskPages"
                  :page-size="8"
                />
              </div>
            </template>

            <!-- ========== 申请统计 ========== -->
            <template v-else-if="active === 'approval'">
              <div class="module-head">
                <div>
                  <h2 class="module-title">{{ isSelf ? '我的申请' : '申请统计' }}</h2>
                  <p class="module-sub text-tertiary">{{ isSelf ? '我的申请类型分布、状态与明细' : `${deptWord}申请类型分布、状态与通过率` }}</p>
                </div>
                <span class="module-chip num">共 {{ appTotal }} 条 · 已通过 {{ appLeaveDays }} 天</span>
              </div>

              <div class="metric-row">
                <div class="metric-card blue">
                  <span class="metric-label">申请总数</span>
                  <div><span class="metric-value">{{ appTotal }}</span><span class="metric-unit">条</span></div>
                  <span class="metric-hint">含草稿与已撤回</span>
                </div>
                <div class="metric-card amber">
                  <span class="metric-label">待审批</span>
                  <div><span class="metric-value">{{ appPending }}</span><span class="metric-unit">条</span></div>
                  <span class="metric-hint">已提交且尚未处理</span>
                </div>
                <div class="metric-card green">
                  <span class="metric-label">通过率</span>
                  <div><span class="metric-value">{{ appDecided ? appPassRate : '—' }}</span><span class="metric-unit">{{ appDecided ? '%' : '' }}</span></div>
                  <span class="metric-hint">已审结 {{ appDecided }} 条</span>
                </div>
              </div>

              <div class="two-col">
                <div class="panel-card">
                  <h3 class="panel-title">申请类型分布<span class="panel-note text-tertiary">单位：条</span></h3>
                  <div class="hbars">
                    <div v-for="t in appTypes" :key="t.name" class="hbar-row">
                      <span class="hbar-name text-secondary">{{ t.name }}</span>
                      <div class="hbar-track">
                        <div class="hbar-fill" :style="{ '--p': t.v / appTypeMax, background: t.color }"></div>
                      </div>
                      <span class="hbar-val num text-tertiary">{{ t.v }}</span>
                    </div>
                  </div>
                  <EmptyState v-if="!appTypes.length" compact icon="approvals" title="范围内还没有申请" />
                </div>

                <div class="panel-card">
                  <h3 class="panel-title">申请状态分布<span class="panel-note text-tertiary">共 {{ appTotal }} 条</span></h3>
                  <div v-if="appTotal" class="chart-inline">
                    <svg viewBox="0 0 140 140" class="donut">
                      <circle cx="70" cy="70" :r="R" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="14" />
                      <circle v-for="s in appDonut" :key="s.label" cx="70" cy="70" :r="R" fill="none"
                        :stroke="s.color" stroke-width="14" stroke-linecap="butt"
                        :stroke-dasharray="s.dash" :stroke-dashoffset="s.offset" transform="rotate(-90 70 70)" />
                      <text x="70" y="66" text-anchor="middle" class="donut-num">{{ appTotal }}</text>
                      <text x="70" y="84" text-anchor="middle" class="donut-label">申请总数</text>
                    </svg>
                    <ul class="chart-legend">
                      <li v-for="s in appDonut" :key="s.label">
                        <i :style="{ background: s.color }"></i>
                        <span class="text-secondary">{{ s.label }}</span>
                        <span class="num text-tertiary">{{ s.value }} · {{ s.pct }}%</span>
                      </li>
                    </ul>
                  </div>
                  <EmptyState v-else compact icon="approvals" title="暂无申请" />
                </div>
              </div>

              <!-- 明细表只对有审批范围的角色展示（hr / finance 仅看聚合口径） -->
              <div v-if="canListApps" class="panel-card">
                <h3 class="panel-title">申请明细<span class="panel-note text-tertiary">共 {{ appPageTotal }} 条</span></h3>
                <div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>编号</th>
                        <th v-if="!isSelf">申请人</th>
                        <th>类型</th><th>起止日期</th><th>天数</th><th>状态</th><th>提交时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="a in appPageRows" :key="a.id">
                        <td class="num text-tertiary">{{ a.code }}</td>
                        <td v-if="!isSelf" class="td-strong">{{ a.applicant }} <span class="text-tertiary dept-inline">· {{ a.dept }}</span></td>
                        <td><span class="tag tag-blue">{{ a.type }}</span></td>
                        <td class="num text-secondary">{{ a.start.slice(5) }} → {{ a.end.slice(5) }}</td>
                        <td class="num">{{ a.days }}</td>
                        <td><span class="tag" :class="APP_TAG[a.status]">{{ a.status }}</span></td>
                        <td class="num text-tertiary">{{ a.submittedAt || a.createdAt }}</td>
                      </tr>
                    </tbody>
                  </table>
                  <EmptyState v-if="!appPageRows.length" compact icon="approvals" title="暂无申请" />
                </div>
                <AppPager
                  v-model:page="appPage"
                  :page-list="appPageList"
                  :total="appPageTotal"
                  :total-pages="appPages"
                  :page-size="8"
                />
              </div>
            </template>

            <!-- ========== 月度汇总统计 ========== -->
            <template v-else>
              <div class="module-head">
                <div>
                  <h2 class="module-title">月度汇总统计</h2>
                  <p class="module-sub text-tertiary">{{ monthLabel(THIS_MONTH) }} · 签到率与出勤汇总</p>
                </div>
                <GlassButton variant="primary" class="export-btn" @click="exportReport">
                  <AppIcon name="download" :size="14" /> 导出汇总报表
                </GlassButton>
              </div>

              <div class="metric-row">
                <div class="metric-card green">
                  <span class="metric-label">本月整体签到率</span>
                  <div><span class="metric-value">{{ monthRate }}</span><span class="metric-unit">%</span></div>
                  <span class="metric-hint">较上月 {{ monthDiff >= 0 ? '+' : '' }}{{ monthDiff }}%</span>
                </div>
                <div class="metric-card green">
                  <span class="metric-label">出勤汇总</span>
                  <div><span class="metric-value">{{ avgPresent }}</span><span class="metric-unit">人</span></div>
                  <span class="metric-hint">日均出勤人数</span>
                </div>
                <div class="metric-card amber">
                  <span class="metric-label">缺勤汇总</span>
                  <div><span class="metric-value">{{ avgAbsent }}</span><span class="metric-unit">人</span></div>
                  <span class="metric-hint">日均缺勤人数</span>
                </div>
              </div>

              <div class="panel-card">
                <h3 class="panel-title">月度签到趋势<span class="panel-note text-tertiary">近 30 日签到人数</span></h3>
                <svg :viewBox="`0 0 ${LW} ${LH}`" class="trend-svg" preserveAspectRatio="none" role="img" aria-label="近 30 日每日签到人数">
                  <defs>
                    <linearGradient id="month-fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" :stop-color="C.primary" stop-opacity="0.45" />
                      <stop offset="1" stop-color="C.primary" stop-opacity="0" />
                    </linearGradient>
                  </defs>
                  <line v-for="g in 3" :key="g" x1="0" :y1="(g * LH) / 3" :x2="LW" :y2="(g * LH) / 3"
                    stroke="rgba(255,255,255,0.07)" stroke-dasharray="4 6" />
                  <polygon :points="monthlyLine.area" fill="url(#month-fill)" />
                  <polyline :points="monthlyLine.line" fill="none" :stroke="C.present" stroke-width="2.5"
                    stroke-linejoin="round" stroke-linecap="round" />
                </svg>
                <div class="chart-x text-tertiary num">
                  <span v-for="(l, i) in monthX" :key="i">{{ l }}</span>
                </div>
              </div>

              <div class="panel-card">
                <h3 class="panel-title">按周汇总<span class="panel-note text-tertiary">出勤 / 缺勤 / 签到率</span></h3>
                <div class="table-wrap">
                  <table class="data-table">
                    <thead><tr><th>周期</th><th>日期范围</th><th>日均出勤人数</th><th>日均缺勤人数</th><th>签到率</th><th>占比分布</th></tr></thead>
                    <tbody>
                      <tr v-for="w in weeklyRows" :key="w.week">
                        <td class="td-strong">{{ w.week }}</td>
                        <td class="num text-tertiary">{{ w.range }}</td>
                        <td class="num text-secondary">{{ w.present }}</td>
                        <td class="num text-secondary">{{ w.absent }}</td>
                        <td class="num">{{ w.rate }}%</td>
                        <td>
                          <div class="inline-track"><div class="inline-fill" :style="{ transform: `scaleX(${w.rate / 100})` }"></div></div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </template>
            </div>
          </PaneSwitch>
        </div>
      </GlassCard>
    </div>
  </div>
</template>

<style scoped>
@import './page.css';

/* ---------- 页面标题组：放大加粗 + 柔和渐变，副标题降层级 ---------- */
.page-head { margin-bottom: var(--sp-2); }
.page-title {
  margin: 0;
  font-size: 28px;
  font-weight: 800;
  line-height: 1.25;
  letter-spacing: 0.6px;
  background: linear-gradient(100deg, #FFFFFF 0%, var(--accent-tint) 48%, var(--accent-soft-3) 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;
}
.page-sub {
  margin: 7px 0 0;
  font-size: 12px;
  letter-spacing: 0.3px;
  color: rgba(242, 245, 250, 0.36);
}

/* 本页指定配色与统一圆角 */
.stats-page {
  height: calc(100vh - 182px);
  min-height: 520px;
}
.stats-layout {
  --stat-primary: var(--accent-deep);
  --stat-present: #27C275;
  --stat-absent: #F5A623;
  --stat-radius: 12px;
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 190px minmax(0, 1fr);
  gap: var(--card-gap);
  align-items: stretch;
}

/* ---------- 左侧：无外层大框，独立毛玻璃卡片等高均分（6 个模块时更紧凑，高度不足可滚动） ---------- */
.side-nav {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  overflow-x: hidden;
  overflow-y: auto;
}
.nav-card {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 6px;
  width: 100%;
  padding: 14px 18px !important;
  border-radius: var(--stat-radius) !important;
  color: var(--text-secondary);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.nav-title {
  font-size: var(--fs-14);
  font-weight: 600;
  line-height: 1.4;
  color: var(--text-primary);
}
.nav-stat {
  font-size: var(--fs-20);
  font-weight: 700;
  line-height: 1.2;
  color: #fff;
  font-family: var(--font-mono);
}
.nav-card.active .nav-stat { color: #fff; }
.nav-desc {
  font-size: var(--fs-12);
  line-height: 1.5;
  color: var(--text-tertiary);
  transition: color var(--dur-micro) var(--ease-standard);
}
.nav-card:hover .nav-desc { color: var(--text-secondary); }
.nav-card.active,
.nav-card.active:hover {
  background: linear-gradient(135deg, rgba(var(--accent-deep-rgb), 0.72), rgba(var(--accent-rgb), 0.24)) !important;
  border-color: rgba(var(--accent-rgb), 0.6) !important;
  box-shadow: 0 8px 24px rgba(var(--accent-deep-rgb), 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.14) !important;
}
.nav-card.active .nav-title { color: #FFFFFF; font-weight: 700; }
.nav-card.active .nav-desc { color: rgba(242, 245, 250, 0.62); }

/* ---------- 右侧独立毛玻璃容器：外框固定，内容区上下滚动 ---------- */
.main-panel {
  min-width: 0;
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  padding: var(--sp-5) !important;
  border-radius: var(--stat-radius);
}
.panel-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding-right: 8px;
}
.module-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--sp-4);
  padding-bottom: var(--sp-4);
  margin-bottom: var(--sp-4);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.module-title {
  margin: 0;
  font-size: var(--fs-20);
  font-weight: 700;
  letter-spacing: 0.5px;
  color: var(--text-primary);
}
.module-sub { margin: 5px 0 0; font-size: var(--fs-12); }
.module-chip {
  padding: 6px 12px;
  border-radius: var(--stat-radius);
  border: 1px solid rgba(var(--accent-rgb), 0.3);
  background: rgba(var(--accent-deep-rgb), 0.28);
  color: var(--text-secondary);
  font-size: var(--fs-12);
  white-space: nowrap;
}

/* 时间范围筛选 */
.filter-group {
  display: flex;
  gap: 4px;
  padding: 4px;
  border-radius: var(--stat-radius);
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.04);
}
.filter-btn {
  padding: 6px 12px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--fs-12);
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: all var(--dur-micro) var(--ease-standard);
}
.filter-btn:hover { background: rgba(255, 255, 255, 0.07); color: var(--text-primary); }
.filter-btn.active {
  background: rgba(var(--accent-deep-rgb), 0.65);
  color: var(--text-primary);
  box-shadow: inset 0 0 0 1px rgba(var(--accent-rgb), 0.45);
}

/* 数字指标卡 */
.metric-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--card-gap);
  margin-bottom: var(--card-gap);
}
.metric-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 18px;
  border-radius: var(--stat-radius);
  border: 1px solid var(--glass-border);
  background: linear-gradient(150deg, rgba(var(--accent-deep-rgb), 0.28), rgba(255, 255, 255, 0.035));
  transition: background var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard);
}
.metric-card:hover { background: rgba(var(--accent-deep-rgb), 0.38); border-color: rgba(255, 255, 255, 0.18); }
.metric-label { font-size: var(--fs-12); color: var(--text-tertiary); }
.metric-value {
  font-size: var(--fs-32);
  font-weight: 700;
  line-height: 1.25;
  font-family: var(--font-mono);
  color: var(--text-primary);
}
.metric-unit { margin-left: 5px; font-size: var(--fs-13); color: var(--text-secondary); }
.metric-hint { font-size: var(--fs-12); color: var(--text-tertiary); }
.metric-card.green .metric-value { color: var(--stat-present); }
.metric-card.amber .metric-value { color: var(--stat-absent); }
.metric-card.blue .metric-value { color: var(--accent-soft-4); }
.metric-card.purple .metric-value { color: #A78BFA; }

/* 指标不足 3 个时均分整行（如打卡异常只有迟到 / 缺卡两类） */
.metric-row.auto { grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); }

/* 内容面板 */
.two-col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--card-gap); }
.panel-card {
  padding: 18px;
  margin-bottom: var(--card-gap);
  border-radius: var(--stat-radius);
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.035);
  transition: background var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard);
}
.two-col .panel-card { margin-bottom: 0; }
.panel-card:last-child { margin-bottom: 0; }
.panel-card:hover { background: rgba(255, 255, 255, 0.06); border-color: rgba(255, 255, 255, 0.16); }
.panel-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  margin: 0 0 var(--sp-4);
  font-size: var(--fs-14);
  font-weight: 600;
  color: var(--text-primary);
}
.panel-note { font-size: var(--fs-12); font-weight: 400; }
.panel-tip { margin: 16px 0 0; font-size: var(--fs-12); line-height: 1.6; }
.panel-card .pager { margin-top: 14px; }

/* 折线图 */
.trend-svg { display: block; width: 100%; height: 190px; }
.chart-x { display: flex; justify-content: space-between; margin-top: 6px; font-size: var(--fs-12); }

/* 环形 / 饼图 */
.chart-inline { display: flex; align-items: center; gap: 20px; }
.donut, .pie { width: 148px; height: 148px; flex: none; }
.donut circle { transition: stroke-dasharray 700ms var(--ease-spring); }
.donut-num { fill: var(--text-primary); font-size: 24px; font-weight: 700; font-family: var(--font-mono); }
.donut-label { fill: var(--text-tertiary); font-size: 10px; }
.chart-legend { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 9px; flex: 1; }
.chart-legend li { display: flex; align-items: center; gap: 8px; font-size: var(--fs-13); }
.chart-legend i { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.chart-legend i.legend-main { background: linear-gradient(135deg, var(--stat-primary), var(--accent-from)); }
.chart-legend .num { margin-left: auto; }

/* 柱状图（只动 transform，符合 PRD §6.6） */
.bars { display: flex; align-items: flex-end; justify-content: space-around; height: 190px; padding-top: 8px; }
.bar-col { display: flex; flex-direction: column; align-items: center; gap: 8px; height: 100%; flex: 1; min-width: 0; }
.bar-val { font-size: var(--fs-12); }
.bar-track {
  flex: 1; width: 46px; border-radius: 9px;
  background: rgba(255, 255, 255, 0.05);
  display: flex; align-items: flex-end; overflow: hidden;
}
.bar-v {
  width: 100%; height: 100%; border-radius: 9px 9px 0 0;
  background: linear-gradient(180deg, var(--accent-from), var(--stat-primary));
  transform: scaleY(var(--p, 0));
  transform-origin: center bottom;
  transition: transform 700ms var(--ease-spring);
}
.bar-name {
  max-width: 100%;
  font-size: var(--fs-12);
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 横向条 */
.hbars { display: flex; flex-direction: column; gap: 16px; padding: 8px 0; }
.hbar-row { display: flex; align-items: center; gap: 12px; }
.hbar-name { width: 40px; font-size: var(--fs-13); flex: none; }
.hbar-name.wide { width: 148px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hbar-track { flex: 1; height: 14px; border-radius: 7px; background: rgba(255, 255, 255, 0.05); overflow: hidden; }
.hbar-fill {
  width: 100%; height: 100%; border-radius: 7px;
  transform: scaleX(var(--p, 0));
  transform-origin: left center;
  transition: transform 700ms var(--ease-spring);
}
.hbar-val { width: 34px; text-align: right; font-size: var(--fs-12); }

/* 表格（隔行浅底色） */
.table-wrap { overflow-x: auto; }
.data-table { width: 100%; border-collapse: collapse; font-size: var(--fs-13); }
.data-table th {
  text-align: left; padding: 10px 12px;
  font-size: var(--fs-12); font-weight: 500; color: var(--text-tertiary);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08); white-space: nowrap;
}
.data-table td { padding: 11px 12px; border-bottom: 1px solid rgba(255, 255, 255, 0.045); color: var(--text-primary); }
.data-table tbody tr:nth-child(even) { background: rgba(255, 255, 255, 0.028); }
.data-table tbody tr:hover { background: rgba(var(--accent-rgb), 0.10); }
.data-table tbody tr:last-child td { border-bottom: none; }
.td-strong { font-weight: 600; }
.task-title-cell { max-width: 240px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dept-inline { font-weight: 400; font-size: var(--fs-12); white-space: nowrap; }
.progress-cell { display: flex; align-items: center; gap: 8px; min-width: 132px; }
.progress-cell .num { width: 38px; text-align: right; font-size: var(--fs-12); }
.tag { padding: 3px 9px; border-radius: var(--radius-tag); font-size: var(--fs-12); white-space: nowrap; display: inline-block; }
.tag-amber { color: var(--stat-absent); background: rgba(245, 166, 35, 0.14); }
.tag-blue { color: var(--accent-soft); background: rgba(var(--accent-rgb), 0.16); }
.tag-purple { color: #B9A5FF; background: rgba(139, 92, 246, 0.16); }
.tag-green { color: var(--stat-present); background: rgba(39, 194, 117, 0.14); }
.tag-red { color: #F56C6C; background: rgba(245, 108, 108, 0.14); }
.tag-gray { color: var(--text-secondary); background: rgba(255, 255, 255, 0.07); }
.inline-track { width: 100%; min-width: 90px; height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.06); overflow: hidden; }
.inline-fill {
  width: 100%; height: 100%; border-radius: 4px;
  background: linear-gradient(90deg, var(--stat-primary), var(--accent-from));
  transform: scaleX(1);
  transform-origin: left center;
  transition: transform 700ms var(--ease-spring);
}
.inline-fill.done { background: linear-gradient(90deg, rgba(39, 194, 117, 0.45), var(--stat-present)); }

/* 导出按钮沿用主色 */
.export-btn { border-radius: var(--stat-radius); background: linear-gradient(135deg, var(--stat-primary), var(--accent-mid)) !important; }
.export-btn:hover { box-shadow: 0 6px 26px rgba(var(--accent-deep-rgb), 0.55) !important; }

@media (max-width: 1180px) {
  .stats-layout { grid-template-columns: 176px minmax(0, 1fr); }
  .two-col { grid-template-columns: 1fr; }
  .two-col .panel-card { margin-bottom: 0; }
}
@media (max-width: 860px) {
  .stats-page { height: auto; min-height: 0; }
  .stats-layout { flex: none; grid-template-columns: 1fr; }
  .side-nav { height: auto; overflow: visible; flex-direction: row; flex-wrap: wrap; }
  .nav-card { width: auto; flex: 1 1 200px; min-height: 84px; }
  .main-panel { height: auto; overflow: visible; }
  .panel-scroll { overflow: visible; padding-right: 0; }
  .metric-row { grid-template-columns: 1fr; }
  .module-head { flex-direction: column; }
}
</style>
