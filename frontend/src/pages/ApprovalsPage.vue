<script setup>
import { ref } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import Segmented from '../components/Segmented.vue';
import AppIcon from '../components/AppIcon.vue';
import { useToastStore } from '../stores/toast';
import { approvals } from '../mock/data';

/** 审批中心（PRD §4.5）：发起 / 待审批 / 我的申请——示例数据；员工不能审批自己（服务端强校验） */
const toast = useToastStore();
const tab = ref('pending');
const pending = ref([...approvals.pending]);
const mine = ref([...approvals.mine]);

const TYPE_BADGE = { 年假: 'accent', 事假: 'warning', 病假: 'danger', 串休: 'success', 婚假: 'success' };

function decide(item, pass) {
  item.state = pass ? '已通过' : '已驳回';
  if (!pass && !item.comment) item.comment = '请补充材料后重新提交';
  pending.value = pending.value.filter((p) => p.id !== item.id);
  toast.success(pass ? `已通过 ${item.name} 的${item.type}申请` : `已驳回 ${item.name} 的${item.type}申请`);
}

const form = ref({ type: '年假', start: '', end: '', reason: '' });
function submit() {
  if (!form.value.start || !form.value.end || !form.value.reason) {
    toast.error('请完整填写起止日期与事由');
    return;
  }
  mine.value.unshift({
    id: Date.now(),
    name: '于航',
    ...form.value,
    days: 1,
    state: '审批中',
    comment: '',
  });
  toast.success('申请已提交，等待审批');
  form.value = { type: '年假', start: '', end: '', reason: '' };
  tab.value = 'mine';
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">审批中心</h1>
        <p class="page-sub text-tertiary">单级审批 · 管理员可审批全部 · 示例数据</p>
      </div>
    </div>

    <Segmented
      :model-value="tab"
      :tabs="[
        { key: 'new', label: '发起申请' },
        { key: 'pending', label: '待我审批', badge: pending.length },
        { key: 'mine', label: '我的申请', badge: mine.length },
      ]"
      @update:model-value="tab = $event"
    />

    <!-- 发起申请 -->
    <GlassCard v-if="tab === 'new'" class="form-card" :hoverable="false">
      <div class="form-grid">
        <label class="f-field">
          <span class="f-label text-secondary">申请类型</span>
          <select v-model="form.type" class="glass-input">
            <option>串休</option><option>年假</option><option>事假</option><option>病假</option><option>婚假</option>
          </select>
        </label>
        <label class="f-field">
          <span class="f-label text-secondary">开始日期</span>
          <input v-model="form.start" type="date" class="glass-input" />
        </label>
        <label class="f-field">
          <span class="f-label text-secondary">截止日期</span>
          <input v-model="form.end" type="date" class="glass-input" />
        </label>
        <label class="f-field span-2">
          <span class="f-label text-secondary">申请事由</span>
          <input v-model="form.reason" class="glass-input" placeholder="简要说明事由（必填）" />
        </label>
      </div>
      <GlassButton variant="primary" class="submit-btn" @click="submit">提交申请</GlassButton>
    </GlassCard>

    <!-- 待我审批 -->
    <div v-if="tab === 'pending'" class="ap-grid">
      <GlassCard v-for="(a, i) in pending" :key="a.id" class="ap-card" :delay="i * 35">
        <div class="ap-top">
          <span class="avatar-dot">{{ a.name.slice(0, 1) }}</span>
          <div class="ap-who">
            <strong>{{ a.name }}</strong>
            <span class="text-tertiary ap-range num">{{ a.start }} → {{ a.end }} · {{ a.days }} 天</span>
          </div>
          <span class="badge" :class="TYPE_BADGE[a.type]">{{ a.type }}</span>
        </div>
        <p class="ap-reason text-secondary">{{ a.reason }}</p>
        <div class="ap-ops">
          <GlassButton variant="glass" class="ap-btn" @click="decide(a, false)">驳回</GlassButton>
          <GlassButton variant="primary" class="ap-btn" @click="decide(a, true)">通过</GlassButton>
        </div>
      </GlassCard>
      <GlassCard v-if="!pending.length" class="ap-card empty" :hoverable="false">
        <p class="text-tertiary">全部处理完毕 🎉</p>
      </GlassCard>
    </div>

    <!-- 我的申请 -->
    <div v-if="tab === 'mine'" class="ap-grid">
      <GlassCard v-for="(a, i) in mine" :key="a.id" class="ap-card" :delay="i * 35">
        <div class="ap-top">
          <span class="badge" :class="TYPE_BADGE[a.type]">{{ a.type }}</span>
          <span class="text-tertiary ap-range num">{{ a.start }} → {{ a.end }} · {{ a.days }} 天</span>
          <span
            class="badge"
            :class="a.state === '已通过' ? 'success' : a.state === '已驳回' ? 'danger' : 'accent'"
            style="margin-left: auto"
          >{{ a.state }}</span>
        </div>
        <p class="ap-reason text-secondary">{{ a.reason }}</p>
        <p v-if="a.comment" class="ap-comment text-tertiary">
          <AppIcon name="notice" :size="12" /> 审批意见：{{ a.comment }}
        </p>
      </GlassCard>
    </div>
  </div>
</template>

<style scoped>
@import './page.css';
.form-card { max-width: 760px; }
.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.f-field { display: flex; flex-direction: column; gap: 6px; }
.f-field.span-2 { grid-column: span 2; }
.f-label { font-size: var(--fs-13); }
.submit-btn { margin-top: 16px; }
.ap-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: var(--card-gap);
}
.ap-card.empty { text-align: center; padding: 40px 0 !important; }
.ap-top { display: flex; align-items: center; gap: 10px; }
.ap-who { display: flex; flex-direction: column; }
.ap-range { font-size: var(--fs-12); }
.ap-reason { margin: 12px 0 0; font-size: var(--fs-13); }
.ap-comment {
  margin: 8px 0 0;
  padding: 7px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.045);
  font-size: var(--fs-12);
  display: flex;
  align-items: center;
  gap: 6px;
}
.ap-ops {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}
.ap-btn { min-width: 0; padding: 7px 16px; font-size: var(--fs-13); }
</style>
