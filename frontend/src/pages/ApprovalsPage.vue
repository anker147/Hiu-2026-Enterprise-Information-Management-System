<script setup>
import { ref, computed } from 'vue';
import { useRoute } from 'vue-router';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import Segmented from '../components/Segmented.vue';
import PaneSwitch from '../components/PaneSwitch.vue';
import AppIcon from '../components/AppIcon.vue';
import ApprovalDetail from '../components/ApprovalDetail.vue';
import DecisionDialog from '../components/DecisionDialog.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import EmptyState from '../components/EmptyState.vue';
import AppPager from '../components/AppPager.vue';
import { useToastStore } from '../stores/toast';
import { useAppStore } from '../stores/app';
import { useApprovalStore, LEAVE_TYPES, STATUS_BADGE, TYPE_BADGE } from '../stores/approvals';
import { can, scopeOf } from '../lib/permissions';
import { daysBetween, toDateInput, prettySize } from '../lib/format';
import { usePagination } from '../lib/pagination';

/**
 * 审批中心（PRD §4.5 + 课程参考 §3.5–3.7 / §4）：
 * 发起申请 → 校验 → 待我审批 → 通过 / 驳回（驳回必填意见）→ 我的申请可查看结果 / 撤回 → 审批记录留存。
 * 单级审批：admin / gm 全部，manager 仅本部门；员工不能审批自己的申请。状态与数据见 stores/approvals.js。
 */
const route = useRoute();
const toast = useToastStore();
const store = useAppStore();
const approvals = useApprovalStore();

const me = computed(() => store.user);
const canReview = computed(() => can(me.value?.role, 'approval.review'));
const scopeText = computed(
  () => ({ all: '可审批全公司申请', department: `可审批本部门（${me.value?.deptName}）申请` })[scopeOf(me.value?.role, 'approval.review')] || '可发起申请并查看本人进度',
);

const inbox = computed(() => approvals.inbox(me.value));
const mine = computed(() => approvals.mine(me.value));
const records = computed(() => approvals.records(me.value));
const mineFilter = ref('all');
const mineShown = computed(() => (mineFilter.value === 'all' ? mine.value : mine.value.filter((a) => a.status === mineFilter.value)));
const minePending = computed(() => mine.value.filter((a) => a.status === '待审批').length);
/* 三个页签各配统一分页（待我审批为卡片网格，每页 6 张；两张表格每页 10 行） */
const { page: inboxPage, pageList: inboxPageList, total: inboxTotal, totalPages: inboxPages, items: inboxRows } = usePagination(inbox, 6);
const { page: minePage, pageList: minePageList, total: mineTotal, totalPages: minePages, items: mineRows } = usePagination(mineShown, 10, [mineFilter]);
const { page: recordPage, pageList: recordPageList, total: recordTotal, totalPages: recordPages, items: recordRows } = usePagination(records, 10);

const tabs = computed(() => [
  { key: 'new', label: '发起申请' },
  ...(canReview.value
    ? [
        { key: 'pending', label: '待我审批', badge: inbox.value.length },
        { key: 'records', label: '审批记录', badge: records.value.length },
      ]
    : []),
  { key: 'mine', label: '我的申请', badge: mine.value.length },
]);
const validTab = (key) => tabs.value.some((t) => t.key === key);
// 默认页签：有审批权进「待我审批」，否则进「我的申请」；支持 ?tab= 直达（通知中心跳转用）
const tab = ref(validTab(route.query.tab) ? route.query.tab : canReview.value ? 'pending' : 'mine');

/* ── 发起申请表单 ── */
const blankForm = () => ({ type: '年假', start: toDateInput(), end: toDateInput(), reason: '', attachment: null });
const form = ref(blankForm());
const formError = ref('');
const editingDraft = ref(null); // 正在编辑的草稿
const days = computed(() => daysBetween(form.value.start, form.value.end));
const filing = computed(() => !!editingDraft.value);

