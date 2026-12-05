<script setup>
import { ref, reactive, computed, nextTick } from 'vue';
import GlassDialog from './GlassDialog.vue';
import GlassButton from './GlassButton.vue';
import { useOrgStore } from '../stores/org';

/** 部门新建 / 编辑表单（PRD §4.3 部门管理）：名称、负责人、位置、职责；返回 promise 的表单数据 */
const org = useOrgStore();
const dlg = ref(null);
const nameInput = ref(null);
const editing = ref(null);
const form = reactive({ name: '', leader: '', location: '', duty: '' });
const error = ref('');
let resolveFn = null;

const isEdit = computed(() => !!editing.value);
const leaders = computed(() => org.active);

function open(dept = null) {
  editing.value = dept;
  Object.assign(form, dept ? { name: dept.name, leader: dept.leader || '', location: dept.location || '', duty: dept.duty || '' } : { name: '', leader: '', location: '', duty: '' });
  error.value = '';
  return new Promise((resolve) => {
    resolveFn = resolve;
    dlg.value.open();
    nextTick(() => nameInput.value?.focus());
  });
}

function submit() {
  const name = form.name.trim();
  if (!name) {
    error.value = '请填写部门名称';
    return;
  }
  if (org.departments.some((d) => d.name === name && d.id !== editing.value?.id)) {
    error.value = '已存在同名部门';
    return;
  }
  const data = { name, leader: form.leader, location: form.location.trim(), duty: form.duty.trim() };
  if (editing.value) data.id = editing.value.id;
  dlg.value.close();
  resolveFn?.(data);
  resolveFn = null;
}
function onCancel() {
  resolveFn?.(null);
  resolveFn = null;
}
defineExpose({ open });
</script>

<template>
  <GlassDialog ref="dlg" :title="isEdit ? `编辑部门 · ${editing.name}` : '新建部门'" width="520px" @close="onCancel">
    <form id="dept-dlg-form" class="form-grid" novalidate @submit.prevent="submit">
      <div class="f-field">
        <label class="f-label" for="dept-name">部门名称<i class="req">*</i></label>
        <input id="dept-name" ref="nameInput" v-model="form.name" class="glass-input" maxlength="20" placeholder="如：产品部" />
        <p v-if="error" class="field-error">{{ error }}</p>
      </div>
      <div class="f-field">
        <label class="f-label" for="dept-leader">负责人</label>
        <select id="dept-leader" v-model="form.leader" class="glass-input">
          <option value="">暂未指定</option>
          <option v-for="e in leaders" :key="e.id" :value="e.name">{{ e.name }} · {{ e.position }}</option>
        </select>
      </div>
      <div class="f-field">
        <label class="f-label" for="dept-location">所在位置</label>
        <input id="dept-location" v-model="form.location" class="glass-input" maxlength="30" placeholder="如：B 座 5F" />
      </div>
      <div class="f-field span-2">
        <label class="f-label" for="dept-duty">职责简介</label>
        <textarea id="dept-duty" v-model="form.duty" class="glass-input" rows="3" maxlength="120" placeholder="一句话描述该部门的职责范围"></textarea>
      </div>
    </form>
    <template #foot>
      <GlassButton @click="dlg.close()">取消</GlassButton>
      <GlassButton variant="primary" type="submit" form="dept-dlg-form">{{ isEdit ? '保存修改' : '创建部门' }}</GlassButton>
    </template>
  </GlassDialog>
</template>
