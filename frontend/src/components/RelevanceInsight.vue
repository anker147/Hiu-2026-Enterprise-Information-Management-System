<script setup>
import { ref, computed } from 'vue';
import GlassCard from './GlassCard.vue';
import AppIcon from './AppIcon.vue';
import { buildGraph, neighbors, latent, stats, askGraph, LINK_KINDS } from '../lib/relevance/graph';

/**
 * 关系洞察 + 问图谱（移植自 neural-creator-dashboard 的图谱推理与本地问答，
 * 算法见 src/lib/relevance/graph.js，适配企业资料库数据模型）
 * - 左：选中文档的一跳邻居（出链/反链/双向）与二度关联，可沿关系链跳转
 * - 右：本地规则问答（不调用 AI），结果卡片可点击聚焦
 */
const props = defineProps({
  folders: { type: Array, required: true },
  files: { type: Array, required: true },
});

const graph = computed(() => buildGraph({ folders: props.folders, files: props.files }));
const s = computed(() => stats(graph.value));

const selectedId = ref('doc:' + (props.files[0]?.id ?? 1));
const history = ref([]);

const node = computed(() => graph.value.index.get(selectedId.value) ?? null);
const nbr = computed(() => neighbors(graph.value, selectedId.value));
const near = computed(() => latent(graph.value, selectedId.value));

const nodeOf = (id) => graph.value.index.get(id);
const label = (id) => nodeOf(id)?.short ?? nodeOf(id)?.title ?? id;
const kindLabel = (n) => ({ doc: '文档', folder: '分类', tag: '标签', ghost: '未收录' }[n?.kind] ?? '');

function focus(id) {
  if (id === selectedId.value) return;
  history.value.push(selectedId.value);
  if (history.value.length > 12) history.value.shift();
  selectedId.value = id;
}
function back() {
  const prev = history.value.pop();
  if (prev) selectedId.value = prev;
}

/* —— 问图谱 —— */
const question = ref('');
const asked = ref('');
const cards = ref([]);
const EXAMPLES = ['孤立文档', '双向关联', '引用关系', '核心文档', '未收录的引用'];
function ask(q = question.value) {
  const text = String(q || '').trim();
  if (!text) return;
  asked.value = text;
  cards.value = askGraph(graph.value, text);
  question.value = '';
}

const relCount = (list) => list.length;
</script>

