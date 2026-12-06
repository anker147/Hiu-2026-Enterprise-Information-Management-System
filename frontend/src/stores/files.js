import { defineStore } from 'pinia';
import { files as seedFiles, employees as seedEmployees } from '../mock/data';
import { CAPACITY_BYTES, validateFile } from '../lib/files';
import { can } from '../lib/permissions';
import { toDateInput, addDays } from '../lib/format';
import { useLogStore } from './logs';

const STORAGE_KEY = 'eims.files.v1';
/** 水位示例：全库 1GB 已用约 92%，用来演示 admin 工作台的 > 90% 预警（PRD §4.11） */
const SEED_USAGE = 0.916;

const UNITS = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 };
const parseSize = (text) => {
  const [n, unit] = text.split(' ');
  return Math.round(parseFloat(n) * (UNITS[unit] || 1));
};
/** 示例数据的时间写法（今天 / 昨天 / MM-DD）→ 时间戳 */
function stampAt(text) {
  const today = toDateInput();
  const [d, hm] = text.split(' ');
  const date = d === '今天' ? today : d === '昨天' ? addDays(today, -1) : `2026-${d}`;
  return new Date(`${date}T${hm}:00`).getTime();
}

function seed() {
  const owners = new Map(seedEmployees.map((e) => [e.name, e]));
  return seedFiles.map((f) => ({
    id: f.id,
    name: f.name,
    cat: f.cat,
    bytes: parseSize(f.size),
    ownerId: owners.get(f.owner)?.id ?? 0,
    owner: f.owner,
    at: stampAt(f.time),
    // 标签与引用：关联星系 / 关系洞察的图谱由它们推导（示例数据；接 API 后由服务端返回）
    tags: [...(f.tags || [])],
    refs: [...(f.refs || [])],
  }));
}

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(v)) {
      // 早先存下的示例文件没有标签与引用：按 id 与文件名从种子回填（上传的文件没有对应种子，保持原样）
      const seeded = new Map(seed().map((f) => [f.id, f]));
      return v.map((item) => {
        const s = seeded.get(item?.id);
        return s && s.name === item.name && item.tags === undefined && item.refs === undefined
          ? { ...item, tags: s.tags, refs: s.refs }
          : item;
      });
    }
  } catch {
    // 存储不可用时回退示例数据
  }
  return seed();
}

/** 列表里只列了少量示例文件；其余占用量折算成基数，使初始水位贴近 SEED_USAGE */
const seedBytes = seed().reduce((sum, f) => sum + f.bytes, 0);
const baseBytes = Math.max(0, Math.round(CAPACITY_BYTES * SEED_USAGE) - seedBytes);

/** 删除权限（PRD §4.11）：删除需 files.manage；删除他人文件仅 admin / hr */
export function canDeleteFile(user, file) {
  if (!can(user?.role, 'files.manage')) return false;
  return file.ownerId === user?.id || user?.role === 'admin' || user?.role === 'hr';
}

/**
 * 资料库（PRD §4.11 / §8.5）：文件元数据 + 容量水位。示例数据为种子，上传 / 删除保存在当前浏览器。
 * 接 API 后替换为 GET/POST/DELETE /api/v1/files、GET /api/v1/files/summary。
 */
export const useFileStore = defineStore('files', {
  state: () => ({ items: read() }),
  getters: {
    sorted: (s) => [...s.items].sort((a, b) => b.at - a.at),
    usedBytes: (s) => baseBytes + s.items.reduce((sum, f) => sum + f.bytes, 0),
    /** 水位：ok < 80%，warn ≥ 80%，danger ≥ 90%（admin 工作台预警线） */
    usage() {
      const pct = +((this.usedBytes / CAPACITY_BYTES) * 100).toFixed(1);
      return { used: this.usedBytes, total: CAPACITY_BYTES, pct, level: pct >= 90 ? 'danger' : pct >= 80 ? 'warn' : 'ok' };
    },
  },
  actions: {
    persist() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.items));
        return true;
      } catch {
        return false;
      }
    },
    /** 上传成功后登记元数据；真实接口由服务端落盘（UUID 文件名）并返回记录 */
    add({ name, cat, bytes }, actor) {
      const item = {
        id: Math.max(0, ...this.items.map((f) => f.id)) + 1,
        name,
        cat,
        bytes,
        ownerId: actor.id,
        owner: actor.name,
        at: Date.now(),
      };
      this.items.unshift(item);
      useLogStore().write('system', `${actor.name} 上传文件「${name}」到「${cat}」`, actor);
      return { item, persisted: this.persist() };
    },
    remove(id, actor) {
      const item = this.items.find((f) => f.id === id);
      if (!item) return { error: '文件不存在' };
      this.items = this.items.filter((f) => f.id !== id);
      useLogStore().write('system', `${actor.name} 删除文件「${item.name}」（原上传人 ${item.owner}）`, actor);
      return { item, persisted: this.persist() };
    },
    /**
     * 模拟上传（POST /api/v1/files，multipart）：按文件大小推进进度，完成后登记。
     * 调试：控制台执行 `window.__eims.failUpload = true` 可让下一次上传失败，用来预览失败态。
     */
    upload(file, cat, actor, onProgress = () => {}) {
      return new Promise((resolve, reject) => {
        const error = validateFile(file);
        if (error) {
          reject(new Error(error));
          return;
        }
        const dbg = globalThis.__eims;
        const fail = !!dbg?.failUpload;
        if (dbg) dbg.failUpload = false;
        const duration = 600 + Math.min(1400, (file.size / (1024 * 1024)) * 260);
        const started = performance.now();
        const timer = setInterval(() => {
          const p = Math.min(100, Math.round(((performance.now() - started) / duration) * 100));
          if (fail && p >= 48) {
            clearInterval(timer);
            onProgress(48);
            reject(new Error('上传中断：网络错误，请重试'));
            return;
          }
          onProgress(p);
          if (p >= 100) {
            clearInterval(timer);
            resolve(this.add({ name: file.name, cat, bytes: file.size }, actor));
          }
        }, 60);
      });
    },
    reset() {
      this.items = seed();
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
    },
  },
});
