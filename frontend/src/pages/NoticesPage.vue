<script setup>
import { ref, computed } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import Segmented from '../components/Segmented.vue';
import AppIcon from '../components/AppIcon.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { useToastStore } from '../stores/toast';
import { useAppStore } from '../stores/app';
import { useNoticeStore, NOTICE_TYPES } from '../stores/notices';
import { can } from '../lib/permissions';

/** 公告通知（PRD §4.6 + 课程参考 §3.7）：标题 / 类型 / 发布部门 / 发布人 / 时间 / 置顶 / 查看详情；发布与撤回需 notice.publish */
const toast = useToastStore();
const store = useAppStore();
const notices = useNoticeStore();

const canPublish = computed(() => can(store.user?.role, 'notice.publish'));
const list = computed(() => notices.sorted);
const typeFilter = ref('all');
const shown = computed(() => (typeFilter.value === 'all' ? list.value : list.value.filter((n) => n.type === typeFilter.value)));
const reading = ref(null);
const publishing = ref(false);
const draft = ref(blank());

function blank() {
  return { title: '', content: '', type: '通知', pinned: false };
}
const TYPE_BADGE = { 通知: 'accent', 公告: 'success', 制度: 'warning', 活动: 'danger' };

function open(n) {
  notices.markRead(n.id);
  reading.value = n;
}
function publish() {
  if (!draft.value.title.trim()) { toast.error('请填写公告标题'); return; }
  if (!draft.value.content.trim()) { toast.error('请填写公告正文'); return; }
  const { item } = notices.publish(draft.value, store.user);
  draft.value = blank();
  publishing.value = false;
  toast.success(`${item.pinned ? '置顶' : ''}${item.type}已发布`);
}
async function revoke(n) {
  const ok = await confirmDlg.value.ask({ title: '撤回公告', text: `确认撤回「${n.title}」？撤回后全员不可见。`, confirmText: '撤回' });
  if (!ok) return;
  notices.revoke(n.id, store.user);
  if (reading.value?.id === n.id) reading.value = null;
  toast.success(`已撤回「${n.title}」`);
}
const confirmDlg = ref(null);
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">公告通知</h1>
        <p class="page-sub text-tertiary">未读 {{ notices.unread }} 条 · 共 {{ list.length }} 条 · 示例数据</p>
      </div>
      <div class="head-actions">
        <GlassButton v-if="canPublish" variant="primary" @click="publishing = !publishing">
          <AppIcon name="plus" :size="14" /> {{ publishing ? '收起' : '发布公告' }}
        </GlassButton>
      </div>
    </div>

    <!-- 发布表单（admin / gm） -->
    <GlassCard v-if="publishing" class="pub-card" :hoverable="false">
      <div class="form-grid">
        <div class="f-field span-2">
          <label class="f-label" for="notice-title">公告标题<i class="req">*</i></label>
          <input id="notice-title" v-model="draft.title" class="glass-input" maxlength="60" placeholder="公告标题" />
        </div>
        <div class="f-field">
          <label class="f-label" for="notice-type">公告类型</label>
          <select id="notice-type" v-model="draft.type" class="glass-input">
            <option v-for="t in NOTICE_TYPES" :key="t" :value="t">{{ t }}</option>
          </select>
        </div>
        <div class="f-field">
          <span class="f-label">发布设置</span>
          <label class="check-row">
            <input v-model="draft.pinned" type="checkbox" />
            <AppIcon name="pin" :size="13" /> 置顶显示（排在列表最前）
          </label>
        </div>
        <div class="f-field span-2">
          <label class="f-label" for="notice-content">公告正文<i class="req">*</i></label>
          <textarea id="notice-content" v-model="draft.content" class="glass-input" rows="4" maxlength="500" placeholder="公告正文…"></textarea>
        </div>
      </div>
      <p class="pub-meta text-tertiary">发布部门：{{ store.user?.deptName }} · 发布人：{{ store.user?.name }}</p>
      <GlassButton variant="primary" class="pub-btn" @click="publish">发布</GlassButton>
    </GlassCard>

    <Segmented
      v-model="typeFilter"
      :tabs="[{ key: 'all', label: '全部类型', badge: list.length }, ...NOTICE_TYPES.map((t) => ({ key: t, label: t, badge: list.filter((n) => n.type === t).length || '' }))]"
    />

    <div class="notice-list">
      <GlassCard
        v-for="(n, i) in shown"
        :key="n.id"
        class="notice-card"
        hoverable
        :delay="i * 35"
        @click="open(n)"
      >
        <span v-if="n.unread" class="unread-dot" aria-label="未读"></span>
        <div class="notice-main">
          <h2 class="notice-title">
            <AppIcon v-if="n.pinned" name="pin" :size="14" class="pin-icon" aria-label="置顶" />
            {{ n.title }}
          </h2>
          <p class="notice-clip text-secondary">{{ n.content }}</p>
          <div class="notice-meta text-tertiary">
            <span class="badge" :class="TYPE_BADGE[n.type]">{{ n.type }}</span>
            <span>{{ n.dept }}</span> · <span>{{ n.publisher }}</span> · <span class="num">{{ n.time }}</span>
          </div>
        </div>
        <button
          v-if="canPublish"
          class="op-revoke"
          aria-label="撤回"
          @click.stop="revoke(n)"
        >撤回</button>
      </GlassCard>
      <GlassCard v-if="!shown.length" class="notice-card empty-card" :hoverable="false">
        <p class="empty text-tertiary">该类型下暂无公告</p>
      </GlassCard>
    </div>

    <!-- 阅读弹窗 -->
    <teleport to="body">
      <transition name="modal">
        <div v-if="reading" class="modal-mask" @click.self="reading = null">
          <div class="modal glass-card pad" role="dialog" aria-labelledby="notice-modal-title">
            <div class="modal-meta-row">
              <span class="badge" :class="TYPE_BADGE[reading.type]">{{ reading.type }}</span>
              <span v-if="reading.pinned" class="badge neutral"><AppIcon name="pin" :size="11" /> 置顶</span>
            </div>
            <h2 id="notice-modal-title" class="modal-title">{{ reading.title }}</h2>
            <p class="modal-meta text-tertiary">{{ reading.dept }} · {{ reading.publisher }} · <span class="num">{{ reading.time }}</span></p>
            <p class="modal-body text-secondary">{{ reading.content }}</p>
            <GlassButton variant="primary" class="modal-btn" @click="reading = null">知道了</GlassButton>
          </div>
        </div>
      </transition>
    </teleport>

    <ConfirmDialog ref="confirmDlg" />
  </div>
