import { defineStore } from 'pinia';
import { folders as seedFolders } from '../mock/data';

const STORAGE_KEY = 'eims.library.folders.v1';
const MANAGERS = ['admin', 'gm', 'hr'];
const PALETTE = [
  ['#60A5FA', '#93C5FD', '#1E3A8A'], ['#22D3EE', '#5EEAD4', '#155E75'],
  ['#A78BFA', '#A5B4FC', '#2E1065'], ['#6EE7B7', '#67E8F9', '#134E4A'],
];
const nameKey = (name) => name.normalize('NFKC').toLowerCase();

export const canCreateLibraryFolder = (role) => MANAGERS.includes(role);

function readCustomFolders() {
  try {
    const items = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(items)) return [];
    const names = new Set([...seedFolders.map((folder) => nameKey(folder.name)), 'all']);
    const ids = new Set();
    return items.filter((item) => {
      if (!item || typeof item.id !== 'string' || !item.id.startsWith('custom:') || ids.has(item.id)
        || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 40
        || typeof item.createdAt !== 'string' || !Number.isFinite(Date.parse(item.createdAt))) return false;
      const key = nameKey(item.name.trim());
      if (names.has(key)) return false;
      names.add(key);
      ids.add(item.id);
      return true;
    }).map(({ id, name, createdAt }) => ({ id, name: name.trim(), createdAt }));
  } catch {
    return [];
  }
}

export const useLibraryStore = defineStore('library', {
  state: () => ({ customFolders: readCustomFolders() }),
  getters: {
    folders: ({ customFolders }) => [
      ...seedFolders,
      ...customFolders.map((folder, i) => {
        const [colorA, colorB, colorC] = PALETTE[i % PALETTE.length];
        return { ...folder, count: 0, icon: 'folder', colorA, colorB, colorC,
          updated: folder.createdAt.slice(0, 10) };
      }),
    ],
  },
  actions: {
    createFolder(rawName, role) {
      if (!canCreateLibraryFolder(role)) return { error: '没有新建文件夹的权限' };
      const name = rawName.trim();
      if (!name || name.length > 40) return { error: '请输入 1–40 字的文件夹名称' };
      const key = nameKey(name);
      if (key === 'all' || this.folders.some((folder) => nameKey(folder.name) === key)) {
        return { error: '该文件夹名称已存在或是保留名称' };
      }
      const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const folder = { id: `custom:${id}`, name, createdAt: new Date().toISOString() };
      this.customFolders.push(folder);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.customFolders));
        return { folder, persisted: true };
      } catch {
        return { folder, persisted: false };
      }
    },
    /** 恢复示例数据：移除全部自建文件夹（系统管理页调用） */
    reset() {
      this.customFolders = [];
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
    },
  },
});
