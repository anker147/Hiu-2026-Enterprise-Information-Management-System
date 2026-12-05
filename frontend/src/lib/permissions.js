/**
 * 角色与权限基线（PRD §3.1 / §3.3）——前端只做展示裁剪，真实鉴权在服务端（fail-closed）。
 * scope 取值：'all' 全局 / 'department' 本部门 / 'self' 仅本人；null 表示无权。
 */
export const ROLES = [
  { key: 'admin', label: '管理员', desc: '全部模块与系统管理' },
  { key: 'gm', label: '总经理', desc: '全局审批、公告发布、任务指派' },
  { key: 'manager', label: '部门经理', desc: '本部门员工、任务与审批' },
  { key: 'hr', label: '人力', desc: '员工档案、考勤概览、资料库整理' },
  { key: 'finance', label: '财务', desc: '全局统计与只读通讯录' },
  { key: 'dev', label: '程序员', desc: '一线视角：个人信息与个人事务' },
  { key: 'teacher', label: '教师', desc: '一线视角：个人信息与个人事务' },
];

export const ROLE_LABELS = Object.fromEntries(ROLES.map((r) => [r.key, r.label]));

const A = 'all';
const D = 'department';
const S = 'self';

/** 权限目录：scope 数组按 admin / gm / manager / hr / finance / dev / teacher 排列（与 PRD 矩阵一致） */
export const PERMISSIONS = [
  { group: '组织', key: 'org.view', label: '组织架构查看', scope: [A, A, D, A, A, A, A] },
  { group: '组织', key: 'org.manage', label: '部门增删改', scope: [A] },
  { group: '人员', key: 'people.view', label: '员工列表', scope: [A, A, D, A, A] },
  { group: '人员', key: 'people.manage', label: '员工档案增改', scope: [A, null, null, A] },
  { group: '人员', key: 'people.dismiss', label: '员工离职办理', scope: [A] },
  { group: '任务', key: 'task.view.all', label: '范围任务查看', scope: [A, A, D] },
  { group: '任务', key: 'task.assign', label: '发布 / 指派任务', scope: [A, A, D] },
  { group: '审批', key: 'approval.review', label: '审批操作', scope: [A, A, D] },
  { group: '公告', key: 'notice.publish', label: '公告发布 / 撤回', scope: [A, A] },
  { group: '资料库', key: 'files.manage', label: '资料库上传 / 删除 / 整理', scope: [A, A, null, A] },
  { group: '考勤', key: 'attendance.overview', label: '签到概览', scope: [A, A, D, A] },
  { group: '统计', key: 'stats.view', label: '范围统计', scope: [A, A, D, A, A, S, S] },
  { group: '系统', key: 'logs.view', label: '操作日志', scope: [A] },
  { group: '系统', key: 'accounts.manage', label: '账号启停 / 角色调整', scope: [A] },
];

/** 全员默认持有、不占矩阵的权限（PRD §3.3） */
export const DEFAULT_FOR_ALL = '本人信息、自己的任务与进度上报、发起申请、查看公告、个人签到、个人统计、资料库浏览与下载';

const ROLE_ORDER = ['admin', 'gm', 'manager', 'hr', 'finance', 'dev', 'teacher'];

export function scopeOf(role, key) {
  const perm = PERMISSIONS.find((p) => p.key === key);
  if (!perm) return null; // 默认拒绝：未登记的权限点一律不放行
  const i = ROLE_ORDER.indexOf(role);
  return i < 0 ? null : perm.scope[i] ?? null;
}

export const can = (role, key) => scopeOf(role, key) !== null;

/** 列表数据范围裁剪：manager 仅本部门（后端按 dept_id 过滤，这里只是展示层同口径） */
export const inDataScope = (user, deptName) =>
  scopeOf(user?.role, 'people.view') !== 'department' || user?.deptName === deptName;

export const STATE_BADGE = { 在职: 'success', 试用期: 'warning', 离职: 'neutral' };
