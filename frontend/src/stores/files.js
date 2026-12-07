import { defineStore } from 'pinia';
import * as api from '../api/endpoints';
import { mapFile } from '../api/dto';
import { CAPACITY_BYTES, validateFile } from '../lib/files';
import { can } from '../lib/permissions';
import { useToastStore } from './toast';
import { scheduleDemoReset } from '../api/resetDemo';

/** 删除权限（PRD §4.11）：删除需 files.manage；删除他人文件仅 admin / hr */
export function canDeleteFile(user, file) {
  if (!can(user?.role, 'files.manage')) return false;
  return file.ownerId === user?.id || user?.role === 'admin' || user?.role === 'hr';
}

/**
 * 资料库（PRD §4.11 / §8.5）：文件元数据 + 容量水位。
 * 数据来自 GET /files 与 GET /files/summary；上传走 multipart（XHR 取进度），删除后释放容量。
 */
export const useFileStore = defineStore('files', {
  state: () => ({
    items: [],
    capacity: { used_bytes: 0, total_bytes: CAPACITY_BYTES, pct: 0, level: 'ok' },
    loaded: false,
  }),
  getters: {
    sorted: (s) => [...s.items].sort((a, b) => b.at - a.at),
    usedBytes: (s) => s.capacity.used_bytes,
    /** 水位：ok < 80%，warn ≥ 80%，danger ≥ 90%（admin 工作台预警线） */
    usage() {
      const { used_bytes: used, total_bytes: total, pct, level } = this.capacity;
      return { used, total, pct, level };
    },
  },
  actions: {
    async load() {
      const [list, summary] = await Promise.allSettled([
        api.files.list({ page_size: 100 }),
        api.files.summary(),
      ]);
      if (list.status === 'fulfilled') {
        this.items = (list.value?.items || []).map(mapFile);
      }
      if (summary.status === 'fulfilled' && summary.value) {
        const s = summary.value;
        this.capacity = {
          used_bytes: s.used_bytes ?? 0,
          total_bytes: s.total_bytes ?? CAPACITY_BYTES,
          pct: s.pct ?? 0,
          level: s.level || 'ok',
        };
      }
      this.loaded = true;
      return this.items;
    },
    /** 只刷新容量与分类，不动已载入的文件列表 */
    async refreshCapacity() {
      try {
        const s = await api.files.summary();
        if (s) {
          this.capacity = {
            used_bytes: s.used_bytes ?? 0,
            total_bytes: s.total_bytes ?? CAPACITY_BYTES,
            pct: s.pct ?? 0,
            level: s.level || 'ok',
          };
        }
      } catch {
        // 容量刷新失败不影响主流程
      }
    },
    remove(id, actor) {
      const toast = useToastStore();
      const item = this.items.find((f) => f.id === id);
      if (!item) return { error: '文件不存在' };
      this.items = this.items.filter((f) => f.id !== id);
      api.files.remove(id)
        .then(() => this.refreshCapacity())
        .catch((err) => {
          this.items = [item, ...this.items];
          toast.error(err?.message || '删除文件失败');
        });
      return { item, persisted: true };
    },
    /**
     * 上传（POST /files，multipart：file + category）：进度取 XHR 的 upload.progress。
     * 失败 reject Error，弹窗把 message 显示在对应行。
     */
    upload(file, cat, actor, onProgress = () => {}) {
      const error = validateFile(file);
      if (error) return Promise.reject(new Error(error));
      return api.files.upload(file, cat, onProgress)
        .then((dto) => {
          const item = mapFile(dto);
          this.items = [item, ...this.items.filter((f) => f.id !== item.id)];
          this.refreshCapacity();
          return { item, persisted: true };
        }, (err) => {
          throw new Error(err?.message || '上传失败，请重试');
        });
    },
    /**
     * 下载（GET /files/{id}/raw）：走鉴权 Cookie 取回实体字节，再本地触发保存。
     * 用 fetch 而不是直接给 <a> 赋值，是为了在 401 / 404 时能拿到后端错误文案做提示。
     */
    async download(file) {
      const res = await fetch(api.files.rawUrl(file.id), { credentials: 'same-origin' });
      if (!res.ok) {
        let message = `下载失败（HTTP ${res.status}）`;
        try {
          const data = await res.json();
          if (data?.error?.message) message = data.error.message;
        } catch {
          // 非 JSON 错误体：保留兜底文案
        }
        throw new Error(message);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    },
    /** 登出 / 换号时清空文件列表与容量水位 */
    clear() {
      this.items = [];
      this.capacity = { used_bytes: 0, total_bytes: CAPACITY_BYTES, pct: 0, level: 'ok' };
      this.loaded = false;
    },
    reset() {
      scheduleDemoReset();
    },
  },
});
