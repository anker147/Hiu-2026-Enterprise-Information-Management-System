<script setup>
import { ref, computed } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import AppIcon from '../components/AppIcon.vue';
import { useToastStore } from '../stores/toast';
import { statsCharts, attendance } from '../mock/data';

/** 统计分析（PRD §4.8）：左侧模块导航 + 右侧共用展示区，纯 SVG/CSS 图表 */
const toast = useToastStore();

const tabs = [
  { key: 'attendance', label: '考勤统计', desc: '全员出勤、签到趋势、打卡异常明细' },
  { key: 'dept', label: '部门人员统计', desc: '各部门人员分布、人员占比分析' },
  { key: 'abnormal', label: '打卡异常统计', desc: '迟到早退缺卡统计、异常人员清单' },
  { key: 'monthly', label: '月度汇总统计', desc: '月度考勤汇总、支持报表导出' },
];
const active = ref('attendance');

/** 指定配色：主色 / 已签到 / 缺卡 */
const C = { primary: '#163D8A', present: '#27C275', absent: '#F5A623' };

/* ===================== 考勤统计 ===================== */
const totalStaff = attendance.total;
const checkedToday = attendance.todayChecked;
const absentToday = totalStaff - checkedToday;
const avgRate = Math.round((checkedToday / totalStaff) * 1000) / 10;

