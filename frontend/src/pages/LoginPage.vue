<script setup>
import { ref, computed } from 'vue';
import { useRouter } from 'vue-router';
import GlassButton from '../components/GlassButton.vue';
import Segmented from '../components/Segmented.vue';
import PaneSwitch from '../components/PaneSwitch.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import AppIcon from '../components/AppIcon.vue';
import { useAppStore } from '../stores/app';
import { useToastStore } from '../stores/toast';
import { DEMO_PASSWORD } from '../mock/data';
import { ROLES } from '../lib/permissions';
import { PREFS_KEY } from '../stores/prefs';

/**
 * 登录页（PRD §6.8 #1 / §4.1）：左侧品牌区 + 右侧亚克力登录卡的分栏布局，背景沿用全局粒子与极光。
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
const resetDlg = ref(null);

/* 页签：账号登录 / 演示账号（演示账号页签是调试与体验入口，保留到前端定稿） */
const tab = ref('account');
const TABS = [
  { key: 'account', label: '账号登录' },
  { key: 'demo', label: '演示账号' },
];
const showPwd = ref(false);

/* 品牌区文案（占位，可随时替换） */
const HIGHLIGHTS = [
  '全息资料库：文件夹环绕呈现，拖拽旋转、点击直达',
  '工作台小组件：卡片显隐、尺寸与布局预设，按账号保存',
  '七种角色各司其职：审批、考勤、公告按权限自动裁剪',
];

/** 忘记演示密码时的退路：只清空本应用的本地演示数据（eims.*），恢复为初始示例 */
async function askResetDemo() {
  const ok = await resetDlg.value.ask({
    title: '重置演示数据',
    text: '将清空本浏览器中的演示数据（员工、任务、申请、公告、文件与登录状态），恢复为初始示例，admin 的密码回到 admin123。确认重置？',
    confirmText: '确认重置',
  });
  if (!ok) return;
  Object.keys(localStorage)
    .filter((k) => k.startsWith('eims.') && k !== 'eims.effects' && k !== PREFS_KEY)
    .forEach((k) => localStorage.removeItem(k));
  sessionStorage.removeItem('eims.session.v1');
  window.location.reload();
}

const canSubmit = computed(() => account.value.trim() && password.value);

