<script setup>
import { computed } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import { statsCharts } from '../mock/data';

/** 统计分析（PRD §4.8）：纯 SVG/CSS 图表，零依赖、离线可用（深色玻璃定制） */
const DONUT_COLORS = ['#38BDF8', '#5B8CFF', '#8B5CF6', '#2DD4BF'];

const deptTotal = statsCharts.dept.reduce((a, b) => a + b.v, 0);

/* 环形图分段 */
const R = 52;
const CIRC = 2 * Math.PI * R;
const donutSegs = (() => {
  let acc = 0;
  return statsCharts.dept.map((d, i) => {
    const frac = d.v / deptTotal;
    const seg = {
      color: DONUT_COLORS[i % DONUT_COLORS.length],
      dash: `${(frac * CIRC).toFixed(1)} ${(CIRC - frac * CIRC).toFixed(1)}`,
      offset: `${(-acc * CIRC).toFixed(1)}`,
      pct: Math.round(frac * 100),
      name: d.name,
      v: d.v,
    };
    acc += frac;
    return seg;
  });
})();

/* 14 天签到折线 */
const trend = statsCharts.checkin14;
const LW = 520;
const LH = 170;
const tMax = 32;
const tPoints = trend
  .map((v, i) => `${((i / (trend.length - 1)) * LW).toFixed(1)},${(LH - (v / tMax) * (LH - 24) - 6).toFixed(1)}`)
  .join(' ');
const tArea = `0,${LH} ${tPoints} ${LW},${LH}`;

/* 申请类型横向条 */
const apMax = Math.max(...statsCharts.approvalTypes.map((a) => a.v));
const taskMax = Math.max(...statsCharts.taskRate.map((t) => t.v));
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">统计分析</h1>
        <p class="page-sub text-tertiary">全局视图（admin）· 数据聚合自后端接口（示例）</p>
      </div>
    </div>

    <div class="chart-grid">
      <!-- 部门人数环形 -->
      <GlassCard class="chart-card" :hoverable="false" :delay="0">
        <h2 class="chart-title">部门人数分布</h2>
        <div class="donut-wrap">
          <svg viewBox="0 0 140 140" class="donut">
            <circle cx="70" cy="70" :r="R" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="14" />
            <circle
              v-for="(s, i) in donutSegs"
              :key="i"
              cx="70" cy="70" :r="R" fill="none"
              :stroke="s.color" stroke-width="14" stroke-linecap="butt"
              :stroke-dasharray="s.dash" :stroke-dashoffset="s.offset"
              transform="rotate(-90 70 70)"
            />
            <text x="70" y="66" text-anchor="middle" class="donut-num">{{ deptTotal }}</text>
            <text x="70" y="84" text-anchor="middle" class="donut-label">在册总人数</text>
          </svg>
          <ul class="donut-legend">
            <li v-for="s in donutSegs" :key="s.name">
              <i :style="{ background: s.color }"></i>
              <span class="text-secondary">{{ s.name }}</span>
              <span class="num text-tertiary">{{ s.v }} · {{ s.pct }}%</span>
            </li>
          </ul>
        </div>
      </GlassCard>

      <!-- 签到趋势折线 -->
      <GlassCard class="chart-card" :hoverable="false" :delay="60">
        <h2 class="chart-title">近 14 天签到趋势</h2>
        <svg :viewBox="`0 0 ${LW} ${LH}`" class="trend-svg" preserveAspectRatio="none">
          <defs>
            <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="rgba(91,140,255,0.35)" />
              <stop offset="1" stop-color="rgba(91,140,255,0)" />
            </linearGradient>
          </defs>
          <polygon :points="tArea" fill="url(#trend-fill)" />
          <polyline
            :points="tPoints"
            fill="none"
            stroke="#5B8CFF"
            stroke-width="2.5"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
        </svg>
        <div class="trend-x text-tertiary num">
          <span>11-16</span><span>11-20</span><span>11-24</span><span>11-28</span>
        </div>
      </GlassCard>

      <!-- 任务完成率柱状 -->
      <GlassCard class="chart-card" :hoverable="false" :delay="120">
        <h2 class="chart-title">各部门任务完成率</h2>
        <div class="bars">
          <div v-for="t in statsCharts.taskRate" :key="t.name" class="bar-col">
            <span class="bar-val num text-secondary">{{ t.v }}%</span>
            <div class="bar-track">
              <div class="bar-v" :style="{ height: (t.v / taskMax) * 100 + '%' }"></div>
            </div>
            <span class="bar-name text-tertiary">{{ t.name }}</span>
          </div>
        </div>
      </GlassCard>

      <!-- 申请类型横向条 -->
      <GlassCard class="chart-card" :hoverable="false" :delay="180">
        <h2 class="chart-title">申请类型分布（本季度）</h2>
        <div class="hbars">
          <div v-for="a in statsCharts.approvalTypes" :key="a.name" class="hbar-row">
            <span class="hbar-name text-secondary">{{ a.name }}</span>
            <div class="hbar-track">
              <div class="hbar-fill" :style="{ width: (a.v / apMax) * 100 + '%' }"></div>
            </div>
            <span class="hbar-val num text-tertiary">{{ a.v }}</span>
          </div>
        </div>
      </GlassCard>
    </div>
  </div>
