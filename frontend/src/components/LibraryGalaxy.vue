<script setup>
import { ref, computed, onMounted, onUnmounted, watch, useId } from 'vue';
import { buildGraph, forceLayout, stats, askGraph } from '../lib/relevance/graph';
import { useAppStore } from '../stores/app';
import { useToastStore } from '../stores/toast';
import { prefersReducedMotion } from '../lib/environment';
import AppIcon from './AppIcon.vue';

/**
 * 资料库关联星系（视觉复刻 luoluo-121/neural-creator-dashboard 的 hub 场景；实现源自 /galaxy 预览页）
 * 中央光球 + 各分类环绕水母 + 轨道弧线 + 背景关系网络；元素可拖动、悬停看分类详情、重排归位。
 * - 默认：整页展示档（/galaxy 预览），含底部「问星系」
 * - compact：嵌入资料库页的紧凑档——光球与水母更小、标题单行、图例两栏，不占整屏，不带问星系
 * 素材：public/media/orb-pp.mp4 / jellyfish-pp.mp4（正放+倒放拼接的往返循环视频，首尾帧一致，原生 loop 无缝）
 * 许可：PolyForm Noncommercial 1.0.0，课程学习用途，见 NOTICE.md
 * 用法：<LibraryGalaxy :folders :files :links compact :active="分类名" @open="onOpen" />
 */
const props = defineProps({
  folders: { type: Array, required: true }, // [{ id, name, count, colorB, updated }]
  files: { type: Array, required: true },   // [{ id, name, cat, … }]
  links: { type: Array, default: () => [] }, // 分类间关联 [{ a, b, w, label }]
  compact: { type: Boolean, default: false },
  active: { type: String, default: '' },     // 当前选中的分类名，对应水母高亮
});
const emit = defineEmits(['open']);          // 点击某个分类的水母（未拖动时）

const toast = useToastStore();
const app = useAppStore();
const board = ref(null);
const netEl = ref(null);
const askbar = ref(null);
const size = ref({ w: 1200, h: 620, askHeight: 108 });

/* 素材地址带 BASE_URL：开发服务器与 Pages 子路径下都能命中 */
const media = (name) => `${import.meta.env.BASE_URL}media/${name}`;
const ORB_VIDEO = media('orb-pp.mp4');
const ORB_POSTER = media('orb.jpg');
const JELLY_VIDEO = media('jellyfish-pp.mp4');
const JELLY_POSTER = media('jellyfish.jpg');

/* 视频只在允许播放动效时播放：特效开关关闭 / 帧率饥饿 / 系统减少动效 → 停在静态画面（PRD §6.7）
   播放完全由这里控制，<video> 上不写 autoplay：否则关着特效挂载时，数据一到浏览器仍会自动播 */
const videoOn = computed(() => app.fxOn && app.fpsOk && !prefersReducedMotion());
function syncVideos() {
  for (const v of board.value?.querySelectorAll('video') ?? []) {
    if (videoOn.value) v.play().catch(() => {});
    else v.pause();
  }
}
const playIfAllowed = (e) => {
  if (videoOn.value) e.currentTarget.play().catch(() => {});
  else e.currentTarget.pause();
};
watch(videoOn, syncVideos, { flush: 'post' });

function syncOrbPlaybackRate({ currentTarget: video }) {
  if (!Number.isFinite(video.duration)) return;
  // 往返视频的中点是原片末尾，只加速正放的最后一秒。
  const turn = video.duration / 2;
  const rate = video.currentTime >= turn - 1 && video.currentTime < turn ? 1.3 : 1;
  if (video.playbackRate !== rate) video.playbackRate = rate;
}

const HUES = [24, 0, -26, 40, 12, 15, -36, 48];
const folderById = computed(() => new Map(props.folders.map((folder) => [folder.id, folder])));
const graph = computed(() => buildGraph({ folders: props.folders, files: props.files }));
const s = computed(() => stats(graph.value));
const maskId = `jelly-occlusion-${useId()}`;
const fadeId = `${maskId}-fade`;
const rowCount = computed(() => Math.ceil(props.folders.length / 2));

/* 嵌入档排布：顶部留给文案与图例，水母分列左右；分类越多行越多，板随之变高
   top 248：图例悬停展开后底边在 237 左右，首行标签（行顶 + 11）不能压在它下面 */
const C = { top: 248, bottom: 16, pitch: 72, jellyH: 66 };
const stageHeight = computed(() => {
  if (props.compact) return C.top + Math.max(0, rowCount.value - 1) * C.pitch + C.jellyH + C.bottom;
  return Math.max(740, 345 + size.value.askHeight + rowCount.value * 82) + (size.value.w < 680 ? 100 : 0);
});

