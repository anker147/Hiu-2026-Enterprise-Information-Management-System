<script setup>
import { computed } from 'vue';

/**
 * 用户头像（PRD §4.11：头像贯穿顶栏、名片卡、员工列表）。
 * 有头像显示图片；没有则显示姓名首字的渐变圆（与原占位一致）。
 */
const props = defineProps({
  src: { type: String, default: '' },
  name: { type: String, default: '' },
  size: { type: Number, default: 30 },
});

const PALETTE = [
  ['#5B8CFF', '#38BDF8'], ['#8B5CF6', '#6366F1'], ['#2DD4BF', '#38BDF8'],
  ['#F472B6', '#8B5CF6'], ['#60A5FA', '#93C5FD'], ['#22D3EE', '#5EEAD4'],
];
const style = computed(() => {
  const key = [...(props.name || '?')].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length;
  const [c1, c2] = PALETTE[key];
  return {
    width: `${props.size}px`,
    height: `${props.size}px`,
    fontSize: `${Math.max(11, Math.round(props.size * 0.42))}px`,
    '--c1': c1,
    '--c2': c2,
  };
});
</script>

<template>
  <span class="u-avatar" :style="style" aria-hidden="true">
    <img v-if="src" :src="src" alt="" />
    <template v-else>{{ (name || '?').slice(0, 1) }}</template>
  </span>
</template>

<style scoped>
.u-avatar {
  flex: none;
  display: inline-grid;
  place-items: center;
  overflow: hidden;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--c1, #5B8CFF), var(--c2, #38BDF8));
  color: #fff;
  font-weight: 600;
  line-height: 1;
  user-select: none;
}
.u-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
</style>
