<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import StatCard from '../components/StatCard.vue';
import HoloFolderRing from '../components/HoloFolderRing.vue';
import ConnectionLines from '../components/ConnectionLines.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import ErrorCard from '../components/ErrorCard.vue';
import EmptyState from '../components/EmptyState.vue';
import DashboardLayoutDialog from '../components/DashboardLayoutDialog.vue';
import { storeToRefs } from 'pinia';
import { useLibraryStore } from '../stores/library';
import { useApprovalStore, TYPE_BADGE } from '../stores/approvals';
import { useNoticeStore } from '../stores/notices';
import { useTaskStore } from '../stores/tasks';
import { useOrgStore } from '../stores/org';
import { useAttendanceStore } from '../stores/attendance';
import { useFileStore } from '../stores/files';
import { usePrefsStore } from '../stores/prefs';
import { useMockLoad } from '../lib/mockLoad';
import { vScrollFade } from '../lib/scrollFade';
import { activeTheme, mixHex, rotateHue } from '../lib/theme';
import { PRESETS, WIDGETS } from '../lib/dashboardWidgets';
import AppIcon from '../components/AppIcon.vue';
import { useAppStore, nowGreeting, formatDate, formatTime } from '../stores/app';
import { useToastStore } from '../stores/toast';
import { prefersReducedMotion } from '../lib/environment';
import { toDateInput, prettySize } from '../lib/format';
import { can } from '../lib/permissions';

/**
 * 工作台 Dashboard（PRD §4.2 / §6.8 #2）：按重要性排布的弹性 bento，撑满首屏不滚动
 * - 上条带：欢迎卡 + 4 张流体统计卡 + 签到（1:1 方块）+ 快捷入口
 * - 核心区：全息文件夹环（视觉核心件，占最大面积）；右侧待办列：待我审批 / 我的任务 / 公告（内部滚动）
 * 每张卡是一个小组件（lib/dashboardWidgets.js）：显示与否、尺寸与布局预设由个人偏好驱动（stores/prefs.js）。
 * 待审批 / 我的任务 / 公告 / 签到取自共享 store（与各模块页同一份数据，操作后即时反映）；
 * 员工总数与今日签到人数为公司级示例口径。
 * 加载骨架屏与失败重试（PRD §4.2 验收）：mock 阶段用 useMockLoad 模拟接口时延与失败，接 API 后换成真实请求状态。
 */
const router = useRouter();
const store = useAppStore();
const toast = useToastStore();
const prefs = usePrefsStore();
const { folders } = storeToRefs(useLibraryStore());
const approvalStore = useApprovalStore();
const noticeStore = useNoticeStore();
const taskStore = useTaskStore();
const org = useOrgStore();
const attendance = useAttendanceStore();
const fileStore = useFileStore();

/* ── 小组件布局：注册表 + 个人偏好 ── */
const layoutDlg = ref(null);
const layout = computed(() => prefs.owner.dashboard);
const isHidden = (id) => layout.value.hidden.includes(id);
const sizeOf = (id, fallback) => layout.value.sizes[id] || fallback;
const stageColumns = computed(() => (PRESETS[layout.value.preset] || PRESETS.balanced).ratio);
const welcomeClass = computed(() => `welcome-${sizeOf('welcome', 'wide')}`);
const statsClass = computed(() => `stats-${sizeOf('stats', 'compact')}`);

// 待我审批（PRD §4.5）：只有持审批权的角色才有这张卡；点击进入审批中心的待办页签
const canReview = computed(() => can(store.user?.role, 'approval.review'));
const agendaWidgets = computed(() =>
  WIDGETS.filter((w) => w.zone === 'agenda' && (!w.perm || (w.perm === 'approval.review' && canReview.value)) && !isHidden(w.id)).map((w) => w.id),
);
const AGENDA_LABEL = { inbox: '待我审批', tasks: '我的任务', notices: '公告' };