function onPickFile(e) {
  const f = e.target.files?.[0];
  form.value.attachment = f ? { name: f.name, size: f.size } : null;
}
function fillForm(a) {
  form.value = { type: a.type, start: a.start || toDateInput(), end: a.end || toDateInput(), reason: a.reason, attachment: a.attachment || null };
  formError.value = '';
}
function editDraft(a) {
  editingDraft.value = a;
  fillForm(a);
  tab.value = 'new';
}
/** 驳回 / 撤回后可基于原单再次发起 */
function reapply(a) {
  editingDraft.value = null;
  fillForm(a);
  tab.value = 'new';
}
function cancelEdit() {
  editingDraft.value = null;
  form.value = blankForm();
  formError.value = '';
}
function onSaveDraft() {
  const r = editingDraft.value
    ? approvals.updateDraft(editingDraft.value.id, form.value, me.value)
    : approvals.saveDraft(form.value, me.value);
  if (!r.ok) {
    formError.value = r.error;
    return;
  }
  toast.info(`草稿已保存（${r.item.code}），可稍后提交`);
  editingDraft.value = null;
  form.value = blankForm();
  formError.value = '';
  tab.value = 'mine';
  mineFilter.value = '草稿';
}
function onSubmit() {
  const draft = editingDraft.value;
  let r = draft ? approvals.updateDraft(draft.id, form.value, me.value) : approvals.submit(form.value, me.value);
  if (r.ok && draft) r = approvals.submitDraft(draft.id, me.value);
  if (!r.ok) {
    formError.value = r.error;
    return;
  }
  toast.success(`申请已提交（编号 ${r.item.code}），等待审批`);
  editingDraft.value = null;
  form.value = blankForm();
  formError.value = '';
  tab.value = 'mine';
  mineFilter.value = '待审批';
}

/* ── 我的申请操作 ── */
const detail = ref(null);
const decision = ref(null);
const confirmDlg = ref(null);

function submitRow(a) {
  const r = approvals.submitDraft(a.id, me.value);
  if (!r.ok) {
    editDraft(a);
    formError.value = r.error;
    return;
  }
  toast.success(`申请已提交（编号 ${r.item.code}），等待审批`);
  mineFilter.value = '待审批';
}
async function withdraw(a) {
  const ok = await confirmDlg.value.ask({
    title: '撤回申请',
    text: `撤回后申请「${a.code}」不再进入审批，需要时可重新发起。确认撤回？`,
    confirmText: '确认撤回',
    danger: false,
  });
  if (!ok) return;
  const r = approvals.withdraw(a.id, me.value);
  toast[r.ok ? 'success' : 'error'](r.ok ? '申请已撤回' : r.error);
}
async function discard(a) {
  const ok = await confirmDlg.value.ask({ title: '删除草稿', text: `确认删除草稿「${a.code}」？`, confirmText: '删除' });
  if (!ok) return;
  approvals.discard(a.id, me.value);
  toast.success('草稿已删除');
}