/** 演示账号与角色同名（admin / gm / manager / hr / finance / dev / teacher），一键填入并滑回登录页签，便于体验权限差异 */
function fill(username) {
  account.value = username;
  password.value = DEMO_PASSWORD;
  error.value = '';
  tab.value = 'account';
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
  <div class="login-page">
    <!-- 左：品牌区（页头在上、主文案居中、页脚沉底） -->
    <section class="login-brand">
      <header class="brand-head">
        <span class="brand-mark breath"><AppIcon name="sparkles" :size="22" /></span>
        <span class="brand-name">Hiu EIMS</span>
      </header>
      <div class="brand-core">
        <h1 class="brand-hero">人、事、文档，<br />收进一个工作台</h1>
        <p class="brand-hero-desc">
          组织人事、任务协同、审批考勤、公告与资料库——企业日常的信息流转，集中到一处。
        </p>
        <ul class="brand-highlights">
          <li v-for="(h, i) in HIGHLIGHTS" :key="h" class="brand-chip" :style="{ '--i': i }">
            <span class="chip-ico" aria-hidden="true"><AppIcon name="check" :size="10" /></span>
            <span>{{ h }}</span>
          </li>
        </ul>
      </div>
      <footer class="brand-foot">© 2026 Hiu EIMS · 企业信息管理系统 · 仅供学习交流</footer>
    </section>

    <!-- 右：亚克力登录卡 -->
    <section class="login-panel">
      <div class="login-card" :class="{ shake }">
        <!-- 窄屏折叠品牌区后，卡片内保留一行标识 -->
        <div class="brand-compact">
          <span class="brand-mark"><AppIcon name="sparkles" :size="18" /></span>
          <span class="brand-compact-name">Hiu EIMS</span>
        </div>

        <h2 class="login-card-title">欢迎回来</h2>
        <p class="login-subline">登录你的企业信息管理系统账号</p>

        <Segmented v-model="tab" class="login-tabs" :tabs="TABS" aria-label="登录方式" />

        <PaneSwitch :active="tab" :order="['account', 'demo']" class="login-body">
          <!-- 账号登录 -->
          <form v-if="tab === 'account'" key="account" class="login-form pane-body" novalidate @submit.prevent="submit">
            <label class="login-field">
              <AppIcon class="field-ico" name="user" :size="16" />
              <input v-model="account" class="field-input" placeholder="admin" autocomplete="username" />
              <span class="float-label">账号</span>
            </label>
            <label class="login-field">
              <AppIcon class="field-ico" name="lock" :size="16" />
              <input
                v-model="password"
                class="field-input"
                :type="showPwd ? 'text' : 'password'"
                placeholder="admin123"
                autocomplete="current-password"
              />
              <span class="float-label">密码</span>
              <button
                type="button"
                class="login-eye"
                :aria-label="showPwd ? '隐藏密码' : '显示密码'"
                :title="showPwd ? '隐藏密码' : '显示密码'"
                @click="showPwd = !showPwd"
              >
                <AppIcon :name="showPwd ? 'eyeOff' : 'eye'" :size="17" />
              </button>
            </label>

            <div class="form-row">
              <label class="check-row">
                <input v-model="remember" type="checkbox" />
                记住登录状态
              </label>
              <span class="text-tertiary row-note">初始密码账号首次登录须改密</span>
            </div>

            <GlassButton variant="primary" class="login-submit" :loading="loading" type="submit">
              {{ loading ? '登录中…' : '登 录' }}
            </GlassButton>
            <p v-if="error" class="login-error" role="alert">
              <AppIcon name="close" :size="13" /> {{ error }}
            </p>
            <p class="switch-hint text-tertiary">
              还没有账号？<button type="button" class="link-btn" @click="tab = 'demo'">用演示账号体验</button>
            </p>
          </form>

          <!-- 演示账号：调试与体验入口 -->
          <div v-else key="demo" class="login-form pane-body">
            <p class="demo-title text-tertiary">
              点击角色即填入账号（初始密码 <span class="num demo-pwd">admin123</span>）
            </p>
            <div class="demo-grid">
              <button
                v-for="r in ROLES"
                :key="r.key"
                type="button"
                class="demo-chip"
                :class="{ active: account === r.key }"
                :title="r.desc"
                @click="fill(r.key)"
              >
                <span class="demo-chip-label">{{ r.label }}</span>
                <span class="demo-chip-key num">{{ r.key }}</span>
              </button>
            </div>
            <p class="demo-tip text-tertiary">
              admin 首次登录须修改密码，之后请使用新密码；忘记演示密码可
              <button type="button" class="link-btn" @click="askResetDemo">重置演示数据</button>
            </p>
          </div>
        </PaneSwitch>

        <ConfirmDialog ref="resetDlg" />

        <p class="foot text-tertiary">连续输错 5 次将锁定账号 10 分钟 · 仅供课程演示</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
/* ── 主栅格：左侧弹性品牌区 + 右侧固定宽度登录卡 ── */
.login-page {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(360px, 27vw, 420px);
  align-items: center;
  gap: clamp(20px, 3vw, 44px);
  min-height: 100vh;
  /* 右内边距比左侧大：登录卡整体略向页面中心收 */
  padding: clamp(28px, 5vh, 56px) calc(clamp(40px, 12vw, 180px) + 5vw) clamp(28px, 5vh, 56px)
    clamp(32px, 7vw, 96px);
}

/* ── 左：品牌区 ── */
.login-brand {
  align-self: stretch;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 40px;
  min-height: 520px;
  animation: lg-slide-left 600ms var(--ease-standard) backwards;
}
.brand-head {
  display: flex;
  align-items: center;
  gap: 14px;
}
.brand-mark {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  background: var(--accent);
  color: var(--on-accent);
  box-shadow: 0 6px 24px rgba(var(--accent-rgb), 0.45);
}
.brand-name,
.brand-hero {
  font-weight: 700;
  letter-spacing: 0.02em;
  background: linear-gradient(92deg, #ffffff, var(--accent-to) 78%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.brand-name {
  font-size: clamp(26px, 2.6vw, 34px);
  line-height: 1;
}
.brand-core {
  display: grid;
  gap: 20px;
  justify-items: start;
}
.brand-hero {
  margin: 0;
  font-size: clamp(34px, 3.6vw, 50px);
  line-height: 1.3;
  animation: lg-text-rise 800ms var(--ease-standard) backwards;
}
.brand-hero-desc {
  max-width: 460px;
  margin: 0;
  color: var(--text-secondary);
  font-size: 15px;
  line-height: 1.7;
  animation: lg-text-rise 800ms var(--ease-standard) 120ms backwards;
}
.brand-highlights {
  display: grid;
  gap: 10px;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}
.brand-chip {
  display: flex;
  align-items: center;
  gap: 10px;
  width: fit-content;
  max-width: 100%;
  padding: 9px 16px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
  color: var(--text-primary);
  font-size: var(--fs-13);
  box-shadow: 0 6px 18px rgba(4, 10, 22, 0.18);
  /* 亮点胶囊弹性划入，三条错峰 */
  animation: lg-chip-spring 620ms var(--ease-spring) calc(100ms + var(--i) * 90ms) backwards;
}
.chip-ico {
  display: grid;
  place-items: center;
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: rgba(var(--accent-rgb), 0.24);
  color: var(--accent-to);
}
.brand-foot {
  color: var(--text-tertiary);
  font-size: var(--fs-12);
  animation: rm-fade 700ms var(--ease-standard) 500ms backwards;
}

/* ── 右：亚克力登录卡 ── */
.login-panel {
  display: grid;
  place-items: center;
}
.login-card {
  position: relative;
  width: 100%;
  padding: 34px 26px 24px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 22px;
  background: rgba(14, 19, 36, 0.62);
  -webkit-backdrop-filter: blur(22px) saturate(125%);
  backdrop-filter: blur(22px) saturate(125%);
  box-shadow:
    0 30px 80px rgba(4, 10, 22, 0.5),
    inset 0 1px 0 rgba(255, 255, 255, 0.1);
  animation: lg-card-rise 600ms var(--ease-standard) 180ms backwards;
}
.login-card.shake { animation: card-shake 420ms var(--ease-standard); }
@keyframes card-shake {
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-9px); }
  40% { transform: translateX(8px); }
  60% { transform: translateX(-5px); }
  80% { transform: translateX(3px); }
}
.brand-compact {
  display: none;
  align-items: center;
  gap: 10px;
  margin-bottom: 18px;
}
.brand-compact .brand-mark {
  width: 34px;
  height: 34px;
  border-radius: 10px;
}
.brand-compact-name {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: 0.04em;
}
.login-card-title {
  margin: 0;
  font-size: 21px;
  font-weight: 600;
  letter-spacing: 0.02em;
  animation: lg-text-rise 550ms var(--ease-standard) 320ms backwards;
}
.login-subline {
  margin: 5px 0 0;
  color: var(--text-tertiary);
  font-size: var(--fs-12);
  animation: rm-fade 500ms var(--ease-standard) 400ms backwards;
}
/* 页签控件撑满卡片：类名落在分段器根元素上，这里直接覆盖它的玻璃卡外观（本卡自带亚克力底） */
.login-tabs {
  width: 100%;
  margin: 18px 0 16px;
  border-color: transparent;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.08);
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  box-shadow: none;
  animation: rm-fade 500ms var(--ease-standard) 400ms backwards;
}
.login-tabs :deep(.seg-item) {
  flex: 1;
  justify-content: center;
}

