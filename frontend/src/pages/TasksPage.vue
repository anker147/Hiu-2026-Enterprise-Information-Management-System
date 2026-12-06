<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import GlassDialog from '../components/GlassDialog.vue';
import Segmented from '../components/Segmented.vue';
import PaneSwitch from '../components/PaneSwitch.vue';
import AppIcon from '../components/AppIcon.vue';
import EmptyState from '../components/EmptyState.vue';
import TaskDetail from '../components/TaskDetail.vue';
import AppPager from '../components/AppPager.vue';
import { useToastStore } from '../stores/toast';
import { useAppStore } from '../stores/app';
import { useTaskStore } from '../stores/tasks';
import { useOrgStore } from '../stores/org';
import { can, scopeOf } from '../lib/permissions';
import { toDateInput, relativeStamp } from '../lib/format';
import { downloadCsv } from '../lib/csv';
import { usePagination } from '../lib/pagination';

/**
 * 任务中心（PRD §4.4）：我的任务 / 全部任务（task.view.all）+ 发布任务（task.assign）+ 详情抽屉（含进度上报）。
 * 只有被指派人能上报进度；全部任务可按状态 / 被指派人 / 关键字筛选；状态「已逾期」由截止日期派生，仅展示。
 */
const route = useRoute();
const toast = useToastStore();
const store = useAppStore();
const taskStore = useTaskStore();
const org = useOrgStore();

const me = computed(() => store.user);
const canAssign = computed(() => can(me.value?.role, 'task.assign'));
const canSeeAll = computed(() => can(me.value?.role, 'task.view.all'));

const tab = ref(route.query.tab === 'all' ? 'all' : 'mine');
const myTasks = computed(() => taskStore.mine(me.value));
const allTasks = computed(() => taskStore.scoped(me.value));
const statusOf = (t) => taskStore.statusOf(t);
const STATUS_BADGE = { 已完成: 'success', 已逾期: 'danger', 进行中: 'accent' };
const lastReport = (t) => (t.lastReportAt ? relativeStamp(t.lastReportAt) : '尚未上报');
const canReport = (t) => t.assigneeId === me.value?.id && statusOf(t) !== '已完成';

/* ── 全部任务筛选（PRD §4.4：按状态 / 员工筛选）+ 分页 ── */
const STATUS = ['进行中', '已完成', '已逾期'];
const keyword = ref('');
const statusFilter = ref('all');
const assigneeFilter = ref('all');
const assignees = computed(() => [...new Set(allTasks.value.map((t) => t.assignee))]);
const filtered = computed(() =>
  allTasks.value.filter((t) => {
    const kw = keyword.value.trim().toLowerCase();
    if (kw && ![t.title, t.assignee, t.publisher].some((v) => String(v || '').toLowerCase().includes(kw))) return false;
    if (statusFilter.value !== 'all' && statusOf(t) !== statusFilter.value) return false;
    if (assigneeFilter.value !== 'all' && t.assignee !== assigneeFilter.value) return false;
    return true;
  }),
);
const countOf = (s) => (s === 'all' ? allTasks.value.length : allTasks.value.filter((t) => statusOf(t) === s).length);
const overdueCount = computed(() => countOf('已逾期'));
const PAGE_SIZE = 12;
const { page, pageList, total, totalPages, items: pagedAll } = usePagination(filtered, PAGE_SIZE, [keyword, statusFilter, assigneeFilter]);
const list = computed(() => (tab.value === 'mine' ? myTasks.value : pagedAll.value));

const emptyText = computed(() =>
  tab.value === 'mine'
    ? { title: '暂无分配给我的任务', hint: '任务发布并指派给你后会显示在这里，并通过顶栏通知提醒' }
    : {
        title: allTasks.value.length ? '没有符合条件的任务' : '范围内暂无任务',
        hint: allTasks.value.length ? '换个关键词，或把状态 / 被指派人筛选切回「全部」' : '点击右上角「发布任务」指派第一条任务',
      },
);

