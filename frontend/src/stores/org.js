import { defineStore } from 'pinia';
import * as api from '../api/endpoints';
import { mapEmployee, mapDepartment } from '../api/dto';
import { ROLE_LABELS } from '../lib/permissions';
import { toDateInput } from '../lib/format';
import { useToastStore } from './toast';
import { scheduleDemoReset } from '../api/resetDemo';

export const EMP_STATES = ['在职', '试用期', '离职'];

/** dataURL → Blob（头像上传走 multipart，必须转二进制） */
function dataUrlToBlob(dataUrl) {
  const [head, body] = String(dataUrl).split(',');
  if (!body) return null;
  const mime = /data:([^;]+)/.exec(head)?.[1] || 'image/jpeg';
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** 部门名 → id（页面表单用的是部门名，接口要 dept_id） */
function deptIdOf(name) {
  return useOrgStore().departments.find((d) => d.name === name)?.id ?? null;
}

/**
 * 组织与人员（PRD §4.3）：部门 + 员工档案。
 * 数据来自 GET /departments、GET /employees；写操作为「乐观更新 + 服务端对账」：
 * 页面在 .vue 里同步解构返回值（不可改），所以先按本地结果返回，再由接口结果覆盖或回滚。
 */
export const useOrgStore = defineStore('org', {
  state: () => ({
    employees: [],
    departments: [],
    loaded: false,
    tempSeq: 0,
  }),
  getters: {
    active: (s) => s.employees.filter((e) => e.state !== '离职'),
    /** 部门名集合 = 部门表 ∪ 员工已有的部门名（如直属管理部），供筛选与表单下拉使用 */
    deptNames: (s) => [...new Set([...s.departments.map((d) => d.name), ...s.employees.map((e) => e.dept)])],
    headcount: (s) => (dept) => s.employees.filter((e) => e.dept === dept && e.state !== '离职').length,
    /** 可登录账号 = 配置了 username 的员工 */
    accounts: (s) => s.employees.filter((e) => e.username),
  },
  actions: {
    nextTempId() {
      this.tempSeq += 1;
      return -this.tempSeq;
    },
    /** 拉取部门与员工；无 people.view 的角色（如 dev / teacher）只补一条本人档案，保证个人中心可用 */
    async load() {
      const [depts, emps] = await Promise.allSettled([
        api.org.departments(),
        api.people.list({ page_size: 100 }),
      ]);
      if (depts.status === 'fulfilled') {
        this.departments = (depts.value?.items || []).map(mapDepartment);
      }
      if (emps.status === 'fulfilled') {
        this.employees = (emps.value?.items || []).map(mapEmployee);
      }
      // 员工列表可能因无 people.view 而 403：无论成功与否都要保证本人在列表中
      await this.ensureSelf();
      this.loaded = true;
      return { employees: this.employees, departments: this.departments };
    },
    /** 当前用户不在可见列表中（无 people.view）时，补一条本人档案，保证个人中心可用 */
    async ensureSelf() {
      const { useAppStore } = await import('./app');
      const user = useAppStore().user;
      if (!user) return;
      if (this.employees.some((e) => e.id === user.id)) return;
      // dev / teacher 没有 people.view，列表接口会 403；此时直接取本人详情，
      // 否则只能拿会话里的最小档案 —— 头像、手机号等字段会丢失（曾导致头像空白）。
      try {
        const dto = await api.people.get(user.id);
        if (dto?.id) {
          this.employees.push(mapEmployee(dto));
          return;
        }
      } catch {
        // 详情不可用时退回会话信息，至少保证个人中心有本人
      }
      this.employees.push({
        id: user.id,
        name: user.name,
        role: user.role,
        roleLabel: user.roleLabel || ROLE_LABELS[user.role] || '',
        deptId: null,
        dept: user.deptName || '',
        position: user.position || '',
        state: '在职',
        hired: '',
        username: user.username || '',
        phone: '',
        email: '',
        avatar: user.avatar || '',
        accountState: 'enabled',
        mustChangePwd: !!user.mustChangePwd,
        history: [],
      });
    },
    /** 兼容旧调用（AdminPage 恢复示例数据后会 persist）：数据已由服务端保存，这里无需再做 */
    persist() {
      return true;
    },
    nextId(list) {
      return Math.max(0, ...list.map((x) => x.id)) + 1;
    },

    /** 新建员工（POST /employees）：填了 username 即建账号，password 由服务端 Argon2id 摘要 */
    addEmployee(data, actor) {
      const toast = useToastStore();
      const deptId = deptIdOf(data.dept);
      if (!deptId) {
        toast.error('所选部门不存在，请刷新后重试');
        return { employee: { ...data, id: this.nextTempId() }, persisted: false };
      }
      const employee = {
        id: this.nextTempId(),
        email: '',
        phone: '',
        avatar: '',
        accountState: 'enabled',
        mustChangePwd: !!data.mustChangePwd,
        history: [{ at: data.hired, text: data.hired === toDateInput() ? '入职（今日办理）' : '入职' }],
        ...data,
      };
      this.employees.push(employee);
      const body = {
        name: data.name,
        dept_id: deptId,
        role: data.role,
        hired: data.hired,
        state: data.state || '在职',
        position: data.position || '',
        phone: data.phone || undefined,
        email: data.email || undefined,
        username: data.username || undefined,
        password: data.passwordHash || undefined,
        must_change_pwd: !!data.mustChangePwd,
      };
      api.people.create(body).then(async (dto) => {
        const saved = mapEmployee(dto);
        const i = this.employees.findIndex((e) => e.id === employee.id);
        if (i < 0) return;
        // 先替换临时行：保留本地预览图，避免上传期间头像闪成空白
        this.employees.splice(i, 1, { ...saved, avatar: data.avatar || '' });
        if (data.avatar && String(data.avatar).startsWith('data:')) {
          const avatar = await this.uploadAvatar(saved.id, data.avatar);
          // 必须写回列表里的响应式代理：直接改 splice 前的局部对象不会触发视图更新，
          // 列表会一直停留在本地预览/空白，直到手动刷新
          const live = this.employees.find((e) => e.id === saved.id);
          if (avatar && live) live.avatar = avatar;
        }
      }).catch((err) => {
        this.employees = this.employees.filter((e) => e.id !== employee.id);
        toast.error(err?.message || '新建员工失败');
      });
      return { employee, persisted: true };
    },

    /** 编辑档案（PUT /employees/{id}）：部门 / 岗位 / 角色 / 状态变化的 history 由服务端补写 */
    updateEmployee(id, patch, actor) {
      const toast = useToastStore();
      const e = this.employees.find((x) => x.id === id);
      if (!e) return { error: '员工不存在' };
      const body = {};
      if (patch.name !== undefined) body.name = patch.name;
      if (patch.phone !== undefined) body.phone = patch.phone;
      if (patch.email !== undefined) body.email = patch.email;
      if (patch.position !== undefined) body.position = patch.position;
      if (patch.hired !== undefined) body.hired = patch.hired;
      if (patch.role && patch.role !== e.role) body.role = patch.role;
      if (patch.state && patch.state !== e.state) body.state = patch.state;
      if (patch.dept && patch.dept !== e.dept) {
        const deptId = deptIdOf(patch.dept);
        if (!deptId) {
          toast.error('所选部门不存在，请刷新后重试');
          return { error: '所选部门不存在' };
        }
        body.dept_id = deptId;
      }

      // 头像是否变了必须在乐观更新之前判断：Object.assign 之后 e.avatar 已被 patch 覆盖，
      // 比较结果永远相等，导致上传分支永不执行（改头像保存后毫无变化）
      const avatarChanged = patch.avatar !== undefined && patch.avatar !== e.avatar;

      // 乐观更新：页面会立刻看到新的部门 / 角色 / 状态
      Object.assign(e, patch);
      if (patch.role) e.roleLabel = ROLE_LABELS[patch.role] || e.roleLabel;
      if (patch.state === '离职') e.accountState = 'disabled';

      api.people.update(id, body).then(async (dto) => {
        Object.assign(e, mapEmployee(dto));
        if (avatarChanged) {
          // 服务端 DTO 里的 avatar 还是旧值：上传期间先保留本地预览，成功后换成服务端 URL
          e.avatar = patch.avatar || '';
          const avatar = await this.uploadAvatar(id, patch.avatar);
          if (avatar !== undefined) e.avatar = avatar;
        }
      }).catch((err) => {
        toast.error(err?.message || '保存员工档案失败');
        this.load();
      });
      return { persisted: true };
    },

    /** 离职 = 软删除（PRD §4.3）：账号同步停用并吊销会话 */
    dismiss(id, actor, note = '') {
      const toast = useToastStore();
      const e = this.employees.find((x) => x.id === id);
      if (!e || e.state === '离职') return { error: '员工不存在或已离职' };
      e.state = '离职';
      e.accountState = 'disabled';
      api.people.dismiss(id, note).then((dto) => {
        Object.assign(e, mapEmployee(dto));
      }).catch((err) => {
        toast.error(err?.message || '办理离职失败');
        this.load();
      });
      return { persisted: true };
    },

    /**
     * 修改口令：走 POST /auth/password（服务端吊销全部会话，成功后回登录页）。
     * 返回 Promise，且「首次登录须改密」标记只在接口成功后清除 ——
     * 否则旧密码填错时弹窗会被本地标记提前关掉，等于绕过强制改密。
     */
    setPassword(id, password, actor) {
      return import('./app').then(({ useAppStore }) =>
        useAppStore().changePassword(password, actor),
      );
    },

    /** 本地解除「首次登录须改密」（契约未提供单独接口，仅刷新会话标记） */
    skipMustChangePwd(id) {
      const e = this.employees.find((x) => x.id === id);
      if (e) e.mustChangePwd = false;
      import('./app').then(({ useAppStore }) => {
        const app = useAppStore();
        if (app.user) app.user.mustChangePwd = false;
      });
      return { persisted: true };
    },

    /** 头像上传（PUT /employees/{id}/avatar，multipart）；返回新的头像 URL，移除时返回 '' */
    async uploadAvatar(id, dataUrl) {
      try {
        if (!dataUrl) {
          const res = await api.people.avatar(id, new Blob([], { type: 'image/jpeg' }));
          return res?.avatar || '';
        }
        const blob = dataUrlToBlob(dataUrl);
        const res = await api.people.avatar(id, blob, null);
        return res?.avatar || '';
      } catch (err) {
        useToastStore().error(err?.message || '头像更新失败');
        return undefined;
      }
    },

    /** 更换头像：先乐观显示，接口成功用服务端 URL 覆盖，失败回滚（错误文案由 uploadAvatar 弹出） */
    async setAvatar(id, avatar, actor) {
      const e = this.employees.find((x) => x.id === id);
      if (!e) return { ok: false, error: '员工不存在' };
      const previous = e.avatar;
      e.avatar = avatar || '';
      const url = await this.uploadAvatar(id, avatar);
      if (url === undefined) {
        e.avatar = previous;
        return { ok: false };
      }
      e.avatar = url;
      // 会话对象同步一份：无 people.view 的角色（dev / teacher）列表里只有本人，
      // 让会话缓存也带着头像，刷新瞬间不会闪成默认头像。
      const { useAppStore } = await import('./app');
      const app = useAppStore();
      if (app.user && app.user.id === id) app.user.avatar = url;
      return { ok: true, avatar: url };
    },

    addDepartment(data, actor) {
      const toast = useToastStore();
      const dept = { id: this.nextTempId(), count: 0, location: '', duty: '', leader: '', ...data };
      this.departments.push(dept);
      api.org.createDepartment({
        name: data.name,
        location: data.location || undefined,
        duty: data.duty || undefined,
        leader: data.leader || undefined,
      }).then((dto) => {
        const i = this.departments.findIndex((d) => d.id === dept.id);
        if (i >= 0) this.departments.splice(i, 1, mapDepartment(dto));
      }).catch((err) => {
        this.departments = this.departments.filter((d) => d.id !== dept.id);
        toast.error(err?.message || '新建部门失败');
      });
      return { dept, persisted: true };
    },

    updateDepartment(id, patch, actor) {
      const toast = useToastStore();
      const d = this.departments.find((x) => x.id === id);
      if (!d) return { error: '部门不存在' };
      const oldName = d.name;
      Object.assign(d, patch);
      // 部门改名时本地同步员工档案中的部门名（服务端同样会级联）
      if (patch.name && patch.name !== oldName) {
        this.employees.forEach((e) => { if (e.dept === oldName) e.dept = d.name; });
      }
      api.org.updateDepartment(id, {
        name: d.name,
        location: d.location || undefined,
        duty: d.duty || undefined,
        leader: d.leader || undefined,
      }).then((dto) => {
        Object.assign(d, mapDepartment(dto));
      }).catch((err) => {
        toast.error(err?.message || '保存部门失败');
        this.load();
      });
      return { persisted: true };
    },

    /** 删除保护（PRD §4.3）：部门下仍有在职/试用期员工时禁止删除 */
    removeDepartment(id, actor) {
      const toast = useToastStore();
      const d = this.departments.find((x) => x.id === id);
      if (!d) return { error: '部门不存在' };
      const n = this.employees.filter((e) => e.dept === d.name && e.state !== '离职').length;
      if (n || d.count > 0) return { error: `「${d.name}」下仍有 ${n || d.count} 名员工，禁止删除` };
      api.org.deleteDepartment(id).then(() => {
        this.departments = this.departments.filter((x) => x.id !== id);
      }).catch((err) => {
        toast.error(err?.message || '删除部门失败');
      });
      return { persisted: true };
    },

    /** 账号启停 / 角色调整（accounts.manage，仅 admin） */
    setAccount(id, patch, actor) {
      const toast = useToastStore();
      const e = this.employees.find((x) => x.id === id);
      if (!e) return { error: '账号不存在' };
      const body = {};
      if (patch.role && patch.role !== e.role) body.role = patch.role;
      if (patch.accountState && patch.accountState !== e.accountState) body.account_state = patch.accountState;
      if (!Object.keys(body).length) return { persisted: true };

      if (patch.role) {
        e.role = patch.role;
        e.roleLabel = ROLE_LABELS[patch.role] || e.roleLabel;
      }
      if (patch.accountState) e.accountState = patch.accountState;

      api.people.account(id, body).then((dto) => {
        Object.assign(e, mapEmployee(dto));
      }).catch((err) => {
        toast.error(err?.message || '账号变更失败');
        this.load();
      });
      return { persisted: true };
    },

    /** 登出 / 换号时清空组织与人员缓存（手机号按角色脱敏，不能留给下一个账号） */
    clear() {
      this.employees = [];
      this.departments = [];
      this.loaded = false;
    },

    /** 恢复示例数据（演示用）：由服务端统一重置，多个 store 连续调用只触发一次 */
    reset() {
      scheduleDemoReset();
    },
  },
});
