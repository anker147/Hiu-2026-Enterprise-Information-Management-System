import { ref, watch, onUnmounted } from 'vue';
import { prefersReducedMotion } from './environment';

/**
 * 数字滚动（PRD §6.5 #6）：600ms ease-out count-up
 * - reduced-motion 时直接置终值
 */
export function useCountUp(source, { duration = 600 } = {}) {
  const display = ref(0);
  let raf = 0;

  function run() {
    cancelAnimationFrame(raf);
    const to = Number(source.value) || 0;
    if (prefersReducedMotion()) { display.value = to; return; }
    const from = display.value;
    const start = performance.now();
    const tick = (t) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3); // ease-out cubic
      display.value = Math.round(from + (to - from) * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  watch(source, run, { immediate: true });
  onUnmounted(() => cancelAnimationFrame(raf));
  return display;
}
