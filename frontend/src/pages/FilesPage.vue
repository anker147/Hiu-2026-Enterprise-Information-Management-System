<script setup>
import { ref, computed, nextTick } from 'vue';
import { storeToRefs } from 'pinia';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import GlassDialog from '../components/GlassDialog.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import Segmented from '../components/Segmented.vue';
import PaneSwitch from '../components/PaneSwitch.vue';
import AppIcon from '../components/AppIcon.vue';
import AppPager from '../components/AppPager.vue';
import EmptyState from '../components/EmptyState.vue';
import UploadDialog from '../components/UploadDialog.vue';
import LibraryGalaxy from '../components/LibraryGalaxy.vue';
import RelevanceInsight from '../components/RelevanceInsight.vue';
import { useToastStore } from '../stores/toast';
import { useAppStore } from '../stores/app';
import { useFileStore, canDeleteFile } from '../stores/files';
import { useLibraryStore, canCreateLibraryFolder } from '../stores/library';
import { can } from '../lib/permissions';
import { prefersReducedMotion } from '../lib/environment';
import { fileKind } from '../lib/files';
import { prettySize } from '../lib/format';
import { usePagination } from '../lib/pagination';

/**
 * 资料库（PRD §4.11）：容量水位卡（置顶）→ 关联星系（分类导航）→ 分类页签 → 文件列表（关键字搜索 / 分页）
 * + 上传弹窗（拖拽 / 点击双入口）+ 删除二次确认 + 关系洞察。
 * 全员可浏览下载；上传需 files.manage（admin / gm / hr）；删除他人文件仅 admin / hr。
 * 数据取自资料库 store；接 API 后替换为 /api/v1/files 系列（下载走鉴权端点 /raw）。
 */
const toast = useToastStore();
const store = useAppStore();
const fileStore = useFileStore();
const library = useLibraryStore();
const { folders } = storeToRefs(library);
const canManage = computed(() => can(store.user?.role, 'files.manage')); // admin / gm / hr
const canCreate = computed(() => canCreateLibraryFolder(store.user?.role));
const tab = ref('all');
const catView = ref('list'); // 分类视图：list 紧凑页签 / cards 文件夹卡片
const keyword = ref('');
const dragging = ref(false);
const folderDialog = ref(null);
const uploadDlg = ref(null);
const confirmRef = ref(null);
const listAnchor = ref(null);
const folderName = ref('');
const folderError = ref('');
const nameInput = ref(null);

const cats = computed(() => ['all', ...folders.value.map((f) => f.name)]);
const list = computed(() => fileStore.sorted);
const usage = computed(() => fileStore.usage);

/**
 * 分类关联（给关联星系连线）：来源 GET /files/graph 的文件级关系，
 * 按文件所属分类折叠成「分类 A — 分类 B」的权重，权重取各条边之和。
 */
const catOfFile = computed(() => new Map(library.graph.nodes.map((n) => [n.id, n.cat])));
const fileLinks = computed(() => {
  const pairs = new Map();
  for (const edge of library.graph.edges) {
    const a = catOfFile.value.get(edge.source);
    const b = catOfFile.value.get(edge.target);
    if (!a || !b || a === b) continue;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    const weight = Number(edge.w) || 1;
    const hit = pairs.get(key);
    if (hit) hit.w = Math.round((hit.w + weight) * 10) / 10;
    else pairs.set(key, { a, b, w: weight, label: edge.label || '关联' });
  }
  return [...pairs.values()].sort((x, y) => y.w - x.w);
});

const docsByCat = computed(() => Object.fromEntries(folders.value.map((f) => [f.name,
  list.value.filter((x) => x.cat === f.name).slice(0, 2).map((x) => x.name.replace(/\.[a-z0-9]+$/i, '')),
])));
const countOf = (cat) => (cat === 'all' ? list.value.length : list.value.filter((f) => f.cat === cat).length);
const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return list.value.filter(
    (f) => (tab.value === 'all' || f.cat === tab.value) && (!kw || f.name.toLowerCase().includes(kw) || f.owner.toLowerCase().includes(kw)),
  );
});
const { page, pageList, total, totalPages, items: rows } = usePagination(filtered, 10, [tab, keyword]);

