<script setup>
import { ref, computed, onBeforeUnmount } from 'vue';
import GlassButton from './GlassButton.vue';
import AppIcon from './AppIcon.vue';
import UserAvatar from './UserAvatar.vue';
import EmptyState from './EmptyState.vue';
import { useTaskStore } from '../stores/tasks';
import { useAppStore } from '../stores/app';
import { useToastStore } from '../stores/toast';
import { relativeStamp, toDateInput } from '../lib/format';

/**
 * 任务详情抽屉（PRD §6.8 #5：详情抽屉含进度上报滑杆）。
 * 展示任务全貌、最后上报时间与逐次上报记录；被指派人且未完成时可在抽屉内直接上报。
 * 用法：taskDetail.value.open(task)；需要直接进入上报时传 { report: true }
 */
const store = useAppStore();
const tasks = useTaskStore();
const toast = useToastStore();

const EXIT_MS = 240; // 与退场过渡时长一致
const el = ref(null);
const currentId = ref(null);
const progress = ref(0);
const note = ref('');
const reportEl = ref(null);
let clearTimer = 0;

// 直接从 store 取：上报后详情与列表同步刷新
const task = computed(() => tasks.items.find((t) => t.id === currentId.value) || null);
const status = computed(() => (task.value ? tasks.statusOf(task.value) : ''));
const isMine = computed(() => !!task.value && task.value.assigneeId === store.user?.id);
const canReport = computed(() => isMine.value && task.value.progress < 100);
const reports = computed(() => [...(task.value?.reports || [])].reverse());
const STATUS_BADGE = { 已完成: 'success', 已逾期: 'danger', 进行中: 'accent' };

/** 截止提示：剩余天数或已逾期天数 */
const dueHint = computed(() => {
  const t = task.value;
  if (!t?.dueFull) return '';
  const n = Math.round((new Date(`${t.dueFull}T00:00:00`) - new Date(`${toDateInput()}T00:00:00`)) / 86400000);
  if (status.value === '已完成') return '';
  if (n < 0) return `已逾期 ${-n} 天`;
  if (n === 0) return '今天截止';
  return `距截止还有 ${n} 天`;
});

function open(row, { report = false } = {}) {
  currentId.value = row.id;
  progress.value = row.progress;
  note.value = '';
  if (el.value && !el.value.open) el.value.showModal();
  if (report) setTimeout(() => reportEl.value?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 380);
}
function close() {
  if (el.value?.open) el.value.close();
}
/** 原生 close 立即触发；等退场过渡放完再清空，避免抽屉淡出时面板先变空 */
function onClose() {
  clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    if (!el.value?.open) currentId.value = null;
  }, EXIT_MS);
}
onBeforeUnmount(() => clearTimeout(clearTimer));
defineExpose({ open, close });

function submit() {
  const t = task.value;
  if (!t) return;
  if (progress.value === t.progress && !note.value.trim()) {
    toast.error('请先拖动滑杆调整进度');
    return;
  }
  const { item, error } = tasks.report(t.id, progress.value, note.value, store.user);
  if (error) {
    toast.error(error);
    return;
  }
  note.value = '';
  toast.success(`「${item.title}」进度已上报 ${item.progress}%${item.progress === 100 ? '，任务完成' : ''}`);
}
</script>

