<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';

/**
 * 玻璃分段器（微交互参考 2：切换类微交互）
 * 页签切换的统一控件：滑块 spring 滑动 + 语义角标
 * 滑块只补间 transform（translateX + scaleX），不补间宽高与偏移（PRD §6.6 红线）
 */
const props = defineProps({
  tabs: { type: Array, required: true }, // [{ key, label, badge? }]
  modelValue: { type: [String, Number], required: true },
});
const emit = defineEmits(['update:modelValue']);

const BASE = 100; // 滑块基准宽度（px）：实际宽度 = BASE × scaleX

const rootEl = ref(null);
const thumb = ref({ x: 0, sx: 1, on: false });
const snap = ref(true); // 首次定位 / 容器尺寸变化时直接落位，不做补间
let snapRaf = 0;
let ro = null;

/** 内容签名：键、文案、角标变化时才重新量取，父组件重渲染（内联数组）不触发 */
const signature = computed(() =>
  props.tabs.map((t) => `${t.key}\u0000${t.label}\u0000${t.badge ?? ''}`).join('\u0001'),
);

const thumbStyle = computed(() => ({
  '--sx': thumb.value.sx,
  transform: `translateX(${thumb.value.x}px) scaleX(${thumb.value.sx})`,
  opacity: thumb.value.on ? 1 : 0,
}));

function measure() {
  const active = rootEl.value?.querySelector('.seg-item.active');
  // 宽度为 0：所处容器尚未显示（如未打开的弹窗），待可见后由 ResizeObserver 再量
  if (!active || !active.offsetWidth) {
    thumb.value = { ...thumb.value, on: false };
    return;
  }
  thumb.value = { x: active.offsetLeft, sx: active.offsetWidth / BASE, on: true };
}

function place() {
  snap.value = true;
  measure();
  cancelAnimationFrame(snapRaf);
  snapRaf = requestAnimationFrame(() => {
    snapRaf = 0;
    snap.value = false;
  });
}

watch(signature, () => nextTick(measure));
watch(() => props.modelValue, () => nextTick(measure));

onMounted(() => {
  measure();
  ro = new ResizeObserver(() => place());
  ro.observe(rootEl.value);
});
onUnmounted(() => {
  ro?.disconnect();
  cancelAnimationFrame(snapRaf);
});
</script>

<template>
  <div ref="rootEl" class="seg glass-card pad-dense" role="tablist">
    <span class="seg-thumb" :class="{ snap }" :style="thumbStyle" aria-hidden="true"></span>
    <template v-for="t in tabs" :key="t.key">
      <button
        class="seg-item"
        :class="{ active: modelValue === t.key }"
        role="tab"
        :aria-selected="modelValue === t.key"
        @click="emit('update:modelValue', t.key)"
      >
        {{ t.label }}
        <span v-if="t.badge != null && t.badge !== ''" class="seg-badge num">{{ t.badge }}</span>
      </button>
    </template>
  </div>
</template>

<style scoped>
.seg {
  position: relative;
  display: inline-flex;
  width: fit-content; /* 作为纵向 flex 的直接子元素时不被拉伸到整行 */
  max-width: 100%;
  gap: 4px;
  padding: 4px !important;
  border-radius: var(--radius-btn);
}
.seg-thumb {
  position: absolute;
  top: 4px;
  left: 0;
  z-index: 0;
  width: 100px; /* 基准宽度，仅用于 scaleX 换算 */
  height: calc(100% - 8px);
  border-radius: calc(9px / var(--sx, 1)) / 9px; /* 抵消 scaleX 造成的圆角变形 */
  background: rgba(var(--accent-rgb), 0.16);
  box-shadow: inset 0 0 0 1px rgba(var(--accent-rgb), 0.3);
  transform-origin: left center;
  transition:
    transform 480ms var(--ease-spring),
    opacity var(--dur-micro) var(--ease-standard);
  pointer-events: none;
}
.seg-thumb.snap { transition: none; }
.seg-item {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 16px;
  border: none;
  border-radius: 9px;
  background: none;
  color: var(--text-secondary);
  font-size: var(--fs-13);
  font-family: inherit;
  white-space: nowrap;
  cursor: pointer;
  transition:
    color var(--dur-micro) var(--ease-standard),
    background-color var(--dur-micro) var(--ease-standard);
}
.seg-item:not(.active):hover {
  color: var(--text-primary);
  background: rgba(255, 255, 255, 0.05);
}
.seg-item.active { color: var(--text-primary); }
.seg-badge {
  padding: 0 6px;
  border-radius: 7px;
  background: rgba(var(--accent-rgb), 0.22);
  color: var(--accent-to);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.5;
}
</style>
