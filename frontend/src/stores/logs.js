import { defineStore } from 'pinia';
import { logs as seedLogs } from '../mock/data';

const STORAGE_KEY = 'eims.logs.v1';
const MAX_ITEMS = 200;

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(v)) return v;
  } catch {
    // 存储不可用或损坏时回退示例数据
  }
  return seedLogs.map((l) => ({ ...l }));
}

/**
 * 操作日志（PRD §4.10 / §8.3）：示例数据 + 本地操作留痕。
 * mock 阶段由各 store 调 write() 写入；接 API 后审计由服务端落库，本 store 仅做只读展示。
 */
export const useLogStore = defineStore('logs', {
  state: () => ({ items: read() }),
  actions: {
    /** 写入一条审计记录；actor 为当前用户，用于推导示例 IP */
    write(domain, text, actor) {
      const id = Math.max(0, ...this.items.map((i) => i.id)) + 1;
      this.items.unshift({
        id,
        domain,
        actor: actor?.name || '',
        text,
        ip: actor ? `192.168.1.${10 + (actor.id % 40)}` : '127.0.0.1',
        at: Date.now(),
        time: '',
      });
      if (this.items.length > MAX_ITEMS) this.items.length = MAX_ITEMS;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.items));
      } catch {
        // 隐私模式等无法持久化的环境下仅保留在内存
      }
    },
    /** 恢复示例数据（系统管理页调用） */
    reset() {
      this.items = seedLogs.map((l) => ({ ...l }));
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
    },
  },
});
