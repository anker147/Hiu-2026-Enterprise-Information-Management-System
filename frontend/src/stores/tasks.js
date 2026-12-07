import { defineStore } from 'pinia';
import * as api from '../api/endpoints';
import { mapTask } from '../api/dto';
import { scopeOf } from '../lib/permissions';
import { toDateInput, toDateTime } from '../lib/format';
import { useToastStore } from './toast';
import { useOrgStore } from './org';
import { scheduleDemoReset } from '../api/resetDemo';

const SEEN_KEY = 'eims.tasks.seen.v1';

const statusNow = (t) =>
  (t.progress >= 100 ? '已完成' : t.dueFull && t.dueFull < toDateInput() ? '已逾期' : '进行中');

const isMine = (t, who) =>
  typeof who === 'string' ? t.assignee === who : t.assigneeId === who?.id || t.assignee === who?.name;

function readLocal(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v && typeof v === 'object' ? v : fallback;
  } catch {
    return fallback;
  }
}
function writeLocal(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 隐私模式下仅内存生效 */ }
}

/**
 * 任务中心（PRD §4.4）：发布 / 指派 + 进度上报 + 详情与上报记录。
 * 数据来自 GET /tasks（scope=all，无权限的角色由服务端退化成本人），
 * 通知已读态是纯前端状态（契约未提供任务通知的已读接口），保存在本地。
 */
