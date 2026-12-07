<script setup>
import { ref, computed } from 'vue';
import { useRouter } from 'vue-router';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import Segmented from '../components/Segmented.vue';
import PaneSwitch from '../components/PaneSwitch.vue';
import AppIcon from '../components/AppIcon.vue';
import MicroSwitch from '../components/MicroSwitch.vue';
import AppPager from '../components/AppPager.vue';
import ThemePanel from '../components/ThemePanel.vue';
import EmptyState from '../components/EmptyState.vue';
import { useAppStore } from '../stores/app';
import { useToastStore } from '../stores/toast';
import { useOrgStore } from '../stores/org';
import { useApprovalStore } from '../stores/approvals';
import { useTaskStore } from '../stores/tasks';
import { useAttendanceStore } from '../stores/attendance';
import { toShortDate, maskPhone, toDateInput, monthLabel, addMonths, addDays, isWeekend } from '../lib/format';
import { compressImage } from '../lib/files';
import { usePagination } from '../lib/pagination';
import { hashSecret } from '../lib/hash';

/** 个人中心（PRD §4.9）：个人信息卡（含头像更换）+ 基础资料 + 页签区（申请 / 任务 / 签到 / 改密）+ 常驻考勤概览 */
const router = useRouter();
const store = useAppStore();
const toast = useToastStore();
const tab = ref('apps');
const themeDlg = ref(null); // 个性化（系统调色板）面板

// 数据源：共享 store（审批 / 任务 / 组织），与审批中心、任务中心、人员管理保持同一份数据
const org = useOrgStore();
const approvalStore = useApprovalStore();
const taskStore = useTaskStore();
const attendance = useAttendanceStore();
const myApps = computed(() => approvalStore.mine(store.user));
const myTasks = computed(() => taskStore.mine(store.user?.name));
const doneTasks = computed(() => myTasks.value.filter((t) => t.progress === 100).length);

// ── 我的申请：全部 / 已通过 / 已驳回 ──
const appFilters = [
  { key: 'all', label: '全部' },
  { key: 'passed', label: '已通过' },
  { key: 'rejected', label: '已驳回' },
];
const appFilter = ref('all');
const filteredApps = computed(() =>
  appFilter.value === 'all'
    ? myApps.value
    : myApps.value.filter((a) =>
        appFilter.value === 'passed' ? a.status === '已通过' : a.status === '已驳回',
      ),
);

// ── 我的任务：三态展示（待开始 / 进行中 / 已完成）──
function taskState(t) {
  if (t.progress >= 100 || t.status === '已完成') return '已完成';
  if (t.progress <= 0) return '待开始';
  return '进行中';
}
function taskStateClass(s) {
  return s === '已完成' ? 'pass' : s === '待开始' ? 'idle' : 'doing';
}
function appStateClass(s) {
  return s === '已通过' ? 'pass' : s === '已驳回' ? 'reject' : s === '待审批' ? 'doing' : 'idle';
}

// ── 基础资料（示例数据；接 API 后从 /api/v1/users/me 获取）──
const meEmployee = computed(() => org.employees.find((e) => e.id === store.user?.id) || org.employees[0]);
const profileMeta = computed(() => [
  { label: '手机号', value: maskPhone(meEmployee.value?.phone) },
  { label: '邮箱', value: meEmployee.value?.email || '—' },
  { label: '入职日期', value: meEmployee.value?.hired || '—' },
]);