/* 数据卡加载态：loading → 骨架屏；error → 失败重试；ready → 内容 */
const { state: load, retry } = useMockLoad({ data: { delay: 260 } });
// 数据到达后卡片带入场动画（上浮 16px），期间若关联线被触发重算，端点会停在动画起点的位置；
// 所以等动画放完（≤ 810ms）再重挂一次关联线层，让它按最终位置绘制。失败重试、布局变化同样走这条路
const lineKey = ref(0);
let lineTimer = 0;
function redrawLines(ms) {
  clearTimeout(lineTimer);
  lineTimer = setTimeout(() => {
    lineKey.value += 1;
  }, ms);
}
watch(() => load.data, (s, prev) => {
  if (s !== 'ready' || prev !== 'loading') return;
  redrawLines(900);
});
// 布局变化（预设 / 显示 / 尺寸）后等容器重排完再重挂关联线
watch([stageColumns, welcomeClass, statsClass, () => layout.value.hidden.join('|')], () => {
  if (load.data === 'ready') redrawLines(480);
});
onUnmounted(() => clearTimeout(lineTimer));

const me = computed(() => org.employees.find((e) => e.id === store.user?.id));
const pendingCount = computed(() => approvalStore.inbox(store.user).length);
const monthLeaveCount = computed(() => {
  const month = toDateInput().slice(0, 7);
  return approvalStore.items.filter((a) => a.submittedAt.startsWith(month)).length;
});
const myTaskList = computed(() => taskStore.mine(store.user?.name));
const activeTaskCount = computed(() => myTaskList.value.filter((t) => t.progress < 100).length);
const unreadNotices = computed(() => noticeStore.unread);
// 今日签到（在册员工中已签到的人数，与考勤页名册同源）
const checkedToday = computed(() => attendance.rosterOn(toDateInput(), org.active).filter((r) => r.time).length);

// 统计卡：参数取 canonical 出厂基线（intensity≈1.0 由 variant 轮换给出），C 色用饱和中蓝——暗海军蓝会把流体压死。
// 四张卡各有专属配色（PRD §6.6）；系统调色板不是默认时，整套配色按强调色的色相偏移旋转、再向主题收三成
const tint = (hex) =>
  activeTheme.isDefault ? hex : mixHex(rotateHue(hex, activeTheme.shift), activeTheme.to, 0.3);
const stats = computed(() => [
  { eyebrow: 'ORG / 组织', label: '员工总数', value: 32, hint: `编制 32 · 在册 ${org.active.length} 人`, trend: 'up',
    colorA: tint('#4C8DFF'), colorB: tint('#38BDF8'), colorC: tint('#0A4A8F'), variant: 0 },
  { eyebrow: 'TASK / 任务', label: '我的任务', value: myTaskList.value.length, hint: `${activeTaskCount.value} 条未完成`, trend: 'down',
    colorA: tint('#2DD4BF'), colorB: tint('#4BE1FF'), colorC: tint('#0A5C55'), variant: 1 },
  { eyebrow: 'APPROVAL / 审批', label: '待我审批', value: pendingCount.value, hint: `本月请假 ${monthLeaveCount.value} 条`, trend: '',
    colorA: tint('#7C8CFF'), colorB: tint('#5B9DFF'), colorC: tint('#2A2F8F'), variant: 2 },
  { eyebrow: 'CHECKIN / 考勤', label: '今日签到', value: checkedToday.value, hint: `在册 ${org.active.length} 人 · ${checkedTime.value ? `你已签到 ${checkedTime.value}` : '你尚未签到'}`, trend: 'up',
    colorA: tint('#22D3EE'), colorB: tint('#67E8F9'), colorC: tint('#0E6E6E'), variant: 3 },
]);

const quickTiles = [
  { label: '发起申请', icon: 'approvals', to: '/approvals' },
  { label: '发布任务', icon: 'tasks', to: '/tasks' },
  { label: '资料库', icon: 'folder', to: '/files' },
  { label: '公告', icon: 'notice', to: '/notices' },
  { label: '考勤', icon: 'clock', to: '/attendance' },
  { label: '统计', icon: 'stats', to: '/stats' },
];

