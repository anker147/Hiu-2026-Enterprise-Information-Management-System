/**
 * 恢复示例数据（PRD §4.10 / 系统管理页）：POST /system/reset-demo。
 *
 * AdminPage 会连续调用 8 个 store 的 reset()，这里做一次合并触发：
 * 只在第一个 reset() 时安排一次请求，重置成功后统一重拉各 store 的数据。
 */
import * as api from './endpoints';

let timer = 0;
let running = false;

async function reloadAll() {
  const [{ useOrgStore }, { useTaskStore }, { useApprovalStore }, { useNoticeStore },
    { useAttendanceStore }, { useFileStore }, { useLibraryStore }, { useLogStore }, { useAppStore }] =
    await Promise.all([
      import('../stores/org'), import('../stores/tasks'), import('../stores/approvals'),
      import('../stores/notices'), import('../stores/attendance'), import('../stores/files'),
      import('../stores/library'), import('../stores/logs'), import('../stores/app'),
    ]);

  useAppStore().ready = false;
  await useOrgStore().load();
  await Promise.all([
    useTaskStore().load(),
    useApprovalStore().load(),
    useNoticeStore().load(),
    useFileStore().load(),
    useLibraryStore().load(),
    useAttendanceStore().load(),
    useLogStore().load(),
  ]);
}

export function scheduleDemoReset() {
  if (running) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    running = true;
    try {
      await api.system.resetDemo();
      await reloadAll();
    } catch (err) {
      const { useToastStore } = await import('../stores/toast');
      useToastStore().error(err?.message || '恢复示例数据失败');
    } finally {
      running = false;
    }
  }, 240);
}