// ── 近期考勤概览：数据来自考勤 store（与考勤页同源） ──
const TODAY = toDateInput();
const THIS_MONTH = TODAY.slice(0, 7);
const WEEKDAY = '日一二三四五六';
const weekdayOf = (iso) => WEEKDAY[new Date(`${iso}T00:00:00`).getDay()];
const monthSummary = computed(() => attendance.summaryOf(meEmployee.value, THIS_MONTH));
const monthRate = computed(() => monthSummary.value.rate);
const lateCount = computed(() => monthSummary.value.late);
const missCount = computed(() => monthSummary.value.missed);
// 近 7 天：每天取「截至当天的近 7 天签到率」，比单日 0 / 100 的折线更能看出趋势
const weekDays = computed(() => Array.from({ length: 7 }, (_, i) => addDays(TODAY, i - 6)));
const weekRates = computed(() => weekDays.value.map((d) => {
  let workdays = 0;
  let signed = 0;
  for (let k = 6; k >= 0; k -= 1) {
    const day = addDays(d, -k);
    if (isWeekend(day) || day > TODAY) continue;
    workdays += 1;
    if (attendance.timeOf(meEmployee.value, day)) signed += 1;
  }
  return workdays ? Math.round((signed / workdays) * 100) : 0;
}));
const weekLabels = computed(() => weekDays.value.map((d) => d.slice(5)));
const CHART_W = 600;
const CHART_H = 150;
const TOP = 12;
const BOTTOM = 18;
const weekPoints = computed(() => weekRates.value.map((v, i) => ({
  x: 20 + (i * (CHART_W - 40)) / (weekRates.value.length - 1),
  y: TOP + ((100 - v) / 100) * (CHART_H - TOP - BOTTOM),
  v,
  label: weekLabels.value[i],
})));
const weekLine = computed(() => weekPoints.value.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
const weekArea = computed(() => `20,${CHART_H - BOTTOM} ${weekLine.value} ${CHART_W - 20},${CHART_H - BOTTOM}`);

/* ── 我的签到（PRD §4.9）：按月回看个人打卡记录 ── */
const attMonth = ref(THIS_MONTH);
const isThisMonth = computed(() => attMonth.value === THIS_MONTH);
const attSummary = computed(() => attendance.summaryOf(meEmployee.value, attMonth.value));
const attRecords = computed(() =>
  attendance.monthOf(meEmployee.value, attMonth.value).filter((c) => !c.future && c.state !== 'rest'),
);
const ATT_PAGE = 6;
const { page: attPage, pageList: attPageList, total: attTotal, totalPages: attTotalPages, items: attRows } =
  usePagination(attRecords, ATT_PAGE, [attMonth]);
function shiftAttMonth(n) {
  attMonth.value = addMonths(attMonth.value, n);
}

/* ── 头像更换（PRD §4.11）：选图后前端 canvas 压缩为 512×512 JPEG，再走 PUT /api/v1/employees/{id}/avatar ── */
const myAvatar = computed(() => meEmployee.value?.avatar || '');
const avatarInput = ref(null);
const avatarBusy = ref(false);
const flipping = ref(false);
async function onAvatarPicked(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    toast.error('图片不能超过 5MB');
    return;
  }
  avatarBusy.value = true;
  try {
    const dataUrl = await compressImage(file);
    const res = await org.setAvatar(store.user.id, dataUrl, store.user);
    if (!res?.ok) return; // 失败文案已由 store 弹出，这里不再报成功
    flipping.value = false;
    requestAnimationFrame(() => {
      flipping.value = true; // 液态翻转动效（PRD §6.8 #12）
    });
    toast.success('头像已更新（已压缩为 512×512）');
  } catch (err) {
    toast.error(err?.message || '头像处理失败，请换一张试试');
  } finally {
    avatarBusy.value = false;
  }
}

function goAttendance() {
  router.push('/attendance');
}

// ── 修改密码（POST /api/v1/auth/password：服务端校验旧口令并重算 Argon2id 摘要） ──
const pwd = ref({ old: '', new: '', confirm: '' });
async function changePwd() {
  const { old: o, new: n, confirm: c } = pwd.value;
  if (!o || !n || !c) { toast.error('请填写完整'); return; }
  if (n.length < 8) { toast.error('新密码至少 8 位'); return; }
  if (n !== c) { toast.error('两次输入的新密码不一致'); return; }
  if (!(await store.verifyPassword(o))) { toast.error('当前密码不正确'); return; }
  const hash = await hashSecret(n);
  if (!hash) { toast.error('当前环境不支持修改密码（需 HTTPS 或 localhost）'); return; }
  // 提示与「回登录页重新登录」由 store 统一处理（服务端会吊销全部会话）
  org.setPassword(store.user.id, hash, store.user);
  pwd.value = { old: '', new: '', confirm: '' };
}