const KIND_ICON = { image: 'image', archive: 'folder', video: 'file', doc: 'file', sheet: 'file', slides: 'file', file: 'file' };
const iconOf = (name) => KIND_ICON[fileKind(name)] || 'file';
const pad = (n) => String(n).padStart(2, '0');
const stampOf = (at) => {
  const d = new Date(at);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const canRemove = (f) => canDeleteFile(store.user, f);
const CAP_TEXT = { ok: '容量充足', warn: '容量偏高', danger: '已超 90% 预警线' };

async function openFolderDialog() {
  folderName.value = '';
  folderError.value = '';
  folderDialog.value.open();
  await nextTick();
  nameInput.value?.focus();
}
function createFolder() {
  const { folder, error, persisted } = library.createFolder(folderName.value, store.user?.role);
  if (error) { folderError.value = error; return; }
  tab.value = folder.name;
  folderDialog.value.close();
  if (persisted) toast.success(`已新建「${folder.name}」，星系已添加对应水母`);
  else toast.info('文件夹已新建，但浏览器无法保存，刷新后会丢失');
}

/** 点击星系里的水母：筛选该分类，并把文件列表滚进视野 */
function onGalaxyOpen(folder) {
  if (!folder) return;
  tab.value = folder.name;
  toast.info(`已筛选分类「${folder.name}」`);
  nextTick(() => listAnchor.value?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' }));
}

/* ── 上传（PRD §4.11：拖拽 / 点击双入口）：队列、校验与进度都在弹窗里 ── */
function openUpload(files = []) {
  uploadDlg.value?.open(files, tab.value === 'all' ? '' : tab.value);
}
function onDrop(e) {
  dragging.value = false;
  openUpload([...(e.dataTransfer?.files || [])]);
}
function download(f) {
  fileStore.download(f).then(
    () => toast.success(`已开始下载「${f.name}」`),
    (err) => toast.error(err?.message || '下载失败'),
  );
}
async function remove(f) {
  const own = f.ownerId === store.user?.id;
  const ok = await confirmRef.value.ask({
    title: '删除文件',
    text: `确定删除${own ? '' : ` ${f.owner} 上传的`}文件「${f.name}」？删除后立即物理清除、不可恢复，并写入审计日志。`,
    confirmText: '删除',
  });
  if (!ok) return;
  const { error } = fileStore.remove(f.id, store.user);
  if (error) {
    toast.error(error);
    return;
  }
  toast.success(`已删除「${f.name}」并写入审计日志`);
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">资料库</h1>
        <p class="page-sub text-tertiary">单文件 ≤ 20MB · 白名单 15 类 · 全员可浏览下载 · {{ canManage ? '你可上传与整理' : '当前账号只读' }}</p>
      </div>
      <div class="head-actions">
        <GlassButton v-if="canCreate" @click="openFolderDialog"><AppIcon name="folder" :size="14" /> 新建文件夹</GlassButton>
        <GlassButton v-if="canManage" variant="primary" @click="openUpload()"><AppIcon name="plus" :size="14" /> 上传文件</GlassButton>
      </div>
    </div>

    <GlassDialog ref="folderDialog" title="新建文件夹" width="420px">
      <form id="new-folder-form" class="folder-form" @submit.prevent="createFolder">
        <label class="f-label" for="new-folder-name">文件夹名称</label>
        <input id="new-folder-name" ref="nameInput" v-model="folderName" class="glass-input" maxlength="40" placeholder="如：培训资料" />
        <p v-if="folderError" class="folder-error" role="alert">{{ folderError }}</p>
      </form>
      <template #foot>
        <GlassButton @click="folderDialog.close()">取消</GlassButton>
        <GlassButton variant="primary" type="submit" form="new-folder-form">创建</GlassButton>
      </template>
    </GlassDialog>

    <UploadDialog ref="uploadDlg" />
    <ConfirmDialog ref="confirmRef" />

    <!-- 存储容量（置顶；PRD §4.11：≥ 90% 预警；对有上传 / 整理权限的角色展示） -->
    <GlassCard v-if="canManage" class="capacity-card" :class="usage.level" :hoverable="false">
      <span class="cap-icon" aria-hidden="true"><AppIcon name="storage" :size="19" /></span>
      <div class="cap-body">
        <div class="cap-head">
          <span class="cap-label">资料库存储容量</span>
          <span class="badge" :class="usage.level === 'danger' ? 'danger' : usage.level === 'warn' ? 'warning' : 'success'">{{ CAP_TEXT[usage.level] }}</span>
        </div>
        <div class="cap-track" role="img" :aria-label="`容量已使用 ${usage.pct}%`">
          <span class="cap-bar" :class="usage.level" :style="{ transform: `scaleX(${Math.min(100, usage.pct) / 100})` }"></span>
        </div>
      </div>
      <div class="cap-fig">
        <b class="cap-pct num">{{ usage.pct }}<i>%</i></b>
        <span class="cap-text num">已用 {{ prettySize(usage.used) }} / {{ prettySize(usage.total) }}</span>
      </div>
    </GlassCard>

    <!-- 关联星系（components/LibraryGalaxy.vue 紧凑档）：每个分类一只水母，点击即筛选下方文件列表 -->
    <LibraryGalaxy :folders="folders" :files="list" :links="fileLinks" compact :active="tab" @open="onGalaxyOpen" />

    <!-- 分类：文件夹卡片 ⇄ 列表两种分类视图（PRD §4.11） -->
    <Segmented
      v-if="catView === 'list'"
      class="lib-cats"
      :model-value="tab"
      :tabs="cats.map((c) => ({ key: c, label: c === 'all' ? '全部' : c, badge: countOf(c) || '' }))"
      aria-label="文件分类"
      @update:model-value="tab = $event"
    />
    <p v-else class="lib-count text-tertiary">共 {{ cats.length - 1 }} 个分类 · {{ list.length }} 个文件</p>

    <!-- 列表工具行：视图切换 + 搜索 -->
    <div ref="listAnchor" class="list-bar">
      <span class="list-title">{{ catView === 'list' ? '文件列表' : '分类文件夹' }}<i class="num">{{ catView === 'list' ? `${total} 个` : `${cats.length - 1} 个` }}</i></span>
      <div class="lib-tools">
        <Segmented
          v-model="catView"
          :tabs="[{ key: 'cards', label: '文件夹' }, { key: 'list', label: '列表' }]"
          aria-label="分类视图"
        />
        <input v-model="keyword" type="search" class="filter-input" placeholder="搜索文件名 / 上传人" aria-label="搜索文件" />
      </div>
    </div>

    <!-- 文件夹卡片视图：切换分类视图时沿行进方向弹入 / 滑出（components/PaneSwitch.vue） -->
    <PaneSwitch :active="catView" :order="['cards', 'list']">
      <div v-if="catView === 'cards'" key="cards" class="folder-grid">
        <button
          v-for="c in cats"
          :key="c"
          type="button"
          class="folder-card glass-card hoverable"
          :class="{ active: tab === c }"
          :aria-pressed="tab === c"
          @click="tab = c"
        >
          <span class="fc-ic"><AppIcon name="folder" :size="20" /></span>
          <span class="fc-body">
            <span class="fc-name">{{ c === 'all' ? '全部文件' : c }}</span>
            <span class="fc-meta num">{{ countOf(c) }} 个文件</span>
            <span class="fc-docs text-tertiary">{{ c === 'all' ? `${cats.length - 1} 个分类` : docsByCat[c]?.join(' · ') || '暂无文件' }}</span>
          </span>
        </button>
      </div>
    </PaneSwitch>

    <!-- 拖拽上传区（PRD §6.4 上传控件：玻璃虚线框，拖入 accent 发光）；点击同样打开上传弹窗 -->
    <div
      v-if="canManage"
      class="dropzone"
      :class="{ dragging }"
      role="button"
      tabindex="0"
      aria-label="拖拽文件到此处上传，或点击选择文件"
      @click="openUpload()"
      @keydown.enter.prevent="openUpload()"
      @keydown.space.prevent="openUpload()"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="onDrop"
    >
      <AppIcon name="upload" :size="18" />
      <span>拖拽文件到此处上传，或点击选择文件</span>
      <span class="dz-hint text-tertiary">pdf / docx / xlsx / pptx / txt / md / csv / png / jpg / webp / gif / zip / 7z / mp4</span>
    </div>

    <GlassCard v-pane-flash="tab + '|' + page" class="table-card" :hoverable="false">
      <table class="g-table">
        <thead>
          <tr><th>文件名</th><th>分类</th><th>大小</th><th>上传人</th><th>时间</th><th></th></tr>
        </thead>
        <tbody>
          <tr v-for="f in rows" :key="f.id">
            <td class="td-strong file-name">
              <AppIcon :name="iconOf(f.name)" :size="14" class="file-ic" /> {{ f.name }}
            </td>
            <td><span class="badge accent">{{ f.cat }}</span></td>
            <td class="num text-secondary">{{ prettySize(f.bytes) }}</td>
            <td class="text-secondary">{{ f.owner }}</td>
            <td class="num text-secondary">{{ stampOf(f.at) }}</td>
            <td class="td-ops">
              <button class="op-btn" aria-label="下载" title="下载" @click="download(f)"><AppIcon name="download" :size="13" /></button>
              <button v-if="canRemove(f)" class="op-btn danger" aria-label="删除" title="删除" @click="remove(f)">
                <AppIcon name="trash" :size="13" />
              </button>
            </td>
          </tr>
          <tr v-if="!rows.length">
            <td colspan="6" class="empty-row">
              <EmptyState
                compact
                icon="folder"
                :title="keyword ? '没有匹配的文件' : '该分类暂无文件'"
                :hint="keyword ? '换个关键字，或清空搜索查看全部' : canManage ? '切换分类，或拖拽文件到上方上传区' : '切换分类查看其他文件'"
              />
            </td>
          </tr>
        </tbody>
      </table>
      <AppPager v-model:page="page" :page-list="pageList" :total="total" :total-pages="totalPages" :page-size="10" />
    </GlassCard>

    <!-- 关系洞察 + 问图谱（图谱推理与本地问答，见 lib/relevance/graph.js） -->
    <RelevanceInsight :folders="folders" :files="list" />
  </div>
</template>

<style scoped>
@import './page.css';

/* 新建文件夹弹窗 */
.folder-form { display: grid; gap: 8px; }
.folder-form h2, .folder-error { margin: 0; }
.folder-error { color: var(--danger); font-size: var(--fs-12); }

/* 存储容量卡（置顶） */
.capacity-card {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 10px 18px !important;
}
.cap-icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  color: var(--accent-to);
  background: rgba(var(--accent-rgb), 0.14);
}
.capacity-card.warn .cap-icon { color: var(--warning); background: rgba(251, 191, 36, 0.14); }
.capacity-card.danger .cap-icon { color: var(--danger); background: rgba(248, 113, 113, 0.14); }
.cap-body {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 8px;
}
.cap-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.cap-label { font-size: var(--fs-13); font-weight: 600; color: var(--text-primary); white-space: nowrap; }
.cap-track { height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.06); overflow: hidden; }
/* 水位条只补间 transform（PRD §6.6） */
.cap-bar {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 4px;
  background: linear-gradient(90deg, var(--accent-from), var(--accent-to));
  transform: scaleX(1);
  transform-origin: left center;
  transition: transform 700ms var(--ease-spring);
}
.cap-bar.warn { background: linear-gradient(90deg, #F59E0B, var(--warning)); }
.cap-bar.danger { background: linear-gradient(90deg, #EF4444, var(--danger)); }
.cap-fig { flex: none; display: flex; align-items: baseline; gap: 12px; }
.cap-pct { font-size: 24px; font-weight: 700; line-height: 1; color: var(--text-primary); }
.capacity-card.warn .cap-pct { color: var(--warning); }
.capacity-card.danger .cap-pct { color: var(--danger); }
.cap-pct i { font-style: normal; font-size: var(--fs-13); margin-left: 1px; }
.cap-text { font-size: var(--fs-12); color: var(--text-tertiary); white-space: nowrap; }

/* 分类与列表工具行 */
.lib-cats { align-self: flex-start; max-width: 100%; }
.lib-count { margin: 0; font-size: var(--fs-13); }
.list-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  scroll-margin-top: 72px;
}
.list-title { display: inline-flex; align-items: baseline; gap: 8px; font-size: var(--fs-14); font-weight: 600; color: var(--text-primary); }
.list-title i { font-style: normal; font-size: var(--fs-12); font-weight: 400; color: var(--text-tertiary); }
.lib-tools { display: flex; align-items: center; gap: 12px; margin-left: auto; }

/* 文件夹卡片视图 */
.folder-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: var(--card-gap); }
.folder-card {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 16px 18px !important;
  color: var(--text-primary);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.folder-card.active,
.folder-card.active:hover {
  border-color: rgba(var(--accent-rgb), 0.6) !important;
  background: rgba(var(--accent-rgb), 0.12) !important;
  box-shadow: inset 0 0 0 1px rgba(var(--accent-rgb), 0.35) !important;
}
.fc-ic {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  flex: none;
  border-radius: 10px;
  color: var(--accent-to);
  background: rgba(var(--accent-rgb), 0.14);
}
.fc-body { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.fc-name { font-size: var(--fs-14); font-weight: 600; }
.fc-meta { font-size: var(--fs-12); color: var(--text-secondary); }
.fc-docs { font-size: var(--fs-12); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* 拖拽上传区（紧凑单行） */
.dropzone {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px 12px;
  padding: 13px 18px;
  border-radius: var(--radius-btn);
  border: 1.5px dashed rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-secondary);
  font-size: var(--fs-13);
  cursor: pointer;
  transition: border-color var(--dur-micro) var(--ease-standard), background-color var(--dur-micro) var(--ease-standard), box-shadow var(--dur-micro) var(--ease-standard);
}
.dropzone:hover, .dropzone:focus-visible { border-color: rgba(255, 255, 255, 0.3); color: var(--text-primary); }
.dropzone.dragging {
  border-color: rgba(var(--accent-rgb), 0.75);
  background: rgba(var(--accent-rgb), 0.08);
  box-shadow: 0 0 0 3px rgba(var(--accent-rgb), 0.2), 0 0 30px rgba(var(--accent-rgb), 0.15);
}
.dz-hint { font-size: var(--fs-12); }

/* 文件表 */
.file-name { display: flex; align-items: center; gap: 8px; }
.file-ic { flex: none; color: var(--accent-to); }
.td-ops .op-btn.danger:hover { color: var(--danger); background: rgba(248, 113, 113, 0.12); }
.empty-row { text-align: center; padding: 32px 0 !important; }

@media (max-width: 760px) {
  .capacity-card { flex-wrap: wrap; }
  .cap-fig { width: 100%; justify-content: space-between; }
  .cap-head { flex-wrap: wrap; }
  .lib-tools { margin-left: 0; flex-wrap: wrap; }
}
</style>
