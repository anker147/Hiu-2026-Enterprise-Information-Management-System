<script setup>
import { ref, computed } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import AppIcon from '../components/AppIcon.vue';
import Segmented from '../components/Segmented.vue';
import PaneSwitch from '../components/PaneSwitch.vue';
import EmptyState from '../components/EmptyState.vue';
import AppPager from '../components/AppPager.vue';
import { useToastStore } from '../stores/toast';
import { useAppStore } from '../stores/app';
import { useOrgStore } from '../stores/org';
import { useAttendanceStore } from '../stores/attendance';
import { scopeOf } from '../lib/permissions';
import { toDateInput, monthLabel, addMonths, addDays } from '../lib/format';
import { usePagination } from '../lib/pagination';

/**
 * 考勤签到（PRD §4.7）：今日一键签到 + 个人打卡日历（可切月）+ 范围概览。
 * 概览范围按 attendance.overview：admin / gm / hr 全局，manager 本部门，其余角色只看个人记录。
 * 签到数据来自考勤 store，与工作台签到卡、个人中心「我的签到」联动；接 API 后换 /api/v1/attendance 系列。
 */
const toast = useToastStore();
const store = useAppStore();
const org = useOrgStore();
const attendance = useAttendanceStore();

const me = computed(() => org.employees.find((e) => e.id === store.user?.id));
const overviewScope = computed(() => scopeOf(store.user?.role, 'attendance.overview')); // 'all' | 'department' | null
const canOverview = computed(() => overviewScope.value !== null);

/* ── 日期：默认今天；日历可切月，点选某天联动左侧卡片与右侧概览 ── */
const TODAY = toDateInput();
const THIS_MONTH = TODAY.slice(0, 7);
const viewMonth = ref(THIS_MONTH);
const selectedDate = ref(TODAY);
const isThisMonth = computed(() => viewMonth.value === THIS_MONTH);
const isToday = computed(() => selectedDate.value === TODAY);
const selDay = computed(() => Number(selectedDate.value.slice(8)));
const WEEKDAY = '日一二三四五六';
const weekdayOf = (iso) => WEEKDAY[new Date(`${iso}T00:00:00`).getDay()];

const monthDays = computed(() => attendance.monthOf(me.value, viewMonth.value));
const selRecord = computed(() => monthDays.value.find((c) => c.date === selectedDate.value) || null);
const WEEK = ['一', '二', '三', '四', '五', '六', '日'];
/** 日历格：周一开头，前面补空位 */
const cells = computed(() => {
  const lead = (new Date(`${viewMonth.value}-01T00:00:00`).getDay() + 6) % 7;
  return [...Array.from({ length: lead }, () => ({ d: 0 })), ...monthDays.value.map((c) => ({ ...c, today: c.date === TODAY }))];
});
const weekRows = computed(() => Math.ceil(cells.value.length / 7));
const signedCount = computed(() => monthDays.value.filter((c) => c.state === 'ok').length);
const calTitle = computed(() => `${isThisMonth.value ? '本月打卡' : monthLabel(viewMonth.value)} · 已签 ${signedCount.value} 天`);

function shiftMonth(n) {
  const ym = addMonths(viewMonth.value, n);
  if (ym > THIS_MONTH) return; // 不浏览未来月份
  const last = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)), 0).getDate();
  const max = ym === THIS_MONTH ? Number(TODAY.slice(8)) : last;
  const day = String(Math.min(selDay.value, max)).padStart(2, '0');
  viewMonth.value = ym;
  selectedDate.value = `${ym}-${day}`;
}
function backToToday() {
  viewMonth.value = THIS_MONTH;
  selectedDate.value = TODAY;
}
function selectDate(c) {
  if (!c.d || c.future) return;
  selectedDate.value = c.date;
}

