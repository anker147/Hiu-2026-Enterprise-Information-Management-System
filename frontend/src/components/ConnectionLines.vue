<script setup>
import { ref, onMounted, onUnmounted } from 'vue';
import { useAppStore } from '../stores/app';
import { prefersReducedMotion } from '../lib/environment';

/**
 * 关联线仪表盘层（参考 3：Control AI 式节点图谱）
 * - 在父容器内按 [data-node] 锚点绘制贝塞尔连线
 * - 双层描边：底层虚线缓流 + 上层"数据脉冲"快闪（线条随关联脉动）
 * - 端点呼吸光点；fx 关 / reduced-motion 时整层隐藏（装饰件，PRD §6.7）
 */
const props = defineProps({
  edges: { type: Array, required: true }, // [[fromNodeId, toNodeId], ...]
});

const store = useAppStore();
const host = ref(null); // (保留声明备用)
const svgEl = ref(null);
const paths = ref([]);

let ro = null;
let recalcTimer = 0;

function recompute() {
  const parent = svgEl.value?.parentElement;
  const svg = svgEl.value;
  if (!parent || !svg) return;
  const pb = parent.getBoundingClientRect();
  if (pb.width < 10) return;
  svg.setAttribute('viewBox', `0 0 ${Math.round(pb.width)} ${Math.round(pb.height)}`);

  const list = [];
  for (const [from, to] of props.edges) {
    const fe = parent.querySelector(`[data-node="${from}"]`);
    const te = parent.querySelector(`[data-node="${to}"]`);
    if (!fe || !te) continue;
    const fb = fe.getBoundingClientRect();
    const tb = te.getBoundingClientRect();
    const x1 = fb.right - pb.left;
    const y1 = fb.top + fb.height / 2 - pb.top;
    const x2 = tb.left - pb.left;
    const y2 = tb.top + tb.height / 2 - pb.top;
    const mx = (x1 + x2) / 2;
    list.push({
      id: `${from}>${to}`,
      d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${mx.toFixed(1)} ${y1.toFixed(1)}, ${mx.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      x1, y1, x2, y2,
    });
  }
  paths.value = list;
}

onMounted(() => {
  requestAnimationFrame(recompute);
  // 入场动画（上浮 + 交错）结束后校准一次最终位置
  recalcTimer = setTimeout(recompute, 1200);
  const parent = svgEl.value?.parentElement;
  if (parent) {
    ro = new ResizeObserver(() => recompute());
    ro.observe(parent);
  }
});
onUnmounted(() => {
  ro?.disconnect();
  clearTimeout(recalcTimer);
});
</script>

<template>
  <svg
    v-if="store.fxOn && !prefersReducedMotion()"
    ref="svgEl"
    class="conn-svg"
    aria-hidden="true"
  >
    <g v-for="p in paths" :key="p.id">
      <!-- 底层：低频虚线缓流 -->
      <path class="conn-base" :d="p.d" />
      <!-- 上层：数据脉冲快闪（关联度脉动） -->
      <path class="conn-pulse" :d="p.d" />
      <!-- 端点呼吸光点 -->
      <circle class="conn-dot" :cx="p.x1" :cy="p.y1" r="2.5" />
      <circle class="conn-dot" :cx="p.x2" :cy="p.y2" r="2.5" />
    </g>
  </svg>
</template>

<style scoped>
.conn-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 0;
  pointer-events: none;
}
.conn-base {
  fill: none;
  stroke: rgba(var(--accent-line), 0.34);
  stroke-width: 1.5;
  stroke-dasharray: 6 10;
  animation: conn-flow 2.8s linear infinite;
}
@keyframes conn-flow {
  to { stroke-dashoffset: -16; }
}
.conn-pulse {
  fill: none;
  stroke: rgba(var(--accent-line-hi), 0.9);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-dasharray: 4 26;
  opacity: 0.75;
  filter: drop-shadow(0 0 4px rgba(var(--accent-rgb), 0.9));
  animation: conn-pulse 3.6s linear infinite;
}
@keyframes conn-pulse {
  to { stroke-dashoffset: -60; }
}
.conn-dot {
  fill: rgba(var(--accent-line-hi), 0.55);
  animation: dot-breath 3.6s ease-in-out infinite;
}
@keyframes dot-breath {
  0%, 100% { opacity: 0.25; }
  50% { opacity: 0.95; }
}
@media (prefers-reduced-motion: reduce) {
  .conn-base, .conn-pulse, .conn-dot { animation: none; }
}
</style>
