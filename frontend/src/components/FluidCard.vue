<script setup>
import { ref, onMounted, onUnmounted, computed, watch, watchEffect } from 'vue';
import { createFluidCard, webglAvailable } from '../lib/fluid/engine';
import { useAppStore } from '../stores/app';
import { prefersReducedMotion } from '../lib/environment';

/**
 * 流体玻璃卡片 —— 按 fluidglass-ui skill 的 Canonical Material Core 逐层对齐：
 * 1. 透明 WebGL Canvas（alpha:true / premultipliedAlpha:false / clearColor 0,0,0,0）
 * 2. 画布调色：saturate(1.10) contrast(1.04) blur(1.8px) scale(1.035) opacity(.96)
 * 3. ::before 左侧内容保护遮罩（3 档）+ 顶部辉光 + 底部压暗
 * 4. ::after 边缘高光（内阴影）+ 右侧色彩渗透
 * 5. soft-light 双色细颗粒噪点
 * 6. 无 WebGL / fx 关 → 四层径向渐变 + 9s 漂移动画兜底
 * 参数基线取自 canonical 出厂值：intensity≈1.0、speed 0.76–0.92、surface 0.08
 */
const props = defineProps({
  colorA: { type: String, default: '#4C8DFF' },
  colorB: { type: String, default: '#38BDF8' },
  colorC: { type: String, default: '#0A4A8F' },
  /** canonical 四变体轮换：{ speed, intensity, pointer, seed }，index 决定取哪档 */
  variant: { type: Number, default: 0 },
});

const VARIANTS = [
  { speed: 0.92, intensity: 1.02, pointer: 0.82, seed: 1.7 },
  { speed: 0.84, intensity: 1.08, pointer: 0.8, seed: 4.9 },
  { speed: 0.76, intensity: 0.98, pointer: 0.72, seed: 8.4 },
  { speed: 0.88, intensity: 1.05, pointer: 0.86, seed: 12.1 },
];

const store = useAppStore();
const root = ref(null);
const canvas = ref(null);
const cssFallback = ref(false);
let renderer = null;
let unbind = null;

const fx = computed(() => store.fxOn && !prefersReducedMotion());
const variant = computed(() => VARIANTS[Math.abs(props.variant) % VARIANTS.length]);

onMounted(() => {
  watchEffect(() => {
    if (!root.value) return;
    const wantWebGL = fx.value && webglAvailable();
    if (wantWebGL && !renderer && canvas.value) {
      renderer = createFluidCard(canvas.value, {
        colorA: props.colorA,
        colorB: props.colorB,
        colorC: props.colorC,
        seed: variant.value.seed,
        speed: variant.value.speed,
        intensity: variant.value.intensity,
        pointer: variant.value.pointer,
        surfaceOpacity: 0.08,
      });
      if (renderer) {
        renderer.setQuality('balanced');
        unbind = renderer.bindPointer(root.value);
      }
    } else if (!wantWebGL && renderer) {
      renderer.destroy();
      renderer = null;
      unbind?.();
      unbind = null;
    }
    cssFallback.value = !(wantWebGL && renderer);
  });
});

// 配色 prop 变化（系统调色板切换）：渲染器原地换色；CSS 兜底走模板里的 --fa/--fb/--fc 自动跟随
watch(
  () => [props.colorA, props.colorB, props.colorC],
  ([colorA, colorB, colorC]) => renderer?.setColors({ colorA, colorB, colorC }),
);

onUnmounted(() => {
  renderer?.destroy();
  renderer = null;
  unbind?.();
});
</script>

