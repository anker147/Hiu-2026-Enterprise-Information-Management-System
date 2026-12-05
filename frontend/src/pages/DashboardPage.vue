<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import StatCard from '../components/StatCard.vue';
import HoloFolderRing from '../components/HoloFolderRing.vue';
import ConnectionLines from '../components/ConnectionLines.vue';
import { storeToRefs } from 'pinia';
import { useLibraryStore } from '../stores/library';
import { useApprovalStore } from '../stores/approvals';
import { useNoticeStore } from '../stores/notices';
import { useTaskStore } from '../stores/tasks';
import AppIcon from '../components/AppIcon.vue';
import { useAppStore, nowGreeting, formatDate, formatTime } from '../stores/app';
import { useToastStore } from '../stores/toast';
import { prefersReducedMotion } from '../lib/environment';
import { toDateInput } from '../lib/format';

/**
 * 工作台 Dashboard（PRD §4.2 / §6.8 #2）：bento 网格玻璃卡片布局
 * 待审批 / 我的任务 / 公告取自共享 store（与审批中心、任务中心同一份数据，操作后即时反映）；
 * 员工总数与签到为公司级示例口径（PRD：前端先 mock 后对接；骨架屏验收标准待接 API 后实现）
 */
const router = useRouter();
const store = useAppStore();
const toast = useToastStore();
const { folders } = storeToRefs(useLibraryStore());
const approvalStore = useApprovalStore();
const noticeStore = useNoticeStore();
const taskStore = useTaskStore();

const pendingCount = computed(() => approvalStore.inbox(store.user).length);
const monthLeaveCount = computed(() => {
  const month = toDateInput().slice(0, 7);
  return approvalStore.items.filter((a) => a.submittedAt.startsWith(month)).length;
});
const myTaskList = computed(() => taskStore.mine(store.user?.name));
const activeTaskCount = computed(() => myTaskList.value.filter((t) => t.progress < 100).length);
const unreadNotices = computed(() => noticeStore.unread);

// 统计卡：参数取 canonical 出厂基线（intensity≈1.0 由 variant 轮换给出），C 色用饱和中蓝——暗海军蓝会把流体压死
const stats = computed(() => [
  { eyebrow: 'ORG / 组织', label: '员工总数', value: 32, hint: '较上月 +2', trend: 'up',
    colorA: '#4C8DFF', colorB: '#38BDF8', colorC: '#0A4A8F', variant: 0 },
  { eyebrow: 'TASK / 任务', label: '我的任务', value: myTaskList.value.length, hint: `${activeTaskCount.value} 条未完成`, trend: 'down',
    colorA: '#2DD4BF', colorB: '#4BE1FF', colorC: '#0A5C55', variant: 1 },
  { eyebrow: 'APPROVAL / 审批', label: '待我审批', value: pendingCount.value, hint: `本月请假 ${monthLeaveCount.value} 条`, trend: '',
    colorA: '#7C8CFF', colorB: '#5B9DFF', colorC: '#2A2F8F', variant: 2 },
  { eyebrow: 'CHECKIN / 考勤', label: '今日签到', value: 28, hint: '全公司 32 人', trend: 'up',
    colorA: '#22D3EE', colorB: '#67E8F9', colorC: '#0E6E6E', variant: 3 },
]);

const quickTiles = [
  { label: '发起申请', icon: 'approvals', to: '/approvals' },
  { label: '发布任务', icon: 'tasks', to: '/tasks' },
  { label: '资料库', icon: 'folder', to: '/files' },
  { label: '公告', icon: 'notice', to: '/notices' },
  { label: '考勤', icon: 'clock', to: '/attendance' },
  { label: '统计', icon: 'stats', to: '/stats' },
];

// 公告卡 / 任务卡：取共享 store 的前几条（沿用原有展示字段）
const notices = computed(() =>
  noticeStore.sorted.slice(0, 3).map(({ title, time, unread }) => ({ title, time, unread })),
);
const tasks = computed(() =>
  myTaskList.value.slice(0, 5).map(({ title, due, progress }) => ({ title, due, progress })),
);


/* 时钟 */
const time = ref(formatTime());
let timer = 0;
onMounted(() => {
  timer = setInterval(() => { time.value = formatTime(); }, 15000);
});
onUnmounted(() => clearInterval(timer));

