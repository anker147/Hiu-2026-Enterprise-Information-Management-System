<script setup>
import { ref, computed } from 'vue';
import Segmented from './Segmented.vue';
import AppIcon from './AppIcon.vue';
import GlassButton from './GlassButton.vue';
import { useApprovalStore, STATUS_BADGE } from '../stores/approvals';
import { ROLES, PERMISSIONS, scopeOf, STATE_BADGE } from '../lib/permissions';
import { maskPhone, toShortDate } from '../lib/format';

/**
 * 员工详情抽屉（课程参考 §3.3）：基本信息 / 联系方式、岗位信息、入职记录、请假记录。
 * 用法：drawerRef.value.open(employee)；编辑事件交由父页面打开表单。
 */
defineProps({ canEdit: { type: Boolean, default: false } });
const emit = defineEmits(['edit']);

const approvals = useApprovalStore();
const el = ref(null);
const current = ref(null);
const tab = ref('base');
const showPhone = ref(false);

function open(employee) {
  current.value = employee;
  tab.value = 'base';
  showPhone.value = false;
  if (el.value && !el.value.open) el.value.showModal();
}
function close() {
  if (el.value?.open) el.value.close();
}
defineExpose({ open, close });

const emp = computed(() => current.value);
const role = computed(() => ROLES.find((r) => r.key === emp.value?.role));
const code = computed(() => String(emp.value?.id ?? 0).padStart(4, '0'));
const history = computed(() =>
  emp.value?.history?.length ? emp.value.history : [{ at: emp.value?.hired, text: '入职' }],
);
const leaves = computed(() => approvals.mine({ id: emp.value?.id }));
/** 该角色可访问的权限点数（全员默认持有的不重复计入） */
const permCount = computed(() => PERMISSIONS.filter((p) => scopeOf(emp.value?.role, p.key) !== null).length);
</script>

<template>
  <dialog ref="el" class="dr" aria-label="员工详情" @click.self="close" @close="current = null">
    <aside v-if="emp" class="dr-panel">
      <header class="dr-head">
        <span class="dr-avatar">{{ emp.name.slice(0, 1) }}</span>
        <div class="dr-who">
          <h2 class="dr-name">
            {{ emp.name }}
            <span class="badge" :class="STATE_BADGE[emp.state]">{{ emp.state }}</span>
          </h2>
          <p class="text-tertiary dr-sub">{{ emp.position }} · {{ role?.label }} · {{ emp.dept }}</p>
        </div>
        <button type="button" class="dr-x" aria-label="关闭" @click="close">
          <AppIcon name="close" :size="16" />
        </button>
      </header>

      <Segmented
        v-model="tab"
        :tabs="[
          { key: 'base', label: '基本信息' },
          { key: 'post', label: '岗位信息' },
          { key: 'history', label: '入职记录', badge: history.length || '' },
          { key: 'leave', label: '请假记录', badge: leaves.length || '' },
        ]"
      />

      <div class="dr-body">
        <dl v-if="tab === 'base'" class="dr-info-grid">
          <div class="dr-info"><dt>工号</dt><dd class="num">{{ code }}</dd></div>
          <div class="dr-info"><dt>登录账号</dt><dd class="num">{{ emp.username || '未开通' }}</dd></div>
          <div class="dr-info"><dt>在职状态</dt><dd>{{ emp.state }}</dd></div>
          <div class="dr-info"><dt>入职日期</dt><dd class="num">{{ emp.hired }}</dd></div>
          <div class="dr-info">
            <dt>手机号</dt>
            <dd class="num dr-phone">
              {{ showPhone ? emp.phone || '—' : maskPhone(emp.phone) }}
              <button
                v-if="emp.phone"
                type="button"
                class="dr-eye"
                :aria-label="showPhone ? '隐藏手机号' : '显示完整手机号'"
                @click="showPhone = !showPhone"
              >
                <AppIcon :name="showPhone ? 'eyeOff' : 'eye'" :size="14" />
              </button>
            </dd>
          </div>
          <div class="dr-info"><dt>邮箱</dt><dd>{{ emp.email || '—' }}</dd></div>
        </dl>

        <template v-else-if="tab === 'post'">
          <dl class="dr-info-grid">
            <div class="dr-info"><dt>所属部门</dt><dd>{{ emp.dept }}</dd></div>
            <div class="dr-info"><dt>岗位</dt><dd>{{ emp.position }}</dd></div>
            <div class="dr-info span-2"><dt>系统角色</dt><dd>{{ role?.label }} · {{ role?.desc }}</dd></div>
          </dl>
          <p class="dr-note">
            按权限基线可访问 {{ permCount }} 项功能权限；数据范围由角色决定（全局 / 本部门 / 仅本人），详见「系统管理 · 角色权限」。
          </p>
        </template>

        <ol v-else-if="tab === 'history'" class="dr-timeline">
          <li v-for="(h, i) in [...history].reverse()" :key="i" class="dr-tl">
            <span class="dr-tl-dot" :class="{ first: i === 0 }"></span>
            <span class="dr-tl-at num">{{ h.at }}</span>
            <span>{{ h.text }}</span>
          </li>
        </ol>

        <template v-else>
          <table v-if="leaves.length" class="g-table">
            <thead><tr><th>编号</th><th>类型</th><th>起止</th><th>天数</th><th>状态</th></tr></thead>
            <tbody>
              <tr v-for="a in leaves" :key="a.id">
                <td class="num text-secondary">{{ a.code }}</td>
                <td>{{ a.type }}</td>
                <td class="num text-secondary">{{ toShortDate(a.start) }} → {{ toShortDate(a.end) }}</td>
                <td class="num">{{ a.days }}</td>
                <td><span class="badge" :class="STATUS_BADGE[a.status]">{{ a.status }}</span></td>
              </tr>
            </tbody>
          </table>
          <p v-else class="dr-empty">暂无请假记录</p>
        </template>
      </div>

      <footer class="dr-foot">
        <GlassButton @click="close">关闭</GlassButton>
        <GlassButton v-if="canEdit" variant="primary" @click="emit('edit', emp)">编辑档案</GlassButton>
      </footer>
    </aside>
  </dialog>
