<script setup>
import { ref, computed } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import Segmented from '../components/Segmented.vue';
import AppIcon from '../components/AppIcon.vue';
import MicroSwitch from '../components/MicroSwitch.vue';
import { useAppStore } from '../stores/app';
import { useToastStore } from '../stores/toast';
import { approvals, tasks } from '../mock/data';

/** 个人中心（PRD §4.9）：名片卡 + 改密 + 快捷回顾 + 特效开关 */
const store = useAppStore();
const toast = useToastStore();
const tab = ref('apps');

const myApps = approvals.mine;
const myTasks = tasks.filter((t) => t.assignee === '于航');
const doneTasks = computed(() => myTasks.filter((t) => t.progress === 100).length);

const pwd = ref({ old: '', new: '', confirm: '' });
function changePwd() {
  const { old: o, new: n, confirm: c } = pwd.value;
  if (!o || !n || !c) { toast.error('请填写完整'); return; }
  if (n.length < 8) { toast.error('新密码至少 8 位'); return; }
  if (n !== c) { toast.error('两次输入的新密码不一致'); return; }
  pwd.value = { old: '', new: '', confirm: '' };
  toast.success('密码已更新，全部在线会话已吊销（mock）——待接 POST /api/v1/auth/password');
}

function onFx() {
  store.toggleFx();
  toast.info(store.fxOn ? '特效已开启' : '特效已关闭（粒子与 3D 已停用）');
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">个人中心</h1>
        <p class="page-sub text-tertiary">账号安全 · 偏好设置 · 示例数据</p>
      </div>
    </div>

    <div class="me-grid">
      <!-- 名片卡 -->
      <GlassCard class="profile-card" tilt :hoverable="false">
        <div class="profile-avatar">{{ (store.user?.name || '?').slice(0, 1) }}</div>
        <h2 class="profile-name">{{ store.user?.name }}</h2>
        <p class="text-tertiary profile-role">{{ store.user?.position }} · {{ store.user?.deptName }}</p>
        <div class="profile-stats">
          <div class="ps-item"><span class="ps-num num">{{ myTasks.length }}</span><span class="ps-label text-tertiary">任务</span></div>
          <div class="ps-item"><span class="ps-num num">{{ doneTasks.length }}</span><span class="ps-label text-tertiary">已完成</span></div>
          <div class="ps-item"><span class="ps-num num">{{ myApps.length }}</span><span class="ps-label text-tertiary">申请</span></div>
        </div>
        <div class="fx-row">
          <span class="text-secondary">界面特效（粒子 / 3D / 液态动效）</span>
          <MicroSwitch :model-value="store.fxOn" label="界面特效" @update:model-value="onFx" />
        </div>
      </GlassCard>

      <!-- 右侧页签 -->
      <div class="me-right">
        <Segmented
          :model-value="tab"
          :tabs="[
            { key: 'apps', label: '我的申请', badge: myApps.length },
            { key: 'tasks', label: '我的任务', badge: myTasks.length },
            { key: 'pwd', label: '修改密码' },
          ]"
          @update:model-value="tab = $event"
        />

        <GlassCard v-if="tab === 'apps'" class="list-card" :hoverable="false">
          <div v-for="a in myApps" :key="a.id" class="row-item">
            <span class="badge accent">{{ a.type }}</span>
            <span class="row-main text-secondary">{{ a.start }} → {{ a.end }} · {{ a.reason }}</span>
            <span class="badge" :class="a.state === '已通过' ? 'success' : a.state === '已驳回' ? 'danger' : 'accent'">{{ a.state }}</span>
          </div>
        </GlassCard>

        <GlassCard v-if="tab === 'tasks'" class="list-card" :hoverable="false">
          <div v-for="t in myTasks" :key="t.id" class="row-item">
            <span class="row-main">{{ t.title }}</span>
            <span class="num text-tertiary">{{ t.due }}</span>
            <span class="badge" :class="t.status === '已完成' ? 'success' : t.status === '已逾期' ? 'danger' : 'accent'">{{ t.progress }}%</span>
          </div>
        </GlassCard>

        <GlassCard v-if="tab === 'pwd'" class="pwd-card" :hoverable="false">
          <label class="f-field">
            <span class="f-label text-secondary">当前密码</span>
            <input v-model="pwd.old" type="password" class="glass-input" autocomplete="current-password" />
          </label>
          <label class="f-field">
            <span class="f-label text-secondary">新密码（≥ 8 位）</span>
            <input v-model="pwd.new" type="password" class="glass-input" autocomplete="new-password" />
          </label>
          <label class="f-field">
            <span class="f-label text-secondary">确认新密码</span>
            <input v-model="pwd.confirm" type="password" class="glass-input" autocomplete="new-password" />
          </label>
          <GlassButton variant="primary" class="pwd-btn" @click="changePwd">更新密码</GlassButton>
          <p class="text-tertiary pwd-tip">改密后所有在线会话将即时吊销（PRD §8.1）</p>
        </GlassCard>
      </div>
    </div>
  </div>
</template>

<style scoped>
@import './page.css';
.me-grid {
  display: grid;
  grid-template-columns: 300px 1fr;
  gap: var(--card-gap);
  align-items: start;
}
@media (max-width: 1100px) { .me-grid { grid-template-columns: 1fr; } }

.profile-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 30px 22px !important;
}
.profile-avatar {
  width: 76px;
  height: 76px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 30px;
  font-weight: 700;
  color: #fff;
  background: linear-gradient(135deg, #5B8CFF, #38BDF8);
  box-shadow: 0 8px 30px rgba(91, 140, 255, 0.4);
}
.profile-name { margin: 6px 0 0; font-size: var(--fs-20); font-weight: 600; }
.profile-role { margin: 0; font-size: var(--fs-13); }
.profile-stats {
  display: flex;
  justify-content: space-around;
  width: 100%;
  margin: 18px 0 8px;
  padding: 14px 0;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.ps-item { display: flex; flex-direction: column; align-items: center; gap: 3px; }
.ps-num { font-size: var(--fs-20); font-weight: 700; }
.ps-label { font-size: var(--fs-12); }
.fx-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  font-size: var(--fs-12);
}
.me-right { display: flex; flex-direction: column; gap: var(--card-gap); }
.list-card { padding: var(--sp-2) var(--sp-3) !important; }
.row-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 4px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.045);
  font-size: var(--fs-13);
}
.row-item:last-child { border-bottom: none; }
.row-main { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pwd-card { display: flex; flex-direction: column; gap: 14px; max-width: 460px; }
.f-field { display: flex; flex-direction: column; gap: 6px; }
.f-label { font-size: var(--fs-13); }
.pwd-btn { align-self: flex-end; }
.pwd-tip { margin: 0; font-size: var(--fs-12); }
</style>
