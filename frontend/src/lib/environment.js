import { ref, readonly, watch, onMounted, onUnmounted } from 'vue';

/** 系统级"减少动效"偏好（PRD §6.7 降级条件 1），响应式 */
const prefersReduced = ref(false);
let mq = null;
let handler = null;

export function watchReducedMotion() {
  if (typeof window === 'undefined' || mq) return;
  mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  prefersReduced.value = mq.matches;
  handler = (e) => { prefersReduced.value = e.matches; };
  mq.addEventListener('change', handler);
}

export function prefersReducedMotion() {
  return prefersReduced.value;
}

/** 页面可见性（响应式）：后台标签页里 requestAnimationFrame 不出帧，过渡会停在半途 */
const docHidden = ref(typeof document !== 'undefined' && document.hidden);
let visBound = false;

export function watchVisibility() {
  if (typeof document === 'undefined' || visBound) return;
  visBound = true;
  document.addEventListener('visibilitychange', () => {
    docHidden.value = document.hidden;
  });
}

/** 页面不可见时跳过过渡：切换同步完成，回到前台不会停在「旧页已走、新页未到」的半途 */
export function useDocHidden() {
  return readonly(docHidden);
}

/**
 * 组件内便捷：当前是否允许播放动效（应用特效开关 + 系统偏好 双闸门）。
 * 返回只读 ref；开关变化时自动更新。
 */
export function useMotionAllowed(fxOn) {
  const allowed = ref(fxOn.value && !prefersReduced.value);
  const update = () => { allowed.value = fxOn.value && !prefersReduced.value; };
  const stop = watch(fxOn, update);
  const stopMq = watch(prefersReduced, update);
  onMounted(update);
  onUnmounted(() => { stop(); stopMq(); });
  return allowed;
}
