<script setup>
import { ref, computed } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import Segmented from '../components/Segmented.vue';
import AppIcon from '../components/AppIcon.vue';
import { useToastStore } from '../stores/toast';
import { tasks } from '../mock/data';

/** 任务中心（PRD §4.4）：我的任务 / 全部任务（admin 全局）——示例数据 */
const toast = useToastStore();
const tab = ref('mine');
const list = computed(() => (tab.value === 'mine' ? tasks.filter((t) => t.assignee === '于航') : tasks));

const statusBadge = (s) => (s === '已完成' ? 'success' : s === '已逾期' ? 'danger' : 'accent');

function publish() {
  toast.info('发布任务（mock）——待接 POST /api/v1/tasks');
}
function report(t) {
  t.progress = Math.min(100, t.progress + 20);
  if (t.progress === 100) t.status = '已完成';
  toast.success(`「${t.title}」进度已上报 ${t.progress}%`);
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">任务中心</h1>
        <p class="page-sub text-tertiary">{{ list.length }} 条任务 · 示例数据</p>
      </div>
      <GlassButton variant="primary" @click="publish"><AppIcon name="plus" :size="14" /> 发布任务</GlassButton>
    </div>

    <Segmented
      :model-value="tab"
      :tabs="[
        { key: 'mine', label: '我的任务', badge: tasks.filter(t => t.assignee === '于航').length },
        { key: 'all', label: '全部任务', badge: tasks.length },
      ]"
      @update:model-value="tab = $event"
    />

    <div class="task-grid">
      <GlassCard v-for="(t, i) in list" :key="t.id" class="task-card" :delay="i * 35">
        <div class="task-top">
          <h2 class="task-name">{{ t.title }}</h2>
          <span class="badge" :class="statusBadge(t.status)">{{ t.status }}</span>
        </div>
        <div class="task-meta text-tertiary">
          <span><AppIcon name="user" :size="12" /> {{ t.assignee }}</span>
          <span>{{ t.dept }}</span>
          <span>发布人 {{ t.publisher }}</span>
        </div>
        <div class="task-range text-tertiary num">
          <AppIcon name="clock" :size="12" /> {{ t.start }} → {{ t.due }}
        </div>
        <div class="bar"><div class="bar-fill" :style="{ width: t.progress + '%' }"></div></div>
        <div class="task-foot">
          <span class="num progress-num">{{ t.progress }}%</span>
          <GlassButton
            v-if="t.progress < 100"
            variant="glass"
            class="report-btn"
            @click="report(t)"
          >上报进度</GlassButton>
          <span v-else class="done-mark"><AppIcon name="checkin" :size="13" /> 已完成</span>
        </div>
      </GlassCard>
    </div>
  </div>
</template>

<style scoped>
@import './page.css';
.task-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: var(--card-gap);
}
.task-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.task-name {
  margin: 0;
  font-size: var(--fs-14);
  font-weight: 600;
  line-height: 1.45;
}
.task-meta {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  margin: 10px 0 4px;
  font-size: var(--fs-12);
}
.task-meta span { display: inline-flex; align-items: center; gap: 4px; }
.task-range {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin: 4px 0 12px;
  font-size: var(--fs-12);
}
.bar {
  height: 7px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.07);
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  border-radius: 4px;
  background: var(--accent);
  transition: width 600ms var(--ease-spring);
}
.task-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
}
.progress-num { font-size: var(--fs-13); color: var(--accent-to); font-weight: 600; }
.report-btn { min-width: 0; padding: 6px 12px; font-size: var(--fs-12); }
.done-mark {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--success);
  font-size: var(--fs-12);
}
</style>
