<script setup>
import { ref, computed } from 'vue';
import { useRouter } from 'vue-router';
import GlassButton from '../components/GlassButton.vue';
import AppIcon from '../components/AppIcon.vue';
import { useAppStore } from '../stores/app';
import { useToastStore } from '../stores/toast';
import { DEMO_PASSWORD } from '../mock/data';
import { ROLES } from '../lib/permissions';

/**
 * 登录页（PRD §6.8 #1 / §4.1）：全屏粒子背景 + 居中玻璃卡 + 液态渐变登录按钮
 * 认证为演示实现（见 stores/app.js login）：账号密码校验、失败提示、连续 5 次锁定 10 分钟、记住登录状态。
 * D1 按 API.md 换 POST /auth/login（HttpOnly Cookie 会话），本页只删 submit 里的 mock 延迟。
 */
const router = useRouter();
const store = useAppStore();
const toast = useToastStore();

const account = ref('admin');
const password = ref('');
const remember = ref(false);
const loading = ref(false);
const error = ref('');
const shake = ref(false);

const canSubmit = computed(() => account.value.trim() && password.value);

/** 演示账号与角色同名（admin / gm / manager / hr / finance / dev / teacher），一键填入便于体验权限差异 */
function fill(username) {
  account.value = username;
  password.value = DEMO_PASSWORD;
  error.value = '';
}

function fail(message) {
  error.value = message;
  shake.value = false;
  requestAnimationFrame(() => {
    shake.value = true;
  });
}

function submit() {
  if (!canSubmit.value) {
    fail('请输入账号和密码');
    return;
  }
  if (loading.value) return;
  loading.value = true;
  error.value = '';
  // mock 延迟模拟网络（锁定与限速逻辑在 stores/app.js login；接 API 后删除此段）
  setTimeout(async () => {
    const res = await store.login(account.value, password.value, remember.value);
    loading.value = false;
    if (!res.ok) {
      fail(res.error);
      return;
    }
    toast.success(`欢迎回来，${res.user.name}`);
    router.push('/');
  }, 600);
}
</script>

<template>
  <div class="login-wrap">
    <div class="glass-card pad login-card enter" :class="{ shake }">
      <div class="brand">
        <div class="brand-mark breath"><AppIcon name="sparkles" :size="22" /></div>
        <div>
          <h1 class="title">欢迎回来</h1>
          <p class="subtitle text-tertiary">Hiu EIMS · 企业信息管理系统</p>
        </div>
      </div>

      <form class="form" novalidate @submit.prevent="submit">
        <label class="field">
          <span class="field-label text-secondary">账号</span>
          <input v-model="account" class="glass-input" placeholder="admin" autocomplete="username" />
        </label>
        <label class="field">
          <span class="field-label text-secondary">密码</span>
          <input
            v-model="password"
            class="glass-input"
            type="password"
            placeholder="admin123"
            autocomplete="current-password"
          />
        </label>

        <div class="form-row">
          <label class="check-row">
            <input v-model="remember" type="checkbox" />
            记住登录状态
          </label>
          <span class="text-tertiary row-note">首次登录需改密（待接入）</span>
        </div>

        <GlassButton variant="primary" class="submit" :loading="loading" type="submit">
          {{ loading ? '登录中…' : '登录' }}
        </GlassButton>
        <p v-if="error" class="login-error" role="alert">
          <AppIcon name="close" :size="13" /> {{ error }}
        </p>
      </form>

      <div class="demo">
        <p class="demo-title text-tertiary">
          演示账号（点击填入，密码均为 <span class="num demo-pwd">admin123</span>）
        </p>
        <div class="demo-chips">
          <button
            v-for="r in ROLES"
            :key="r.key"
            type="button"
            class="chip"
            :class="{ active: account === r.key }"
            :title="r.desc"
            @click="fill(r.key)"
          >{{ r.label }}</button>
        </div>
      </div>

      <p class="foot text-tertiary">连续输错 5 次将锁定账号 10 分钟 · 仅供课程演示</p>
    </div>

    <p class="copyright text-tertiary">© 2026 Hiu EIMS · 仅供学习交流</p>
  </div>
</template>

<style scoped>
.login-wrap {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 20px;
  padding: var(--sp-5);
}
.login-card {
  width: 400px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.login-card.shake { animation: card-shake 420ms var(--ease-standard); }
@keyframes card-shake {
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-9px); }
  40% { transform: translateX(8px); }
  60% { transform: translateX(-5px); }
  80% { transform: translateX(3px); }
}
.brand {
  display: flex;
  align-items: center;
  gap: 14px;
}
.brand-mark {
  width: 46px;
  height: 46px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  background: var(--accent);
  color: #0B0F1E;
  box-shadow: 0 6px 24px rgba(var(--accent-rgb), 0.45);
}
.title {
  margin: 0;
  font-size: var(--fs-20);
  font-weight: 600;
}
.subtitle {
  margin: 2px 0 0;
  font-size: var(--fs-13);
}
.form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.field-label { font-size: var(--fs-13); }
.form-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: -2px;
}
.row-note { font-size: var(--fs-12); }
.submit { width: 100%; height: 40px; }
.login-error {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: -4px 0 0;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid rgba(248, 113, 113, 0.35);
  background: rgba(248, 113, 113, 0.1);
  color: var(--danger);
  font-size: var(--fs-13);
}
.demo {
  padding-top: 14px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}
.demo-title { margin: 0 0 10px; font-size: var(--fs-12); }
.demo-pwd { color: var(--accent-to); }
.demo-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.chip {
  padding: 4px 11px;
  border-radius: 999px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-secondary);
  font-size: var(--fs-12);
  font-family: inherit;
  cursor: pointer;
  transition: all var(--dur-micro) var(--ease-standard);
}
.chip:hover { background: rgba(255, 255, 255, 0.1); color: var(--text-primary); }
.chip.active {
  border-color: rgba(var(--accent-rgb), 0.55);
  background: rgba(var(--accent-rgb), 0.16);
  color: var(--accent-to);
}
.foot {
  margin: 0;
  font-size: var(--fs-12);
  text-align: center;
}
.copyright { margin: 0; font-size: var(--fs-12); }
@media (max-width: 480px) {
  .login-card { width: 100%; }
  .form-row { flex-direction: column; align-items: flex-start; }
}
</style>