// 待办列：取共享 store 的前几条（沿用原有展示字段），放不下的在卡片内部滚动
const inboxList = computed(() => approvalStore.inbox(store.user).slice(0, 8));
const notices = computed(() =>
  noticeStore.sorted.slice(0, 8).map(({ id, title, time, unread }) => ({ id, title, time, unread })),
);
const tasks = computed(() =>
  myTaskList.value.slice(0, 8).map(({ id, title, due, progress }) => ({ id, title, due, progress })),
);
const goApprovals = () => router.push('/approvals?tab=pending');

/* 容量水位预警（PRD §4.11：超 90% 在 admin 工作台提示） */
const capacity = computed(() => (store.user?.role === 'admin' ? fileStore.usage : null));
const capacityWarn = computed(() => capacity.value?.level === 'danger');


/* 时钟 */
const time = ref(formatTime());
let timer = 0;
onMounted(() => {
  timer = setInterval(() => { time.value = formatTime(); }, 15000);
});
onUnmounted(() => clearInterval(timer));

/* 签到（PRD §4.7）：记录进考勤 store，与考勤页、个人中心联动；接 API 后换 POST /api/v1/attendance/check-in */
const ripple = ref(false);
const drawOn = ref(false); // 仅本次点击签到时播放对勾描边
const today = toDateInput();
const checkedTime = computed(() => attendance.timeOf(me.value, today));
const checkedIn = computed(() => !!checkedTime.value);
function checkIn() {
  if (checkedIn.value) return;
  if (!prefersReducedMotion() && store.fxOn) {
    ripple.value = true;
    setTimeout(() => (ripple.value = false), 750);
  }
  setTimeout(() => {
    const { record, error } = attendance.checkIn(store.user);
    if (error) {
      toast.error(error);
      return;
    }
    drawOn.value = true;
    toast.success(`签到成功 · ${record.time}`);
  }, 350);
}

const greeting = computed(() => `${nowGreeting()}，${store.user?.name ?? ''}`);
const delay = (i) => (store.fxOn && !prefersReducedMotion() ? 60 + i * 30 : 0);
// 特效关闭时全息环降级为芯片行：核心区不再占整列高度（与 HoloFolderRing 的判定同口径）
const fx = computed(() => store.fxOn && !prefersReducedMotion());

/* 关联线拓扑（参考 3：每条线有业务含义——欢迎卡汇聚数据源，统计 / 快捷入口通向资料库核心件）
   连线固定「起点右边缘中点 → 终点左边缘中点」。欢迎卡的线直接用整卡做端点：沿条带串起 4 张统计卡，
   再拐个小弯落到全息卡上沿。快捷入口卡在待办列正上方，与全息卡之间隔着别的卡，
   所以起点放在它的左下角、终点放在全息卡右上角：线正好贴着条带与下方区域之间的水平间距走，
   整段可见，不会被卡片盖住。端点都是 0×0 的定位锚点（.port-*），算法不变，只换落点 */
const connEdges = [
  ['welcome', 'stat-0'],
  ['welcome', 'stat-1'],
  ['welcome', 'stat-2'],
  ['welcome', 'stat-3'],
  ['welcome', 'holo-top'],
  ['tiles', 'holo-trace'],
];
</script>

