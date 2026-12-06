<script setup>
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import GlassCard from '../components/GlassCard.vue';
import PaneSwitch from '../components/PaneSwitch.vue';
import GlassButton from '../components/GlassButton.vue';
import AppIcon from '../components/AppIcon.vue';
import DeptDialog from '../components/DeptDialog.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { useToastStore } from '../stores/toast';
import { useAppStore } from '../stores/app';
import { useOrgStore } from '../stores/org';
import { can } from '../lib/permissions';

/** 组织管理（PRD §4.3）——示例数据 + 本地保存；部门增删改按 org.manage 权限点裁剪（仅 admin） */
const toast = useToastStore();
const store = useAppStore();
const org = useOrgStore();
const { departments: list, employees } = storeToRefs(org);

const view = ref('cards'); // cards | table | tree
const canManage = computed(() => can(store.user?.role, 'org.manage'));
const totalEmp = computed(() => employees.value.filter((e) => e.state !== '离职').length);

/** 默认选中第一个部门，打开页面即展示其详情；卡片与表格共用同一选中状态 */
const selectedId = ref(list.value[0]?.id ?? null);
const currentDept = computed(() => list.value.find((d) => d.id === selectedId.value) ?? list.value[0] ?? null);
const deptEmployees = computed(() =>
  currentDept.value ? employees.value.filter((e) => e.dept === currentDept.value.name) : []
);

const leaderCount = (d) => employees.value.filter((e) => e.dept === d.name && e.state === '在职').length;

const headerCount = computed(() => `${list.value.length} 个部门 · 在册 ${totalEmp.value} 人`);

function selectDept(d) {
  selectedId.value = d.id;
}

/* ── 部门新建 / 编辑 / 删除（表单见 DeptDialog，删除保护在 store） ── */
const deptDialog = ref(null);
const confirmDlg = ref(null);
async function addDept() {
  const data = await deptDialog.value.open();
  if (!data) return;
  org.addDepartment(data, store.user);
  selectedId.value = org.departments.at(-1)?.id ?? null;
  toast.success(`已新建部门「${data.name}」`);
}
async function editDept(d) {
  const data = await deptDialog.value.open(d);
  if (!data) return;
  const { error } = org.updateDepartment(d.id, data, store.user);
  toast[error ? 'error' : 'success'](error || `已保存「${data.name}」`);
}
async function removeDept(d) {
  const n = employees.value.filter((e) => e.dept === d.name && e.state !== '离职').length;
  if (n || d.count > 0) {
    toast.error(`「${d.name}」下仍有 ${n || d.count} 名员工，禁止删除（PRD §4.3 删除保护）`);
    return;
  }
  const ok = await confirmDlg.value.ask({ title: '删除部门', text: `确认删除部门「${d.name}」？`, confirmText: '删除' });
  if (!ok) return;
  const { error } = org.removeDepartment(d.id, store.user);
  if (error) {
    toast.error(error);
    return;
  }
  if (selectedId.value === d.id) selectedId.value = list.value[0]?.id ?? null;
  toast.success(`已删除「${d.name}」`);
}

