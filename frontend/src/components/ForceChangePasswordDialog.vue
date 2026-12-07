<script setup>
import { ref, computed, watch, nextTick, onMounted } from 'vue';
import GlassDialog from './GlassDialog.vue';
import GlassButton from './GlassButton.vue';
import AppIcon from './AppIcon.vue';
import { useAppStore } from '../stores/app';
import { useOrgStore } from '../stores/org';
import { useToastStore } from '../stores/toast';
import { hashSecret } from '../lib/hash';

/**
 * 首次登录强制改密（PRD §4.1：默认内置账号 admin / admin123 首次登录强制改密）。
 * 登录态带 mustChangePwd 时弹出，完成改密前不能关闭（无 ×、Esc 无效、无取消按钮）。
 * 接 API 后换 POST /api/v1/auth/password：旧密码校验 + 新哈希由服务端完成，成功后吊销旧会话并下发新会话。
 */
const store = useAppStore();
const org = useOrgStore();
const toast = useToastStore();

const dlg = ref(null);
const oldInput = ref(null);
const form = ref({ old: '', next: '', confirm: '' });
const error = ref('');
const busy = ref(false);

const required = computed(() => store.isLoggedIn && !!store.user?.mustChangePwd);

async function show() {
  form.value = { old: '', next: '', confirm: '' };
  error.value = '';
  dlg.value?.open();
  await nextTick();
  oldInput.value?.focus();
}
onMounted(() => {
  if (required.value) show();
});
watch(required, (v) => {
  if (v) show();
  else dlg.value?.close();
});

async function submit() {
  const { old: o, next: n, confirm: c } = form.value;
  if (!o || !n || !c) { error.value = '请填写完整'; return; }
  if (n.length < 8) { error.value = '新密码至少 8 位'; return; }
  if (n === o) { error.value = '新密码不能与初始密码相同'; return; }
  if (n !== c) { error.value = '两次输入的新密码不一致'; return; }
  if (busy.value) return;
  busy.value = true;
  try {
    if (!(await store.verifyPassword(o))) {
      error.value = '当前密码不正确';
      return;
    }
    const hash = await hashSecret(n);
    if (!hash) {
      // 非安全上下文（无 Web Crypto）算不出摘要：只解除强制状态，账号继续使用原密码，避免把人卡在弹窗里
      org.skipMustChangePwd(store.user.id);
      toast.info('当前环境不支持修改密码（需 HTTPS 或 localhost），已跳过本次改密');
    } else {
      // 成功 / 失败的提示都由 store 统一给出：失败时 here 不会清标记，弹窗保持打开
      org.setPassword(store.user.id, hash, store.user);
    }
    store.ensureSession(); // 同步登录态里的 mustChangePwd，弹窗随之关闭
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <GlassDialog ref="dlg" title="请修改初始密码" width="440px" :closable="false">
    <div class="fp-note">
      <AppIcon name="lock" :size="16" />
      <p>你正在使用初始密码登录。为保障账号安全，请先设置新的登录密码，再继续使用系统。</p>
    </div>
    <form id="force-pwd-form" class="fp-form" novalidate @submit.prevent="submit">
      <label class="f-field">
        <span class="f-label">当前密码</span>
        <input ref="oldInput" v-model="form.old" type="password" class="glass-input" autocomplete="current-password" />
      </label>
      <label class="f-field">
        <span class="f-label">新密码（≥ 8 位）</span>
        <input v-model="form.next" type="password" class="glass-input" autocomplete="new-password" />
      </label>
      <label class="f-field">
        <span class="f-label">确认新密码</span>
        <input v-model="form.confirm" type="password" class="glass-input" autocomplete="new-password" />
      </label>
      <p v-if="error" class="field-error" role="alert">{{ error }}</p>
    </form>
    <template #foot>
      <GlassButton variant="primary" type="submit" form="force-pwd-form" :disabled="busy">
        <AppIcon name="lock" :size="14" /> {{ busy ? '提交中…' : '更新密码并继续' }}
      </GlassButton>
    </template>
  </GlassDialog>
</template>

<style scoped>
.fp-note {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-bottom: 16px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid rgba(251, 191, 36, 0.3);
  background: rgba(251, 191, 36, 0.08);
  color: var(--text-secondary);
}
.fp-note :deep(svg) { flex: none; margin-top: 2px; color: var(--warning); }
.fp-note p { margin: 0; font-size: var(--fs-13); line-height: 1.6; }
.fp-form { display: grid; gap: 12px; }
.fp-form .field-error { margin: 0; }
</style>
