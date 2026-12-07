/**
 * 会话切换清理：登出 / 会话失效 / 换号登录时，把上一任账号的内存数据全部丢弃。
 *
 * 为什么需要这一层：SPA 内切换账号不会刷新页面，而各 store 是 Pinia 单例、只增不减。
 * 只要有一个 store 用「已加载」标记做提前返回（考勤的 loadedMonths 就是），
 * 新账号就会直接读到旧账号的数据 —— 曾表现为「新账号一登录就显示管理员 16:24 的签到」。
 *
 * 各 store 的 clear() 只清内存与本地已读标记；偏好（prefs.all）按员工 id 分键存储，不受影响。
 */
import { useOrgStore } from '../stores/org';
import { useTaskStore } from '../stores/tasks';
import { useApprovalStore } from '../stores/approvals';
import { useNoticeStore } from '../stores/notices';
import { useAttendanceStore } from '../stores/attendance';
import { useFileStore } from '../stores/files';
import { useLibraryStore } from '../stores/library';
import { useLogStore } from '../stores/logs';
import { invalidateAll } from './bootstrap';

/** 同步执行，避免与紧随其后的 bootstrap 加载竞态 */
export function resetSessionData() {
  [
    useOrgStore(),
    useTaskStore(),
    useApprovalStore(),
    useNoticeStore(),
    useAttendanceStore(),
    useFileStore(),
    useLibraryStore(),
    useLogStore(),
  ].forEach((store) => {
    if (typeof store.clear === 'function') store.clear();
  });
  // 让路由守卫下次重新执行完整装载
  invalidateAll();
}
