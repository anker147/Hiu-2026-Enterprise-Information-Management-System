<script setup>
import { ref, computed } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import AppIcon from '../components/AppIcon.vue';
import { useToastStore } from '../stores/toast';
import { attendance } from '../mock/data';

/** 考勤签到（PRD §4.7）：今日一键签到 + 本月日历 + 全员概览——示例数据 */
const toast = useToastStore();
const NOW = new Date(2026, 10, 29); // 示例冻结在 2026-11-29（周日）
const checkedIn = ref(true); // 与工作台签到联动为 mock，各自独立
const ripple = ref(false);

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

const checkedCount = computed(() => [...checkedDays].length);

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
    <div class="page-head">
      <div>
        <h1 class="page-title">考勤签到</h1>
        <p class="page-sub text-tertiary">2026 年 11 月 · 示例数据</p>
      </div>
    </div>

    <div class="att-grid">
      <!-- 今日签到大卡 -->
      <GlassCard class="today-card" tilt :hoverable="false">
        <div class="today-inner">
          <p class="label text-secondary">今日签到</p>
          <div class="today-state" :class="{ done: checkedIn }">
            <AppIcon :name="checkedIn ? 'checkin' : 'clock'" :size="30" />
            <span class="today-text">{{ checkedIn ? '已签到' : '未签到' }}</span>
          </div>
          <p class="text-tertiary today-tip">{{ checkedIn ? '签到时间 09:02 · 位置 园区 A 座' : '点击下方按钮完成今日签到' }}</p>
          <GlassButton variant="primary" class="checkin-btn" :disabled="checkedIn" @click="checkIn">
            {{ checkedIn ? '明天再来' : '一键签到' }}
          </GlassButton>
          <div v-if="ripple" class="ripple" aria-hidden="true"></div>
        </div>
      </GlassCard>

      <!-- 本月日历 -->
      <GlassCard class="cal-card" :hoverable="false" :delay="80">
        <div class="cal-head">
          <h2 class="card-title">本月打卡 · {{ checkedCount }} 天</h2>
          <div class="cal-legend text-tertiary">
            <span><i class="lg ok"></i>已签</span>
            <span><i class="lg miss"></i>缺卡</span>
            <span><i class="lg rest"></i>休息</span>
          </div>
        </div>
        <div class="cal-grid">
          <span v-for="w in WEEK" :key="w" class="cal-week text-tertiary">{{ w }}</span>
          <span
            v-for="(c, i) in cells"
            :key="i"
            class="cal-cell"
            :class="[c.state, { today: c.today }]"
          >
            <template v-if="c.d">
              <span class="cal-d num">{{ c.d }}</span>
              <i v-if="c.state === 'ok'" class="cal-mark ok"></i>
              <i v-else-if="c.state === 'miss'" class="cal-mark miss"></i>
            </template>
          </span>
        </div>
      </GlassCard>

      <!-- 全员概览 -->
      <GlassCard class="overview-card" :hoverable="false" :delay="140">
        <h2 class="card-title">今日全员概览</h2>
        <div class="ov-num-row">
          <div class="ov-item">
            <span class="ov-num num">{{ attendance.todayChecked }}</span>
            <span class="ov-label text-tertiary">已签到</span>
          </div>
          <div class="ov-item">
            <span class="ov-num num warn">{{ attendance.total - attendance.todayChecked }}</span>
            <span class="ov-label text-tertiary">未签到</span>
          </div>
          <div class="ov-item">
            <span class="ov-num num">{{ Math.round((attendance.todayChecked / attendance.total) * 100) }}%</span>
            <span class="ov-label text-tertiary">签到率</span>
          </div>
        </div>
        <p class="text-tertiary ov-tip">未签到名单与部门分布待接 GET /api/v1/attendance/overview（P1）</p>
      </GlassCard>
    </div>
  </div>
</template>

<style scoped>
@import './page.css';
.att-grid {
  display: grid;
  grid-template-columns: 300px 1fr 300px;
  gap: var(--card-gap);
}
@media (max-width: 1100px) {
  .att-grid { grid-template-columns: 1fr; }
}
.today-inner {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 260px;
}
.today-state {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: var(--fs-20);
  font-weight: 600;
  color: var(--text-secondary);
}
.today-state.done { color: var(--success); }
.today-tip { margin: 0; font-size: var(--fs-12); }
.checkin-btn { margin-top: auto; }

.card-title { margin: 0 0 var(--sp-3); font-size: var(--fs-16); font-weight: 600; }
.cal-head { display: flex; align-items: center; justify-content: space-between; }
.cal-legend { display: flex; gap: 12px; font-size: var(--fs-12); }
.cal-legend span { display: inline-flex; align-items: center; gap: 5px; }
.lg { width: 8px; height: 8px; border-radius: 50%; }
.lg.ok { background: var(--accent-to); }
.lg.miss { background: var(--danger); }
.lg.rest { background: rgba(255, 255, 255, 0.2); }
.cal-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 6px;
}
.cal-week { text-align: center; font-size: var(--fs-12); padding: 4px 0; }
.cal-cell {
  position: relative;
  height: 44px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.05);
  background: rgba(255, 255, 255, 0.03);
  display: grid;
  place-items: center;
}
.cal-cell.today { border-color: rgba(var(--accent-rgb), 0.55); box-shadow: 0 0 0 2px rgba(var(--accent-rgb), 0.18); }
.cal-d { font-size: var(--fs-13); color: var(--text-secondary); }
.cal-cell.ok .cal-d { color: var(--text-primary); }
.cal-mark {
  position: absolute;
  bottom: 5px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
}
.cal-mark.ok { background: var(--accent-to); box-shadow: 0 0 5px rgba(56, 189, 248, 0.8); }
.cal-mark.miss { background: var(--danger); }
.cal-cell.future { opacity: 0.35; }
.cal-cell.rest { background: transparent; }

.ov-num-row {
  display: flex;
  justify-content: space-around;
  margin: var(--sp-4) 0;
}
.ov-item { display: flex; flex-direction: column; align-items: center; gap: 6px; }
.ov-num { font-size: var(--fs-32); font-weight: 700; }
.ov-num.warn { color: var(--warning); }
.ov-label { font-size: var(--fs-12); }
.ov-tip { margin: 0; font-size: var(--fs-12); }
</style>
