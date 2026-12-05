<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { useAppStore } from '../stores/app';
import { useToastStore } from '../stores/toast';

/**
 * 资料相关性暗场板 v5 —— 元素可自由拖拽 + 实心圆点沿线运动：
 * - 光球 / 方形中继 / 条目卡均为响应式定位元素，可拖拽，谱线实时跟随重算
 * - 线上运动光点改为小实心圆圈（SMIL animateMotion 沿路径运动）
 * - 点击条目（未拖动时）联动下方筛选；fx 关 / reduced-motion → 光点隐藏
 * - 数据为示例（folders / docs / links），接 GET /api/v1/files/relevance 后删除
 */
const props = defineProps({
  folders: { type: Array, required: true },
  links: { type: Array, required: true },       // 分类间关联 [{ a, b, w }]
  docs: { type: Object, default: () => ({}) }   // { 分类名: [文档名×2] }
});
const emit = defineEmits(['select']);

const hoverName = ref(null);
const selected = ref(props.folders[0]?.name ?? '');
const fx = computed(() => store.fxOn && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);

const store = useAppStore();
const toast = useToastStore();
const byName = computed(() => Object.fromEntries(props.folders.map((f) => [f.name, f])));
const activeName = computed(() => hoverName.value || selected.value);
const activeInfo = computed(() => byName.value[activeName.value] ?? null);
const activeDocs = computed(() => props.docs[activeName.value] ?? []);
const activeRelations = computed(() => {
  const name = activeName.value;
  if (!name) return [];
  return props.links
    .filter((l) => l.a === name || l.b === name)
    .map((l) => ({ other: l.a === name ? l.b : l.a, w: l.w }))
    .sort((x, y) => y.w - x.w)
    .slice(0, 3);
});
const total = computed(() => props.folders.reduce((a, b) => a + b.count, 0));

/* —— 布局状态：全部元素响应式定位，可拖拽 —— */
const board = ref(null);
const boardW = ref(0);
const boardH = ref(0);
const orbPos = ref({ x: 96, y: 200 });

const entryPos = ref(props.folders.map(() => ({ x: 0, y: 0 })));
const extraHeight = computed(() => Math.max(0, props.folders.length - 8) * 74);
const ENTRY_W = 320;
const ENTRY_H = 66;
const ORB_R = 48;  // 球 CSS 盒 96×96 的半径（中心 = 左上角 + 48）
let ro = null;

function computeHome(W, H) {
  const colX = Math.max(8, W - ENTRY_W - 28 - 272);  /* 预留右侧详情面板宽度，初始布局不重叠 */
  const n = props.folders.length;
  const step = (H - 40 - ENTRY_H) / Math.max(1, n - 1);
  const orb = { x: 96, y: Math.round(H / 2) };
  const entries = [];
  props.folders.forEach((_, i) => {
    const ey = Math.round(20 + i * step);
    entries.push({ x: Math.round(colX), y: ey });
  });
  return { orb, entries };
}

let homing = false;

/** 图表归位：所有被拖走的元素弹性回初始位（快速甩动大球 2 次触发）。
    动画用 CSS 过渡驱动（.board.homing 给 left/top 挂弹簧过渡），
    不依赖 rAF —— 帧率饥饿环境下状态也即时到位。 */
function goHome() {
  if (homing) return;
  homing = true;
  board.value.classList.add('homing');
  const home = computeHome(board.value.clientWidth, board.value.clientHeight);
  orbPos.value = { ...home.orb };
  entryPos.value = home.entries.map((p) => ({ ...p }));
  userMoved = false;
  setTimeout(() => {
    board.value.classList.remove('homing');
    homing = false;
  }, 760);
  toast.success('图表已归位');
}

let homed = false;
let userMoved = false;
let lastW = 0;

function initLayout() {
  const b = board.value;
  if (!b) return;
  boardW.value = b.clientWidth;
  boardH.value = b.clientHeight;
  const home = computeHome(b.clientWidth, b.clientHeight);
  orbPos.value = { ...home.orb };
  entryPos.value = home.entries.map((p) => ({ ...p }));
  homed = true;
  userMoved = false;
}

