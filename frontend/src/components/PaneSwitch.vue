<script setup>
import { ref, computed, watch } from 'vue';
import { useDocHidden } from '../lib/environment';

/**
 * 页内切换（页签 / 分段器 / 侧栏导航 / 视图切换的统一过渡，PRD §6.5 液态动效的页内档）
 * 新面板沿切换轴从「行进方向」弹入（线性位移 + spring 回弹），旧面板反向滑出；
 * 位移与分段器滑块同时长、同曲线（480ms / --ease-spring），滑块与内容同步。
 * - 只补间 transform / opacity（PRD §6.6 红线）；离场面板脱离文档流，容器高度即时等于新面板，不补间 height
 * - 用法：<PaneSwitch :active="tab" :order="['mine', 'all']"><div :key="tab">…</div></PaneSwitch>
 *   order：页签键的顺序，用来判定方向（切到靠后 / 靠下的页签 → 从右 / 从下弹入）
 *   每个面板须是带 key 的单个根元素；片段内容包一层 .pane-stack（gap 复刻所在页面的卡片间距）
 * - fill：宿主是纵向 flex 且面板需要撑满剩余高度时开启（如考勤概览卡）
 * - 关特效 / reduced-motion 时由 motion.css 降级为 ≤160ms 淡入淡出
 */
const props = defineProps({
  active: { type: [String, Number], required: true },
  order: { type: Array, default: null },
  axis: { type: String, default: 'x' }, // 'x' | 'y'
  distance: { type: Number, default: 28 },
  gap: { type: String, default: '0px' },
  fill: { type: Boolean, default: false },
});

const dir = ref(1);
watch(
  () => props.active,
  (to, from) => {
    const ti = props.order ? props.order.indexOf(to) : -1;
    const fi = props.order ? props.order.indexOf(from) : -1;
    dir.value = ti >= 0 && fi >= 0 && ti < fi ? -1 : 1;
  },
);
const style = computed(() => ({
  '--pane-dx': props.axis === 'y' ? '0px' : `${dir.value * props.distance}px`,
  '--pane-dy': props.axis === 'y' ? `${dir.value * props.distance}px` : '0px',
  '--pane-gap': props.gap,
}));
// 后台标签页不出帧：跳过过渡，面板同步切换
const docHidden = useDocHidden();
</script>

<template>
  <div class="pane-switch" :class="{ 'pane-fill': fill }" :style="style">
    <Transition name="pane" :css="!docHidden">
      <slot />
    </Transition>
  </div>
</template>