/* ── 左上卡片：选中日期的签到状态 ── */
const checkedToday = computed(() => !!attendance.timeOf(me.value, TODAY));
const dayState = computed(() => {
  if (isToday.value) return checkedToday.value ? 'done' : 'pending';
  const state = selRecord.value?.state;
  if (state === 'future' || state === 'rest') return state;
  return state === 'ok' ? 'done' : 'pending';
});
const dayStateClass = computed(() => dayState.value);
const dayStateText = computed(() => {
  if (isToday.value) return checkedToday.value ? '今日已签到' : '待签到';
  if (dayState.value === 'done') return `${selDay.value}号已签到`;
  if (dayState.value === 'rest') return '休息日';
  if (dayState.value === 'future') return '未到日期';
  return `${selDay.value}号未签到`;
});
const dayIcon = computed(() => {
  if (dayState.value === 'done') return 'checkin';
  if (dayState.value === 'rest' || dayState.value === 'future') return 'clock';
  return 'bell';
});
const dayMeta = computed(() => {
  const dateLine = `签到日期 ${selectedDate.value}`;
  if (isToday.value) {
    const signed = attendance.summaryOf(me.value, THIS_MONTH).signed;
    return checkedToday.value
      ? [`签到时间 ${attendance.timeOf(me.value, TODAY)}`, `本月已签到 ${signed} 天`]
      : ['签到时段 09:00 - 18:00', `本月已签到 ${signed} 天`];
  }
  if (dayState.value === 'done') return [dateLine, `签到时间 ${selRecord.value.time}`];
  if (dayState.value === 'rest') return [dateLine, '休息日 · 无需打卡'];
  if (dayState.value === 'future') return [dateLine, '尚未到签到日期'];
  return [dateLine, '当日无签到记录'];
});
const leftTitle = computed(() => (isToday.value ? '今日签到' : `${selDay.value}号签到`));
const rightTitle = computed(() => {
  if (!canOverview.value) return `${isThisMonth.value ? '本月' : monthLabel(viewMonth.value)}签到记录`;
  return isToday.value ? '今日全员概览' : `${selDay.value}日全员概览`;
});
const buttonLabel = computed(() => (isToday.value ? (checkedToday.value ? '明天再来' : '立即签到') : '回到今天'));

const ripple = ref(false);
function onButtonClick() {
  if (!isToday.value) {
    backToToday();
    return;
  }
  if (checkedToday.value) return;
  ripple.value = true;
  setTimeout(() => (ripple.value = false), 750);
  setTimeout(() => {
    const { record, error } = attendance.checkIn(store.user);
    if (error) {
      toast.error(error);
      return;
    }
    toast.success(`签到成功 · ${record.time}`);
  }, 350);
}

/* ── 日历悬浮提示 ── */
const tip = ref({ show: false, x: 0, y: 0, text: '' });
const tipText = (c) =>
  c.state === 'ok' ? `签到时间 ${c.time}` : c.state === 'miss' ? '缺卡' : c.state === 'rest' ? '休息日 · 无需打卡' : '未到日期';
function showTip(e, c) {
  if (!c.d) return;
  const rect = e.currentTarget.getBoundingClientRect();
  tip.value = { show: true, x: rect.left + rect.width / 2, y: rect.top - 6, text: tipText(c) };
}
function hideTip() {
  tip.value = { ...tip.value, show: false };
}

/* ── 右列（有概览权限）：范围内的签到名册 + 筛选 + 近一周签到率 ── */
const scopedEmployees = computed(() =>
  overviewScope.value === 'department' ? org.active.filter((e) => e.dept === store.user.deptName) : org.active,
);
const roster = computed(() =>
  attendance.rosterOn(selectedDate.value, scopedEmployees.value).map((r) => ({ ...r, signed: !!r.time })),
);
const activeView = ref('unsigned'); // signed | unsigned | rate | all，默认直接展示未签到明细
const deptFilter = ref('all');
const keyword = ref('');
const deptOptions = computed(() => ['all', ...new Set(roster.value.map((r) => r.emp.dept))]);
const filteredRoster = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return roster.value.filter(({ emp }) =>
    (deptFilter.value === 'all' || emp.dept === deptFilter.value)
    && (!kw || [emp.name, emp.position, emp.dept].some((v) => String(v || '').toLowerCase().includes(kw))),
  );
});
const overviewChecked = computed(() => roster.value.filter((r) => r.signed).length);
const overviewUnsigned = computed(() => roster.value.length - overviewChecked.value);
const overviewRate = computed(() => (roster.value.length ? Math.round((overviewChecked.value / roster.value.length) * 100) : 0));
const listSource = computed(() =>
  activeView.value === 'signed' ? filteredRoster.value.filter((r) => r.signed)
    : activeView.value === 'all' ? filteredRoster.value
    : filteredRoster.value.filter((r) => !r.signed),
);
const PAGE_SIZE = 8;
const { page, pageList, total, totalPages, items: visibleList } = usePagination(listSource, PAGE_SIZE, [keyword, deptFilter, activeView, selectedDate]);
const listTitle = computed(() => ({
  signed: '已签到人员明细',
  unsigned: '未签到人员明细',
  all: '全部人员',
}[activeView.value] || '人员明细'));
const hasFilter = computed(() => !!keyword.value.trim() || deptFilter.value !== 'all');