<template>
  <dialog ref="el" class="dr" aria-label="任务详情" @click.self="close" @close="onClose">
    <aside v-if="task" class="dr-panel">
      <header class="dr-head">
        <div class="dr-who">
          <h2 class="dr-name">
            <span class="badge" :class="STATUS_BADGE[status]">{{ status }}</span>
            <span class="num dr-code">TK{{ String(task.id).padStart(4, '0') }}</span>
          </h2>
          <p class="dr-title">{{ task.title }}</p>
        </div>
        <button type="button" class="dr-x" aria-label="关闭" @click="close">
          <AppIcon name="close" :size="16" />
        </button>
      </header>

      <div class="dr-body">
        <!-- 进度 -->
        <section class="td-block td-progress">
          <div class="td-progress-row">
            <span class="td-pct num">{{ task.progress }}<small>%</small></span>
            <span class="td-due text-tertiary" :class="{ over: status === '已逾期' }">{{ dueHint }}</span>
          </div>
          <div class="bar"><div class="bar-fill" :class="{ done: task.progress >= 100 }" :style="{ '--p': task.progress / 100 }"></div></div>
          <p class="td-last text-tertiary">
            最后上报：<span class="num">{{ task.lastReportAt ? relativeStamp(task.lastReportAt) : '尚未上报' }}</span>
          </p>
        </section>

        <!-- 基本信息 -->
        <section class="td-block">
          <h3 class="td-h">基本信息</h3>
          <dl class="td-grid">
            <div class="td-cell span-2">
              <dt>被指派人</dt>
              <dd class="td-person">
                <UserAvatar :name="task.assignee" :size="26" />
                <span>{{ task.assignee }}</span>
                <span class="text-tertiary td-dept">{{ task.dept }}</span>
              </dd>
            </div>
            <div class="td-cell"><dt>发布人</dt><dd>{{ task.publisher }}</dd></div>
            <div class="td-cell"><dt>发布时间</dt><dd class="num">{{ relativeStamp(task.createdAt) }}</dd></div>
            <div class="td-cell"><dt>开始日期</dt><dd class="num">{{ task.startFull || task.start }}</dd></div>
            <div class="td-cell"><dt>截止日期</dt><dd class="num">{{ task.dueFull || task.due }}</dd></div>
          </dl>
        </section>

        <!-- 任务说明 -->
        <section class="td-block">
          <h3 class="td-h">任务说明</h3>
          <p v-if="task.content" class="td-text">{{ task.content }}</p>
          <p v-else class="td-empty text-tertiary">发布时未填写任务说明</p>
          <p v-if="task.note" class="td-note"><AppIcon name="alert" :size="13" /> 最近上报备注：{{ task.note }}</p>
        </section>

        <!-- 上报进度（仅被指派人且未完成） -->
        <section v-if="canReport" ref="reportEl" class="td-block td-report">
          <h3 class="td-h">上报进度</h3>
          <div class="f-field">
            <label class="f-label" for="td-progress">
              当前进度 <span class="num td-rp-value">{{ progress }}%</span>
            </label>
            <input id="td-progress" v-model.number="progress" type="range" min="0" max="100" step="5" class="glass-range" />
            <span class="td-scale num"><span>0</span><span>50</span><span>100</span></span>
          </div>
          <div class="f-field">
            <label class="f-label" for="td-progress-note">
              未完成原因 / 说明<span class="f-hint">（选填，写入上报记录）</span>
            </label>
            <textarea id="td-progress-note" v-model="note" class="glass-input" rows="2" maxlength="120" placeholder="如：接口联调中，预计明天完成"></textarea>
          </div>
          <GlassButton variant="primary" class="td-submit" @click="submit">
            <AppIcon name="upload" :size="14" /> 提交上报
          </GlassButton>
        </section>

        <!-- 上报记录 -->
        <section class="td-block">
          <h3 class="td-h">上报记录<span class="td-count num">{{ reports.length }}</span></h3>
          <ol v-if="reports.length" class="dr-timeline">
            <li v-for="(r, i) in reports" :key="i" class="dr-tl">
              <span class="dr-tl-dot" :class="{ first: i === 0 }"></span>
              <span class="dr-tl-at num">{{ r.at }}</span>
              <span class="td-report-main">
                <span>进度上报 <b class="num td-report-pct">{{ r.progress }}%</b><template v-if="r.progress >= 100"> · 任务完成</template></span>
                <span v-if="r.note" class="td-report-note text-tertiary">{{ r.note }}</span>
              </span>
            </li>
          </ol>
          <EmptyState v-else compact icon="clock" title="还没有上报记录" hint="被指派人拖动滑杆上报后，记录会显示在这里" />
        </section>
      </div>

      <footer class="dr-foot">
        <GlassButton @click="close">关闭</GlassButton>
        <GlassButton v-if="canReport" variant="primary" @click="submit">提交上报</GlassButton>
      </footer>
    </aside>
  </dialog>
</template>

<style scoped>
@import '../pages/page.css';

