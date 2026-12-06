import { defineStore } from 'pinia';
import { approvals as seedApprovals, employees as seedEmployees } from '../mock/data';
import { scopeOf } from '../lib/permissions';
import { daysBetween, toDateInput, toDateTime, shiftDay, shiftStamp } from '../lib/format';
import { useLogStore } from './logs';

const STORAGE_KEY = 'eims.approvals.v2';
/** 示例申请的日期以 2026-12-04 为基准书写；种子时整体平移到「今天」 */
const SEED_REF = '2026-12-04';

/** 申请类型（PRD §4.5 五类 + 课程参考的「其他」） */
export const LEAVE_TYPES = ['年假', '事假', '病假', '串休', '婚假', '其他'];
/** 状态机：草稿 ─提交→ 待审批 ─通过→ 已通过 / ─驳回→ 已驳回 / ─撤回→ 已撤回 */
export const APP_STATUS = ['草稿', '待审批', '已通过', '已驳回', '已撤回'];
export const STATUS_BADGE = {
  草稿: 'neutral',
  待审批: 'accent',
  已通过: 'success',
  已驳回: 'danger',
  已撤回: 'neutral',
};
export const TYPE_BADGE = { 年假: 'accent', 事假: 'warning', 病假: 'danger', 串休: 'success', 婚假: 'success', 其他: 'neutral' };
const FINAL = new Set(['已通过', '已驳回', '已撤回']);

/** 示例数据补全为完整申请单：编号、提交时间、审批人与流转记录 */
function seed() {
  const byName = new Map(seedEmployees.map((e) => [e.name, e]));
  const code = (at, i) => `LV${at.slice(0, 10).replaceAll('-', '')}${String(i + 1).padStart(3, '0')}`;
  const build = (a, i, status, submittedAt, extra = {}) => {
    const emp = byName.get(a.name);
    const timeline = [{ at: submittedAt, actor: a.name, action: '提交申请', comment: '' }];
    if (extra.decidedAt) timeline.push({ at: extra.decidedAt, actor: extra.approver, action: status, comment: a.comment || '' });
    return {
      id: a.id,
      code: code(submittedAt, i),
      applicantId: emp?.id ?? 0,
      applicant: a.name,
      dept: emp?.dept ?? '—',
      type: a.type,
      start: shiftDay(`2026-${a.start}`, SEED_REF),
      end: shiftDay(`2026-${a.end}`, SEED_REF),
      days: a.days,
      reason: a.reason,
      attachment: null,
      status,
      createdAt: submittedAt,
      submittedAt,
      approver: extra.approver ?? '',
      comment: a.comment ?? '',
      decidedAt: extra.decidedAt ?? '',
      timeline,
    };
  };
  const pending = seedApprovals.pending.map((a, i) =>
    build(a, i, '待审批', ['2026-12-04 09:30', '2026-11-28 16:10', '2026-11-27 10:05'].map((t) => shiftStamp(t, SEED_REF))[i]),
  );
  const decided = [
    { approver: '沈舟', decidedAt: shiftStamp('2026-12-03 14:20', SEED_REF) },
    { approver: '沈舟', decidedAt: shiftStamp('2026-10-16 09:40', SEED_REF) },
    { approver: '沈舟', decidedAt: shiftStamp('2026-11-05 09:15', SEED_REF) },
    { approver: '林岸', decidedAt: shiftStamp('2026-11-10 14:05', SEED_REF) },
  ];
  const mine = seedApprovals.mine.map((a, i) =>
    build(a, i, a.state === '审批中' ? '待审批' : a.state, ['2026-12-01 09:12', '2026-10-15 10:30', '2026-11-04 17:20', '2026-11-10 08:50'].map((t) => shiftStamp(t, SEED_REF))[i], decided[i]),
  );
  return { items: [...mine, ...pending], seen: mine.filter((a) => FINAL.has(a.status)).map((a) => a.id) };
}

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(v?.items)) return { items: v.items, seen: Array.isArray(v.seen) ? v.seen : [] };
  } catch {
    // 存储不可用时回退示例数据
  }
  return seed();
}

const newest = (a, b) => (a.createdAt < b.createdAt ? 1 : -1);

/** 审批范围：admin / gm 全部，manager 仅本部门（PRD §3.3 approval.review） */
function mayReview(user, a) {
  if (!user || a.applicantId === user.id) return false; // 员工不能审批自己提交的申请
  const scope = scopeOf(user.role, 'approval.review');
  return scope === 'all' || (scope === 'department' && a.dept === user.deptName);
}

/**
 * 请假 / 审批（PRD §4.5）：单级审批状态机，记录保存在当前浏览器。
 * 接 API 后替换为 /api/v1/applications 系列；服务端负责状态流转强校验与自审 403。
 */
