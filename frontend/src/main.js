import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import router from './router';
import { useAppStore, bindFxClass } from './stores/app';
import { watchReducedMotion } from './lib/environment';
import { vTilt } from './lib/tilt';

import './styles/tokens.css';
import './styles/base.css';
import './styles/glass.css';
import './styles/motion.css';

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);

watchReducedMotion();
const appStore = useAppStore();
bindFxClass(appStore);

// 全局帧率探针（PRD §6.7）：启动 1.2s 内平均帧间隔 > 50ms 判定严重饥饿 → 关闭路由过渡
(function probeFps() {
  let frames = 0;
  let start = 0;
  const step = (t) => {
    if (!start) start = t;
    frames += 1;
    if (t - start < 1200) requestAnimationFrame(step);
    else appStore.setFpsOk(frames / ((t - start) / 1000) >= 20);
  };
  requestAnimationFrame(step);
  setTimeout(() => appStore.setFpsOk(false), 3000); // 兜底：探针本身被饿死则视作饥饿
})();

app.use(router);
app.directive('tilt', vTilt);
app.mount('#app');
