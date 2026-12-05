import { defineStore } from 'pinia';
import { tasks as seedTasks } from '../mock/data';
import { toShortDate } from '../lib/format';
import { useLogStore } from './logs';
import { useOrgStore } from './org';

const STORAGE_KEY = 'eims.tasks.v1';

function seed() {
  // 示例任务只有 MM-DD，补全年份用于日期比较；start / due 保持短日期供列表直接展示
  return seedTasks.map((t) => ({ ...t, startFull: `2026-${t.start}`, dueFull: `2026-${t.due}`, note: '' }));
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

/**
 * 任务中心（PRD §4.4）：发布 / 指派 + 进度上报；状态 进行中 → 已完成（进度到 100%），已逾期为派生展示。
 * 接 API 后替换为 /api/v1/tasks 系列。
 */
export const useTaskStore = defineStore('tasks', {
  state: () => ({ items: read() }),
  getters: {
    mine: (s) => (name) => s.items.filter((t) => t.assignee === name),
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
    publish({ title, assigneeId, start, due, note }, actor) {
      const org = useOrgStore();
      const assignee = org.employees.find((e) => e.id === assigneeId);
      if (!assignee) return { error: '被指派人不存在' };
      const item = {
        id: Math.max(0, ...this.items.map((t) => t.id)) + 1,
        title: title.trim(),
        assignee: assignee.name,
        dept: assignee.dept,
        publisher: actor.name,
        start: toShortDate(start),
        due: toShortDate(due),
        startFull: start,
        dueFull: due,
        progress: 0,
        status: '进行中',
        note: (note || '').trim(),
        createdAt: Date.now(),
      };
      this.items.unshift(item);
      useLogStore().write('task', `${actor.name} 指派任务「${item.title}」给 ${item.assignee}`, actor);
      return { item, persisted: this.persist() };
    },
    /** 上报进度：仅被指派人可上报（非本人接口 403 由服务端保证） */
    report(id, progress, note, actor) {
      const t = this.items.find((x) => x.id === id);
      if (!t) return { error: '任务不存在' };
      if (t.assignee !== actor.name) return { error: '仅任务被指派人可上报进度' };
      t.progress = Math.max(0, Math.min(100, Number(progress)));
      if (t.progress >= 100) {
        t.progress = 100;
        t.status = '已完成';
      }
      if (note) t.note = note.trim();
      t.lastReportAt = Date.now();
      useLogStore().write('task', `${actor.name} 上报任务「${t.title}」进度 ${t.progress}%`, actor);
      return { item: t, persisted: this.persist() };
    },
    reset() {
      this.items = seed();
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    },
  },
});