// 近一周签到率：与名册同一数据源（范围内员工逐日统计），最后一个点即当前选中日期
const chartGrid = [40, 80, 120, 160, 200];
const chartDays = computed(() => Array.from({ length: 7 }, (_, i) => addDays(selectedDate.value, i - 6)));
const chartRates = computed(() => chartDays.value.map((d) => {
  const rows = attendance.rosterOn(d, scopedEmployees.value);
  return rows.length ? Math.round((rows.filter((r) => r.time).length / rows.length) * 100) : 0;
}));
const latestRate = computed(() => chartRates.value[chartRates.value.length - 1]);
const chartPoints = computed(() => chartRates.value.map((v, i) => ({
  x: 40 + i * (520 / 6),
  y: 200 - (v / 100) * 160, // 纵轴 0–100%
  v,
})));
const chartLine = computed(() => chartPoints.value.map((p) => `${p.x},${p.y.toFixed(1)}`).join(' '));
const chartArea = computed(() => `40,200 ${chartLine.value} 560,200`);
function setView(view) {
  activeView.value = view;
}
function toggleAll() {
  activeView.value = activeView.value === 'all' ? 'unsigned' : 'all';
}

/* ── 右列（无概览权限）：个人逐日记录 ── */
const mySummary = computed(() => attendance.summaryOf(me.value, viewMonth.value));
const myRecords = computed(() => monthDays.value.filter((c) => !c.future && c.state !== 'rest'));
</script>

