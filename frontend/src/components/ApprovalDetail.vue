<script setup>
import { ref, computed } from 'vue';
import GlassDialog from './GlassDialog.vue';
import GlassButton from './GlassButton.vue';
import AppIcon from './AppIcon.vue';
import { STATUS_BADGE, TYPE_BADGE } from '../stores/approvals';
import { toShortDate, prettySize } from '../lib/format';

/** 申请详情：完整单据 + 流转记录（草稿未提交时起止可能为空）；用法 detailRef.value.open(item) */
const dlg = ref(null);
const current = ref(null);
const item = computed(() => current.value);
function open(row) {
  current.value = row;
  dlg.value.open();
}
defineExpose({ open });

const range = computed(() => {
  const a = item.value;
  if (!a?.start) return '—';
  return `${toShortDate(a.start)} → ${toShortDate(a.end)}`;
});
</script>

<template>
  <GlassDialog ref="dlg" width="640px" @closed="current = null">
    <template #head>
      <h2 class="dlg-title ad-title">
        申请详情 <span class="num ad-code">{{ item?.code }}</span>
      </h2>
    </template>

    <template v-if="item">
      <div class="ad-top">
        <span class="badge" :class="TYPE_BADGE[item.type]">{{ item.type }}</span>
        <span class="badge" :class="STATUS_BADGE[item.status]">{{ item.status }}</span>
        <span class="ad-who">{{ item.applicant }} · {{ item.dept }}</span>
      </div>

      <dl class="ad-grid">
        <div class="ad-cell"><dt>请假起止</dt><dd class="num">{{ range }}</dd></div>
        <div class="ad-cell"><dt>请假天数</dt><dd class="num">{{ item.days }} 天</dd></div>
        <div class="ad-cell"><dt>提交时间</dt><dd class="num">{{ item.submittedAt || '草稿未提交' }}</dd></div>
        <div class="ad-cell"><dt>审批人</dt><dd>{{ item.approver || '—' }}</dd></div>
      </dl>

      <div class="ad-block">
        <p class="ad-label">申请事由</p>
        <p class="ad-text">{{ item.reason || '—' }}</p>
      </div>

      <div v-if="item.attachment" class="ad-attach">
        <AppIcon name="file" :size="14" />
        <span>{{ item.attachment.name }}</span>
        <span class="text-tertiary num">{{ prettySize(item.attachment.size) }}</span>
      </div>

      <div v-if="item.comment" class="ad-block ad-decision">
        <p class="ad-label">
          审批意见 · {{ item.approver }} · <span class="num">{{ item.decidedAt }}</span>
        </p>
        <p class="ad-text">{{ item.comment }}</p>
      </div>

      <div class="ad-block">
        <p class="ad-label">流转记录</p>
        <ol class="ad-timeline">
          <li v-for="(t, i) in item.timeline" :key="i" class="ad-step" :class="{ last: i === item.timeline.length - 1 }">
            <span class="ad-dot" :class="{ hit: t.action !== '提交申请' && t.action !== '保存草稿' && t.action !== '修改草稿' }"></span>
            <span class="ad-at num">{{ t.at }}</span>
            <span class="ad-actor">{{ t.actor }}</span>
            <span class="ad-action">{{ t.action }}</span>
            <span v-if="t.comment" class="ad-step-comment">「{{ t.comment }}」</span>
          </li>
        </ol>
      </div>
    </template>

    <template #foot>
      <GlassButton variant="primary" @click="dlg.close()">关闭</GlassButton>
    </template>
  </GlassDialog>
</template>

<style scoped>
.ad-title { display: flex; align-items: baseline; gap: 10px; }
.ad-code { font-size: var(--fs-13); color: var(--accent-to); font-weight: 500; }
.ad-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ad-who { margin-left: 4px; font-size: var(--fs-13); color: var(--text-secondary); }
.ad-grid {
  display: grid;
  /* 等宽四列放不下「2026-12-04 09:30」会折行，按内容长短分配列宽（起止 / 提交时间更宽） */
  grid-template-columns: 1.3fr 0.8fr 1.5fr 0.9fr;
  gap: 10px;
  margin: 0;
}
.ad-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.07);
  background: rgba(255, 255, 255, 0.035);
}
.ad-cell dt { font-size: var(--fs-12); color: var(--text-tertiary); }
.ad-cell dd { margin: 0; font-size: var(--fs-14); font-weight: 500; }
.ad-block { padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(255, 255, 255, 0.07); }
.ad-decision { border-color: rgba(var(--accent-rgb), 0.24); background: rgba(var(--accent-rgb), 0.07); }
.ad-label { margin: 0 0 6px; font-size: var(--fs-12); color: var(--text-tertiary); }
.ad-text { margin: 0; font-size: var(--fs-14); line-height: 1.7; }
.ad-attach {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  justify-self: start;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.04);
  font-size: var(--fs-13);
  color: var(--accent-to);
}
.ad-timeline { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.ad-step {
  display: grid;
  grid-template-columns: 10px 118px 48px auto minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  font-size: var(--fs-13);
}
.ad-dot { width: 8px; height: 8px; border-radius: 50%; background: rgba(255, 255, 255, 0.25); }
.ad-dot.hit { background: var(--accent-to); box-shadow: 0 0 10px rgba(var(--accent-rgb), 0.7); }
.ad-at { color: var(--text-tertiary); font-size: var(--fs-12); }
.ad-actor { color: var(--text-secondary); }
.ad-action { font-weight: 600; }
.ad-step-comment { color: var(--text-secondary); overflow-wrap: anywhere; }
@media (max-width: 640px) {
  .ad-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ad-step { grid-template-columns: 10px 1fr auto; }
  .ad-actor, .ad-step-comment { grid-column: 2 / -1; }
}
</style>
