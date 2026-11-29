<script setup>
import { useRoute } from 'vue-router';
import { computed } from 'vue';
import { prefersReducedMotion } from './lib/environment';
import ParticleField from './components/ParticleField.vue';
import DockNav from './components/DockNav.vue';
import TopBar from './components/TopBar.vue';
import AppToast from './components/AppToast.vue';
import { useAppStore } from './stores/app';

const route = useRoute();
const store = useAppStore();
const blankLayout = computed(() => route.meta?.layout === 'blank');
// 帧率饥饿（探针或粒子看门狗判静态）/ reduced-motion / fx 关 → 路由直切（PRD §6.7 低帧率降级）
const pageFx = computed(() =>
  store.fxOn && store.fpsOk && store.particleMode === 'live' && !prefersReducedMotion()
);
</script>

<template>
  <div class="app-root">
    <!-- 背景层：极光光斑（CSS）+ 粒子场（canvas，可降级可关闭，PRD §6.6/§6.7） -->
    <div class="aurora" aria-hidden="true"></div>
    <ParticleField />

    <!-- 登录页为空白布局，其余页面共用 Dock + 顶栏壳（PRD §6.3） -->
    <template v-if="!blankLayout">
      <DockNav />
      <TopBar />
      <main class="app-main">
        <router-view v-slot="{ Component }">
          <transition v-if="pageFx" name="page" mode="out-in" :duration="{ enter: 340, leave: 260 }">
            <component :is="Component" :key="route.fullPath" />
          </transition>
          <component v-else :is="Component" :key="route.fullPath" />
        </router-view>
      </main>
    </template>
    <template v-else>
      <router-view v-slot="{ Component }">
        <transition v-if="pageFx" name="page" mode="out-in" :duration="{ enter: 340, leave: 260 }">
          <component :is="Component" :key="route.fullPath" />
        </transition>
        <component v-else :is="Component" :key="route.fullPath" />
      </router-view>
    </template>

    <AppToast />
  </div>
</template>

<style scoped>
.app-root {
  min-height: 100vh;
  position: relative;
}
.app-main {
  position: relative;
  z-index: 1;
  margin-left: calc(var(--dock-w) + 12px);
  padding: calc(var(--topbar-h) + 8px) var(--main-pad) var(--main-pad);
  max-width: 1440px;
}
</style>
