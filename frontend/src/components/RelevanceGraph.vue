<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue';
import { useAppStore } from '../stores/app';

/**
 * 资料相关性暗场板 v3 —— 1:1 对齐 69ism「Control AI Policy Platform」实拍帧：
 * 满幅深青绿暗场 + 点阵纹理；左侧紫色光球核心；发丝级谱线经方形中继
 * 扇出到右侧密集条目列（含子文档行增密）；右侧高详情玻璃面板
 * （份额环 + 关联 Top3）；角落统计芯片。fx 关 / reduced-motion → 停止脉动。
 * 数据为示例（folders / docs / links），接 GET /api/v1/files/relevance 后删除。
 */
const props = defineProps({
  folders: { type: Array, required: true },
  links: { type: Array, required: true },       // 分类间关联 [{ a, b, w }]
  docs: { type: Object, default: () => ({}) }   // { 分类名: [文档名×2] } 子文档行（增密）
});
const emit = defineEmits(['select']);

const store = useAppStore();
const hoverName = ref(null);
const selected = ref(props.folders[0]?.name ?? '');
const fx = computed(() => store.fxOn && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);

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

/* —— 几何：DOM 量测后计算谱线（核心 → 中继 → 条目行左缘） —— */
const board = ref(null);
const orbEl = ref(null);
const svgEl = ref(null);
const rowEls = new Map();
const strands = ref([]); // { name, d, relayX, relayY, color, w }
let ro = null;

function recompute() {
  const b = board.value;
  const svg = svgEl.value;
  const orb = orbEl.value;
  if (!b || !svg || !orb) return;
  const bb = b.getBoundingClientRect();
  const ob = orb.getBoundingClientRect();
  const cx = ob.left + ob.width / 2 - bb.left;
  const cy = ob.top + ob.height / 2 - bb.top;
  svg.setAttribute('viewBox', `0 0 ${Math.round(bb.width)} ${Math.round(bb.height)}`);
  const relayX = Math.round(bb.width * 0.52);

  const out = [];
  rowEls.forEach((el, name) => {
    const rb = el.getBoundingClientRect();
    const tx = rb.left - bb.left;
    const ty = rb.top + 14 - bb.top; // 主行中线
    const info = byName.value[name];
    const w = Math.min(1, (info?.count ?? 1) / 64);
    const d =
      `M ${cx.toFixed(1)} ${cy.toFixed(1)} ` +
      `C ${(cx + 70).toFixed(1)} ${(cy + (ty - cy) * 0.06).toFixed(1)}, ${(relayX - 130).toFixed(1)} ${ty.toFixed(1)}, ${relayX} ${ty.toFixed(1)} ` +
      `S ${(tx - 70).toFixed(1)} ${ty.toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`;
    out.push({ name, d, relayX, relayY: ty, color: info?.colorB ?? '#38BDF8', w });
  });
  strands.value = out;
}

onMounted(() => {
  nextTick(() => recompute());
  setTimeout(recompute, 900);   // 字体/入场动画稳定后校准
  setTimeout(recompute, 2200);
  ro = new ResizeObserver(() => recompute());
  if (board.value) ro.observe(board.value);
});
onUnmounted(() => ro?.disconnect());

function tap(name) {
  selected.value = name;
  emit('select', name);
}

const setRowRef = (name) => (el) => { if (el) rowEls.set(name, el); else rowEls.delete(name); };
</script>

