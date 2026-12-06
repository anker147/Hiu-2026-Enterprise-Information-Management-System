<script setup>
import { ref, computed } from 'vue';
import GlassDialog from './GlassDialog.vue';
import GlassButton from './GlassButton.vue';
import Segmented from './Segmented.vue';
import AppIcon from './AppIcon.vue';
import { usePrefsStore } from '../stores/prefs';
import { PRESETS, RADIUS_OPTIONS, activeTheme } from '../lib/theme';

/**
 * 个性化（系统调色板）：配色预设 + 自定义强调色 + 玻璃浓度 + 圆角三档。
 * 改动即时生效，并按账号保存（stores/prefs.js）；语义色与分类色不随配色变化。
 * 用法：themeDlgRef.value.open()
 */
const dlg = ref(null);
const prefs = usePrefsStore();
const theme = computed(() => prefs.owner.theme);
const custom = computed(() => theme.value.custom || { from: PRESETS[0].from, to: PRESETS[0].to });

/** 七个色卡：六套预设 + 自定义（自定义卡显示当前自选的起止色） */
const swatches = computed(() => [
  ...PRESETS,
  { key: 'custom', label: '自定义', from: custom.value.from, to: custom.value.to },
]);
const radiusTabs = RADIUS_OPTIONS.map(({ key, label }) => ({ key, label }));
const isDefault = computed(() => activeTheme.isDefault);
// 自定义强调色时，强调色上的文字对比度不足要提示（预设都已校验过）
const lowContrast = computed(() => activeTheme.isCustom && activeTheme.onAccentRatio < 4.5);

function pick(key) {
  prefs.patch('theme', { preset: key });
}
function setCustom(part, value) {
  // 原生取色器给出小写，统一成大写hex（与预设写法一致）
  prefs.patch('theme', { preset: 'custom', custom: { ...custom.value, [part]: String(value).toUpperCase() } });
}
function setGlass(e) {
  prefs.patch('theme', { glass: Number(e.target.value) });
}
function setRadius(key) {
  prefs.patch('theme', { radius: key });
}
function reset() {
  prefs.resetTheme();
}
defineExpose({ open: () => dlg.value?.open(), close: () => dlg.value?.close() });
</script>

<template>
  <GlassDialog ref="dlg" title="个性化" width="540px">
    <div class="tp">
      <section class="tp-sec">
        <h3 class="tp-title">配色预设</h3>
        <div class="tp-swatches" role="radiogroup" aria-label="配色预设">
          <button
            v-for="p in swatches"
            :key="p.key"
            type="button"
            class="tp-swatch"
            :class="{ active: theme.preset === p.key }"
            role="radio"
            :aria-checked="theme.preset === p.key"
            @click="pick(p.key)"
          >
            <span
              class="tp-dot"
              :class="{ custom: p.key === 'custom' }"
              :style="{ background: `linear-gradient(135deg, ${p.from}, ${p.to})` }"
            >
              <AppIcon v-if="p.key === 'custom'" name="palette" :size="15" />
            </span>
            <span class="tp-label">{{ p.label }}</span>
          </button>
        </div>
        <div v-if="theme.preset === 'custom'" class="tp-custom">
          <label class="tp-color">
            <input type="color" :value="custom.from" aria-label="强调色·起" @input="setCustom('from', $event.target.value)" />
            <span class="tp-color-text">强调色 · 起</span>
            <span class="tp-hex num">{{ custom.from }}</span>
          </label>
          <label class="tp-color">
            <input type="color" :value="custom.to" aria-label="强调色·止" @input="setCustom('to', $event.target.value)" />
            <span class="tp-color-text">强调色 · 止</span>
            <span class="tp-hex num">{{ custom.to }}</span>
          </label>
        </div>
      </section>

      <section class="tp-sec">
        <h3 class="tp-title">玻璃浓度</h3>
        <div class="tp-slider">
          <span class="text-tertiary">清透</span>
          <input
            type="range"
            class="glass-range"
            min="0.5"
            max="1.5"
            step="0.05"
            :value="theme.glass"
            aria-label="玻璃浓度"
            @input="setGlass"
          />
          <span class="text-tertiary">浓郁</span>
        </div>
      </section>

      <section class="tp-sec">
        <h3 class="tp-title">圆角</h3>
        <Segmented :model-value="theme.radius" :tabs="radiusTabs" aria-label="圆角" @update:model-value="setRadius" />
      </section>

      <section class="tp-sec">
        <h3 class="tp-title">预览</h3>
        <div class="tp-preview glass-card pad-dense">
          <GlassButton variant="primary" class="tp-btn">主按钮</GlassButton>
          <span class="badge accent">徽标</span>
          <span class="tp-chip">标签</span>
          <span class="tp-link">链接文字</span>
        </div>
        <p v-if="lowContrast" class="tp-warn" role="status">
          <AppIcon name="alert" :size="13" />
          当前强调色上的文字对比度约 {{ activeTheme.onAccentRatio }}:1，低于 4.5:1，建议把颜色再调亮或调暗一些
        </p>
      </section>

      <p class="tp-hint text-tertiary">
        配色按当前账号保存，换电脑登录后保持一致；成功 / 警告 / 危险等语义色，以及头像、文件夹的分类色不随配色变化。
      </p>
    </div>

    <template #foot>
      <GlassButton variant="glass" :disabled="isDefault" @click="reset">恢复默认</GlassButton>
      <GlassButton variant="primary" @click="dlg.close()">完成</GlassButton>
    </template>
  </GlassDialog>