export const useTaskStore = defineStore('tasks', {
  state: () => ({
    items: [],
    loaded: false,
    seenMap: readLocal(SEEN_KEY, {}),
    knownIds: {},
    progressMap: {},
  }),
  getters: {
    mine: (s) => (who) => (who == null ? [] : s.items.filter((t) => isMine(t, who))),
    /** 派生状态：不信任存量 status 字段，按进度与截止日期现算 */
    statusOf: () => (t) => statusNow(t),
    /** 范围列表（task.view.all）：admin / gm 全局，manager 本部门，无此权限者只看自己的；离职员工的任务不再显示 */
    scoped: (s) => (user) => {
      const scope = scopeOf(user?.role, 'task.view.all');
      const base = scope === 'all' ? s.items : scope === 'department' ? s.items.filter((t) => t.dept === user.deptName) : s.mine(user);
      const left = new Set(useOrgStore().employees.filter((e) => e.state === '离职').map((e) => e.id));
      return base.filter((t) => !left.has(t.assigneeId));
    },
    /** 通知中心：我收到且未查看的指派；我发布的、被指派人刚完成的任务 */
    noticesFor: (s) => (user) => {
      if (!user) return [];
      const out = [];
      s.items.forEach((t) => {
        if (t.assigneeId === user.id && !t.seen?.assigned) out.push({ kind: 'assigned', task: t });
        if (t.publisherId === user.id && t.assigneeId !== user.id && t.progress >= 100 && t.seen && !t.seen.done) {
          out.push({ kind: 'done', task: t });
        }
      });
      return out.sort((a, b) => (b.task.lastReportAt || b.task.createdAt) - (a.task.lastReportAt || a.task.createdAt));
    },
  },
  actions: {
    /**
     * 拉取任务。首次加载的历史任务全部视为已读，避免登录后通知角标爆量；
     * 之后新出现的指派、刚被推至 100% 的任务才计入未读。
     */
    async load() {
      const { useAppStore } = await import('./app');
      const meId = useAppStore().user?.id;
      const res = await api.tasks.list({ scope: 'all', page_size: 100 });
      const prev = new Map(this.items.map((t) => [t.id, t]));
      const next = (res?.items || []).map((dto) => {
        const t = mapTask(dto);
        const wasKnown = !!this.knownIds[t.id];
        const seen = this.seenMap[t.id];
        if (seen) {
          t.seen = { ...seen };
        } else if (!wasKnown) {
          t.seen = { assigned: true, done: true };
        } else {
          t.seen = { assigned: !(t.assigneeId === meId), done: true };
        }
        const before = this.progressMap[t.id];
        if (wasKnown && before != null && before < 100 && t.progress >= 100
          && t.publisherId === meId && t.assigneeId !== meId) {
          t.seen.done = false;
        }
        this.knownIds[t.id] = true;
        this.progressMap[t.id] = t.progress;
        this.seenMap[t.id] = { ...t.seen };
        const old = prev.get(t.id);
        if (old?.seen) t.seen = { ...t.seen, ...old.seen };
        return t;
      });
      this.items = next;
      this.loaded = true;
      writeLocal(SEEN_KEY, this.seenMap);
      return next;
    },

    /** 发布任务（POST /tasks）：P0 单选指派；部门由服务端按被指派人档案推导 */
    publish({ title, content, assigneeId, start, due, note, attachments }, actor) {
      const toast = useToastStore();
      const org = useOrgStore();
      const assignee = org.employees.find((e) => e.id === Number(assigneeId));
      if (!assignee) return { error: '被指派人不存在' };
      const tempId = -Date.now();
      const item = {
        id: tempId,
        title: String(title || '').trim(),
        content: String(content || '').trim(),
        assignee: assignee.name,
        assigneeId: assignee.id,
        dept: assignee.dept,
        publisher: actor.name,
        publisherId: actor.id,
        start: String(start).slice(5),
        due: String(due).slice(5),
        startFull: start,
        dueFull: due,
        progress: 0,
        status: '进行中',
        note: String(note || '').trim(),
        attachments: attachments || [],
        reports: [],
        lastReportAt: 0,
        createdAt: Date.now(),
        seen: { assigned: false, done: true },
      };
      this.items.unshift(item);
      api.tasks.create({
        title: item.title,
        content: item.content || undefined,
        assignee_id: assignee.id,
        start,
        due,
        note: item.note || undefined,
        attachment_ids: [],
      }).then((dto) => {
        const saved = mapTask(dto);
        const i = this.items.findIndex((t) => t.id === tempId);
        if (i >= 0) this.items.splice(i, 1, { ...saved, seen: { assigned: true, done: true } });
        this.knownIds[saved.id] = true;
        this.progressMap[saved.id] = saved.progress;
      }).catch((err) => {
        this.items = this.items.filter((t) => t.id !== tempId);
        toast.error(err?.message || '任务发布失败');
      });
      return { item, persisted: true };
    },

    /** 上报进度（POST /tasks/{id}/reports）：仅被指派人可上报（服务端 403 兜底） */
    report(id, progress, note, actor) {
      const toast = useToastStore();
      const t = this.items.find((x) => x.id === id);
      if (!t) return { error: '任务不存在' };
      if (t.assigneeId !== actor.id && t.assignee !== actor.name) return { error: '仅任务被指派人可上报进度' };
      const value = Math.max(0, Math.min(100, Number(progress)));
      const changed = value !== t.progress;
      const previous = { progress: t.progress, note: t.note, reports: [...(t.reports || [])], lastReportAt: t.lastReportAt };

      t.progress = value;
      if (note && note.trim()) t.note = note.trim();
      if (changed) {
        (t.reports ||= []).push({ at: toDateTime(), progress: value, note: note && note.trim() ? note.trim() : '' });
        t.lastReportAt = Date.now();
      }
      t.status = statusNow(t);

      api.tasks.report(id, value, note && note.trim() ? note.trim() : undefined).then((dto) => {
        Object.assign(t, mapTask(dto));
        this.progressMap[id] = t.progress;
      }).catch((err) => {
        Object.assign(t, previous);
        t.status = statusNow(t);
        toast.error(err?.message || '进度上报失败');
      });
      return { item: t, persisted: true };
    },

    /** 标记通知已读：kind = assigned（我收到的指派）| done（我发布且已完成） */
    markSeen(user, kind, ids) {
      this.items.forEach((t) => {
        if (!t.seen || (ids && !ids.includes(t.id))) return;
        const mine = kind === 'assigned' ? t.assigneeId === user?.id : t.publisherId === user?.id;
        if (mine) t.seen[kind] = true;
      });
      this.items.forEach((t) => { this.seenMap[t.id] = { ...t.seen }; });
      writeLocal(SEEN_KEY, this.seenMap);
    },

    /** 登出 / 换号时清空任务与通知已读态（已读态按账号隔离，不能跨账号沿用） */
    clear() {
      this.items = [];
      this.loaded = false;
      this.seenMap = {};
      this.knownIds = {};
      this.progressMap = {};
      try { localStorage.removeItem(SEEN_KEY); } catch { /* ignore */ }
    },

    reset() {
      scheduleDemoReset();
    },
  },
});
