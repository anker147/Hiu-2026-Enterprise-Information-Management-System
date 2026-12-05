import { defineStore } from 'pinia';
import { notices as seedNotices, NOTICE_TYPES } from '../mock/data';
import { relativeStamp } from '../lib/format';
import { useLogStore } from './logs';

const STORAGE_KEY = 'eims.notices.v1';

export { NOTICE_TYPES };

function seed() {
  return seedNotices.map((n) => ({ ...n, at: null }));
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

/** 公告通知（PRD §4.6）：发布 / 撤回 / 置顶 / 已读态，示例数据 + 本地保存 */
export const useNoticeStore = defineStore('notices', {
  state: () => ({ items: read() }),
  getters: {
    /** 置顶优先，其余按发布时间倒序（新发布的带时间戳 at，恒晚于示例数据；示例数据 id 越小越新） */
    sorted: (s) => {
      const rank = (n) => n.at ?? -n.id;
      return [...s.items].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || rank(b) - rank(a));
    },
    unread: (s) => s.items.filter((n) => n.unread).length,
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
    /** 发布公告（notice.publish：admin / gm）；pinned 置顶 */
    publish({ title, content, type, pinned }, actor) {
      const item = {
        id: Math.max(0, ...this.items.map((n) => n.id)) + 1,
        title: title.trim(),
        content: content.trim(),
        type: NOTICE_TYPES.includes(type) ? type : '通知',
        dept: actor.deptName,
        pinned: !!pinned,
        time: relativeStamp(Date.now()),
        at: Date.now(),
        publisher: actor.name,
        unread: false,
      };
      this.items.unshift(item);
      useLogStore().write('system', `${actor.name} 发布${item.type}「${item.title}」`, actor);
      return { item, persisted: this.persist() };
    },
    revoke(id, actor) {
      const item = this.items.find((n) => n.id === id);
      if (!item) return { error: '公告不存在' };
      this.items = this.items.filter((n) => n.id !== id);
      useLogStore().write('system', `${actor.name} 撤回${item.type}「${item.title}」`, actor);
      return { item, persisted: this.persist() };
    },
    togglePin(id) {
      const item = this.items.find((n) => n.id === id);
      if (item) item.pinned = !item.pinned;
      this.persist();
    },
    markRead(id) {
      const item = this.items.find((n) => n.id === id);
      if (item) item.unread = false;
      this.persist();
    },
    markAllRead() {
      this.items.forEach((n) => { n.unread = false; });
      this.persist();
    },
    reset() {
      this.items = seed();
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    },
  },
});
