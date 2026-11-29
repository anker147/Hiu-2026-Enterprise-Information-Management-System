<script setup>
import { ref, computed } from 'vue';
import { useRouter } from 'vue-router';
import GlassButton from '../components/GlassButton.vue';
import AppIcon from '../components/AppIcon.vue';
import { useAppStore, mockLogin } from '../stores/app';
import { useToastStore } from '../stores/toast';

/**
 * 登录页（PRD §6.8 #1）：全屏粒子背景 + 居中 380px 玻璃卡 + 液态渐变登录按钮
 * 认证流程为 mock（PRD：先 mock 后对接），D1 按 API.md 换 POST /auth/login
 */
const router = useRouter();
const store = useAppStore();
const toast = useToastStore();

const account = ref('admin');
const password = ref('');
const loading = ref(false);

const canSubmit = computed(() => account.value.trim() && password.value);

function submit() {
  if (!canSubmit.value) {
    toast.error('请输入账号和密码');
    return;
  }
  loading.value = true;
  // mock 延迟模拟网络（PRD §4.1：锁定/限速逻辑在后端，接 API 后删除此段）
  setTimeout(() => {
    store.setUser(mockLogin(account.value.trim() === 'admin' ? '管理员' : account.value.trim()));
    loading.value = false;
    toast.success(`欢迎回来，${store.user.name}`);
    router.push('/');
  }, 700);
}
</script>

<template>
  <div class="login-wrap">
    <div class="glass-card pad login-card enter">
      <div class="brand">
        <div class="brand-mark breath"><AppIcon name="sparkles" :size="22" /></div>
        <div>
          <h1 class="title">欢迎回来</h1>
          <p class="subtitle text-tertiary">Hiu EIMS · 企业信息管理系统</p>
        </div>
      </div>

      <form class="form" @submit.prevent="submit">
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

        <GlassButton variant="primary" class="submit" :loading="loading" type="submit">
          {{ loading ? '登录中…' : '登录' }}
        </GlassButton>
      </form>

      <p class="foot text-tertiary">演示账号：admin / admin123 · 首次登录需改密（待接入）</p>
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
  width: 380px;
  display: flex;
  flex-direction: column;
  gap: 20px;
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
.submit { width: 100%; height: 40px; }
.foot {
  margin: 0;
  font-size: var(--fs-12);
  text-align: center;
}
.copyright { margin: 0; font-size: var(--fs-12); }
</style>
