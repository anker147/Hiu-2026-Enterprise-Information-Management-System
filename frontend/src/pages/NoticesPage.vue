<script setup>
import { ref } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import AppIcon from '../components/AppIcon.vue';
import { useToastStore } from '../stores/toast';
import { useAppStore } from '../stores/app';
import { notices as seed } from '../mock/data';

/** 公告通知（PRD §4.6）：admin 发布/撤回；阅读弹窗；30s 轮询待接 API */
const toast = useToastStore();
const store = useAppStore();
const list = ref(seed.map((n) => ({ ...n })));
const reading = ref(null);
const publishing = ref(false);
const draft = ref({ title: '', content: '' });

const unread = () => list.value.filter((n) => n.unread).length;

function open(n) {
  n.unread = false;
  reading.value = n;
}
function publish() {
  if (!draft.value.title.trim()) { toast.error('请填写公告标题'); return; }
  list.value.unshift({
    id: Date.now(),
    ...draft.value,
    time: '刚刚',
    publisher: store.user?.name || '管理员',
    unread: false,
  });
  draft.value = { title: '', content: '' };
  publishing.value = false;
  toast.success('公告已发布');
}
function revoke(n) {
  list.value = list.value.filter((x) => x.id !== n.id);
  toast.success(`已撤回「${n.title}」`);
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">公告通知</h1>
        <p class="page-sub text-tertiary">未读 {{ unread() }} 条 · 共 {{ list.length }} 条 · 示例数据</p>
      </div>
      <GlassButton variant="primary" @click="publishing = !publishing">
        <AppIcon name="plus" :size="14" /> {{ publishing ? '收起' : '发布公告' }}
      </GlassButton>
    </div>

    <!-- 发布表单（admin） -->
    <GlassCard v-if="publishing" class="pub-card" :hoverable="false">
      <input v-model="draft.title" class="glass-input" placeholder="公告标题" />
      <textarea v-model="draft.content" class="glass-input ta" rows="4" placeholder="公告正文…"></textarea>
      <GlassButton variant="primary" class="pub-btn" @click="publish">发布</GlassButton>
    </GlassCard>

    <div class="notice-list">
      <GlassCard
        v-for="(n, i) in list"
        :key="n.id"
        class="notice-card"
        hoverable
        :delay="i * 35"
        @click="open(n)"
      >
        <span v-if="n.unread" class="unread-dot" aria-label="未读"></span>
        <div class="notice-main">
          <h2 class="notice-title">{{ n.title }}</h2>
          <p class="notice-clip text-secondary">{{ n.content }}</p>
          <div class="notice-meta text-tertiary">
            <span>{{ n.publisher }}</span> · <span class="num">{{ n.time }}</span>
          </div>
        </div>
        <button
          v-if="store.user?.role === 'admin'"
          class="op-revoke"
          aria-label="撤回"
          @click.stop="revoke(n)"
        >撤回</button>
      </GlassCard>
    </div>

    <!-- 阅读弹窗 -->
    <teleport to="body">
      <transition name="modal">
        <div v-if="reading" class="modal-mask" @click.self="reading = null">
          <div class="modal glass-card pad">
            <h2 class="modal-title">{{ reading.title }}</h2>
            <p class="modal-meta text-tertiary">{{ reading.publisher }} · <span class="num">{{ reading.time }}</span></p>
            <p class="modal-body text-secondary">{{ reading.content }}</p>
            <GlassButton variant="primary" class="modal-btn" @click="reading = null">知道了</GlassButton>
          </div>
        </div>
      </transition>
    </teleport>
  </div>
</template>

<style scoped>
@import './page.css';
.pub-card { display: flex; flex-direction: column; gap: 12px; }
.ta { resize: vertical; min-height: 90px; }
.pub-btn { align-self: flex-end; }
.notice-list { display: flex; flex-direction: column; gap: var(--card-gap); }
.notice-card {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  cursor: pointer;
}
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
.notice-meta { margin: 8px 0 0; font-size: var(--fs-12); }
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
.modal-title { margin: 0; font-size: var(--fs-20); font-weight: 600; }
.modal-meta { margin: 8px 0 0; font-size: var(--fs-12); }
.modal-body { margin: 16px 0 0; line-height: 1.8; }
.modal-btn { margin-top: 20px; width: 100%; }
</style>
