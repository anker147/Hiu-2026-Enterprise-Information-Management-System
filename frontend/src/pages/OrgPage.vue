<script setup>
import { ref, computed } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import AppIcon from '../components/AppIcon.vue';
import { useToastStore } from '../stores/toast';
import { departments, employees } from '../mock/data';

/** 组织管理（PRD §4.3）——示例数据，admin 专属增删改入口为 mock */
const toast = useToastStore();
const view = ref('cards'); // cards | table
const list = ref([...departments]);
const totalEmp = employees.filter((e) => e.state === '在职').length;

const leaderCount = (d) => employees.filter((e) => e.dept === d.name && e.state === '在职').length;

const headerCount = computed(() => `${list.value.length} 个部门 · 在册 ${totalEmp} 人`);

function addDept() {
  toast.info('新增部门（mock）——待接 POST /api/v1/departments');
}
function editDept(d) {
  toast.info(`编辑「${d.name}」（mock）`);
}
function removeDept(d) {
  if (d.count > 0) {
    toast.error(`「${d.name}」下仍有 ${d.count} 名员工，禁止删除（PRD §4.3 删除保护）`);
    return;
  }
  list.value = list.value.filter((x) => x.id !== d.id);
  toast.success(`已删除「${d.name}」`);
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
        <GlassButton variant="glass" @click="view = view === 'cards' ? 'table' : 'cards'">
          {{ view === 'cards' ? '表格视图' : '卡片视图' }}
        </GlassButton>
        <GlassButton variant="primary" @click="addDept"><AppIcon name="plus" :size="14" /> 新建部门</GlassButton>
      </div>
    </div>

    <!-- 卡片视图 -->
    <div v-if="view === 'cards'" class="dept-grid">
      <GlassCard v-for="(d, i) in list" :key="d.id" class="dept-card" tilt :delay="i * 40">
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
          <span class="dept-ops">
            <button class="op-btn" aria-label="编辑" @click="editDept(d)"><AppIcon name="logs" :size="13" /></button>
            <button class="op-btn danger" aria-label="删除" @click="removeDept(d)"><AppIcon name="logout" :size="13" /></button>
          </span>
        </div>
      </GlassCard>
    </div>

    <!-- 表格视图 -->
    <GlassCard v-else class="table-card" :hoverable="false">
      <table class="g-table">
        <thead>
          <tr><th>部门</th><th>位置</th><th>职责</th><th>负责人</th><th class="num">人数</th><th></th></tr>
        </thead>
        <tbody>
          <tr v-for="d in list" :key="d.id">
            <td class="td-strong">{{ d.name }}</td>
            <td class="text-secondary">{{ d.location }}</td>
            <td class="text-secondary td-duty">{{ d.duty }}</td>
            <td class="text-secondary">{{ d.leader }}</td>
            <td class="num td-strong">{{ d.count }}</td>
            <td class="td-ops">
              <button class="op-btn" @click="editDept(d)"><AppIcon name="logs" :size="13" /></button>
              <button class="op-btn danger" @click="removeDept(d)"><AppIcon name="logout" :size="13" /></button>
            </td>
          </tr>
        </tbody>
      </table>
    </GlassCard>
  </div>
</template>

<style scoped>
@import './page.css';
.dept-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--card-gap);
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
</style>