const ranges = [
  { key: '7', label: '近 7 天' },
  { key: '14', label: '近 14 天' },
  { key: '30', label: '近 30 天' },
];
const range = ref('14');
const baseTrend = statsCharts.checkin14;
const trend30 = [
  ...baseTrend,
  ...baseTrend.slice(0, 16).map((v, i) => (i === 5 || i === 12 ? 0 : Math.max(24, v - (i % 3)))),
];
const trendData = computed(() =>
  range.value === '7' ? baseTrend.slice(-7) : range.value === '30' ? trend30 : baseTrend
);
const trendLabels = computed(() => {
  const end = new Date(2026, 11, 2);
  return trendData.value.map((_, i, arr) => {
    const d = new Date(end);
    d.setDate(d.getDate() - (arr.length - 1 - i));
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
});

const LW = 600;
const LH = 190;
const TOP = 14;
const BOTTOM = 10;
function buildLine(values, max = 32) {
  const pts = values.map((v, i) => {
    const x = values.length === 1 ? LW / 2 : (i / (values.length - 1)) * LW;
    const y = LH - BOTTOM - (v / max) * (LH - TOP - BOTTOM);
    return { x, y, v };
  });
  const line = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  return { line, area: `0,${LH} ${line} ${LW},${LH}`, dots: pts };
}
const attendanceLine = computed(() => buildLine(trendData.value));
const monthlyLine = computed(() => buildLine(trend30));

/* ===================== 部门人员统计 ===================== */
const deptTotal = statsCharts.dept.reduce((a, b) => a + b.v, 0);
const R = 52;
const CIRC = 2 * Math.PI * R;
const DEPT_COLORS = ['#5B8CFF', C.present, C.absent, '#8B5CF6'];
const donutSegs = (() => {
  let acc = 0;
  return statsCharts.dept.map((d, i) => {
    const frac = d.v / deptTotal;
    const seg = {
      name: d.name,
      v: d.v,
      pct: Math.round(frac * 1000) / 10,
      color: DEPT_COLORS[i % DEPT_COLORS.length],
      dash: `${(frac * CIRC).toFixed(1)} ${(CIRC - frac * CIRC).toFixed(1)}`,
      offset: `${(-acc * CIRC).toFixed(1)}`,
      main: i === 0,
    };
    acc += frac;
    return seg;
  });
})();
const deptRows = statsCharts.dept.map((d) => ({
  ...d,
  pct: Math.round((d.v / deptTotal) * 1000) / 10,
}));
const dutyMax = Math.max(...statsCharts.dept.map((d) => d.v));

/* ===================== 打卡异常统计 ===================== */
const abnormalRows = [
  { name: '陆遥', dept: '技术部', type: '迟到', date: '12-02', time: '09:12' },
  { name: '白棠', dept: '市场部', type: '缺卡', date: '12-01', time: '—' },
  { name: '裴照', dept: '技术部', type: '早退', date: '11-30', time: '17:20' },
  { name: '云岫', dept: '财务部', type: '迟到', date: '11-28', time: '09:08' },
  { name: '江离', dept: '技术部', type: '缺卡', date: '11-27', time: '—' },
  { name: '秦纾', dept: '人力资源', type: '早退', date: '11-26', time: '17:05' },
  { name: '陈拓', dept: '市场部', type: '迟到', date: '11-25', time: '09:21' },
  { name: '沈舟', dept: '管理部', type: '缺卡', date: '11-24', time: '—' },
];
const abnormalStats = [
  { label: '迟到', value: abnormalRows.filter((r) => r.type === '迟到').length, color: '#5B8CFF' },
  { label: '早退', value: abnormalRows.filter((r) => r.type === '早退').length, color: '#8B5CF6' },
  { label: '缺卡', value: abnormalRows.filter((r) => r.type === '缺卡').length, color: C.absent },
];
const abnormalTotal = abnormalStats.reduce((a, b) => a + b.value, 0);

/** 实心饼图扇形路径 */
function pieSlice(a, b, r = 58) {
  const x0 = 70 + r * Math.cos(a * 2 * Math.PI - Math.PI / 2);
  const y0 = 70 + r * Math.sin(a * 2 * Math.PI - Math.PI / 2);
  const x1 = 70 + r * Math.cos(b * 2 * Math.PI - Math.PI / 2);
  const y1 = 70 + r * Math.sin(b * 2 * Math.PI - Math.PI / 2);
  const large = b - a > 0.5 ? 1 : 0;
  return `M 70 70 L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
}
const pieSlices = (() => {
  let acc = 0;
  return abnormalStats.map((s) => {
    const slice = {
      ...s,
      pct: Math.round((s.value / abnormalTotal) * 1000) / 10,
      path: pieSlice(acc / abnormalTotal, (acc + s.value) / abnormalTotal),
    };
    acc += s.value;
    return slice;
  });
})();

/* ===================== 月度汇总统计 ===================== */
const weeklyRows = [
  { week: '第 1 周', present: 30, absent: 2, rate: 93.8 },
  { week: '第 2 周', present: 29, absent: 3, rate: 90.6 },
  { week: '第 3 周', present: 27, absent: 5, rate: 84.4 },
  { week: '第 4 周', present: 28, absent: 4, rate: 87.5 },
];
function exportReport() {
  toast.success('月度汇总报表已导出（mock）');
}
</script>

<template>
  <div class="page stats-page">
    <div class="page-head">
      <div>
        <h1 class="page-title">统计分析</h1>
        <p class="page-sub text-tertiary">全局视图（admin）· 数据聚合自后端接口（示例）</p>
      </div>
    </div>

    <div class="stats-layout">
      <!-- 左侧：无外层大框，4 张独立毛玻璃卡片直接竖向排列（等高均分、不滚动） -->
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
          <span class="nav-desc">{{ t.desc }}</span>
        </button>
      </div>

      <!-- 右侧：独立毛玻璃容器，内容区可上下滚动 -->
      <GlassCard class="main-panel" :hoverable="false">
        <div class="panel-scroll">
        <!-- ========== 考勤统计 ========== -->
        <template v-if="active === 'attendance'">
          <div class="module-head">
            <div>
              <h2 class="module-title">考勤统计</h2>
              <p class="module-sub text-tertiary">出勤概况、签到率趋势与异常明细</p>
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
              <span class="metric-hint">今日已签到 · 在册 {{ totalStaff }} 人</span>
            </div>
            <div class="metric-card amber">
              <span class="metric-label">总缺勤人数</span>
              <div><span class="metric-value">{{ absentToday }}</span><span class="metric-unit">人</span></div>
              <span class="metric-hint">含迟到未打卡与请假</span>
            </div>
            <div class="metric-card blue">
              <span class="metric-label">平均签到率</span>
              <div><span class="metric-value">{{ avgRate }}</span><span class="metric-unit">%</span></div>
              <span class="metric-hint">近 {{ range }} 天签到均值</span>
            </div>
          </div>

          <div class="panel-card">
            <h3 class="panel-title">签到率趋势<span class="panel-note text-tertiary">单位：人 / 日</span></h3>
            <svg :viewBox="`0 0 ${LW} ${LH}`" class="trend-svg" preserveAspectRatio="none">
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
              <span>{{ trendLabels[0] }}</span>
              <span>{{ trendLabels[Math.floor(trendLabels.length / 2)] }}</span>
              <span>{{ trendLabels[trendLabels.length - 1] }}</span>
            </div>
          </div>

          <div class="panel-card">
            <h3 class="panel-title">异常打卡明细<span class="panel-note text-tertiary">共 {{ abnormalRows.length }} 条</span></h3>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>人员</th><th>部门</th><th>异常类型</th><th>日期</th><th>打卡时间</th><th>状态</th></tr></thead>
                <tbody>
                  <tr v-for="r in abnormalRows.slice(0, 6)" :key="r.name + r.date">
                    <td class="td-strong">{{ r.name }}</td>
                    <td class="text-secondary">{{ r.dept }}</td>
                    <td><span class="tag" :class="r.type === '缺卡' ? 'tag-amber' : 'tag-blue'">{{ r.type }}</span></td>
                    <td class="num text-secondary">{{ r.date }}</td>
                    <td class="num text-tertiary">{{ r.time }}</td>
                    <td class="text-tertiary">待确认</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </template>

        <!-- ========== 部门人员统计 ========== -->
        <template v-else-if="active === 'dept'">
          <div class="module-head">
            <div>
              <h2 class="module-title">部门人员统计</h2>
              <p class="module-sub text-tertiary">各部门人数分布、在岗人数与占比明细</p>
            </div>
            <span class="module-chip num">在册 {{ deptTotal }} 人 · 4 个部门</span>
          </div>

          <div class="two-col">
            <div class="panel-card">
              <h3 class="panel-title">各部门人数环形图</h3>
              <div class="chart-inline">
                <svg viewBox="0 0 140 140" class="donut">
                  <defs>
                    <linearGradient id="dept-main-grad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0" :stop-color="C.primary" />
                      <stop offset="1" stop-color="#5B8CFF" />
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
              <h3 class="panel-title">各部门在岗人数</h3>
              <div class="bars">
                <div v-for="d in deptRows" :key="d.name" class="bar-col">
                  <span class="bar-val num text-secondary">{{ d.v }}</span>
                  <div class="bar-track">
                    <div class="bar-v" :style="{ height: (d.v / dutyMax) * 100 + '%' }"></div>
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
                      <div class="inline-track"><div class="inline-fill" :style="{ width: d.pct + '%' }"></div></div>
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
              <p class="module-sub text-tertiary">异常类型分布与人员明细</p>
            </div>
            <span class="module-chip num">共 {{ abnormalTotal }} 条异常</span>
          </div>

          <div class="metric-row">
            <div v-for="s in abnormalStats" :key="s.label" class="metric-card" :class="s.label === '缺卡' ? 'amber' : s.label === '迟到' ? 'blue' : 'purple'">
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
                    <div class="hbar-fill" :style="{ width: (s.value / abnormalTotal) * 100 + '%', background: s.color }"></div>
                  </div>
                  <span class="hbar-val num text-tertiary">{{ s.value }}</span>
                </div>
              </div>
              <p class="panel-tip text-tertiary">缺卡主要集中在技术部与市场部，建议复盘打卡提醒机制。</p>
            </div>
          </div>

          <div class="panel-card">
            <h3 class="panel-title">异常人员明细<span class="panel-note text-tertiary">人员 · 部门 · 异常类型 · 日期</span></h3>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>人员</th><th>部门</th><th>异常类型</th><th>日期</th><th>打卡时间</th><th>处理状态</th></tr></thead>
                <tbody>
                  <tr v-for="r in abnormalRows" :key="r.name + r.date">
                    <td class="td-strong">{{ r.name }}</td>
                    <td class="text-secondary">{{ r.dept }}</td>
                    <td><span class="tag" :class="r.type === '缺卡' ? 'tag-amber' : r.type === '早退' ? 'tag-purple' : 'tag-blue'">{{ r.type }}</span></td>
                    <td class="num text-secondary">{{ r.date }}</td>
                    <td class="num text-tertiary">{{ r.time }}</td>
                    <td class="text-tertiary">待确认</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </template>

        <!-- ========== 月度汇总统计 ========== -->
        <template v-else>
          <div class="module-head">
            <div>
              <h2 class="module-title">月度汇总统计</h2>
              <p class="module-sub text-tertiary">2026 年 12 月 · 签到率与出勤汇总</p>
            </div>
            <GlassButton variant="primary" class="export-btn" @click="exportReport">
              <AppIcon name="download" :size="14" /> 导出汇总报表
            </GlassButton>
          </div>

          <div class="metric-row">
            <div class="metric-card green">
              <span class="metric-label">本月整体签到率</span>
              <div><span class="metric-value">{{ avgRate }}</span><span class="metric-unit">%</span></div>
              <span class="metric-hint">较上月 +2.3%</span>
            </div>
            <div class="metric-card green">
              <span class="metric-label">出勤汇总</span>
              <div><span class="metric-value">{{ checkedToday }}</span><span class="metric-unit">人</span></div>
              <span class="metric-hint">日均出勤人数</span>
            </div>
            <div class="metric-card amber">
              <span class="metric-label">缺勤汇总</span>
              <div><span class="metric-value">{{ absentToday }}</span><span class="metric-unit">人</span></div>
              <span class="metric-hint">日均缺勤人数</span>
            </div>
          </div>

          <div class="panel-card">
            <h3 class="panel-title">月度签到趋势<span class="panel-note text-tertiary">近 30 日签到人数</span></h3>
            <svg :viewBox="`0 0 ${LW} ${LH}`" class="trend-svg" preserveAspectRatio="none">
              <defs>
                <linearGradient id="month-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" :stop-color="C.primary" stop-opacity="0.45" />
                  <stop offset="1" :stop-color="C.primary" stop-opacity="0" />
                </linearGradient>
              </defs>
              <line v-for="g in 3" :key="g" x1="0" :y1="(g * LH) / 3" :x2="LW" :y2="(g * LH) / 3"
                stroke="rgba(255,255,255,0.07)" stroke-dasharray="4 6" />
              <polygon :points="monthlyLine.area" fill="url(#month-fill)" />
              <polyline :points="monthlyLine.line" fill="none" :stroke="C.present" stroke-width="2.5"
                stroke-linejoin="round" stroke-linecap="round" />
            </svg>
            <div class="chart-x text-tertiary num">
              <span>12-03</span><span>11-18</span><span>11-03</span>
            </div>
          </div>

          <div class="panel-card">
            <h3 class="panel-title">按周汇总<span class="panel-note text-tertiary">出勤 / 缺勤 / 签到率</span></h3>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>周期</th><th>出勤人数</th><th>缺勤人数</th><th>签到率</th><th>占比分布</th></tr></thead>
                <tbody>
                  <tr v-for="w in weeklyRows" :key="w.week">
                    <td class="td-strong">{{ w.week }}</td>
                    <td class="num text-secondary">{{ w.present }}</td>
                    <td class="num text-secondary">{{ w.absent }}</td>
                    <td class="num">{{ w.rate }}%</td>
                    <td>
                      <div class="inline-track"><div class="inline-fill" :style="{ width: w.rate + '%' }"></div></div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </template>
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
  background: linear-gradient(100deg, #FFFFFF 0%, #C9DFFF 48%, #7FB0FF 100%);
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
  --stat-primary: #163D8A;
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

/* ---------- 左侧：无外层大框，4 张独立毛玻璃卡片等高均分 ---------- */
.side-nav {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  overflow: hidden;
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
  padding: 18px !important;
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
.nav-desc {
  font-size: var(--fs-12);
  line-height: 1.5;
  color: var(--text-tertiary);
  transition: color var(--dur-micro) var(--ease-standard);
}
.nav-card:hover .nav-desc { color: var(--text-secondary); }
.nav-card.active,
.nav-card.active:hover {
  background: linear-gradient(135deg, rgba(22, 61, 138, 0.72), rgba(91, 140, 255, 0.24)) !important;
  border-color: rgba(91, 140, 255, 0.6) !important;
  box-shadow: 0 8px 24px rgba(22, 61, 138, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.14) !important;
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
  border: 1px solid rgba(91, 140, 255, 0.3);
  background: rgba(22, 61, 138, 0.28);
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
  background: rgba(22, 61, 138, 0.65);
  color: var(--text-primary);
  box-shadow: inset 0 0 0 1px rgba(91, 140, 255, 0.45);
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
  background: linear-gradient(150deg, rgba(22, 61, 138, 0.28), rgba(255, 255, 255, 0.035));
  transition: background var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard);
}
.metric-card:hover { background: rgba(22, 61, 138, 0.38); border-color: rgba(255, 255, 255, 0.18); }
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
.metric-card.blue .metric-value { color: #6FA8FF; }
.metric-card.purple .metric-value { color: #A78BFA; }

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
.chart-legend i.legend-main { background: linear-gradient(135deg, var(--stat-primary), #5B8CFF); }
.chart-legend .num { margin-left: auto; }

/* 柱状图 */
.bars { display: flex; align-items: flex-end; justify-content: space-around; height: 190px; padding-top: 8px; }
.bar-col { display: flex; flex-direction: column; align-items: center; gap: 8px; height: 100%; flex: 1; }
.bar-val { font-size: var(--fs-12); }
.bar-track {
  flex: 1; width: 46px; border-radius: 9px;
  background: rgba(255, 255, 255, 0.05);
  display: flex; align-items: flex-end; overflow: hidden;
}
.bar-v {
  width: 100%; border-radius: 9px 9px 0 0;
  background: linear-gradient(180deg, #5B8CFF, var(--stat-primary));
  transition: height 700ms var(--ease-spring);
}
.bar-name { font-size: var(--fs-12); text-align: center; }

/* 横向条 */
.hbars { display: flex; flex-direction: column; gap: 16px; padding: 8px 0; }
.hbar-row { display: flex; align-items: center; gap: 12px; }
.hbar-name { width: 40px; font-size: var(--fs-13); flex: none; }
.hbar-track { flex: 1; height: 14px; border-radius: 7px; background: rgba(255, 255, 255, 0.05); overflow: hidden; }
.hbar-fill { height: 100%; border-radius: 7px; transition: width 700ms var(--ease-spring); }
.hbar-val { width: 30px; text-align: right; font-size: var(--fs-12); }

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
.data-table tbody tr:hover { background: rgba(91, 140, 255, 0.10); }
.data-table tbody tr:last-child td { border-bottom: none; }
.td-strong { font-weight: 600; }
.tag { padding: 3px 9px; border-radius: var(--radius-tag); font-size: var(--fs-12); white-space: nowrap; }
.tag-amber { color: var(--stat-absent); background: rgba(245, 166, 35, 0.14); }
.tag-blue { color: #8DBBFF; background: rgba(91, 140, 255, 0.16); }
.tag-purple { color: #B9A5FF; background: rgba(139, 92, 246, 0.16); }
.inline-track { width: 100%; min-width: 90px; height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.06); overflow: hidden; }
.inline-fill { height: 100%; border-radius: 4px; background: linear-gradient(90deg, var(--stat-primary), #5B8CFF); }

/* 导出按钮沿用主色 */
.export-btn { border-radius: var(--stat-radius); background: linear-gradient(135deg, var(--stat-primary), #3E6FD8) !important; }
.export-btn:hover { box-shadow: 0 6px 26px rgba(22, 61, 138, 0.55) !important; }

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
