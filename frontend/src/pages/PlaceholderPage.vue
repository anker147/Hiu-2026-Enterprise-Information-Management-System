<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import GlassCard from '../components/GlassCard.vue';
import AppIcon from '../components/AppIcon.vue';

/**
 * 模块占位页：界面框架与导航已就位，等待 D1 API 契约冻结后逐模块替换
 */
const route = useRoute();
const title = computed(() => route.meta?.title ?? '模块');
const icon = computed(() => route.meta?.icon ?? 'sparkles');
</script>

<template>
  <div class="placeholder">
    <GlassCard class="box" tilt :delay="60">
      <div class="icon-wrap breath"><AppIcon :name="icon" :size="30" /></div>
      <h1 class="title">{{ title }}</h1>
      <p class="desc text-secondary">
        该模块的界面框架已就位，等待 D1 <code>docs/API.md</code> 契约冻结后接入真实数据。
      </p>

      <div class="skeletons" aria-hidden="true">
        <div class="skeleton line" style="width: 92%"></div>
        <div class="skeleton line" style="width: 78%"></div>
        <div class="skeleton line" style="width: 85%"></div>
        <div class="skeleton line" style="width: 60%"></div>
      </div>
    </GlassCard>
  </div>
</template>

<style scoped>
.placeholder {
  display: flex;
  justify-content: center;
  padding-top: 6vh;
}
.box {
  width: min(560px, 100%);
  text-align: center;
}
.icon-wrap {
  width: 64px;
  height: 64px;
  margin: 0 auto var(--sp-4);
  border-radius: 18px;
  display: grid;
  place-items: center;
  background: rgba(var(--accent-rgb), 0.14);
  border: 1px solid rgba(var(--accent-rgb), 0.28);
  color: var(--accent-to);
}
.title {
  margin: 0;
  font-size: var(--fs-20);
  font-weight: 600;
}
.desc {
  margin: 10px auto 0;
  max-width: 380px;
  font-size: var(--fs-14);
}
.desc code {
  padding: 1px 6px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.07);
  font-family: var(--font-mono);
  font-size: var(--fs-12);
}
.skeletons {
  margin-top: var(--sp-5);
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: center;
}
.line { height: 12px; }
</style>
