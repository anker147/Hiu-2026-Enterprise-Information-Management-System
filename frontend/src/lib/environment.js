import { ref, watch, onMounted, onUnmounted } from 'vue';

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
