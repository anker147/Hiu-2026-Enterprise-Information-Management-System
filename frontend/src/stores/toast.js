import { defineStore } from 'pinia';

let seq = 0;

/** 玻璃胶囊 Toast（PRD §6.4：顶部居中，3s 自动消失，语义色描边） */
export const useToastStore = defineStore('toast', {
  state: () => ({ items: [] }),
  actions: {
    push(message, type = 'info', duration = 3000) {
      const id = ++seq;
      this.items.push({ id, message, type });
      setTimeout(() => this.remove(id), duration);
    },
    success(msg) { this.push(msg, 'success'); },
    error(msg) { this.push(msg, 'error'); },
    info(msg) { this.push(msg, 'info'); },
    remove(id) {
      this.items = this.items.filter((t) => t.id !== id);
    },
  },
});
