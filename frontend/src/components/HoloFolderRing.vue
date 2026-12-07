<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import AppIcon from './AppIcon.vue';
import { useAppStore } from '../stores/app';
import { useToastStore } from '../stores/toast';

/**
 * 全息文件夹环（视觉核心件，对齐参考视频第 3 集「3D 环形文件夹」）
 * - 纯 CSS 3D（perspective + preserve-3d）+ 原生 JS 旋转物理，零新依赖
 * - 自动缓旋 / 拖拽甩动惯性 / 点击非前排自转到前排 / 前排高亮聚焦 + 读出面板
 * - fx 关闭或 reduced-motion → 降级为玻璃芯片行（PRD §6.7：特效全关仍完整可用）
 * - 数据为示例数据（folders 由调用方传入），接 API 后删除 mock
 */
const props = defineProps({
  folders: { type: Array, required: true }, // { id, name, count, icon, colorA/B/C, updated }
});

const router = useRouter();
const store = useAppStore();
const toast = useToastStore();

const fx = computed(() => store.fxOn && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);

const stageEl = ref(null);
const ringEl = ref(null);
const itemEls = new Map();

const n = computed(() => props.folders.length);
const step = computed(() => 360 / Math.max(1, n.value));
const frontIndex = ref(0);

/* —— 尺寸：半径随容器自适应（必须响应式：模板 :style 绑定引用它，
      否则 frontIndex 翻转触发重渲染时会把过期半径写回，造成径向跳动） —— */
const radius = ref(240);
let ro = null;

function measure() {
  if (!stageEl.value) return;
  const w = stageEl.value.clientWidth;
  radius.value = Math.round(Math.min(Math.max(w * 0.3, 130), 290));
  // 半径变化由 Vue 重渲染统一应用 item transform，此处不再命令式改写（防新旧值打架）
}

/* —— 旋转状态（绕过 Vue 响应式，直接写 transform，保证 60fps） —— */
let rotation = 0;
let velocity = 0;          // 惯性角速度（deg/frame）
let autoSpeed = 0.06;      // 自动缓旋（deg/frame，约 100s 一圈）
let spinTarget = null;     // 自转对齐目标（点击非前排时）
let dragging = false;
let dragMoved = false;
let lastX = 0;
let raf = 0;
let running = false;

function applyRotation() {
  if (!ringEl.value) return;
  ringEl.value.style.transform = `rotateX(-8deg) rotateY(${rotation}deg)`;
  // 逐项景深透明度：只写叶子元素。preserve-3d 容器（.holo-face.front）一旦
  // opacity<1 会作为分组属性强制扁平化整棵子树 —— 磨砂前袋的 backdrop-filter
  // 采样链随之断裂（转到非正前位置时磨砂遮罩变透明的根因）。
  itemEls.forEach((el) => {
    const a = Number(el.dataset.angle);
    const cos = Math.cos(((a + rotation) * Math.PI) / 180);
    const v = 0.28 + 0.72 * Math.max(0, cos);
    if (!el._faces) {
      el._faces = {
        folderBack: el.querySelector('.folder-back'),
        paper1: el.querySelector('.folder-paper.p1'),
        paper2: el.querySelector('.folder-paper.p2'),
        pocket: el.querySelector('.folder-pocket'),
        backFace: el.querySelector('.holo-face.back'),
        label: el.querySelector('.holo-label'),
      };
    }
    // 面向用户的文件夹（±70°）标记为可激活：可点击 + 悬停开袋
    el.classList.toggle('is-visible', cos >= VISIBILITY_COS);
    const { folderBack, paper1, paper2, pocket, backFace, label } = el._faces;
    if (folderBack) folderBack.style.opacity = v.toFixed(3);
    if (paper1) paper1.style.opacity = v.toFixed(3);
    if (paper2) paper2.style.opacity = v.toFixed(3);
    if (pocket) pocket.style.opacity = v.toFixed(3);
    if (backFace) backFace.style.opacity = (v * 0.55).toFixed(3);
    if (label) label.style.opacity = (0.3 + 0.7 * Math.max(0, cos)).toFixed(3);
  });
}

function updateFront() {
  const idx = ((Math.round(-rotation / step.value) % n.value) + n.value) % n.value;
  if (idx !== frontIndex.value) frontIndex.value = idx;
}