function onFx() {
  store.toggleFx();
  toast.info(store.fxOn ? '特效已开启' : '特效已关闭（粒子与 3D 已停用）');
}
</script>

<template>
  <div class="page me-page">
    <div class="page-head">
      <div>
        <h1 class="page-title">个人中心</h1>
        <p class="page-sub text-tertiary">账号安全 · 偏好设置 · 示例数据</p>
      </div>
    </div>

    <div class="me-grid">
      <!-- 左列：名片卡 + 基础资料 -->
      <div class="me-left">
        <GlassCard class="glass-panel profile-card" tilt :hoverable="false">
          <div class="card-head profile-head">
            <h2 class="card-title">基础信息</h2>
            <AppIcon name="user" :size="16" />
          </div>
          <div class="profile-avatar-wrap">
            <div class="profile-avatar" :class="{ flipping }">
              <img v-if="myAvatar" :src="myAvatar" alt="头像" />
              <template v-else>{{ (store.user?.name || '管理员').slice(0, 1) }}</template>
            </div>
            <button type="button" class="avatar-edit" :disabled="avatarBusy" @click="avatarInput.click()">
              <AppIcon name="camera" :size="13" /> {{ avatarBusy ? '处理中…' : '更换头像' }}
            </button>
            <input ref="avatarInput" type="file" accept="image/jpeg,image/png,image/webp" hidden @change="onAvatarPicked" />
          </div>
          <h2 class="profile-name">{{ store.user?.name || '管理员' }}</h2>
          <p class="text-tertiary profile-role">{{ store.user?.position || '系统管理员' }} · {{ store.user?.deptName || '管理部' }}</p>
          <div class="profile-stats">
            <div class="ps-item"><span class="ps-num num">{{ myTasks.length }}</span><span class="ps-label text-tertiary">任务</span></div>
            <div class="ps-item"><span class="ps-num num">{{ doneTasks }}</span><span class="ps-label text-tertiary">已完成</span></div>
            <div class="ps-item"><span class="ps-num num">{{ myApps.length }}</span><span class="ps-label text-tertiary">申请</span></div>
          </div>
          <div class="fx-row">
            <span class="text-secondary">界面特效（粒子 / 3D / 液态动效）</span>
            <MicroSwitch :model-value="store.fxOn" label="界面特效" @update:model-value="onFx" />
          </div>
          <div class="fx-row theme-row">
            <span class="text-secondary">界面配色（预设 / 自定义强调色）</span>
            <button type="button" class="glass-btn theme-btn" @click="themeDlg.open()">
              <AppIcon name="palette" :size="14" />
              个性化
            </button>
          </div>
          <ThemePanel ref="themeDlg" />
        </GlassCard>

        <GlassCard class="glass-panel meta-card" :hoverable="false" :delay="60">
          <div class="card-head">
            <h2 class="card-title">个人资料</h2>
            <AppIcon name="user" :size="16" />
          </div>
          <div class="meta-list">
            <div v-for="m in profileMeta" :key="m.label" class="meta-item">
              <span class="meta-label text-tertiary">{{ m.label }}</span>
              <span class="meta-value">{{ m.value }}</span>
            </div>
          </div>
        </GlassCard>
      </div>

      <!-- 右列：上半页签区 + 下半常驻考勤概览 -->
      <div class="me-right">
        <div class="tab-zone">
          <Segmented
            :model-value="tab"
            :tabs="[
              { key: 'apps', label: '我的申请', badge: myApps.length },
              { key: 'tasks', label: '我的任务', badge: myTasks.length },
              { key: 'attendance', label: '我的签到', badge: attSummary.signed },
              { key: 'pwd', label: '修改密码' },
            ]"
            @update:model-value="tab = $event"
          />

          <!-- 页签切换：新面板沿行进方向弹入（components/PaneSwitch.vue） -->
          <PaneSwitch :active="tab" :order="['apps', 'tasks', 'attendance', 'pwd']">
            <div :key="tab" class="pane-body">
            <!-- 我的申请 -->
            <GlassCard v-if="tab === 'apps'" class="glass-panel list-card" :hoverable="false">
              <div class="list-head">
                <h2 class="card-title">我的申请</h2>
                <div class="filter-group" role="group" aria-label="审批状态筛选">
                  <button
                    v-for="f in appFilters"
                    :key="f.key"
                    class="filter-btn"
                    :class="{ active: appFilter === f.key }"
                    @click="appFilter = f.key"
                  >{{ f.label }}</button>
                </div>
                <GlassButton variant="primary" class="list-go" @click="router.push('/approvals?tab=new')">
                  <AppIcon name="plus" :size="13" /> 发起申请
                </GlassButton>
              </div>
              <div v-pane-flash="appFilter" class="row-list">
                <div
                  v-for="(a, i) in filteredApps"
                  :key="a.id"
                  class="row-item"
                  :class="{ even: i % 2 === 1 }"
                >
                  <span class="badge accent row-type">{{ a.type }}</span>
                  <span class="row-main">
                    <span class="row-title num">{{ toShortDate(a.start) }} → {{ toShortDate(a.end) }} · {{ a.days }} 天</span>
                    <span class="row-sub text-tertiary">备注：{{ a.reason }}<template v-if="a.comment"> · 审批：{{ a.comment }}</template></span>
                  </span>
                  <span class="state-tag" :class="appStateClass(a.status)">{{ a.status }}</span>
                </div>
                <p v-if="!filteredApps.length" class="empty-tip text-tertiary">暂无相关申请记录</p>
              </div>
            </GlassCard>

            <!-- 我的任务 -->
            <GlassCard v-else-if="tab === 'tasks'" class="glass-panel list-card" :hoverable="false">
              <div class="list-head">
                <h2 class="card-title">我的任务</h2>
                <span class="list-count text-tertiary num">{{ doneTasks }} / {{ myTasks.length }} 已完成</span>
              </div>
              <div class="row-list">
                <div
                  v-for="(t, i) in myTasks"
                  :key="t.id"
                  class="row-item"
                  :class="{ even: i % 2 === 1 }"
                >
                  <span class="row-main">
                    <span class="row-title">{{ t.title }}</span>
                    <span class="row-sub text-tertiary">发布 {{ t.publisher }} · 进度 {{ t.progress }}%</span>
                  </span>
                  <span class="row-due num text-tertiary">{{ t.due }} 截止</span>
                  <span class="state-tag" :class="taskStateClass(taskState(t))">{{ taskState(t) }}</span>
                </div>
                <p v-if="!myTasks.length" class="empty-tip text-tertiary">暂无任务</p>
              </div>
            </GlassCard>

            <!-- 我的签到：按月回看个人打卡记录 -->
            <GlassCard v-else-if="tab === 'attendance'" class="glass-panel list-card" :hoverable="false">
              <div class="list-head">
                <h2 class="card-title">我的签到</h2>
                <div class="att-nav">
                  <button type="button" class="att-btn" aria-label="上个月" @click="shiftAttMonth(-1)">
                    <AppIcon name="chevronLeft" :size="13" />
                  </button>
                  <span class="num att-month">{{ monthLabel(attMonth) }}</span>
                  <button type="button" class="att-btn" aria-label="下个月" :disabled="isThisMonth" @click="shiftAttMonth(1)">
                    <AppIcon name="chevron" :size="13" />
                  </button>
                  <GlassButton variant="primary" class="list-go" @click="goAttendance">
                    <AppIcon name="clock" :size="13" /> 去签到
                  </GlassButton>
                </div>
              </div>
              <div v-pane-flash="'att|' + attPage" class="row-list">
                <div v-for="(c, i) in attRows" :key="c.date" class="row-item" :class="{ even: i % 2 === 1 }">
                  <span class="state-tag" :class="c.state === 'ok' ? 'pass' : 'reject'">{{ c.state === 'ok' ? '已签' : '缺卡' }}</span>
                  <span class="row-main">
                    <span class="row-title num">{{ c.date }} · 周{{ weekdayOf(c.date) }}<template v-if="c.date === TODAY"> · 今天</template></span>
                    <span class="row-sub text-tertiary">
                      {{ c.state === 'ok' ? (c.time > '09:00' ? '迟到签到' : '准时签到') : '当日无签到记录' }}
                    </span>
                  </span>
                  <span class="row-due num">{{ c.state === 'ok' ? c.time : '—' }}</span>
                </div>
              </div>
              <EmptyState v-if="!attRows.length" compact icon="calendar" title="这个月还没有签到记录" hint="切到上个月可以回看历史记录" />
              <AppPager
                v-model:page="attPage"
                :page-list="attPageList"
                :total="attTotal"
                :total-pages="attTotalPages"
                :page-size="ATT_PAGE"
              />
            </GlassCard>

            <!-- 修改密码 -->
            <GlassCard v-else class="glass-panel pwd-card" :hoverable="false">
              <div class="card-head">
                <h2 class="card-title">修改密码</h2>
                <AppIcon name="logout" :size="16" />
              </div>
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
          </PaneSwitch>
        </div>

        <!-- 常驻：近期考勤概览（不随页签切换） -->
        <GlassCard class="glass-panel overview-card" :hoverable="false" :delay="120">
          <div class="card-head">
            <div>
              <h2 class="card-title">近期考勤概览</h2>
              <p class="card-sub text-tertiary">{{ monthLabel(THIS_MONTH) }} · 个人考勤数据</p>
            </div>
            <span class="badge accent">本月</span>
          </div>

          <div class="metric-row">
            <div class="metric-card blue">
              <span class="metric-label">本月签到率</span>
              <div><span class="metric-value num">{{ monthRate }}</span><span class="metric-unit">%</span></div>
              <span class="metric-hint text-tertiary">已过工作日 {{ monthSummary.workdays }} 天</span>
            </div>
            <div class="metric-card amber">
              <span class="metric-label">本月迟到次数</span>
              <div><span class="metric-value num">{{ lateCount }}</span><span class="metric-unit">次</span></div>
              <span class="metric-hint text-tertiary">09:00 后签到计为迟到</span>
            </div>
            <div class="metric-card red">
              <span class="metric-label">本月缺卡次数</span>
              <div><span class="metric-value num">{{ missCount }}</span><span class="metric-unit">次</span></div>
              <span class="metric-hint text-tertiary">明细见「我的签到」</span>
            </div>
          </div>

          <div class="chart-block">
            <div class="chart-head text-tertiary">
              <span>近 7 天个人签到率<span class="chart-note">（滚动 7 天）</span></span>
              <span class="num chart-latest">{{ weekRates[weekRates.length - 1] }}%</span>
            </div>
            <svg class="mini-chart" viewBox="0 0 600 150" preserveAspectRatio="none" role="img" aria-label="近七天个人签到率折线图">
              <defs>
                <linearGradient id="me-week-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" style="stop-color: var(--me-hi)" stop-opacity="0.32" />
                  <stop offset="100%" style="stop-color: var(--me-hi)" stop-opacity="0" />
                </linearGradient>
              </defs>
              <line v-for="g in 3" :key="g" x1="0" :y1="(g * CHART_H) / 4" :x2="CHART_W" :y2="(g * CHART_H) / 4"
                stroke="rgba(255,255,255,0.08)" stroke-dasharray="4 6" />
              <polygon :points="weekArea" fill="url(#me-week-fill)" />
              <polyline :points="weekLine" fill="none" style="stroke: var(--me-hi)" stroke-width="2.5"
                stroke-linejoin="round" stroke-linecap="round" />
              <circle v-for="p in weekPoints" :key="p.label" :cx="p.x" :cy="p.y" r="3.4" style="fill: var(--ink-panel); stroke: var(--me-hi)" stroke-width="2" />
            </svg>
            <div class="chart-x text-tertiary num">
              <span v-for="l in weekLabels" :key="l">{{ l }}</span>
            </div>
          </div>

          <button type="button" class="ov-link" @click="goAttendance">
            <AppIcon name="arrow" :size="14" /> 前往考勤签到页，查看打卡明细
          </button>
        </GlassCard>
      </div>
    </div>
  </div>