/* 抽屉铺满视口：自身即遮罩，点击空白处关闭；进出场同员工详情抽屉（PRD §6.4 / §6.5） */
.dr {
  inset: 0;
  width: 100vw;
  height: 100vh;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: none;
  overflow: hidden;
  background: rgba(5, 8, 20, 0.6);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  color: var(--text-primary);
  /* 面板靠右写在基础态：关闭过渡期间 display 仍是 flex，只挂在 [open] 上面板会先跳到左边缘再淡出 */
  justify-content: flex-end;
  opacity: 0;
  transition:
    opacity 240ms var(--ease-standard),
    overlay 240ms allow-discrete,
    display 240ms allow-discrete;
}
.dr[open] {
  display: flex;
  opacity: 1;
  transition:
    opacity var(--dur-page) var(--ease-standard),
    overlay var(--dur-page) allow-discrete,
    display var(--dur-page) allow-discrete;
}
@starting-style {
  .dr[open] { opacity: 0; }
}
.dr::backdrop { background: transparent; }
.dr-panel {
  display: flex;
  flex-direction: column;
  width: min(480px, 100vw);
  height: 100%;
  background: rgba(15, 20, 38, 0.92);
  border-left: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: -24px 0 70px rgba(0, 0, 0, 0.5);
  transform: translateX(48px) skewX(-2.5deg);
  transition: transform 240ms var(--ease-standard);
}
.dr[open] .dr-panel {
  transform: none;
  transition: transform var(--dur-enter) var(--ease-standard);
}
@starting-style {
  .dr[open] .dr-panel { transform: translateX(48px) skewX(-2.5deg); }
}
.dr-head {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 22px 24px 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.dr-who { flex: 1; min-width: 0; }
.dr-name {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 8px;
  font-size: var(--fs-12);
}
.dr-code { color: var(--text-tertiary); }
.dr-title {
  margin: 0;
  font-size: var(--fs-20);
  font-weight: 600;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.dr-x {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 8px;
  background: none;
  color: var(--text-tertiary);
  cursor: pointer;
  transition: all var(--dur-micro) var(--ease-standard);
}
.dr-x:hover { background: rgba(255, 255, 255, 0.08); color: var(--text-primary); }
.dr-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.dr-foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 14px 24px 20px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}

.td-block {
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.07);
  background: rgba(255, 255, 255, 0.03);
}
.td-h {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 10px;
  font-size: var(--fs-13);
  font-weight: 600;
  color: var(--text-secondary);
}
.td-count {
  padding: 0 6px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.07);
  color: var(--text-tertiary);
  font-size: 11px;
  font-weight: 500;
}
.td-progress-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 10px;
}
.td-pct {
  font-size: var(--fs-32);
  font-weight: 700;
  color: var(--accent-to);
  line-height: 1;
}
.td-pct small { font-size: var(--fs-16); font-weight: 600; margin-left: 2px; }
.td-due { font-size: var(--fs-13); }
.td-due.over { color: var(--danger); }
.td-last { margin: 10px 0 0; font-size: var(--fs-12); }
.bar {
  height: 8px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.07);
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  width: 100%;
  border-radius: 4px;
  background: var(--accent);
  transform-origin: left center;
  transform: scaleX(var(--p, 0));
  transition: transform 600ms var(--ease-spring);
}
.bar-fill.done { background: linear-gradient(90deg, #34D399, #4BE1FF); }

.td-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 12px;
  margin: 0;
}
.td-cell { display: flex; flex-direction: column; gap: 4px; }
.td-cell.span-2 { grid-column: span 2; }
.td-cell dt { font-size: var(--fs-12); color: var(--text-tertiary); }
.td-cell dd { margin: 0; font-size: var(--fs-14); font-weight: 500; }
.td-person { display: flex; align-items: center; gap: 8px; }
.td-dept { font-size: var(--fs-12); font-weight: 400; }
.td-text { margin: 0; font-size: var(--fs-14); line-height: 1.75; white-space: pre-wrap; }
.td-empty { margin: 0; font-size: var(--fs-13); }
.td-note {
  display: flex;
  gap: 6px;
  margin: 10px 0 0;
  padding: 8px 10px;
  border-radius: 8px;
  font-size: var(--fs-12);
  line-height: 1.6;
  color: var(--warning);
  background: rgba(251, 191, 36, 0.08);
  border: 1px solid rgba(251, 191, 36, 0.22);
}
.td-report { border-color: rgba(var(--accent-rgb), 0.24); background: rgba(var(--accent-rgb), 0.06); }
.td-rp-value { color: var(--accent-to); font-weight: 600; margin-left: 6px; }
.td-scale { display: flex; justify-content: space-between; font-size: var(--fs-12); color: var(--text-tertiary); }
.td-submit { align-self: flex-start; margin-top: 12px; min-width: 0; }

.dr-timeline { list-style: none; margin: 0; padding: 0; }
.dr-tl {
  position: relative;
  display: grid;
  grid-template-columns: 118px minmax(0, 1fr);
  gap: 12px;
  padding: 0 0 16px 20px;
}
.dr-tl::before {
  content: "";
  position: absolute;
  left: 4px;
  top: 14px;
  bottom: 0;
  width: 1px;
  background: rgba(255, 255, 255, 0.1);
}
.dr-tl:last-child { padding-bottom: 0; }
.dr-tl:last-child::before { display: none; }
.dr-tl-dot {
  position: absolute;
  left: 0;
  top: 5px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.28);
}
.dr-tl-dot.first { background: var(--accent-to); box-shadow: 0 0 10px rgba(var(--accent-rgb), 0.7); }
.dr-tl-at { font-size: var(--fs-12); color: var(--text-tertiary); padding-top: 2px; }
.td-report-main { display: flex; flex-direction: column; gap: 2px; font-size: var(--fs-13); }
.td-report-pct { color: var(--accent-to); }
.td-report-note { font-size: var(--fs-12); }
</style>
