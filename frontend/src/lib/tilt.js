/**
 * v-tilt 指令（PRD §6.5 #3）：卡片 3D 倾斜 ±6° + 流光高光跟随
 * - perspective(800px)，随鼠标位置 tilt，离开时 spring 回弹
 * - 同步写 --mx/--my（百分比），供 .glass-card::after 流光消费
 * - reduced-motion / 应用特效关闭时自动禁用
 */
const MAX_TILT = 6; // deg

function allowed() {
  if (typeof window === 'undefined') return false;
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const vTilt = {
  mounted(el, binding) {
    if (!allowed() || binding.value === false) return;
    let raf = 0;
    let latest = null;

    const apply = () => {
      raf = 0;
      if (!latest) return;
      const rect = el.getBoundingClientRect();
      const px = (latest.clientX - rect.left) / rect.width;
      const py = (latest.clientY - rect.top) / rect.height;
      const rx = (0.5 - py) * MAX_TILT * 2;
      const ry = (px - 0.5) * MAX_TILT * 2;
      el.style.transform = `perspective(800px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-2px)`;
      el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
      el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    };

    const onMove = (e) => {
      latest = e;
      el.style.transition = 'transform 80ms linear';
      if (!raf) raf = requestAnimationFrame(apply);
    };

    const onLeave = () => {
      latest = null;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      // 离场用 spring 回弹（PRD §6.5 缓动令牌）
      el.style.transition = 'transform 480ms var(--ease-spring)';
      el.style.transform = 'perspective(800px) rotateX(0deg) rotateY(0deg) translateY(0)';
    };

    el.__tiltCleanup = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      if (raf) cancelAnimationFrame(raf);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
  },
  unmounted(el) {
    el.__tiltCleanup && el.__tiltCleanup();
  },
};