</template>

<style scoped>
@import './page.css';

.me-page {
  --me-radius: 12px;
  --me-pass: #27C275;
  --me-reject: #F56C6C;
  --me-hi: var(--accent-2);
  /* 占满 app-main 的可视高度：100vh - 顶栏/内边距；左栏两卡均分此高度 */
  height: calc(100vh - 88px);
  min-height: 800px;
}

/* 页面标题：蓝白渐变 + 轻微发光（与统计分析、组织架构一致） */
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
  filter: drop-shadow(0 2px 10px rgba(var(--accent-rgb), 0.35));
}
.page-sub {
  margin: 7px 0 0;
  font-size: 12px;
  letter-spacing: 0.3px;
  color: rgba(242, 245, 250, 0.36);
}

/* 统一卡片配方：深色蓝调 + 毛玻璃 + 柔和阴影 + hover 提亮（对齐考勤页） */
.me-grid .glass-panel {
  padding: 20px !important;
  border-radius: var(--me-radius);
  border: 1px solid rgba(255, 255, 255, 0.10);
  background: linear-gradient(155deg, rgba(var(--accent-deep-rgb), 0.52), rgba(var(--accent-deep-4-rgb), 0.55));
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  box-shadow: 0 10px 30px rgba(4, 10, 26, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  transition: background var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard),
    box-shadow var(--dur-micro) var(--ease-standard);
}
.me-grid .glass-panel:hover {
  background: linear-gradient(155deg, rgba(var(--accent-deep-2-rgb), 0.72), rgba(var(--accent-deep-3-rgb), 0.68));
  border-color: rgba(255, 255, 255, 0.16);
  box-shadow: 0 14px 38px rgba(4, 10, 26, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.12);
}

