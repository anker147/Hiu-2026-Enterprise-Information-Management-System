<script setup>
import { computed, ref, onMounted, onUnmounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAppStore } from '../stores/app';
import { useToastStore } from '../stores/toast';
import { useNoticeStore } from '../stores/notices';
import { useApprovalStore } from '../stores/approvals';
import { useTaskStore } from '../stores/tasks';
import { useOrgStore } from '../stores/org';
import { useLogStore } from '../stores/logs';
import AppIcon from './AppIcon.vue';
import MicroSwitch from './MicroSwitch.vue';
import UserAvatar from './UserAvatar.vue';
import GlobalSearch from './GlobalSearch.vue';
import ThemePanel from './ThemePanel.vue';
import { relativeStamp } from '../lib/format';
import { useDocHidden } from '../lib/environment';

/**
 * 顶部栏（PRD §6.3）：面包屑 · 全局搜索 · 通知铃铛 · 特效开关 · 个性化配色 · 用户头像
 */
const route = useRoute();
const router = useRouter();
const store = useAppStore();
const toast = useToastStore();
const notices = useNoticeStore();
const approvals = useApprovalStore();
const tasks = useTaskStore();
const org = useOrgStore();

const crumb = computed(() => `首页 / ${route.meta?.title ?? ''}`);
const docHidden = useDocHidden();
const themeDlg = ref(null); // 个性化（系统调色板）面板
const myAvatar = computed(() => org.employees.find((e) => e.id === store.user?.id)?.avatar || '');

/* ── 通知中心（PRD §4.6）：未读公告 + 审批结果 + 任务指派 / 完成；mock 由 store 派生，接 API 后换 30s 轮询 ── */
const panelOpen = ref(false);
const panelEl = ref(null);
const bellEl = ref(null);
const panelPos = ref({ top: 0, right: 0 });

const approvalNotices = computed(() => approvals.unseen(store.user));
const taskNotices = computed(() => tasks.noticesFor(store.user));
const unreadNotices = computed(() => notices.items.filter((n) => n.unread));
const unreadCount = computed(
  () => unreadNotices.value.length + approvalNotices.value.length + taskNotices.value.length,
);

function togglePanel() {
  if (!panelOpen.value) {
    const r = bellEl.value.getBoundingClientRect();
    panelPos.value = { top: r.bottom + 10, right: Math.max(12, window.innerWidth - r.right) };
  }
  panelOpen.value = !panelOpen.value;
}
function closePanel() {
  panelOpen.value = false;
}
function readAll() {
  notices.markAllRead();
  approvals.markSeen(approvalNotices.value.map((a) => a.id));
  tasks.markSeen(store.user, 'assigned');
  tasks.markSeen(store.user, 'done');
}
function openApproval(a) {
  approvals.markSeen([a.id]);
  closePanel();
  router.push('/approvals?tab=mine');
}
function openNotice(n) {
  notices.markRead(n.id);
  closePanel();
  router.push({ path: '/notices', query: { open: n.id } });
}
/** 任务通知：指派 → 我的任务里打开详情；完成 → 发布人视角打开详情 */
function openTask(n) {
  tasks.markSeen(store.user, n.kind, [n.task.id]);
  closePanel();
  router.push({ path: '/tasks', query: { open: n.task.id, ...(n.kind === 'done' ? { tab: 'all' } : {}) } });
}
function onDocPointer(e) {
  if (!panelOpen.value) return;
  if (panelEl.value?.contains(e.target) || bellEl.value?.contains(e.target)) return;
  closePanel();
}
onMounted(() => document.addEventListener('pointerdown', onDocPointer));
onUnmounted(() => document.removeEventListener('pointerdown', onDocPointer));

function onFx() {
  store.toggleFx();
  toast.info(store.fxOn ? '特效已开启' : '特效已关闭（粒子与 3D 已停用）');
}
function onLogout() {
  useLogStore().write('auth', `${store.user?.name ?? ''} 退出登录`, store.user);
  store.logout();
  toast.success('已退出登录');
  router.push('/login');
}
</script>

