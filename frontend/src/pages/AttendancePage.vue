<script setup>
import { ref, computed } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import AppIcon from '../components/AppIcon.vue';
import { useToastStore } from '../stores/toast';
import { attendance, employees } from '../mock/data';

/** 考勤签到（PRD §4.7）：今日一键签到 + 本月日历 + 全员概览——示例数据 */
const toast = useToastStore();
const NOW = new Date(2026, 10, 29); // 示例冻结在 2026-11-29（周日）
const checkedIn = ref(true); // 与工作台签到联动为 mock，各自独立
const ripple = ref(false);
const tip = ref({ show: false, x: 0, y: 0, text: '' });
const activeView = ref('unsigned'); // signed | unsigned | rate | all，默认直接展示未签到明细

const checkedDays = new Set(attendance.mine);
const YEAR = NOW.getFullYear();
const MONTH = NOW.getMonth(); // 10 = 11 月
const daysInMonth = new Date(YEAR, MONTH + 1, 0).getDate();
const firstDay = new Date(YEAR, MONTH, 1).getDay(); // 0=周日
const lead = (firstDay + 6) % 7; // 周一开头
const WEEK = ['一', '二', '三', '四', '五', '六', '日'];

const cells = computed(() => {
  const out = [];
  for (let i = 0; i < lead; i += 1) out.push({ d: 0 });
  for (let d = 1; d <= daysInMonth; d += 1) {
    const dow = (lead + d - 1) % 7;
    const future = d > NOW.getDate();
    out.push({
      d,
      state: future ? 'future' : checkedDays.has(d) ? 'ok' : dow <= 4 ? 'miss' : 'rest',
      today: d === NOW.getDate(),
    });
  }
  return out;
});
const weekRows = computed(() => Math.ceil(cells.value.length / 7));

const checkedCount = computed(() => [...checkedDays].length);

