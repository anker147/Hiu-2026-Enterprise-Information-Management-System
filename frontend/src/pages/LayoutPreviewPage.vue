<script setup>
import { ref, onMounted } from 'vue';
import { buildGraph, forceLayout, stats } from '../lib/relevance/graph';
import { folders, files } from '../mock/data';

/**
 * 力导向布局预览（临时页，用于对比现有固定排布暗场板）
 * 算法：lib/relevance/graph.js 的 forceLayout（分类锚点 + 分层半径）
 * 渲染：Canvas 2D，节点大小按度数，双向关联金色
 */
const canvasEl = ref(null);
const info = ref('');

const COLORS = {
  core: '#C9B8FF',
  folder: '#5EEAD4',
  doc: '#38BDF8',
  tag: '#98A6A1',
  ghost: '#FBBF24',
};
const EDGE = {
  contain: 'rgba(190,235,220,0.10)',
  ref: 'rgba(190,235,220,0.34)',
  tag: 'rgba(190,235,220,0.09)',
  resonance: 'rgba(232,196,140,0.55)',
};

onMounted(() => {
  const canvas = canvasEl.value;
  const ctx = canvas.getContext('2d');
  const graph = buildGraph({ folders, files });
  // 画布 2.2:1 宽幅，布局纵向压扁以填充（避免圆形布局在宽画布中央缩成一坨）
  const layout = forceLayout(graph, { folders, yRatio: 0.52 });
  const s = stats(graph);
  info.value = `${graph.nodes.length} 节点 · ${graph.links.length} 边 · ${s.mutual} 组双向`;

  const draw = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // 适配：把布局包围盒装进画布
    const pts = Object.values(layout);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;
    const pad = 90;
    const scale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const px = (id) => {
      const p = layout[id];
      return [W / 2 + (p[0] - cx) * scale, H / 2 + (p[1] - cy) * scale];
    };

    // 边
    for (const l of graph.links) {
      const [x1, y1] = px(l.a);
      const [x2, y2] = px(l.b);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = EDGE[l.kind] || 'rgba(190,235,220,0.1)';
      ctx.lineWidth = l.kind === 'resonance' ? 1.6 : l.kind === 'ref' ? 1.1 : 0.7;
      if (l.kind === 'resonance') ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 节点
    for (const n of graph.nodes) {
      const [x, y] = px(n.id);
      const r =
        n.kind === 'core' ? 15
          : n.kind === 'folder' ? 9
            : n.kind === 'tag' ? 3.4
              : n.kind === 'ghost' ? 4.5
                : 4.5 + Math.min(n.deg, 10) * 0.55;
      const color = COLORS[n.kind] || '#38BDF8';
      // 辉光
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
      g.addColorStop(0, color + '66');
      g.addColorStop(1, color + '00');
      ctx.beginPath();
      ctx.arc(x, y, r * 3.2, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      // 实心
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      if (n.kind === 'core' || n.kind === 'folder') {
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      // 标签：核心/分类/高连接文档
      if (n.kind === 'core' || n.kind === 'folder' || (n.kind === 'doc' && n.deg >= 4)) {
        const text = n.kind === 'core' ? '资料库' : (n.short || n.title).slice(0, 18);
        ctx.font = `${n.kind === 'core' ? '600 13px' : '11px'} "PingFang SC","Microsoft YaHei",sans-serif`;
        ctx.textAlign = 'center';
        // 暗色描边：标签重叠时仍可读
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(6,16,9,0.92)';
        ctx.strokeText(text, x, y + r + 13);
        ctx.fillStyle = n.kind === 'core' ? 'rgba(240,235,255,0.97)' : 'rgba(235,244,240,0.9)';
        ctx.fillText(text, x, y + r + 13);
      }
    }
  };

  draw();
  const ro = new ResizeObserver(() => draw());
  ro.observe(canvas);
  window.__previewRo = ro;
});
</script>

<template>
  <div class="preview">
    <div class="head">
      <div>
        <h1 class="title">力导向布局预览</h1>
        <p class="sub text-tertiary">forceLayout 算法 · 分类锚点约束 · {{ info }}（临时预览页，未接入正式界面）</p>
      </div>
      <div class="legend">
        <span><i style="background: #C9B8FF"></i>资料库</span>
        <span><i style="background: #5EEAD4"></i>分类</span>
        <span><i style="background: #38BDF8"></i>文档</span>
        <span><i style="background: #98A6A1"></i>标签</span>
        <span><i style="background: #FBBF24"></i>未收录</span>
        <span class="gold"><b></b>双向共振</span>
      </div>
    </div>
    <div class="board">
      <div class="dots" aria-hidden="true"></div>
      <canvas ref="canvasEl" class="cv"></canvas>
    </div>
  </div>
</template>

<style scoped>
.preview {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  padding-top: var(--sp-2);
}
.head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.title { margin: 0; font-size: var(--fs-20); font-weight: 600; }
.sub { margin: 4px 0 0; font-size: var(--fs-13); }
.legend { display: flex; gap: 14px; flex-wrap: wrap; font-size: var(--fs-12); color: var(--text-secondary); }
.legend span { display: inline-flex; align-items: center; gap: 5px; }
.legend i { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
.legend .gold b { width: 16px; height: 0; border-top: 1.5px dashed #E8C48C; display: inline-block; }

.board {
  position: relative;
  height: calc(100vh - 210px);
  min-height: 520px;
  border-radius: var(--radius-card);
  overflow: hidden;
  background:
    radial-gradient(900px 520px at 50% 45%, #0E1D19 0%, transparent 62%),
    linear-gradient(155deg, #0A1713 0%, #061009 65%, #050D0B 100%);
  isolation: isolate;
}
.dots {
  position: absolute;
  inset: 0;
  background-image: radial-gradient(rgba(190, 235, 220, 0.12) 0.5px, transparent 0.7px);
  background-size: 24px 24px;
  -webkit-mask-image: radial-gradient(80% 90% at 50% 50%, rgba(0, 0, 0, 0.55), transparent 92%);
  mask-image: radial-gradient(80% 90% at 50% 50%, rgba(0, 0, 0, 0.55), transparent 92%);
  pointer-events: none;
}
.cv { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
</style>
