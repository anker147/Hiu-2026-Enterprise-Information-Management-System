import { defineStore } from 'pinia';
import * as api from '../api/endpoints';
import { mapLog } from '../api/dto';
import { can } from '../lib/permissions';
import { scheduleDemoReset } from '../api/resetDemo';

/**
 * 操作日志（PRD §4.10 / §8.3）：只读。
 * 日志由服务端在业务接口内写入（契约不提供写入接口），前端只在日志页拉取展示；
 * `write()` 保留为空实现，避免页面 / 组件里的旧调用报错。
 */
export const useLogStore = defineStore('logs', {
  state: () => ({
    items: [],
    loaded: false,
  }),
  actions: {
    async load() {
      const { useAppStore } = await import('./app');
      const role = useAppStore().user?.role;
      if (!can(role, 'logs.view')) {
        this.items = [];
        this.loaded = true;
        return [];
      }
      const res = await api.logs.list({ page_size: 100 });
      this.items = (res?.items || []).map(mapLog);
      this.loaded = true;
      return this.items;
    },
    /** 审计由服务端落库，前端不再本地留痕 */
    write() {},
    /** 登出 / 换号时清空审计日志（内容按角色裁剪，不能跨账号展示） */
    clear() {
      this.items = [];
      this.loaded = false;
    },
    reset() {
      scheduleDemoReset();
    },
  },
});
