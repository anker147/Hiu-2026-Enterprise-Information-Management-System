<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { NAV_ITEMS } from '../router';
import { useAppStore } from '../stores/app';
import { can } from '../lib/permissions';
import AppIcon from './AppIcon.vue';

/**
 * 侧边 Dock（PRD §6.3）：仿 iOS 悬浮玻璃 Dock + 弹性滑动指示条（PRD §6.5 #5）
 */
const route = useRoute();
const router = useRouter();
const store = useAppStore();

const items = NAV_ITEMS;
const listEl = ref(null);
// 指示条位移只补间 transform（top 固定），不补间 top / height（PRD §6.6 红线）
const indicator = ref({ y: 0, height: 32, opacity: 0 });

// 入口按权限点裁剪（展示裁剪；服务端强校验，PRD §3.2）：如人员页对 dev / teacher 隐藏、系统管理仅 admin
const visibleItems = computed(() => items.filter((n) => !n.perm || can(store.user?.role, n.perm)));

// 指示条按可见项的实际下标定位，隐藏入口后不错位
watch(visibleItems, () => nextTick(moveIndicator));

function moveIndicator() {
  const idx = visibleItems.value.findIndex((n) => n.path === route.path);
  if (idx < 0 || !listEl.value) {
    indicator.value = { ...indicator.value, opacity: 0 };
    return;
  }
  const el = listEl.value.querySelectorAll('.dock-item')[idx];
  if (!el) return;
  indicator.value = { y: el.offsetTop, height: el.clientHeight - 12, opacity: 1 };
}

watch(() => route.path, () => nextTick(moveIndicator));
onMounted(() => {
  nextTick(moveIndicator);
  window.addEventListener('resize', moveIndicator);
});
onUnmounted(() => window.removeEventListener('resize', moveIndicator));
</script>

<template>
  <nav class="dock glass-card pad-dense" aria-label="主导航">
    <div ref="listEl" class="dock-list">
      <span
        class="dock-indicator"
        :style="{
          transform: `translateY(${indicator.y}px)`,
          height: indicator.height + 'px',
          opacity: indicator.opacity,
        }"
        aria-hidden="true"
      ></span>
      <router-link
        v-for="n in visibleItems"
        :key="n.path"
        :to="n.path"
        class="dock-item"
        :class="{ active: route.path === n.path }"
        :aria-label="n.title"
      >
        <AppIcon :name="n.icon" :size="19" />
        <span class="dock-tip">{{ n.title }}</span>
      </router-link>
    </div>
  </nav>
</template>

<style scoped>
.dock {
  position: fixed;
  left: 12px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 20;
  padding: var(--sp-2);
  width: var(--dock-w);
}
.dock-list {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dock-indicator {
  position: absolute;
  top: 6px; /* 与 .dock-item 的上下留白（6px）对齐，纵向位移交给 transform */
  left: 0;
  width: 100%;
  border-radius: 14px;
  background: rgba(var(--accent-rgb), 0.16);
  border: 1px solid rgba(var(--accent-rgb), 0.28);
  transition:
    transform 480ms var(--ease-spring),
    opacity 240ms var(--ease-standard);
  pointer-events: none;
}
.dock-item {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  height: 44px;
  border-radius: 12px;
  color: var(--text-tertiary);
  transition: color var(--dur-micro) var(--ease-standard), background var(--dur-micro) var(--ease-standard);
}
.dock-item:hover {
  color: var(--text-secondary);
  background: rgba(255, 255, 255, 0.06);
}
.dock-item.active { color: var(--accent-to); }

/* 悬浮提示 */
.dock-tip {
  position: absolute;
  left: calc(100% + 12px);
  padding: 4px 12px;
  border-radius: var(--radius-btn);
  background: rgba(20, 26, 50, 0.92);
  border: 1px solid var(--glass-border);
  color: var(--text-primary);
  font-size: var(--fs-12);
  white-space: nowrap;
  opacity: 0;
  transform: translateX(-4px);
  transition: all var(--dur-micro) var(--ease-standard);
  pointer-events: none;
}
.dock-item:hover .dock-tip { opacity: 1; transform: translateX(0); }
</style>