/* —— 位置状态：重排、拖拽、连线与 SVG 遮罩使用同一份坐标 —— */
const orbPos = ref({ x: 0, y: 0, s: 300 });
const jellyPos = ref([]);
const ORB_R = computed(() => orbPos.value.s / 2);
const moved = new Set();
const drag = ref(null);
const hoveredId = ref(null);
const focusedId = ref(null);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const centerOf = (j) => ({ x: j.x + j.s / 2, y: j.y + j.s * 0.38 });

function labelStyle(j) {
  const { w, h, askHeight } = size.value;
  const center = centerOf(j);
  const toLeft = center.x < orbPos.value.x + ORB_R.value;
  const margin = 10;
  const gap = 8;
  const maxWidth = Math.min(148, w - margin * 2);
  const minWidth = Math.min(92, maxWidth);
  const outerRoom = (toLeft ? center.x : w - center.x) - margin - gap;
  let width = Math.max(minWidth, Math.min(maxWidth, outerRoom));
  let x = toLeft ? j.x - width - gap : j.x + j.s + gap;
  let y = j.y + j.s * 0.76 * 0.16;

  // 贴近边缘拖动时，如果外侧放不下，就移到远离球心的上方或下方。
  if (outerRoom < minWidth) {
    width = minWidth;
    x = center.x - width / 2;
    const labelHeight = 90;
    const above = j.y - labelHeight - gap;
    const below = j.y + j.s * 0.76 + gap;
    const bottom = h - askHeight - 18 - labelHeight - gap;
    const preferAbove = center.y < orbPos.value.y + ORB_R.value;
    y = (preferAbove && above >= margin) || below > bottom ? above : below;
  }
  return {
    width: `${width}px`,
    left: `${clamp(x, margin, w - width - margin) - j.x}px`,
    top: `${Math.max(y, margin) - j.y}px`,
  };
}

function homeLayout() {
  const { w, h } = size.value;
  if (props.compact) {
    const rowsH = Math.max(C.jellyH, h - C.top - C.bottom);
    const os = Math.round(clamp(rowsH * 0.78, 150, 300));
    const js = Math.round(clamp(w * 0.075, 56, 92));
    const orb = { x: w / 2 - os / 2, y: C.top + (rowsH - os) / 2, s: os };
    const jellies = props.folders.map((folder, i) => {
      const right = i % 2 === 1;
      const progress = Math.floor(i / 2) / Math.max(1, rowCount.value - 1);
      const edge = Math.min(w * 0.17, 154) - Math.sin(progress * Math.PI) * Math.min(w * 0.035, 36);
      // 行中心从「顶部留白 + 半只水母」起，到「底部留白上方」止，均匀分布
      const centerY = C.top + js * 0.38 + progress * (rowsH - js * 0.76);
      return { id: folder.id, x: (right ? w - edge : edge) - js / 2, y: centerY - js * 0.38, s: js };
    });
    return { orb, jellies };
  }
  const compact = w < 680;
  const askHeight = size.value.askHeight;
  const os = Math.round(Math.min(Math.min(w, h) * 0.42, 350));
  const js = Math.round(clamp(w * 0.092, 74, 124));
  const orb = { x: w / 2 - os / 2, y: h * 0.46 - os / 2, s: os };
  const jellies = props.folders.map((folder, i) => {
    const right = i % 2 === 1;
    const row = Math.floor(i / 2);
    const progress = row / Math.max(1, rowCount.value - 1);
    const edge = Math.min(w * 0.17, 154) - Math.sin(progress * Math.PI) * Math.min(w * 0.035, 36);
    const top = compact ? 352 : 280;
    const bottomInset = askHeight + (compact ? 106 : 94);
    const centerY = top + progress * Math.max(0, h - top - bottomInset) + (right ? 10 : 0);
    return { id: folder.id, x: (right ? w - edge : edge) - js / 2, y: centerY - js * 0.38, s: js };
  });
  return { orb, jellies };
}

let resetFrame = 0;
let resetTimer = 0;
function stopReset() {
  cancelAnimationFrame(resetFrame);
  clearTimeout(resetTimer);
  resetFrame = resetTimer = 0;
}