function clampPos(x, y, w, h) {
  return {
    x: Math.max(8, Math.min(boardW.value - w - 8, x)),
    y: Math.max(8, Math.min(boardH.value - h - 8, y)),
  };
}

/* —— 谱线：由元素位置实时计算（核心 → 中继 → 条目锚点） —— */
const strands = computed(() =>
  props.folders.map((f, i) => {
    // 谱线起点 = 球心（orbPos 是元素左上角，需加半径才是视觉中心）
    const o = { x: orbPos.value.x + ORB_R, y: orbPos.value.y + ORB_R };
    const e = entryPos.value[i];
    const ax = e.x;                    // 条目左缘中点为锚点
    const ay = e.y + ENTRY_H / 2;
    const w = Math.min(1, f.count / 64);
    // 连线画法与 ConnectionLines 相同：横向 S 贝塞尔（控制点在两端锚点的中线 x 上），
    // 永远干净入锚点，无过冲无打结
    const mx = (o.x + ax) / 2;
    const d =
      `M ${o.x.toFixed(1)} ${o.y.toFixed(1)} ` +
      `C ${mx.toFixed(1)} ${o.y.toFixed(1)}, ${mx.toFixed(1)} ${ay.toFixed(1)}, ${ax.toFixed(1)} ${ay.toFixed(1)}`;
    // 中继芯片 = 贝塞尔中点（两端锚点的算术中点），恒在线上；不再可拖
    const relay = { x: (o.x + ax) / 2, y: (o.y + ay) / 2 };
    return { name: f.name, d, w, color: f.colorB, dur: (6 - w * 3.4).toFixed(1), relay };
  })
);

const posStyle = (p) => ({ left: p.x + 'px', top: p.y + 'px' });

/* —— 拖拽（光球 / 中继 / 条目通用） —— */
const drag = ref(null); // { kind, index, dx, dy, moved }

function onPointerDown(e) {
  const t = e.target.closest('[data-drag]');
  if (!t) return;
  const kind = t.dataset.drag;
  const index = Number(t.dataset.index ?? 0);
  if (kind === 'orb') resetShake(e.clientX, performance.now());
  const p = kind === 'orb' ? orbPos.value : entryPos.value[index];
  drag.value = { kind, index, dx: e.clientX - p.x, dy: e.clientY - p.y, moved: false };
  hoverName.value = kind === 'entry' ? props.folders[index].name : hoverName.value;
  try { board.value.setPointerCapture(e.pointerId); } catch { /* 合成事件忽略 */ }
}

function onPointerMove(e) {
  if (!drag.value) return;
  const d = drag.value;
  const p = d.kind === 'orb' ? orbPos.value : entryPos.value[d.index];
  if (Math.abs(e.clientX - d.dx - p.x) + Math.abs(e.clientY - d.dy - p.y) > 4) {
    d.moved = true;
    userMoved = true;
  }
  const size = d.kind === 'orb' ? ORB_R * 2 : d.kind === 'relay' ? 36 : ENTRY_W;
  const hsize = d.kind === 'orb' ? ORB_R * 2 : d.kind === 'relay' ? 26 : ENTRY_H;
  const clamped = clampPos(e.clientX - d.dx, e.clientY - d.dy, size, hsize);
  p.x = clamped.x;
  p.y = clamped.y;
  if (d.kind === 'orb') recordShake(e.clientX, performance.now());
}

/* —— 甩动手势 v2（按需求精确化）：
   抓住大球后，指针快速进入左/右阈值区各 3 次（1.6s 窗口内、须交替进入），
   每次进入要求"快速或加速度达标"（慢速漂移不算）→ 左右都满 3 次 → 图表归位 —— */
