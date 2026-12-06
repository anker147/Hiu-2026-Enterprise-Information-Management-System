<script setup>
import { ref, computed } from 'vue';
import { useRoute } from 'vue-router';
import { storeToRefs } from 'pinia';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import Segmented from '../components/Segmented.vue';
import AppIcon from '../components/AppIcon.vue';
import AppPager from '../components/AppPager.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import EmployeeDialog from '../components/EmployeeDialog.vue';
import EmployeeDrawer from '../components/EmployeeDrawer.vue';
import EmptyState from '../components/EmptyState.vue';
import UserAvatar from '../components/UserAvatar.vue';
import { useToastStore } from '../stores/toast';
import { useAppStore } from '../stores/app';
import { useOrgStore, EMP_STATES } from '../stores/org';
import { can, scopeOf, STATE_BADGE, ROLE_LABELS } from '../lib/permissions';
import { maskPhone } from '../lib/format';
import { downloadCsv } from '../lib/csv';
import { usePagination } from '../lib/pagination';

/**
 * 员工管理（PRD §4.3）：工号 / 姓名 / 部门 / 岗位 / 手机号（默认脱敏）/ 入职日期 / 状态 / 操作。
 * 列表：关键字搜索（姓名 / 编号 / 手机号 / 岗位）、部门与职务筛选、每页 10 条、导出 CSV（PRD §4.12）。
 * 查看 = 详情抽屉；编辑 / 离职按权限点裁剪（people.manage：admin、hr；people.dismiss：仅 admin）；
 * 部门经理只能看本部门。真实鉴权在服务端，这里只是展示裁剪。
 */
const route = useRoute();
const toast = useToastStore();
const store = useAppStore();
const org = useOrgStore();
const { employees } = storeToRefs(org);

const role = computed(() => store.user?.role);
const canEdit = computed(() => can(role.value, 'people.manage'));
const canDismiss = computed(() => can(role.value, 'people.dismiss'));
/** scope = department 的角色只看本部门 */
const ownDeptOnly = computed(() => scopeOf(role.value, 'people.view') === 'department');

/** 全局搜索跳转（/people?q=关键字）带入初始关键字；页面按 fullPath 挂载，查询串变化会重新进入 */
const keyword = ref(String(route.query.q || ''));
const deptFilter = ref('all');
const roleFilter = ref('all');
const stateFilter = ref('all');
const showPhone = ref(false);
const PAGE_SIZE = 10;

const empNo = (e) => String(e.id).padStart(4, '0');

const scoped = computed(() =>
  ownDeptOnly.value ? employees.value.filter((e) => e.dept === store.user.deptName) : employees.value,
);
const deptNames = computed(() => ['all', ...new Set(scoped.value.map((e) => e.dept))]);
/** 职务筛选项只列范围内出现过的角色 */
const roleNames = computed(() => [...new Set(scoped.value.map((e) => e.role))]);
const activeCount = computed(() => scoped.value.filter((e) => e.state !== '离职').length);
const trialCount = computed(() => scoped.value.filter((e) => e.state === '试用期').length);

const filtered = computed(() =>
  scoped.value.filter((e) => {
    const kw = keyword.value.trim().toLowerCase();
    const hay = [e.name, empNo(e), e.phone, e.position, e.username].map((v) => String(v || '').toLowerCase());
    if (kw && !hay.some((v) => v.includes(kw))) return false;
    if (deptFilter.value !== 'all' && e.dept !== deptFilter.value) return false;
    if (roleFilter.value !== 'all' && e.role !== roleFilter.value) return false;
    if (stateFilter.value !== 'all' && e.state !== stateFilter.value) return false;
    return true;
  }),
);
const { page, pageList, total, totalPages, items: paged } = usePagination(filtered, PAGE_SIZE, [keyword, deptFilter, roleFilter, stateFilter]);

const empDialog = ref(null);
const confirmDlg = ref(null);
const drawer = ref(null);

