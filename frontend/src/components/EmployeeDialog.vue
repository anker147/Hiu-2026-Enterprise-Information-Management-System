<script setup>
import { ref, reactive, computed, nextTick } from 'vue';
import GlassDialog from './GlassDialog.vue';
import GlassButton from './GlassButton.vue';
import AppIcon from './AppIcon.vue';
import UserAvatar from './UserAvatar.vue';
import { useOrgStore, EMP_STATES } from '../stores/org';
import { ROLES } from '../lib/permissions';
import { toDateInput } from '../lib/format';
import { hashSecret } from '../lib/hash';
import { AVATAR_ACCEPT, compressImage } from '../lib/files';

/**
 * 员工新建 / 编辑表单（PRD §4.3）：姓名、登录账号、初始密码（仅新建）、部门、角色、入职日期、状态；
 * 可选头像（选图后前端压缩为 512×512，PRD §4.11）；新建时可勾选「首次登录须修改密码」（PRD §4.1）。
 * 密码只在新建时采集且不回显；用 promise 返回表单数据：const data = await dlg.value.open(employee?)
 */
const org = useOrgStore();
const dlg = ref(null);
const nameInput = ref(null);
const editing = ref(null);
const form = reactive(blankForm());
const errors = ref({});
const avatarInput = ref(null);

function blankForm() {
  return {
    name: '', username: '', password: '', phone: '', email: '', avatar: '', mustChangePwd: false,
    dept: '', role: 'dev', position: '', hired: toDateInput(), state: '在职',
  };
}
async function onAvatarPicked(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  errors.value.avatar = '';
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    errors.value.avatar = '图片不能超过 5MB';
    return;
  }
  try {
    form.avatar = await compressImage(file);
  } catch (err) {
    errors.value.avatar = err?.message || '图片处理失败，请换一张试试';
  }
}
const isEdit = computed(() => !!editing.value);
let resolveFn = null;

function open(employee = null) {
  editing.value = employee;
  Object.assign(form, blankForm(), employee && {
    name: employee.name,
    username: employee.username || '',
    phone: employee.phone || '',
    email: employee.email || '',
    avatar: employee.avatar || '',
    dept: employee.dept,
    role: employee.role,
    position: employee.position,
    hired: employee.hired,
    state: employee.state,
  });
  errors.value = {};
  return new Promise((resolve) => {
    resolveFn = resolve;
    dlg.value.open();
    nextTick(() => nameInput.value?.focus());
  });
}

function validate() {
  const e = {};
  if (!form.name.trim()) e.name = '请填写姓名';
  if (!form.dept) e.dept = '请选择所属部门';
  if (!form.position.trim()) e.position = '请填写岗位';
  if (!form.hired) e.hired = '请选择入职日期';
  if (form.phone && !/^1\d{10}$/.test(form.phone)) e.phone = '手机号需为 11 位数字';
  if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) e.email = '邮箱格式不正确';
  if (isEdit.value && form.state !== '离职' && !form.username) e.username = '在职员工需有登录账号，请先在账号列补全';
  if (!isEdit.value) {
    const u = form.username.trim().toLowerCase();
    if (!u) e.username = '请填写登录账号';
    else if (!/^[a-z][a-z0-9_]{2,19}$/.test(u)) e.username = '字母开头，3–20 位字母 / 数字 / 下划线';
    else if (org.accounts.some((x) => x.username.toLowerCase() === u)) e.username = '该登录账号已存在';
    if (form.password.length < 6) e.password = '初始密码至少 6 位';
  }
  errors.value = e;
  return !Object.keys(e).length;
}

