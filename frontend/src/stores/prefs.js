import { defineStore } from 'pinia';
import * as api from '../api/endpoints';
import { useAppStore } from './app';
import { DEFAULT_THEME } from '../lib/theme';

/**
 * 个人偏好（PRD §4.9）：工作台小组件布局 + 系统调色板，按账号保存在服务端
 * （GET / PUT /users/me/preferences）。localStorage 仅作为刷新瞬间的缓存，
 * 登录页没有账号时读写「游客」偏好，不落到任何账号上。
 */
const KEY = 'eims.prefs.v1';

export { KEY as PREFS_KEY, DEFAULT_THEME };
export const DEFAULT_DASHBOARD = Object.freeze({ preset: 'balanced', hidden: [], sizes: {} });

const clone = (v) => JSON.parse(JSON.stringify(v));

function loadCache() {
  try {
    const raw = localStorage.getItem(KEY);
    const data = raw ? JSON.parse(raw) : {};
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

/** 后端返回可能缺字段：与默认值合并，保证组件读到的结构完整 */
function normalize(src) {
  const s = src && typeof src === 'object' ? src : {};
  return {
    dashboard: {
      preset: s.dashboard?.preset || DEFAULT_DASHBOARD.preset,
      hidden: Array.isArray(s.dashboard?.hidden) ? s.dashboard.hidden : [],
      sizes: s.dashboard?.sizes && typeof s.dashboard.sizes === 'object' ? s.dashboard.sizes : {},
    },
    theme: {
      ...clone(DEFAULT_THEME),
      ...(s.theme && typeof s.theme === 'object' ? s.theme : {}),
    },
  };
}

let saveTimer = 0;

export const usePrefsStore = defineStore('prefs', {
  state: () => ({
    all: loadCache(), // { [员工id]: { dashboard, theme } }
    guest: { dashboard: clone(DEFAULT_DASHBOARD), theme: clone(DEFAULT_THEME) },
    loadedFor: null,
  }),

  getters: {
    /**
     * 当前偏好对象：已登录取本人条目（首次访问时建一条默认值），否则取游客偏好。
     * 返回的是 store 里的响应式对象，组件可直接读取其字段。
     */
    owner() {
      const id = useAppStore().user?.id;
      if (!id) return this.guest;
      if (!this.all[id]) this.all[id] = { dashboard: clone(DEFAULT_DASHBOARD), theme: clone(DEFAULT_THEME) };
      return this.all[id];
    },
  },

  actions: {
    dashboard() {
      return this.owner.dashboard;
    },
    theme() {
      return this.owner.theme;
    },
    /** 从服务端拉当前账号的偏好 */
    async load() {
      const { useAppStore } = await import('./app');
      const id = useAppStore().user?.id;
      if (!id || this.loadedFor === id) return this.owner;
      try {
        const res = await api.prefs.get();
        const next = normalize(res);
        this.all = { ...this.all, [id]: next };
        this.loadedFor = id;
        this.persist();
      } catch {
        // 读取失败时沿用本地缓存 / 默认值，不阻塞页面
      }
      return this.owner;
    },
    /** 局部更新并保存：patch('dashboard', { preset: 'library' }) */
    patch(section, value) {
      const target = this.owner[section] || (this.owner[section] = {});
      Object.assign(target, value);
      this.persist();
    },
    resetDashboard() {
      Object.assign(this.owner.dashboard, clone(DEFAULT_DASHBOARD));
      this.persist();
    },
    resetTheme() {
      Object.assign(this.owner.theme, clone(DEFAULT_THEME));
      this.persist();
    },
    /** 先写本地缓存（即时生效），再防抖写服务端 */
    persist() {
      try {
        localStorage.setItem(KEY, JSON.stringify(this.all));
      } catch {
        /* 存储不可用（隐私模式 / 配额满）：偏好仅在本次会话内生效 */
      }
      const id = useAppStore().user?.id;
      if (!id) return;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        const snapshot = this.all[id];
        if (!snapshot) return;
        api.prefs.save({
          dashboard: snapshot.dashboard,
          theme: snapshot.theme,
        }).catch(() => {
          /* 保存失败不打断交互；下次改动会重试 */
        });
      }, 400);
    },
  },
});