async function addEmployee() {
  const data = await empDialog.value.open();
  if (!data) return;
  const { employee, persisted } = org.addEmployee(data, store.user);
  toast.success(
    persisted
      ? `已创建「${employee.name}」，可用账号 ${employee.username} 登录`
      : `已创建「${employee.name}」，但浏览器无法保存，刷新后会丢失`,
  );
}
async function editEmployee(e) {
  const data = await empDialog.value.open(e);
  if (!data) return;
  const { error, persisted } = org.updateEmployee(e.id, data, store.user);
  if (error) toast.error(error);
  else toast.success(persisted ? `已保存「${e.name}」的档案` : `已保存，但浏览器无法持久化`);
}
/** 离职 = 软删除，二次确认（PRD §4.3 验收） */
async function dismiss(e) {
  const ok = await confirmDlg.value.ask({
    title: '办理离职',
    text: `确认将「${e.name}」办理离职？离职后账号立即停用并退出全部任务显示，档案保留可查。`,
    confirmText: '确认离职',
  });
  if (!ok) return;
  org.dismiss(e.id, store.user);
  toast.success(`已为「${e.name}」办理离职`);
}
/** 导出当前筛选结果（PRD §4.12）；不含密码字段，手机号跟随列表的脱敏开关 */
function exportCsv() {
  downloadCsv('员工列表', filtered.value, [
    { key: 'id', title: '工号', value: empNo },
    { key: 'name', title: '姓名' },
    { key: 'dept', title: '部门' },
    { key: 'position', title: '岗位' },
    { key: 'roleLabel', title: '职务' },
    { key: 'phone', title: '手机号', value: (e) => (showPhone.value ? e.phone || '' : maskPhone(e.phone)) },
    { key: 'hired', title: '入职日期' },
    { key: 'state', title: '状态' },
  ]);
  toast.success(`已导出 ${filtered.value.length} 条员工记录`);
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">员工管理</h1>
        <p class="page-sub text-tertiary">
          在册 {{ activeCount }} 人<template v-if="trialCount"> · 试用期 {{ trialCount }} 人</template>
          <template v-if="ownDeptOnly"> · 仅本部门（{{ store.user.deptName }}）</template>
        </p>
      </div>
      <div class="head-actions">
        <GlassButton variant="glass" :disabled="!filtered.length" @click="exportCsv">
          <AppIcon name="download" :size="14" /> 导出 CSV
        </GlassButton>
        <GlassButton variant="glass" :aria-label="showPhone ? '手机号脱敏显示' : '显示完整手机号'" @click="showPhone = !showPhone">
          <AppIcon :name="showPhone ? 'eyeOff' : 'eye'" :size="14" /> {{ showPhone ? '脱敏显示' : '显示完整号码' }}
        </GlassButton>
        <GlassButton v-if="canEdit" variant="primary" @click="addEmployee">
          <AppIcon name="plus" :size="14" /> 新建员工
        </GlassButton>
      </div>
    </div>

    <div class="filter-bar">
      <input v-model="keyword" type="search" class="filter-input" placeholder="搜索姓名 / 工号 / 手机号 / 岗位" aria-label="搜索员工" />
      <Segmented
        v-model="deptFilter"
        :tabs="deptNames.map((d) => ({ key: d, label: d === 'all' ? '全部部门' : d }))"
      />
      <select v-model="roleFilter" class="glass-input filter-select" aria-label="按职务筛选">
        <option value="all">全部职务</option>
        <option v-for="r in roleNames" :key="r" :value="r">{{ ROLE_LABELS[r] || r }}</option>
      </select>
      <Segmented
        v-model="stateFilter"
        :tabs="[{ key: 'all', label: '全部状态' }, ...EMP_STATES.map((s) => ({ key: s, label: s }))]"
      />
    </div>

    <GlassCard v-pane-flash="deptFilter + '|' + stateFilter + '|' + roleFilter + '|' + page" class="table-card" :hoverable="false">
      <table class="g-table">
        <thead>
          <tr>
            <th>工号</th><th>姓名</th><th>部门</th><th>岗位</th><th>手机号</th><th>入职日期</th><th>状态</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="e in paged" :key="e.id" :class="{ off: e.state === '离职' }">
            <td class="num text-secondary">{{ empNo(e) }}</td>
            <td>
              <button type="button" class="emp-cell emp-link" @click="drawer.open(e)">
                <UserAvatar :src="e.avatar" :name="e.name" :size="28" />
                <span class="td-strong">{{ e.name }}</span>
              </button>
            </td>
            <td class="text-secondary">{{ e.dept }}</td>
            <td>{{ e.position }} <span class="text-tertiary">/ {{ e.roleLabel }}</span></td>
            <td class="num text-secondary">{{ showPhone ? e.phone || '—' : maskPhone(e.phone) }}</td>
            <td class="num text-secondary">{{ e.hired }}</td>
            <td><span class="badge" :class="STATE_BADGE[e.state]">{{ e.state }}</span></td>
            <td class="td-ops">
              <button class="op-btn" aria-label="查看详情" title="查看详情" @click="drawer.open(e)"><AppIcon name="eye" :size="13" /></button>
              <button v-if="canEdit" class="op-btn" aria-label="编辑" title="编辑" @click="editEmployee(e)"><AppIcon name="edit" :size="13" /></button>
              <button
                v-if="canDismiss && e.state !== '离职'"
                class="op-btn danger"
                aria-label="办理离职"
                title="办理离职"
                @click="dismiss(e)"
              ><AppIcon name="trash" :size="13" /></button>
            </td>
          </tr>
          <tr v-if="!paged.length">
            <td colspan="8" class="empty-row">
              <EmptyState compact icon="users" title="无匹配员工" hint="换个关键词，或把部门 / 职务 / 状态筛选切回「全部」" />
            </td>
          </tr>
        </tbody>
      </table>
      <AppPager v-model:page="page" :page-list="pageList" :total="total" :total-pages="totalPages" :page-size="PAGE_SIZE" />
    </GlassCard>

    <EmployeeDialog ref="empDialog" />
    <ConfirmDialog ref="confirmDlg" />
    <EmployeeDrawer ref="drawer" :can-edit="canEdit" @edit="editEmployee" />
  </div>
</template>

<style scoped>
@import './page.css';
.emp-cell { display: inline-flex; align-items: center; gap: 10px; }
.emp-link {
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  font-family: inherit;
  cursor: pointer;
}
.emp-link:hover .td-strong { color: var(--accent-to); }
tr.off td { opacity: 0.6; }
.td-ops .op-btn.danger:hover { color: var(--danger); border-color: rgba(248, 113, 113, 0.4); background: rgba(248, 113, 113, 0.1); }
.empty-row { text-align: center; padding: 32px 0 !important; }
</style>