/* 卡片通用标题：蓝白渐变 + 轻微发光 */
.card-title {
  margin: 0;
  font-size: var(--fs-16);
  font-weight: 700;
  letter-spacing: 0.3px;
  background: linear-gradient(100deg, #FFFFFF 0%, var(--accent-tint-2) 55%, var(--accent-soft-2) 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;
  filter: drop-shadow(0 1px 8px rgba(var(--accent-rgb), 0.32));
}
.card-sub { margin: 4px 0 0; font-size: var(--fs-12); }
.card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--sp-3);
  color: var(--accent-to);
}

/* ── 整体栅格：左 320px + 右自适应，等高占满可视区 ── */
.me-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  gap: var(--card-gap);
  align-items: stretch;
}
/* 左栏：两卡均分可视高度，本栏不出现纵向滚动 */
.me-left {
  display: grid;
  grid-template-rows: 1fr 1fr;
  gap: var(--card-gap);
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}
/* 右栏：内容超出时独立纵向滚动 */
.me-right {
  display: flex;
  flex-direction: column;
  gap: var(--card-gap);
  min-height: 0;
  min-width: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding-right: 4px;
}

/* ── 左列卡片1：基础信息 ── */
.profile-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  min-height: 0;
  overflow: hidden;
}
.profile-head { align-self: stretch; }
.profile-avatar {
  width: 66px;
  height: 66px;
  flex: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 26px;
  font-weight: 700;
  color: #fff;
  background: linear-gradient(135deg, var(--accent-from), var(--accent-to));
  box-shadow: 0 8px 30px rgba(var(--accent-rgb), 0.4);
}
.profile-avatar-wrap { position: relative; flex: none; perspective: 400px; }
.profile-avatar { overflow: hidden; }
.profile-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
.profile-avatar.flipping { animation: avatar-flip 640ms var(--ease-spring); }
@keyframes avatar-flip {
  from { transform: rotateY(90deg); opacity: 0.3; }
  to { transform: rotateY(0deg); opacity: 1; }
}
/* 悬浮名片卡时出现「更换头像」（PRD §6.8 #12） */
.avatar-edit {
  position: absolute;
  left: 50%;
  bottom: -6px;
  transform: translateX(-50%) translateY(6px);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 10px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 999px;
  background: rgba(var(--ink-panel-rgb), 0.94);
  color: var(--text-primary);
  font-size: 11px;
  font-family: inherit;
  white-space: nowrap;
  cursor: pointer;
  opacity: 0;
  transition: opacity var(--dur-micro) var(--ease-standard), transform var(--dur-micro) var(--ease-standard);
}
.profile-card:hover .avatar-edit,
.avatar-edit:focus-visible { opacity: 1; transform: translateX(-50%) translateY(0); }
.avatar-edit:disabled { cursor: progress; }
.profile-name {
  margin: 2px 0 0;
  font-size: var(--fs-20);
  font-weight: 700;
  letter-spacing: 0.4px;
  background: linear-gradient(100deg, #FFFFFF 0%, var(--accent-tint-2) 55%, var(--accent-soft-2) 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;
  filter: drop-shadow(0 1px 10px rgba(var(--accent-rgb), 0.38));
}
.profile-role { margin: 0; font-size: var(--fs-13); }
.profile-stats {
  display: flex;
  justify-content: space-around;
  width: 100%;
  flex: none;
  margin: 12px 0 4px;
  padding: 12px 0;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.ps-item { display: flex; flex-direction: column; align-items: center; gap: 3px; }
.ps-num { font-size: var(--fs-20); font-weight: 700; }
.ps-label { font-size: var(--fs-12); }
.theme-row {
  margin-top: 0;
  padding-top: 10px;
  border-top: none;
}
.theme-btn {
  gap: 5px;
  min-width: 0;
  padding: 5px 12px;
  font-size: var(--fs-12);
}
.fx-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  margin-top: auto;
  padding-top: 14px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  font-size: var(--fs-12);
}

/* ── 左列卡片2：个人资料（撑满卡片高度，纵向分布） ── */
.meta-card { display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
.meta-list {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: space-evenly;
  margin-top: 8px;
}
.meta-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid transparent;
  transition: background var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard);
  font-size: var(--fs-13);
}
.meta-item:hover { background: rgba(255, 255, 255, 0.05); border-color: rgba(255, 255, 255, 0.08); }
.meta-label { flex: none; font-size: var(--fs-12); }
.meta-value { color: var(--text-primary); font-size: var(--fs-14); font-weight: 600; }

