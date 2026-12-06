<script setup>
/**
 * 骨架屏占位（PRD §6.4：所有列表 / 统计卡加载态，微光扫过）。
 * 用玻璃卡 + 若干微光条占住与真实内容相同的位置，避免数据到达时布局跳动。
 */
defineProps({
  lines: { type: Number, default: 2 }, // 标题条之外的正文条数
  height: { type: String, default: '' }, // 最小高度，如 '116px'
  label: { type: String, default: '加载中' },
});
</script>

<template>
  <div class="skel glass-card pad" :style="{ minHeight: height }" role="status" :aria-label="label">
    <span class="skeleton sk-title"></span>
    <span v-for="i in lines" :key="i" class="skeleton sk-line" :class="{ short: i === lines && lines > 1 }"></span>
  </div>
</template>

<style scoped>
.skel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  pointer-events: none;
}
.sk-title { height: 18px; width: 38%; border-radius: 6px; }
.sk-line { height: 12px; width: 82%; border-radius: 6px; }
.sk-line.short { width: 56%; }
</style>