</template>

<style scoped>
.tp {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.tp-sec {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.tp-title {
  margin: 0;
  font-size: var(--fs-13);
  font-weight: 600;
  color: var(--text-secondary);
}
.tp-swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 8px;
}
.tp-swatch {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: 62px;
  padding: 8px 0 6px;
  border: 1px solid transparent;
  border-radius: 12px;
  background: none;
  color: var(--text-secondary);
  font-family: inherit;
  cursor: pointer;
  transition:
    background-color var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard),
    color var(--dur-micro) var(--ease-standard);
}
.tp-swatch:hover { background: rgba(255, 255, 255, 0.05); color: var(--text-primary); }
.tp-swatch.active {
  border-color: rgba(var(--accent-rgb), 0.5);
  background: rgba(var(--accent-rgb), 0.1);
  color: var(--text-primary);
}
.tp-dot {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.18);
}
/* 「自定义」色卡：深色底 + 调色板图标，颜色随自选值 */
.tp-dot.custom { color: var(--on-accent); }
.tp-label {
  font-size: var(--fs-12);
  white-space: nowrap;
}
.tp-custom {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.04);
}
.tp-color {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-13);
  color: var(--text-secondary);
  cursor: pointer;
}
.tp-color input[type="color"] {
  width: 30px;
  height: 30px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: none;
  cursor: pointer;
}
.tp-color input[type="color"]::-webkit-color-swatch-wrapper { padding: 0; }
.tp-color input[type="color"]::-webkit-color-swatch {
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-radius: 50%;
}
.tp-color input[type="color"]::-moz-color-swatch {
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-radius: 50%;
}
.tp-hex { font-size: var(--fs-12); color: var(--text-tertiary); }
.tp-slider {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: var(--fs-12);
}
.tp-slider input { flex: 1; }
.tp-preview {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 14px;
  padding: 12px 14px !important;
}
.tp-btn { min-width: 0; height: 32px; padding: 4px 16px; font-size: var(--fs-13); }
.tp-chip {
  padding: 3px 10px;
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-tag);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-secondary);
  font-size: var(--fs-12);
}
.tp-link {
  color: var(--accent-to);
  font-size: var(--fs-13);
}
.tp-warn {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: var(--fs-12);
  line-height: 1.6;
  color: var(--warning);
}
.tp-hint {
  margin: 0;
  font-size: var(--fs-12);
  line-height: 1.6;
}
</style>
