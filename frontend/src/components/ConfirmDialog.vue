<script setup>
import { ref, computed } from 'vue';
import GlassDialog from './GlassDialog.vue';
import GlassButton from './GlassButton.vue';

/**
 * 二次确认弹窗（PRD §4.3 验收：删除有二次确认弹窗）
 * 用法：const ok = await confirmRef.value.ask();  可传 { title, text, confirmText } 覆盖默认文案
 */
const props = defineProps({
  title: { type: String, default: '确认操作' },
  text: { type: String, default: '该操作不可撤销，确定继续吗？' },
  confirmText: { type: String, default: '确认' },
  cancelText: { type: String, default: '取消' },
  danger: { type: Boolean, default: true },
});

const dlg = ref(null);
const override = ref({});
let resolveFn = null;

const title = computed(() => override.value.title ?? props.title);
const text = computed(() => override.value.text ?? props.text);
const confirmText = computed(() => override.value.confirmText ?? props.confirmText);
const danger = computed(() => override.value.danger ?? props.danger);

function ask(patch = {}) {
  override.value = patch;
  return new Promise((resolve) => {
    resolveFn = resolve;
    dlg.value.open();
  });
}
function finish(ok) {
  dlg.value.close();
  resolveFn?.(ok);
  resolveFn = null;
}
/** Esc 或点 × 关闭 → 视为取消 */
function onCancel() {
  resolveFn?.(false);
  resolveFn = null;
}
defineExpose({ ask });
</script>

<template>
  <GlassDialog ref="dlg" :title="title" width="420px" @close="onCancel">
    <p class="cf-text">{{ text }}</p>
    <template #foot>
      <GlassButton @click="finish(false)">{{ cancelText }}</GlassButton>
      <GlassButton :variant="danger ? 'danger' : 'primary'" @click="finish(true)">{{ confirmText }}</GlassButton>
    </template>
  </GlassDialog>
</template>

<style scoped>
.cf-text { margin: 0; color: var(--text-secondary); line-height: 1.7; }
</style>