<template>
  <header class="topbar glass-card pad-dense">
    <!-- 面包屑随路由淡切（160ms，不做位移）；后台标签页不出帧时直接替换 -->
    <Transition name="crumb" mode="out-in" :css="!docHidden">
      <span :key="crumb" class="crumb text-tertiary">{{ crumb }}</span>
    </Transition>

    <div class="actions">
      <GlobalSearch />

      <div class="fx-ctl">
        <AppIcon name="sparkles" :size="15" class="fx-icon" :class="{ on: store.fxOn }" />
        <MicroSwitch
          :model-value="store.fxOn"
          :label="store.fxOn ? '关闭特效' : '开启特效'"
          @update:model-value="onFx"
        />
      </div>

      <!-- 个性化：配色预设 / 自定义强调色 / 玻璃浓度 / 圆角 -->
      <button
        class="icon-btn"
        aria-label="个性化配色"
        title="个性化：配色预设与自定义"
        @click="themeDlg.open()"
      >
        <AppIcon name="palette" :size="17" />
      </button>
      <ThemePanel ref="themeDlg" />

      <button
        ref="bellEl"
        class="icon-btn bell"
        aria-label="通知"
        :aria-expanded="panelOpen"
        @click="togglePanel"
      >
        <AppIcon name="bell" :size="17" />
        <span v-if="unreadCount" class="dot" aria-hidden="true"></span>
      </button>
      <button class="avatar" :aria-label="`${store.user?.name} 的个人中心`" @click="router.push('/me')">
        <UserAvatar :src="myAvatar" :name="store.user?.name" :size="34" />
      </button>

      <button class="icon-btn" aria-label="退出登录" @click="onLogout">
        <AppIcon name="logout" :size="17" />
      </button>
    </div>
  </header>

  <!-- 通知面板：挂到 body，避免被顶栏的 overflow 裁切 -->
  <teleport to="body">
    <transition name="pop">
      <div
        v-if="panelOpen"
        ref="panelEl"
        class="notice-panel glass-card"
        role="dialog"
        aria-label="通知中心"
        :style="{ top: panelPos.top + 'px', right: panelPos.right + 'px' }"
      >
        <div class="np-head">
          <span class="np-title">通知中心</span>
          <span v-if="unreadCount" class="badge accent num">{{ unreadCount }} 条未读</span>
          <button v-if="unreadCount" type="button" class="np-read" @click="readAll">全部已读</button>
        </div>
        <ul class="np-list">
          <li
            v-for="a in approvalNotices"
            :key="'a' + a.id"
            class="np-item"
            role="button"
            tabindex="0"
            @click="openApproval(a)"
            @keydown.enter="openApproval(a)"
          >
            <span class="np-ic" :class="{ reject: a.status === '已驳回' }">
              <AppIcon :name="a.status === '已驳回' ? 'close' : 'checkin'" :size="14" />
            </span>
            <span class="np-main">
              <span class="np-text">你的{{ a.type }}申请{{ a.status === '已通过' ? '已通过' : '已被驳回' }}</span>
              <span class="np-sub num">{{ a.code }} · {{ a.decidedAt }}</span>
            </span>
          </li>
          <li
            v-for="n in taskNotices"
            :key="'t' + n.kind + n.task.id"
            class="np-item"
            role="button"
            tabindex="0"
            @click="openTask(n)"
            @keydown.enter="openTask(n)"
          >
            <span class="np-ic task" :class="{ done: n.kind === 'done' }">
              <AppIcon :name="n.kind === 'done' ? 'checkin' : 'tasks'" :size="14" />
            </span>
            <span class="np-main">
              <span class="np-text">
                {{ n.kind === 'assigned' ? `${n.task.publisher} 指派给你任务「${n.task.title}」` : `${n.task.assignee} 已完成任务「${n.task.title}」` }}
              </span>
              <span class="np-sub num">
                {{ n.kind === 'assigned' ? `截止 ${n.task.due}` : n.task.lastReportAt ? relativeStamp(n.task.lastReportAt) : '刚刚' }}
              </span>
            </span>
          </li>
          <li
            v-for="n in unreadNotices"
            :key="'n' + n.id"
            class="np-item"
            role="button"
            tabindex="0"
            @click="openNotice(n)"
            @keydown.enter="openNotice(n)"
          >
            <span class="np-ic notice"><AppIcon name="notice" :size="14" /></span>
            <span class="np-main">
              <span class="np-text">{{ n.title }}</span>
              <span class="np-sub">{{ n.dept }} · {{ n.time }}</span>
            </span>
          </li>
          <li v-if="!unreadCount" class="np-empty">暂无新通知</li>
        </ul>
        <button type="button" class="np-foot" @click="closePanel(); router.push('/notices')">
          查看全部公告 <AppIcon name="arrow" :size="12" />
        </button>
      </div>
    </transition>
  </teleport>
</template>

