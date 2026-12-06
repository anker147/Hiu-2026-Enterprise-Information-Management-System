import { defineStore } from 'pinia';
import { employees as seedEmployees, departments as seedDepartments } from '../mock/data';
import { ROLE_LABELS } from '../lib/permissions';
import { toDateInput } from '../lib/format';
import { useLogStore } from './logs';

const STORAGE_KEY = 'eims.org.v1';

export const EMP_STATES = ['在职', '试用期', '离职'];

function seed() {
  return {
    employees: seedEmployees.map((e) => ({ ...e })),
    // planned = 编制数（示例部门带编制，人数不随档案变动）；新建部门的 count 跟随实际在册人数
    departments: seedDepartments.map((d) => ({ ...d, planned: true })),
  };
}

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(v?.employees) && Array.isArray(v?.departments)) return v;
  } catch {
    // 存储不可用时回退示例数据
  }
  return seed();
}

/**
 * 组织与人员（PRD §4.3）：部门 + 员工档案，示例数据为种子，改动保存在当前浏览器。
 * 接 API 后整文件替换为各自接口：GET/POST/PUT /api/v1/departments、/api/v1/employees。
 */
export const useOrgStore = defineStore('org', {
  state: () => ({ ...read() }),
  getters: {
    active: (s) => s.employees.filter((e) => e.state !== '离职'),
    /** 部门名集合 = 部门表 ∪ 员工已有的部门名（如直属管理部），供筛选与表单下拉使用 */
    deptNames: (s) => [...new Set([...s.departments.map((d) => d.name), ...s.employees.map((e) => e.dept)])],
    headcount: (s) => (dept) => s.employees.filter((e) => e.dept === dept && e.state !== '离职').length,
    /** 可登录账号 = 配置了 username 的员工 */
    accounts: (s) => s.employees.filter((e) => e.username),
  },
  actions: {
    persist() {
      // 新建部门（无编制数）的人数跟随实际在册员工
      this.departments.forEach((d) => {
        if (!d.planned) d.count = this.employees.filter((e) => e.dept === d.name && e.state !== '离职').length;
      });
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ employees: this.employees, departments: this.departments }));
        return true;
      } catch {
        return false;
      }
    },
    nextId(list) {
      return Math.max(0, ...list.map((x) => x.id)) + 1;
    },
    /** 新建员工（PRD：姓名 / 登录密码 / 部门 / 角色 / 入职日期；密码只在表单采集，任何列表不展示） */
    addEmployee(data, actor) {
      const id = this.nextId(this.employees);
      const employee = {
        id,
        email: '',
        phone: '',
        accountState: 'enabled',
        history: [{ at: data.hired, text: data.hired === toDateInput() ? '入职（今日办理）' : '入职' }],
        ...data,
      };
      this.employees.push(employee);
      const persisted = this.persist();
      useLogStore().write('org', `${actor.name} 新建员工「${employee.name}」（工号 ${String(id).padStart(4, '0')}）`, actor);
      return { employee, persisted };
    },
    /** 编辑档案；部门 / 岗位 / 角色 / 状态变化自动记入入职记录 */
    updateEmployee(id, patch, actor) {
      const e = this.employees.find((x) => x.id === id);
      if (!e) return { error: '员工不存在' };
      const changes = [];
      if (patch.dept && patch.dept !== e.dept) changes.push(`部门由 ${e.dept} 调整为 ${patch.dept}`);
      if (patch.position && patch.position !== e.position) changes.push(`岗位由 ${e.position} 调整为 ${patch.position}`);
      if (patch.role && patch.role !== e.role) changes.push(`角色由 ${e.roleLabel} 调整为 ${ROLE_LABELS[patch.role]}`);
      const prevState = e.state;
      Object.assign(e, patch);
      if (patch.role) e.roleLabel = ROLE_LABELS[patch.role] || e.roleLabel;
      const log = (text) => (e.history ||= []).push({ at: toDateInput(), text });
      if (changes.length) log(changes.join('，'));
      if (patch.state && patch.state !== prevState) {
        log(patch.state === '离职' ? '办理离职' : patch.state === '试用期' ? '进入试用期' : '转正（在职）');
      }
      if (e.state === '离职') e.accountState = 'disabled';
      const persisted = this.persist();
      useLogStore().write('org', `${actor.name} 编辑员工「${e.name}」档案`, actor);
      return { persisted };
    },
    /** 离职 = 软删除（PRD §4.3），账号随之下线；hr 无此权限（由页面按权限点裁剪） */
    dismiss(id, actor, note = '') {
      const e = this.employees.find((x) => x.id === id);
      if (!e || e.state === '离职') return { error: '员工不存在或已离职' };
      e.state = '离职';
      e.accountState = 'disabled';
      (e.history ||= []).push({ at: toDateInput(), text: note ? `办理离职：${note}` : '办理离职' });
      const persisted = this.persist();
      useLogStore().write('org', `${actor.name} 为「${e.name}」办理离职`, actor);
      return { persisted };
    },
    /** 设置口令摘要（新建员工 / 改密）；明文不进入 store。改密后解除「首次登录须改密」 */
    setPassword(id, passwordHash, actor) {
      const e = this.employees.find((x) => x.id === id);
      if (!e) return { error: '账号不存在' };
      e.passwordHash = passwordHash;
      e.mustChangePwd = false;
      const persisted = this.persist();
      if (actor) useLogStore().write('auth', `${actor.name} 修改密码`, actor);
      return { persisted };
    },
    /** 非安全上下文算不出口令摘要时：只解除「首次登录须改密」，口令保持不变 */
    skipMustChangePwd(id) {
      const e = this.employees.find((x) => x.id === id);
      if (!e) return { error: '账号不存在' };
      e.mustChangePwd = false;
      return { persisted: this.persist() };
    },
    /** 设置头像（PRD §4.11）：前端已压缩为 512×512 JPEG；接 API 后换 POST /api/v1/files（category=avatar），旧头像由服务端吊销并物理删除 */
    setAvatar(id, avatar, actor) {
      const e = this.employees.find((x) => x.id === id);
      if (!e) return { error: '员工不存在' };
      e.avatar = avatar;
      const persisted = this.persist();
      useLogStore().write('system', `${actor.name} ${avatar ? '更换' : '移除'}头像`, actor);
      return { persisted };
    },
    addDepartment(data, actor) {
      const id = this.nextId(this.departments);
      const dept = { id, count: 0, location: '', duty: '', ...data };
      this.departments.push(dept);
      const persisted = this.persist();
      useLogStore().write('org', `${actor.name} 新建部门「${dept.name}」`, actor);
      return { dept, persisted };
    },
    updateDepartment(id, patch, actor) {
      const d = this.departments.find((x) => x.id === id);
      if (!d) return { error: '部门不存在' };
      const oldName = d.name;
      Object.assign(d, patch);
      // 部门改名时同步员工档案中的部门名
      if (patch.name && patch.name !== oldName) {
        this.employees.forEach((e) => { if (e.dept === oldName) e.dept = d.name; });
      }
      const persisted = this.persist();
      useLogStore().write('org', `${actor.name} 编辑部门「${d.name}」`, actor);
      return { persisted };
    },
    /** 删除保护（PRD §4.3）：部门下仍有在职/试用期员工时禁止删除 */
    removeDepartment(id, actor) {
      const d = this.departments.find((x) => x.id === id);
      if (!d) return { error: '部门不存在' };
      const n = this.employees.filter((e) => e.dept === d.name && e.state !== '离职').length;
      if (n || d.count > 0) return { error: `「${d.name}」下仍有 ${n || d.count} 名员工，禁止删除` };
      this.departments = this.departments.filter((x) => x.id !== id);
      const persisted = this.persist();
      useLogStore().write('org', `${actor.name} 删除部门「${d.name}」`, actor);
      return { persisted };
    },
    /** 账号启停 / 角色调整（accounts.manage，仅 admin） */
    setAccount(id, patch, actor) {
      const e = this.employees.find((x) => x.id === id);
      if (!e) return { error: '账号不存在' };
      if (patch.role && patch.role !== e.role) {
        e.role = patch.role;
        e.roleLabel = ROLE_LABELS[patch.role] || e.roleLabel;
        (e.history ||= []).push({ at: toDateInput(), text: `角色调整为 ${e.roleLabel}` });
      }
      if (patch.accountState) e.accountState = patch.accountState;
      const persisted = this.persist();
      useLogStore().write('system', `${actor.name} 变更账号「${e.username || e.name}」权限/状态`, actor);
      return { persisted };
    },
    /** 恢复示例数据（演示用） */
    reset() {
      const s = seed();
      this.employees = s.employees;
      this.departments = s.departments;
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    },
  },
});
