import { createRouter, createWebHashHistory } from 'vue-router';
import { useAppStore } from '../stores/app';

/**
 * 路由表（PRD §6.8 页面清单 12 页）
 * - 登录页 layout:'blank'（无 Dock/顶栏）
 * - 其余页面先统一用 PlaceholderPage 占位，D2 起逐模块替换为真实页面
 */
export const NAV_ITEMS = [
  { path: '/', title: '工作台', icon: 'home' },
  { path: '/org', title: '组织', icon: 'building' },
  { path: '/people', title: '人员', icon: 'users' },
  { path: '/tasks', title: '任务', icon: 'tasks' },
  { path: '/approvals', title: '审批', icon: 'approvals' },
  { path: '/notices', title: '公告', icon: 'notice' },
  { path: '/attendance', title: '考勤', icon: 'clock' },
  { path: '/stats', title: '统计', icon: 'stats' },
  { path: '/files', title: '资料库', icon: 'folder' },
  { path: '/logs', title: '日志', icon: 'logs', adminOnly: true },
  { path: '/me', title: '个人中心', icon: 'user' },
];

const PlaceholderPage = () => import('../pages/PlaceholderPage.vue');

/** 全站页面组件（v0.2：示例数据版，替换原占位页） */
const PAGES = {
  org: () => import('../pages/OrgPage.vue'),
  people: () => import('../pages/PeoplePage.vue'),
  tasks: () => import('../pages/TasksPage.vue'),
  approvals: () => import('../pages/ApprovalsPage.vue'),
  notices: () => import('../pages/NoticesPage.vue'),
  attendance: () => import('../pages/AttendancePage.vue'),
  stats: () => import('../pages/StatsPage.vue'),
  files: () => import('../pages/FilesPage.vue'),
  logs: () => import('../pages/LogsPage.vue'),
  me: () => import('../pages/MePage.vue'),
};

const routes = [
  {
    path: '/login',
    name: 'login',
    component: () => import('../pages/LoginPage.vue'),
    meta: { layout: 'blank', title: '登录' },
  },
  {
    path: '/',
    name: 'dashboard',
    component: () => import('../pages/DashboardPage.vue'),
    meta: { title: '工作台', icon: 'home' },
  },
  ...NAV_ITEMS.filter((n) => n.path !== '/').map((n) => ({
    path: n.path,
    name: n.path.slice(1),
    component: PAGES[n.path.slice(1)] || PlaceholderPage,
    meta: { title: n.title, icon: n.icon, adminOnly: n.adminOnly, placeholder: false },
  })),
  // 临时预览页（关联星系 / 力导向布局对比用，不挂导航）
  {
    path: '/galaxy',
    name: 'galaxy',
    component: () => import('../pages/GalaxyPreviewPage.vue'),
    meta: { title: '关联星系' },
  },
  // 临时预览页（力导向布局对比用，不挂导航）
  {
    path: '/layout-preview',
    name: 'layout-preview',
    component: () => import('../pages/LayoutPreviewPage.vue'),
    meta: { title: '布局预览' },
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
];

const router = createRouter({
  history: createWebHashHistory(),
  routes,
});

// 会话守卫（PRD §4.1）：未登录跳登录页；mock 阶段用 store 判断，接 API 后换 401 拦截
router.beforeEach((to) => {
  const store = useAppStore();
  if (to.name !== 'login' && !store.isLoggedIn) return { name: 'login' };
  if (to.name === 'login' && store.isLoggedIn) return { name: 'dashboard' };
  // admin-only 入口对非 admin 隐藏（真实鉴权在服务端，前端仅展示裁剪，PRD §3.2）
  if (to.meta?.adminOnly && store.user?.role !== 'admin') return { name: 'dashboard' };
  return true;
});

export default router;
