/**
 * 启动编排：会话探测 → 各 store 首次数据加载。
 *
 * 路由守卫在每次进入前调用 `bootstrap()`：
 * - 首次：GET /auth/me 与服务端对账，然后并行拉取全站数据（部门/员工/任务/申请/公告/考勤/资料/日志/偏好）
 * - 之后：直接返回缓存结果，只有登录态变化（登出 / 会话失效 / 重新登录）才会重拉
 */
import { onUnauthorized } from './client';

let booting = null;
let dataReady = false;

/** 会话失效（401）时统一清理，避免每个页面各自处理 */
async function installUnauthorizedHandler() {
  const { useAppStore } = await import('../stores/app');
  onUnauthorized(() => useAppStore().onSessionExpired());
}

async function loadData() {
  const [{ useOrgStore }, { useTaskStore }, { useApprovalStore }, { useNoticeStore },
    { useAttendanceStore }, { useFileStore }, { useLibraryStore }, { useLogStore }, { usePrefsStore }] =
    await Promise.all([
      import('../stores/org'), import('../stores/tasks'), import('../stores/approvals'),
      import('../stores/notices'), import('../stores/attendance'), import('../stores/files'),
      import('../stores/library'), import('../stores/logs'), import('../stores/prefs'),
    ]);

  // 组织先行：任务范围、考勤名册、审批部门名都依赖员工档案
  await useOrgStore().load();

  const results = await Promise.allSettled([
    usePrefsStore().load(),
    useTaskStore().load(),
    useApprovalStore().load(),
    useNoticeStore().load(),
    useFileStore().load(),
    useLibraryStore().load(),
    useAttendanceStore().load(),
    useLogStore().load(),
  ]);
  // 单个模块失败不应挡住整站：错误已经在各自 store 里提示过
  return results.every((r) => r.status === 'fulfilled');
}

/** 登录态变化后强制下次重新拉数据 */
export function invalidateAll() {
  dataReady = false;
}

export async function bootstrap() {
  if (booting) return booting;

  booting = (async () => {
    const { useAppStore } = await import('../stores/app');
    const app = useAppStore();
    // 已登录且数据已就绪：守卫不再阻塞
    if (dataReady && app.ready && app.isLoggedIn) return true;

    await installUnauthorizedHandler();
    const ok = await app.restore();
    if (!ok) {
      dataReady = false;
      return false;
    }
    await loadData();
    dataReady = true;
    return true;
  })();

  try {
    return await booting;
  } finally {
    booting = null;
  }
}