/* 签到（mock，P1 接 POST /attendance/check-in） */
const checkedIn = ref(false);
const ripple = ref(false);
function checkIn() {
  if (checkedIn.value) return;
  if (!prefersReducedMotion() && store.fxOn) {
    ripple.value = true;
    setTimeout(() => (ripple.value = false), 750);
  }
  setTimeout(() => {
    checkedIn.value = true;
    toast.success(`签到成功 · ${formatTime()}`);
  }, 350);
}

const greeting = computed(() => `${nowGreeting()}，${store.user?.name ?? ''}`);
const delay = (i) => (store.fxOn && !prefersReducedMotion() ? 60 + i * 30 : 0);

// 关联线拓扑（参考 3：每条线有业务含义——欢迎卡汇聚数据源，统计/任务通向资料库核心件）
const connEdges = [
  ['welcome', 'stat-0'],
  ['welcome', 'stat-1'],
  ['welcome', 'stat-2'],
  ['welcome', 'stat-3'],
  ['welcome', 'holo'],
  ['tiles', 'holo'],
];
</script>

<template>
  <div class="dashboard">
    <!-- 关联线层（参考 3：节点图谱，装饰件，fx 关自动隐藏） -->
    <ConnectionLines :edges="connEdges" />
    <!-- Row 1：欢迎卡 + 签到卡 -->
    <GlassCard class="welcome span-8" tilt :delay="delay(0)" data-node="welcome">
      <div class="welcome-row">
        <div>
          <p class="hello">{{ greeting }}</p>
          <p class="date text-tertiary">{{ formatDate() }}</p>
          <p class="sub text-secondary">
            今日有 <span class="num accent-text">{{ pendingCount }}</span> 条待审批、
            <span class="num accent-text">{{ activeTaskCount }}</span> 条进行中的任务，公告区有
            <span class="num accent-text">{{ unreadNotices }}</span> 条未读。
          </p>
        </div>
        <div class="clock num" aria-hidden="true">{{ time }}</div>
      </div>
    </GlassCard>

    <GlassCard class="checkin span-4" :delay="delay(1)">
      <div class="checkin-inner">
        <p class="label text-secondary">今日签到</p>
        <div class="checkin-state" :class="{ done: checkedIn }">
          <AppIcon :name="checkedIn ? 'checkin' : 'clock'" :size="26" />
          <span>{{ checkedIn ? `已签到 ${time}` : '未签到' }}</span>
        </div>
        <GlassButton variant="primary" class="checkin-btn" :disabled="checkedIn" @click="checkIn">
          {{ checkedIn ? '明天再来' : '一键签到' }}
        </GlassButton>
        <div v-if="ripple" class="ripple" aria-hidden="true"></div>
      </div>
    </GlassCard>

    <!-- Row 2：4 张流体粒子统计卡（各自专属冷色配色，PRD §6.6） -->
    <StatCard
      v-for="(s, i) in stats"
      :key="s.label"
      class="span-3 enter"
      :style="{ animationDelay: delay(i + 2) + 'ms' }"
      :data-node="'stat-' + i"
      v-bind="s"
    />

    <!-- Row 3：全息文件夹环（视觉核心件，示例数据） -->
    <GlassCard class="span-12 holo-card" :hoverable="false" :delay="delay(6)" data-node="holo">
      <HoloFolderRing :folders="folders" />
    </GlassCard>

    <!-- Row 4：快捷入口 + 公告 + 我的任务 -->
    <GlassCard class="span-4" :delay="delay(7)" data-node="tiles">
      <h2 class="card-title">快捷入口</h2>
      <div class="tiles">
        <button v-for="t in quickTiles" :key="t.label" class="tile" @click="router.push(t.to)">
          <AppIcon :name="t.icon" :size="18" />
          <span>{{ t.label }}</span>
        </button>
      </div>
    </GlassCard>

    <GlassCard class="span-4" :delay="delay(8)">
      <h2 class="card-title">公告 <span class="badge accent">3 条</span></h2>
      <ul class="notice-list">
        <li v-for="nt in notices" :key="nt.title" class="notice">
          <span v-if="nt.unread" class="unread-dot" aria-label="未读"></span>
          <span class="notice-title">{{ nt.title }}</span>
          <span class="notice-time text-tertiary">{{ nt.time }}</span>
        </li>
      </ul>
    </GlassCard>

    <GlassCard class="span-4" :delay="delay(9)">
      <h2 class="card-title">我的任务 <span class="badge warning">{{ activeTaskCount }} 条未完成</span></h2>
      <ul class="task-list">
        <li v-for="t in tasks" :key="t.title" class="task">
          <div class="task-head">
            <span class="task-title" :class="{ done: t.progress === 100 }">{{ t.title }}</span>
            <!-- 微交互：100% 完成打勾弹入（参考 2：清单勾选） -->
            <transition name="tick-pop">
              <span v-if="t.progress === 100" class="task-tick" aria-label="已完成">
                <AppIcon name="tasks" :size="11" />
              </span>
            </transition>
            <span class="task-due text-tertiary num">{{ t.due }}</span>
          </div>
          <div class="bar">
            <div
              class="bar-fill"
              :class="{ overdue: t.progress < 100 }"
              :style="{ width: t.progress + '%' }"
            ></div>
          </div>
        </li>
      </ul>
    </GlassCard>
  </div>