const SHAKE_AMP = 52;      // 阈值区距抓取点距离（px）
const SHAKE_WINDOW = 1600; // 手势总窗口（ms）
const SHAKE_FAST = 10;     // 单次移动 ≥10px 视为"快速/有加速度"
const shake = { center: 0, side: null, left: 0, right: 0, t0: 0, lastX: 0, lastDx: 0, lastT: 0 };

function resetShake(centerX, now) {
  shake.center = centerX;
  shake.side = null;
  shake.left = 0;
  shake.right = 0;
  shake.t0 = now;
  shake.lastX = centerX;
  shake.lastDx = 0;
  shake.lastT = now;
}

function recordShake(x, now) {
  if (homing) return;
  if (now - shake.t0 > SHAKE_WINDOW) resetShake(shake.center, now);  // 超出窗口：整段重算
  const dx = x - shake.lastX;
  const dt = Math.max(1, now - shake.lastT);
  const speed = Math.abs(dx) / dt;                                   // px/ms
  const accel = Math.abs(Math.abs(dx) - Math.abs(shake.lastDx));     // 加速度近似（相邻事件位移差）
  const vigorous = speed > 0.5 || accel > SHAKE_FAST;                // 快速 或 加速度达标
  if (x < shake.center - SHAKE_AMP && shake.side !== 'left') {
    if (vigorous) { shake.side = 'left'; shake.left += 1; }
  } else if (x > shake.center + SHAKE_AMP && shake.side !== 'right') {
    if (vigorous) { shake.side = 'right'; shake.right += 1; }
  }
  if (shake.left >= 2 && shake.right >= 2) {
    shake.left = 0;
    shake.right = 0;
    goHome();
  }
  shake.lastX = x;
  shake.lastDx = dx;
  shake.lastT = now;
}

function onPointerUp() {
  const d = drag.value;
  if (d && !d.moved && d.kind === 'entry') {
    const f = props.folders[d.index];
    if (f) tap(f.name);
  }
  drag.value = null;
}

function tap(name) {
  selected.value = name;
  emit('select', name);
}

/* —— 尺寸自适应：
    路由过渡/首次挂载时板会出现瞬时小尺寸，用它算布局或钳位会把元素永久压扁
    （条目列跑到左边缘、球叠到条目上的根因）。规则：
    - 宽/高低于合理阈值（400×300）→ 忽略本次事件
    - 尚未布局 / 宽度变化且用户没拖过 → 重新铺家
    - 用户拖过 → 只钳位，保留用户摆位 —— */
function onResize() {
  const b = board.value;
  if (!b) return;
  const W = b.clientWidth;
  const H = b.clientHeight;
  if (W < 400 || H < 300) return;
  const widthChanged = Math.abs(W - lastW) > 2;
  lastW = W;
  boardW.value = W;
  boardH.value = H;
  if (!homed || (!userMoved && widthChanged)) {
    initLayout();
    return;
  }
  orbPos.value = clampPos(orbPos.value.x, orbPos.value.y, ORB_R * 2, ORB_R * 2);
  entryPos.value = entryPos.value.map((p) => clampPos(p.x, p.y, ENTRY_W, ENTRY_H));
}


watch(() => props.folders.map((f) => f.id), (ids, previousIds) => {
  const previous = new Map(previousIds.map((id, i) => [id, entryPos.value[i]]));
  const { entries } = computeHome(boardW.value, 560 + extraHeight.value);
  entryPos.value = ids.map((id, i) => (userMoved && previous.get(id)) || entries[i]);
}, { flush: 'sync' });

onMounted(() => {
  initLayout();
  ro = new ResizeObserver(onResize);
  ro.observe(board.value);
});
onUnmounted(() => ro?.disconnect());
</script>

