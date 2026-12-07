import { defineStore } from 'pinia';
import * as api from '../api/endpoints';
import { mapFolder } from '../api/dto';
import { toDateInput } from '../lib/format';
import { useToastStore } from './toast';
import { scheduleDemoReset } from '../api/resetDemo';

const MANAGERS = ['admin', 'gm', 'hr'];
const PALETTE = [
  ['#60A5FA', '#93C5FD', '#1E3A8A'], ['#22D3EE', '#5EEAD4', '#155E75'],
  ['#A78BFA', '#A5B4FC', '#2E1065'], ['#6EE7B7', '#67E8F9', '#134E4A'],
];
const nameKey = (name) => name.normalize('NFKC').toLowerCase();

export const canCreateLibraryFolder = (role) => MANAGERS.includes(role);

/** 分类 → 全息环用的配色 / 图标（服务端只给名字与计数，视觉参数在这里补齐） */
function decorate(folder, i) {
  const [colorA, colorB, colorC] = PALETTE[i % PALETTE.length];
  return { ...folder, icon: 'folder', colorA, colorB, colorC };
}

/**
 * 资料库分类（PRD §4.11）：分类页签、上传目标与全息文件夹环共用一份数据。
 * 来源 GET /files/summary 的 folders（含自建分类），新建分类走 POST /folders。
 */
export const useLibraryStore = defineStore('library', {
  state: () => ({
    folders: [],
    /** GET /files/graph：显式引用 + 共同标签推出的文件关系，用于星系连线与分类关联 */
    graph: { nodes: [], edges: [] },
    loaded: false,
  }),
  getters: {
    names: (s) => s.folders.map((f) => f.name),
  },
  actions: {
    async load() {
      const [summary, graph] = await Promise.allSettled([
        api.files.summary(),
        api.files.graph(),
      ]);
      if (summary.status === 'fulfilled') {
        this.folders = (summary.value?.folders || []).map(mapFolder).map(decorate);
      } else {
        this.folders = [];
      }
      if (graph.status === 'fulfilled' && graph.value) {
        this.graph = { nodes: graph.value.nodes || [], edges: graph.value.edges || [] };
      }
      this.loaded = true;
      return this.folders;
    },
    createFolder(rawName, role) {
      const toast = useToastStore();
      if (!canCreateLibraryFolder(role)) return { error: '没有新建文件夹的权限' };
      const name = String(rawName || '').trim();
      if (!name || name.length > 40) return { error: '请输入 1–40 字的文件夹名称' };
      const key = nameKey(name);
      if (key === 'all' || this.folders.some((folder) => nameKey(folder.name) === key)) {
        return { error: '该文件夹名称已存在或是保留名称' };
      }
      const temp = decorate({ id: `custom:pending-${Date.now()}`, name, count: 0, updated: toDateInput() }, this.folders.length);
      this.folders = [...this.folders, temp];
      api.folders.create(name).then((dto) => {
        const saved = decorate(mapFolder(dto), this.folders.length);
        this.folders = this.folders.map((f) => (f.id === temp.id ? saved : f));
      }).catch((err) => {
        this.folders = this.folders.filter((f) => f.id !== temp.id);
        toast.error(err?.message || '新建文件夹失败');
      });
      return { folder: temp, persisted: true };
    },
    /** 登出 / 换号时清空分类与全息环关联图 */
    clear() {
      this.folders = [];
      this.graph = { nodes: [], edges: [] };
      this.loaded = false;
    },
    reset() {
      scheduleDemoReset();
    },
  },
});
