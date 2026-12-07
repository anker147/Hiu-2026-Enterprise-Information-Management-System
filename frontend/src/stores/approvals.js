import { defineStore } from 'pinia';
import * as api from '../api/endpoints';
import { mapApplication } from '../api/dto';
import { scopeOf } from '../lib/permissions';
import { daysBetween, toDateInput, toDateTime } from '../lib/format';
import { useToastStore } from './toast';
import { scheduleDemoReset } from '../api/resetDemo';

const SEEN_KEY = 'eims.approvals.seen.v1';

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

const newest = (a, b) => (a.createdAt < b.createdAt ? 1 : -1);

function readSeen() {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function writeSeen(ids) {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(ids)); } catch { /* ignore */ }
}

/** 审批范围：admin / gm 全部，manager 仅本部门（PRD §3.3 approval.review） */
function mayReview(user, a) {
  if (!user || a.applicantId === user.id) return false; // 员工不能审批自己提交的申请
  const scope = scopeOf(user.role, 'approval.review');
  return scope === 'all' || (scope === 'department' && a.dept === user.deptName);
}

/** 员工详情抽屉的「请假记录」：他人申请按需拉取（服务端按审批范围裁剪，越权静默为空） */
const pendingApplicants = new Set();

/**
 * 请假 / 审批（PRD §4.5）：单级审批状态机。
 * 数据来自 GET /applications 的三个页签（mine / inbox / records），合并去重后由本地 getter 分桶，
 * 保证「我的申请」「待我审批」「审批记录」与侧边统计同源。
 */
