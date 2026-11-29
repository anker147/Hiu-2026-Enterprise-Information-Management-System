<script setup>
import { useToastStore } from '../stores/toast';

const store = useToastStore();
</script>

<template>
  <!-- Toast 规范（PRD §6.4）：顶部居中玻璃胶囊，语义色描边，3s 消失 -->
  <div class="toast-region" aria-live="polite">
    <transition-group name="toast">
      <div v-for="t in store.items" :key="t.id" class="glass-card pad-dense toast" :class="t.type">
        {{ t.message }}
      </div>
    </transition-group>
  </div>
</template>

<style scoped>
.toast-region {
  position: fixed;
  top: calc(var(--topbar-h) + 12px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 90;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}
.toast {
  padding: 8px 20px;
  font-size: var(--fs-13);
  white-space: nowrap;
}
.toast.success { border-color: rgba(52, 211, 153, 0.5); }
.toast.error { border-color: rgba(248, 113, 113, 0.5); }
.toast.info { border-color: rgba(var(--accent-rgb), 0.5); }
</style>