</template>

<style scoped>
.dashboard {
  position: relative;
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: var(--card-gap);
  padding-top: var(--sp-2);
}
.span-3 { grid-column: span 3; }
.span-4 { grid-column: span 4; }
.span-8 { grid-column: span 8; }
.span-12 { grid-column: span 12; }
.holo-card { padding-bottom: var(--sp-2); }

.accent-text { color: var(--accent-to); font-weight: 600; }

/* 欢迎卡 */
.welcome-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--sp-4);
  min-height: 116px;
}
.hello {
  margin: 0;
  font-size: var(--fs-20);
  font-weight: 600;
}
.date { margin: 4px 0 0; font-size: var(--fs-13); }
.sub { margin: 10px 0 0; font-size: var(--fs-14); max-width: 520px; }
.clock {
  font-size: var(--fs-32);
  font-weight: 700;
  color: var(--text-secondary);
  letter-spacing: 0.02em;
}

/* 签到卡 */
.checkin-inner {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 116px;
}
.label { margin: 0; font-size: var(--fs-13); }
.checkin-state {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-16);
  font-weight: 600;
  color: var(--text-secondary);
}
.checkin-state.done { color: var(--success); }
.checkin-btn { margin-top: auto; }

/* 卡片标题 */
.card-title {
  margin: 0 0 var(--sp-3);
  font-size: var(--fs-16);
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 8px;
}

/* 快捷磁贴 */
.tiles {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 14px 8px;
  border-radius: var(--radius-btn);
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-secondary);
  font-size: var(--fs-13);
  font-family: inherit;
  cursor: pointer;
  transition:
    transform var(--dur-micro) var(--ease-standard),
    background var(--dur-micro) var(--ease-standard),
    color var(--dur-micro) var(--ease-standard);
}
.tile:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-primary);
  transform: translateY(-2px);
}
.tile:active { transform: scale(0.96); }

/* 公告 */
.notice-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}
.notice {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
}
.notice:last-child { border-bottom: none; }
.unread-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent-to);
}
.notice-title {
  flex: 1;
  font-size: var(--fs-13);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.notice-time { flex: none; font-size: var(--fs-12); }

/* 我的任务 */
.task-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.task-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 5px;
}
.task-title {
  font-size: var(--fs-13);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.task-title.done { color: var(--text-tertiary); text-decoration: line-through; text-decoration-color: rgba(52, 211, 153, 0.6); }
.task-tick {
  flex: none;
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: rgba(52, 211, 153, 0.18);
  color: var(--success);
}
.tick-pop-enter-active { transition: all 380ms var(--ease-spring); }
.tick-pop-leave-active { transition: all 160ms var(--ease-standard); }
.tick-pop-enter-from { transform: scale(0); opacity: 0; }
.tick-pop-leave-to { transform: scale(0.6); opacity: 0; }
.task-due { font-size: var(--fs-12); flex: none; }
.bar {
  height: 6px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.07);
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  border-radius: 4px;
  background: var(--accent);
  transition: width 700ms var(--ease-spring);
}
.bar-fill.overdue { opacity: 0.85; }

/* 窄屏降列（PRD 仅承诺 1280+，这里做优雅降级） */
@media (max-width: 1100px) {
  .span-3 { grid-column: span 6; }
  .span-4, .span-8 { grid-column: span 12; }
}
</style>