<template>
  <div
    class="dashboard"
    :class="{ 'no-fx': !fx, 'has-capacity': capacityWarn }"
    :style="{ '--stage-cols': stageColumns }"
  >
    <!-- 关联线层（参考 3：节点图谱，装饰件，fx 关自动隐藏） -->
    <ConnectionLines :key="lineKey" :edges="connEdges" />

    <div class="top">
      <!-- 容量水位预警：仅 admin，≥ 90% 时出现（PRD §4.11） -->
      <GlassCard v-if="capacityWarn" class="capacity" :hoverable="false">
        <span class="cap-icon" aria-hidden="true"><AppIcon name="alert" :size="16" /></span>
        <p class="cap-text">
          资料库容量已使用 <b class="num">{{ capacity.pct }}%</b>（{{ prettySize(capacity.used) }} / {{ prettySize(capacity.total) }}），超过 90% 预警线，请及时清理无用文件。
        </p>
        <GlassButton variant="glass" class="cap-btn" @click="router.push('/files')">前往资料库</GlassButton>
      </GlassCard>

      <!-- 上条带：欢迎卡 + 4 张流体统计卡 + 签到（1:1）+ 快捷入口 -->
      <div class="strip" :class="[welcomeClass, statsClass]">
        <!-- 加载骨架屏：占位尺寸与真实卡片一致，数据到达时不跳动 -->
        <template v-if="load.data === 'loading'">
          <SkeletonBlock v-if="!isHidden('welcome')" class="strip-card welcome" :lines="2" data-node="welcome" />
          <template v-if="!isHidden('stats')">
            <SkeletonBlock v-for="i in 4" :key="i" class="strip-card stat-card" :lines="1" :data-node="'stat-' + (i - 1)" />
          </template>
          <SkeletonBlock class="strip-card checkin" :lines="2" label="签到状态加载中" />
        </template>

        <!-- 接口失败：条带位置换成失败提示 + 重试（PRD §4.2 验收） -->
        <ErrorCard
          v-else-if="load.data === 'error'"
          class="strip-error"
          data-node="welcome"
          title="工作台数据加载失败"
          hint="欢迎语、统计、待审批、任务与公告暂时无法显示"
          @retry="retry('data')"
        />

        <template v-else>
          <GlassCard v-if="!isHidden('welcome')" class="strip-card welcome" tilt :delay="delay(0)" data-node="welcome">
            <div class="welcome-row">
              <div class="welcome-top">
                <p class="hello" :title="greeting">{{ greeting }}</p>
                <button
                  type="button"
                  class="layout-btn"
                  aria-label="调整工作台布局"
                  title="调整布局：显示哪些卡片、尺寸与预设"
                  @click="layoutDlg.open()"
                >
                  <AppIcon name="sliders" :size="14" />
                  <span class="layout-text">布局</span>
                </button>
              </div>
              <p class="date text-tertiary">{{ formatDate() }}</p>
              <p class="clock num" aria-hidden="true">{{ time }}</p>
              <p class="sub text-secondary">
                今日有 <span class="num accent-text">{{ pendingCount }}</span> 条待审批、
                <span class="num accent-text">{{ activeTaskCount }}</span> 条进行中的任务，公告区有
                <span class="num accent-text">{{ unreadNotices }}</span> 条未读。
              </p>
            </div>
          </GlassCard>

          <!-- 4 张流体粒子统计卡（各自专属冷色配色，PRD §6.6） -->
          <template v-if="!isHidden('stats')">
            <StatCard
              v-for="(s, i) in stats"
              :key="s.label"
              class="strip-card stat-card enter"
              :style="{ animationDelay: delay(i + 2) + 'ms' }"
              :data-node="'stat-' + i"
              v-bind="s"
            />
          </template>
        </template>

        <!-- 签到：1:1 方块。不依赖工作台那份数据，加载失败时也照常可用；加载中显示骨架屏 -->
        <GlassCard v-if="load.data !== 'loading'" class="strip-card checkin" dense :delay="delay(1)">
          <div class="checkin-inner">
            <p class="label text-tertiary">今日签到</p>
            <div class="checkin-state" :class="{ done: checkedIn, draw: drawOn }">
              <AppIcon :name="checkedIn ? 'checkin' : 'clock'" :size="22" />
              <span>{{ checkedIn ? `已签到 ${checkedTime}` : '未签到' }}</span>
            </div>
            <GlassButton variant="primary" class="checkin-btn" :disabled="checkedIn" @click="checkIn">
              {{ checkedIn ? '明天再来' : '一键签到' }}
            </GlassButton>
            <div v-if="ripple" class="ripple" aria-hidden="true"></div>
          </div>
        </GlassCard>

        <!-- 快捷磁贴（左下角的 .port-tiles 是关联线起点锚点） -->
        <GlassCard v-if="!isHidden('tiles')" class="strip-card tiles" dense :delay="delay(6)">
          <span class="port port-tiles" data-node="tiles" aria-hidden="true"></span>
          <div class="tiles-grid">
            <button v-for="t in quickTiles" :key="t.label" class="tile" @click="router.push(t.to)">
              <AppIcon :name="t.icon" :size="16" />
              <span>{{ t.label }}</span>
            </button>
          </div>
        </GlassCard>
      </div>
    </div>

    <!-- 核心区：左 全息文件夹环（视觉核心件）；右 待办列 -->
    <div class="stage">
      <GlassCard class="holo-card" :hoverable="false" :delay="delay(7)">
        <!-- 关联线落点（0×0 定位锚点，只给连线算法读坐标） -->
        <span class="port port-top" data-node="holo-top" aria-hidden="true"></span>
        <span class="port port-trace" data-node="holo-trace" aria-hidden="true"></span>
        <HoloFolderRing :folders="folders" />
      </GlassCard>

      <div class="agenda">
        <template v-if="load.data === 'loading'">
          <SkeletonBlock
            v-for="w in agendaWidgets"
            :key="w"
            :lines="4"
            :label="`${AGENDA_LABEL[w]}加载中`"
          />
        </template>
        <template v-else-if="load.data === 'error'">
          <ErrorCard
            v-for="w in agendaWidgets"
            :key="w"
            :title="`${AGENDA_LABEL[w]}加载失败`"
            @retry="retry('data')"
          />
        </template>
        <template v-else>
          <!-- 待我审批：需要我处理的申请，点击进入审批中心 -->
          <GlassCard v-if="agendaWidgets.includes('inbox')" class="agenda-card" :delay="delay(8)">
            <h2 class="card-title">
              待我审批 <span class="badge accent num">{{ pendingCount }} 条</span>
              <router-link class="card-more" to="/approvals?tab=pending">去处理 <AppIcon name="arrow" :size="12" /></router-link>
            </h2>
            <ul v-if="inboxList.length" v-scroll-fade class="agenda-list">
              <li
                v-for="a in inboxList"
                :key="a.id"
                class="agenda-row"
                role="button"
                tabindex="0"
                @click="goApprovals"
                @keydown.enter="goApprovals"
              >
                <span class="badge" :class="TYPE_BADGE[a.type] || 'accent'">{{ a.type }}</span>
                <span class="agenda-main">
                  <span class="agenda-title">{{ a.applicant }}</span>
                  <span class="agenda-sub num">{{ a.start }} → {{ a.end }} · {{ a.days }} 天</span>
                </span>
              </li>
            </ul>
            <EmptyState v-else compact icon="checkin" title="暂无待我审批的申请" hint="有新的审批任务时会显示在这里" />
          </GlassCard>

          <GlassCard v-if="agendaWidgets.includes('tasks')" class="agenda-card" :delay="delay(9)">
            <h2 class="card-title">
              我的任务 <span class="badge warning">{{ activeTaskCount }} 条未完成</span>
              <router-link class="card-more" to="/tasks">全部 <AppIcon name="arrow" :size="12" /></router-link>
            </h2>
            <ul v-if="tasks.length" v-scroll-fade class="task-list">
              <li v-for="t in tasks" :key="t.id" class="task">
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
                    :style="{ '--p': t.progress / 100 }"
                  ></div>
                </div>
              </li>
            </ul>
            <EmptyState v-else compact icon="tasks" title="暂无分配给你的任务" hint="任务指派后会显示在这里" />
          </GlassCard>

          <GlassCard v-if="agendaWidgets.includes('notices')" class="agenda-card" :delay="delay(10)">
            <h2 class="card-title">
              公告 <span class="badge accent num">{{ notices.length }} 条</span>
              <router-link class="card-more" to="/notices">全部 <AppIcon name="arrow" :size="12" /></router-link>
            </h2>
            <ul v-if="notices.length" v-scroll-fade class="notice-list">
              <li v-for="nt in notices" :key="nt.id" class="notice">
                <span v-if="nt.unread" class="unread-dot" aria-label="未读"></span>
                <span class="notice-title">{{ nt.title }}</span>
                <span class="notice-time text-tertiary">{{ nt.time }}</span>
              </li>
            </ul>
            <EmptyState v-else compact icon="notice" title="暂无公告" hint="发布后会显示在这里" />
          </GlassCard>
        </template>
      </div>
    </div>

    <!-- 小组件布局：预设 / 显示 / 尺寸（按账号保存） -->
    <DashboardLayoutDialog ref="layoutDlg" />
  </div>
