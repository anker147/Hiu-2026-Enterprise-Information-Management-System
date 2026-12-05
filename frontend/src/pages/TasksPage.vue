<script setup>
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import GlassDialog from '../components/GlassDialog.vue';
import Segmented from '../components/Segmented.vue';
import AppIcon from '../components/AppIcon.vue';
import { useToastStore } from '../stores/toast';
import { useAppStore } from '../stores/app';
import { useTaskStore } from '../stores/tasks';
import { useOrgStore } from '../stores/org';
import { can, scopeOf } from '../lib/permissions';
import { toDateInput } from '../lib/format';

/**
 * 任务中心（PRD §4.4）：我的任务 / 全部任务（task.view.all）+ 发布任务（task.assign）+ 进度上报（0–100）。
 * 只有被指派人能上报进度；部门经理只看本部门。状态 进行中 → 已完成，已逾期为派生展示。
 */
const toast = useToastStore();
const store = useAppStore();
const taskStore = useTaskStore();
const org = useOrgStore();
const { items } = storeToRefs(taskStore);

const me = computed(() => store.user);
const canAssign = computed(() => can(me.value?.role, 'task.assign'));
const canSeeAll = computed(() => can(me.value?.role, 'task.view.all'));

const tab = ref('mine');
const myTasks = computed(() => taskStore.mine(me.value?.name));
const allTasks = computed(() =>
  scopeOf(me.value?.role, 'task.view.all') === 'department'
    ? items.value.filter((t) => t.dept === me.value?.deptName)
    : items.value,
);
const list = computed(() => (tab.value === 'mine' ? myTasks.value : allTasks.value));

const statusBadge = (s) => (s === '已完成' ? 'success' : s === '已逾期' ? 'danger' : 'accent');

/* ── 发布任务 ── */
const publishDlg = ref(null);
const taskForm = ref(blankTask());
const taskError = ref('');
function blankTask() {
  return { title: '', assigneeId: '', start: toDateInput(), due: '', note: '' };
}
/** 可指派对象：admin / gm 全员，manager 仅本部门 */
const assignable = computed(() =>
  scopeOf(me.value?.role, 'task.assign') === 'department'
    ? org.active.filter((e) => e.dept === me.value?.deptName)
    : org.active,
);
function openPublish() {
  taskForm.value = blankTask();
  taskError.value = '';
  publishDlg.value.open();
}
function submitTask() {
  const f = taskForm.value;
  if (!f.title.trim()) { taskError.value = '请填写任务标题'; return; }
  if (!f.assigneeId) { taskError.value = '请选择被指派人'; return; }
  if (!f.due) { taskError.value = '请选择截止日期'; return; }
  if (f.due < f.start) { taskError.value = '截止日期不能早于开始日期'; return; }
  const { item, error } = taskStore.publish(f, me.value);
  if (error) {
    taskError.value = error;
    return;
  }
  publishDlg.value.close();
  toast.success(`已指派任务「${item.title}」给 ${item.assignee}`);
}