/* ── 架构树（课程参考 §3.4）：公司 → 部门 → 成员；有员工但未建部门档案的部门名单列为「未建档」节点 ── */
const collapsed = ref(new Set());
const tree = computed(() => {
  const known = new Set(list.value.map((d) => d.name));
  const membersOf = (name) => employees.value.filter((e) => e.dept === name);
  const groups = list.value.map((d) => ({
    key: `d${d.id}`, id: d.id, name: d.name, leader: d.leader, virtual: false, members: membersOf(d.name),
  }));
  [...new Set(employees.value.map((e) => e.dept))].filter((name) => !known.has(name)).forEach((name, i) => {
    groups.push({ key: `x${i}`, id: null, name, leader: '', virtual: true, members: membersOf(name) });
  });
  return groups;
});
function toggleGroup(key) {
  const next = new Set(collapsed.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  collapsed.value = next;
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">组织架构</h1>
        <p class="page-sub text-tertiary">{{ headerCount }} · 示例数据</p>
      </div>
      <div class="head-actions">
        <GlassButton variant="glass" @click="view = view === 'tree' ? 'cards' : 'tree'">
          <AppIcon name="building" :size="14" /> {{ view === 'tree' ? '退出架构树' : '架构树' }}
        </GlassButton>
        <GlassButton variant="glass" @click="view = view === 'cards' ? 'table' : 'cards'">
          {{ view === 'cards' ? '表格视图' : '卡片视图' }}
        </GlassButton>
        <GlassButton v-if="canManage" variant="primary" @click="addDept"><AppIcon name="plus" :size="14" /> 新建部门</GlassButton>
      </div>
    </div>

    <!-- 上下两大区域：上方视图区（卡片 / 表格 / 架构树）+ 下方共用详情面板 -->
    <div class="org-body">
      <!-- 视图切换：新面板沿行进方向弹入（components/PaneSwitch.vue） -->
      <PaneSwitch :active="view" :order="['tree', 'cards', 'table']">
        <div :key="view" class="pane-stack">
        <!-- 上方区域 · 架构树（课程参考 §3.4：公司 → 部门 → 成员，点击部门节点联动下方详情） -->
        <GlassCard v-if="view === 'tree'" class="tree-card" :hoverable="false">
          <ul class="tree">
            <li>
              <div class="tree-node root">
                <span class="tree-mark"><AppIcon name="building" :size="16" /></span>
                <span class="tree-name">Hiu EIMS</span>
                <span class="badge accent num">{{ totalEmp }} 人 · {{ list.length }} 个部门</span>
              </div>
              <ul class="tree-groups">
                <li v-for="g in tree" :key="g.key">
                  <div class="tree-node dept" :class="{ active: selectedId === g.id, virtual: g.virtual }">
                    <button
                      type="button"
                      class="tree-tw"
                      :aria-expanded="!collapsed.has(g.key)"
                      :aria-label="`${collapsed.has(g.key) ? '展开' : '收起'}${g.name}`"
                      @click="toggleGroup(g.key)"
                    >
                      <AppIcon name="chevron" :size="13" />
                    </button>
                    <button type="button" class="tree-label" :disabled="g.virtual" @click="g.id != null && selectDept(g)">
                      <span class="tree-name">{{ g.name }}</span>
                      <span v-if="g.virtual" class="badge neutral">未建档</span>
                      <span v-if="g.leader" class="text-tertiary tree-leader">负责人 {{ g.leader }}</span>
                      <span class="badge num tree-count">{{ g.members.length }} 人</span>
                    </button>
                  </div>
                  <ul v-if="!collapsed.has(g.key)" class="tree-members">
                    <li v-for="e in g.members" :key="e.id" class="tree-member">
                      <span class="tree-avatar">{{ e.name.slice(0, 1) }}</span>
                      <span class="tree-emp">{{ e.name }}</span>
                      <span class="text-tertiary tree-pos">{{ e.position }}</span>
                      <span class="tree-state" :class="{ trial: e.state === '试用期', off: e.state === '离职' }">{{ e.state }}</span>
                    </li>
                    <li v-if="!g.members.length" class="tree-empty text-tertiary">暂无成员</li>
                  </ul>
                </li>
              </ul>
            </li>
          </ul>
        </GlassCard>

        <!-- 上方区域 · 卡片视图 -->
        <div v-if="view === 'cards'" class="dept-grid">
          <GlassCard
            v-for="(d, i) in list"
            :key="d.id"
            class="dept-card"
            :class="{ 'is-active': selectedId === d.id }"
            tilt
            :delay="i * 40"
            @click="selectDept(d)"
          >
            <div class="dept-top">
              <span class="dept-mark"><AppIcon name="building" :size="18" /></span>
              <div>
                <h2 class="dept-name">{{ d.name }}</h2>
                <p class="text-tertiary dept-pos">{{ d.location }}</p>
              </div>
              <span class="badge accent num dept-count">{{ d.count }} 人</span>
            </div>
            <p class="dept-duty text-secondary">{{ d.duty }}</p>
            <div class="dept-foot">
              <span class="text-tertiary dept-meta">负责人 {{ d.leader }} · 在册 {{ leaderCount(d) }}</span>
              <span v-if="canManage" class="dept-ops">
                <button class="op-btn" aria-label="编辑" @click.stop="editDept(d)"><AppIcon name="logs" :size="13" /></button>
                <button class="op-btn danger" aria-label="删除" @click.stop="removeDept(d)"><AppIcon name="logout" :size="13" /></button>
              </span>
            </div>
          </GlassCard>
        </div>

        <!-- 上方区域 · 表格视图（行可点击，与卡片视图共用选中状态） -->
        <GlassCard v-else-if="view === 'table'" class="table-card" :hoverable="false">
          <table class="g-table">
            <thead>
              <tr><th>部门</th><th>位置</th><th>职责</th><th>负责人</th><th class="num">人数</th><th></th></tr>
            </thead>
            <tbody>
              <tr
                v-for="d in list"
                :key="d.id"
                :class="{ 'is-selected': selectedId === d.id }"
                @click="selectDept(d)"
              >
                <td class="td-strong">{{ d.name }}</td>
                <td class="text-secondary">{{ d.location }}</td>
                <td class="text-secondary td-duty">{{ d.duty }}</td>
                <td class="text-secondary">{{ d.leader }}</td>
                <td class="num td-strong">{{ d.count }}</td>
                <td class="td-ops">
                  <template v-if="canManage">
                    <button class="op-btn" aria-label="编辑" @click.stop="editDept(d)"><AppIcon name="logs" :size="13" /></button>
                    <button class="op-btn danger" aria-label="删除" @click.stop="removeDept(d)"><AppIcon name="logout" :size="13" /></button>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </GlassCard>
        </div>
      </PaneSwitch>

      <!-- 下方区域 · 选中部门详情（两种视图共用，切换视图保持同步） -->
      <GlassCard v-if="currentDept" class="detail-panel" :hoverable="false">
        <div class="detail-head">
          <div>
            <h2 class="detail-title">{{ currentDept.name }}详情</h2>
            <p class="detail-sub text-tertiary">部门档案 · 点击卡片或表格行切换查看</p>
          </div>
          <span class="badge accent num detail-badge">{{ currentDept.count }} 人编制</span>
        </div>

        <div class="info-grid">
          <div class="info-item">
            <span class="info-label">部门名称</span>
            <span class="info-value">{{ currentDept.name }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">负责人</span>
            <span class="info-value">{{ currentDept.leader }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">所在位置</span>
            <span class="info-value">{{ currentDept.location }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">总人数</span>
            <span class="info-value">{{ currentDept.count }} 人</span>
          </div>
          <div class="info-item info-wide">
            <span class="info-label">部门简介</span>
            <span class="info-value info-desc">{{ currentDept.duty }}</span>
          </div>
        </div>

        <div class="emp-section">
          <div class="emp-section-head">
            <h3 class="emp-title">员工清单</h3>
            <span class="text-tertiary emp-count">共 {{ deptEmployees.length }} 人</span>
          </div>
          <div v-if="deptEmployees.length" class="emp-list">
            <div v-for="e in deptEmployees" :key="e.id" class="emp-row">
              <span class="emp-avatar">{{ e.name.slice(0, 1) }}</span>
              <span class="emp-main">
                <span class="emp-name">{{ e.name }}</span>
                <span class="emp-role">{{ e.roleLabel }}</span>
              </span>
              <span class="emp-position text-secondary">{{ e.position }}</span>
              <span class="emp-state" :class="e.state === '在职' ? 'on' : 'off'">{{ e.state }}</span>
              <span class="emp-hired text-tertiary">{{ e.hired }} 入职</span>
            </div>
          </div>
          <p v-else class="empty-tip text-tertiary">暂无员工数据</p>
        </div>
      </GlassCard>
    </div>

    <DeptDialog ref="deptDialog" />
    <ConfirmDialog ref="confirmDlg" />
  </div>
</template>

<style scoped>
@import './page.css';

/* ---------- 页面标题组：放大加粗 + 柔和渐变，副标题降层级 ---------- */
.page-head { margin-bottom: var(--sp-2); }
.page-title {
  margin: 0;
  font-size: 28px;
  font-weight: 800;
  line-height: 1.25;
  letter-spacing: 0.6px;
  background: linear-gradient(100deg, #FFFFFF 0%, var(--accent-tint) 48%, var(--accent-soft-3) 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;
}
.page-sub {
  margin: 7px 0 0;
  font-size: 12px;
  letter-spacing: 0.3px;
  color: rgba(242, 245, 250, 0.36);
}

/* ---------- 上下两大区域 ---------- */
.org-body {
  display: flex;
  flex-direction: column;
  gap: var(--card-gap);
}

/* ---------- 上方：部门卡片组（横向均匀排布） ---------- */
.dept-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--card-gap);
}
.dept-grid .dept-card {
  cursor: pointer;
  background: linear-gradient(
    150deg,
    rgba(var(--accent-rgb), 0.16) 0%,
    rgba(var(--accent-to-rgb), 0.06) 55%,
    rgba(255, 255, 255, 0.03) 100%
  );
  border-color: rgba(var(--accent-rgb), 0.20);
}
.dept-grid .dept-card:hover {
  background: linear-gradient(
    150deg,
    rgba(var(--accent-rgb), 0.24) 0%,
    rgba(var(--accent-to-rgb), 0.11) 55%,
    rgba(255, 255, 255, 0.05) 100%
  );
  border-color: rgba(var(--accent-rgb), 0.38);
}
.dept-grid .dept-card.is-active {
  border-color: rgba(var(--accent-rgb), 0.75);
  box-shadow:
    0 10px 38px rgba(0, 0, 0, 0.42),
    0 0 0 1px rgba(var(--accent-rgb), 0.28),
    0 0 26px rgba(var(--accent-rgb), 0.22),
    var(--glass-highlight);
}
.dept-grid .dept-card.is-active::before {
  content: "";
  position: absolute;
  top: 0;
  left: 20px;
  right: 20px;
  height: 2px;
  border-radius: 2px;
  background: var(--accent);
  box-shadow: 0 0 12px rgba(var(--accent-rgb), 0.6);
}
.dept-grid .dept-card.is-active:hover {
  border-color: rgba(var(--accent-rgb), 0.88);
}
.dept-top { display: flex; align-items: flex-start; gap: 12px; }
.dept-mark {
  display: grid; place-items: center;
  width: 38px; height: 38px; border-radius: 11px;
  background: rgba(var(--accent-rgb), 0.14);
  border: 1px solid rgba(var(--accent-rgb), 0.28);
  color: var(--accent-to);
}
.dept-name { margin: 0; font-size: var(--fs-16); font-weight: 600; }
.dept-pos { margin: 2px 0 0; font-size: var(--fs-12); }
.dept-count { margin-left: auto; }
.dept-duty { margin: 12px 0 0; font-size: var(--fs-13); min-height: 40px; }
.dept-foot {
  display: flex; align-items: center; justify-content: space-between;
  margin-top: 12px; padding-top: 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
.dept-meta { font-size: var(--fs-12); }
.dept-ops { display: flex; gap: 6px; }
.op-btn {
  display: grid; place-items: center;
  width: 26px; height: 26px; border-radius: 8px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-secondary); cursor: pointer;
  transition: all var(--dur-micro) var(--ease-standard);
}
.op-btn:hover { color: var(--text-primary); background: rgba(255, 255, 255, 0.1); }
.op-btn.danger:hover { color: var(--danger); border-color: rgba(248, 113, 113, 0.4); }
.td-duty { max-width: 320px; }

/* ---------- 上方：表格视图行选中（与卡片高亮同步） ---------- */
.table-card .g-table tbody tr { cursor: pointer; }
.table-card .g-table tbody tr.is-selected {
  background: rgba(var(--accent-rgb), 0.13);
}
.table-card .g-table tbody tr.is-selected:hover {
  background: rgba(var(--accent-rgb), 0.19);
}
.table-card .g-table tbody tr.is-selected .td-strong { color: var(--accent-to); }
.table-card .g-table tbody tr.is-selected td:first-child {
  box-shadow: inset 3px 0 0 var(--accent-to);
}

/* ---------- 下方：毛玻璃详情面板（两种视图共用） ---------- */
.detail-panel {
  padding: var(--sp-5) var(--sp-6) var(--sp-6) !important;
  background: linear-gradient(
    155deg,
    rgba(var(--accent-rgb), 0.10) 0%,
    rgba(var(--accent-to-rgb), 0.04) 45%,
    rgba(255, 255, 255, 0.045) 100%
  );
}
.detail-head {
  display: flex; align-items: center; justify-content: space-between;
  gap: var(--sp-4);
  padding-bottom: var(--sp-4);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.detail-title {
  margin: 0;
  font-size: var(--fs-20);
  font-weight: 700;
  letter-spacing: 0.5px;
  color: var(--text-primary);
}
.detail-sub { margin: 4px 0 0; font-size: var(--fs-12); }
.detail-badge {
  padding: 5px 11px;
  border: 1px solid rgba(var(--accent-rgb), 0.28);
  white-space: nowrap;
}

/* 基础信息：四项等宽 + 简介独占整行 */
.info-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--sp-5);
  padding: var(--sp-5) 0;
}
.info-item { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.info-label { font-size: var(--fs-12); color: var(--text-tertiary); }
.info-value { font-size: var(--fs-14); font-weight: 500; color: var(--text-primary); }
.info-wide { grid-column: 1 / -1; }
.info-desc { font-weight: 400; color: var(--text-secondary); line-height: 1.6; }

/* 员工清单 */
.emp-section {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: var(--sp-4);
}
.emp-section-head {
  display: flex; align-items: center; justify-content: space-between;
  gap: var(--sp-3);
  margin-bottom: var(--sp-3);
}
.emp-title { margin: 0; font-size: var(--fs-16); font-weight: 600; }
.emp-count { font-size: var(--fs-12); }
.emp-list {
  display: flex; flex-direction: column; gap: 2px;
  border-radius: 14px;
  overflow: hidden;
}
.emp-row {
  display: grid;
  grid-template-columns: 30px minmax(150px, 1fr) minmax(130px, 1.2fr) 62px 116px;
  align-items: center;
  gap: var(--sp-3);
  padding: 10px 14px;
  border-radius: 10px;
  font-size: var(--fs-13);
  color: var(--text-secondary);
  transition: background var(--dur-micro) var(--ease-standard);
}
.emp-row:nth-child(even) { background: rgba(255, 255, 255, 0.028); }
.emp-row:hover { background: rgba(var(--accent-rgb), 0.10); }
.emp-avatar {
  display: grid; place-items: center;
  width: 30px; height: 30px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--accent-from), var(--accent-to));
  color: var(--on-accent);
  font-size: var(--fs-12);
  font-weight: 700;
}
.emp-main { display: flex; align-items: center; gap: 8px; min-width: 0; }
.emp-name { font-size: var(--fs-14); font-weight: 600; color: var(--text-primary); white-space: nowrap; }
.emp-role {
  padding: 2px 8px;
  border-radius: var(--radius-tag);
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.05);
  font-size: var(--fs-12);
  color: var(--text-secondary);
  white-space: nowrap;
}
.emp-position { font-size: var(--fs-13); }
.emp-state {
  padding: 3px 8px;
  border-radius: var(--radius-tag);
  font-size: var(--fs-12);
  text-align: center;
  white-space: nowrap;
}
.emp-state.on { color: var(--success); background: rgba(52, 211, 153, 0.12); }
.emp-state.off { color: var(--text-tertiary); background: rgba(255, 255, 255, 0.05); }
.emp-hired { font-size: var(--fs-12); text-align: right; white-space: nowrap; }
.empty-tip { margin: 0; padding: 18px 0; text-align: center; font-size: var(--fs-13); }

/* 窄屏自适应：卡片两列、信息两列、员工行折行 */
@media (max-width: 1180px) {
  .dept-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 900px) {
  .info-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .emp-row {
    grid-template-columns: 30px minmax(120px, 1fr) 62px;
    row-gap: 6px;
  }
  .emp-position { grid-column: 2 / 3; }
  .emp-hired { grid-column: 3 / 4; }
}
@media (max-width: 640px) {
  .dept-grid { grid-template-columns: 1fr; }
  .detail-panel { padding: var(--sp-4) !important; }
  .info-grid { grid-template-columns: 1fr; }
  .tree-member { grid-template-columns: 26px minmax(0, 1fr) auto; }
  .tree-pos { display: none; }
}

/* ---------- 上方：架构树（公司 → 部门 → 成员；点击部门节点联动下方详情面板） ---------- */
.tree-card { padding: var(--sp-4) var(--sp-5) var(--sp-5) !important; }
.tree, .tree-groups, .tree-members { list-style: none; margin: 0; padding: 0; }
.tree-node { display: flex; align-items: center; gap: 10px; }
.tree-node.root { padding: 4px 0 12px; }
.tree-mark {
  display: grid; place-items: center;
  width: 34px; height: 34px; border-radius: 10px;
  background: rgba(var(--accent-rgb), 0.14);
  border: 1px solid rgba(var(--accent-rgb), 0.28);
  color: var(--accent-to);
}
.tree-name { font-size: var(--fs-14); font-weight: 600; color: var(--text-primary); }
.tree-node.root .tree-name { font-size: var(--fs-16); font-weight: 700; }
.tree-groups {
  margin-left: 17px;
  padding-left: 20px;
  border-left: 1px solid rgba(255, 255, 255, 0.1);
}
.tree-node.dept { position: relative; }
.tree-node.dept::before {
  content: "";
  position: absolute;
  left: -20px;
  top: 50%;
  width: 16px;
  height: 1px;
  background: rgba(255, 255, 255, 0.1);
}
.tree-tw {
  display: grid; place-items: center;
  width: 22px; height: 22px; padding: 0;
  border: none; border-radius: 6px;
  background: none;
  color: var(--text-tertiary);
  cursor: pointer;
  transition: background var(--dur-micro) var(--ease-standard), color var(--dur-micro) var(--ease-standard);
}
.tree-tw:hover { background: rgba(255, 255, 255, 0.07); color: var(--text-primary); }
.tree-tw :deep(svg) { transition: transform var(--dur-micro) var(--ease-standard); }
.tree-tw[aria-expanded="true"] :deep(svg) { transform: rotate(90deg); }
.tree-label {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
  min-width: 0;
  padding: 7px 12px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: none;
  color: var(--text-primary);
  font-family: inherit;
  font-size: var(--fs-14);
  text-align: left;
  cursor: pointer;
  transition: background var(--dur-micro) var(--ease-standard), border-color var(--dur-micro) var(--ease-standard);
}
.tree-label:hover:not(:disabled) { background: rgba(255, 255, 255, 0.05); }
.tree-label:disabled { cursor: default; }
.tree-node.active .tree-label {
  border-color: rgba(var(--accent-rgb), 0.6);
  background: rgba(var(--accent-rgb), 0.13);
}
.tree-node.active .tree-name { color: var(--accent-to); }
.tree-node.virtual .tree-name { color: var(--text-secondary); }
.tree-leader { font-size: var(--fs-12); }
.tree-count { margin-left: auto; background: rgba(255, 255, 255, 0.07); color: var(--text-secondary); }
.tree-members {
  display: grid;
  gap: 2px;
  margin: 2px 0 8px 11px;
  padding-left: 24px;
  border-left: 1px solid rgba(255, 255, 255, 0.08);
}
.tree-member {
  display: grid;
  grid-template-columns: 26px 64px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 5px 10px;
  border-radius: 8px;
  font-size: var(--fs-13);
  transition: background var(--dur-micro) var(--ease-standard);
}
.tree-member:hover { background: rgba(var(--accent-rgb), 0.10); }
.tree-avatar {
  display: grid; place-items: center;
  width: 26px; height: 26px; border-radius: 50%;
  background: rgba(var(--accent-rgb), 0.20);
  color: var(--accent-to);
  font-size: var(--fs-12); font-weight: 600;
}
.tree-emp { font-weight: 600; color: var(--text-primary); }
.tree-pos { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tree-state {
  padding: 1px 8px;
  border-radius: var(--radius-tag);
  font-size: var(--fs-12);
  color: var(--success);
  background: rgba(52, 211, 153, 0.12);
}
.tree-state.trial { color: var(--warning); background: rgba(251, 191, 36, 0.14); }
.tree-state.off { color: var(--text-tertiary); background: rgba(255, 255, 255, 0.05); }
.tree-empty { padding: 6px 10px; font-size: var(--fs-12); }
</style>