<template>
  <div class="page">
    <!-- 顶部标题栏 -->
    <div class="page-head">
      <h1 class="page-title">考勤签到</h1>
      <p class="page-sub text-tertiary">
        {{ monthLabel(viewMonth) }} ·
        {{ canOverview ? (overviewScope === 'department' ? `本部门（${store.user.deptName}）` : '全员') : '个人' }}
        · 示例数据
      </p>
    </div>

    <!-- 下方内容：左 1/3 + 右 2/3 -->
    <div class="att-layout">
      <div class="att-left">
        <!-- 左列上：今日签到（占左列高度 1/3） -->
        <GlassCard class="today-card" tilt :hoverable="false">
          <div class="today-inner">
            <div class="today-head">
              <AppIcon name="clock" :size="18" />
              <h2 class="card-title">{{ leftTitle }}</h2>
            </div>
            <div class="today-main">
              <div class="today-state" :class="dayStateClass">
                <AppIcon :name="dayIcon" :size="30" />
                <span class="today-text">{{ dayStateText }}</span>
              </div>
              <div class="today-meta text-tertiary">
                <p v-for="(line, i) in dayMeta" :key="i">{{ line }}</p>
              </div>
            </div>
            <div class="today-bottom">
              <GlassButton
                :variant="isToday && !checkedToday ? 'primary' : 'outline'"
                class="checkin-btn"
                :disabled="isToday && checkedToday"
                @click="onButtonClick"
              >
                {{ buttonLabel }}
              </GlassButton>
              <div v-if="ripple" class="ripple" aria-hidden="true"></div>
              <p class="today-foot text-tertiary">签到记录可在个人中心回看</p>
            </div>
          </div>
        </GlassCard>

        <!-- 左列下：本月打卡日历（占左列高度 2/3） -->
        <GlassCard class="cal-card" :hoverable="false" :delay="80">
          <div class="cal-head">
            <div class="cal-title">
              <button type="button" class="cal-nav" aria-label="上个月" @click="shiftMonth(-1)">
                <AppIcon name="chevronLeft" :size="14" />
              </button>
              <h2 class="card-title">{{ calTitle }}</h2>
              <button type="button" class="cal-nav" aria-label="下个月" :disabled="isThisMonth" @click="shiftMonth(1)">
                <AppIcon name="chevron" :size="14" />
              </button>
              <button v-if="!isThisMonth" type="button" class="cal-back" @click="backToToday">回到本月</button>
            </div>
            <div class="cal-legend text-tertiary">
              <span><i class="lg ok"></i>已签</span>
              <span><i class="lg miss"></i>缺卡</span>
              <span><i class="lg rest"></i>休息</span>
            </div>
          </div>
          <div class="cal-week-row">
            <span v-for="w in WEEK" :key="w" class="cal-week text-tertiary">{{ w }}</span>
          </div>
          <div
            class="cal-grid"
            :style="{ '--week-rows': weekRows }"
            @mouseleave="hideTip"
          >
            <span
              v-for="(c, i) in cells"
              :key="i"
              class="cal-cell"
              :class="[c.state, { today: c.today, selected: c.date === selectedDate }]"
              @click="selectDate(c)"
              @mouseenter="showTip($event, c)"
              @mouseleave="hideTip"
            >
              <span v-if="c.d" class="cal-d num">{{ c.d }}</span>
            </span>
          </div>
        </GlassCard>
      </div>

      <!-- 右列（整块，高度与左列两卡叠加一致）：有概览权限 → 范围内名册；否则 → 个人逐日记录 -->
      <GlassCard v-if="canOverview" class="overview-card" :hoverable="false" :delay="140">
        <h2 class="card-title">
          {{ rightTitle }}<span v-if="overviewScope === 'department'" class="ov-scope">仅本部门</span>
        </h2>
        <div class="ov-num-row">
          <button
            type="button"
            class="ov-item signed"
            :class="{ active: activeView === 'signed' }"
            @click="setView('signed')"
          >
            <span class="ov-num num ok">{{ overviewChecked }}</span>
            <span class="ov-label">已签到</span>
          </button>
          <button
            type="button"
            class="ov-item unsigned"
            :class="{ active: activeView === 'unsigned' }"
            @click="setView('unsigned')"
          >
            <span class="ov-num num miss">{{ overviewUnsigned }}</span>
            <span class="ov-label">未签到</span>
          </button>
          <button
            type="button"
            class="ov-item rate"
            :class="{ active: activeView === 'rate' }"
            @click="setView('rate')"
          >
            <span class="ov-num num rate">{{ overviewRate }}%</span>
            <span class="ov-label">签到率</span>
          </button>
        </div>

        <!-- 名册 ⇄ 签到率曲线：新面板沿行进方向弹入（components/PaneSwitch.vue） -->
        <PaneSwitch :active="activeView === 'rate' ? 'rate' : 'list'" :order="['list', 'rate']" fill>
          <div :key="activeView === 'rate' ? 'rate' : 'list'" class="pane-stack pane-fill">
          <!-- 名册筛选：关键字 + 部门（仅全局范围的角色可按部门筛） -->
          <div v-if="activeView !== 'rate'" class="ov-filter">
            <input v-model="keyword" class="ov-search" placeholder="搜索姓名 / 岗位" aria-label="搜索名册" />
            <Segmented
              v-if="overviewScope === 'all' && deptOptions.length > 2"
              v-model="deptFilter"
              :tabs="deptOptions.map((d) => ({ key: d, label: d === 'all' ? '全部部门' : d }))"
            />
          </div>

          <template v-if="activeView !== 'rate'">
            <div class="ov-list-head text-tertiary">
              <span>{{ listTitle }}</span>
              <span class="num">{{ listSource.length }} 人</span>
            </div>
            <div v-pane-flash="activeView + '|' + deptFilter + '|' + page" class="ov-list">
              <div v-for="p in visibleList" :key="p.emp.id" class="ov-person" :class="{ unsigned: !p.signed }">
                <span class="ov-avatar">{{ p.emp.name.slice(0, 1) }}</span>
                <span class="ov-person-main">
                  <span class="ov-person-name">{{ p.emp.name }}</span>
                  <span class="ov-person-sub text-tertiary">{{ p.emp.dept }} · {{ p.emp.position }}</span>
                </span>
                <span class="ov-state" :class="p.signed ? 'signed' : 'unsigned'">
                  {{ p.signed ? `已签到 ${p.time}` : '未签到' }}
                </span>
              </div>
            </div>
            <div v-if="!visibleList.length" class="ov-empty">
              <EmptyState compact icon="checkin" :title="hasFilter ? '没有匹配的人员' : (activeView === 'unsigned' ? '全部已签到' : '暂无签到记录')" :hint="hasFilter ? '换个关键词，或把部门筛选切回「全部部门」' : ''" />
            </div>
            <AppPager
              v-model:page="page"
              :page-list="pageList"
              :total="total"
              :total-pages="totalPages"
              :page-size="PAGE_SIZE"
            />
          </template>

          <div v-else class="ov-chart">
            <div class="ov-chart-head text-tertiary">
              <span>近一周签到率</span>
              <span class="num" style="color: var(--att-hi)">{{ latestRate }}%</span>
            </div>
            <svg class="ov-chart-svg" viewBox="0 0 600 260" role="img" aria-label="近一周签到率曲线图">
              <defs>
                <linearGradient id="att-rate-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" style="stop-color: var(--att-hi)" stop-opacity="0.38" />
                  <stop offset="100%" style="stop-color: var(--att-hi)" stop-opacity="0" />
                </linearGradient>
              </defs>
              <g v-for="(y, gi) in chartGrid" :key="y">
                <line x1="40" :y1="y" x2="560" :y2="y" stroke="rgba(255,255,255,0.08)" stroke-dasharray="4 4" />
                <text x="6" :y="y + 4" fill="rgba(242,245,250,0.40)" font-size="11">{{ 100 - gi * 25 }}</text>
              </g>
              <polygon :points="chartArea" fill="url(#att-rate-fill)" />
              <polyline
                :points="chartLine"
                fill="none"
                style="stroke: var(--att-hi)"
                stroke-width="3"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <g v-for="(p, i) in chartPoints" :key="i">
                <circle :cx="p.x" :cy="p.y" r="4" style="fill: var(--ink-panel); stroke: var(--att-hi)" stroke-width="2" />
                <text :x="p.x" :y="p.y - 12" text-anchor="middle" fill="rgba(242,245,250,0.85)" font-size="12">{{ p.v }}%</text>
                <text :x="p.x" y="238" text-anchor="middle" fill="rgba(242,245,250,0.45)" font-size="12">{{ chartDays[i].slice(5) }}</text>
              </g>
            </svg>
          </div>
          </div>
        </PaneSwitch>

        <button type="button" class="ov-link" @click="toggleAll">
          {{ activeView === 'all' ? '收起完整名单' : '查看完整名单' }} →
        </button>
      </GlassCard>

      <!-- 个人视角：程序员 / 教师 / 财务没有签到概览权限，只看自己的逐日记录 -->
      <GlassCard v-else class="overview-card" :hoverable="false" :delay="140">
        <h2 class="card-title">{{ rightTitle }}</h2>
        <div class="ov-num-row">
          <div class="ov-item signed">
            <span class="ov-num num ok">{{ mySummary.signed }}</span>
            <span class="ov-label">已签到（天）</span>
          </div>
          <div class="ov-item unsigned">
            <span class="ov-num num miss">{{ mySummary.missed }}</span>
            <span class="ov-label">缺卡（天）</span>
          </div>
          <div class="ov-item rate">
            <span class="ov-num num rate">{{ mySummary.rate }}%</span>
            <span class="ov-label">签到率</span>
          </div>
        </div>
        <div class="ov-list-head text-tertiary">
          <span>逐日记录</span>
          <span class="num">已过工作日 {{ myRecords.length }} 天 · 迟到 {{ mySummary.late }} 次</span>
        </div>
        <div class="ov-list">
          <div v-for="c in myRecords" :key="c.date" class="ov-person" :class="{ unsigned: c.state !== 'ok' }">
            <span class="ov-avatar num">{{ c.day }}</span>
            <span class="ov-person-main">
              <span class="ov-person-name num">{{ c.date }}</span>
              <span class="ov-person-sub text-tertiary">周{{ weekdayOf(c.date) }}<template v-if="c.date === TODAY"> · 今天</template></span>
            </span>
            <span class="ov-state" :class="c.state === 'ok' ? 'signed' : 'unsigned'">
              {{ c.state === 'ok' ? `已签到 ${c.time}` : '缺卡' }}
            </span>
          </div>
        </div>
        <div v-if="!myRecords.length" class="ov-empty">
          <EmptyState compact icon="calendar" title="本月还没有到工作日" hint="切到上个月可以回看历史记录" />
        </div>
      </GlassCard>
    </div>

    <!-- 日历 hover 浮窗：挂在页面层，避免被卡片 overflow 裁切 -->
    <div v-if="tip.show" class="cal-tip" :style="{ left: tip.x + 'px', top: tip.y + 'px' }">
      {{ tip.text }}
    </div>
  </div>
