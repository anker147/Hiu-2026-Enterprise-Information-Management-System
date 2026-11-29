import { defineStore } from 'pinia';
import { computed, watch } from 'vue';

const FX_KEY = 'eims.effects';

/**
 * 全局应用状态：特效开关（PRD §6.7 降级）+ 当前用户（mock，待 API 对接）
 */
export const useAppStore = defineStore('app', {
  state: () => ({
    fxOn: localStorage.getItem(FX_KEY) !== 'off',
    fpsOk: true, // 全局帧率探针：严重饥饿时关闭路由过渡（PRD §6.7 低帧率降级）
    // 粒子场模式：live → static（低帧/无WebGL降级）→ off
    particleMode: 'live',
    user: null, // { id, name, role, deptName } —— 登录后由 API 填充，现为 mock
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
    logout() {
      this.user = null;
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

/** mock 用户（PRD：前端先 mock 数据跑 UI，D1 契约冻结后替换为 API） */
export function mockLogin(account) {
  return {
    id: 1,
    name: account || '管理员',
    role: 'admin',
    roleLabel: '管理员',
    deptName: '管理部',
    position: '系统管理员',
  };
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