function applyHome(animate = false) {
  stopReset();
  moved.clear();
  const home = homeLayout();
  const finish = () => {
    stopReset();
    orbPos.value = home.orb;
    jellyPos.value = home.jellies;
    if (animate) toast.success('星系已归位');
  };
  if (!animate || prefersReducedMotion()) { finish(); return; }
  const sourceOrb = { ...orbPos.value };
  const sources = new Map(jellyPos.value.map((j) => [j.id, { ...j }]));
  const start = performance.now();
  const interpolate = (from, to, t) => ({ ...to,
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
  });
  function frame(now) {
    const progress = clamp((now - start) / 620, 0, 1);
    if (progress >= 1) { finish(); return; }
    const eased = 1 - (1 - progress) ** 3;
    orbPos.value = interpolate(sourceOrb, home.orb, eased);
    jellyPos.value = home.jellies.map((j) => interpolate(sources.get(j.id) ?? j, j, eased));
    resetFrame = requestAnimationFrame(frame);
  }
  resetFrame = requestAnimationFrame(frame);
  resetTimer = setTimeout(finish, 690);
}

function clampPos(x, y, w, h) {
  const { w: W, h: H } = size.value;
  return { x: clamp(x, 6, W - w - 6), y: clamp(y, 6, H - h - 6) };
}

function syncPositions() {
  stopReset();
  const home = homeLayout();
  const previous = new Map(jellyPos.value.map((j) => [j.id, j]));
  const keep = (p, old, height) => (old ? { ...p, ...clampPos(old.x, old.y, p.s, height) } : p);
  orbPos.value = keep(home.orb, moved.has('orb') ? orbPos.value : null, home.orb.s);
  jellyPos.value = home.jellies.map((j) => keep(j, moved.has(j.id) ? previous.get(j.id) : null, j.s * 0.76));
}

function onPointerDown(e) {
  const el = e.target.closest('[data-drag]');
  if (!el || e.button !== 0 || drag.value || e.target.closest('button')) return;
  const id = el.dataset.drag === 'orb' ? 'orb' : jellyPos.value[Number(el.dataset.index)]?.id;
  const p = id === 'orb' ? orbPos.value : jellyPos.value.find((j) => j.id === id);
  if (!p) return;
  stopReset();
  drag.value = { id, pointerId: e.pointerId, dx: e.clientX - p.x, dy: e.clientY - p.y, moved: false };
  try { board.value.setPointerCapture(e.pointerId); } catch { /* 合成事件 */ }
}

function onPointerMove(e) {
  const d = drag.value;
  if (!d || e.pointerId !== d.pointerId) return;
  const p = d.id === 'orb' ? orbPos.value : jellyPos.value.find((j) => j.id === d.id);
  if (!p) return;
  const x = e.clientX - d.dx;
  const y = e.clientY - d.dy;
  if (!d.moved && Math.hypot(x - p.x, y - p.y) <= 4) return;
  d.moved = true;
  moved.add(d.id);
  Object.assign(p, clampPos(x, y, p.s, d.id === 'orb' ? p.s : p.s * 0.76));
}

function onPointerUp(e) {
  if (drag.value?.pointerId !== e.pointerId) return;
  drag.value = null;
  const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drag="jelly"]');
  hoveredId.value = jellyPos.value[Number(hit?.dataset.index)]?.id ?? null;
}

/* —— 轨道弧线：跟随当前位置实时重算 —— */
const orbits = computed(() => {
  const ox = orbPos.value.x + ORB_R.value;
  const oy = orbPos.value.y + ORB_R.value;
  return jellyPos.value.map((j) => {
    const { x: x2, y: y2 } = centerOf(j);
    const mx = (ox + x2) / 2 + (x2 > ox ? 40 : -40);
    const my = (oy + y2) / 2 - Math.abs(y2 - oy) * 0.18;
    return {
      id: j.id,
      d: `M ${ox} ${oy} Q ${mx} ${my} ${x2} ${y2}`,
      color: folderById.value.get(j.id)?.colorB ?? '#38BDF8',
      active: folderById.value.get(j.id)?.name === props.active,
    };
  });
});

/* —— 固定详情：分类关联与资料库使用同一份数据 —— */
/** 分类份数：嵌入档用资料库里的真实文件数（与下方分类页签一致）；展示档沿用种子里的示例份数 */
const countOf = (folder) =>
  (props.compact ? props.files.filter((file) => file.cat === folder.name).length : folder.count) || 0;
const totalCount = computed(() => props.folders.reduce((sum, f) => sum + countOf(f), 0));
const activeFolder = computed(() => folderById.value.get(hoveredId.value ?? focusedId.value));
const folderDetails = computed(() => {
  const folder = activeFolder.value;
  if (!folder) return null;
  const count = countOf(folder);
  return {
    ...folder,
    count,
    share: totalCount.value ? Math.round((count / totalCount.value) * 100) : 0,
    docs: props.files.filter((file) => file.cat === folder.name).slice(0, 2).map((file) => file.name),
    relations: props.links
      .filter((l) => l.a === folder.name || l.b === folder.name)
      .sort((a, b) => b.w - a.w)
      .slice(0, 3)
      .map((l) => ({ ...l, other: l.a === folder.name ? l.b : l.a })),
  };
});