<style scoped>
.topbar {
  position: fixed;
  top: 8px;
  left: calc(var(--main-left) + 12px);
  right: var(--main-right);
  z-index: 20;
  height: var(--topbar-h);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--sp-4);
}
.crumb { font-size: var(--fs-13); }
.crumb-enter-active, .crumb-leave-active { transition: opacity 160ms var(--ease-standard); }
.crumb-enter-from, .crumb-leave-to { opacity: 0; }

.actions { display: flex; align-items: center; gap: 10px; }

.icon-btn {
  position: relative;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: var(--radius-btn);
  border: 1px solid transparent;
  background: none;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all var(--dur-micro) var(--ease-standard);
}
.icon-btn:hover {
  background: rgba(255, 255, 255, 0.07);
  color: var(--text-primary);
}
.icon-btn.on { color: var(--accent-to); }

/* 特效开关组（iOS 开关 + 图标随态点亮） */
.fx-ctl {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 6px;
}
.fx-icon { color: var(--text-tertiary); transition: color 200ms var(--ease-standard); }
.fx-icon.on { color: var(--accent-to); }

/* 铃铛微交互：悬停摇摆 + 红点脉冲（微交互参考 2：状态反馈） */
.bell :deep(svg) { transform-origin: top center; }
.bell:hover :deep(svg),
.bell:focus-visible :deep(svg) {
  animation: bell-shake 640ms var(--ease-standard);
}
@keyframes bell-shake {
  0%, 100% { transform: rotate(0); }
  18% { transform: rotate(11deg); }
  36% { transform: rotate(-9deg); }
  54% { transform: rotate(6deg); }
  72% { transform: rotate(-4deg); }
  86% { transform: rotate(2deg); }
}

.dot {
  position: absolute;
  top: 7px;
  right: 8px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--danger);
  box-shadow: 0 0 6px rgba(248, 113, 113, 0.8);
  animation: dot-pulse 2.4s var(--ease-standard) infinite;
}
@keyframes dot-pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.35); opacity: 0.75; }
}

.avatar {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: none;
  cursor: pointer;
  box-shadow: 0 2px 12px rgba(var(--accent-rgb), 0.4);
}

/* ── 通知面板 ── */
.notice-panel {
  position: fixed;
  z-index: 40;
  width: min(360px, calc(100vw - 24px));
  padding: 6px !important;
  background: rgba(15, 20, 38, 0.92);
}
.np-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.np-title { font-size: var(--fs-14); font-weight: 600; }
.np-read {
  margin-left: auto;
  padding: 0;
  border: none;
  background: none;
  color: var(--accent-to);
  font-size: var(--fs-12);
  font-family: inherit;
  cursor: pointer;
}
.np-read:hover { text-decoration: underline; }
.np-list {
  list-style: none;
  margin: 0;
  padding: 4px;
  max-height: 360px;
  overflow-y: auto;
  display: grid;
  gap: 2px;
}
.np-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 10px;
  border-radius: 10px;
  cursor: pointer;
  transition: background var(--dur-micro) var(--ease-standard);
}
.np-item:hover,
.np-item:focus-visible { background: rgba(var(--accent-rgb), 0.12); outline: none; }
.np-ic {
  flex: none;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  margin-top: 1px;
  border-radius: 8px;
  color: var(--success);
  background: rgba(52, 211, 153, 0.14);
}
.np-ic.reject { color: var(--danger); background: rgba(248, 113, 113, 0.14); }
.np-ic.notice { color: var(--accent-to); background: rgba(var(--accent-rgb), 0.16); }
.np-ic.task { color: var(--warning); background: rgba(251, 191, 36, 0.14); }
.np-ic.task.done { color: var(--accent-to); background: rgba(var(--accent-rgb), 0.16); }
.np-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.np-text {
  font-size: var(--fs-13);
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.np-sub { font-size: var(--fs-12); color: var(--text-tertiary); }
.np-empty { padding: 28px 0; text-align: center; font-size: var(--fs-13); color: var(--text-tertiary); }
.np-foot {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
  padding: 9px;
  border: none;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  background: none;
  color: var(--accent-to);
  font-size: var(--fs-12);
  font-family: inherit;
  cursor: pointer;
}
.np-foot:hover { background: rgba(var(--accent-rgb), 0.1); border-radius: 0 0 16px 16px; }

.pop-enter-active { transition: all 240ms var(--ease-spring); }
.pop-leave-active { transition: opacity 140ms var(--ease-standard), transform 140ms var(--ease-standard); }
.pop-enter-from { opacity: 0; transform: translateY(-8px) scale(0.96); }
.pop-leave-to { opacity: 0; transform: translateY(-6px); }
</style>
