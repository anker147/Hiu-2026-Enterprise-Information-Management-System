import { defineStore } from 'pinia';
import { computed, watch } from 'vue';
import { DEMO_PASSWORD } from '../mock/data';
import { hashSecret } from '../lib/hash';
import { useLogStore } from './logs';
import { useOrgStore } from './org';
import { useToastStore } from './toast';

const FX_KEY = 'eims.effects';
const SESSION_KEY = 'eims.session.v1';
const LOCK_KEY = 'eims.login.lock.v1';
const MAX_FAILS = 5;
const LOCK_MS = 10 * 60 * 1000;
/** 会话默认 12h 过期（PRD §2 技术选型）；mock 阶段按登录时间在前端判断，接 API 后由服务端会话决定 */
const SESSION_MS = 12 * 60 * 60 * 1000;

/** 会话恢复：localStorage = 勾选「记住登录状态」；sessionStorage = 仅当前标签页（刷新不掉线） */
function readSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    const v = raw ? JSON.parse(raw) : null;
    return v && v.id ? v : null;
  } catch {
    return null;
  }
}
function saveSession(user, remember) {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
    (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(user));
  } catch {
    // 存储不可用时仅保留内存会话
  }
}
function clearSession() {
  saveSession(null, false);
}
function readLocks() {
  try {
    return JSON.parse(localStorage.getItem(LOCK_KEY)) || {};
  } catch {
    return {};
  }
}
function writeLocks(locks) {
  try {
    localStorage.setItem(LOCK_KEY, JSON.stringify(locks));
  } catch {
    // ignore
  }
}
const sessionOf = (emp) => ({
  id: emp.id,
  name: emp.name,
  role: emp.role,
  roleLabel: emp.roleLabel,
  deptName: emp.dept,
  position: emp.position,
  username: emp.username,
  mustChangePwd: !!emp.mustChangePwd, // 首次登录强制改密（PRD §4.1）
});

/**
 * 全局应用状态：特效开关（PRD §6.7 降级）+ 当前用户与会话（mock，待 API 对接）
 */
export const useAppStore = defineStore('app', {
  state: () => ({
    fxOn: localStorage.getItem(FX_KEY) !== 'off',
    fpsOk: true, // 全局帧率探针：严重饥饿时关闭路由过渡（PRD §6.7 低帧率降级）
    // 粒子场模式：live → static（低帧/无WebGL降级）→ off
    particleMode: 'live',
    user: readSession(), // { id, name, role, roleLabel, deptName, position, username }
  }),
  getters: {
    isLoggedIn: (s) => !!s.user,
  },
  actions: {
    toggleFx() {
      this.fxOn = !this.fxOn;
      localStorage.setItem(FX_KEY, this.fxOn ? 'on' : 'off');
    },
    degradeParticles() {
      if (this.particleMode === 'live') this.particleMode = 'static';
      else this.particleMode = 'off';
    },
    setParticleMode(mode) {
      this.particleMode = mode;
    },
    setFpsOk(v) {
      this.fpsOk = v;
    },
    setUser(u) {
      this.user = u;
    },
    /**
     * 演示登录（PRD §4.1 的 mock 版）：校验账号密码；
     * 连续失败 5 次锁定 10 分钟。限速、哈希校验与会话 Cookie 均由后端实现，接 API 后替换为 POST /auth/login。
     * 新建员工 / 改密后只保存口令摘要（passwordHash），其余演示账号使用统一密码。
     */
    async login(username, password, remember) {
      const logs = useLogStore();
      const input = username.trim();
      const name = input.toLowerCase();
      const locks = readLocks();
      const lock = locks[name];
      if (lock?.until > Date.now()) {
        logs.write('auth', `账号「${input}」登录被拒绝（锁定中）`);
        return { ok: false, error: `失败次数过多，账号已锁定，请 ${Math.ceil((lock.until - Date.now()) / 1000)} 秒后重试` };
      }
      const emp = useOrgStore().accounts.find((e) => e.username.toLowerCase() === name);
      const left = emp?.state === '离职';
      const disabled = emp?.accountState === 'disabled' || left;
      const matched = !!emp && (emp.passwordHash
        ? (await hashSecret(password)) === emp.passwordHash
        : password === DEMO_PASSWORD);
      if (!matched || disabled) {
        const fails = (lock?.fails || 0) + 1;
        const locked = fails >= MAX_FAILS;
        locks[name] = { fails: locked ? 0 : fails, until: locked ? Date.now() + LOCK_MS : 0 };
        writeLocks(locks);
        logs.write('auth', `账号「${input}」登录失败（密码错误 ×${fails}${locked ? '，锁定 10 分钟' : ''}）`);
        return {
          ok: false,
          error: left
            ? '该账号已随离职停用'
            : disabled
              ? '账号已停用，请联系管理员'
              : locked
                ? `连续 ${MAX_FAILS} 次失败，账号已锁定 10 分钟`
                : '账号或密码错误',
        };
      }
      delete locks[name];
      writeLocks(locks);
      this.user = { ...sessionOf(emp), loginAt: Date.now() };
      saveSession(this.user, remember);
      logs.write('auth', `${emp.name} 登录成功`, this.user);
      return { ok: true, user: this.user };
    },
    /** 路由前与会话对账：角色调整即时生效；账号停用或离职则强制下线 */
    ensureSession() {
      if (!this.user) return;
      // 会话过期：清掉会话并提示，随后路由守卫会把用户送回登录页
      if (this.user.loginAt && Date.now() - this.user.loginAt > SESSION_MS) {
        this.user = null;
        clearSession();
        useToastStore().info('登录已过期，请重新登录');
        return;
      }
      const emp = useOrgStore().employees.find((e) => e.id === this.user.id);
      if (!emp || emp.accountState === 'disabled' || emp.state === '离职') {
        this.user = null;
        clearSession();
        return;
      }
      const fresh = { ...sessionOf(emp), loginAt: this.user.loginAt };
      if (JSON.stringify(fresh) !== JSON.stringify(this.user)) {
        let remember = false;
        try {
          remember = localStorage.getItem(SESSION_KEY) != null;
        } catch {
          remember = false;
        }
        this.user = fresh;
        saveSession(fresh, remember);
      }
    },
    /** 校验当前用户口令（个人中心改密时的旧密码校验） */
    async verifyPassword(password) {
      const emp = useOrgStore().employees.find((e) => e.id === this.user?.id);
      if (!emp) return false;
      return emp.passwordHash ? (await hashSecret(password)) === emp.passwordHash : password === DEMO_PASSWORD;
    },
    logout() {
      this.user = null;
      clearSession();
    },
  },
});

/** 挂到 html 根上的特效开关 class（motion.css 消费） */
export function bindFxClass(store) {
  watch(
    () => store.fxOn,
    (on) => document.documentElement.classList.toggle('fx-off', !on),
    { immediate: true },
  );
}

export const nowGreeting = () => {
  const h = new Date().getHours();
  if (h < 6) return '夜深了';
  if (h < 12) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
};

export const formatDate = (d = new Date()) =>
  `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · 周${'日一二三四五六'[d.getDay()]}`;

export const formatTime = (d = new Date()) =>
  [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