<template>
  <div ref="board" class="board" :style="extraHeight ? { minHeight: `${560 + extraHeight}px` } : null"
       @pointerdown="onPointerDown"
       @pointermove="onPointerMove"
       @pointerup="onPointerUp"
       @pointercancel="onPointerUp">
    <div class="board-dots" aria-hidden="true"></div>
    <div class="board-vignette" aria-hidden="true"></div>

    <!-- 谱线层：位置变化实时重算 -->
    <svg class="wires" :viewBox="`0 0 ${boardW} ${boardH}`" preserveAspectRatio="none" aria-hidden="true">
      <g v-for="s in strands" :key="s.name" class="strand" :class="{ hot: activeName === s.name }">
        <path :d="s.d" class="wire-ghost" />
        <path :d="s.d" class="wire" :style="{ strokeWidth: (0.7 + s.w * 1.1).toFixed(2) }" />
        <!-- 线上运动的小实心圆圈（SMIL 沿路径运动，拖动元素时跟随新路径） -->
        <circle v-if="fx" r="2.6" class="pulse-dot">
          <animateMotion :dur="s.dur + 's'" repeatCount="indefinite" :path="s.d" />
        </circle>
      </g>
    </svg>

    <!-- 核心光球（可拖拽） -->
    <div
      class="orb draggable"
      data-drag="orb"
      :style="posStyle(orbPos)"
      @mouseenter="hoverName = folders[0]?.name"
      @mouseleave="hoverName = null"
    >
      <div class="orb-glow" aria-hidden="true"></div>
      <div class="orb-body">
        <span class="orb-num num">{{ total }}</span>
        <span class="orb-label">资料库</span>
      </div>
    </div>

    <!-- 方形中继标记（位置 = 各自谱线贝塞尔中点，只读） -->
    <div
      v-for="(s, i) in strands"
      :key="'r' + s.name"
      class="relay"
      :style="{ left: s.relay.x - 18 + 'px', top: s.relay.y - 13 + 'px' }"
    >
      <span class="relay-num num">{{ folders[i].count }}</span>
    </div>

    <!-- 条目卡（可拖拽；点击联动筛选） -->
    <div
      v-for="(f, i) in folders"
      :key="'e' + f.name"
      class="entry draggable"
      data-drag="entry"
      :data-index="i"
      :style="posStyle(entryPos[i])"
      :class="{ active: activeName === f.name }"
      @mouseenter="hoverName = f.name"
      @mouseleave="hoverName = null"
    >
      <div class="entry-main">
        <span class="entry-dot" :style="{ background: f.colorB }"></span>
        <span class="entry-name">{{ f.name }}</span>
        <span class="entry-bar"><i :style="{ width: Math.min(100, (f.count / 64) * 100) + '%', background: f.colorB }"></i></span>
        <span class="entry-count num">{{ f.count }}<i>份</i></span>
      </div>
      <div class="entry-sub text-tertiary">
        <span v-for="(d, di) in (docs[f.name] || [])" :key="di" class="sub-doc">{{ d }}</span>
      </div>
    </div>

    <!-- 详情面板（固定，不参与拖拽） -->
    <aside class="detail">
      <p class="dt-kicker text-tertiary">CATEGORY · 分类详情</p>
      <p class="dt-name">{{ activeInfo?.name ?? '—' }}</p>
      <div class="dt-gauge">
        <svg viewBox="0 0 72 72" class="gauge">
          <circle cx="36" cy="36" r="29" fill="none" stroke="rgba(190,235,220,0.1)" stroke-width="7" />
          <circle
            cx="36" cy="36" r="29" fill="none"
            :stroke="activeInfo?.colorB ?? '#38BDF8'" stroke-width="7" stroke-linecap="round"
            :stroke-dasharray="`${(((activeInfo?.count ?? 0) / 64) * 182).toFixed(1)} 182`"
            transform="rotate(-90 36 36)"
          />
          <text x="36" y="41" text-anchor="middle" class="gauge-num">{{ activeInfo?.count ?? 0 }}</text>
        </svg>
        <div class="gauge-meta">
          <span class="text-tertiary">分类份额</span>
          <span class="num text-secondary">{{ total ? Math.round(((activeInfo?.count ?? 0) / total) * 100) : 0 }}%</span>
        </div>
      </div>
      <div class="dt-rows">
        <div class="dt-row"><span class="text-tertiary">子文档示例</span><span class="num text-secondary">{{ activeDocs.length || '—' }}</span></div>
        <div class="dt-row"><span class="text-tertiary">最后更新</span><span class="num text-secondary">{{ activeInfo?.updated ?? '—' }}</span></div>
        <div class="dt-row" v-for="r in activeRelations" :key="r.other">
          <span class="text-secondary">{{ r.other }}</span>
          <span class="num rel-w">{{ (r.w * 100).toFixed(0) }}</span>
        </div>
      </div>
    </aside>

    <!-- 角落统计芯片 -->
    <div class="chips">
      <span class="chip num">总份数 {{ total }}</span>
      <span class="chip num">分类 {{ folders.length }}</span>
      <span class="chip num hot">本周新增 +5</span>
      <span class="chip">元素可拖拽</span>
    </div>
  </div>