<template>
  <div ref="root" class="fluid-card">
    <!-- v-show 而非 v-if：保证 canvas 元素恒定，渲染器绑定不因降级切换而错位 -->
    <canvas v-show="fx && !cssFallback" ref="canvas" class="fluid-canvas" aria-hidden="true"></canvas>
    <div
      v-show="!(fx && !cssFallback)"
      class="fluid-fallback"
      :style="{ '--fa': colorA, '--fb': colorB, '--fc': colorC }"
      aria-hidden="true"
    ></div>

    <!-- 左侧内容保护遮罩 + 顶辉光/底压暗（canonical ::before） -->
    <div class="fluid-shade" aria-hidden="true"></div>
    <!-- soft-light 双色噪点（canonical .fg-noise） -->
    <div class="fluid-noise" aria-hidden="true"></div>
    <!-- 边缘高光 + 右侧色彩渗透（canonical ::after） -->
    <div class="fluid-edge" :style="{ '--fb': colorB }" aria-hidden="true"></div>

    <div class="fluid-content">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.fluid-card {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  min-height: 144px;
  border-radius: var(--radius-card);
  border: 1px solid rgba(168, 203, 255, 0.17);
  background-color: rgba(255, 255, 255, 0.08);
  -webkit-backdrop-filter: blur(16px) saturate(118%);
  backdrop-filter: blur(16px) saturate(118%);
  box-shadow:
    0 16px 34px rgba(0, 0, 0, 0.28),
    0 2px 8px rgba(0, 0, 0, 0.16),
    inset 0 1px 0 rgba(226, 240, 255, 0.1),
    inset 0 -1px 0 rgba(0, 0, 0, 0.24);
  transition:
    transform 280ms cubic-bezier(0.2, 0.8, 0.2, 1),
    box-shadow 280ms var(--ease-standard),
    border-color 280ms var(--ease-standard);
}
.fluid-card:hover {
  transform: translateY(-3px);
  border-color: rgba(126, 200, 255, 0.4);
  box-shadow:
    0 23px 42px rgba(0, 0, 0, 0.36),
    0 3px 9px rgba(0, 0, 0, 0.18),
    inset 0 1px 0 rgba(226, 240, 255, 0.15),
    0 0 32px rgba(var(--accent-rgb), 0.1);
}

/* —— 流体画布：canonical 调色三件套（saturate/contrast/blur + 轻微放大盖边） —— */
.fluid-canvas {
  position: absolute;
  inset: 0;
  z-index: 0;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  pointer-events: none;
  display: block;
  opacity: 0.96;
  transform: scale(1.035);
  filter: saturate(1.1) contrast(1.04) blur(1.8px);
}
.fluid-fallback {
  position: absolute;
  inset: 0;
  z-index: 0;
  border-radius: inherit;
  pointer-events: none;
  background:
    radial-gradient(ellipse at 82% 18%, color-mix(in srgb, var(--fa), transparent 10%) 0 8%, transparent 42%),
    radial-gradient(ellipse at 62% 88%, color-mix(in srgb, var(--fb), transparent 18%) 0 13%, transparent 52%),
    radial-gradient(ellipse at 98% 58%, color-mix(in srgb, var(--fc), transparent 8%) 0 10%, transparent 48%),
    radial-gradient(ellipse at 48% 45%, color-mix(in srgb, var(--fb), 12%, transparent), transparent 58%);
  background-size: 130% 145%, 150% 155%, 135% 150%, 115% 125%;
  animation: fluid-fallback-drift 9s ease-in-out infinite alternate;
}
@keyframes fluid-fallback-drift {
  0%   { background-position: 100% 0, 70% 100%, 100% 50%, 35% 40%; filter: saturate(1) blur(0); }
  50%  { background-position: 78% 20%, 92% 72%, 70% 34%, 56% 60%; filter: saturate(1.14) blur(0.35px); }
  100% { background-position: 100% 30%, 58% 84%, 94% 70%, 42% 48%; filter: saturate(1.04) blur(0); }
}

/* —— ::before 左侧内容保护 + 顶辉光/底压暗 —— */
.fluid-shade {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background:
    linear-gradient(90deg,
      rgba(7, 11, 24, 0.45) 0%,
      rgba(8, 13, 28, 0.32) 28%,
      rgba(8, 13, 28, 0.15) 50%,
      transparent 76%),
    linear-gradient(180deg, rgba(212, 236, 255, 0.05) 0%, transparent 34%, rgba(0, 0, 0, 0.1) 100%);
}

/* —— soft-light 双色噪点 —— */
.fluid-noise {
  position: absolute;
  inset: 0;
  z-index: 2;
  border-radius: inherit;
  pointer-events: none;
  opacity: 0.075;
  mix-blend-mode: soft-light;
  background-image:
    radial-gradient(circle at 20% 30%, rgba(224, 240, 255, 0.7) 0 0.42px, transparent 0.78px),
    radial-gradient(circle at 70% 65%, rgba(6, 16, 40, 0.78) 0 0.4px, transparent 0.75px);
  background-size: 4px 4px, 5px 5px;
}

/* —— 边缘高光 + 右侧色彩渗透 —— */
.fluid-edge {
  position: absolute;
  inset: 1px;
  z-index: 4;
  border-radius: inherit;
  pointer-events: none;
  box-shadow:
    inset 0 1px 1px rgba(255, 255, 255, 0.13),
    inset 0 -1px 2px rgba(0, 0, 0, 0.26),
    inset -22px 0 34px color-mix(in srgb, var(--fb), transparent 88%);
}

.fluid-content {
  position: relative;
  z-index: 3;
  height: 100%;
  padding: 16px 18px 14px 20px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  color: var(--text-primary);
  text-shadow: 0 1px 10px rgba(0, 0, 0, 0.34);
}
</style>