</template>

<style scoped>
/* 抽屉铺满视口：自身即遮罩，点击空白处（dialog 自身）关闭 */
.dr {
  inset: 0;
  width: 100vw;
  height: 100vh;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: none;
  background: rgba(5, 8, 20, 0.58);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
  color: var(--text-primary);
}
.dr[open] { display: flex; justify-content: flex-end; }
.dr::backdrop { background: transparent; }
.dr-panel {
  display: flex;
  flex-direction: column;
  width: min(560px, 100vw);
  height: 100%;
  background: rgba(15, 20, 38, 0.92);
  border-left: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: -24px 0 70px rgba(0, 0, 0, 0.5);
  animation: dr-in 360ms var(--ease-spring);
}
@keyframes dr-in {
  from { transform: translateX(40px); opacity: 0; }
  to { transform: none; opacity: 1; }
}
.dr-head {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 22px 24px 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.dr-avatar {
  flex: none;
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--accent-from), var(--accent-to));
  color: #fff;
  font-size: var(--fs-20);
  font-weight: 700;
  box-shadow: 0 8px 26px rgba(var(--accent-rgb), 0.4);
}
.dr-who { flex: 1; min-width: 0; }
.dr-name {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: var(--fs-20);
  font-weight: 600;
}
.dr-sub { margin: 3px 0 0; font-size: var(--fs-13); }
.dr-x {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 8px;
  background: none;
  color: var(--text-tertiary);
  cursor: pointer;
  transition: all var(--dur-micro) var(--ease-standard);
}
.dr-x:hover { background: rgba(255, 255, 255, 0.08); color: var(--text-primary); }
.dr-panel > :deep(.seg) { align-self: flex-start; margin: 16px 24px 0; }
.dr-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 24px;
}
.dr-info-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin: 0;
}
.dr-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.07);
  background: rgba(255, 255, 255, 0.035);
}
.dr-info.span-2 { grid-column: span 2; }
.dr-info dt { font-size: var(--fs-12); color: var(--text-tertiary); }
.dr-info dd { margin: 0; font-size: var(--fs-14); font-weight: 500; overflow-wrap: anywhere; }
.dr-phone { display: flex; align-items: center; gap: 6px; }
.dr-eye {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 6px;
  background: none;
  color: var(--text-tertiary);
  cursor: pointer;
}
.dr-eye:hover { color: var(--accent-to); }
.dr-note {
  margin: 14px 0 0;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid rgba(var(--accent-rgb), 0.22);
  background: rgba(var(--accent-rgb), 0.08);
  color: var(--text-secondary);
  font-size: var(--fs-13);
  line-height: 1.7;
}
.dr-timeline { list-style: none; margin: 0; padding: 0; }
.dr-tl {
  position: relative;
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: 14px;
  padding: 0 0 18px 20px;
}
.dr-tl::before {
  content: "";
  position: absolute;
  left: 4px;
  top: 14px;
  bottom: 0;
  width: 1px;
  background: rgba(255, 255, 255, 0.1);
}
.dr-tl:last-child { padding-bottom: 0; }
.dr-tl:last-child::before { display: none; }
.dr-tl-dot {
  position: absolute;
  left: 0;
  top: 6px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.28);
}
.dr-tl-dot.first { background: var(--accent-to); box-shadow: 0 0 10px rgba(var(--accent-rgb), 0.7); }
.dr-tl-at { font-size: var(--fs-12); color: var(--text-tertiary); padding-top: 2px; }
.dr-empty { margin: 0; padding: 40px 0; text-align: center; color: var(--text-tertiary); }
.dr-foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 14px 24px 20px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}
@media (prefers-reduced-motion: reduce) {
  .dr-panel { animation: none; }
}
</style>