/* 页签内容：两个页签给同一最小高度，切换时卡片不跳 */
.login-body {
  min-height: 266px; /* = 演示账号页签的自然高度（两个页签里较高的那个） */
  animation: rm-fade 500ms var(--ease-standard) 480ms backwards;
}
.login-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* 图标输入框：未输入时标签在框内，聚焦或有内容后缩小上移、骑到上边框上 */
.login-field {
  --line-c: rgba(255, 255, 255, 0.14);
  --gap-s: 0px; /* 上边框缺口：标签浮起时才展开（标签固定两个汉字，宽度已知） */
  --gap-e: 0px;
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 46px;
  padding: 0 13px;
  border: 1px solid var(--line-c);
  border-top-color: transparent; /* 上边框交给 ::before，中间留出标签缺口 */
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.06);
  transition:
    border-color var(--dur-micro) var(--ease-standard),
    background-color var(--dur-micro) var(--ease-standard),
    box-shadow var(--dur-micro) var(--ease-standard);
}
.login-field::before {
  content: "";
  position: absolute;
  top: -1px;
  left: -1px;
  right: -1px;
  height: 1px;
  border-radius: 12px 12px 0 0;
  background: linear-gradient(
    to right,
    transparent 0,
    var(--line-c) 7px,
    var(--line-c) var(--gap-s),
    transparent var(--gap-s),
    transparent var(--gap-e),
    var(--line-c) var(--gap-e),
    var(--line-c) calc(100% - 7px),
    transparent 100%
  );
  pointer-events: none;
  transition: background var(--dur-micro) var(--ease-standard);
}
.login-field:hover { --line-c: rgba(255, 255, 255, 0.26); background: rgba(255, 255, 255, 0.08); }
.login-field:focus-within {
  --line-c: rgba(var(--accent-rgb), 0.7);
  --gap-s: 36px;
  --gap-e: 63px;
  background: rgba(255, 255, 255, 0.08);
  box-shadow: 0 0 0 3px rgba(var(--accent-rgb), 0.22);
}
.login-field:has(.field-input:not(:placeholder-shown)) {
  --gap-s: 36px;
  --gap-e: 63px;
}
.field-ico {
  flex: none;
  color: var(--text-tertiary);
  transition: color var(--dur-micro) var(--ease-standard);
}
.login-field:focus-within .field-ico { color: var(--accent-to); }
.field-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  font-size: var(--fs-14);
  font-family: inherit;
}
.field-input:focus { outline: none; }
/* 空且未聚焦时标签就是提示，占位示例文字隐藏；聚焦后标签上浮，再露出示例 */
.field-input::placeholder { color: transparent; transition: color var(--dur-micro) var(--ease-standard); }
.login-field:focus-within .field-input::placeholder { color: var(--text-tertiary); }
.float-label {
  position: absolute;
  top: 50%;
  left: 39px;
  margin-top: -0.5em;
  color: var(--text-tertiary);
  font-size: var(--fs-13);
  line-height: 1;
  pointer-events: none;
  transform-origin: left center;
  transition:
    transform 200ms var(--ease-standard),
    color var(--dur-micro) var(--ease-standard);
}
/* 46px 高的输入框：上移 23px 正好骑到上边框上 */
.login-field:focus-within .float-label,
.login-field:has(.field-input:not(:placeholder-shown)) .float-label {
  color: var(--accent-to);
  transform: translateY(-23px) scale(0.82);
}
.login-eye {
  display: grid;
  place-items: center;
  flex: none;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
  transition:
    color var(--dur-micro) var(--ease-standard),
    background-color var(--dur-micro) var(--ease-standard);
}
.login-eye:hover { color: var(--text-primary); background: rgba(255, 255, 255, 0.08); }