</template>

<style scoped>
/* ── 整体：上（预警 + 条带）+ 下（核心区 + 待办列），高度锁定为首屏 ──
   必须是确定高度而不是 min-height：否则下方行的 1fr 会按内容全展开的高度来算，待办列就撑破首屏。
   下限 = 条带 144 + 间距 16 + 下方 420；出现容量预警条时再放高 72px */
.dashboard {
  --strip-h: clamp(144px, 20vh, 176px);
  position: relative;
  display: grid;
  grid-template-rows: auto minmax(420px, 1fr);
  gap: var(--card-gap);
  height: calc(100vh - var(--topbar-h) - var(--main-pad) - 16px); /* 100vh - 顶栏与页面内外边距 */
  min-height: 588px;
}
.dashboard.has-capacity { min-height: 664px; }
.top {
  display: flex;
  flex-direction: column;
  gap: var(--card-gap);
}

.accent-text { color: var(--accent-to); font-weight: 600; }

/* 容量预警条与骨架屏不参与 hover 浮起；工作台卡片同理——关联线锚点按布局位置绘制，卡片位移会让端点错位 */
.capacity {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 18px !important;
  border-color: rgba(251, 191, 36, 0.38);
  background: rgba(251, 191, 36, 0.07);
}
.capacity:hover { transform: none; }
.cap-icon {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  color: var(--warning);
  background: rgba(251, 191, 36, 0.14);
}
.cap-text { flex: 1; margin: 0; font-size: var(--fs-13); color: var(--text-secondary); }
.cap-text b { color: var(--warning); }
.cap-btn { min-width: 0; padding: 6px 14px; font-size: var(--fs-13); }
.card-more {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--accent-to);
  font-size: var(--fs-12);
  font-weight: 400;
  text-decoration: none;
  transition: opacity var(--dur-micro) var(--ease-standard);
}
.card-more:hover { opacity: 0.75; }