/** 点击水母标签：详情切到该分类，并交给使用方决定后续（预览页只提示，资料库页联动筛选） */
function openFolder(folder) {
  if (!folder) return;
  focusedId.value = folder.id;
  emit('open', folder);
}

/* —— 背景网络 —— */
const netLayout = computed(() => forceLayout(graph.value, { folders: props.folders, yRatio: 0.55 }));

function drawNet() {
  const canvas = netEl.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const layout = netLayout.value;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  if (!W || !H) return;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const pts = Object.values(layout);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const spanX = Math.max(...xs) - Math.min(...xs) || 1;
  const spanY = Math.max(...ys) - Math.min(...ys) || 1;
  const cx0 = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy0 = (Math.max(...ys) + Math.min(...ys)) / 2;
  const scale = Math.min(W / spanX, H / spanY) * 0.92;
  const px = (id) => {
    const p = layout[id];
    return [W / 2 + (p[0] - cx0) * scale, H / 2 + (p[1] - cy0) * scale];
  };

  for (const l of graph.value.links) {
    const [x1, y1] = px(l.a);
    const [x2, y2] = px(l.b);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = l.kind === 'resonance' ? 'rgba(129,140,248,0.26)' : 'rgba(210,228,255,0.12)';
    ctx.lineWidth = l.kind === 'resonance' ? 1 : 0.55;
    ctx.stroke();
  }
  for (const n of graph.value.nodes) {
    if (n.kind === 'core') continue;
    const [x, y] = px(n.id);
    const r = n.kind === 'folder' ? 2.6 : n.kind === 'tag' ? 1.3 : 1.8 + Math.min(n.deg, 8) * 0.12;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(226,240,255,0.5)';
    ctx.fill();
  }
}

function measure() {
  if (!board.value) return;
  const { clientWidth: w, clientHeight: h } = board.value;
  // 路由过渡 / 首次挂载时的瞬时小尺寸不算，否则布局会被永久压扁
  if (w < 320 || h < 200) return;
  const askHeight = props.compact ? 0 : (askbar.value?.offsetHeight ?? 108);
  if (size.value.w === w && size.value.h === h && size.value.askHeight === askHeight && jellyPos.value.length === props.folders.length) return;
  size.value = { w, h, askHeight };
  syncPositions();
  drawNet();
}

/* —— 问星系（仅整页展示档） —— */
const question = ref('');
const cards = ref([]);
const asked = ref('');
const EXAMPLES = ['孤立文档', '双向关联', '核心文档'];
function ask(q = question.value) {
  const text = String(q || '').trim();
  if (!text) return;
  asked.value = text;
  cards.value = askGraph(graph.value, text);
  question.value = '';
}

let ro = null;
onMounted(() => {
  measure();
  ro = new ResizeObserver(measure);
  ro.observe(board.value);
  if (askbar.value) ro.observe(askbar.value);
  syncVideos();
});
watch(() => props.folders, () => { syncPositions(); drawNet(); }, { flush: 'post' });
watch(netLayout, drawNet, { flush: 'post' });
onUnmounted(() => { ro?.disconnect(); stopReset(); });

defineExpose({ reset: () => applyHome(true) });
</script>