<template>
  <div class="insight">
    <!-- 统计条 -->
    <div class="stat-strip">
      <span class="stat"><b class="num">{{ s.docs }}</b><i class="text-tertiary">文档</i></span>
      <span class="stat"><b class="num">{{ s.links }}</b><i class="text-tertiary">关联</i></span>
      <span class="stat"><b class="num gold">{{ s.mutual }}</b><i class="text-tertiary">双向</i></span>
      <span class="stat"><b class="num">{{ s.backlinked }}</b><i class="text-tertiary">被引用</i></span>
      <span class="stat"><b class="num warn">{{ s.lonely }}</b><i class="text-tertiary">孤立</i></span>
      <span class="stat"><b class="num">{{ s.ghosts }}</b><i class="text-tertiary">未收录</i></span>
    </div>

    <div class="cols">
      <!-- 左：关系链 -->
      <GlassCard class="panel" :hoverable="false">
        <div class="panel-head">
          <h3 class="panel-title">关系链</h3>
          <button v-if="history.length" class="back-btn" @click="back">
            ← 返回
          </button>
        </div>

        <div class="current">
          <span class="kind-dot" :class="node?.kind"></span>
          <span class="current-name">{{ label(selectedId) }}</span>
          <span class="text-tertiary current-meta">{{ kindLabel(node) }}<template v-if="node?.cat"> · {{ node.cat }}</template></span>
        </div>

        <div class="rel-groups">
          <div class="rel-group">
            <p class="rel-title text-tertiary">出链 <span class="num">{{ relCount(nbr.out) }}</span></p>
            <div v-if="nbr.out.length" class="chips">
              <button v-for="r in nbr.out" :key="r.id" class="rel-chip" @click="focus(r.id)">
                {{ label(r.id) }}<i class="rel-kind">{{ LINK_KINDS[r.link.kind] }}</i>
              </button>
            </div>
            <p v-else class="rel-empty text-tertiary">无</p>
          </div>

          <div class="rel-group">
            <p class="rel-title text-tertiary">反链 <span class="num">{{ relCount(nbr.back) }}</span></p>
            <div v-if="nbr.back.length" class="chips">
              <button v-for="r in nbr.back" :key="r.id" class="rel-chip" @click="focus(r.id)">
                {{ label(r.id) }}<i class="rel-kind">{{ LINK_KINDS[r.link.kind] }}</i>
              </button>
            </div>
            <p v-else class="rel-empty text-tertiary">尚未被其他内容引用</p>
          </div>

          <div class="rel-group">
            <p class="rel-title text-tertiary">双向 <span class="num gold">{{ relCount(nbr.mutual) }}</span></p>
            <div v-if="nbr.mutual.length" class="chips">
              <button v-for="r in nbr.mutual" :key="r.id" class="rel-chip gold" @click="focus(r.id)">
                {{ label(r.id) }}<i class="rel-kind">{{ LINK_KINDS[r.link.kind] }}<template v-if="r.link.kind === 'resonance'"> {{ r.link.w }}</template></i>
              </button>
            </div>
            <p v-else class="rel-empty text-tertiary">无</p>
          </div>

          <div class="rel-group">
            <p class="rel-title text-tertiary">二度关联 <span class="num">{{ relCount(near) }}</span></p>
            <div v-if="near.length" class="chips">
              <button v-for="r in near.slice(0, 6)" :key="r.id" class="rel-chip dim" :title="`经由 ${r.via.join('、')}`" @click="focus(r.id)">
                {{ label(r.id) }}<i class="rel-kind">经 {{ r.via.slice(0, 2).join('/') }}</i>
              </button>
            </div>
            <p v-else class="rel-empty text-tertiary">无</p>
          </div>
        </div>
      </GlassCard>

      <!-- 右：问图谱 -->
      <GlassCard class="panel" :hoverable="false">
        <div class="panel-head">
          <h3 class="panel-title">问你的图谱</h3>
          <span class="text-tertiary local-tag">本地规则检索 · 不调用 AI</span>
        </div>

        <form class="ask-bar" @submit.prevent="ask()">
          <input v-model="question" class="ask-input" placeholder="例如：哪些文档是孤立的？" aria-label="问你的图谱" />
          <button class="ask-btn" type="submit"><AppIcon name="search" :size="15" /></button>
        </form>

        <div class="examples">
          <button v-for="e in EXAMPLES" :key="e" class="example" @click="ask(e)">{{ e }}</button>
        </div>

        <div v-if="cards.length" class="cards">
          <p class="asked text-tertiary">关于「{{ asked }}」</p>
          <div v-for="(c, i) in cards" :key="i" class="card" :class="c.tone">
            <p class="card-title">{{ c.title }}</p>
            <p class="card-text text-secondary">{{ c.text }}</p>

            <div v-if="c.items?.length" class="chips">
              <button v-for="id in c.items" :key="id" class="rel-chip" @click="focus(id)">
                {{ label(id) }}
              </button>
            </div>
            <div v-if="c.pairs?.length" class="pairs">
              <button v-for="(p, pi) in c.pairs" :key="pi" class="pair" @click="focus(p[0])">
                <span class="pair-a">{{ label(p[0]) }}</span>
                <span class="pair-arrow">⇄</span>
                <span class="pair-b">{{ label(p[1]) }}</span>
                <i class="pair-kind">{{ p[2] }}</i>
              </button>
            </div>
          </div>
        </div>
        <p v-else class="text-tertiary placeholder">试试点击上面的示例，或直接提问。</p>
      </GlassCard>
    </div>
  </div>
</template>

<style scoped>
.insight { display: flex; flex-direction: column; gap: var(--sp-3); }

/* 统计条 */
.stat-strip {
  display: flex;
  gap: 22px;
  padding: 10px 16px;
  border-radius: var(--radius-btn);
  border: 1px solid rgba(190, 235, 220, 0.12);
  background: rgba(255, 255, 255, 0.035);
  flex-wrap: wrap;
}
.stat { display: inline-flex; align-items: baseline; gap: 6px; }
.stat b { font-size: var(--fs-16); font-weight: 700; color: var(--text-primary); }
.stat i { font-style: normal; font-size: var(--fs-12); }
.gold { color: #E8C48C; }
.warn { color: var(--warning); }

.cols {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--card-gap);
  align-items: start;
}
@media (max-width: 1100px) { .cols { grid-template-columns: 1fr; } }

.panel { min-height: 320px; }
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: var(--sp-3);
}
.panel-title { margin: 0; font-size: var(--fs-16); font-weight: 600; }
.local-tag { font-size: var(--fs-11, 11px); }
.back-btn {
  padding: 3px 10px;
  border-radius: 8px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-secondary);
  font-size: var(--fs-12);
  font-family: inherit;
  cursor: pointer;
}
.back-btn:hover { color: var(--text-primary); background: rgba(255, 255, 255, 0.09); }