export const useApprovalStore = defineStore('approvals', {
  state: () => ({
    items: [],
    seen: readSeen(),
    applicantCache: {},
    meId: null,
    loaded: false,
    pendingCalls: {}, // 同一单据的写请求串行化（先 PUT 草稿再 submit，避免乱序）
  }),
  getters: {
    mine() {
      return (user) => {
        const id = user?.id;
        if (!id) return [];
        if (id === this.meId) return this.items.filter((a) => a.applicantId === id).sort(newest);
        if (!this.applicantCache[id] && !pendingApplicants.has(id)) {
          pendingApplicants.add(id);
          api.applications.list({ tab: 'mine', applicant_id: id, page_size: 100 })
            .then((res) => {
              this.applicantCache = {
                ...this.applicantCache,
                [id]: (res?.items || []).map(mapApplication).sort(newest),
              };
            })
            .catch(() => { this.applicantCache = { ...this.applicantCache, [id]: [] }; })
            .finally(() => pendingApplicants.delete(id));
        }
        return this.applicantCache[id] || [];
      };
    },
    inbox: (s) => (user) => s.items.filter((a) => a.status === '待审批' && mayReview(user, a)).sort(newest),
    records: (s) => (user) => s.items.filter((a) => FINAL.has(a.status) && mayReview(user, a)).sort(newest),
    /** 我提交的、已有结果且尚未查看的申请（通知中心用） */
    unseen: (s) => (user) =>
      s.items.filter((a) => a.applicantId === user?.id && FINAL.has(a.status) && !s.seen.includes(a.id)),
  },
  actions: {
    /** 拉取三个页签并去重合并（无审批权时只拉「我的申请」） */
    async load() {
      const { useAppStore } = await import('./app');
      const me = useAppStore().user;
      this.meId = me?.id ?? null;
      const reqs = [api.applications.list({ tab: 'mine', page_size: 100 })];
      if (scopeOf(me?.role, 'approval.review')) {
        reqs.push(api.applications.list({ tab: 'inbox', page_size: 100 }));
        reqs.push(api.applications.list({ tab: 'records', page_size: 100 }));
      }
      const results = await Promise.allSettled(reqs);
      const byId = new Map();
      results.forEach((r) => {
        if (r.status !== 'fulfilled') return;
        (r.value?.items || []).forEach((dto) => byId.set(dto.id, mapApplication(dto)));
      });
      this.items = [...byId.values()].sort(newest);
      this.seen = this.seen.filter((id) => byId.has(id));
      writeSeen(this.seen);
      this.loaded = true;
      return this.items;
    },

    /** 表单校验：返回首个错误文案，空串表示通过 */
    validate(form) {
      if (!LEAVE_TYPES.includes(form.type)) return '请选择申请类型';
      if (!form.start || !form.end) return '请选择开始与结束日期';
      if (form.end < form.start) return '结束日期不能早于开始日期';
      if (!form.reason || form.reason.trim().length < 2) return '请填写申请事由（至少 2 个字）';
      return '';
    },
    /** 申请编号：LV + 提交日 + 当日三位流水（服务端生成，这里先算一个用于即时回显） */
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
        id: -Date.now(),
        code: this.nextCode(),
        applicantId: actor.id,
        applicant: actor.name,
        dept: actor.deptName,
        type: form.type,
        start: form.start,
        end: form.end,
        days: daysBetween(form.start, form.end),
        reason: (form.reason || '').trim(),
        attachment: form.attachment
          ? { name: form.attachment.name, size: form.attachment.size, bytes: form.attachment.size }
          : null,
        status: '草稿',
        createdAt: at,
        submittedAt: '',
        approver: '',
        comment: '',
        decidedAt: '',
        timeline: [],
      };
    },
    /** 提交申请（POST /applications，submit=true） */
    submit(form, actor) {
      const error = this.validate(form);
      if (error) return { ok: false, error };
      const item = this.build(form, actor);
      item.status = '待审批';
      item.submittedAt = item.createdAt;
      item.timeline = [{ at: item.createdAt, actor: actor.name, action: '提交申请', comment: '' }];
      this.items.unshift(item);
      this.send(() => api.applications.create({
        type: item.type,
        start: item.start,
        end: item.end,
        reason: item.reason,
        submit: true,
      }), item);
      return { ok: true, item, persisted: true };
    },
    /** 存草稿（POST /applications，submit=false）：草稿不占编号 */
    saveDraft(form, actor) {
      if (!form.reason && !form.start && !form.type) return { ok: false, error: '草稿为空，无需保存' };
      const item = this.build(form, actor);
      item.code = '';
      item.timeline = [{ at: item.createdAt, actor: actor.name, action: '保存草稿', comment: '' }];
      this.items.unshift(item);
      this.send(() => api.applications.create({
        type: item.type,
        start: item.start,
        end: item.end,
        reason: item.reason,
        submit: false,
      }), item);
      return { ok: true, item, persisted: true };
    },
    /** 修改草稿（PUT /applications/{id}） */
    updateDraft(id, form, actor) {
      const item = this.items.find((a) => a.id === id);
      if (!item || item.status !== '草稿') return { ok: false, error: '草稿不存在' };
      Object.assign(item, {
        type: form.type,
        start: form.start,
        end: form.end,
        days: daysBetween(form.start, form.end),
        reason: (form.reason || '').trim(),
        attachment: form.attachment
          ? { name: form.attachment.name, size: form.attachment.size, bytes: form.attachment.size }
          : null,
      });
      item.timeline.push({ at: toDateTime(), actor: actor.name, action: '修改草稿', comment: '' });
      this.send(() => api.applications.update(id, {
        type: item.type,
        start: item.start,
        end: item.end,
        reason: item.reason,
        submit: false,
      }), item);
      return { ok: true, item, persisted: true };
    },
    /** 提交草稿（POST /applications/{id}/submit）：编号按提交日重新生成 */
    submitDraft(id, actor) {
      const item = this.items.find((a) => a.id === id);
      if (!item || item.status !== '草稿') return { ok: false, error: '草稿不存在' };
      const error = this.validate(item);
      if (error) return { ok: false, error };
      const at = toDateTime();
      Object.assign(item, { status: '待审批', code: this.nextCode(item.id), submittedAt: at });
      item.timeline = item.timeline.filter((t) => t.action !== '保存草稿');
      item.timeline.push({ at, actor: actor.name, action: '提交申请', comment: '' });
      if (id > 0) this.send(() => api.applications.submit(id), item);
      else {
        // 刚建的草稿还没拿到服务端 id：直接按新申请提交
        this.items = this.items.filter((a) => a.id !== id);
        const created = this.build(item, actor);
        Object.assign(created, { status: '待审批', submittedAt: at, createdAt: at });
        created.timeline = [{ at, actor: actor.name, action: '提交申请', comment: '' }];
        this.items.unshift(created);
        this.send(() => api.applications.create({
          type: created.type, start: created.start, end: created.end, reason: created.reason, submit: true,
        }), created);
      }
      return { ok: true, item, persisted: true };
    },
    /** 删除草稿（DELETE /applications/{id}） */
    discard(id, actor) {
      const item = this.items.find((a) => a.id === id);
      if (!item || item.status !== '草稿') return { ok: false, error: '仅草稿可以删除' };
      this.items = this.items.filter((a) => a.id !== id);
      if (id > 0) this.request(() => api.applications.remove(id));
      return { ok: true, persisted: true };
    },
    /** 撤回：仅待审批状态、仅本人可撤回（POST /applications/{id}/withdraw） */
    withdraw(id, actor) {
      const item = this.items.find((a) => a.id === id);
      if (!item || item.status !== '待审批' || item.applicantId !== actor.id) return { ok: false, error: '仅待审批中的本人申请可撤回' };
      const at = toDateTime();
      Object.assign(item, { status: '已撤回', decidedAt: at });
      item.timeline.push({ at, actor: actor.name, action: '撤回申请', comment: '' });
      if (id > 0) this.send(() => api.applications.withdraw(id), item);
      return { ok: true, persisted: true };
    },
    /** 审批裁决（POST /applications/{id}/decision）：自审被服务端 403 拒绝 */
    decide(id, actor, pass, comment) {
      const item = this.items.find((a) => a.id === id);
      if (!item || item.status !== '待审批') return { ok: false, error: '该申请已被处理' };
      if (item.applicantId === actor.id) return { ok: false, error: '不能审批本人提交的申请' };
      if (!mayReview(actor, item)) return { ok: false, error: '无权审批该申请（不能审批本人申请，或不在审批范围内）' };
      const text = (comment || '').trim();
      const at = toDateTime();
      Object.assign(item, {
        status: pass ? '已通过' : '已驳回',
        approver: actor.name,
        comment: text,
        decidedAt: at,
      });
      item.timeline.push({ at, actor: actor.name, action: pass ? '通过' : '驳回', comment: text });
      this.send(() => api.applications.decide(id, pass, text || undefined), item);
      return { ok: true, persisted: true };
    },
    markSeen(ids) {
      this.seen = [...new Set([...this.seen, ...ids])];
      writeSeen(this.seen);
    },

    /** 同一单据的写请求串行执行：保证「改草稿 → 提交」的先后顺序 */
    enqueue(key, call) {
      const prev = this.pendingCalls[key] || Promise.resolve();
      const next = prev.then(call);
      this.pendingCalls[key] = next.catch(() => {});
      return next;
    },

    /** 成功则用服务端单据覆盖本地乐观对象 */
    send(call, item) {
      const key = item.id > 0 ? `app-${item.id}` : `new-${item.id}`;
      this.enqueue(key, call).then((dto) => {
        if (!dto) return;
        const saved = mapApplication(dto);
        Object.assign(item, saved);
        const i = this.items.findIndex((a) => a === item);
        if (i >= 0) this.items.splice(i, 1, saved);
      }).catch((err) => {
        // 乐观更新失败：撤回本地改动并整体重拉，保持与服务端一致
        if (item.id < 0) this.items = this.items.filter((a) => a !== item);
        useToastStore().error(err?.message || '操作失败');
        this.load().catch(() => {});
      });
    },
    /** 不需要回填单据的调用 */
    request(call) {
      call().catch((err) => {
        useToastStore().error(err?.message || '操作失败');
        this.load().catch(() => {});
      });
    },
    /** 登出 / 换号时清空申请、审批与已读态（含他人请假记录的按需缓存） */
    clear() {
      this.items = [];
      this.seen = [];
      this.applicantCache = {};
      this.meId = null;
      this.loaded = false;
      this.pendingCalls = {};
      pendingApplicants.clear();
      try { localStorage.removeItem(SEEN_KEY); } catch { /* ignore */ }
    },
    reset() {
      scheduleDemoReset();
    },
  },
});