export const useApprovalStore = defineStore('approvals', {
  state: () => ({ ...read() }),
  getters: {
    mine: (s) => (user) => s.items.filter((a) => a.applicantId === user?.id).sort(newest),
    inbox: (s) => (user) => s.items.filter((a) => a.status === '待审批' && mayReview(user, a)).sort(newest),
    records: (s) => (user) => s.items.filter((a) => FINAL.has(a.status) && mayReview(user, a)).sort(newest),
    /** 我提交的、已有结果且尚未查看的申请（通知中心用） */
    unseen: (s) => (user) =>
      s.items.filter((a) => a.applicantId === user?.id && FINAL.has(a.status) && !s.seen.includes(a.id)),
  },
  actions: {
    persist() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ items: this.items, seen: this.seen }));
        return true;
      } catch {
        return false;
      }
    },
    /** 表单校验：返回首个错误文案，空串表示通过 */
    validate(form) {
      if (!LEAVE_TYPES.includes(form.type)) return '请选择申请类型';
      if (!form.start || !form.end) return '请选择开始与结束日期';
      if (form.end < form.start) return '结束日期不能早于开始日期';
      if (!form.reason || form.reason.trim().length < 2) return '请填写申请事由（至少 2 个字）';
      return '';
    },
    /** 申请编号：LV + 提交日 + 当日三位流水（如 LV20261205001），取当日未被占用的最小流水，保证唯一 */
    nextCode(exceptId) {
      const stamp = toDateInput().replaceAll('-', '');
      const used = new Set(this.items.filter((a) => a.id !== exceptId).map((a) => a.code));
      for (let seq = 1; ; seq += 1) {
        const code = `LV${stamp}${String(seq).padStart(3, '0')}`;
        if (!used.has(code)) return code;
      }
    },
    build(form, actor) {
      const at = toDateTime();
      return {
        id: Math.max(0, ...this.items.map((a) => a.id)) + 1,
        code: this.nextCode(),
        applicantId: actor.id,
        applicant: actor.name,
        dept: actor.deptName,
        type: form.type,
        start: form.start,
        end: form.end,
        days: daysBetween(form.start, form.end),
        reason: form.reason.trim(),
        attachment: form.attachment || null,
        status: '草稿',
        createdAt: at,
        submittedAt: '',
        approver: '',
        comment: '',
        decidedAt: '',
        timeline: [],
      };
    },
    /** 提交申请（课程主线：员工提交 → 校验 → 进入待审批） */
    submit(form, actor) {
      const error = this.validate(form);
      if (error) return { ok: false, error };
      const item = this.build(form, actor);
      this.pushSubmitted(item, actor);
      return { ok: true, item, persisted: this.persist() };
    },
    saveDraft(form, actor) {
      if (!form.reason && !form.start && !form.type) return { ok: false, error: '草稿为空，无需保存' };
      const item = this.build(form, actor);
      item.timeline = [{ at: item.createdAt, actor: actor.name, action: '保存草稿', comment: '' }];
      this.items.unshift(item);
      return { ok: true, item, persisted: this.persist() };
    },
    updateDraft(id, form, actor) {
      const item = this.items.find((a) => a.id === id);
      if (!item || item.status !== '草稿') return { ok: false, error: '草稿不存在' };
      Object.assign(item, {
        type: form.type,
        start: form.start,
        end: form.end,
        days: daysBetween(form.start, form.end),
        reason: (form.reason || '').trim(),
        attachment: form.attachment || null,
      });
      item.timeline.push({ at: toDateTime(), actor: actor.name, action: '修改草稿', comment: '' });
      return { ok: true, item, persisted: this.persist() };
    },
    submitDraft(id, actor) {
      const item = this.items.find((a) => a.id === id);
      if (!item || item.status !== '草稿') return { ok: false, error: '草稿不存在' };
      const error = this.validate(item);
      if (error) return { ok: false, error };
      this.pushSubmitted(item, actor);
      return { ok: true, item, persisted: this.persist() };
    },
    discard(id, actor) {
      const item = this.items.find((a) => a.id === id);
      if (!item || item.status !== '草稿') return { ok: false, error: '仅草稿可以删除' };
      this.items = this.items.filter((a) => a.id !== id);
      useLogStore().write('approval', `${actor.name} 删除申请草稿「${item.code}」`, actor);
      return { ok: true, persisted: this.persist() };
    },
    pushSubmitted(item, actor) {
      const at = toDateTime();
      // 编号按提交日重新生成（草稿保存日可能不是提交日）
      Object.assign(item, { status: '待审批', code: this.nextCode(item.id), submittedAt: at, createdAt: at });
      item.timeline = item.timeline.filter((t) => t.action !== '保存草稿');
      item.timeline.push({ at, actor: actor.name, action: '提交申请', comment: '' });
      if (!this.items.includes(item)) this.items.unshift(item);
      useLogStore().write('approval', `${actor.name} 提交${item.type}申请「${item.code}」（${item.start} → ${item.end}，${item.days} 天）`, actor);
    },
    /** 撤回：仅待审批状态、仅本人可撤回 */
    withdraw(id, actor) {
      const item = this.items.find((a) => a.id === id);
      if (!item || item.status !== '待审批' || item.applicantId !== actor.id) return { ok: false, error: '仅待审批中的本人申请可撤回' };
      const at = toDateTime();
      Object.assign(item, { status: '已撤回', decidedAt: at });
      item.timeline.push({ at, actor: actor.name, action: '撤回申请', comment: '' });
      useLogStore().write('approval', `${actor.name} 撤回申请「${item.code}」`, actor);
      return { ok: true, persisted: this.persist() };
    },
    decide(id, actor, pass, comment) {
      const item = this.items.find((a) => a.id === id);
      if (!item || item.status !== '待审批') return { ok: false, error: '该申请已被处理' };
      if (!mayReview(actor, item)) return { ok: false, error: '无权审批该申请（不能审批本人申请，或不在审批范围内）' };
      const at = toDateTime();
      Object.assign(item, {
        status: pass ? '已通过' : '已驳回',
        approver: actor.name,
        comment: (comment || '').trim(),
        decidedAt: at,
      });
      item.timeline.push({ at, actor: actor.name, action: pass ? '通过' : '驳回', comment: item.comment });
      useLogStore().write('approval', `${actor.name} ${pass ? '通过' : '驳回'} ${item.applicant} 的${item.type}申请「${item.code}」`, actor);
      return { ok: true, persisted: this.persist() };
    },
    markSeen(ids) {
      this.seen = [...new Set([...this.seen, ...ids])];
      this.persist();
    },
    reset() {
      Object.assign(this, seed());
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    },
  },
});