function loop() {
  if (!running) return;
  if (!dragging) {
    if (spinTarget != null) {
      // 自转对齐（ease-out）
      const diff = spinTarget - rotation;
      rotation += diff * 0.14;
      if (Math.abs(diff) < 0.15) { rotation = spinTarget; spinTarget = null; }
    } else {
      rotation += velocity;
      velocity *= 0.94;
      if (Math.abs(velocity) < 0.015) velocity = 0;
      if (velocity === 0 && spinTarget == null) rotation += autoSpeed;
    }
    applyRotation();
    updateFront();
  }
  raf = requestAnimationFrame(loop);
}

function start() {
  if (running || !fx.value) return;
  running = true;
  raf = requestAnimationFrame(loop);
}
function stop() {
  running = false;
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

/* —— 拖拽 —— */
function onPointerDown(e) {
  if (!fx.value) return;
  dragging = true;
  dragMoved = false;
  lastX = e.clientX;
  spinTarget = null;
  velocity = 0;
  try { stageEl.value.setPointerCapture(e.pointerId); } catch { /* 合成事件无有效 pointerId，忽略 */ }
}
function onPointerMove(e) {
  if (!dragging) return;
  const dx = e.clientX - lastX;
  if (Math.abs(dx) > 2) dragMoved = true;
  lastX = e.clientX;
  const delta = dx * 0.28;
  rotation += delta;
  // 钳制惯性速度：防止松手瞬间的 pointermove 尖峰把环甩跳（微交互参考 2：可打断、不失控）
  velocity = Math.max(-8, Math.min(8, delta));
  applyRotation();
  updateFront();
}
function onPointerUp(e) {
  if (!dragging) return;
  dragging = false;
  // 点击解析：pointer capture 会把 click 重定向到舞台，文件夹上的 @click 永远不触发，
  // 因此在 pointerup 用坐标命中测试还原"用户点的是哪个文件夹"
  if (!dragMoved && e.clientX != null) {
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const item = hit && hit.closest('.holo-item');
    if (item) {
      const idx = [...stageEl.value.querySelectorAll('.holo-item')].indexOf(item);
      if (idx >= 0) onItemTap(idx);
    }
  }
}

/* —— 点击：面向用户的可见文件夹（±70° 内的 2–3 个）直接激活，背面不响应 —— */
const VISIBILITY_COS = 0.35; // cos(70°)≈0.34：45° 邻位（cos≈0.71）可点，90° 侧位（cos≈0）不可点

function onItemTap(i) {
  if (dragMoved) return;
  const cos = Math.cos(((i * step.value) + rotation) * Math.PI / 180);
  if (cos < VISIBILITY_COS) return; // 背面/侧后方：不响应，避免"自转对齐"的突兀感
  toast.success(`打开「${props.folders[i].name}」（示例）`);
  router.push('/files');
}

/* —— 降级：fx 关 → 芯片行 —— */
// 舞台的尺寸观察：特效关闭时舞台会被销毁，重新打开后是新元素，所以每次开启都重新观察当前这一个
function observeStage() {
  measure();
  if (!ro) ro = new ResizeObserver(measure);
  ro.disconnect();
  ro.observe(stageEl.value);
}
// flush: post —— 开启特效时等舞台渲染出来再量，否则拿不到元素
watch(fx, (on) => {
  if (!on) { stop(); return; }
  if (stageEl.value) observeStage();
  start();
}, { flush: 'post' });

const onVisibility = () => {
  if (document.hidden) stop();
  else start();
};

onMounted(() => {
  // 以降级形态挂载（特效关 / reduced-motion）时没有舞台，不观察；等特效打开再补
  if (stageEl.value) observeStage();
  document.addEventListener('visibilitychange', onVisibility);
  start();
});
onUnmounted(() => {
  stop();
  ro?.disconnect();
  document.removeEventListener('visibilitychange', onVisibility);
});

/** 空占位：分类尚未加载（换号清理 / 新库为空）时读出面板仍要有完整结构，否则模板取 front.id 会报错 */
const EMPTY_FOLDER = { id: 'empty', name: '暂无分类', count: 0, icon: 'folder', colorA: '', colorB: '', colorC: '', updated: '' };
const front = computed(() => props.folders[frontIndex.value] ?? props.folders[0] ?? EMPTY_FOLDER);
</script>

<template>
  <!-- fx 关：玻璃芯片行降级 -->
  <div v-if="!fx" class="holo-chips">
    <button v-for="f in folders" :key="f.id" class="holo-chip" @click="router.push('/files')">
      <AppIcon :name="f.icon" :size="16" />
      <span>{{ f.name }}</span>
      <span class="chip-count num">{{ f.count }}</span>
    </button>
  </div>

  <!-- 3D 环形 -->
  <div v-else class="holo" aria-label="资料库全息文件夹环，可拖拽旋转">
    <div class="holo-head">
      <div class="holo-title">
        <h2>资料库 · 全息文件夹</h2>
        <span class="hint text-tertiary">拖拽旋转 · 点击打开</span>
      </div>
      <!-- 固定尺寸读出槽位：换面板时不挤压标题行（消除布局跳动） -->
      <div class="readout-slot">
        <transition name="readout" mode="out-in">
          <div class="readout" :key="front.id">
            <span class="readout-icon" :style="{ color: front.colorB }"><AppIcon :name="front.icon" :size="15" /></span>
            <span class="readout-name">{{ front.name }}</span>
            <span class="badge accent num">{{ front.count }} 份</span>
            <span class="readout-time text-tertiary">{{ front.updated }}</span>
          </div>
        </transition>
      </div>
    </div>

    <div
      ref="stageEl"
      class="holo-stage"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <div ref="ringEl" class="holo-ring">
        <div
          v-for="(f, i) in folders"
          :key="f.id"
          :ref="(el) => itemEls.set(i, el)"
          class="holo-item"
          :class="{ 'is-front': i === frontIndex }"
          :data-angle="i * step"
          :style="{ transform: `rotateY(${i * step}deg) translateZ(${radius}px)` }"
          tabindex="0"
          role="button"
          :aria-label="`打开 ${f.name}（${f.count} 份）`"
          @keydown.enter="onItemTap(i)"
        >
          <!-- BOLI 式三层拟态文件夹：后板 → 露出的彩纸 → 磨砂前袋 -->
          <div class="holo-face front" :style="{ '--fa': f.colorA, '--fb': f.colorB, '--fc': f.colorC }">
            <div class="folder-back"></div>
            <div class="folder-paper p1"></div>
            <div class="folder-paper p2"></div>
            <div class="folder-pocket">
              <div class="pocket-tab"></div>
              <div class="pocket-main">
                <span class="face-icon"><AppIcon :name="f.icon" :size="20" /></span>
                <span class="face-count num">{{ f.count }}</span>
              </div>
            </div>
          </div>
          <div class="holo-face back">
            <div class="face-tab dim"></div>
            <div class="face-body dim">
              <span class="face-icon"><AppIcon :name="f.icon" :size="24" /></span>
            </div>
          </div>
          <div class="holo-label">{{ f.name }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.holo {
  user-select: none;
  touch-action: pan-y;
}
.holo-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  margin-bottom: var(--sp-2);
}
.holo-title h2 {
  margin: 0;
  font-size: var(--fs-16);
  font-weight: 600;
  display: inline;
}
.hint { margin-left: 10px; font-size: var(--fs-12); }

/* 固定尺寸读出槽位：换面板时标题行零位移 */
.readout-slot {
  position: relative;
  min-width: 218px;
  height: 32px;
  display: flex;
  justify-content: flex-end;
}
.readout {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 14px;
  border-radius: var(--radius-btn);
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.05);
  font-size: var(--fs-13);
  white-space: nowrap;
}
.readout-enter-active { transition: all 240ms var(--ease-spring); }
.readout-leave-active { transition: all 160ms var(--ease-standard); position: absolute; right: 0; top: 0; }
.readout-enter-from { opacity: 0; transform: translateY(6px); }
.readout-leave-to { opacity: 0; }
.readout-time { font-size: var(--fs-12); }

