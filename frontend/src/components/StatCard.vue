<script setup>
import { computed, toRef } from 'vue';
import FluidCard from './FluidCard.vue';
import { useCountUp } from '../lib/countup';

/**
 * 统计卡：FluidCard 底座 + canonical 内容层级
 * eyebrow（小字标签）→ 标题 → 38px 大数字（count-up）→ 变化行
 */
const props = defineProps({
  eyebrow: { type: String, default: '' },
  label: { type: String, required: true },
  value: { type: Number, required: true },
  hint: { type: String, default: '' },
  trend: { type: String, default: '' }, // 'up' | 'down' | ''，影响变化行颜色
  colorA: String,
  colorB: String,
  colorC: String,
  variant: { type: Number, default: 0 },
});

const shown = useCountUp(toRef(props, 'value'));
const trendSign = computed(() => (props.trend === 'up' ? '↑' : props.trend === 'down' ? '↓' : '·'));
// eyebrow 形如「ORG / 组织」：拆成代码 + 中文两段，窄卡里只留代码（见下方容器查询）
const eyebrowParts = computed(() => {
  const [code, cn] = (props.eyebrow || props.label).split(' / ');
  return { code, cn: cn || '' };
});
</script>

<template>
  <FluidCard :color-a="colorA" :color-b="colorB" :color-c="colorC" :variant="variant">
    <div class="stat">
      <div class="stat-head">
        <p class="eyebrow"><span class="eyebrow-code">{{ eyebrowParts.code }}</span><span v-if="eyebrowParts.cn" class="eyebrow-cn"> / {{ eyebrowParts.cn }}</span></p>
        <h2 class="title">{{ label }}</h2>
      </div>
      <div class="value-row">
        <span class="value num">{{ shown }}</span>
      </div>
      <p class="change" :class="trend">
        <span v-if="trend" class="trend-arrow" aria-hidden="true">{{ trendSign }}</span>
        <span class="change-text text-tertiary">{{ hint }}</span>
      </p>
    </div>
  </FluidCard>
</template>

<style scoped>
/* 三组（头部 / 大数字 / 变化行）上下分布：卡片只有 112px 时与紧凑排布一致，
   卡片随条带变高时（大屏）多余的高度分给组间，不会全堆在底部 */
.stat {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  justify-content: space-between;
  width: 100%; /* 下方开了 inline-size 容器查询，内容区的宽度不能再由内容撑出，必须显式占满 */
  min-height: 112px;
  container-type: inline-size; /* 窄卡判定用：按内容区实际宽度决定 eyebrow 是否显示中文段 */
}
.stat-head { flex: none; }
/* 内容区不足 120px 宽（工作台条带里的紧凑统计卡）：只显示代码，避免截成「APPROVAL / …」 */
@container (max-width: 119px) {
  .eyebrow-cn { display: none; }
}
.eyebrow {
  margin: 0 0 3px;
  font-size: 10px;
  line-height: 1.25;
  font-weight: 600;
  letter-spacing: 0.09em;
  color: rgba(242, 245, 250, 0.48);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 82%;
}
.title {
  margin: 0 0 5px;
  font-size: 15px;
  line-height: 1.25;
  font-weight: 600;
  color: rgba(242, 248, 255, 0.92);
}
.value-row { display: flex; align-items: baseline; }
.value {
  font-size: 38px;
  line-height: 0.98;
  font-weight: 500;
  letter-spacing: -0.035em;
}
.change {
  margin: 8px 0 0;
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  line-height: 1.35;
}
.trend-arrow { font-weight: 600; }
.change.up .trend-arrow { color: var(--success); }
.change.down .trend-arrow { color: var(--danger); }
</style>
