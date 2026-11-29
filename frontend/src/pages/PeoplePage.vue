<script setup>
import { ref, computed } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import Segmented from '../components/Segmented.vue';
import AppIcon from '../components/AppIcon.vue';
import { useToastStore } from '../stores/toast';
import { employees } from '../mock/data';

/** 人员管理（PRD §4.3）——列表永不展示密码（PRD 禁令）；示例数据 */
const toast = useToastStore();
const keyword = ref('');
const deptFilter = ref('all');
const stateFilter = ref('all');

const deptNames = ['all', ...new Set(employees.map((e) => e.dept))];
const AV_COLORS = [
  ['#5B8CFF', '#38BDF8'], ['#8B5CF6', '#6366F1'], ['#2DD4BF', '#38BDF8'],
  ['#F472B6', '#8B5CF6'], ['#60A5FA', '#93C5FD'], ['#22D3EE', '#5EEAD4'],
];

const filtered = computed(() =>
  employees.filter((e) => {
    const kw = keyword.value.trim();
    if (kw && !e.name.includes(kw) && !String(e.id).includes(kw)) return false;
    if (deptFilter.value !== 'all' && e.dept !== deptFilter.value) return false;
    if (stateFilter.value !== 'all' && e.state !== stateFilter.value) return false;
    return true;
  })
);

function openDetail(e) {
  toast.info(`「${e.name}」详情抽屉（mock）——待接 GET /api/v1/employees/${e.id}`);
}
function addEmployee() {
  toast.info('新建员工（mock）——待接 POST /api/v1/employees');
}
const avatarStyle = (e) => {
  const c = AV_COLORS[e.id % AV_COLORS.length];
  return { '--c1': c[0], '--c2': c[1] };
};
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">人员管理</h1>
        <p class="page-sub text-tertiary">在册 {{ employees.filter(e => e.state === '在职').length }} 人 · 示例数据</p>
      </div>
      <GlassButton variant="primary" @click="addEmployee"><AppIcon name="plus" :size="14" /> 新建员工</GlassButton>
    </div>

    <div class="filter-bar">
      <input v-model="keyword" class="filter-input" placeholder="搜索姓名 / 编号" />
      <Segmented
        v-model="deptFilter"
        :tabs="deptNames.map((d) => ({ key: d, label: d === 'all' ? '全部部门' : d }))"
      />
      <Segmented
        v-model="stateFilter"
        :tabs="[
          { key: 'all', label: '全部状态' },
          { key: '在职', label: '在职' },
          { key: '离职', label: '离职' },
        ]"
      />
    </div>

    <GlassCard class="table-card" :hoverable="false">
      <table class="g-table">
        <thead>
          <tr>
            <th>编号</th><th>员工</th><th>部门</th><th>职务 / 角色</th><th>入职日期</th><th>状态</th><th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="e in filtered" :key="e.id">
            <td class="num text-secondary">{{ String(e.id).padStart(4, '0') }}</td>
            <td>
              <span class="emp-cell">
                <span class="avatar-dot" :style="avatarStyle(e)">{{ e.name.slice(0, 1) }}</span>
                <span class="td-strong">{{ e.name }}</span>
              </span>
            </td>
            <td class="text-secondary">{{ e.dept }}</td>
            <td>{{ e.position }} <span class="text-tertiary">/ {{ e.roleLabel }}</span></td>
            <td class="num text-secondary">{{ e.hired }}</td>
            <td>
              <span class="badge" :class="e.state === '在职' ? 'success' : 'danger'">{{ e.state }}</span>
            </td>
            <td class="td-ops">
              <button class="op-btn" aria-label="详情" @click="openDetail(e)"><AppIcon name="arrow" :size="13" /></button>
            </td>
          </tr>
          <tr v-if="!filtered.length">
            <td colspan="7" class="text-tertiary empty-row">无匹配人员</td>
          </tr>
        </tbody>
      </table>
    </GlassCard>

    <div class="pager">
      共 {{ filtered.length }} 条 · 每页 10 条
      <button class="pg cur num">1</button>
      <button class="pg num">2</button>
      <button class="pg num">3</button>
    </div>
  </div>
</template>

<style scoped>
@import './page.css';
.emp-cell { display: inline-flex; align-items: center; gap: 10px; }
.empty-row { text-align: center; padding: 32px 0 !important; }
</style>
