<script setup>
import { ref, computed, nextTick } from 'vue';
import GlassDialog from './GlassDialog.vue';
import GlassButton from './GlassButton.vue';
import AppIcon from './AppIcon.vue';
import EmptyState from './EmptyState.vue';
import { useAppStore } from '../stores/app';
import { useLibraryStore } from '../stores/library';
import { useFileStore } from '../stores/files';
import { useToastStore } from '../stores/toast';
import { FILE_ACCEPT, validateFile, fileKind } from '../lib/files';
import { prettySize } from '../lib/format';

/**
 * 上传文件弹窗（PRD §4.11 / §6.5 #10）：拖拽 + 点击双入口，可多选，逐个上传并显示进度。
 * 校验不通过（类型 / 大小 / 文件名）的文件即时 toast 并在列表中标红，不会进入上传队列。
 * 接 API 后：POST /api/v1/files（multipart：file + category），进度取 XHR 的 upload.progress；
 * 413 / 415 / 400 的错误信息显示在对应行，可重试。
 */
const emit = defineEmits(['done']);
const store = useAppStore();
const library = useLibraryStore();
const fileStore = useFileStore();
const toast = useToastStore();

const dlg = ref(null);
const inputEl = ref(null);
const dragging = ref(false);
const cat = ref('');
const queue = ref([]); // [{ id, file, name, bytes, status: wait | uploading | done | error, progress, error, retryable }]
const running = ref(false);
let seq = 0;

const busy = computed(() => running.value);
const waitCount = computed(() => queue.value.filter((q) => q.status === 'wait').length);
const doneCount = computed(() => queue.value.filter((q) => q.status === 'done').length);
const errorCount = computed(() => queue.value.filter((q) => q.status === 'error').length);
const activePct = computed(() => queue.value.find((q) => q.status === 'uploading')?.progress ?? 0);

const KIND_ICON = { image: 'image', archive: 'folder', video: 'file', doc: 'file', sheet: 'file', slides: 'file', file: 'file' };
const iconOf = (name) => KIND_ICON[fileKind(name)] || 'file';

function stateText(q) {
  if (q.status === 'uploading') return `上传中 ${q.progress}%`;
  if (q.status === 'done') return '已上传';
  if (q.status === 'error') return '上传失败';
  return '等待上传';
}

/** 打开弹窗；files 为拖拽进来的文件（可空），presetCat 为页面当前分类 */
function open(files = [], presetCat = '') {
  queue.value = [];
  const names = library.folders.map((f) => f.name);
  cat.value = names.includes(presetCat) ? presetCat : names[0] || '';
  dlg.value.open();
  if (files.length) enqueue(files);
}
function enqueue(fileList) {
  const list = [...fileList];
  if (!list.length) return;
  let rejected = 0;
  list.forEach((file) => {
    const error = validateFile(file);
    if (error) rejected += 1;
    queue.value.push({
      id: (seq += 1), file, name: file.name, bytes: file.size,
      status: error ? 'error' : 'wait', progress: 0, error, retryable: false, // 校验不通过的文件不能重试，只能移除
    });
  });
  // 超限 / 类型错误即时提示（PRD §6.5 上传控件）
  if (rejected) toast.error(`${rejected} 个文件未通过校验，已在列表中标出原因`);
}
function pick() {
  inputEl.value?.click();
}
function onPick(e) {
  enqueue(e.target.files);
  e.target.value = '';
}
function onDrop(e) {
  dragging.value = false;
  enqueue(e.dataTransfer?.files);
}
function retry(id) {
  const q = queue.value.find((x) => x.id === id);
  if (!q) return;
  q.status = 'wait';
  q.progress = 0;
  q.error = '';
  q.retryable = false;
}
function removeRow(id) {
  queue.value = queue.value.filter((q) => q.id !== id);
}
async function start() {
  if (running.value || !cat.value) return;
  running.value = true;
  try {
    for (const q of queue.value) {
      if (q.status !== 'wait') continue;
      q.status = 'uploading';
      q.progress = 0;
      try {
        await fileStore.upload(q.file, cat.value, store.user, (p) => {
          q.progress = p;
        });
        q.status = 'done';
        q.progress = 100;
      } catch (err) {
        q.status = 'error';
        q.error = err?.message || '上传失败，请重试';
        q.retryable = true; // 网络中断等临时失败可重试
      }
    }
    if (errorCount.value) toast.error(`${doneCount.value} 个上传成功，${errorCount.value} 个失败，可在列表中重试`);
    else if (doneCount.value) toast.success(`${doneCount.value} 个文件已上传到「${cat.value}」`);
    emit('done');
  } finally {
    running.value = false;
  }
}
/** 关闭后清空队列；上传途中被 Esc / × 关掉时不打断，下次打开继续显示 */
function onClosed() {
  if (!running.value) queue.value = [];
}
defineExpose({ open });
</script>

