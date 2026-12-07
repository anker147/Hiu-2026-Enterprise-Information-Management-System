<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import AppIcon from './AppIcon.vue';
import UserAvatar from './UserAvatar.vue';
import { useAppStore } from '../stores/app';
import { useTaskStore } from '../stores/tasks';
import { mapEmployee, mapTask, mapNotice } from '../api/dto';
import * as api from '../api/endpoints';

/**
 * 顶栏全局搜索（PRD §4.12）：员工 / 任务 / 公告关键字聚合下拉，↑ ↓ 选择、Enter 打开、Esc 关闭，按「/」快速聚焦。
 * 数据范围由服务端按角色裁剪（GET /search，每组最多 4 条）；无 people.view 时 employees_allowed=false，不出员工分组。
 */
const router = useRouter();
const store = useAppStore();
const tasks = useTaskStore();

const q = ref('');
const open = ref(false);
const active = ref(0);
const rootEl = ref(null);
const inputEl = ref(null);
const pos = ref({ top: 0, right: 0 });

const EMPTY = { employees_allowed: false, employees: [], tasks: [], notices: [] };
const result = ref({ ...EMPTY });
/** 请求序号：慢响应回来时若已不是最新一次输入，直接丢弃，避免结果乱序 */
let seq = 0;
let timer = 0;

async function runSearch(kw) {
  const mine = ++seq;
  try {
    const res = await api.search.query(kw);
    if (mine !== seq) return;
    result.value = {
      employees_allowed: !!res?.employees_allowed,
      employees: (res?.employees || []).map(mapEmployee),
      tasks: (res?.tasks || []).map(mapTask),
      notices: (res?.notices || []).map(mapNotice),
    };
  } catch {
    if (mine === seq) result.value = { ...EMPTY };
  }
}

const groups = computed(() => {
  if (!q.value.trim()) return [];
  const out = [];
  if (result.value.employees_allowed) {
    out.push({ key: 'emp', label: '员工', icon: 'users', rows: result.value.employees });
  }
  out.push({ key: 'task', label: '任务', icon: 'tasks', rows: result.value.tasks });
  out.push({ key: 'notice', label: '公告', icon: 'notice', rows: result.value.notices });
  return out.filter((g) => g.rows.length);
});
const flat = computed(() => groups.value.flatMap((group) => group.rows.map((row) => ({ group, row }))));
const STATUS_BADGE = { 已完成: 'success', 已逾期: 'danger', 进行中: 'accent' };

watch(q, (value) => {
  const kw = value.trim();
  open.value = !!kw;
  active.value = 0;
  clearTimeout(timer);
  if (!kw) {
    seq += 1;
    result.value = { ...EMPTY };
    return;
  }
  // 输入停顿 180ms 再查，避免逐字打满接口
  timer = setTimeout(() => runSearch(kw), 180);
});
watch(flat, (list) => {
  if (active.value >= list.length) active.value = Math.max(0, list.length - 1);
});

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 命中片段高亮：把文本按关键字切成 [{ text, hit }] */
function highlight(text) {
  const kw = q.value.trim();
  if (!kw) return [{ text, hit: false }];
  return String(text)
    .split(new RegExp(`(${escapeRe(kw)})`, 'gi'))
    .filter(Boolean)
    .map((part) => ({ text: part, hit: part.toLowerCase() === kw.toLowerCase() }));
}

function syncPos() {
  const r = rootEl.value?.getBoundingClientRect();
  if (r) pos.value = { top: r.bottom + 8, right: Math.max(12, window.innerWidth - r.right) };
}
function show() {
  syncPos();
  open.value = !!q.value.trim();
}
function go({ group, row }) {
  if (group.key === 'emp') router.push({ path: '/people', query: { q: row.name } });
  else if (group.key === 'task') {
    // 结果来自 /search，不在 store 里，按指派人判断该开「我的任务」还是「全部任务」
    const mine = row.assigneeId === store.user?.id;
    router.push({ path: '/tasks', query: { open: row.id, ...(mine ? {} : { tab: 'all' }) } });
  } else router.push({ path: '/notices', query: { open: row.id } });
  open.value = false;
  q.value = '';
  inputEl.value?.blur();
}
function onKey(e) {
  if (e.key === 'Escape') {
    open.value = false;
    inputEl.value?.blur();
    return;
  }
  if (!open.value) return;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    active.value = Math.min(active.value + 1, flat.value.length - 1);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    active.value = Math.max(active.value - 1, 0);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (flat.value[active.value]) go(flat.value[active.value]);
  }
}
function onDocPointer(e) {
  if (open.value && !rootEl.value?.contains(e.target) && !e.target.closest?.('.gs-panel')) open.value = false;
}
function onDocKey(e) {
  // 快捷键「/」：焦点不在输入控件时聚焦搜索框
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
  e.preventDefault();
  inputEl.value?.focus();
}
onMounted(() => {
  document.addEventListener('pointerdown', onDocPointer);
  document.addEventListener('keydown', onDocKey);
  window.addEventListener('resize', syncPos);
});
onUnmounted(() => {
  clearTimeout(timer);
  document.removeEventListener('pointerdown', onDocPointer);
  document.removeEventListener('keydown', onDocKey);
  window.removeEventListener('resize', syncPos);
});
</script>