/* 工作台卡片不参与 hover 浮起：关联线锚点按布局位置绘制，卡片位移会让端点错位 */
.dashboard :deep(.glass-card.hoverable:hover) { transform: none; }

/* ── 上条带（弹性）：欢迎卡吃掉多余宽度，统计卡保持可读的最小宽度，签到与快捷入口固定 ──
   1280 宽下内容区共 1124px：欢迎卡 180 + 统计 4×120 + 签到 144 + 入口 192 + 6 个间距 96 = 1092；
   再宽出来的部分按弹性系数分（欢迎卡 3 : 每张统计卡 1） */
.strip {
  display: flex;
  gap: var(--card-gap);
  height: var(--strip-h);
  min-width: 0;
}
.strip-card { min-width: 0; }
.strip-error { flex: 1 1 auto; min-width: 0; }
.welcome {
  flex: 3 1 180px;
  min-width: 180px;
  max-width: 460px;
  padding: var(--sp-4) !important;
  container-type: inline-size; /* 概览句按卡片实际宽度决定是否显示 */
}
.welcome-narrow .welcome {
  flex-grow: 0.4;
  max-width: 260px;
}
.welcome-row {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  height: 100%;
  min-width: 0;
}
/* 首行：问候语 + 「布局」入口（工作台小组件模式的开关）；名字过长时问候语省略，按钮不被挤掉 */
.welcome-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}
/* 入口默认只有图标；卡片够宽（≥ 234px）时带文字，避免挤掉问候语 */
.layout-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--glass-border);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-secondary);
  font-family: inherit;
  font-size: var(--fs-12);
  line-height: 16px;
  cursor: pointer;
  transition:
    background var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard),
    color var(--dur-micro) var(--ease-standard);
}
.layout-text { display: none; }
@container (min-width: 200px) {
  .layout-btn { padding: 3px 10px 3px 8px; }
  .layout-text { display: inline; }
}
.layout-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.16);
  color: var(--text-primary);
}
.hello {
  min-width: 0;
  margin: 0;
  font-size: var(--fs-16);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.date {
  margin: 0;
  font-size: var(--fs-12);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.clock {
  margin: 0;
  font-size: 28px;
  line-height: 1.2;
  font-weight: 700;
  color: var(--text-secondary);
  letter-spacing: 0.02em;
}
.sub {
  display: none;
  margin: 6px 0 0;
  font-size: var(--fs-12);
  line-height: 1.6;
  text-wrap: balance; /* 折行时两行等长，不留孤字 */
}
/* 卡片够宽（≥ 334px，1080p 级别）时显示概览句；更窄时统计已由右侧待办列的角标承担 */
@container (min-width: 300px) {
  .sub { display: block; }
}

/* 统计卡：紧凑档多余宽度让给欢迎卡；舒展档统计卡变宽、提示不折行 */
.stats-compact .stat-card { flex: 1 1 120px; min-width: 120px; max-width: 220px; }
.stats-roomy .stat-card { flex: 1.5 1 120px; min-width: 120px; }

/* 签到：1:1 方块（内容纵向居中） */
.checkin {
  flex: none;
  width: var(--strip-h);
  padding: 14px !important;
}
.checkin-inner {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 100%;
  text-align: center;
}
.label { margin: 0; font-size: var(--fs-12); }
.checkin-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  font-size: var(--fs-14);
  font-weight: 600;
  color: var(--text-secondary);
}
.checkin-state.done { color: var(--success); }
/* 签到成功：对勾描边（PRD §6.5 #7，一次性）；路径总长约 56，取 60 保证起始完全隐藏 */
.checkin-state.draw :deep(path) {
  stroke-dasharray: 60;
  stroke-dashoffset: 60;
  animation: check-draw 520ms var(--ease-standard) 40ms forwards;
}
@keyframes check-draw { to { stroke-dashoffset: 0; } }
.checkin-btn { width: 100%; padding: 7px 10px; font-size: var(--fs-13); }

/* 快捷磁贴：4:3 小块，内部 3×2 */
.tiles {
  flex: none;
  width: calc(var(--strip-h) * 4 / 3);
  padding: 10px !important;
}
.tiles-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  grid-template-rows: repeat(2, 1fr);
  gap: 8px;
  height: 100%;
}
.tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  padding: 4px 0;
  border-radius: 10px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-secondary);
  font-size: var(--fs-12);
  font-family: inherit;
  white-space: nowrap;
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