<template>
  <GlassDialog ref="dlg" title="上传文件" width="640px" @closed="onClosed">
    <div class="up-top">
      <div
        class="up-drop"
        :class="{ dragging }"
        role="button"
        tabindex="0"
        aria-label="选择或拖拽文件到此处上传"
        @click="pick"
        @keydown.enter.prevent="pick"
        @keydown.space.prevent="pick"
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="onDrop"
      >
        <AppIcon name="upload" :size="22" />
        <span>拖拽文件到此处，或点击选择</span>
        <span class="up-hint text-tertiary">可多选 · 单文件 ≤ 20MB · 白名单 15 类</span>
        <input ref="inputEl" type="file" hidden multiple :accept="FILE_ACCEPT" @change="onPick" />
      </div>
      <label class="f-field up-cat">
        <span class="f-label">上传到分类</span>
        <select v-model="cat" class="glass-input" :disabled="busy" aria-label="上传到分类">
          <option v-for="f in library.folders" :key="f.name" :value="f.name">{{ f.name }}</option>
        </select>
        <span class="f-hint">本批文件统一归入该分类</span>
      </label>
    </div>

    <ul v-if="queue.length" class="up-list" aria-label="待上传文件">
      <li v-for="q in queue" :key="q.id" class="up-row" :class="q.status">
        <AppIcon :name="q.status === 'done' ? 'check' : iconOf(q.name)" :size="15" class="up-ic" />
        <span class="up-main">
          <span class="up-name" :title="q.name">{{ q.name }}</span>
          <span class="up-sub num" :class="q.status === 'error' ? 'up-error' : 'text-tertiary'">
            {{ prettySize(q.bytes) }} · {{ q.status === 'error' ? q.error : stateText(q) }}
          </span>
          <span v-if="q.status === 'uploading'" class="up-track" aria-hidden="true">
            <span class="up-bar" :style="{ transform: `scaleX(${q.progress / 100})` }"></span>
          </span>
        </span>
        <span class="up-state" :class="q.status">{{ q.status === 'done' ? '完成' : q.status === 'error' ? (q.retryable ? '失败' : '未通过') : q.status === 'uploading' ? `${q.progress}%` : '' }}</span>
        <button v-if="q.status === 'error' && q.retryable" type="button" class="up-op" @click="retry(q.id)">重试</button>
        <button v-if="q.status !== 'uploading'" type="button" class="up-op" aria-label="移除" @click="removeRow(q.id)">
          <AppIcon name="close" :size="12" />
        </button>
      </li>
    </ul>
    <EmptyState v-else compact icon="upload" title="还没有选择文件" hint="拖拽或点击上方区域选择文件" />

    <template #foot>
      <span class="up-summary text-tertiary num">共 {{ queue.length }} 个<template v-if="doneCount"> · 已完成 {{ doneCount }}</template><template v-if="errorCount"> · 失败 {{ errorCount }}</template></span>
      <GlassButton :disabled="busy" @click="dlg.close()">{{ busy ? '上传中…' : '关闭' }}</GlassButton>
      <GlassButton v-if="waitCount" variant="primary" :disabled="busy || !cat" @click="start">
        <AppIcon name="upload" :size="14" /> {{ busy ? `上传中 ${activePct}%` : `开始上传（${waitCount}）` }}
      </GlassButton>
    </template>
  </GlassDialog>
</template>

<style scoped>
@import '../pages/page.css';

.up-top { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 16px; align-items: start; }
.up-drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 22px 16px;
  border-radius: var(--radius-card);
  border: 1.5px dashed rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-secondary);
  font-size: var(--fs-13);
  text-align: center;
  cursor: pointer;
  transition: border-color var(--dur-micro) var(--ease-standard), background-color var(--dur-micro) var(--ease-standard), box-shadow var(--dur-micro) var(--ease-standard);
}
.up-drop:hover { border-color: rgba(255, 255, 255, 0.3); color: var(--text-primary); }
.up-drop.dragging {
  border-color: rgba(var(--accent-rgb), 0.75);
  background: rgba(var(--accent-rgb), 0.08);
  box-shadow: 0 0 0 3px rgba(var(--accent-rgb), 0.2), 0 0 30px rgba(var(--accent-rgb), 0.15);
}
.up-hint { font-size: var(--fs-12); }

.up-list { list-style: none; margin: 16px 0 0; padding: 0; max-height: 300px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
.up-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.03);
  font-size: var(--fs-13);
}
.up-row.error { border-color: rgba(248, 113, 113, 0.45); background: rgba(248, 113, 113, 0.07); }
.up-row.done { border-color: rgba(52, 211, 153, 0.35); }
.up-ic { flex: none; color: var(--accent-to); }
.up-row.done .up-ic { color: var(--success); }
.up-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.up-name { color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.up-sub { font-size: var(--fs-12); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.up-error { color: var(--danger); }
.up-track { display: block; height: 5px; border-radius: 3px; background: rgba(255, 255, 255, 0.07); overflow: hidden; }
/* 上传中 accent 渐变进度条：只补间 transform（PRD §6.6） */
.up-bar {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 3px;
  background: linear-gradient(90deg, var(--accent-from), var(--accent-to));
  transform: scaleX(0);
  transform-origin: left center;
  transition: transform 120ms linear;
}
.up-state { flex: none; min-width: 40px; text-align: right; font-size: var(--fs-12); font-family: var(--font-mono); }
.up-state.done { color: var(--success); }
.up-state.error { color: var(--danger); }
.up-state.uploading { color: var(--accent-to); }
.up-op {
  flex: none;
  display: inline-grid;
  place-items: center;
  min-width: 26px;
  height: 24px;
  padding: 0 6px;
  border: 1px solid var(--glass-border);
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-secondary);
  font-size: var(--fs-12);
  font-family: inherit;
  cursor: pointer;
  transition: all var(--dur-micro) var(--ease-standard);
}
.up-op:hover { color: var(--text-primary); background: rgba(255, 255, 255, 0.1); }
.up-summary { margin-right: auto; font-size: var(--fs-12); }

@media (max-width: 640px) {
  .up-top { grid-template-columns: 1fr; }
}
</style>
