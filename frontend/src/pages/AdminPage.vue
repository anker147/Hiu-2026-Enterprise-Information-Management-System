<script setup>
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import Segmented from '../components/Segmented.vue';
import PaneSwitch from '../components/PaneSwitch.vue';
import AppIcon from '../components/AppIcon.vue';
import MicroSwitch from '../components/MicroSwitch.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import EmptyState from '../components/EmptyState.vue';
import { useToastStore } from '../stores/toast';
import { useAppStore } from '../stores/app';
import { useOrgStore } from '../stores/org';
import { useApprovalStore } from '../stores/approvals';
import { useNoticeStore } from '../stores/notices';
import { useTaskStore } from '../stores/tasks';
import { useLogStore } from '../stores/logs';
import { useLibraryStore } from '../stores/library';
import { useAttendanceStore } from '../stores/attendance';
import { useFileStore } from '../stores/files';
import { ROLES, PERMISSIONS, DEFAULT_FOR_ALL, ROLE_LABELS, scopeOf, STATE_BADGE } from '../lib/permissions';

/**
 * 系统管理（PRD §3.3 / §4.10 + 课程参考 §3.8 / §5）：账号管理（启停 / 角色调整）+ 7 角色权限矩阵。
 * 仅 admin 可达（accounts.manage）；每次变更写入审计日志。
 */
const store = useAppStore();
const org = useOrgStore();
const toast = useToastStore();
const { employees } = storeToRefs(org);

const tab = ref('accounts');
const keyword = ref('');

const AV_COLORS = [
  ['#5B8CFF', '#38BDF8'], ['#8B5CF6', '#6366F1'], ['#2DD4BF', '#38BDF8'],
  ['#F472B6', '#8B5CF6'], ['#60A5FA', '#93C5FD'], ['#22D3EE', '#5EEAD4'],
];
const avatarStyle = (e) => {
  const c = AV_COLORS[e.id % AV_COLORS.length];
  return { '--c1': c[0], '--c2': c[1] };
};

const accounts = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return employees.value.filter((e) => e.username && (!kw || [e.username, e.name, e.dept].some((v) => String(v).toLowerCase().includes(kw))));
});
const roleCount = (key) => employees.value.filter((e) => e.role === key && e.state !== '离职').length;
const isSelf = (e) => e.id === store.user?.id;
const locked = (e) => isSelf(e) || e.state === '离职';

function toggleAccount(e, on) {
  org.setAccount(e.id, { accountState: on ? 'enabled' : 'disabled' }, store.user);
  toast.success(on ? `已启用账号「${e.username}」` : `已停用账号「${e.username}」，其在线会话已吊销`);
}
function changeRole(e, ev) {
  const role = ev.target.value;
  if (role === e.role) return;
  if (isSelf(e) && role !== 'admin') {
    ev.target.value = e.role;
    toast.error('不能降低自己的管理员角色，请由其他管理员操作');
    return;
  }
  org.setAccount(e.id, { role }, store.user);
  toast.success(`已将「${e.name}」的角色调整为 ${ROLE_LABELS[role]}`);
}

/* ── 恢复示例数据：演示过程中增删改的内容全部还原 ── */
const confirmDlg = ref(null);
async function askReset() {
  const ok = await confirmDlg.value.ask({
    title: '恢复示例数据',
    text: '将员工、部门、申请、公告、任务、考勤、资料库、日志与自建文件夹全部恢复为初始示例数据，当前登录与账号密码保持不变。确认恢复？',
    confirmText: '恢复示例数据',
    danger: false,
  });
  if (!ok) return;
  // 恢复后保留当前账号的口令与「须改密」状态：已改过密码的账号不会被再次强制改密
  const current = store.user ? org.employees.find((e) => e.id === store.user.id) : null;
  const cred = current ? { passwordHash: current.passwordHash, mustChangePwd: current.mustChangePwd } : null;
  org.reset();
  if (cred) {
    Object.assign(org.employees.find((e) => e.id === store.user.id) || {}, cred);
    org.persist();
  }
  useAttendanceStore().reset();
  useFileStore().reset();
  useApprovalStore().reset();
  useNoticeStore().reset();
  useTaskStore().reset();
  useLogStore().reset();
  useLibraryStore().reset();
  store.ensureSession();
  toast.success('已恢复全部示例数据');
}