/* ── 我的签到：月份切换 ── */
.att-nav { display: inline-flex; align-items: center; gap: 6px; }
.att-month { min-width: 96px; text-align: center; font-size: var(--fs-13); font-weight: 600; color: var(--text-primary); }
.att-btn {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border: 1px solid var(--glass-border);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all var(--dur-micro) var(--ease-standard);
}
.att-btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.09); color: var(--text-primary); }
.att-btn:disabled { opacity: 0.35; cursor: not-allowed; }
.chart-note { margin-left: 4px; color: var(--text-tertiary); font-weight: 400; }

/* ── 右列上半：页签区 ── */
.tab-zone { display: flex; flex-direction: column; gap: var(--card-gap); flex: none; }
.list-card { min-height: 264px; }
.list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  padding-bottom: var(--sp-3);
  margin-bottom: var(--sp-2);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.list-count { font-size: var(--fs-12); white-space: nowrap; }
.list-go { min-width: 0; padding: 6px 12px; font-size: var(--fs-12); flex: none; }

/* 筛选按钮组（与统计分析页一致） */
.filter-group {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border-radius: 10px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.04);
}
.filter-btn {
  padding: 5px 12px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--fs-12);
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: all var(--dur-micro) var(--ease-standard);
}
.filter-btn:hover { background: rgba(255, 255, 255, 0.07); color: var(--text-primary); }
.filter-btn.active {
  background: rgba(var(--accent-deep-rgb), 0.65);
  color: var(--text-primary);
  box-shadow: inset 0 0 0 1px rgba(var(--accent-rgb), 0.45);
}

