<script setup>
import { computed } from 'vue';
import { useAppStore } from '../stores/app';
import { prefersReducedMotion } from '../lib/environment';

/**
 * 玻璃卡片（PRD §6.4）：玻璃配方 + hover 浮起 + 3D tilt（v-tilt）+ 入场交错
 * - `tilt`：开启 3D 倾斜（默认 false，仪表盘统计卡等开）
 * - `dense`：紧凑内边距
 * - `delay`：入场动画延迟（ms），用于 bento 网格交错（PRD §6.5 #2 每卡错峰 30ms）
 */
const props = defineProps({
  tilt: { type: Boolean, default: false },
  dense: { type: Boolean, default: false },
  hoverable: { type: Boolean, default: true },
  delay: { type: Number, default: 0 },
});

const store = useAppStore();
const fx = computed(() => store.fxOn && !prefersReducedMotion());
const style = computed(() => (fx.value && props.delay ? { animationDelay: `${props.delay}ms` } : null));
</script>

<template>
  <div
    class="glass-card"
    :class="[dense ? 'pad-dense' : 'pad', { hoverable, enter: fx }]"
    :style="style"
    v-tilt="fx && tilt"
  >
    <slot />
  </div>
</template>