/* ── 权限矩阵展示 ── */
const CELL = {
  all: { text: '全局', cls: 'on' },
  department: { text: '本部门', cls: 'mid' },
  self: { text: '本人', cls: 'self' },
};
const cell = (role, key) => CELL[scopeOf(role, key)] || { text: '—', cls: 'none' };
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">系统管理</h1>
        <p class="page-sub text-tertiary">账号启停与角色调整仅管理员可用 · 变更均写入审计日志 · 示例数据</p>
      </div>
      <div class="head-actions">
        <GlassButton variant="glass" @click="askReset"><AppIcon name="logout" :size="14" /> 恢复示例数据</GlassButton>
      </div>
    </div>

    <Segmented
      v-model="tab"
      :tabs="[
        { key: 'accounts', label: '账号管理', badge: accounts.length },
        { key: 'roles', label: '角色权限', badge: ROLES.length },
      ]"
    />

    <!-- 页签切换：新面板沿行进方向弹入（components/PaneSwitch.vue） -->
    <PaneSwitch :active="tab" :order="['accounts', 'roles']" gap="var(--card-gap)">
      <div :key="tab" class="pane-stack">
      <!-- 账号管理：每个配了登录账号的员工一行 -->
      <template v-if="tab === 'accounts'">
        <div class="filter-bar">
          <input v-model="keyword" class="filter-input" placeholder="搜索账号 / 姓名 / 部门" />
        </div>
        <GlassCard class="table-card" :hoverable="false">
          <table class="g-table">
            <thead>
              <tr><th>账号</th><th>姓名</th><th>部门</th><th>岗位</th><th>角色</th><th>在职状态</th><th>账号启用</th></tr>
            </thead>
            <tbody>
              <tr v-for="e in accounts" :key="e.id" :class="{ off: e.state === '离职' }">
                <td class="num td-strong">{{ e.username }}</td>
                <td>
                  <span class="emp-cell">
                    <span class="avatar-dot" :style="avatarStyle(e)">{{ e.name.slice(0, 1) }}</span>
                    <span class="td-strong">{{ e.name }}</span>
                    <span v-if="isSelf(e)" class="badge accent">本人</span>
                  </span>
                </td>
                <td class="text-secondary">{{ e.dept }}</td>
                <td class="text-secondary">{{ e.position }}</td>
                <td>
                  <select
                    class="glass-input role-select"
                    :value="e.role"
                    :disabled="locked(e)"
                    :aria-label="`调整 ${e.name} 的角色`"
                    @change="changeRole(e, $event)"
                  >
                    <option v-for="r in ROLES" :key="r.key" :value="r.key">{{ r.label }}</option>
                  </select>
                </td>
                <td><span class="badge" :class="STATE_BADGE[e.state]">{{ e.state }}</span></td>
                <td class="switch-cell">
                  <MicroSwitch
                    :model-value="e.accountState !== 'disabled' && e.state !== '离职'"
                    :disabled="locked(e)"
                    :label="`${e.name} 的账号启用状态`"
                    @update:model-value="toggleAccount(e, $event)"
                  />
                  <span class="text-tertiary sw-text">
                    {{ e.state === '离职' ? '随离职停用' : e.accountState === 'disabled' ? '已停用' : '已启用' }}
                  </span>
                </td>
              </tr>
              <tr v-if="!accounts.length">
                <td colspan="7" class="empty-row">
                  <EmptyState compact icon="shield" title="无匹配账号" hint="换个关键词试试" />
                </td>
              </tr>
            </tbody>
          </table>
        </GlassCard>
        <p class="foot-note text-tertiary">
          停用后该账号再次访问即被强制下线；离职员工的账号随离职自动停用。演示账号统一密码 admin123。
        </p>
      </template>

      <!-- 角色权限：7 角色卡片 + 权限基线矩阵 -->
      <template v-else>
        <div class="role-grid">
          <GlassCard v-for="(r, i) in ROLES" :key="r.key" class="role-card" :hoverable="false" :delay="i * 35">
            <div class="role-top">
              <span class="role-mark">{{ r.label.slice(0, 1) }}</span>
              <div class="role-who">
                <h2 class="role-name">{{ r.label }}<span class="num role-key">{{ r.key }}</span></h2>
                <p class="text-tertiary role-desc">{{ r.desc }}</p>
              </div>
              <span class="badge accent num">{{ roleCount(r.key) }} 人</span>
            </div>
          </GlassCard>
        </div>

        <GlassCard class="table-card matrix-card" :hoverable="false">
          <div class="matrix-head">
            <h2 class="card-title">权限基线矩阵（PRD §3.3）</h2>
            <p class="legend text-tertiary">
              <span class="cell-chip on">全局</span>全公司数据 ·
              <span class="cell-chip mid">本部门</span>仅本部门数据 ·
              <span class="cell-chip self">本人</span>仅本人数据 ·
              <span class="cell-chip none">—</span>无权
            </p>
          </div>
          <table class="g-table matrix">
            <thead>
              <tr>
                <th>权限点</th>
                <th v-for="r in ROLES" :key="r.key" class="role-col">{{ r.label }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in PERMISSIONS" :key="p.key">
                <td>
                  <span class="text-tertiary group">{{ p.group }}</span>
                  <span class="td-strong">{{ p.label }}</span>
                  <span class="num perm-key">{{ p.key }}</span>
                </td>
                <td v-for="r in ROLES" :key="r.key" class="cell" :class="cell(r.key, p.key).cls">
                  {{ cell(r.key, p.key).text }}
                </td>
              </tr>
            </tbody>
          </table>
        </GlassCard>
        <p class="foot-note text-tertiary">
          全员默认持有（不占矩阵）：{{ DEFAULT_FOR_ALL }}。基线在 7 天内只读，调整走迁移脚本；真实鉴权由服务端执行（默认拒绝、越权统一 403），前端仅做入口裁剪。
        </p>
      </template>
      </div>
    </PaneSwitch>

    <ConfirmDialog ref="confirmDlg" />
  </div>
</template>

<style scoped>
@import './page.css';
.emp-cell { display: inline-flex; align-items: center; gap: 10px; }
.role-select { width: auto; min-width: 112px; padding: 6px 10px; font-size: var(--fs-13); }
.role-select:disabled { opacity: 0.55; cursor: not-allowed; }
.switch-cell { display: flex; align-items: center; gap: 10px; white-space: nowrap; }
.sw-text { font-size: var(--fs-12); }
tr.off td { opacity: 0.6; }
.foot-note { margin: 0; font-size: var(--fs-12); line-height: 1.7; }
.empty-row { text-align: center; padding: 32px 0 !important; }
.card-title { margin: 0; font-size: var(--fs-16); font-weight: 600; }

.role-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: var(--card-gap);
}
.role-card { padding: 16px 18px !important; }
.role-top { display: flex; align-items: flex-start; gap: 12px; }
.role-mark {
  flex: none;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 11px;
  background: rgba(var(--accent-rgb), 0.16);
  border: 1px solid rgba(var(--accent-rgb), 0.3);
  color: var(--accent-to);
  font-weight: 700;
}
.role-who { flex: 1; min-width: 0; }
.role-name { display: flex; align-items: baseline; gap: 8px; margin: 0; font-size: var(--fs-14); font-weight: 600; }
.role-key { font-size: var(--fs-12); color: var(--text-tertiary); font-weight: 400; }
.role-desc { margin: 4px 0 0; font-size: var(--fs-12); line-height: 1.6; }