/* 3D 舞台：高度需容纳 rotateX 倾角下前方放大后的文件夹 + 底部名称标签（300px 实测刚好） */
.holo-stage {
  position: relative;
  height: 300px;
  perspective: 1150px;
  cursor: grab;
  overflow: hidden;
}
.holo-stage:active { cursor: grabbing; }
.holo-ring {
  position: absolute;
  left: 50%;
  top: 45%;
  width: 0;
  height: 0;
  transform-style: preserve-3d;
  will-change: transform;
}
.holo-item {
  position: absolute;
  left: -76px;
  top: -78px;
  width: 152px;
  transform-style: preserve-3d;
  will-change: transform;
  transition: none;
}
.holo-item.is-front .folder-back {
  box-shadow:
    0 14px 40px rgba(0, 0, 0, 0.45),
    0 0 26px color-mix(in srgb, var(--fb), transparent 72%);
}
.holo-item.is-front .holo-label {
  opacity: 1;
  color: var(--text-primary);
}

/* 文件夹面（正/背） */
.holo-face {
  position: absolute;
  inset: 0;
  width: 152px;
  height: 130px;
  backface-visibility: hidden;
  border-radius: 14px;
  overflow: hidden;
}
/* —— BOLI 式三层拟态文件夹（前视组） ——
   .front 是 preserve-3d 容器：禁止加 overflow:hidden / filter / backdrop-filter /
   opacity<1（分组属性会强制扁平化，破坏层间 3D）。 */
