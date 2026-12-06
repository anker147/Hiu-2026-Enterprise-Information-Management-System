import { createApp, watch } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import router from './router';
import { useAppStore, bindFxClass } from './stores/app';
import { usePrefsStore } from './stores/prefs';
import { applyTheme } from './lib/theme';
import { watchReducedMotion, watchVisibility } from './lib/environment';
import { vTilt } from './lib/tilt';
import { vPaneFlash } from './lib/paneFlash';

import './styles/tokens.css';
import './styles/base.css';
import './styles/glass.css';
import './styles/motion.css';

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);

watchReducedMotion();
watchVisibility();
const appStore = useAppStore();
bindFxClass(appStore);

// 系统调色板（PRD §4.9 个人偏好）：挂载前同步应用一次，刷新不闪色；之后偏好或登录账号变化时即时应用
const prefsStore = usePrefsStore();
watch(
  () => prefsStore.owner.theme,
  (theme) => applyTheme(theme),
  { deep: true, immediate: true },
);

// 全局帧率探针（PRD §6.7）：启动后 1.2s 内平均帧率 < 20 判定严重饥饿 → 路由切到轻量档。
// 后台标签页不出帧、探针得不出结论，所以每次页面回到可见时重新探测（旧一轮的结论作废）
(function probeFps() {
  let runId = 0;
  const probe = () => {
    const id = ++runId;
    let frames = 0;
    let start = 0;
    let concluded = false;
    const step = (t) => {
      if (id !== runId) return; // 已被新一轮取代
      if (!start) start = t;
      frames += 1;
      if (t - start < 1200) requestAnimationFrame(step);
      else {
        concluded = true;
        appStore.setFpsOk(frames / ((t - start) / 1000) >= 20);
      }
    };
    requestAnimationFrame(step);
    // 兜底：仅当探针自身被饿死、3s 内没能得出结论时才视作饥饿（不覆盖已经得出的正常结论）
    setTimeout(() => { if (id === runId && !concluded) appStore.setFpsOk(false); }, 3000);
  };
  probe();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) probe(); });
})();

app.use(router);
app.directive('tilt', vTilt);
app.directive('pane-flash', vPaneFlash);
app.mount('#app');