/* ── 审批操作 ── */
async function decide(a, pass) {
  const r = await decision.value.open(a, pass);
  if (!r) return;
  const res = approvals.decide(a.id, me.value, r.pass, r.comment);
  toast[res.ok ? 'success' : 'error'](
    res.ok ? `已${r.pass ? '通过' : '驳回'} ${a.applicant} 的${a.type}申请` : res.error,
  );
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">审批中心</h1>
        <p class="page-sub text-tertiary">单级审批 · {{ scopeText }} · 示例数据</p>
      </div>
    </div>

    <Segmented :model-value="tab" :tabs="tabs" @update:model-value="tab = $event" />

    <!-- 页签切换：新面板沿行进方向弹入（components/PaneSwitch.vue） -->
    <PaneSwitch :active="tab" :order="['new', 'pending', 'records', 'mine']" gap="var(--card-gap)">
      <div :key="tab" class="pane-stack">
      <!-- 发起申请 / 编辑草稿 -->
      <GlassCard v-if="tab === 'new'" class="form-card" :hoverable="false">
        <div class="form-head">
          <h2 class="card-title">{{ filing ? `编辑草稿 · ${editingDraft.code}` : '请假申请' }}</h2>
          <button v-if="filing" type="button" class="link-btn" @click="cancelEdit">放弃编辑</button>
        </div>
        <form class="form-grid" novalidate @submit.prevent="onSubmit">
          <div class="f-field">
            <label class="f-label" for="ap-type">申请类型<i class="req">*</i></label>
            <select id="ap-type" v-model="form.type" class="glass-input">
              <option v-for="t in LEAVE_TYPES" :key="t" :value="t">{{ t }}</option>
            </select>
          </div>
          <div class="f-field">
            <span class="f-label">请假天数</span>
            <span class="days num">{{ days || '—' }} 天<span class="f-hint days-hint">按自然日计算，含首尾</span></span>
          </div>
          <div class="f-field">
            <label class="f-label" for="ap-start">开始日期<i class="req">*</i></label>
            <input id="ap-start" v-model="form.start" type="date" class="glass-input" />
          </div>
          <div class="f-field">
            <label class="f-label" for="ap-end">结束日期<i class="req">*</i></label>
            <input id="ap-end" v-model="form.end" type="date" class="glass-input" />
          </div>
          <div class="f-field span-2">
            <label class="f-label" for="ap-reason">申请事由<i class="req">*</i></label>
            <textarea id="ap-reason" v-model="form.reason" class="glass-input" rows="3" maxlength="200" placeholder="简要说明请假事由（必填）"></textarea>
          </div>
          <div class="f-field span-2">
            <span class="f-label">附件</span>
            <div class="attach-row">
              <label class="glass-btn attach-btn">
                <AppIcon name="file" :size="14" /> {{ form.attachment ? '重新选择' : '选择文件' }}
                <input type="file" class="sr-only" @change="onPickFile" />
              </label>
              <span v-if="form.attachment" class="attach-name num">
                {{ form.attachment.name }} · {{ prettySize(form.attachment.size) }}
                <button type="button" class="attach-x" aria-label="移除附件" @click="form.attachment = null">
                  <AppIcon name="close" :size="12" />
                </button>
              </span>
              <span v-else class="f-hint">选填，如病假证明（演示环境仅记录文件名与大小）</span>
            </div>
          </div>
          <p v-if="formError" class="field-error span-2" role="alert">{{ formError }}</p>
        </form>
        <div class="form-actions">
          <GlassButton variant="glass" @click="onSaveDraft">保存草稿</GlassButton>
          <GlassButton variant="primary" @click="onSubmit">{{ filing ? '保存并提交' : '提交申请' }}</GlassButton>
        </div>
      </GlassCard>

      <!-- 待我审批 -->
      <template v-if="tab === 'pending'">
        <GlassCard v-if="minePending" class="hint-card" :hoverable="false">
          <AppIcon name="shield" :size="15" />
          <span>你有 {{ minePending }} 条待审批的本人申请，按规则不能自审，将由上级处理。</span>
        </GlassCard>
        <div class="ap-grid">
          <GlassCard v-for="(a, i) in inboxRows" :key="a.id" class="ap-card" :delay="i * 35">
            <div class="ap-top">
              <span class="avatar-dot">{{ a.applicant.slice(0, 1) }}</span>
              <div class="ap-who">
                <strong>{{ a.applicant }} <span class="text-tertiary ap-dept">{{ a.dept }}</span></strong>
                <span class="text-tertiary ap-range num">{{ a.code }} · {{ a.submittedAt }} 提交</span>
              </div>
              <span class="badge" :class="TYPE_BADGE[a.type]">{{ a.type }}</span>
            </div>
            <p class="ap-line num text-secondary">{{ a.start }} → {{ a.end }} · 共 {{ a.days }} 天</p>
            <p class="ap-reason text-secondary">{{ a.reason }}</p>
            <p v-if="a.attachment" class="ap-file text-tertiary"><AppIcon name="file" :size="12" /> {{ a.attachment.name }}</p>
            <div class="ap-ops">
              <button type="button" class="link-btn" @click="detail.open(a)">查看详情</button>
              <GlassButton variant="danger" class="ap-btn" @click="decide(a, false)">驳回</GlassButton>
              <GlassButton variant="primary" class="ap-btn" @click="decide(a, true)">通过</GlassButton>
            </div>
          </GlassCard>
          <GlassCard v-if="!inbox.length" class="ap-card empty" :hoverable="false">
            <EmptyState icon="checkin" title="暂无待我审批的申请" hint="有新的审批任务时会显示在这里，并通过顶栏通知提醒" />
          </GlassCard>
        </div>
        <AppPager v-model:page="inboxPage" :page-list="inboxPageList" :total="inboxTotal" :total-pages="inboxPages" :page-size="6" />
      </template>

      <!-- 我的申请 -->
      <template v-if="tab === 'mine'">
        <Segmented
          v-model="mineFilter"
          :tabs="[
            { key: 'all', label: '全部', badge: mine.length },
            { key: '待审批', label: '待审批', badge: minePending || '' },
            { key: '已通过', label: '已通过' },
            { key: '已驳回', label: '已驳回' },
            { key: '草稿', label: '草稿' },
          ]"
        />
        <GlassCard v-pane-flash="mineFilter + '|' + minePage" class="table-card" :hoverable="false">
          <table class="g-table">
            <thead>
              <tr>
                <th>申请编号</th><th>申请类型</th><th>起止日期</th><th>天数</th><th>提交时间</th><th>当前状态</th><th>审批意见</th><th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="a in mineRows" :key="a.id">
                <td class="num text-secondary">{{ a.code }}</td>
                <td><span class="badge" :class="TYPE_BADGE[a.type]">{{ a.type }}</span></td>
                <td class="num text-secondary">{{ a.start || '—' }} → {{ a.end || '—' }}</td>
                <td class="num">{{ a.days || '—' }}</td>
                <td class="num text-secondary">{{ a.submittedAt || '草稿未提交' }}</td>
                <td><span class="badge" :class="STATUS_BADGE[a.status]">{{ a.status }}</span></td>
                <td class="ap-comment-cell text-tertiary">{{ a.comment || '—' }}</td>
                <td class="td-ops">
                  <button class="op-btn" aria-label="查看详情" title="查看详情" @click="detail.open(a)"><AppIcon name="eye" :size="13" /></button>
                  <template v-if="a.status === '草稿'">
                    <button class="op-btn" aria-label="编辑草稿" title="编辑草稿" @click="editDraft(a)"><AppIcon name="edit" :size="13" /></button>
                    <button class="op-btn" aria-label="提交申请" title="提交申请" @click="submitRow(a)"><AppIcon name="arrow" :size="13" /></button>
                    <button class="op-btn danger" aria-label="删除草稿" title="删除草稿" @click="discard(a)"><AppIcon name="trash" :size="13" /></button>
                  </template>
                  <button v-else-if="a.status === '待审批'" class="op-btn danger" aria-label="撤回申请" title="撤回申请" @click="withdraw(a)">
                    <AppIcon name="close" :size="13" />
                  </button>
                  <button v-else-if="a.status !== '已通过'" class="op-btn" aria-label="再次申请" title="基于本单再次申请" @click="reapply(a)">
                    <AppIcon name="plus" :size="13" />
                  </button>
                </td>
              </tr>
              <tr v-if="!mineRows.length">
                <td colspan="8" class="empty-row">
                  <EmptyState
                    compact
                    icon="approvals"
                    :title="mine.length ? '该状态下暂无申请' : '还没有申请记录'"
                    :hint="mine.length ? '切换其他状态筛选查看' : '提交请假申请后，可在这里跟踪审批进度'"
                  />
                </td>
              </tr>
            </tbody>
          </table>
          <AppPager v-model:page="minePage" :page-list="minePageList" :total="mineTotal" :total-pages="minePages" :page-size="10" />
        </GlassCard>
      </template>

      <!-- 审批记录 -->
      <template v-if="tab === 'records'">
        <GlassCard v-pane-flash="'records|' + recordPage" class="table-card" :hoverable="false">
          <table class="g-table">
            <thead>
              <tr>
                <th>申请编号</th><th>申请人</th><th>申请类型</th><th>起止日期</th><th>天数</th><th>提交时间</th><th>审批人</th><th>结果</th><th>审批意见</th><th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="a in recordRows" :key="a.id">
                <td class="num text-secondary">{{ a.code }}</td>
                <td class="td-strong">{{ a.applicant }} <span class="text-tertiary">{{ a.dept }}</span></td>
                <td><span class="badge" :class="TYPE_BADGE[a.type]">{{ a.type }}</span></td>
                <td class="num text-secondary">{{ a.start }} → {{ a.end }}</td>
                <td class="num">{{ a.days }}</td>
                <td class="num text-secondary">{{ a.submittedAt }}</td>
                <td class="text-secondary">{{ a.approver || '本人撤回' }}</td>
                <td><span class="badge" :class="STATUS_BADGE[a.status]">{{ a.status }}</span></td>
                <td class="ap-comment-cell text-tertiary">{{ a.comment || '—' }}</td>
                <td class="td-ops">
                  <button class="op-btn" aria-label="查看详情" title="查看详情" @click="detail.open(a)"><AppIcon name="eye" :size="13" /></button>
                </td>
              </tr>
              <tr v-if="!recordRows.length">
                <td colspan="10" class="empty-row">
                  <EmptyState compact icon="approvals" title="暂无已办结的审批记录" hint="由你通过或驳回的申请会归档在这里" />
                </td>
              </tr>
            </tbody>
          </table>
          <AppPager v-model:page="recordPage" :page-list="recordPageList" :total="recordTotal" :total-pages="recordPages" :page-size="10" />
        </GlassCard>
      </template>
      </div>
    </PaneSwitch>

    <ApprovalDetail ref="detail" />
    <DecisionDialog ref="decision" />
    <ConfirmDialog ref="confirmDlg" />
  </div>