.holo-face.front {
  transform: translateZ(0);
  transform-style: preserve-3d;
  /* 覆写基类 overflow:hidden —— 分组属性会扁平化内部 3D 分层（BOLI 结构必需） */
  overflow: visible;
}

/* 1) 后板 */
.folder-back {
  position: absolute;
  inset: 0;
  height: 128px;
  border-radius: 14px;
  backface-visibility: hidden;
  background: linear-gradient(155deg,
    color-mix(in srgb, var(--fa) 36%, transparent),
    color-mix(in srgb, var(--fc) 74%, transparent));
  border: 1px solid color-mix(in srgb, var(--fb) 30%, rgba(255, 255, 255, 0.14));
  box-shadow: 0 14px 34px rgba(0, 0, 0, 0.4);
  /* 前排交接平滑化：消除 is-front 翻转瞬间的辉光/描边突变（跳动源之二） */
  transition: box-shadow 240ms var(--ease-standard), border-color 240ms var(--ease-standard);
}

/* 2) 外露彩纸（文档拟态：圆角纸 + 行纹） */
.folder-paper {
  position: absolute;
  left: 9px;
  right: 9px;
  top: 9px;
  height: 110px;
  border-radius: 8px;
  backface-visibility: hidden;
  border: 1px solid rgba(255, 255, 255, 0.2);
  filter: blur(1.3px);  /* 纸张柔焦：替代 backdrop-filter 的"磨砂内容"，任意角度零错位 */
  transition: transform 380ms var(--ease-spring);
}
.folder-paper::after {
  content: "";
  position: absolute;
  left: 12px;
  right: 12px;
  top: 14px;
  height: 40px;
  border-radius: 2px;
  background: repeating-linear-gradient(180deg,
    rgba(12, 22, 52, 0.15) 0 2px, transparent 2px 9px);
}
.folder-paper.p1 {
  transform: translateZ(-4px) rotate(-3.5deg);
  background: linear-gradient(180deg,
    color-mix(in srgb, var(--fb) 72%, #ffffff),
    color-mix(in srgb, var(--fa) 78%, #ffffff));
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.3);
}
.folder-paper.p2 {
  transform: translateZ(1px) rotate(2.6deg);
  background: linear-gradient(180deg, #F2F7FF, #DCE9FF);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.26);
}

/* 3) 磨砂前袋：高遮盖 wash + 纸张柔焦合成磨砂质感（不用 backdrop-filter，旋转零错位） */
.folder-pocket {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 84px;
  transform: translateZ(12px);
  transform-origin: bottom;
  backface-visibility: hidden;
  transition: transform 420ms var(--ease-spring);
}
.pocket-tab {
  position: absolute;
  top: -14px;
  left: 12px;
  width: 58px;
  height: 16px;
  border-radius: 8px 12px 0 0;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.5), rgba(255, 255, 255, 0.28));
  border: 1px solid color-mix(in srgb, var(--fb) 38%, rgba(255, 255, 255, 0.26));
  border-bottom: none;
}
.pocket-main {
  position: absolute;
  inset: 0;
  border-radius: 12px 12px 14px 14px;
  /* 假磨砂 wash（不依赖 backdrop-filter）：纸张已自带柔焦，此处高遮盖白雾
     在任何旋转角度都零采样错位 */
  background: linear-gradient(165deg,
    rgba(255, 255, 255, 0.52),
    rgba(255, 255, 255, 0.26) 55%,
    rgba(238, 246, 255, 0.34));
  border: 1px solid color-mix(in srgb, var(--fb) 40%, rgba(255, 255, 255, 0.26));
  box-shadow:
    0 12px 26px rgba(0, 0, 0, 0.38),
    inset 0 1px 0 rgba(255, 255, 255, 0.3),
    inset -16px 0 26px color-mix(in srgb, var(--fb), transparent 82%);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  /* is-front 交接平滑化（跳动源之二） */
  transition: box-shadow 240ms var(--ease-standard), border-color 240ms var(--ease-standard);
}

/* 文件夹打开微交互（可见文件夹悬停：前袋前倾 + 彩纸上浮） */
.holo-item.is-visible { cursor: pointer; }
.holo-item.is-visible:hover .folder-pocket {
  transform: translateZ(16px) rotateX(-13deg);
}
.holo-item.is-visible:hover .folder-paper.p1 {
  transform: translateZ(-3px) rotate(-6deg) translateY(-5px);
}
.holo-item.is-visible:hover .folder-paper.p2 {
  transform: translateZ(1px) rotate(5deg) translateY(-9px);
}
.holo-item.is-front .pocket-main {
  box-shadow:
    0 14px 40px rgba(0, 0, 0, 0.45),
    0 0 30px color-mix(in srgb, var(--fb), transparent 64%),
    inset 0 1px 0 rgba(255, 255, 255, 0.34),
    inset -16px 0 26px color-mix(in srgb, var(--fb), transparent 80%);
}
.holo-face.back {
  transform: rotateY(180deg) translateZ(2px);
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.06), rgba(10, 14, 30, 0.52));
  border: 1px solid rgba(255, 255, 255, 0.08);
}