<template>
  <div
    ref="board"
    class="galaxy"
    :class="{ compact }"
    :style="{ minHeight: `${stageHeight}px` }"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @lostpointercapture="onPointerUp"
  >
    <canvas ref="netEl" class="net" aria-hidden="true"></canvas>

    <!-- 轨道弧线（跟随拖动实时重算） -->
    <svg class="orbits" :viewBox="`0 0 ${size.w} ${size.h}`" aria-hidden="true">
      <defs>
        <radialGradient :id="fadeId">
          <stop offset="0.68" stop-color="black" />
          <stop offset="1" stop-color="black" stop-opacity="0" />
        </radialGradient>
        <mask :id="maskId" maskUnits="userSpaceOnUse" :width="size.w" :height="size.h" style="mask-type: luminance">
          <rect :width="size.w" :height="size.h" fill="white" />
          <ellipse v-for="j in jellyPos" :key="j.id" :cx="centerOf(j).x" :cy="centerOf(j).y"
            :rx="j.s * 0.38" :ry="j.s * 0.3 + 7" :fill="`url(#${fadeId})`" />
        </mask>
      </defs>
      <g :mask="`url(#${maskId})`">
        <path v-for="o in orbits" :key="o.id" class="orbit" :class="{ active: o.active }" :d="o.d" :style="{ stroke: o.color }" />
      </g>
    </svg>

    <!-- 中央光球（可拖动） -->
    <div
      class="orb"
      data-drag="orb"
      :style="{ left: orbPos.x + 'px', top: orbPos.y + 'px', width: orbPos.s + 'px', height: orbPos.s + 'px' }"
    >
      <video
        class="orb-vid"
        :src="ORB_VIDEO"
        :poster="ORB_POSTER"
        muted loop playsinline preload="auto"
        @canplay="playIfAllowed"
        @loadedmetadata="syncOrbPlaybackRate"
        @timeupdate="syncOrbPlaybackRate"
        @seeked="syncOrbPlaybackRate"
      ></video>
      <div class="orb-center">
        <span class="orb-num num">{{ s.docs }}</span>
        <span class="orb-label">文档节点</span>
      </div>
    </div>

    <!-- 环绕水母（可拖动；点击标签 = 选中该分类） -->
    <div
      v-for="(m, i) in jellyPos"
      :key="m.id"
      class="jelly"
      :class="{ dragging: drag?.id === m.id, active: folderById.get(m.id)?.name === active }"
      data-drag="jelly"
      :data-index="i"
      :style="{
        left: m.x + 'px',
        top: m.y + 'px',
        width: m.s + 'px',
        height: m.s * 0.76 + 'px',
        '--mod': folderById.get(m.id)?.colorB ?? '#38BDF8',
        '--jelly-filter': `hue-rotate(${HUES[i % HUES.length]}deg) saturate(1.2)`,
        '--swim-delay': `${i * 0.6}s`,
      }"
      @mouseenter="hoveredId = m.id"
      @mouseleave="hoveredId = null"
    >
      <video
        class="jelly-vid"
        :src="JELLY_VIDEO"
        :poster="JELLY_POSTER"
        muted loop playsinline preload="auto"
        @canplay="playIfAllowed"
      ></video>
      <button
        class="jelly-label"
        :style="labelStyle(m)"
        :aria-label="`${compact ? '筛选分类' : '查看'}${folderById.get(m.id)?.name}${compact ? '' : '详情'}`"
        @focus="focusedId = m.id"
        @blur="focusedId = null"
        @click="openFolder(folderById.get(m.id))"
      >
        <span class="jl-icon"><AppIcon name="folder" :size="14" /></span>
        <span class="jl-count num">{{ countOf(folderById.get(m.id)) }}</span>
        <span class="jl-name">{{ folderById.get(m.id)?.name }}</span>
        <span class="jl-sub">悬停看详情 · 可拖动</span>
      </button>
    </div>

    <!-- 左上文案 -->
    <div class="copy">
      <p class="kicker text-tertiary">LIBRARY · NEURAL GALAXY</p>
      <component :is="compact ? 'p' : 'h1'" class="headline">让每一份资料，<br v-if="!compact" />彼此照亮。</component>
      <p class="sub text-secondary">{{ folders.length }} 个分类 · {{ files.length }} 份文档 · {{ s.links }} 条关联</p>
      <p class="hint">{{ compact ? '点击水母筛选分类 · 可拖动水母或光球' : '拖动水母或光球 · 悬停看详情' }}</p>
    </div>

    <!-- 右上图例：悬停或聚焦水母时切到分类详情，离开回到资料库总览 -->
    <aside class="legend" aria-label="星系详情">
      <div class="legend-head">
        <span>{{ folderDetails ? '分类详情' : '资料库总览' }}</span>
        <button class="reset-btn" @click="applyHome(true)">重排</button>
      </div>
      <div v-if="folderDetails" class="legend-content">
        <h2 class="detail-name">{{ folderDetails.name }}</h2>
        <div class="detail-count">
          <svg class="detail-ring" viewBox="0 0 45 45" role="img" :aria-label="`分类占比 ${folderDetails.share}%`">
            <circle class="detail-ring-track" cx="22.5" cy="22.5" r="20" />
            <circle class="detail-ring-progress" cx="22.5" cy="22.5" r="20" pathLength="100"
              transform="rotate(-90 22.5 22.5)" :stroke="folderDetails.colorB"
              :stroke-dasharray="`${folderDetails.share} 100`" />
            <text x="22.5" y="22.5" text-anchor="middle" dominant-baseline="central">{{ folderDetails.share }}%</text>
          </svg>
          <span><b class="num">{{ folderDetails.count }} 份</b><br />最后更新 · {{ folderDetails.updated }}</span>
        </div>
        <div class="tip-cols">
          <div class="tip-sec">
            <p class="tip-label">示例文档</p>
            <p v-for="name in folderDetails.docs" :key="name" class="tip-doc" :title="name">{{ name }}</p>
            <p v-if="!folderDetails.docs.length" class="tip-doc">暂无文档</p>
          </div>
          <div class="tip-sec">
            <p class="tip-label">分类关联</p>
            <p v-for="relation in folderDetails.relations" :key="relation.other" class="tip-rel" :title="relation.label">
              <span>{{ relation.other }}</span><b class="num">{{ Math.round(relation.w * 100) }}%</b>
            </p>
            <p v-if="!folderDetails.relations.length" class="tip-doc">暂无关联</p>
          </div>
        </div>
      </div>
      <div v-else key="overview" class="legend-content">
        <div class="lg-rows">
          <div class="lg-row"><i class="dot doc"></i><span>文档</span><b class="num">{{ s.docs }}</b></div>
          <div class="lg-row"><i class="dot folder"></i><span>分类</span><b class="num">{{ folders.length }}</b></div>
          <div class="lg-row"><i class="dot gold"></i><span>双向共振</span><b class="num">{{ s.mutual }}</b></div>
          <div class="lg-row"><i class="dot warn"></i><span>未收录</span><b class="num">{{ s.ghosts }}</b></div>
        </div>
      </div>
    </aside>

    <!-- 底部问星系（仅整页展示档） -->
    <div v-if="!compact" ref="askbar" class="askbar">
      <div class="ask-stats">
        <div class="as"><b class="num">{{ s.links }}</b><span>关联</span></div>
        <div class="as"><b class="num gold">{{ s.mutual }}</b><span>双向</span></div>
        <div class="as"><b class="num">{{ s.backlinked }}</b><span>被引用</span></div>
        <div class="as"><b class="num">{{ s.lonely }}</b><span>孤立</span></div>
      </div>
      <form class="ask-row" @submit.prevent="ask()">
        <input v-model="question" class="ask-input" placeholder="问问你的资料星系… Ask your graph" aria-label="问问你的资料星系" />
        <button class="ask-send" type="submit"><AppIcon name="arrow" :size="16" /></button>
      </form>
      <div class="chips">
        <button v-for="e in EXAMPLES" :key="e" class="chip" @click="ask(e)">{{ e }}</button>
        <span v-if="asked" class="asked text-tertiary">「{{ asked }}」→ {{ cards[0]?.title }}：{{ cards[0]?.text }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.galaxy {
  position: relative;
  height: calc(100vh - 190px);
  min-height: 620px;
  border-radius: var(--radius-card);
  overflow: hidden;
  background:
    radial-gradient(1100px 640px at 50% 52%, rgba(58, 88, 180, 0.16) 0%, transparent 62%),
    linear-gradient(160deg, var(--bg-base) 0%, var(--canvas-secondary, #131A32) 55%, #101528 100%);
  isolation: isolate;
  touch-action: none;
  user-select: none;
}
/* 嵌入档：高度随视口，但不低于分类行数所需（行内 min-height） */
/* 下限 = 8 个分类时刚好放得下四行（248 + 3×72 + 66 + 16），不靠压缩行距来腾地方 */
.galaxy.compact { height: clamp(546px, 60vh, 620px); min-height: 0; }

.net { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 0; opacity: 0.55; }

.orbits { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 1; pointer-events: none; }
.orbit {
  fill: none;
  stroke-width: 1.1;
  opacity: 0.5;
  filter: drop-shadow(0 0 4px currentColor);
  transition: opacity var(--dur-micro) var(--ease-standard), stroke-width var(--dur-micro) var(--ease-standard);
}
.orbit.active { opacity: 1; stroke-width: 1.8; }

/* 中央光球 */
.orb {
  position: absolute;
  z-index: 2;
  display: grid;
  place-items: center;
  cursor: grab;
}
.orb:active { cursor: grabbing; }
.orb-vid {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  /* 视频里的球体轮廓略偏左、偏上，只校正画面，不移动星球锚点。 */
  object-position: 47.5% center;
  transform: translateY(2.5%);
  border-radius: 50%;
  mix-blend-mode: screen;
  filter: hue-rotate(150deg) saturate(1.15) brightness(1.02);
  pointer-events: none;
  -webkit-mask-image: radial-gradient(circle at 50% 50%, #000 52%, transparent 82%);
  mask-image: radial-gradient(circle at 50% 50%, #000 52%, transparent 82%);
}
.orb-center {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  pointer-events: none;
  text-shadow: 0 0 20px rgba(120, 200, 255, 0.9);
}
.orb-num { font-size: 34px; font-weight: 700; color: #f2f8ff; letter-spacing: -0.02em; }
.orb-label { font-size: 11px; color: rgba(226, 240, 255, 0.82); letter-spacing: 0.1em; }
.galaxy.compact .orb-num { font-size: 26px; }

/* 水母：外壳不建独立层叠上下文，视频才能和星系背景做滤色。 */
.jelly {
  position: absolute;
  cursor: grab;
}
.jelly::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 3;
}
.jelly:active { cursor: grabbing; }
.jelly.dragging .jelly-vid { animation: none; }
@keyframes swim {
  from { transform: translateY(-7px) rotate(-1.2deg); }
  to { transform: translateY(7px) rotate(1.2deg); }
}
.galaxy.compact .jelly::after {
  /* 选中分类：水母下方一圈同色光晕 */
  content: '';
  position: absolute;
  inset: 8% 4% 0;
  z-index: 2;
  border-radius: 50%;
  background: radial-gradient(ellipse at 50% 60%, color-mix(in srgb, var(--mod) 55%, transparent), transparent 68%);
  opacity: 0;
  transition: opacity var(--dur-micro) var(--ease-standard);
}
.galaxy.compact .jelly.active::after { opacity: 1; }
.jelly-vid {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
  mix-blend-mode: screen;
  filter: var(--jelly-filter) brightness(1.1);
  animation: swim 6s ease-in-out var(--swim-delay, 0s) infinite alternate;
  -webkit-mask-image: radial-gradient(ellipse 62% 64% at 50% 46%, #000 55%, transparent 100%);
  mask-image: radial-gradient(ellipse 62% 64% at 50% 46%, #000 55%, transparent 100%);
}

/* 浮动数据卡 */
.jelly-label {
  position: absolute;
  z-index: 4;
  mix-blend-mode: normal;
  display: grid;
  grid-template-columns: auto 1fr;
  grid-template-areas: 'icon count' 'name name' 'sub sub';
  align-items: center;
  column-gap: 8px;
  box-sizing: border-box;
  padding: 9px 10px 10px;
  border-radius: var(--radius-btn);
  border: 1px solid var(--glass-border);
  background: linear-gradient(160deg, rgba(30, 40, 72, 0.74), rgba(11, 15, 30, 0.84));
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.3s, box-shadow 0.3s;
}
.jelly-label:hover,
.jelly.active .jelly-label {
  border-color: color-mix(in srgb, var(--mod) 60%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--mod) 22%, transparent), 0 0 26px color-mix(in srgb, var(--mod) 26%, transparent);
}
.jelly-label:focus-visible { outline: 2px solid var(--accent-to); outline-offset: 2px; }
.jl-icon {
  grid-area: icon;
  width: 22px;
  height: 22px;
  border-radius: 7px;
  display: grid;
  place-items: center;
  color: var(--mod);
  background: color-mix(in srgb, var(--mod) 16%, transparent);
}
.jl-count { grid-area: count; font-size: 21px; font-weight: 600; line-height: 1; }
.jl-name { grid-area: name; margin-top: 6px; font-size: 12.5px; font-weight: 500; white-space: nowrap; }
.jl-sub { grid-area: sub; font-size: 10px; color: var(--text-tertiary); white-space: nowrap; }
.jl-name, .jl-sub { min-width: 0; overflow: hidden; text-overflow: ellipsis; }

/* 资料库同款详情层级，固定在面板而不是跟着水母漂移。 */
.legend-head, .detail-count { display: flex; align-items: center; gap: 9px; }
.legend-head { justify-content: space-between; }
.lg-rows { display: grid; gap: 7px; }
.legend-content {
  display: grid;
  gap: 7px;
  animation: legend-reveal 200ms var(--ease-spring) both;
}
@keyframes legend-reveal {
  from { opacity: 0; transform: translateY(5px); }
  to { opacity: 1; transform: translateY(0); }
}
.detail-name { margin: 0; color: var(--text-primary); font-size: var(--fs-16); overflow-wrap: anywhere; }
.detail-count b { color: var(--text-primary); }
.detail-ring { display: block; flex: none; width: 45px; height: 45px; }
.detail-ring circle { fill: none; stroke-width: 4; }
.detail-ring-track { stroke: var(--glass-border); }
.detail-ring-progress { transition: stroke-dasharray 600ms var(--ease-spring), stroke 240ms var(--ease-standard); }
@starting-style {
  .detail-ring-progress { stroke-dasharray: 0 100; }
}
.detail-ring text { fill: var(--text-primary); font: 600 11px var(--font-mono); }
.tip-cols { display: contents; }
.tip-sec { padding-top: 5px; border-top: 1px solid var(--glass-border); }
.tip-label { margin: 0 0 2px; color: var(--text-secondary); }
.tip-doc, .tip-rel { margin: 1px 0 0; line-height: 1.35; }
.tip-doc, .tip-rel span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tip-rel { display: flex; justify-content: space-between; gap: 8px; }
.tip-rel b { color: var(--accent-to); font-weight: 600; }

/* 左上文案 */
.copy { position: absolute; left: 34px; top: 26px; z-index: 5; max-width: 380px; pointer-events: none; }
.kicker { margin: 0; font-size: 10px; letter-spacing: 0.18em; }
.headline {
  margin: 10px 0 0;
  font-size: clamp(26px, 2.6vw, 38px);
  line-height: 1.2;
  font-weight: 600;
  letter-spacing: 0.01em;
  background: linear-gradient(120deg, #ffffff 26%, #d6e4ff 58%, #5eead4);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.sub { margin: 14px 0 0; font-size: 12px; }
.hint { margin: 6px 0 0; font-size: 11px; color: var(--accent-to); opacity: 0.9; }

/* 右上图例 */
.legend {
  position: absolute;
  right: 26px;
  top: 26px;
  z-index: 5;
  width: min(238px, 52%);
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 12px 14px;
  border-radius: var(--radius-btn);
  border: 1px solid var(--glass-border);
  background: linear-gradient(160deg, rgba(28, 38, 70, 0.72), rgba(10, 14, 28, 0.84));
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  font-size: 11px;
  color: var(--text-secondary);
}
.lg-row { display: grid; grid-template-columns: 10px 1fr auto; align-items: center; gap: 7px; }
.lg-row b { color: var(--text-primary); font-weight: 600; }
.dot { width: 7px; height: 7px; border-radius: 50%; }
.dot.doc { background: var(--accent-to); }
.dot.folder { background: #5eead4; }
.dot.gold { background: #818cf8; }
.dot.warn { background: var(--warning); }
.reset-btn {
  padding: 3px 9px;
  border-radius: 8px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-secondary);
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
}
.reset-btn:hover { color: var(--text-primary); background: rgba(255, 255, 255, 0.1); }

/* 底部问星系 */
.askbar {
  position: absolute;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  z-index: 6;
  width: min(720px, calc(100% - 60px));
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: 16px;
  border: 1px solid var(--glass-border);
  background: linear-gradient(160deg, rgba(26, 36, 68, 0.76), rgba(9, 13, 26, 0.86));
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.5);
}
.ask-stats { display: flex; gap: 26px; }
.as { display: inline-flex; align-items: baseline; gap: 6px; }
.as b { font-size: 15px; font-weight: 700; color: var(--text-primary); }
.as span { font-size: 11px; color: var(--text-tertiary); }
.gold { color: var(--accent-to) !important; }

.ask-row { display: flex; gap: 8px; }
.ask-input {
  flex: 1;
  padding: 9px 13px;
  border-radius: 10px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.045);
  color: var(--text-primary);
  font-size: 12.5px;
  font-family: inherit;
}
.ask-input::placeholder { color: var(--text-tertiary); }
.ask-input:focus { outline: none; border-color: rgba(var(--accent-rgb), 0.65); }
.ask-send {
  width: 38px;
  border-radius: 10px;
  border: none;
  background: var(--accent);
  color: var(--on-accent);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.chips { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.chip {
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px dashed rgba(255, 255, 255, 0.16);
  background: none;
  color: var(--text-tertiary);
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
}
.chip:hover { color: var(--text-secondary); border-color: rgba(var(--accent-rgb), 0.55); }
.asked { font-size: 11px; }

@media (max-width: 780px) {
  .galaxy .legend { right: 12px; }
  .galaxy .copy { left: 14px; max-width: 45%; }
  .galaxy .jelly-label { padding: 7px; }
  .galaxy .jl-sub { display: none; }
}

/* ── 嵌入档（compact）：标题单行、图例两栏、数据卡两行 ── */
.galaxy.compact .copy { left: 24px; top: 22px; max-width: 44%; }
.galaxy.compact .headline { margin-top: 8px; font-size: clamp(22px, 1.9vw, 30px); }
.galaxy.compact .sub { margin-top: 12px; font-size: var(--fs-12); }
.galaxy.compact .hint { margin-top: 8px; font-size: var(--fs-12); }
.galaxy.compact .legend { right: 20px; top: 20px; width: min(420px, 46%); padding: 12px 14px; font-size: var(--fs-12); }
.galaxy.compact .lg-rows { grid-template-columns: 1fr 1fr; column-gap: 18px; }
.galaxy.compact .tip-cols { display: grid; grid-template-columns: 1fr 1fr; column-gap: 18px; }
.galaxy.compact .jelly-label { padding: 7px 9px 8px; column-gap: 7px; }
.galaxy.compact .jl-count { font-size: 18px; }
.galaxy.compact .jl-name { margin-top: 4px; font-size: var(--fs-12); }
.galaxy.compact .jl-sub { display: none; }

@media (prefers-reduced-motion: reduce) {
  .jelly-vid, .legend-content { animation: none; }
  .detail-ring-progress, .orbit { transition: none; }
}
</style>
