<script setup>
import { ref, computed } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import Segmented from '../components/Segmented.vue';
import { useLogStore } from '../stores/logs';
import { relativeStamp } from '../lib/format';

/** 系统日志（PRD §4.10 / §8.3）：分域审计，admin 专属；示例数据 + 本地操作实时留痕 */
const domains = [
  { key: 'all', label: '全部' },
  { key: 'auth', label: '认证' },
  { key: 'org', label: '组织' },
  { key: 'task', label: '任务' },
  { key: 'approval', label: '审批' },
  { key: 'system', label: '系统' },
];
const filter = ref('all');
const logs = useLogStore();
const filtered = computed(() => (filter.value === 'all' ? logs.items : logs.items.filter((l) => l.domain === filter.value)));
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

    <Segmented :model-value="filter" :tabs="domains" @update:model-value="filter = $event" />

    <GlassCard class="table-card" :hoverable="false">
      <table class="g-table">
        <thead>
          <tr><th>域</th><th>操作内容</th><th>IP</th><th>时间</th></tr>
        </thead>
        <tbody>
          <tr v-for="l in filtered" :key="l.id">
            <td><span class="badge" :class="DOMAIN_BADGE[l.domain]">{{ DOMAIN_NAME[l.domain] }}</span></td>
            <td>{{ l.text }}</td>
            <td class="num text-secondary">{{ l.ip }}</td>
            <td class="num text-secondary">{{ stamp(l) }}</td>
          </tr>
          <tr v-if="!filtered.length">
            <td colspan="4" class="text-tertiary empty-row">该域暂无日志</td>
          </tr>
        </tbody>
      </table>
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