</template>

<style scoped>
@import './page.css';

/* 本页局部色板与间距：仅作用于考勤页，不影响其他页面 */
.page {
  --att-primary: var(--accent-deep);
  --att-success: #27C275;
  --att-miss: #F5A623;
  --att-rest: #909399;
  --att-hi: var(--accent-2);
  --att-radius: 12px;
  --card-gap: 20px;
  position: relative;
  isolation: isolate;
}
/* 星空氛围弱化：仅在本页内容区叠一层柔光遮罩，星球只做背景不干扰阅读 */
.page::before {
  content: "";
  position: absolute;
  inset: -12px;
  z-index: -1;
  pointer-events: none;
  border-radius: var(--att-radius);
  background: linear-gradient(180deg, rgba(11, 15, 30, 0.42), rgba(11, 15, 30, 0.30));
}

/* ── 顶部标题栏（保持原样） ─────────────────── */
.page-head {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 4px;
  padding: 20px;
  border-radius: var(--att-radius);
  border: 1px solid rgba(255, 255, 255, 0.10);
  background: rgba(var(--accent-deep-4-rgb), 0.65);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  box-shadow: 0 10px 30px rgba(4, 10, 26, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  transition: background var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard),
    box-shadow var(--dur-micro) var(--ease-standard);
}
.page-head:hover {
  background: rgba(var(--accent-deep-2-rgb), 0.72);
  border-color: rgba(255, 255, 255, 0.16);
  box-shadow: 0 14px 38px rgba(4, 10, 26, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.12);
}
.page-title { margin: 0; font-size: 18px; font-weight: 700; }
.page-sub { margin: 0; font-size: 12px; }
.card-title { margin: 0; font-size: 18px; font-weight: 700; color: var(--text-primary); }

