<script setup>
import { ref, onMounted, onUnmounted, watch, watchEffect } from 'vue';
import { createParticleField } from '../lib/particles';
import { activeTheme, rgbTriplet } from '../lib/theme';
import { useAppStore } from '../stores/app';
import { useToastStore } from '../stores/toast';

const canvas = ref(null);
const engine = ref(null); // ref 保证 watchEffect 追踪引擎创建时机
const store = useAppStore();
const toast = useToastStore();

onMounted(() => {
  engine.value = createParticleField(canvas.value, {
    // 帧率红线触发（PRD §6.7：均值 < 45fps 持续 3s → 切静态星空）
    onDegrade() {
      if (store.fxOn && store.particleMode === 'live') {
        store.setParticleMode('static');
        toast.info('已为你切换到静态星空，保证流畅体验');
      }
    },
  });
});

// 特效开关与降级链同步到引擎（fxOn / particleMode 任一变化即生效）
watchEffect(() => {
  const f = engine.value;
  if (!f) return;
  if (!store.fxOn) f.setMode('off');
  else f.setMode(store.particleMode);
});

// 系统调色板：粒子三色跟随极光光斑
watch(
  () => activeTheme.aurora,
  (aurora) => engine.value?.setPalette(aurora.map(rgbTriplet)),
);

onUnmounted(() => engine.value?.destroy());
</script>

<template>
  <canvas ref="canvas" class="particle-field" aria-hidden="true"></canvas>
</template>

<style scoped>
.particle-field {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
}
</style>