function exportCsv() {
  downloadCsv(`任务列表_${toDateInput()}`, filtered.value, [
    { key: 'id', title: '编号', value: (t) => `TK${String(t.id).padStart(4, '0')}` },
    { key: 'title', title: '任务标题' },
    { key: 'assignee', title: '被指派人' },
    { key: 'dept', title: '所属部门' },
    { key: 'publisher', title: '发布人' },
    { key: 'startFull', title: '开始日期' },
    { key: 'dueFull', title: '截止日期' },
    { key: 'progress', title: '进度(%)' },
    { title: '状态', value: statusOf },
    { title: '最后上报', value: lastReport },
    { key: 'note', title: '备注' },
  ]);
  toast.success(`已导出 ${filtered.value.length} 条任务`);
}

/* ── 详情抽屉 ── */
const detail = ref(null);
const openDetail = (t, report = false) => detail.value.open(t, { report });

/* ── 发布任务 ── */
const publishDlg = ref(null);
const taskForm = ref(blankTask());
const taskError = ref('');
function blankTask() {
  return { title: '', content: '', assigneeId: '', start: toDateInput(), due: '', note: '' };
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
  toast.success(`已指派任务「${item.title}」给 ${item.assignee}，对方将在通知中心收到提醒`);
}

/* 通知中心跳转：/tasks?open=<id> 直接打开详情 */
onMounted(() => {
  const id = Number(route.query.open);
  if (!id) return;
  const t = taskStore.items.find((x) => x.id === id);
  if (!t || (!myTasks.value.includes(t) && !allTasks.value.includes(t))) {
    toast.error('任务不存在或不在你的可见范围内');
    return;
  }
  if (!myTasks.value.includes(t)) tab.value = 'all';
  openDetail(t, t.assigneeId === me.value?.id && statusOf(t) !== '已完成');
});
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">任务中心</h1>
        <p class="page-sub text-tertiary">
          <template v-if="tab === 'mine'">
            我负责 {{ myTasks.length }} 条 · {{ myTasks.filter((t) => statusOf(t) !== '已完成').length }} 条未完成
          </template>
          <template v-else>
            范围内共 {{ allTasks.length }} 条<template v-if="overdueCount"> · {{ overdueCount }} 条已逾期</template>
          </template>
          · 示例数据
        </p>
      </div>
      <div class="head-actions">
        <GlassButton v-if="tab === 'all' && canSeeAll" variant="glass" @click="exportCsv">
          <AppIcon name="download" :size="14" /> 导出 CSV
        </GlassButton>
        <GlassButton v-if="canAssign" variant="primary" @click="openPublish">
          <AppIcon name="plus" :size="14" /> 发布任务
        </GlassButton>
      </div>
    </div>

    <Segmented
      :model-value="tab"
      :tabs="[
        { key: 'mine', label: '我的任务', badge: myTasks.length },
        ...(canSeeAll ? [{ key: 'all', label: '全部任务', badge: allTasks.length }] : []),
      ]"
      @update:model-value="tab = $event"
    />

    <!-- 页签切换：新面板沿行进方向弹入（components/PaneSwitch.vue） -->
    <PaneSwitch :active="tab" :order="['mine', 'all']" gap="var(--card-gap)">
      <div :key="tab" class="pane-stack">
      <!-- 全部任务：按状态 / 被指派人 / 关键字筛选 -->
      <div v-if="tab === 'all'" class="filter-bar">
        <input v-model="keyword" class="filter-input" placeholder="搜索任务标题 / 被指派人 / 发布人" />
        <Segmented
          v-model="statusFilter"
          :tabs="[
            { key: 'all', label: '全部状态', badge: countOf('all') },
            ...STATUS.map((s) => ({ key: s, label: s, badge: countOf(s) || '' })),
          ]"
        />
        <select v-model="assigneeFilter" class="glass-input filter-select" aria-label="按被指派人筛选">
          <option value="all">全部被指派人</option>
          <option v-for="a in assignees" :key="a" :value="a">{{ a }}</option>
        </select>
      </div>

      <div class="task-grid">
        <GlassCard
          v-for="(t, i) in list"
          :key="t.id"
          class="task-card"
          :delay="i * 35"
          role="button"
          tabindex="0"
          :aria-label="`查看任务「${t.title}」详情`"
          @click="openDetail(t)"
          @keydown.enter.self="openDetail(t)"
        >
          <div class="task-top">
            <h2 class="task-name">{{ t.title }}</h2>
            <span class="badge" :class="STATUS_BADGE[statusOf(t)]">{{ statusOf(t) }}</span>
          </div>
          <div class="task-meta text-tertiary">
            <span><AppIcon name="user" :size="12" /> {{ t.assignee }}</span>
            <span>{{ t.dept }}</span>
            <span>发布人 {{ t.publisher }}</span>
          </div>
          <div class="task-range text-tertiary num">
            <AppIcon name="clock" :size="12" /> {{ t.start }} → {{ t.due }}
          </div>
          <div class="bar"><div class="bar-fill" :class="{ done: t.progress >= 100 }" :style="{ '--p': t.progress / 100 }"></div></div>
          <div class="task-foot">
            <span class="num progress-num">{{ t.progress }}%</span>
            <GlassButton v-if="canReport(t)" variant="glass" class="report-btn" @click.stop="openDetail(t, true)">上报进度</GlassButton>
            <span v-else-if="statusOf(t) === '已完成'" class="done-mark"><AppIcon name="checkin" :size="13" /> 已完成</span>
            <span v-else class="wait-mark">待 {{ t.assignee }} 上报</span>
          </div>
          <p class="task-last text-tertiary">
            <AppIcon name="edit" :size="11" /> 最后上报 <span class="num">{{ lastReport(t) }}</span>
          </p>
        </GlassCard>
        <GlassCard v-if="!list.length" class="task-card empty-card" :hoverable="false">
          <EmptyState icon="tasks" :title="emptyText.title" :hint="emptyText.hint" />
        </GlassCard>
      </div>

      <AppPager
        v-if="tab === 'all'"
        v-model:page="page"
        :page-list="pageList"
        :total="total"
        :total-pages="totalPages"
        :page-size="PAGE_SIZE"
      />
      </div>
    </PaneSwitch>

    <!-- 发布任务 -->
    <GlassDialog ref="publishDlg" title="发布任务" width="580px">
      <form id="task-form" class="form-grid" novalidate @submit.prevent="submitTask">
        <div class="f-field span-2">
          <label class="f-label" for="task-title">任务标题<i class="req">*</i></label>
          <input id="task-title" v-model="taskForm.title" class="glass-input" maxlength="60" placeholder="如：完成登录模块联调" />
        </div>
        <div class="f-field span-2">
          <label class="f-label" for="task-content">任务说明</label>
          <textarea id="task-content" v-model="taskForm.content" class="glass-input" rows="3" maxlength="300" placeholder="任务内容、验收标准等（选填）"></textarea>
        </div>
        <div class="f-field">
          <label class="f-label" for="task-assignee">指派给<i class="req">*</i></label>
          <select id="task-assignee" v-model.number="taskForm.assigneeId" class="glass-input">
            <option value="" disabled>选择员工</option>
            <option v-for="e in assignable" :key="e.id" :value="e.id">{{ e.name }} · {{ e.dept }} · {{ e.position }}</option>
          </select>
        </div>
        <div class="f-field">
          <label class="f-label" for="task-note">备注</label>
          <input id="task-note" v-model="taskForm.note" class="glass-input" maxlength="60" placeholder="选填" />
        </div>
        <div class="f-field">
          <label class="f-label" for="task-start">开始日期</label>
          <input id="task-start" v-model="taskForm.start" type="date" class="glass-input" />
        </div>
        <div class="f-field">
          <label class="f-label" for="task-due">截止日期<i class="req">*</i></label>
          <input id="task-due" v-model="taskForm.due" type="date" class="glass-input" :min="taskForm.start" />
        </div>
        <p v-if="taskError" class="field-error span-2" role="alert">{{ taskError }}</p>
      </form>
      <template #foot>
        <GlassButton @click="publishDlg.close()">取消</GlassButton>
        <GlassButton variant="primary" type="submit" form="task-form">发布</GlassButton>
      </template>
    </GlassDialog>

    <TaskDetail ref="detail" />
  </div>
</template>

<style scoped>
@import './page.css';
.task-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: var(--card-gap);
}
.task-card {
  display: flex;
  flex-direction: column;
  cursor: pointer;
}
.empty-card { grid-column: 1 / -1; cursor: default; }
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
  width: 100%;
  border-radius: 4px;
  background: var(--accent);
  transform-origin: left center;
  transform: scaleX(var(--p, 0));
  transition: transform 600ms var(--ease-spring);
}
.bar-fill.done { background: linear-gradient(90deg, #34D399, #4BE1FF); }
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
.task-last {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 8px 0 0;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.05);
  font-size: var(--fs-12);
}
</style>
