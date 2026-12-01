<script setup>
import { ref, computed } from 'vue';
import GlassCard from '../components/GlassCard.vue';
import GlassButton from '../components/GlassButton.vue';
import Segmented from '../components/Segmented.vue';
import AppIcon from '../components/AppIcon.vue';
import { useToastStore } from '../stores/toast';
import { useAppStore } from '../stores/app';
import { files as seedFiles, folders } from '../mock/data';
import RelevanceGraph from '../components/RelevanceGraph.vue';
import RelevanceInsight from '../components/RelevanceInsight.vue';

/** 资料库（PRD §4.11 / §8.5）：分类 + 相关性图谱 + 拖拽上传（mock，鉴权端点待接） */
const toast = useToastStore();
const store = useAppStore();
const canManage = computed(() => ['admin', 'hr'].includes(store.user?.role)); // files.manage 基线
const tab = ref('all');
const cats = ['all', ...folders.map((f) => f.name)];
const list = ref([...seedFiles]);
const dragging = ref(false);

/** 子文档行（图谱增密）：每分类取 2 个示例文档名 */
const docsByCat = folders.reduce((m, f) => {
  m[f.name] = seedFiles.filter((x) => x.cat === f.name).slice(0, 2).map((x) => x.name.replace(/\.[a-z0-9]+$/i, ''));
  return m;
}, {});

/** ⚠ 示例关联边——接 GET /api/v1/files/relevance 后删除（每条线有业务含义） */
const fileLinks = [
  { a: '项目文档', b: '会议纪要', w: 0.58, label: '纪要关联项目' },
  { a: '项目文档', b: '合同档案', w: 0.62, label: '合同绑定项目' },
  { a: '合同档案', b: '财务报表', w: 0.55, label: '合同驱动结算' },
  { a: '项目文档', b: '人事档案', w: 0.38, label: '项目人力投入' },
  { a: '财务报表', b: '人事档案', w: 0.31, label: '薪酬核算关联' },
  { a: '培训资料', b: '规章制度', w: 0.47, label: '制度培训材料' },
  { a: '培训资料', b: '图片素材', w: 0.29, label: '课件配图引用' },
];

function onGraphSelect(cat) {
  tab.value = cat;
  if (cat !== 'all') toast.info(`已筛选分类「${cat}」`);
}

const filtered = computed(() => (tab.value === 'all' ? list.value : list.value.filter((f) => f.cat === tab.value)));

function onDrop(e) {
  dragging.value = false;
  const names = [...(e.dataTransfer?.files || [])].map((f) => f.name);
  if (names.length) {
    toast.info(`已接收 ${names.length} 个文件（mock 上传）——待接 POST /api/v1/files`);
  } else {
    toast.info('拖拽接收（mock）——浏览器文件对象仅演示');
  }
}
function pickFile() {
  toast.info('选择文件上传（mock）——IAB 环境不支持文件选择');
}
function download(f) {
  toast.success(`下载「${f.name}」（mock）——待接 GET /api/v1/files/${f.id}/raw`);
}
function remove(f) {
  list.value = list.value.filter((x) => x.id !== f.id);
  toast.success(`已删除「${f.name}」并写入审计日志（mock）`);
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">资料库</h1>
        <p class="page-sub text-tertiary">单文件 ≤ 20MB · 白名单 15 类 · 全员可浏览下载 · 示例数据</p>
      </div>
      <GlassButton variant="primary" @click="pickFile"><AppIcon name="plus" :size="14" /> 上传文件</GlassButton>
    </div>

    <!-- 资料相关性暗场板（1:1 对齐 Control AI 参考帧；点击条目联动下方筛选） -->
    <RelevanceGraph :folders="folders" :links="fileLinks" :docs="docsByCat" @select="onGraphSelect" />

    <!-- 关系洞察 + 问图谱（新增：图谱推理与本地问答，见 lib/relevance/graph.js） -->
    <RelevanceInsight :folders="folders" :files="list" />

    <!-- 拖拽上传区（PRD §6.4 上传控件：玻璃虚线框，拖入 accent 发光） -->
    <div
      class="dropzone"
      :class="{ dragging }"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="onDrop"
    >
      <AppIcon name="download" :size="22" />
      <span>拖拽文件到此处上传，或点击右上角「上传文件」</span>
      <span class="dz-hint text-tertiary">pdf / docx / xlsx / pptx / txt / md / csv / png / jpg / webp / gif / zip / 7z / mp4</span>
    </div>

    <Segmented
      :model-value="tab"
      :tabs="cats.map((c) => ({
        key: c,
        label: c === 'all' ? '全部' : c,
        badge: c === 'all' ? list.length : list.filter((f) => f.cat === c).length || '',
      }))"
      @update:model-value="tab = $event"
    />

    <GlassCard class="table-card" :hoverable="false">
      <table class="g-table">
        <thead>
          <tr><th>文件名</th><th>分类</th><th>大小</th><th>上传人</th><th>时间</th><th></th></tr>
        </thead>
        <tbody>
          <tr v-for="f in filtered" :key="f.id">
            <td class="td-strong file-name">
              <AppIcon name="folder" :size="14" class="file-ic" /> {{ f.name }}
            </td>
            <td><span class="badge accent">{{ f.cat }}</span></td>
            <td class="num text-secondary">{{ f.size }}</td>
            <td class="text-secondary">{{ f.owner }}</td>
            <td class="num text-secondary">{{ f.time }}</td>
            <td class="td-ops">
              <button class="op-btn" aria-label="下载" @click="download(f)"><AppIcon name="download" :size="13" /></button>
              <button v-if="canManage" class="op-btn" aria-label="删除" @click="remove(f)">
                <AppIcon name="logout" :size="13" />
              </button>
            </td>
          </tr>
          <tr v-if="!filtered.length">
            <td colspan="6" class="text-tertiary empty-row">该分类暂无文件</td>
          </tr>
        </tbody>
      </table>
    </GlassCard>
  </div>
</template>

<script>
// 简化 mock：读取 pinia store 的角色（真实权限在服务端，PRD §3.2）
import { useAppStore } from '../stores/app';
export default {
  methods: {
    useAppStoreRole() {
      return useAppStore().user?.role || 'admin';
    },
  },
};
</script>

<style scoped>
@import './page.css';
.dropzone {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 26px;
  border-radius: var(--radius-card);
  border: 1.5px dashed rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-secondary);
  font-size: var(--fs-13);
  transition: all 220ms var(--ease-standard);
}
.dropzone.dragging {
  border-color: rgba(var(--accent-rgb), 0.75);
  background: rgba(var(--accent-rgb), 0.08);
  box-shadow: 0 0 0 3px rgba(var(--accent-rgb), 0.2), 0 0 30px rgba(var(--accent-rgb), 0.15);
}
.dz-hint { font-size: var(--fs-12); }
.file-name { display: flex; align-items: center; gap: 8px; }
.file-ic { color: var(--accent-to); }
.empty-row { text-align: center; padding: 32px 0 !important; }
</style>
