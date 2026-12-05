<script setup>
import { ref, computed } from 'vue';
import GlassDialog from './GlassDialog.vue';
import GlassButton from './GlassButton.vue';
import { toShortDate } from '../lib/format';

/**
 * 审批裁决弹窗（PRD §4.5：通过 / 驳回，驳回必须填意见）
 * 用法：const r = await dlg.value.open(item, pass) → { pass, comment } 或 null（取消）
 */
const dlg = ref(null);
const current = ref(null);
const pass = ref(true);
const comment = ref('');
const error = ref('');
let resolveFn = null;

const item = computed(() => current.value);
const range = computed(() =>
  item.value?.start ? `${toShortDate(item.value.start)} → ${toShortDate(item.value.end)}（${item.value.days} 天）` : '',
);

function open(row, approve) {
  current.value = row;
  pass.value = approve;
  comment.value = '';
  error.value = '';
  return new Promise((resolve) => {
    resolveFn = resolve;
    dlg.value.open();
  });
}
function confirm() {
  if (!pass.value && !comment.value.trim()) {
    error.value = '驳回必须填写审批意见，便于申请人修改后重新提交';
    return;
  }
  dlg.value.close();
  resolveFn?.({ pass: pass.value, comment: comment.value.trim() });
  resolveFn = null;
}
function onCancel() {
  resolveFn?.(null);
  resolveFn = null;
}
defineExpose({ open });
</script>

<template>
  <GlassDialog
    ref="dlg"
    :title="pass ? '通过申请' : '驳回申请'"
    width="500px"
    @close="onCancel"
  >
    <p v-if="item" class="dd-summary">
      <span class="num dd-code">{{ item.code }}</span>
      {{ item.applicant }}（{{ item.dept }}）的{{ item.type }}申请
      <span class="text-tertiary num">{{ range }}</span>
    </p>
    <div class="f-field">
      <label class="f-label" for="decision-comment">
        审批意见<i v-if="!pass" class="req">*</i>
        <span v-else class="f-hint">（选填，申请人可见）</span>
      </label>
      <textarea
        id="decision-comment"
        v-model="comment"
        class="glass-input"
        rows="3"
        maxlength="120"
        :placeholder="pass ? '如：同意，注意做好工作交接' : '请说明驳回原因'"
      ></textarea>
      <p v-if="error" class="field-error" role="alert">{{ error }}</p>
    </div>
    <template #foot>
      <GlassButton @click="dlg.close()">取消</GlassButton>
      <GlassButton :variant="pass ? 'primary' : 'danger'" @click="confirm">{{ pass ? '确认通过' : '确认驳回' }}</GlassButton>
    </template>
  </GlassDialog>
</template>

<style scoped>
.dd-summary { margin: 0; font-size: var(--fs-13); color: var(--text-secondary); line-height: 1.7; }
.dd-code { margin-right: 8px; color: var(--accent-to); font-weight: 600; }
</style>