/* ── 进度上报（仅被指派人） ── */
const progressDlg = ref(null);
const progressForm = ref({ id: 0, progress: 0, note: '' });
const progressTarget = computed(() => items.value.find((t) => t.id === progressForm.value.id));
const isMine = (t) => t.assignee === me.value?.name;
function openReport(t) {
  progressForm.value = { id: t.id, progress: t.progress, note: t.note || '' };
  progressDlg.value.open();
}
function submitProgress() {
  const { item, error } = taskStore.report(progressForm.value.id, progressForm.value.progress, progressForm.value.note, me.value);
  if (error) {
    toast.error(error);
    return;
  }
  progressDlg.value.close();
  toast.success(`「${item.title}」进度已上报 ${item.progress}%${item.progress === 100 ? '，任务完成' : ''}`);
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">任务中心</h1>
        <p class="page-sub text-tertiary">
          {{ tab === 'mine' ? `我负责 ${myTasks.length} 条` : `范围内共 ${allTasks.length} 条` }} · 示例数据
        </p>
      </div>
      <GlassButton v-if="canAssign" variant="primary" @click="openPublish">
        <AppIcon name="plus" :size="14" /> 发布任务
      </GlassButton>
    </div>

    <Segmented
      :model-value="tab"
      :tabs="[
        { key: 'mine', label: '我的任务', badge: myTasks.length },
        ...(canSeeAll ? [{ key: 'all', label: '全部任务', badge: allTasks.length }] : []),
      ]"
      @update:model-value="tab = $event"
    />

    <div class="task-grid">
      <GlassCard v-for="(t, i) in list" :key="t.id" class="task-card" :delay="i * 35">
        <div class="task-top">
          <h2 class="task-name">{{ t.title }}</h2>
          <span class="badge" :class="statusBadge(t.status)">{{ t.status }}</span>
        </div>
        <div class="task-meta text-tertiary">
          <span><AppIcon name="user" :size="12" /> {{ t.assignee }}</span>
          <span>{{ t.dept }}</span>
          <span>发布人 {{ t.publisher }}</span>
        </div>
        <div class="task-range text-tertiary num">
          <AppIcon name="clock" :size="12" /> {{ t.start }} → {{ t.due }}
        </div>
        <div class="bar"><div class="bar-fill" :style="{ width: t.progress + '%' }"></div></div>
        <div class="task-foot">
          <span class="num progress-num">{{ t.progress }}%</span>
          <GlassButton
            v-if="t.progress < 100 && isMine(t)"
            variant="glass"
            class="report-btn"
            @click="openReport(t)"
          >上报进度</GlassButton>
          <span v-else-if="t.progress < 100" class="wait-mark">待 {{ t.assignee }} 上报</span>
          <span v-else class="done-mark"><AppIcon name="checkin" :size="13" /> 已完成</span>
        </div>
        <p v-if="t.note" class="task-note text-tertiary">备注：{{ t.note }}</p>
      </GlassCard>
      <GlassCard v-if="!list.length" class="task-card" :hoverable="false">
        <p class="empty text-tertiary">{{ tab === 'mine' ? '暂无分配给我的任务' : '范围内暂无任务' }}</p>
      </GlassCard>
    </div>

    <!-- 发布任务 -->
    <GlassDialog ref="publishDlg" title="发布任务" width="560px">
      <form id="task-form" class="form-grid" novalidate @submit.prevent="submitTask">
        <div class="f-field span-2">
          <label class="f-label" for="task-title">任务标题<i class="req">*</i></label>
          <input id="task-title" v-model="taskForm.title" class="glass-input" maxlength="60" placeholder="如：完成登录模块联调" />
        </div>
        <div class="f-field">
          <label class="f-label" for="task-assignee">指派给<i class="req">*</i></label>
          <select id="task-assignee" v-model.number="taskForm.assigneeId" class="glass-input">
            <option value="" disabled>选择员工</option>
            <option v-for="e in assignable" :key="e.id" :value="e.id">{{ e.name }} · {{ e.dept }} · {{ e.position }}</option>
          </select>
        </div>
        <div class="f-field">
          <label class="f-label" for="task-start">开始日期</label>
          <input id="task-start" v-model="taskForm.start" type="date" class="glass-input" />
        </div>
        <div class="f-field">
          <label class="f-label" for="task-due">截止日期<i class="req">*</i></label>
          <input id="task-due" v-model="taskForm.due" type="date" class="glass-input" />
        </div>
        <div class="f-field span-2">
          <label class="f-label" for="task-note">备注</label>
          <textarea id="task-note" v-model="taskForm.note" class="glass-input" rows="2" maxlength="200" placeholder="选填：任务说明、验收标准"></textarea>
        </div>
        <p v-if="taskError" class="field-error span-2" role="alert">{{ taskError }}</p>
      </form>
      <template #foot>
        <GlassButton @click="publishDlg.close()">取消</GlassButton>
        <GlassButton variant="primary" type="submit" form="task-form">发布</GlassButton>
      </template>
    </GlassDialog>

    <!-- 进度上报 -->
    <GlassDialog ref="progressDlg" title="上报进度" width="480px">
      <p v-if="progressTarget" class="rp-name">{{ progressTarget.title }}</p>
      <div class="f-field">
        <label class="f-label" for="task-progress">
          当前进度 <span class="num rp-value">{{ progressForm.progress }}%</span>
        </label>
        <input id="task-progress" v-model.number="progressForm.progress" type="range" min="0" max="100" step="5" class="glass-range" />
        <span class="rp-scale num"><span>0</span><span>50</span><span>100</span></span>
      </div>
      <div class="f-field">
        <label class="f-label" for="task-progress-note">
          未完成原因 / 说明<span class="f-hint">（进度低于 100% 时可填）</span>
        </label>
        <textarea id="task-progress-note" v-model="progressForm.note" class="glass-input" rows="2" maxlength="120" placeholder="选填"></textarea>
      </div>
      <template #foot>
        <GlassButton @click="progressDlg.close()">取消</GlassButton>
        <GlassButton variant="primary" @click="submitProgress">提交上报</GlassButton>
      </template>
    </GlassDialog>
  </div>
</template>

<style scoped>
@import './page.css';
.task-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: var(--card-gap);
}
.task-card { display: flex; flex-direction: column; }
.empty { margin: 0; width: 100%; text-align: center; }
.task-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.task-name {
  margin: 0;
  font-size: var(--fs-14);
  font-weight: 600;
  line-height: 1.45;
}
.task-meta {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  margin: 10px 0 4px;
  font-size: var(--fs-12);
}
.task-meta span { display: inline-flex; align-items: center; gap: 4px; }
.task-range {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin: 4px 0 12px;
  font-size: var(--fs-12);
}
.bar {
  height: 7px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.07);
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  border-radius: 4px;
  background: var(--accent);
  transition: width 600ms var(--ease-spring);
}
.task-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
}
.progress-num { font-size: var(--fs-13); color: var(--accent-to); font-weight: 600; }
.report-btn { min-width: 0; padding: 6px 12px; font-size: var(--fs-12); }
.wait-mark { font-size: var(--fs-12); color: var(--text-tertiary); }
.done-mark {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--success);
  font-size: var(--fs-12);
}
.task-note {
  margin: 8px 0 0;
  font-size: var(--fs-12);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rp-name { margin: 0; font-size: var(--fs-14); font-weight: 600; }
.rp-value { color: var(--accent-to); font-weight: 600; margin-left: 6px; }
.rp-scale { display: flex; justify-content: space-between; font-size: var(--fs-12); color: var(--text-tertiary); }
</style>
