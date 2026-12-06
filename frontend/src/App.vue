<script setup>
import { useRoute, useRouter } from 'vue-router';
import { computed, onMounted, onBeforeUnmount } from 'vue';
import { prefersReducedMotion, useDocHidden } from './lib/environment';
import ParticleField from './components/ParticleField.vue';
import DockNav from './components/DockNav.vue';
import TopBar from './components/TopBar.vue';
import AppToast from './components/AppToast.vue';
import ForceChangePasswordDialog from './components/ForceChangePasswordDialog.vue';
import { useAppStore } from './stores/app';

const route = useRoute();
const router = useRouter();
const store = useAppStore();
// 会话对账：路由切换时由守卫检查；停留在页面时每 30s 检查一次，过期即回登录页并提示（PRD §4.1）
let sessionTimer = 0;
onMounted(() => {
  sessionTimer = setInterval(() => {
    store.ensureSession();
    if (!store.isLoggedIn && route.name !== 'login') router.replace({ name: 'login' });
  }, 30 * 1000);
});
onBeforeUnmount(() => clearInterval(sessionTimer));
const blankLayout = computed(() => route.meta?.layout === 'blank');
// 帧率饥饿（探针或粒子看门狗判静态）/ reduced-motion / fx 关 → 路由切到轻量档：仅 ≤160ms 淡入淡出（PRD §6.7 低帧率降级）
const pageFx = computed(() =>
  store.fxOn && store.fpsOk && store.particleMode === 'live' && !prefersReducedMotion()
);
// 轻量档的显式时长：与 motion.css 的 .page-lite-* 保持一致（Vue 等到这个时长再收尾）
const PAGE_LITE = { enter: 140, leave: 80 };
// 后台标签页不出帧：跳过过渡，路由同步切换（css=false 时 Vue 不等待动画帧）
const docHidden = useDocHidden();
// 路由切换后新页面从顶部开始：out-in 在同一次提交里移除旧页、插入新页，浏览器不会自己归零，
// 否则从一个滚到底的页面切走，新页面会停在同样的滚动位置（标题被顶栏遮住）。
// 放在新页入场前（此时它还是透明的），旧页原地淡出，看不到跳动。
const resetScroll = () => window.scrollTo(0, 0);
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
          <transition
            :name="pageFx ? 'page' : 'page-lite'"
            :css="!docHidden"
            mode="out-in"
            :duration="pageFx ? { enter: 340, leave: 260 } : PAGE_LITE"
            @before-enter="resetScroll"
          >
            <component :is="Component" :key="route.fullPath" />
          </transition>
        </router-view>
      </main>
    </template>
    <template v-else>
      <router-view v-slot="{ Component }">
        <transition
          :name="pageFx ? 'page' : 'page-lite'"
          :css="!docHidden"
          mode="out-in"
          :duration="pageFx ? { enter: 340, leave: 260 } : PAGE_LITE"
        >
          <component :is="Component" :key="route.fullPath" />
        </transition>
      </router-view>
    </template>

    <AppToast />

    <!-- 首次登录强制改密：登录态带 mustChangePwd 时弹出，完成前不可关闭（PRD §4.1） -->
    <ForceChangePasswordDialog v-if="!blankLayout" />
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
  margin-left: var(--main-left);
  margin-right: var(--main-inset-right);
  padding: calc(var(--topbar-h) + 8px) var(--main-pad) var(--main-pad);
}
</style>
