<script setup>
import { ref, computed } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import Segmented from '../components/Segmented.vue';
import AppPager from '../components/AppPager.vue';
import EmptyState from '../components/EmptyState.vue';
import { useLogStore } from '../stores/logs';
import { relativeStamp } from '../lib/format';
import { usePagination } from '../lib/pagination';

/**
 * 系统日志（PRD §4.10 / §8.3）：分域审计，admin 专属，只读；按域与关键字筛选，每页 10 条。
 * 示例数据 + 本地操作实时留痕。接 API 后换 GET /api/v1/logs?domain=&keyword=&page=&page_size=（筛选与分页由服务端完成）。
 */
const domains = [
  { key: 'all', label: '全部' },
  { key: 'auth', label: '认证' },
  { key: 'org', label: '组织' },
  { key: 'task', label: '任务' },
  { key: 'approval', label: '审批' },
  { key: 'system', label: '系统' },
];
const filter = ref('all');
const keyword = ref('');
const logs = useLogStore();
const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return logs.items.filter(
    (l) => (filter.value === 'all' || l.domain === filter.value)
      && (!kw || [l.text, l.actor, l.ip].some((v) => String(v || '').toLowerCase().includes(kw))),
  );
});
const { page, pageList, total, totalPages, items: rows } = usePagination(filtered, 10, [filter, keyword]);
/** 本地新写入的记录带时间戳 at，按「今天 / 昨天」相对显示；示例记录沿用原写法 */
const stamp = (l) => (l.at ? relativeStamp(l.at) : l.time);

const DOMAIN_BADGE = { auth: 'accent', org: 'success', task: 'warning', approval: 'success', system: 'danger' };
const DOMAIN_NAME = { auth: '认证', org: '组织', task: '任务', approval: '审批', system: '系统' };
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">操作日志</h1>
        <p class="page-sub text-tertiary">安全事件强制留痕（PRD §8.3）· 仅管理员可见 · 登录、人员与审批等操作实时记录</p>
      </div>
    </div>

    <div class="filter-bar">
      <Segmented :model-value="filter" :tabs="domains" @update:model-value="filter = $event" />
      <input v-model="keyword" type="search" class="filter-input" placeholder="搜索操作人 / 操作内容 / IP" aria-label="搜索日志" />
    </div>

    <GlassCard v-pane-flash="filter + '|' + page" class="table-card" :hoverable="false">
      <table class="g-table">
        <thead>
          <tr><th>域</th><th>操作人</th><th>操作内容</th><th>IP</th><th>时间</th></tr>
        </thead>
        <tbody>
          <tr v-for="l in rows" :key="l.id">
            <td><span class="badge" :class="DOMAIN_BADGE[l.domain]">{{ DOMAIN_NAME[l.domain] }}</span></td>
            <td class="td-strong">{{ l.actor || '—' }}</td>
            <td>{{ l.text }}</td>
            <td class="num text-secondary">{{ l.ip }}</td>
            <td class="num text-secondary">{{ stamp(l) }}</td>
          </tr>
          <tr v-if="!rows.length">
            <td colspan="5" class="empty-row">
              <EmptyState
                compact
                icon="logs"
                :title="keyword ? '没有匹配的日志' : '该域暂无日志'"
                :hint="keyword ? '换个关键字，或清空搜索查看全部' : '切换其他业务域查看操作记录'"
              />
            </td>
          </tr>
        </tbody>
      </table>
      <AppPager v-model:page="page" :page-list="pageList" :total="total" :total-pages="totalPages" :page-size="10" />
    </GlassCard>

    <p class="foot-note text-tertiary">
      覆盖率要求（PRD §8.3）：登录成败 / 限速锁定 / 改密 / 账号权限变更 / 部门员工增删 / 审批裁决 必须留痕，
      纳入端点矩阵测试验收。
    </p>
  </div>
</template>

<style scoped>
@import './page.css';
.empty-row { text-align: center; padding: 32px 0 !important; }
.foot-note { margin: 0; font-size: var(--fs-12); }
</style>