async function submit() {
  if (!validate()) return;
  const data = {
    name: form.name.trim(),
    username: form.username.trim().toLowerCase(),
    phone: form.phone.trim(),
    email: form.email.trim(),
    dept: form.dept,
    role: form.role,
    position: form.position.trim(),
    hired: form.hired,
    state: form.state,
    avatar: form.avatar,
  };
  if (isEdit.value) {
    data.id = editing.value.id;
    data.accountState = data.state === '离职' ? 'disabled' : 'enabled';
  } else {
    data.passwordHash = await hashSecret(form.password); // 只交摘要，明文不进入 store / 浏览器存储
    data.mustChangePwd = !!form.mustChangePwd;
  }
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
  <GlassDialog ref="dlg" :title="isEdit ? `编辑员工 · ${editing.name}` : '新建员工'" width="620px" @close="onCancel">
    <form id="emp-dlg-form" class="form-grid" novalidate @submit.prevent="submit">
      <!-- 头像（选填）：选图后前端压缩为 512×512 JPEG；未上传时显示姓名首字 -->
      <div class="f-field span-2">
        <span class="f-label">头像</span>
        <div class="avatar-row">
          <button type="button" class="avatar-pick" :class="{ empty: !form.avatar }" aria-label="选择头像" @click="avatarInput.click()">
            <UserAvatar :src="form.avatar" :name="form.name || '?'" :size="52" />
            <span class="avatar-mask" aria-hidden="true"><AppIcon name="camera" :size="15" /></span>
          </button>
          <div class="avatar-side">
            <GlassButton @click="avatarInput.click()"><AppIcon name="upload" :size="13" /> {{ form.avatar ? '重新选择' : '选择图片' }}</GlassButton>
            <GlassButton v-if="form.avatar" @click="form.avatar = ''">移除</GlassButton>
            <input ref="avatarInput" type="file" :accept="AVATAR_ACCEPT" hidden @change="onAvatarPicked" />
          </div>
          <span class="f-hint">选填 · JPG / PNG / WebP，保存前压缩为 512×512；显示在顶栏、员工列表与名片卡</span>
        </div>
        <p v-if="errors.avatar" class="field-error">{{ errors.avatar }}</p>
      </div>
      <div class="f-field">
        <label class="f-label" for="emp-name">姓名<i class="req">*</i></label>
        <input id="emp-name" ref="nameInput" v-model="form.name" class="glass-input" maxlength="20" placeholder="如：林岸" />
        <p v-if="errors.name" class="field-error">{{ errors.name }}</p>
      </div>
      <div class="f-field">
        <label class="f-label" for="emp-position">岗位<i class="req">*</i></label>
        <input id="emp-position" v-model="form.position" class="glass-input" maxlength="30" placeholder="如：前端工程师" />
        <p v-if="errors.position" class="field-error">{{ errors.position }}</p>
      </div>
      <div class="f-field">
        <label class="f-label" for="emp-dept">所属部门<i class="req">*</i></label>
        <select id="emp-dept" v-model="form.dept" class="glass-input">
          <option value="" disabled>请选择部门</option>
          <option v-for="d in org.deptNames" :key="d" :value="d">{{ d }}</option>
        </select>
        <p v-if="errors.dept" class="field-error">{{ errors.dept }}</p>
      </div>
      <div class="f-field">
        <label class="f-label" for="emp-role">系统角色<i class="req">*</i></label>
        <select id="emp-role" v-model="form.role" class="glass-input">
          <option v-for="r in ROLES" :key="r.key" :value="r.key">{{ r.label }}</option>
        </select>
      </div>
      <div class="f-field">
        <label class="f-label" for="emp-hired">入职日期<i class="req">*</i></label>
        <input id="emp-hired" v-model="form.hired" type="date" class="glass-input" />
        <p v-if="errors.hired" class="field-error">{{ errors.hired }}</p>
      </div>
      <div class="f-field">
        <label class="f-label" for="emp-state">在职状态</label>
        <select id="emp-state" v-model="form.state" class="glass-input">
          <option v-for="s in EMP_STATES" :key="s" :value="s">{{ s }}</option>
        </select>
      </div>
      <div class="f-field">
        <label class="f-label" for="emp-phone">手机号</label>
        <input id="emp-phone" v-model="form.phone" class="glass-input" maxlength="11" placeholder="选填，列表中默认脱敏" />
        <p v-if="errors.phone" class="field-error">{{ errors.phone }}</p>
      </div>
      <div class="f-field">
        <label class="f-label" for="emp-email">邮箱</label>
        <input id="emp-email" v-model="form.email" class="glass-input" maxlength="40" placeholder="选填" />
        <p v-if="errors.email" class="field-error">{{ errors.email }}</p>
      </div>
      <div v-if="isEdit && errors.username" class="f-field span-2">
        <p class="field-error">{{ errors.username }}</p>
      </div>
      <template v-if="!isEdit">
        <div class="f-field">
          <label class="f-label" for="emp-username">登录账号<i class="req">*</i></label>
          <input id="emp-username" v-model="form.username" class="glass-input" maxlength="20" placeholder="字母开头，如 zhangsan" />
          <p v-if="errors.username" class="field-error">{{ errors.username }}</p>
        </div>
        <div class="f-field">
          <label class="f-label" for="emp-password">初始密码<i class="req">*</i></label>
          <input id="emp-password" v-model="form.password" type="password" class="glass-input" maxlength="32" autocomplete="new-password" />
          <p v-if="errors.password" class="field-error">{{ errors.password }}</p>
          <p v-else class="f-hint">仅用于首次登录，列表与详情均不展示密码</p>
        </div>
        <div class="f-field span-2">
          <label class="check-row">
            <input v-model="form.mustChangePwd" type="checkbox" />
            首次登录须修改密码
          </label>
          <p class="f-hint">勾选后，该员工用初始密码登录时必须先设置新密码（PRD §4.1）</p>
        </div>
      </template>
    </form>
    <template #foot>
      <GlassButton @click="dlg.close()">取消</GlassButton>
      <GlassButton variant="primary" type="submit" form="emp-dlg-form">{{ isEdit ? '保存修改' : '创建员工' }}</GlassButton>
    </template>
  </GlassDialog>
</template>

<style scoped>
.avatar-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; min-height: 52px; }
.avatar-pick {
  position: relative;
  flex: none;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: none;
  cursor: pointer;
  overflow: hidden;
  box-shadow: 0 4px 18px rgba(var(--accent-rgb), 0.35);
}
.avatar-mask {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: #fff;
  background: rgba(5, 8, 20, 0.55);
  opacity: 0;
  transition: opacity var(--dur-micro) var(--ease-standard);
}
.avatar-pick.empty .avatar-mask,
.avatar-pick:hover .avatar-mask,
.avatar-pick:focus-visible .avatar-mask { opacity: 1; }
.avatar-side { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
</style>
