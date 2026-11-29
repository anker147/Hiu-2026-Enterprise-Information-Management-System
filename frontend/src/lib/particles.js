/**
 * 全局背景粒子场（PRD §6.6）
 * - 60–120 粒子，青/紫/粉三色（与极光光斑呼应）
 * - 缓慢漂移 + 鼠标视差（偏移 ≤ 12px，lerp 平滑）
 * - 帧率红线：连续 3s 均值 < 45fps → onDegrade()（切静态星空，由调用方决定）
 * - 页面隐藏暂停；reduced-motion 时只画一帧静态
 */

const PALETTE = ['56, 189, 248', '139, 92, 246', '244, 114, 182']; // aurora-1/2/3

import { prefersReducedMotion } from './environment';

export function createParticleField(canvas, { onDegrade } = {}) {
  const ctx = canvas.getContext('2d');
  let dpr = 1;
  let w = 0;
  let h = 0;
  let particles = [];
  let raf = 0;
  let running = false;
  let mode = 'live'; // live | static | off
  let degraded = false;

  const mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
  const parallax = { x: 0, y: 0 };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    seed();
    if (mode === 'static') drawStatic();
  }

  function seed() {
    const target = Math.max(60, Math.min(120, Math.round((w * h) / 16000)));
    particles = Array.from({ length: target }, () => spawn(true));
  }

  function spawn(anywhere) {
    const color = PALETTE[Math.floor(Math.random() * PALETTE.length)];
    return {
      x: Math.random() * w,
      y: anywhere ? Math.random() * h : -8,
      r: 0.7 + Math.random() * 1.6,
      a: 0.18 + Math.random() * 0.5,
      tw: Math.random() * Math.PI * 2,          // 闪烁相位
      tws: 0.004 + Math.random() * 0.012,       // 闪烁速度
      vx: (Math.random() - 0.5) * 0.12,
      vy: 0.04 + Math.random() * 0.10,
      color,
      depth: 0.35 + Math.random() * 0.65,       // 视差深度
    };
  }

  function step() {
    ctx.clearRect(0, 0, w, h);
    parallax.x += (mouse.x - 0.5) * 12 * 0.5 - parallax.x * 0.04;
    parallax.y += (mouse.y - 0.5) * 12 * 0.5 - parallax.y * 0.04;

    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.tw += p.tws;
      if (p.y > h + 10 || p.x < -12 || p.x > w + 12) Object.assign(p, spawn(false), { x: Math.random() * w });
      const px = p.x + parallax.x * p.depth;
      const py = p.y + parallax.y * p.depth;
      const alpha = p.a * (0.72 + 0.28 * Math.sin(p.tw));
      ctx.beginPath();
      ctx.arc(px, py, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${p.color}, ${alpha.toFixed(3)})`;
      ctx.fill();
    }
  }

  function drawStatic() {
    ctx.clearRect(0, 0, w, h);
    for (const p of particles) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${p.color}, ${p.a.toFixed(3)})`;
      ctx.fill();
    }
  }

  /* —— 帧率红线：3s 滑动窗口均值 < 45fps → 降级（PRD §6.7） —— */
  const dts = [];
  let lastT = 0;
  function loop(t) {
    if (!running) return;
    if (lastT) {
      dts.push(t - lastT);
      if (dts.length > 180) dts.shift();
      if (!degraded && dts.length >= 180) {
        const avgFps = 1000 / (dts.reduce((a, b) => a + b, 0) / dts.length);
        if (avgFps < 45) {
          degraded = true;
          onDegrade && onDegrade();
          return;
        }
      }
    }
    lastT = t;
    step();
    raf = requestAnimationFrame(loop);
  }

  function start() {
    if (running || mode === 'off') return;
    running = true;
    if (mode === 'static' || prefersReducedMotion()) { drawStatic(); return; }
    lastT = 0;
    raf = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function setMode(next) {
    mode = next;
    stop();
    if (mode === 'off') { ctx.clearRect(0, 0, w, h); return; }
    start();
  }

  function onPointerMove(e) {
    mouse.tx = e.clientX / window.innerWidth;
    mouse.ty = e.clientY / window.innerHeight;
    // lerp 由 step() 内消费：目标值直接缓动
    mouse.x += (mouse.tx - mouse.x) * 0.08;
    mouse.y += (mouse.ty - mouse.y) * 0.08;
  }

  const onVisibility = () => {
    if (document.hidden) stop();
    else start();
  };

  window.addEventListener('resize', resize);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);
  resize();
  start();

  return {
    setMode,
    destroy() {
      stop();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
