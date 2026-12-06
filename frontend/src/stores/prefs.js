import { defineStore } from 'pinia';
import { useAppStore } from './app';
import { DEFAULT_THEME } from '../lib/theme';

/**
 * 个人偏好（按账号保存，localStorage: eims.prefs.v1）：工作台小组件布局 + 系统调色板。
 * - 登录页没有账号：读写「游客」偏好，不落到任何账号上
 * - 偏好不是演示数据：「重置演示数据」不清除本键
 * - 接 API 后换 PUT /api/v1/users/me/preferences（PRD §4.9 个人中心），字段保持同名
 */
const KEY = 'eims.prefs.v1';

export { KEY as PREFS_KEY, DEFAULT_THEME };
export const DEFAULT_DASHBOARD = Object.freeze({ preset: 'balanced', hidden: [], sizes: {} });

function fresh(defaults) {
  return JSON.parse(JSON.stringify(defaults));
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    const data = raw ? JSON.parse(raw) : {};
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

export const usePrefsStore = defineStore('prefs', {
  state: () => ({
    all: load(), // { [员工id]: { dashboard, theme } }
    guest: { dashboard: fresh(DEFAULT_DASHBOARD), theme: fresh(DEFAULT_THEME) },
  }),

  getters: {
    /**
     * 当前偏好对象：已登录取本人条目（首次访问时建一条默认值），否则取游客偏好。
     * 用普通函数（内部要用 this）；返回的是 store 里的响应式对象，组件可直接读取其字段。
     */
    owner() {
      const id = useAppStore().user?.id;
      if (!id) return this.guest;
      if (!this.all[id]) this.all[id] = { dashboard: fresh(DEFAULT_DASHBOARD), theme: fresh(DEFAULT_THEME) };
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
    /** 局部更新并落盘：patch('dashboard', { preset: 'library' }) */
    patch(section, value) {
      Object.assign(this.owner[section], value);
      this.persist();
    },
    resetDashboard() {
      Object.assign(this.owner.dashboard, fresh(DEFAULT_DASHBOARD));
      this.persist();
    },
    resetTheme() {
      Object.assign(this.owner.theme, fresh(DEFAULT_THEME));
      this.persist();
    },
    persist() {
      try {
        localStorage.setItem(KEY, JSON.stringify(this.all));
      } catch {
        /* 存储不可用（隐私模式 / 配额满）：偏好仅在本次会话内生效 */
      }
    },
  },
});