</template>

<style scoped>
.board {
  position: relative;
  min-height: 560px;
  border-radius: var(--radius-card);
  overflow: hidden;
  background:
    radial-gradient(900px 480px at 30% 55%, #0E1D19 0%, transparent 60%),
    linear-gradient(155deg, #0A1713 0%, #071009 60%, #05100D 100%);
  isolation: isolate;
  touch-action: none;
}
.board-dots {
  position: absolute;
  inset: 0;
  background-image: radial-gradient(rgba(190, 235, 220, 0.15) 0.5px, transparent 0.7px);
  background-size: 22px 22px;
  -webkit-mask-image: linear-gradient(120deg, rgba(0,0,0,0.5), transparent 75%);
  mask-image: linear-gradient(120deg, rgba(0,0,0,0.5), transparent 75%);
  pointer-events: none;
}
.board-vignette {
  position: absolute;
  inset: 0;
  background: radial-gradient(75% 90% at 50% 45%, transparent 55%, rgba(3, 9, 7, 0.55) 100%);
  pointer-events: none;
}
.wires { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }

/* 发丝谱线 */
.wire-ghost { fill: none; stroke: rgba(190, 235, 220, 0.1); stroke-width: 0.6; }
.wire {
  fill: none;
  stroke: rgba(214, 244, 232, 0.72);
  filter: drop-shadow(0 0 3px rgba(140, 230, 200, 0.45));
}
.strand.hot .wire { stroke: rgba(235, 255, 248, 0.95); }

/* 沿线运动的小实心圆圈 */
.pulse-dot {
  fill: rgba(240, 255, 250, 0.96);
  filter: drop-shadow(0 0 4px rgba(170, 255, 225, 0.9));
}

/* 可拖拽元素通用 */
.draggable { position: absolute; cursor: grab; user-select: none; }
.draggable:active { cursor: grabbing; }
/* 归位动画：CSS 过渡驱动，不依赖 rAF（帧率饥饿环境同样生效） */
.board.homing .draggable {
  transition: left 700ms var(--ease-spring), top 700ms var(--ease-spring);
}

/* 核心光球 */
.orb {
  width: 96px;
  height: 96px;
  display: grid;
  place-items: center;
  z-index: 2;
}
.orb-glow {
  position: absolute;
  inset: -30px;
  border-radius: 50%;
  background: radial-gradient(circle,
    rgba(201, 184, 255, 0.75) 0%,
    rgba(139, 92, 246, 0.55) 32%,
    rgba(91, 111, 255, 0.22) 58%,
    transparent 74%);
  filter: blur(6px);
  pointer-events: none;
}
.orb-body { position: relative; display: flex; flex-direction: column; align-items: center; gap: 1px; }
.orb-num { color: #fff; font-size: 17px; font-weight: 700; text-shadow: 0 0 12px rgba(200, 184, 255, 0.9); }
.orb-label { color: rgba(235, 240, 255, 0.85); font-size: 11px; }

/* 方形中继 */
.relay {
  position: absolute;
  width: 36px;
  height: 26px;
  border-radius: 7px;
  display: grid;
  place-items: center;
  background: rgba(10, 24, 19, 0.92);
  border: 1px solid rgba(190, 235, 220, 0.3);
  z-index: 2;
  pointer-events: none;
}
.relay-num {
  color: rgba(226, 248, 240, 0.9);
  font-size: 11px;
  font-weight: 600;
  font-family: var(--font-mono);
  pointer-events: none;
}

/* 条目卡 */
.entry {
  width: 320px;
  height: 66px;
  border-radius: 11px;
  padding: 7px 12px 6px;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(190, 235, 220, 0.1);
  z-index: 2;
  transition: background 200ms var(--ease-standard), border-color 200ms var(--ease-standard), box-shadow 200ms var(--ease-standard);
}
.entry:hover, .entry.active {
  background: rgba(190, 235, 220, 0.09);
  border-color: rgba(190, 235, 220, 0.38);
  box-shadow: 0 0 18px rgba(80, 220, 190, 0.12);
}
.entry-main { display: flex; align-items: center; gap: 9px; }
.entry-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; }
.entry-name { flex: none; color: var(--text-primary); font-size: var(--fs-13); font-weight: 600; }
.entry-bar {
  flex: 1;
  height: 3px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}
.entry-bar i { display: block; height: 100%; border-radius: 2px; opacity: 0.85; }
.entry-count { color: var(--text-primary); font-size: var(--fs-13); font-weight: 700; }
.entry-count i { font-style: normal; font-size: 10px; color: var(--text-tertiary); margin-left: 2px; }
.entry-sub {
  display: flex;
  gap: 7px;
  margin: 4px 0 0 16px;
  font-size: 10px;
  overflow: hidden;
  white-space: nowrap;
}
.sub-doc {
  padding: 1px 7px;
  border-radius: 6px;
  background: rgba(190, 235, 220, 0.06);
  border: 1px solid rgba(190, 235, 220, 0.08);
}

/* 详情面板（固定） */
.detail {
  position: absolute;
  right: 24px;
  top: 24px;
  width: 264px;
  z-index: 3;
  border-radius: var(--radius-card);
  padding: 14px 16px;
  background: linear-gradient(160deg, rgba(16, 34, 28, 0.96), rgba(8, 18, 14, 0.97));
  border: 1px solid rgba(190, 235, 220, 0.16);
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.45);
}
.dt-kicker { margin: 0 0 4px; font-size: 10px; letter-spacing: 0.12em; }
.dt-name { margin: 0 0 10px; font-size: var(--fs-16); font-weight: 700; color: var(--text-primary); }
.dt-gauge { display: flex; align-items: center; gap: 14px; }
.gauge { width: 66px; height: 66px; }
.gauge circle { transition: stroke-dasharray 600ms var(--ease-spring); }
.gauge-num { fill: var(--text-primary); font-size: 17px; font-weight: 700; font-family: var(--font-mono); }
.gauge-meta { display: flex; flex-direction: column; gap: 3px; font-size: var(--fs-12); }
.dt-rows {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid rgba(190, 235, 220, 0.1);
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.dt-row { display: flex; justify-content: space-between; font-size: var(--fs-12); }
.rel-w { color: #5EEAD4; font-weight: 600; }

/* 角落统计芯片 */
.chips {
  position: absolute;
  right: 24px;
  bottom: 20px;
  display: flex;
  gap: 8px;
  z-index: 2;
}
.chip {
  padding: 5px 12px;
  border-radius: 9px;
  border: 1px solid rgba(190, 235, 220, 0.16);
  background: rgba(10, 24, 19, 0.8);
  color: rgba(226, 248, 240, 0.85);
  font-size: var(--fs-12);
}
.chip.hot {
  border-color: rgba(52, 211, 153, 0.4);
  color: var(--success);
}

@media (prefers-reduced-motion: reduce) {
  .pulse-dot { display: none; }
}
</style>
