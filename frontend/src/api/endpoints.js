/**
 * 接口清单（与 docs/openapi.yaml 一一对应）。
 * 只做「路径 + 请求体」的拼装，不做数据转换；转换在 dto.js。
 */
import { get, post, put, patch, del, upload } from './client';

/* ── 认证 ── */
export const auth = {
  login: (username, password, remember) => post('/auth/login', { username, password, remember }, { silent: true }),
  logout: () => post('/auth/logout', undefined, { silent: true }),
  me: () => get('/auth/me', null, { silent: true }),
  changePassword: (oldPassword, newPassword) =>
    post('/auth/password', { old_password: oldPassword, new_password: newPassword }, { silent: true }),
};

/* ── 个人偏好 ── */
export const prefs = {
  get: () => get('/users/me/preferences'),
  save: (body) => put('/users/me/preferences', body),
};

/* ── 工作台 ── */
export const dashboard = {
  summary: () => get('/dashboard/summary'),
};

/* ── 组织 ── */
export const org = {
  departments: () => get('/departments'),
  createDepartment: (body) => post('/departments', body),
  updateDepartment: (id, body) => put(`/departments/${id}`, body),
  deleteDepartment: (id) => del(`/departments/${id}`),
};

/* ── 人员 ── */
export const people = {
  list: (query) => get('/employees', query),
  get: (id) => get(`/employees/${id}`),
  create: (body) => post('/employees', body),
  update: (id, body) => put(`/employees/${id}`, body),
  dismiss: (id, note) => post(`/employees/${id}/dismiss`, note ? { note } : {}),
  account: (id, body) => patch(`/employees/${id}/account`, body),
  avatar: (id, file, onProgress) => {
    const form = new FormData();
    form.append('file', file, file?.name || 'avatar.jpg');
    // 契约：PUT /employees/{id}/avatar（不是 POST，方法错了会 405）
    return upload(`/employees/${id}/avatar`, form, { method: 'PUT', onProgress });
  },
};

/* ── 审批 ── */
export const applications = {
  list: (query) => get('/applications', query),
  create: (body) => post('/applications', body),
  update: (id, body) => put(`/applications/${id}`, body),
  remove: (id) => del(`/applications/${id}`),
  submit: (id) => post(`/applications/${id}/submit`),
  withdraw: (id) => post(`/applications/${id}/withdraw`),
  decide: (id, pass, comment) => post(`/applications/${id}/decision`, { pass, comment }),
};

/* ── 任务 ── */
export const tasks = {
  list: (query) => get('/tasks', query),
  get: (id) => get(`/tasks/${id}`),
  create: (body) => post('/tasks', body),
  report: (id, progress, note) => post(`/tasks/${id}/reports`, { progress, note }),
};

/* ── 公告 / 通知 ── */
export const notices = {
  list: (query) => get('/notices', query),
  create: (body) => post('/notices', body),
  remove: (id) => del(`/notices/${id}`),
  pin: (id, pinned) => patch(`/notices/${id}/pin`, { pinned }),
  read: (id) => post(`/notices/${id}/read`),
  readAll: () => post('/notices/read-all'),
};

export const notifications = {
  list: (query) => get('/notifications', query),
};

/* ── 考勤 ── */
export const attendance = {
  mine: (month) => get('/attendance/mine', { month }),
  checkIn: () => post('/attendance/check-in', {}),
  overview: (query) => get('/attendance/overview', query),
};

/* ── 统计（页面目前由 store 现算，接口保留给后续聚合改造） ── */
export const stats = {
  attendance: (query) => get('/stats/attendance', query),
  departments: () => get('/stats/departments'),
  abnormal: (query) => get('/stats/attendance-abnormal', query),
  tasks: (query) => get('/stats/tasks', query),
  applications: (query) => get('/stats/applications', query),
  monthly: (query) => get('/stats/monthly', query),
};

/* ── 资料库 ── */
export const files = {
  list: (query) => get('/files', query),
  summary: () => get('/files/summary'),
  graph: () => get('/files/graph'),
  remove: (id) => del(`/files/${id}`),
  rawUrl: (id) => `/api/v1/files/${id}/raw`,
  upload: (file, cat, onProgress) => {
    const form = new FormData();
    form.append('file', file);
    form.append('category', cat);
    return upload('/files', form, onProgress);
  },
};

export const folders = {
  create: (name) => post('/folders', { name }),
};

/* ── 审计 / 搜索 / 运维 ── */
export const logs = {
  list: (query) => get('/logs', query),
};

export const search = {
  query: (q) => get('/search', { q }),
};

export const system = {
  resetDemo: () => post('/system/reset-demo'),
};