/* ── 核心区 + 待办列 ── */
.stage {
  display: grid;
  grid-template-columns: var(--stage-cols, minmax(0, 2.4fr) minmax(320px, 1fr));
  gap: var(--card-gap);
  min-height: 0;
  container: stage / size; /* 供下方按核心区实际高度给全息环选放大档 */
}
.holo-card {
  --holo-kh: 1.1; /* 按高度分档（下方 @container） */
  --holo-kw: 1.6; /* 按宽度封顶（下方 @media），两者取小 */
  display: flex;
  flex-direction: column;
  min-height: 0;
}
/* 关联线端点锚点：0×0，落在卡片边缘外侧 6px 的间距里（端点光点不被卡片盖住） */
.port {
  position: absolute;
  width: 0;
  height: 0;
  pointer-events: none;
}
.port-top { top: -6px; left: 48px; } /* 全息卡上沿偏左：接欢迎卡 */
.port-trace { top: -6px; right: 20px; } /* 全息卡上沿偏右：接快捷入口卡 */
.port-tiles { bottom: -6px; left: 24px; } /* 快捷入口卡左下角 */

/* 全息环：半径与环心位置由组件自己按舞台宽度决定（半径 = 舞台宽 × 0.3，上限 290；环心在舞台 45% 高度处）。
   这里只调整「舞台」这个盒子，不动组件内部：
   ① 舞台比卡片内容区宽 240px——左右各探出 120px，探出部分被卡片的 overflow:hidden 裁掉，
      不占布局也不拦截点击；这样半径能达到组件上限 290，与改动前通栏卡片里的环同尺寸
   ② 舞台随卡片高度伸展；以环心为原点按档放大（见下方），再整体下移 5% + 14px，
      让环在卡片里视觉居中（环心在舞台 45% 高度处、可见轮廓上长下短，所以要补这一段） */