.form-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 2px;
}
.row-note { font-size: var(--fs-12); }
.login-submit {
  width: 100%;
  height: 46px;
  margin-top: 6px;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.08em;
}
.switch-hint {
  margin: auto 0 0;
  padding-top: 12px;
  font-size: var(--fs-12);
  text-align: center;
}
.login-error {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid rgba(248, 113, 113, 0.35);
  background: rgba(248, 113, 113, 0.1);
  color: var(--danger);
  font-size: var(--fs-13);
}

/* 演示账号页签 */
.demo-title {
  margin: 0 0 2px;
  font-size: var(--fs-12);
  line-height: 1.6;
}
.demo-pwd { color: var(--accent-to); }
.demo-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.demo-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 9px 12px;
  border: 1px solid var(--glass-border);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-secondary);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background-color var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard),
    color var(--dur-micro) var(--ease-standard);
}
.demo-chip:hover { background: rgba(255, 255, 255, 0.1); color: var(--text-primary); }
.demo-chip.active {
  border-color: rgba(var(--accent-rgb), 0.55);
  background: rgba(var(--accent-rgb), 0.16);
  color: var(--accent-to);
}
.demo-chip-label {
  font-size: var(--fs-13);
  white-space: nowrap;
}
.demo-chip-key {
  font-size: var(--fs-12);
  color: var(--text-tertiary);
  white-space: nowrap;
}
.demo-chip.active .demo-chip-key { color: var(--accent-to); }
.demo-tip {
  margin: 2px 0 0;
  font-size: var(--fs-12);
  line-height: 1.7;
}
.link-btn {
  padding: 0;
  border: none;
  background: none;
  color: var(--accent-to);
  font-size: inherit;
  font-family: inherit;
  cursor: pointer;
}
.link-btn:hover { text-decoration: underline; }

.foot {
  margin: 14px 0 0;
  font-size: var(--fs-12);
  text-align: center;
}

/* ── 入场动效：品牌区滑入 → 主文案模糊浮现 → 亮点胶囊弹性划入 → 卡片升起后卡内级联 ──
   降级规则见 styles/motion.css 的两段降级块 */
@keyframes lg-slide-left {
  from { opacity: 0; transform: translateX(-30px); }
  to { opacity: 1; transform: none; }
}
@keyframes lg-card-rise {
  from { opacity: 0; transform: translateY(30px) scale(0.97); }
  to { opacity: 1; transform: none; }
}
@keyframes lg-chip-spring {
  from { opacity: 0; transform: translateX(-34px) scale(0.92); }
  60% { opacity: 1; }
  to { opacity: 1; transform: none; }
}
@keyframes lg-text-rise {
  from { opacity: 0; transform: translateY(16px); filter: blur(8px); }
  to { opacity: 1; transform: none; filter: blur(0); }
}

/* 键盘焦点可见 */
.login-page :is(button, input):focus-visible {
  outline: 2px solid var(--accent-to);
  outline-offset: 2px;
}

/* 窄屏：折叠品牌区，卡片居中 */
@media (max-width: 900px) {
  .login-page {
    grid-template-columns: minmax(0, 1fr);
    padding: clamp(16px, 5vw, 32px);
  }
  .login-brand { display: none; }
  .login-card {
    width: min(100%, 420px);
    padding: clamp(24px, 4vh, 34px) clamp(18px, 5vw, 28px) clamp(18px, 3vh, 26px);
  }
  .brand-compact { display: flex; }
}
@media (max-width: 520px) {
  .form-row { flex-direction: column; align-items: flex-start; }
  .demo-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