</template>

<style scoped>
@import './page.css';
.form-card { max-width: 860px; }
.form-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
.card-title { margin: 0; font-size: var(--fs-16); font-weight: 600; }
.days {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-height: 40px;
  padding: 8px 14px;
  border-radius: var(--radius-input);
  border: 1px solid rgba(var(--accent-rgb), 0.24);
  background: rgba(var(--accent-rgb), 0.08);
  color: var(--accent-to);
  font-size: var(--fs-16);
  font-weight: 600;
}
.days-hint { font-family: var(--font-sans); font-weight: 400; }
.attach-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; min-height: 40px; }
.attach-btn { cursor: pointer; }
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
.attach-name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.04);
  color: var(--accent-to);
  font-size: var(--fs-13);
}
.attach-x {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: none;
  border-radius: 5px;
  background: none;
  color: var(--text-tertiary);
  cursor: pointer;
}
.attach-x:hover { color: var(--danger); }
.form-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
.link-btn {
  padding: 0;
  border: none;
  background: none;
  color: var(--accent-to);
  font-size: var(--fs-13);
  font-family: inherit;
  cursor: pointer;
}
.link-btn:hover { text-decoration: underline; }
.hint-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 18px !important;
  border-radius: 14px;
  color: var(--text-secondary);
  font-size: var(--fs-13);
}
.hint-card :deep(svg) { color: var(--accent-to); flex: none; }
.ap-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: var(--card-gap);
}
.ap-card.empty { grid-column: 1 / -1; }
.ap-top { display: flex; align-items: center; gap: 10px; }
.ap-who { display: flex; flex-direction: column; min-width: 0; }
.ap-dept { font-weight: 400; }
.ap-range { font-size: var(--fs-12); }
.ap-line { margin: 12px 0 0; font-size: var(--fs-13); }
.ap-reason { margin: 6px 0 0; font-size: var(--fs-13); }
.ap-file { display: inline-flex; align-items: center; gap: 6px; margin: 8px 0 0; font-size: var(--fs-12); }
.ap-ops {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}
.ap-ops .link-btn { margin-right: auto; }
.ap-btn { min-width: 0; padding: 7px 16px; font-size: var(--fs-13); }
.ap-comment-cell { max-width: 180px; font-size: var(--fs-12); }
.td-ops .op-btn.danger:hover { color: var(--danger); border-color: rgba(248, 113, 113, 0.4); background: rgba(248, 113, 113, 0.1); }
.empty-row { text-align: center; padding: 32px 0 !important; }
</style>