.holo-card :deep(.holo) {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.holo-card :deep(.holo-stage) {
  flex: 1 1 auto;
  width: calc(100% + 240px);
  height: auto;
  min-height: 300px;
  margin-left: -120px;
  transform-origin: 50% 45%;
  transform: translateY(calc(5% + 14px)) scale(min(var(--holo-kh), var(--holo-kw)));
}
/* 高屏：核心区变高，环按档放大，避免上下大片留白（环的可见轮廓约 620×210 @1x） */
@container stage (min-height: 560px) {
  .holo-card { --holo-kh: 1.3; }
}
@container stage (min-height: 680px) {
  .holo-card { --holo-kh: 1.5; }
}
/* 窄窗口：卡片不够宽，放大倍率封顶，避免环被卡片左右裁掉 */
@media (max-width: 1600px) {
  .holo-card { --holo-kw: 1.3; }
}
@media (max-width: 1360px) {
  .holo-card { --holo-kw: 1.1; }
}
/* 特效关闭：全息环降级为芯片行（通栏），待办列改为三栏并排——不再占整列高度，列表仍可读 */
.dashboard.no-fx {
  grid-template-rows: auto minmax(400px, 1fr);
}
.dashboard.no-fx .stage {
  display: flex;
  flex-direction: column;
}
.dashboard.no-fx .holo-card { flex: none; }
.dashboard.no-fx .agenda {
  display: flex;
  flex: 1;
  min-height: 240px;
}
.dashboard.no-fx .agenda > * {
  flex: 1 1 0;
  min-width: 0;
}

.agenda {
  display: grid;
  grid-auto-rows: minmax(0, 1fr);
  gap: var(--card-gap);
  min-height: 0;
}
.card-title {
  margin: 0 0 var(--sp-2);
  font-size: var(--fs-16);
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}
.agenda-card {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 14px 16px !important;
}
.agenda-list {
  list-style: none;
  margin: 0;
  padding: 0 2px 0 0;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px; /* 行与行之间留出间距 */
}
.agenda-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 6px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  cursor: pointer;
  transition: background var(--dur-micro) var(--ease-standard);
}
.agenda-row:last-child { border-bottom: none; }
.agenda-row:hover,
.agenda-row:focus-visible { background: rgba(var(--accent-rgb), 0.08); outline: none; }
.agenda-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  font-size: var(--fs-13);
}
.agenda-title,
.agenda-sub {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.agenda-sub { font-size: var(--fs-12); color: var(--text-tertiary); }
.agenda-card :deep(.empty-state) { margin: auto; }
/* 列表内容放不下时（v-scroll-fade 判定）：底部 22px 渐隐，被裁掉的半行不硬切 */
.agenda-list.is-overflow,
.task-list.is-overflow,
.notice-list.is-overflow {
  -webkit-mask-image: linear-gradient(180deg, #000 calc(100% - 22px), transparent);
  mask-image: linear-gradient(180deg, #000 calc(100% - 22px), transparent);
}

/* 公告 */
.notice-list {
  list-style: none;
  margin: 0;
  padding: 0 2px 0 0;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}
.notice {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 7px 0;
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
  padding: 0 2px 0 0;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.task-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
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
  width: 100%;
  border-radius: 4px;
  background: var(--accent);
  transform-origin: left center;
  transform: scaleX(var(--p, 0));
  transition: transform 700ms var(--ease-spring);
}
.bar-fill.overdue { opacity: 0.85; }
@media (prefers-reduced-motion: reduce) {
  .checkin-state.draw :deep(path) { animation: none; stroke-dasharray: none; stroke-dashoffset: 0; }
}
html.fx-off .checkin-state.draw :deep(path) { animation: none; stroke-dasharray: none; stroke-dashoffset: 0; }

/* 窄屏降列（PRD 仅承诺 1280+，这里做优雅降级）：条带换行，核心区与待办列上下排布 */
@media (max-width: 1260px) {
  .strip {
    flex-wrap: wrap;
    height: auto;
  }
  .welcome,
  .stat-card {
    flex: 1 1 200px;
    max-width: none;
    min-height: var(--strip-h);
  }
  .stage {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