/* ── 整体栅格：左 1/3，右 2/3，边缘对齐 ────── */
.att-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  gap: var(--card-gap);
  height: clamp(660px, calc(100vh - 220px), 860px);
}
.att-left {
  display: grid;
  grid-template-rows: 1fr 2fr;
  gap: var(--card-gap);
  min-height: 0;
}
/* 统一卡片规范 */
.att-left > .glass-card,
.overview-card {
  min-height: 0;
  padding: 20px;
  border-radius: var(--att-radius);
  border: 1px solid rgba(255, 255, 255, 0.10);
  background: rgba(var(--accent-deep-4-rgb), 0.65);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  box-shadow: 0 10px 30px rgba(4, 10, 26, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  transition: background var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard),
    box-shadow var(--dur-micro) var(--ease-standard);
}
.att-left > .glass-card:hover,
.overview-card:hover {
  background: rgba(var(--accent-deep-2-rgb), 0.72);
  border-color: rgba(255, 255, 255, 0.16);
  box-shadow: 0 14px 38px rgba(4, 10, 26, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.12);
}

/* ── 左上：今日签到 ─────────────────────────── */
.today-card { display: flex; flex-direction: column; }
.today-inner { position: relative; display: grid; align-content: center; gap: 12px; height: 100%; }
.today-head { display: flex; align-items: center; gap: 8px; color: var(--att-hi); }
.today-main { display: grid; gap: 10px; }
.today-state { display: flex; align-items: center; gap: 10px; font-weight: 700; }
.today-state.done { color: var(--att-success); }
.today-state.pending { color: var(--att-hi); }
.today-state.rest { color: var(--att-rest); }
.today-state.future { color: var(--text-tertiary); }
.today-text { font-size: 22px; font-weight: 700; }
.today-meta { margin: 0; display: grid; gap: 4px; font-size: 12px; }
.today-meta p { margin: 0; }
.today-bottom { position: relative; display: grid; gap: 8px; }
.checkin-btn.glass-btn {
  width: 100%;
  min-height: 40px;
  border-radius: var(--att-radius);
  font-size: 14px;
}
.checkin-btn.glass-btn.primary {
  background: var(--att-primary);
  border: 1px solid var(--att-primary);
  color: #FFFFFF;
  font-weight: 600;
  box-shadow: 0 6px 18px rgba(var(--accent-deep-rgb), 0.45);
}
.checkin-btn.glass-btn.primary:hover {
  background: var(--att-hi);
  border-color: var(--att-hi);
  box-shadow: 0 8px 22px rgba(var(--accent-2-rgb), 0.40);
}
.checkin-btn.glass-btn.outline {
  background: transparent;
  border: 1px solid rgba(242, 245, 250, 0.28);
  color: var(--text-secondary);
  font-weight: 500;
}
.checkin-btn.glass-btn.outline:hover {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(242, 245, 250, 0.42);
}
.checkin-btn.glass-btn:disabled { opacity: 1; cursor: default; }
.today-foot { margin: 0; font-size: 12px; }
.ripple {
  position: absolute;
  left: 50%;
  top: 8px;
  width: 24px;
  height: 24px;
  margin-left: -12px;
  border-radius: 50%;
  border: 2px solid var(--att-hi);
  pointer-events: none;
  animation: checkin-ripple 750ms var(--ease-standard) forwards;
}
@keyframes checkin-ripple {
  from { transform: scale(0.5); opacity: 0.8; }
  to { transform: scale(5); opacity: 0; }
}

