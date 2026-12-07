import { defineStore } from 'pinia';
import * as api from '../api/endpoints';
import { mapNotice } from '../api/dto';
import { NOTICE_TYPES } from '../mock/data';
import { relativeStamp } from '../lib/format';
import { useToastStore } from './toast';
import { scheduleDemoReset } from '../api/resetDemo';

export { NOTICE_TYPES };

/**
 * 公告通知（PRD §4.6）：发布 / 撤回 / 置顶 / 已读态。
 * 数据来自 GET /notices（未读态由服务端按当前用户计算），写操作乐观更新后与服务端对账。
 */
export const useNoticeStore = defineStore('notices', {
  state: () => ({
    items: [],
    unreadCount: 0,
    loaded: false,
  }),
  getters: {
    /** 置顶优先，其余按发布时间倒序 */
    sorted: (s) => [...s.items].sort(
      (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.at || 0) - (a.at || 0),
    ),
    unread: (s) => (s.unreadCount != null ? s.unreadCount : s.items.filter((n) => n.unread).length),
  },
  actions: {
    async load() {
      const res = await api.notices.list({ page_size: 100 });
      this.items = (res?.items || []).map(mapNotice);
      this.unreadCount = res?.unread_count ?? this.items.filter((n) => n.unread).length;
      this.loaded = true;
      return this.items;
    },
    /** 发布公告（notice.publish：admin / gm）；pinned 置顶 */
    publish({ title, content, type, pinned }, actor) {
      const toast = useToastStore();
      const at = Date.now();
      const item = {
        id: -at,
        title: String(title || '').trim(),
        content: String(content || '').trim(),
        type: NOTICE_TYPES.includes(type) ? type : '通知',
        dept: actor.deptName,
        pinned: !!pinned,
        time: relativeStamp(at),
        at,
        publisher: actor.name,
        unread: false,
      };
      this.items.unshift(item);
      api.notices.create({ title: item.title, content: item.content, type: item.type, pinned: item.pinned })
        .then((dto) => {
          const saved = mapNotice(dto);
          const i = this.items.findIndex((n) => n.id === item.id);
          if (i >= 0) this.items.splice(i, 1, saved);
        })
        .catch((err) => {
          this.items = this.items.filter((n) => n.id !== item.id);
          toast.error(err?.message || '公告发布失败');
        });
      return { item, persisted: true };
    },
    revoke(id, actor) {
      const toast = useToastStore();
      const item = this.items.find((n) => n.id === id);
      if (!item) return { error: '公告不存在' };
      this.items = this.items.filter((n) => n.id !== id);
      if (item.unread) this.unreadCount = Math.max(0, this.unreadCount - 1);
      api.notices.remove(id).catch((err) => {
        toast.error(err?.message || '撤回公告失败');
        this.load().catch(() => {});
      });
      return { item, persisted: true };
    },
    togglePin(id) {
      const item = this.items.find((n) => n.id === id);
      if (!item) return;
      item.pinned = !item.pinned;
      api.notices.pin(id, item.pinned).catch((err) => {
        item.pinned = !item.pinned;
        useToastStore().error(err?.message || '置顶操作失败');
      });
    },
    markRead(id) {
      const item = this.items.find((n) => n.id === id);
      if (!item || !item.unread) return;
      item.unread = false;
      this.unreadCount = Math.max(0, this.unreadCount - 1);
      api.notices.read(id).catch(() => {});
    },
    markAllRead() {
      this.items.forEach((n) => { n.unread = false; });
      this.unreadCount = 0;
      api.notices.readAll().catch(() => {});
    },
    /** 登出 / 换号时清空公告与未读数（已读态由服务端按账号记录，重登会重新拉取） */
    clear() {
      this.items = [];
      this.unreadCount = 0;
      this.loaded = false;
    },
    reset() {
      scheduleDemoReset();
    },
  },
});
