<script setup>
import GlassButton from './GlassButton.vue';
import AppIcon from './AppIcon.vue';

/**
 * 接口失败占位（PRD §4.2 验收：任一接口失败时该卡显示骨架屏与重试按钮，不白屏）。
 * 加载中请用 SkeletonBlock；本组件只负责失败态与「重试」。
 */
defineProps({
  title: { type: String, default: '数据加载失败' },
  hint: { type: String, default: '接口暂时不可用，请稍后重试' },
});
const emit = defineEmits(['retry']);
</script>

<template>
  <div class="err-card glass-card pad" role="alert">
    <span class="err-icon" aria-hidden="true"><AppIcon name="close" :size="18" /></span>
    <p class="err-title">{{ title }}</p>
    <p class="err-hint">{{ hint }}</p>
    <GlassButton variant="primary" class="err-btn" @click="emit('retry')">
      <AppIcon name="refresh" :size="14" /> 重试
    </GlassButton>
  </div>
</template>

<style scoped>
.err-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 100%;
  text-align: center;
}
.err-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  margin-bottom: 4px;
  border-radius: 12px;
  color: var(--danger);
  background: rgba(248, 113, 113, 0.14);
  border: 1px solid rgba(248, 113, 113, 0.28);
}
.err-title {
  margin: 0;
  font-size: var(--fs-14);
  font-weight: 600;
  color: var(--text-secondary);
}
.err-hint {
  margin: 0;
  font-size: var(--fs-12);
  color: var(--text-tertiary);
}
.err-btn { margin-top: 8px; min-width: 0; padding: 6px 16px; font-size: var(--fs-13); }
</style>
