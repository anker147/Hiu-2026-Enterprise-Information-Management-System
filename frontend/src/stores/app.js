import { defineStore } from 'pinia';
import { computed, watch } from 'vue';
import * as api from '../api/endpoints';
import { mapSession } from '../api/dto';
import { useOrgStore } from './org';
import { useToastStore } from './toast';
import { resetSessionData } from '../api/sessionReset';

const FX_KEY = 'eims.effects';
const SESSION_KEY = 'eims.session.v1';

/**
 * 会话缓存：只在「刷新瞬间」用于避免白屏，真实登录态由服务端 Cookie 判定（GET /auth/me）。
 * 记住登录状态与否由服务端 Cookie 的 Max-Age 决定，前端不再自己算过期时间。
 */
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
  try {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}
function readRemember() {
  try {
    return localStorage.getItem(SESSION_KEY) != null;
  } catch {
    return false;
  }
}

/** 登录探测去重：并发调用只发一次 GET /auth/me */
let restorePromise = null;

/**
 * 全局应用状态：特效开关（PRD §6.7 降级）+ 当前用户与会话（服务端 Cookie 会话）。
 */
export const useAppStore = defineStore('app', {
  state: () => ({
    fxOn: localStorage.getItem(FX_KEY) !== 'off',
    fpsOk: true, // 全局帧率探针：严重饥饿时关闭路由过渡（PRD §6.7 低帧率降级）
    // 粒子场模式：live → static（低帧/无WebGL降级）→ off
    particleMode: 'live',
    user: readSession(), // { id, name, role, roleLabel, deptName, position, username, mustChangePwd }
    ready: false, // 是否已经与服务端对过账（路由守卫据此决定要不要阻塞）
    pendingOldPassword: '', // 改密流程里的旧口令（服务端改密接口需要它）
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
     * 与服务端对账会话（PRD §4.1）：路由守卫每次进入前调用，首次会真正请求 GET /auth/me。
     * 角色被调整、账号停用或员工离职后，本接口反映最新状态，前端据此强制下线。
     */
    async restore() {
      if (this.ready) return this.isLoggedIn;
      if (restorePromise) return restorePromise;
      restorePromise = (async () => {
        try {
          const res = await api.auth.me();
          const user = mapSession(res.user, res.must_change_pwd);
          const remember = readRemember();
          this.user = user;
          saveSession(user, remember);
          this.ready = true;
          return true;
        } catch (err) {
          if (err?.status === 401) {
            this.user = null;
            clearSession();
          }
          // 网络异常时保留缓存会话，避免后端未启动时整站白屏；接口层会给出明确错误
          this.ready = true;
          return this.isLoggedIn;
        } finally {
          restorePromise = null;
        }
      })();
      return restorePromise;
    },

    /** 登录（POST /auth/login）：失败原因由服务端文案决定（密码错 / 账号停用 / 锁定） */
    async login(username, password, remember) {
      try {
        const res = await api.auth.login(username.trim(), password, !!remember);
        // 换号登录：先丢弃上一任账号遗留的内存数据（签到、任务已读、员工档案等），
        // 否则「已加载」标记会让新账号直接读到旧账号的缓存。
        resetSessionData();
        const user = { ...mapSession(res.user, res.must_change_pwd), loginAt: Date.now() };
        this.user = user;
        this.ready = true;
        saveSession(user, remember);
        return { ok: true, user };
      } catch (err) {
        return { ok: false, error: err?.message || '登录失败，请稍后重试' };
      }
    },

    /**
     * 路由前与本地的员工档案对账：角色调整即时生效；账号停用或离职则强制下线。
     * 服务端才是鉴权方，这里只负责把最新档案同步到会话上。
     */
    ensureSession() {
      if (!this.user) return;
      const emp = useOrgStore().employees.find((e) => e.id === this.user.id);
      if (!emp) return; // 档案未加载（无 people.view 的角色）时保持现状
      if (emp.accountState === 'disabled' || emp.state === '离职') {
        this.user = null;
        clearSession();
        return;
      }
      const fresh = {
        ...this.user,
        name: emp.name,
        role: emp.role,
        roleLabel: emp.roleLabel,
        deptName: emp.dept,
        position: emp.position,
        username: emp.username,
        avatar: emp.avatar || '',
        mustChangePwd: !!emp.mustChangePwd,
      };
      if (JSON.stringify(fresh) !== JSON.stringify(this.user)) {
        this.user = fresh;
        saveSession(fresh, readRemember());
      }
    },

    /**
     * 校验旧口令。服务端没有独立的「校验口令」接口，改密接口需要同时给出新旧口令，
     * 所以这里先记住待校验的口令，真正的一致性校验由 POST /auth/password 完成。
     * 返回 true 表示「可以继续改密流程」，错误由 setPassword 反馈。
     */
    async verifyPassword(password) {
      this.pendingOldPassword = password;
      return true;
    },

    /**
     * 修改口令（POST /auth/password）：服务端用 Argon2id 重算摘要并吊销该账号全部会话，
     * 因此成功后必须重新登录 —— 这里主动清理本地会话并回登录页。
     */
    async changePassword(newPassword, actor) {
      const old = this.pendingOldPassword || '';
      try {
        await api.auth.changePassword(old, newPassword);
        this.pendingOldPassword = '';
        if (actor) {
          const emp = useOrgStore().employees.find((e) => e.id === actor.id);
          if (emp) emp.mustChangePwd = false;
        }
        if (this.user) this.user.mustChangePwd = false;
        this.user = null;
        clearSession();
        this.ready = false;
        resetSessionData();
        useToastStore().success('密码已更新，请用新密码重新登录');
        if (!/^#\/login/.test(location.hash)) location.hash = '#/login';
        return { ok: true };
      } catch (err) {
        const message = err?.code === 'INVALID_CREDENTIALS' || err?.status === 401
          ? '当前密码不正确'
          : err?.message || '修改密码失败';
        useToastStore().error(message);
        return { ok: false, error: message };
      }
    },

    /** 登出：清本地会话与全部按账号缓存，服务端吊销 Cookie（幂等，失败也不阻塞） */
    logout() {
      this.user = null;
      this.ready = false;
      clearSession();
      resetSessionData();
      api.auth.logout().catch(() => {});
    },

    /** 401 兜底：会话失效时由 API 层回调 */
    onSessionExpired() {
      if (!this.user) return;
      this.user = null;
      this.ready = false;
      clearSession();
      resetSessionData();
      useToastStore().info('登录已过期，请重新登录');
      if (!/^#\/login/.test(location.hash)) location.hash = '#/login';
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
