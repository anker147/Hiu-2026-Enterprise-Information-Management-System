import { defineStore } from 'pinia';
import { tasks as seedTasks, employees as seedEmployees } from '../mock/data';
import { scopeOf } from '../lib/permissions';
import { toDateInput, toShortDate, toDateTime, shiftDay, addDays } from '../lib/format';
import { useLogStore } from './logs';
import { useOrgStore } from './org';

const STORAGE_KEY = 'eims.tasks.v2';
/** 示例任务的日期以 2026-11-29 为基准书写；种子时整体平移到「今天」，逾期 / 未来等相对关系不随时间漂移 */
const SEED_REF = '2026-11-29';

const statusNow = (t) =>
  (t.progress >= 100 ? '已完成' : t.dueFull && t.dueFull < toDateInput() ? '已逾期' : '进行中');

/** 示例进度对应的几次上报记录（详情页时间线用） */
function seedReports(t) {
  if (!t.progress) return [];
  const steps = t.progress >= 100 ? [30, 70, 100]
    : t.progress >= 60 ? [25, Math.round(t.progress / 2), t.progress]
    : t.progress >= 40 ? [20, t.progress] : [t.progress];
  const span = Math.max(1, Math.min(14, Math.round(
    (new Date(`${toDateInput()}T00:00:00`) - new Date(`${t.startFull}T00:00:00`)) / 86400000,
  )));
  return steps.map((p, i) => {
    const date = addDays(t.startFull, Math.max(0, Math.min(span, Math.round((span / steps.length) * (i + 0.6)))));
    return {
      at: `${date} 1${6 + (i % 3)}:${String((t.id * 7 + i * 13) % 60).padStart(2, '0')}`,
      progress: p,
      note: p === 100 ? '' : p === t.progress && t.progress < 50 ? '进行中，按计划推进' : '',
    };
  });
}

function seed() {
  const byName = new Map(seedEmployees.map((e) => [e.name, e]));
  return seedTasks.map((t) => {
    const startFull = shiftDay(`2026-${t.start}`, SEED_REF);
    const dueFull = shiftDay(`2026-${t.due}`, SEED_REF);
    const item = {
      id: t.id,
      title: t.title,
      content: t.content || '',
      assignee: t.assignee,
      assigneeId: byName.get(t.assignee)?.id ?? 0,
      dept: t.dept,
      publisher: t.publisher,
      publisherId: byName.get(t.publisher)?.id ?? 0,
      startFull,
      dueFull,
      start: toShortDate(startFull),
      due: toShortDate(dueFull),
      progress: t.progress,
      note: '',
      attachments: [],
      createdAt: new Date(`${startFull}T09:00:00`).getTime(),
      seen: { assigned: true, done: true },
    };
    item.reports = seedReports(item);
    item.lastReportAt = item.reports.length
      ? new Date(`${item.reports[item.reports.length - 1].at.replace(' ', 'T')}:00`).getTime()
      : 0;
    item.status = statusNow(item);
    return item;
  });
}

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(v)) return v;
  } catch {
    // 存储不可用时回退示例数据
  }
  return seed();
}

const isMine = (t, who) =>
  typeof who === 'string' ? t.assignee === who : t.assigneeId === who?.id || t.assignee === who?.name;

/**
 * 任务中心（PRD §4.4）：发布 / 指派 + 进度上报 + 详情与上报记录；状态 进行中 → 已完成，
 * 已逾期为派生状态（截止已过且未完成，仅展示）。接 API 后替换为 /api/v1/tasks 系列。
 */
export const useTaskStore = defineStore('tasks', {
  state: () => ({ items: read() }),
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
    /** 通知中心（PRD §4.6：任务指派写入通知）：我收到且未查看的指派；我发布的、被指派人刚完成的任务 */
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
    persist() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.items));
        return true;
      } catch {
        return false;
      }
    },
    /** 发布任务（task.assign）：P0 单选指派；部门取自被指派员工档案 */
    publish({ title, content, assigneeId, start, due, note, attachments }, actor) {
      const org = useOrgStore();
      const assignee = org.employees.find((e) => e.id === assigneeId);
      if (!assignee) return { error: '被指派人不存在' };
      const item = {
        id: Math.max(0, ...this.items.map((t) => t.id)) + 1,
        title: title.trim(),
        content: (content || '').trim(),
        assignee: assignee.name,
        assigneeId: assignee.id,
        dept: assignee.dept,
        publisher: actor.name,
        publisherId: actor.id,
        start: toShortDate(start),
        due: toShortDate(due),
        startFull: start,
        dueFull: due,
        progress: 0,
        status: '进行中',
        note: (note || '').trim(),
        attachments: attachments || [],
        reports: [],
        lastReportAt: 0,
        createdAt: Date.now(),
        seen: { assigned: false, done: true }, // 指派后进入被指派人的通知中心
      };
      this.items.unshift(item);
      useLogStore().write('task', `${actor.name} 指派任务「${item.title}」给 ${item.assignee}`, actor);
      return { item, persisted: this.persist() };
    },
    /** 上报进度：仅被指派人可上报（非本人接口 403 由服务端保证）；每次上报写入时间线 */
    report(id, progress, note, actor) {
      const t = this.items.find((x) => x.id === id);
      if (!t) return { error: '任务不存在' };
      if (t.assigneeId !== actor.id && t.assignee !== actor.name) return { error: '仅任务被指派人可上报进度' };
      const value = Math.max(0, Math.min(100, Number(progress)));
      const changed = value !== t.progress;
      t.progress = value;
      if (note && note.trim()) t.note = note.trim();
      if (changed) {
        (t.reports ||= []).push({ at: toDateTime(), progress: value, note: note && note.trim() ? note.trim() : '' });
        t.lastReportAt = Date.now();
      }
      t.status = statusNow(t);
      if (t.progress >= 100) {
        if (t.seen) t.seen.done = false; // 通知发布人：任务已完成
        useLogStore().write('task', `${actor.name} 将任务「${t.title}」进度推至 100%，任务完成`, actor);
      } else {
        useLogStore().write('task', `${actor.name} 上报任务「${t.title}」进度 ${t.progress}%`, actor);
      }
      return { item: t, persisted: this.persist() };
    },
    /** 标记通知已读：kind = assigned（我收到的指派）| done（我发布且已完成） */
    markSeen(user, kind, ids) {
      this.items.forEach((t) => {
        if (!t.seen || (ids && !ids.includes(t.id))) return;
        const mine = kind === 'assigned' ? t.assigneeId === user.id : t.publisherId === user.id;
        if (mine) t.seen[kind] = true;
      });
      this.persist();
    },
    reset() {
      this.items = seed();
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        /* ignore */
      }
    },
  },
});