/* ── 左下：本月打卡日历 ─────────────────────── */
.cal-card { display: flex; flex-direction: column; }
.cal-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 10px; }
.cal-legend { display: flex; gap: 10px; font-size: 12px; white-space: nowrap; margin-left: auto; }
.cal-legend span { display: inline-flex; align-items: center; gap: 4px; }
.lg { width: 8px; height: 8px; border-radius: 3px; }
.lg.ok { background: var(--att-success); }
.lg.miss { background: var(--att-miss); }
.lg.rest { background: var(--att-rest); }
.cal-week-row {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 6px;
  margin-top: 12px;
}
.cal-week { text-align: center; font-size: 12px; color: var(--text-tertiary); }
.cal-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  grid-template-rows: repeat(var(--week-rows), minmax(0, 1fr));
  gap: 6px;
  margin-top: 6px;
  flex: 1;
  min-height: 0;
}
.cal-cell {
  position: relative;
  border-radius: var(--att-radius);
  display: grid;
  place-items: center;
  cursor: default;
  transition: filter var(--dur-micro) var(--ease-standard), box-shadow var(--dur-micro) var(--ease-standard);
}
.cal-cell:hover { filter: brightness(1.28); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12); }
.cal-cell.ok { background: rgba(39, 194, 117, 0.20); }
.cal-cell.miss { background: rgba(245, 166, 35, 0.20); }
.cal-cell.rest { background: rgba(144, 147, 153, 0.20); }
.cal-cell.future { background: rgba(255, 255, 255, 0.03); }
.cal-cell.today { outline: 2px solid var(--att-hi); outline-offset: -2px; }
.cal-cell:not(.future) { cursor: pointer; }
.cal-cell.selected {
  box-shadow: inset 0 0 0 2px var(--att-hi), 0 0 14px rgba(var(--accent-2-rgb), 0.45);
}
.cal-cell.selected::after {
  content: "";
  position: absolute;
  bottom: 4px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--att-hi);
}
.cal-cell.selected .cal-d { color: #FFFFFF; font-weight: 700; }
.cal-d { font-size: 14px; color: rgba(242, 245, 250, 0.92); }
.cal-cell.rest .cal-d { color: rgba(242, 245, 250, 0.60); }
.cal-tip {
  position: fixed;
  z-index: 50;
  transform: translate(-50%, -100%);
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid rgba(var(--accent-2-rgb), 0.35);
  background: rgba(var(--ink-panel-rgb), 0.94);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.40);
  color: var(--text-primary);
  font-size: 12px;
  white-space: nowrap;
  pointer-events: none;
}