/* 文件夹造型：顶部标签耳 + 主体 */
.face-tab {
  position: absolute;
  top: 0;
  left: 14px;
  width: 56px;
  height: 16px;
  border-radius: 8px 12px 0 0;
  background: inherit;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-bottom: none;
}
.face-tab.dim { background: rgba(255, 255, 255, 0.03); }
.face-body {
  position: absolute;
  inset: 8px 0 0 0;
  bottom: 0;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
/* 磨砂前袋内：图标/数字在浅色磨砂上，用白+深描影保证对比（PRD §6.1 对比度优先） */
.pocket-main .face-icon {
  color: #ffffff;
  filter: drop-shadow(0 1px 5px rgba(8, 14, 32, 0.45));
}
.pocket-main .face-count {
  font-size: 26px;
  color: #ffffff;
  text-shadow: 0 2px 12px rgba(8, 14, 32, 0.5);
}
.face-icon {
  color: var(--fb);
  opacity: 1;
  filter: drop-shadow(0 0 9px color-mix(in srgb, var(--fb), transparent 35%));
}
.back .face-icon { opacity: 0.22; filter: none; }
.face-count {
  font-size: var(--fs-20);
  font-weight: 700;
  color: var(--text-primary);
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.4);
}

/* 名称标签 */
.holo-label {
  position: absolute;
  left: 0;
  right: 0;
  top: 136px;
  text-align: center;
  font-size: var(--fs-13);
  font-weight: 500;
  color: var(--text-secondary);
  white-space: nowrap;
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.5);
  opacity: 0.55;
  transition: opacity 240ms var(--ease-standard);
}

/* 读出切换动画 */
.readout-swap-enter-active { transition: all 240ms var(--ease-spring); }
.readout-swap-leave-active { transition: all 160ms var(--ease-standard); }
.readout-swap-enter-from { opacity: 0; transform: translateY(6px); }
.readout-swap-leave-to { opacity: 0; }

/* fx 关：芯片行降级 */
.holo-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.holo-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: var(--radius-btn);
  border: 1px solid var(--glass-border);
  background: var(--glass-bg);
  color: var(--text-secondary);
  font-size: var(--fs-13);
  font-family: inherit;
  cursor: pointer;
}
.holo-chip:hover { background: var(--glass-bg-hover); color: var(--text-primary); }
.chip-count { color: var(--accent-to); font-weight: 600; }
</style>