.current {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(var(--accent-rgb), 0.1);
  border: 1px solid rgba(var(--accent-rgb), 0.25);
}
.kind-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--accent-to); }
.kind-dot.ghost { background: var(--warning); }
.kind-dot.folder { background: #A9DCCB; }
.kind-dot.tag { background: #98A6A1; }
.current-name { font-size: var(--fs-13); font-weight: 600; color: var(--text-primary); }
.current-meta { font-size: var(--fs-12); }

.rel-groups { display: flex; flex-direction: column; gap: 14px; margin-top: var(--sp-4); }
.rel-title {
  margin: 0 0 7px;
  font-size: var(--fs-12);
  letter-spacing: 0.04em;
}
.rel-title .num { color: var(--text-secondary); font-weight: 600; }
.rel-empty { margin: 0; font-size: var(--fs-12); opacity: 0.7; }

.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.rel-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 8px;
  border: 1px solid rgba(190, 235, 220, 0.16);
  background: rgba(255, 255, 255, 0.045);
  color: var(--text-primary);
  font-size: var(--fs-12);
  font-family: inherit;
  cursor: pointer;
  max-width: 100%;
  transition: all var(--dur-micro) var(--ease-standard);
}
.rel-chip:hover {
  border-color: rgba(var(--accent-rgb), 0.5);
  background: rgba(var(--accent-rgb), 0.12);
}
.rel-chip.gold { border-color: rgba(232, 196, 140, 0.35); }
.rel-chip.gold:hover { border-color: rgba(232, 196, 140, 0.6); background: rgba(232, 196, 140, 0.1); }
.rel-chip.dim { opacity: 0.8; }
.rel-kind {
  font-style: normal;
  font-size: 10px;
  color: var(--text-tertiary);
  padding-left: 5px;
  border-left: 1px solid rgba(255, 255, 255, 0.1);
}

/* 问图谱 */
.ask-bar { display: flex; gap: 8px; }
.ask-input {
  flex: 1;
  padding: 9px 13px;
  border-radius: var(--radius-input);
  border: 1px solid var(--glass-border);
  background: var(--glass-bg);
  color: var(--text-primary);
  font-size: var(--fs-13);
  font-family: inherit;
}
.ask-input::placeholder { color: var(--text-tertiary); }
.ask-input:focus {
  outline: none;
  border-color: rgba(var(--accent-rgb), 0.65);
  box-shadow: 0 0 0 3px rgba(var(--accent-rgb), 0.2);
}
.ask-btn {
  width: 38px;
  border-radius: var(--radius-input);
  border: none;
  background: var(--accent);
  color: var(--on-accent);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.ask-btn:hover { filter: brightness(1.08); }

.examples { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.example {
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px dashed rgba(255, 255, 255, 0.16);
  background: none;
  color: var(--text-tertiary);
  font-size: var(--fs-12);
  font-family: inherit;
  cursor: pointer;
}
.example:hover { color: var(--text-secondary); border-color: rgba(var(--accent-rgb), 0.45); }

.cards { display: flex; flex-direction: column; gap: 10px; margin-top: var(--sp-4); }
.asked { margin: 0; font-size: var(--fs-12); }
.card {
  padding: 11px 13px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.07);
  background: rgba(255, 255, 255, 0.035);
}
.card.gold { border-color: rgba(232, 196, 140, 0.3); background: rgba(232, 196, 140, 0.06); }
.card.warn { border-color: rgba(251, 191, 36, 0.28); background: rgba(251, 191, 36, 0.05); }
.card-title { margin: 0 0 5px; font-size: var(--fs-13); font-weight: 600; color: var(--text-primary); }
.card-text { margin: 0 0 9px; font-size: var(--fs-12); line-height: 1.6; }

.pairs { display: flex; flex-direction: column; gap: 8px; }
.pair {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 9px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.06);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-secondary);
  font-size: var(--fs-12);
  font-family: inherit;
  cursor: pointer;
  text-align: left;
}
.pair:hover { border-color: rgba(var(--accent-rgb), 0.4); color: var(--text-primary); }
.pair-a, .pair-b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 40%; }
.pair-arrow { color: #E8C48C; }
.pair-kind { margin-left: auto; font-style: normal; font-size: 10px; color: var(--text-tertiary); white-space: nowrap; }

.placeholder { margin: var(--sp-4) 0 0; font-size: var(--fs-12); }
</style>