</template>

<style scoped>
@import './page.css';
.chart-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--card-gap);
}
@media (max-width: 1100px) { .chart-grid { grid-template-columns: 1fr; } }
.chart-card { min-height: 250px; }
.chart-title { margin: 0 0 var(--sp-4); font-size: var(--fs-16); font-weight: 600; }

/* 环形图 */
.donut-wrap { display: flex; align-items: center; gap: 22px; }
.donut { width: 148px; height: 148px; flex: none; }
.donut circle { transition: stroke-dasharray 700ms var(--ease-spring); }
.donut-num { fill: var(--text-primary); font-size: 24px; font-weight: 700; font-family: var(--font-mono); }
.donut-label { fill: var(--text-tertiary); font-size: 10px; }
.donut-legend { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.donut-legend li { display: flex; align-items: center; gap: 8px; font-size: var(--fs-13); }
.donut-legend i { width: 10px; height: 10px; border-radius: 3px; }

/* 折线 */
.trend-svg { width: 100%; height: 190px; }
.trend-x { display: flex; justify-content: space-between; font-size: var(--fs-11); }

/* 柱状 */
.bars {
  display: flex;
  align-items: flex-end;
  justify-content: space-around;
  height: 190px;
  padding-top: 10px;
}
.bar-col { display: flex; flex-direction: column; align-items: center; gap: 8px; height: 100%; }
.bar-val { font-size: var(--fs-12); }
.bar-track {
  flex: 1;
  width: 44px;
  border-radius: 8px 8px 4px 4px;
  background: rgba(255, 255, 255, 0.05);
  display: flex;
  align-items: flex-end;
  overflow: hidden;
}
.bar-v {
  width: 100%;
  border-radius: 8px 8px 0 0;
  background: var(--accent);
  transition: height 700ms var(--ease-spring);
}
.bar-name { font-size: var(--fs-12); }

/* 横向条 */
.hbars { display: flex; flex-direction: column; gap: 16px; margin-top: 6px; }
.hbar-row { display: flex; align-items: center; gap: 12px; }
.hbar-name { width: 48px; font-size: var(--fs-13); flex: none; }
.hbar-track {
  flex: 1;
  height: 14px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.05);
  overflow: hidden;
}
.hbar-fill {
  height: 100%;
  border-radius: 7px;
  background: linear-gradient(90deg, #5B8CFF, #38BDF8);
  transition: width 700ms var(--ease-spring);
}
.hbar-val { width: 30px; text-align: right; font-size: var(--fs-12); }
</style>