.matrix-card { padding: var(--sp-4) var(--sp-5) var(--sp-5) !important; }
.matrix-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--sp-4);
  flex-wrap: wrap;
  margin-bottom: var(--sp-3);
}
.legend { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 0; font-size: var(--fs-12); }
.cell-chip {
  padding: 1px 8px;
  border-radius: var(--radius-tag);
  font-weight: 500;
}
.cell-chip.on { background: rgba(52, 211, 153, 0.15); color: var(--success); }
.cell-chip.mid { background: rgba(var(--accent-rgb), 0.16); color: var(--accent-to); }
.cell-chip.self { background: rgba(251, 191, 36, 0.14); color: var(--warning); }
.cell-chip.none { background: rgba(255, 255, 255, 0.06); color: var(--text-tertiary); }
.matrix th.role-col { text-align: center; }
.matrix .group { margin-right: 8px; font-size: var(--fs-12); }
.perm-key { margin-left: 8px; font-size: var(--fs-12); color: var(--text-tertiary); }
.matrix .cell { text-align: center; font-size: var(--fs-13); font-weight: 500; }
.matrix .cell.on { color: var(--success); background: rgba(52, 211, 153, 0.07); }
.matrix .cell.mid { color: var(--accent-to); background: rgba(var(--accent-rgb), 0.07); }
.matrix .cell.self { color: var(--warning); background: rgba(251, 191, 36, 0.06); }
.matrix .cell.none { color: var(--text-tertiary); font-weight: 400; }
</style>