<template>
  <div ref="rootEl" class="gs" role="search">
    <AppIcon name="search" :size="15" />
    <input
      ref="inputEl"
      v-model="q"
      class="gs-input"
      type="text"
      placeholder="搜索员工 / 任务 / 公告"
      aria-label="全局搜索"
      autocomplete="off"
      @focus="show"
      @input="show"
      @keydown="onKey"
    />
    <kbd v-if="!q" class="gs-kbd" aria-hidden="true">/</kbd>

    <!-- 结果面板挂到 body：避免被顶栏的 overflow 裁切 -->
    <teleport to="body">
      <transition name="gs">
        <div
          v-if="open"
          class="gs-panel glass-card pad-dense"
          role="listbox"
          aria-label="搜索结果"
          :style="{ top: pos.top + 'px', right: pos.right + 'px' }"
        >
          <template v-if="groups.length">
            <div v-for="g in groups" :key="g.key" class="gs-group">
              <p class="gs-label text-tertiary">
                <AppIcon :name="g.icon" :size="12" /> {{ g.label }}<span class="num gs-count">{{ g.rows.length }}</span>
              </p>
              <button
                v-for="row in g.rows"
                :key="g.key + row.id"
                type="button"
                class="gs-item"
                :class="{ active: flat[active]?.row === row }"
                role="option"
                :aria-selected="flat[active]?.row === row"
                @click="go({ group: g, row })"
                @mousemove="active = flat.findIndex((f) => f.row === row)"
              >
                <template v-if="g.key === 'emp'">
                  <UserAvatar :src="row.avatar" :name="row.name" :size="22" />
                  <span class="gs-main">
                    <span class="gs-title"><template v-for="(s, i) in highlight(row.name)" :key="i"><mark v-if="s.hit">{{ s.text }}</mark><template v-else>{{ s.text }}</template></template></span>
                    <span class="gs-sub">{{ row.dept }} · {{ row.position }}</span>
                  </span>
                </template>
                <template v-else-if="g.key === 'task'">
                  <span class="gs-main">
                    <span class="gs-title"><template v-for="(s, i) in highlight(row.title)" :key="i"><mark v-if="s.hit">{{ s.text }}</mark><template v-else>{{ s.text }}</template></template></span>
                    <span class="gs-sub">{{ row.assignee }} · 截止 <span class="num">{{ row.due }}</span> · 进度 {{ row.progress }}%</span>
                  </span>
                  <span class="badge" :class="STATUS_BADGE[tasks.statusOf(row)]">{{ tasks.statusOf(row) }}</span>
                </template>
                <template v-else>
                  <span class="gs-main">
                    <span class="gs-title"><template v-for="(s, i) in highlight(row.title)" :key="i"><mark v-if="s.hit">{{ s.text }}</mark><template v-else>{{ s.text }}</template></template></span>
                    <span class="gs-sub">{{ row.publisher }} · {{ row.time }}</span>
                  </span>
                </template>
              </button>
            </div>
          </template>
          <p v-else class="gs-empty text-tertiary">没有找到与「{{ q.trim() }}」相关的员工、任务或公告</p>
          <p class="gs-foot text-tertiary" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> 选择 <kbd>Enter</kbd> 打开 <kbd>Esc</kbd> 关闭</p>
        </div>
      </transition>
    </teleport>
  </div>
</template>

<style scoped>
.gs {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 260px;
  height: 34px;
  padding: 0 12px;
  border-radius: var(--radius-input);
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-tertiary);
  transition: border-color var(--dur-micro) var(--ease-standard), box-shadow var(--dur-micro) var(--ease-standard);
}
.gs:focus-within {
  border-color: rgba(var(--accent-rgb), 0.7);
  box-shadow: 0 0 0 3px rgba(var(--accent-rgb), 0.25);
}
.gs-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: none;
  outline: none;
  color: var(--text-primary);
  font-size: var(--fs-13);
  font-family: inherit;
}
.gs-input::placeholder { color: var(--text-tertiary); }
.gs-kbd,
.gs-foot kbd {
  display: inline-grid;
  place-items: center;
  min-width: 18px;
  height: 18px;
  padding: 0 4px;
  border-radius: 5px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-tertiary);
  font-size: 11px;
  font-family: var(--font-mono);
}

.gs-panel {
  position: fixed;
  z-index: 50;
  width: min(400px, calc(100vw - 24px));
  max-height: 60vh;
  overflow-y: auto;
  padding: 6px !important;
  background: rgba(15, 20, 38, 0.96);
}
.gs-group + .gs-group { margin-top: 4px; padding-top: 6px; border-top: 1px solid rgba(255, 255, 255, 0.06); }
.gs-label {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 6px 10px 4px;
  font-size: var(--fs-12);
}
.gs-count { margin-left: auto; }
.gs-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: none;
  border-radius: 10px;
  background: none;
  color: var(--text-primary);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background var(--dur-micro) var(--ease-standard);
}
.gs-item.active { background: rgba(var(--accent-rgb), 0.12); }
.gs-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.gs-title {
  font-size: var(--fs-13);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gs-title mark { background: none; color: var(--accent-to); font-weight: 600; }
.gs-sub {
  font-size: var(--fs-12);
  color: var(--text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gs-empty { margin: 0; padding: 24px 12px; text-align: center; font-size: var(--fs-13); }
.gs-foot {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 6px 0 0;
  padding: 8px 10px 2px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  font-size: 11px;
}

/* 只做透明度过渡（PRD §6.7 降级口径内） */
.gs-enter-active, .gs-leave-active { transition: opacity 160ms var(--ease-standard); }
.gs-enter-from, .gs-leave-to { opacity: 0; }
</style>