<template>
  <div ref="board" class="board">
    <!-- 点阵纹理 + 暗角 -->
    <div class="board-dots" aria-hidden="true"></div>
    <div class="board-vignette" aria-hidden="true"></div>

    <!-- 谱线层 -->
    <svg ref="svgEl" class="wires" aria-hidden="true">
      <g v-for="s in strands" :key="s.name" class="strand" :class="{ hot: activeName === s.name }">
        <path :d="s.d" class="wire-ghost" />
        <path :d="s.d" class="wire" :style="{ strokeWidth: (0.7 + s.w * 1.1).toFixed(2) }" />
        <path
          v-if="fx"
          :d="s.d"
          class="wire-pulse"
          :style="{
            animationDuration: (6 - s.w * 3.4).toFixed(1) + 's',
            opacity: activeName === s.name ? 1 : 0.4,
          }"
        />
        <!-- 中继方块 -->
        <rect :x="s.relayX - 18" :y="s.relayY - 13" width="36" height="26" rx="7" class="relay-box"
              :class="{ hot: activeName === s.name }" />
        <text :x="s.relayX" :y="s.relayY + 4.5" text-anchor="middle" class="relay-num">{{ byName[s.name]?.count }}</text>
      </g>
    </svg>

    <!-- 核心光球 -->
    <div ref="orbEl" class="orb" @click="tap(props.folders[0]?.name)">
      <div class="orb-glow" aria-hidden="true"></div>
      <div class="orb-body">
        <span class="orb-num num">{{ total }}</span>
        <span class="orb-label">资料库</span>
      </div>
    </div>

    <!-- 右侧条目列（含子文档行，增密） -->
    <div class="entries">
      <div
        v-for="e in folders"
        :key="e.name"
        :ref="setRowRef(e.name)"
        class="entry"
        :class="{ active: activeName === e.name }"
        @mouseenter="hoverName = e.name"
        @mouseleave="hoverName = null"
        @click="tap(e.name)"
      >
        <div class="entry-main">
          <span class="entry-dot" :style="{ background: e.colorB }"></span>
          <span class="entry-name">{{ e.name }}</span>
          <span class="entry-bar"><i :style="{ width: Math.min(100, (e.count / 64) * 100) + '%', background: e.colorB }"></i></span>
          <span class="entry-count num">{{ e.count }}<i>份</i></span>
        </div>
        <div class="entry-sub text-tertiary">
          <span v-for="(d, di) in (docs[e.name] || [])" :key="di" class="sub-doc">{{ d }}</span>
        </div>
      </div>
    </div>

    <!-- 右侧高详情面板 -->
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
    </div>
  </div>
</template>

<style scoped>
/* —— 满幅暗场板（对齐参考帧的深青绿任务控制台） —— */
.board {
  position: relative;
  min-height: 560px;
  border-radius: var(--radius-card);
  overflow: hidden;
  background:
    radial-gradient(900px 480px at 30% 55%, #0E1D19 0%, transparent 60%),
    linear-gradient(155deg, #0A1713 0%, #071009 60%, #05100D 100%);
  isolation: isolate;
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
.wire-pulse {
  fill: none;
  stroke: rgba(235, 255, 248, 0.95);
  stroke-linecap: round;
  stroke-dasharray: 5 52;
  filter: drop-shadow(0 0 5px rgba(160, 255, 220, 0.9));
  animation: board-pulse 4.5s linear infinite;
}
@keyframes board-pulse { to { stroke-dashoffset: -114; } }

/* 中继方块 */
.relay-box {
  fill: rgba(10, 24, 19, 0.92);
  stroke: rgba(190, 235, 220, 0.3);
  transition: all 200ms var(--ease-standard);
}
.relay-box.hot {
  fill: rgba(24, 48, 40, 0.95);
  stroke: rgba(210, 250, 235, 0.85);
}
.relay-num {
  fill: rgba(226, 248, 240, 0.9);
  font-size: 11px;
  font-weight: 600;
  font-family: var(--font-mono);
  pointer-events: none;
}

/* 核心光球（紫核，对齐参考） */
.orb {
  position: absolute;
  left: 56px;
  top: 50%;
  transform: translateY(-50%);
  width: 96px;
  height: 96px;
  display: grid;
  place-items: center;
  cursor: pointer;
  z-index: 2;
}
.orb-glow {
  position: absolute;
  inset: -34px;
  border-radius: 50%;
  background: radial-gradient(circle,
    rgba(201, 184, 255, 0.75) 0%,
    rgba(139, 92, 246, 0.55) 32%,
    rgba(91, 111, 255, 0.22) 58%,
    transparent 74%);
  filter: blur(6px);
  animation: orb-breath 5s var(--ease-standard) infinite;
}
@keyframes orb-breath {
  0%, 100% { opacity: 0.8; transform: scale(1); }
  50% { opacity: 1; transform: scale(1.07); }
}
.orb-body {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
}
.orb-num { color: #fff; font-size: 17px; font-weight: 700; text-shadow: 0 0 12px rgba(200, 184, 255, 0.9); }
.orb-label { color: rgba(235, 240, 255, 0.85); font-size: 11px; }

/* 条目列（右侧 34% 宽） */
.entries {
  position: absolute;
  right: 304px;   /* 让位右侧详情面板（264 + 间距） */
  top: 24px;
  bottom: 64px;
  width: 320px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 2;
}
.entry {
  border-radius: 11px;
  padding: 7px 12px 6px;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(190, 235, 220, 0.1);
  cursor: pointer;
  transition: all 200ms var(--ease-standard);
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

/* 详情面板（右侧高玻璃） */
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
  .wire-pulse, .orb-glow { animation: none; }
}
</style>