/* ── 右列：今日全员概览 ─────────────────────── */
.overview-card { display: flex; flex-direction: column; }
.ov-num-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  padding: 12px 0;
  margin-bottom: 4px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.ov-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 6px;
  border: 1px solid transparent;
  border-radius: var(--att-radius);
  background: transparent;
  font-family: inherit;
  text-align: center;
  cursor: pointer;
  transition: background var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard),
    box-shadow var(--dur-micro) var(--ease-standard);
}
.ov-item:hover { background: rgba(255, 255, 255, 0.05); }
.ov-item.active { background: rgba(255, 255, 255, 0.06); }
.ov-item.signed.active { border-color: rgba(39, 194, 117, 0.45); box-shadow: inset 0 -2px 0 var(--att-success); }
.ov-item.unsigned.active { border-color: rgba(245, 166, 35, 0.45); box-shadow: inset 0 -2px 0 var(--att-miss); }
.ov-item.rate.active { border-color: rgba(var(--accent-2-rgb), 0.45); box-shadow: inset 0 -2px 0 var(--att-hi); }
.ov-num { font-size: 34px; font-weight: 700; line-height: 1.15; }
.ov-num.ok { color: var(--att-success); }
.ov-num.miss { color: var(--att-miss); }
.ov-num.rate { color: var(--att-hi); }
.ov-label { font-size: 14px; color: var(--text-secondary); }
.ov-list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 2px 8px;
  font-size: 12px;
}
.ov-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: grid;
  align-content: start;
  gap: 6px;
  padding-right: 2px;
}
.ov-person {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.03);
  transition: background var(--dur-micro) var(--ease-standard);
}
.ov-person:hover { background: rgba(255, 255, 255, 0.07); }
.ov-avatar {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: linear-gradient(135deg, rgba(var(--accent-2-rgb), 0.65), rgba(39, 194, 117, 0.45));
  color: #FFFFFF;
  font-size: 12px;
  font-weight: 600;
}
.ov-person.unsigned .ov-avatar {
  background: linear-gradient(135deg, rgba(var(--accent-2-rgb), 0.65), rgba(245, 166, 35, 0.50));
}
.ov-person-main { display: grid; gap: 2px; min-width: 0; }
.ov-person-name { font-size: 14px; color: var(--text-primary); }
.ov-person-sub { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ov-state { font-size: 12px; white-space: nowrap; }
.ov-state.signed { color: var(--att-success); }
.ov-state.unsigned { color: var(--att-miss); }
.ov-chart { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.ov-chart-head { display: flex; align-items: center; justify-content: space-between; padding: 12px 2px 4px; font-size: 12px; }
.ov-chart-svg { width: 100%; flex: 1; min-height: 0; }
.ov-link {
  display: block;
  width: 100%;
  margin-top: 10px;
  padding: 10px 0 0;
  border: 0;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  background: transparent;
  color: var(--att-hi);
  font-family: inherit;
  font-size: 12px;
  text-align: right;
  cursor: pointer;
  transition: color var(--dur-micro) var(--ease-standard);
}
.ov-link:hover { color: #6FB0FF; text-decoration: underline; }

/* ── 新增控件：月份切换、名册筛选、空态（沿用本页色板） ── */
.cal-title { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0; }
.cal-title .card-title { white-space: nowrap; }
.cal-nav {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-secondary);
  cursor: pointer;
  transition: background var(--dur-micro) var(--ease-standard), color var(--dur-micro) var(--ease-standard);
}
.cal-nav:hover:not(:disabled) { background: rgba(255, 255, 255, 0.10); color: var(--text-primary); }
.cal-nav:disabled { opacity: 0.35; cursor: not-allowed; }
.cal-back {
  padding: 3px 10px;
  border: none;
  border-radius: 8px;
  background: rgba(var(--accent-2-rgb), 0.14);
  color: var(--att-hi);
  font-size: 12px;
  font-family: inherit;
  white-space: nowrap;
  cursor: pointer;
}
.ov-scope { margin-left: 10px; font-size: 12px; font-weight: 400; color: var(--text-tertiary); }
.ov-filter { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 0 0; }
.ov-search {
  width: 180px;
  padding: 6px 10px;
  border-radius: var(--att-radius);
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-primary);
  font-size: 12px;
  font-family: inherit;
}
.ov-search::placeholder { color: var(--text-tertiary); }
.ov-search:focus { outline: none; border-color: var(--att-hi); box-shadow: 0 0 0 3px rgba(var(--accent-2-rgb), 0.22); }
.ov-empty { padding: 8px 0; }

/* 窗口缩小时自适应堆叠 */
@media (max-width: 1180px) {
  .att-layout { grid-template-columns: 1fr; height: auto; }
  .att-left { grid-template-rows: auto auto; }
  .today-card { min-height: 220px; }
  .cal-card { min-height: 520px; }
  .overview-card { min-height: 640px; }
  .cal-grid { grid-template-rows: repeat(var(--week-rows), 52px); }
}
@media (max-width: 720px) {
  .cal-grid { grid-template-rows: repeat(var(--week-rows), 44px); }
  .ov-num-row { gap: 4px; }
  .ov-num { font-size: 28px; }
}
</style>
