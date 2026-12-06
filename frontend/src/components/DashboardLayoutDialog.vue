<script setup>
import { ref, computed } from 'vue';
import GlassDialog from './GlassDialog.vue';
import GlassButton from './GlassButton.vue';
import Segmented from './Segmented.vue';
import MicroSwitch from './MicroSwitch.vue';
import { usePrefsStore } from '../stores/prefs';
import { useAppStore } from '../stores/app';
import { PRESETS, WIDGETS, ZONE_LABELS } from '../lib/dashboardWidgets';
import { can } from '../lib/permissions';

/**
 * 工作台布局（组件模式）：布局预设 + 每个小组件的显示 / 尺寸。
 * 改动即时生效并按账号保存（stores/prefs.js）；欢迎卡与签到常驻、全息文件夹环是固定核心件，待办列至少保留一张。
 * 用法：layoutDlgRef.value.open()
 */
const dlg = ref(null);
const prefs = usePrefsStore();
const app = useAppStore();
const layout = computed(() => prefs.owner.dashboard);

const presetTabs = Object.entries(PRESETS).map(([key, p]) => ({ key, label: p.label }));
const available = (w) => !w.perm || can(app.user?.role, w.perm);
const isHidden = (id) => layout.value.hidden.includes(id);
const visibleAgenda = computed(() => WIDGETS.filter((w) => w.zone === 'agenda' && available(w) && !isHidden(w.id)));

const groups = computed(() =>
  Object.entries(ZONE_LABELS)
    .map(([zone, label]) => ({
      zone,
      label,
      widgets: WIDGETS.filter((w) => w.zone === zone && available(w)).map((w) => ({
        ...w,
        shown: !isHidden(w.id),
        size: layout.value.sizes[w.id] || (w.size ? w.size.options[0][0] : ''),
        sizeTabs: w.size ? w.size.options.map(([key, text]) => ({ key, label: text })) : null,
        sizeLabel: w.size ? w.size.label : '',
        // 常驻 / 核心件不可关；待办列只剩最后一张可见时也不可关
        locked: !!w.locked || (w.zone === 'agenda' && visibleAgenda.value.length <= 1 && !isHidden(w.id)),
      })),
    }))
    .filter((g) => g.widgets.length),
);

function toggle(id, on) {
  const hidden = layout.value.hidden.filter((x) => x !== id);
  if (!on) hidden.push(id);
  prefs.patch('dashboard', { hidden });
}
function setSize(id, size) {
  prefs.patch('dashboard', { sizes: { ...layout.value.sizes, [id]: size } });
}
function reset() {
  prefs.resetDashboard();
}
defineExpose({ open: () => dlg.value?.open(), close: () => dlg.value?.close() });
</script>

<template>
  <GlassDialog ref="dlg" title="工作台布局" width="560px">
    <div class="lay">
      <section class="lay-sec">
        <h3 class="lay-title">布局预设</h3>
        <Segmented
          :model-value="layout.preset"
          :tabs="presetTabs"
          aria-label="布局预设"
          @update:model-value="prefs.patch('dashboard', { preset: $event })"
        />
      </section>

      <section v-for="g in groups" :key="g.zone" class="lay-sec">
        <h3 class="lay-title">{{ g.label }}</h3>
        <ul class="lay-list">
          <li v-for="w in g.widgets" :key="w.id" class="lay-row">
            <span class="lay-name">{{ w.title }}</span>
            <Segmented
              v-if="w.sizeTabs"
              class="lay-size"
              :model-value="w.size"
              :tabs="w.sizeTabs"
              :aria-label="`${w.title}${w.sizeLabel}`"
              @update:model-value="setSize(w.id, $event)"
            />
            <MicroSwitch
              :model-value="w.shown"
              :disabled="w.locked"
              :label="`显示${w.title}`"
              @update:model-value="toggle(w.id, $event)"
            />
          </li>
        </ul>
      </section>

      <p class="lay-hint text-tertiary">欢迎卡、签到与全息环常驻，待办列至少保留一张；布局按当前账号保存。</p>
    </div>

    <template #foot>
      <GlassButton variant="glass" @click="reset">恢复默认布局</GlassButton>
      <GlassButton variant="primary" @click="dlg.close()">完成</GlassButton>
    </template>
  </GlassDialog>
</template>

<style scoped>
/* 行距压紧：720p 高度下整张对话框不出现内部滚动 */
.lay {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.lay-sec { display: flex; flex-direction: column; gap: 6px; }
.lay-title {
  margin: 0;
  font-size: var(--fs-13);
  font-weight: 600;
  color: var(--text-secondary);
}
.lay-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.lay-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 12px;
  padding: 3px 0;
}
.lay-name {
  font-size: var(--fs-14);
  color: var(--text-primary);
}
.lay-size { justify-self: end; }
.lay-size :deep(.seg-item) { padding: 4px 12px; font-size: var(--fs-12); }
.lay-hint {
  margin: 0;
  font-size: var(--fs-12);
  line-height: 1.6;
}
</style>