// ── 单一考勤数据源：每一天各有独立数据，概览与曲线图共用同一计算规则 ──
function dateHash(date) {
  // 以完整日期为种子的稳定散列：同一天恒定，不同日期各自独立
  const seed = date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
  let h = (seed ^ (seed >>> 16)) >>> 0;
  h = Math.imul(h, 0x45d9f3b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h % 15;
}
function checkedForDate(date) {
  // 今天优先，沿用原始汇总数据（示例日期 11-29 恰为周日）
  if (date.getFullYear() === YEAR && date.getMonth() === MONTH && date.getDate() === NOW.getDate()) {
    return attendance.todayChecked;
  }
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  if (day > NOW.getTime()) return 0; // 未到日期
  const dow = date.getDay();
  if (dow === 0 || dow === 6) return 0; // 周末休息
  return 17 + dateHash(date); // 17~31 人，按日期独立推导
}
function statsForDate(date) {
  const checked = checkedForDate(date);
  return {
    checked,
    total: attendance.total,
    unsigned: attendance.total - checked,
    rate: Math.round((checked / attendance.total) * 100),
  };
}

// ── 日历联动：选中日期驱动左右卡片内容，null 表示今天 ──
const selectedDate = ref(null);
const selectedDay = computed(() => selectedDate.value ?? NOW.getDate());
const isToday = computed(() => selectedDate.value === null || selectedDate.value === NOW.getDate());
const selectedCell = computed(() => cells.value.find((c) => c.d === selectedDay.value));
const selectedDateObj = computed(() => new Date(YEAR, MONTH, selectedDay.value));
const dayStats = computed(() => statsForDate(selectedDateObj.value));
const dayState = computed(() => {
  if (isToday.value) return checkedIn.value ? 'done' : 'pending';
  const state = selectedCell.value?.state;
  if (state === 'future' || state === 'rest') return state;
  return dayStats.value.checked > 0 ? 'done' : 'pending';
});
const dayNum = computed(() => String(selectedDay.value).padStart(2, '0'));
const dayStateClass = computed(() => {
  if (dayState.value === 'done') return 'done';
  if (dayState.value === 'rest') return 'rest';
  if (dayState.value === 'future') return 'future';
  return 'pending';
});
const dayStateText = computed(() => {
  if (isToday.value) return checkedIn.value ? '今日已签到' : '待签到';
  if (dayState.value === 'done') return `${selectedDay.value}号已签到`;
  if (dayState.value === 'rest') return '休息日';
  if (dayState.value === 'future') return '未到日期';
  return `${selectedDay.value}号未签到`;
});
const dayIcon = computed(() => {
  if (dayState.value === 'done') return 'checkin';
  if (dayState.value === 'rest' || dayState.value === 'future') return 'clock';
  return 'bell';
});
const dayMeta = computed(() => {
  const dateLine = `签到日期 2026-11-${dayNum.value}`;
  if (isToday.value) return ['签到时段 09:00 - 18:00', '签到位置 园区 A 座'];
  if (dayState.value === 'done') {
    return [dateLine, `签到时间 09:${String((selectedDay.value * 3) % 60).padStart(2, '0')}`];
  }
  if (dayState.value === 'rest') return [dateLine, '休息日 · 无需打卡'];
  if (dayState.value === 'future') return [dateLine, '尚未到签到日期'];
  return [dateLine, '当日无签到记录'];
});
const leftTitle = computed(() => (isToday.value ? '今日签到' : `${selectedDay.value}号签到`));
const rightTitle = computed(() => (isToday.value ? '今日全员概览' : `${selectedDay.value}日全员概览`));
const buttonLabel = computed(() => {
  if (!isToday.value) return '已归档';
  return checkedIn.value ? '明天再来' : '立即签到';
});

function selectDate(c) {
  if (!c.d) return;
  selectedDate.value = selectedDate.value === c.d ? null : c.d;
}

// 本页示例名单直接复用全站 employees，未签到人数取自统一数据源，不改公共数据
const UNSIGNED_IDS = new Set([8, 9, 11, 12]);
const overviewChecked = computed(() => dayStats.value.checked);
const overviewUnsigned = computed(() => dayStats.value.unsigned);
const overviewRate = computed(() => dayStats.value.rate);
const dayUnsignedIds = computed(() => {
  if (isToday.value) return UNSIGNED_IDS;
  const count = Math.min(employees.length, overviewUnsigned.value);
  const offset = selectedDay.value % employees.length;
  return new Set(Array.from({ length: count }, (_, i) => employees[(offset + i) % employees.length].id));
});
const roster = computed(() =>
  employees.map((emp) => ({
    id: emp.id,
    name: emp.name,
    dept: emp.dept,
    position: emp.position,
    signed: !dayUnsignedIds.value.has(emp.id),
    time: `09:${String((emp.id * 3) % 60).padStart(2, '0')}`,
  })),
);
const signedList = computed(() => roster.value.filter((p) => p.signed));
const unsignedList = computed(() => roster.value.filter((p) => !p.signed));
const visibleList = computed(() => {
  if (activeView.value === 'signed') return signedList.value;
  if (activeView.value === 'all') return roster.value;
  return unsignedList.value;
});
const listTitle = computed(() => ({
  signed: '已签到人员明细',
  unsigned: '未签到人员明细',
  all: '全部人员',
}[activeView.value] || '人员明细'));

// 近一周曲线直接读取同一份考勤数据源：最后一个点即当前概览展示的签到率
const chartGrid = [40, 80, 120, 160, 200];
const chartDays = computed(() =>
  Array.from({ length: 7 }, (_, i) => new Date(YEAR, MONTH, selectedDay.value - (6 - i))),
);
const weekLabels = computed(() =>
  chartDays.value.map((d) =>
    `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
  ),
);
const chartRates = computed(() => chartDays.value.map((d) => statsForDate(d).rate));
const latestRate = computed(() => chartRates.value[chartRates.value.length - 1]);
const chartPoints = computed(() =>
  chartRates.value.map((v, i) => ({
    x: 40 + i * (520 / 6),
    y: 200 - ((Math.max(60, v) - 60) / 40) * 160, // 低于 60% 落在坐标轴底部
    v,
    label: weekLabels.value[i],
  })),
);
const chartLine = computed(() => chartPoints.value.map((p) => `${p.x},${p.y}`).join(' '));
const chartArea = computed(() => `40,200 ${chartLine.value} 560,200`);

function setView(view) {
  activeView.value = view;
}
function toggleAll() {
  activeView.value = activeView.value === 'all' ? 'unsigned' : 'all';
}

const TIP_TEXT = {
  ok: '签到时间 09:02 · 园区 A 座',
  miss: '缺卡 · 可在申请页补卡',
  rest: '休息日 · 无需打卡',
  future: '未到日期',
};
function showTip(e, c) {
  if (!c.d) return;
  const rect = e.currentTarget.getBoundingClientRect();
  tip.value = {
    show: true,
    x: rect.left + rect.width / 2,
    y: rect.top - 6,
    text: TIP_TEXT[c.state] || '',
  };
}
function hideTip() {
  tip.value.show = false;
}

function checkIn() {
  if (checkedIn.value) return;
  ripple.value = true;
  setTimeout(() => (ripple.value = false), 750);
  setTimeout(() => {
    checkedIn.value = true;
    checkedDays.add(NOW.getDate());
    toast.success(`签到成功 · 18:2x（示例）`);
  }, 350);
}
</script>

<template>
  <div class="page">
    <!-- 顶部标题栏：保持原有标题与日期说明不变 -->
    <div class="page-head">
      <h1 class="page-title">考勤签到</h1>
      <p class="page-sub text-tertiary">2026 年 11 月 · 示例数据</p>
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
                :variant="checkedIn ? 'outline' : 'primary'"
                class="checkin-btn"
                :disabled="!isToday || checkedIn"
                @click="checkIn"
              >
                {{ buttonLabel }}
              </GlassButton>
              <div v-if="ripple" class="ripple" aria-hidden="true"></div>
              <p class="today-foot text-tertiary">异常打卡可在申请页面提交补卡</p>
            </div>
          </div>
        </GlassCard>

        <!-- 左列下：本月打卡日历（占左列高度 2/3） -->
        <GlassCard class="cal-card" :hoverable="false" :delay="80">
          <div class="cal-head">
            <h2 class="card-title">本月打卡 · {{ checkedCount }} 天</h2>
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
              :class="[c.state, { today: c.today, selected: c.d === selectedDate }]"
              @click="selectDate(c)"
              @mouseenter="showTip($event, c)"
              @mouseleave="hideTip"
            >
              <span v-if="c.d" class="cal-d num">{{ c.d }}</span>
            </span>
          </div>
        </GlassCard>
      </div>

      <!-- 右列：今日全员概览（整块，高度与左列两卡叠加一致） -->
      <GlassCard class="overview-card" :hoverable="false" :delay="140">
        <h2 class="card-title">{{ rightTitle }}</h2>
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

        <template v-if="activeView !== 'rate'">
          <div class="ov-list-head text-tertiary">
            <span>{{ listTitle }}</span>
            <span class="num">{{ visibleList.length }} 人</span>
          </div>
          <div class="ov-list">
            <div v-for="p in visibleList" :key="p.id" class="ov-person" :class="{ unsigned: !p.signed }">
              <span class="ov-avatar">{{ p.name.slice(0, 1) }}</span>
              <span class="ov-person-main">
                <span class="ov-person-name">{{ p.name }}</span>
                <span class="ov-person-sub text-tertiary">{{ p.dept }} · {{ p.position }}</span>
              </span>
              <span class="ov-state" :class="p.signed ? 'signed' : 'unsigned'">
                {{ p.signed ? `已签到 ${p.time}` : '未签到' }}
              </span>
            </div>
          </div>
        </template>

        <div v-else class="ov-chart">
          <div class="ov-chart-head text-tertiary">
            <span>近一周签到率</span>
            <span class="num" style="color: var(--att-hi)">{{ latestRate }}%</span>
          </div>
          <svg class="ov-chart-svg" viewBox="0 0 600 260" role="img" aria-label="近一周签到率曲线图">
            <defs>
              <linearGradient id="att-rate-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#3688FF" stop-opacity="0.38" />
                <stop offset="100%" stop-color="#3688FF" stop-opacity="0" />
              </linearGradient>
            </defs>
            <g v-for="(y, gi) in chartGrid" :key="y">
              <line x1="40" :y1="y" x2="560" :y2="y" stroke="rgba(255,255,255,0.08)" stroke-dasharray="4 4" />
              <text x="6" :y="y + 4" fill="rgba(242,245,250,0.40)" font-size="11">{{ 100 - gi * 10 }}</text>
            </g>
            <polygon :points="chartArea" fill="url(#att-rate-fill)" />
            <polyline
              :points="chartLine"
              fill="none"
              stroke="#3688FF"
              stroke-width="3"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <g v-for="p in chartPoints" :key="p.label">
              <circle :cx="p.x" :cy="p.y" r="4" fill="#0D1B3D" stroke="#3688FF" stroke-width="2" />
              <text :x="p.x" :y="p.y - 12" text-anchor="middle" fill="rgba(242,245,250,0.85)" font-size="12">{{ p.v }}%</text>
              <text :x="p.x" y="238" text-anchor="middle" fill="rgba(242,245,250,0.45)" font-size="12">{{ p.label }}</text>
            </g>
          </svg>
        </div>

        <button type="button" class="ov-link" @click="toggleAll">
          {{ activeView === 'all' ? '收起完整名单' : '查看完整名单' }} →
        </button>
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
  --att-primary: #163D8A;
  --att-success: #27C275;
  --att-miss: #F5A623;
  --att-rest: #909399;
  --att-hi: #3688FF;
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
  background: rgba(25, 50, 110, 0.65);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  box-shadow: 0 10px 30px rgba(4, 10, 26, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  transition: background var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard),
    box-shadow var(--dur-micro) var(--ease-standard);
}
.page-head:hover {
  background: rgba(32, 61, 128, 0.72);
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
  background: rgba(25, 50, 110, 0.65);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  box-shadow: 0 10px 30px rgba(4, 10, 26, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  transition: background var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard),
    box-shadow var(--dur-micro) var(--ease-standard);
}
.att-left > .glass-card:hover,
.overview-card:hover {
  background: rgba(32, 61, 128, 0.72);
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
  box-shadow: 0 6px 18px rgba(22, 61, 138, 0.45);
}
.checkin-btn.glass-btn.primary:hover {
  background: var(--att-hi);
  border-color: var(--att-hi);
  box-shadow: 0 8px 22px rgba(54, 136, 255, 0.40);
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
.cal-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.cal-legend { display: flex; gap: 10px; font-size: 12px; }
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
  box-shadow: inset 0 0 0 2px var(--att-hi), 0 0 14px rgba(54, 136, 255, 0.45);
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
  border: 1px solid rgba(54, 136, 255, 0.35);
  background: rgba(13, 27, 61, 0.94);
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
.ov-item.rate.active { border-color: rgba(54, 136, 255, 0.45); box-shadow: inset 0 -2px 0 var(--att-hi); }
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
  background: linear-gradient(135deg, rgba(54, 136, 255, 0.65), rgba(39, 194, 117, 0.45));
  color: #FFFFFF;
  font-size: 12px;
  font-weight: 600;
}
.ov-person.unsigned .ov-avatar {
  background: linear-gradient(135deg, rgba(54, 136, 255, 0.65), rgba(245, 166, 35, 0.50));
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