</template>

<style scoped>
@import './page.css';
.pub-card { display: flex; flex-direction: column; gap: 12px; }
.pub-meta { margin: 0; font-size: var(--fs-12); }
.pub-btn { align-self: flex-end; }
.pin-icon { color: var(--accent-to); vertical-align: -2px; margin-right: 2px; }
.notice-list { display: flex; flex-direction: column; gap: var(--card-gap); }
.notice-card {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  cursor: pointer;
}
.empty-card { cursor: default; }
.empty { margin: 0; width: 100%; text-align: center; }
.unread-dot {
  flex: none;
  margin-top: 8px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent-to);
  box-shadow: 0 0 8px rgba(56, 189, 248, 0.7);
}
.notice-main { flex: 1; min-width: 0; }
.notice-title { margin: 0; font-size: var(--fs-16); font-weight: 600; }
.notice-clip {
  margin: 6px 0 0;
  font-size: var(--fs-13);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.notice-meta { margin: 8px 0 0; font-size: var(--fs-12); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.op-revoke {
  padding: 5px 12px;
  border-radius: var(--radius-btn);
  border: 1px solid rgba(248, 113, 113, 0.35);
  background: rgba(248, 113, 113, 0.08);
  color: var(--danger);
  font-size: var(--fs-12);
  font-family: inherit;
  cursor: pointer;
  transition: all var(--dur-micro) var(--ease-standard);
}
.op-revoke:hover { background: rgba(248, 113, 113, 0.16); }
.modal-mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  background: rgba(5, 8, 20, 0.6);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
}
.modal { width: min(560px, 92vw); }
.modal-meta-row { display: flex; gap: 8px; margin-bottom: 10px; }
.modal-title { margin: 0; font-size: var(--fs-20); font-weight: 600; }
.modal-meta { margin: 8px 0 0; font-size: var(--fs-12); }
.modal-body { margin: 16px 0 0; line-height: 1.8; white-space: pre-wrap; }
.modal-btn { margin-top: 20px; width: 100%; }
</style>
