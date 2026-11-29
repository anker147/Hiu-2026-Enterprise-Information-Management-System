<script setup>
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAppStore } from '../stores/app';
import { useToastStore } from '../stores/toast';
import AppIcon from './AppIcon.vue';
import MicroSwitch from './MicroSwitch.vue';

/**
 * 顶部栏（PRD §6.3）：面包屑 · 通知铃铛 · 特效开关 · 用户头像
 */
const route = useRoute();
const router = useRouter();
const store = useAppStore();
const toast = useToastStore();

const crumb = computed(() => `首页 / ${route.meta?.title ?? ''}`);
const initial = computed(() => (store.user?.name || '?').slice(0, 1));

function onBell() {
  toast.info('通知中心待接入（P1 通知轮询模块）');
}
function onFx() {
  store.toggleFx();
  toast.info(store.fxOn ? '特效已开启' : '特效已关闭（粒子与 3D 已停用）');
}
function onLogout() {
  store.logout();
  toast.success('已退出登录');
  router.push('/login');
}
</script>

<template>
  <header class="topbar glass-card pad-dense">
    <div class="crumb text-tertiary">{{ crumb }}</div>

    <div class="actions">
      <div class="search">
        <AppIcon name="search" :size="15" />
        <input class="search-input" placeholder="全局搜索（P2）" disabled aria-label="全局搜索" />
      </div>

      <div class="fx-ctl">
        <AppIcon name="sparkles" :size="15" class="fx-icon" :class="{ on: store.fxOn }" />
        <MicroSwitch
          :model-value="store.fxOn"
          :label="store.fxOn ? '关闭特效' : '开启特效'"
          @update:model-value="onFx"
        />
      </div>

      <button class="icon-btn bell" aria-label="通知" @click="onBell">
        <AppIcon name="bell" :size="17" />
        <span class="dot" aria-hidden="true"></span>
      </button>
      <button class="avatar" :aria-label="`${store.user?.name} 的个人中心`" @click="router.push('/me')">
        {{ initial }}
      </button>

      <button class="icon-btn" aria-label="退出登录" @click="onLogout">
        <AppIcon name="logout" :size="17" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  position: fixed;
  top: 8px;
  left: calc(var(--dock-w) + 24px);
  right: var(--main-pad);
  z-index: 20;
  height: var(--topbar-h);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--sp-4);
}
.crumb { font-size: var(--fs-13); }

.actions { display: flex; align-items: center; gap: 10px; }

.search {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 220px;
  height: 34px;
  padding: 0 12px;
  border-radius: var(--radius-input);
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-tertiary);
}
.search-input {
  border: none;
  background: none;
  outline: none;
  color: var(--text-primary);
  font-size: var(--fs-13);
  width: 100%;
  font-family: inherit;
}
.search-input::placeholder { color: var(--text-tertiary); }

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
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: none;
  background: var(--accent);
  color: #0B0F1E;
  font-weight: 700;
  font-size: var(--fs-14);
  cursor: pointer;
  box-shadow: 0 2px 12px rgba(var(--accent-rgb), 0.4);
}
</style>
