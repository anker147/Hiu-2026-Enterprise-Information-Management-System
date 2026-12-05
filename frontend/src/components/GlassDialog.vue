<script setup>
import { ref } from 'vue';
import AppIcon from './AppIcon.vue';

/**
 * 玻璃弹窗（PRD §6.4）：原生 <dialog> 顶层渲染，不受 3D / 滤镜祖先影响，Esc 关闭。
 * 用法：const dlg = ref(null); dlg.value.open(); dlg.value.close()
 */
defineProps({
  title: { type: String, default: '' },
  width: { type: String, default: '480px' }, // CSS 宽度值，窄屏自动收敛到视口
});
const emit = defineEmits(['close']);

const el = ref(null);
function open() {
  if (el.value && !el.value.open) el.value.showModal();
}
function close() {
  if (el.value?.open) el.value.close();
}
defineExpose({ open, close });
</script>

<template>
  <dialog
    ref="el"
    class="glass-dialog"
    :style="{ '--dlg-w': width }"
    :aria-label="title"
    @close="emit('close')"
  >
    <header v-if="title || $slots.head" class="dlg-head">
      <slot name="head">
        <h2 class="dlg-title">{{ title }}</h2>
      </slot>
    </header>
    <div class="dlg-body"><slot /></div>
    <footer v-if="$slots.foot" class="dlg-foot"><slot name="foot" /></footer>
    <button type="button" class="dlg-x" aria-label="关闭" @click="close">
      <AppIcon name="close" :size="16" />
    </button>
  </dialog>
</template>

<style scoped>
.glass-dialog {
  position: relative;
  width: min(var(--dlg-w, 480px), calc(100vw - 32px));
  max-height: calc(100vh - 48px);
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: var(--radius-modal);
  background: rgba(15, 20, 38, 0.86);
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  color: var(--text-primary);
  box-shadow: 0 32px 90px rgba(0, 0, 0, 0.6), var(--glass-highlight);
  overflow: hidden;
}
.glass-dialog[open] {
  display: flex;
  flex-direction: column;
  animation: dlg-in 300ms var(--ease-spring);
}
.glass-dialog::backdrop {
  background: rgba(5, 8, 20, 0.62);
  -webkit-backdrop-filter: blur(5px);
  backdrop-filter: blur(5px);
}
@keyframes dlg-in {
  from { opacity: 0; transform: translateY(14px) scale(0.96); }
  to { opacity: 1; transform: none; }
}
.dlg-head {
  display: flex;
  align-items: center;
  padding: 18px 56px 0 24px;
}
.dlg-title {
  margin: 0;
  font-size: var(--fs-16);
  font-weight: 600;
}
.dlg-x {
  position: absolute;
  top: 14px;
  right: 16px;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 8px;
  background: none;
  color: var(--text-tertiary);
  cursor: pointer;
  transition: all var(--dur-micro) var(--ease-standard);
}
.dlg-x:hover { background: rgba(255, 255, 255, 0.08); color: var(--text-primary); }
.dlg-body {
  display: grid;
  gap: 14px;
  padding: 16px 24px 20px;
  overflow-y: auto;
}
.dlg-foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 0 24px 20px;
}
</style>