/* 列表行：隔行浅底色 + hover 高亮 */
.row-list { display: flex; flex-direction: column; gap: 2px; }
.row-item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  font-size: var(--fs-13);
  transition: background var(--dur-micro) var(--ease-standard);
}
.row-item.even { background: rgba(255, 255, 255, 0.028); }
.row-item:hover { background: rgba(var(--accent-rgb), 0.10); }
.row-type { justify-self: start; }
.row-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.row-title { font-weight: 600; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row-sub { font-size: var(--fs-12); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row-due { font-size: var(--fs-12); white-space: nowrap; }

/* 状态标签：统一配色 */
.state-tag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 3px 10px;
  border-radius: var(--radius-tag);
  font-size: var(--fs-12);
  font-weight: 600;
  white-space: nowrap;
}
.state-tag.pass { color: var(--me-pass); background: rgba(39, 194, 117, 0.14); }
.state-tag.reject { color: var(--me-reject); background: rgba(245, 108, 108, 0.14); }
.state-tag.doing { color: var(--accent-soft); background: rgba(var(--accent-rgb), 0.16); }
.state-tag.idle { color: var(--text-tertiary); background: rgba(255, 255, 255, 0.06); }
.empty-tip { margin: 0; padding: 28px 0; text-align: center; font-size: var(--fs-13); }

/* ── 修改密码 ── */
.pwd-card { display: flex; flex-direction: column; gap: 14px; }
.f-field { display: flex; flex-direction: column; gap: 6px; }
.f-label { font-size: var(--fs-13); }
.pwd-btn { align-self: flex-end; }
.pwd-tip { margin: 0; font-size: var(--fs-12); }

/* ── 右列下半：常驻考勤概览（不随页签切换，随右栏一起滚动） ── */
.overview-card { flex: none; display: flex; flex-direction: column; }
.metric-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-top: 14px;
}
.metric-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px;
  border-radius: 10px;
  border: 1px solid var(--glass-border);
  background: linear-gradient(150deg, rgba(var(--accent-deep-rgb), 0.28), rgba(255, 255, 255, 0.035));
  transition: background var(--dur-micro) var(--ease-standard),
    border-color var(--dur-micro) var(--ease-standard);
}
.metric-card:hover { background: rgba(var(--accent-deep-rgb), 0.38); border-color: rgba(255, 255, 255, 0.18); }
.metric-label { font-size: var(--fs-12); color: var(--text-tertiary); }
.metric-value { font-size: var(--fs-32); font-weight: 700; line-height: 1.2; color: var(--text-primary); }
.metric-unit { margin-left: 5px; font-size: var(--fs-13); color: var(--text-secondary); }
.metric-hint { font-size: var(--fs-12); }
.metric-card.blue .metric-value { color: var(--accent-soft-4); }
.metric-card.amber .metric-value { color: #F5A623; }
.metric-card.red .metric-value { color: var(--me-reject); }

.chart-block {
  flex: none;
  display: flex;
  flex-direction: column;
  margin-top: 14px;
  padding: 14px;
  border-radius: 10px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.035);
}
.chart-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  font-size: var(--fs-12);
}
.chart-latest { font-size: var(--fs-14); font-weight: 700; color: var(--me-hi); }
.mini-chart { display: block; width: 100%; height: 120px; margin-top: 8px; }
.chart-x { display: flex; justify-content: space-between; font-size: var(--fs-12); margin-top: 2px; }
.ov-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
  margin-top: 12px;
  padding: 8px 12px;
  border: 1px solid rgba(var(--accent-rgb), 0.28);
  border-radius: 9px;
  background: rgba(var(--accent-rgb), 0.10);
  color: var(--accent-to);
  font-family: inherit;
  font-size: var(--fs-12);
  cursor: pointer;
  transition: all var(--dur-micro) var(--ease-standard);
}
.ov-link:hover { background: rgba(var(--accent-rgb), 0.20); border-color: rgba(var(--accent-rgb), 0.5); color: #FFFFFF; }

/* 窄屏：取消可视高度约束，两栏改为自然流，避免内容裁切 */
@media (max-width: 1100px) {
  .me-page { height: auto; min-height: 0; }
  .me-grid { grid-template-columns: 1fr; }
  .me-left { grid-template-rows: auto auto; overflow: visible; }
  .profile-card, .meta-card { min-height: 340px; }
  .me-right { overflow: visible; padding-right: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .profile-avatar.flipping { animation: none; }
}
@media (max-width: 640px) {
  .metric-row { grid-template-columns: 1fr; }
  .list-head { flex-direction: column; align-items: flex-start; }
  .row-item { grid-template-columns: 1fr auto; }
  .row-due { grid-column: 1 / -1; }
}
</style>
