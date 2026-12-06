<script setup>
import { ref, onBeforeUnmount } from 'vue';
import AppIcon from './AppIcon.vue';

/**
 * 玻璃弹窗（PRD §6.4）：原生 <dialog> 顶层渲染，不受 3D / 滤镜祖先影响，Esc 关闭。
 * 用法：const dlg = ref(null); dlg.value.open(); dlg.value.close()
 * 进出场走 transition + @starting-style：scale(0.92) + blur 涌入，淡出收起（PRD §6.5 #8）
 */
const props = defineProps({
  title: { type: String, default: '' },
  width: { type: String, default: '480px' }, // CSS 宽度值，窄屏自动收敛到视口
  closable: { type: Boolean, default: true }, // false：无 ×、Esc 无效（如首次登录强制改密）
});
const emit = defineEmits(['close', 'closed']);

const EXIT_MS = 240; // 与退场过渡时长一致
const el = ref(null);
let closedTimer = 0;

function open() {
  if (el.value && !el.value.open) {
    clearTimeout(closedTimer);
    el.value.showModal();
  }
}
function close() {
  if (el.value?.open) el.value.close();
}
/** Esc：不可关闭的弹窗拦截默认行为 */
function onCancel(e) {
  if (!props.closable) e.preventDefault();
}
/** close 随原生关闭立即触发；closed 在退场过渡结束后才触发——清空内容的弹窗应监听 closed，避免淡出时内容先消失 */
function onClose() {
  emit('close');
  clearTimeout(closedTimer);
  closedTimer = setTimeout(() => emit('closed'), EXIT_MS);
}
onBeforeUnmount(() => clearTimeout(closedTimer));
defineExpose({ open, close });
</script>

<template>
  <dialog
    ref="el"
    class="glass-dialog"
    :style="{ '--dlg-w': width }"
    :aria-label="title"
    @cancel="onCancel"
    @close="onClose"
  >
    <header v-if="title || $slots.head" class="dlg-head">
      <slot name="head">
        <h2 class="dlg-title">{{ title }}</h2>
      </slot>
    </header>
    <div class="dlg-body"><slot /></div>
    <footer v-if="$slots.foot" class="dlg-foot"><slot name="foot" /></footer>
    <button v-if="closable" type="button" class="dlg-x" aria-label="关闭" @click="close">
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
  /* 排布属性写在基础态：关闭过渡的 200ms 里 display 仍是 flex，只挂在 [open] 上会在这瞬间退回横向排列 */
  flex-direction: column;
  opacity: 0;
  transform: translateY(14px) scale(0.92);
  filter: blur(6px);
  transition:
    opacity 200ms var(--ease-standard),
    transform 200ms var(--ease-standard),
    filter 200ms var(--ease-standard),
    overlay 200ms allow-discrete,
    display 200ms allow-discrete;
}
.glass-dialog[open] {
  display: flex;
  opacity: 1;
  transform: none;
  filter: none;
  transition:
    opacity var(--dur-page) var(--ease-standard),
    transform 300ms var(--ease-spring),
    filter var(--dur-page) var(--ease-standard),
    overlay var(--dur-page) allow-discrete,
    display var(--dur-page) allow-discrete;
}
@starting-style {
  .glass-dialog[open] {
    opacity: 0;
    transform: translateY(14px) scale(0.92);
    filter: blur(6px);
  }
}
/* 遮罩：PRD §6.4 rgba(5,8,20,0.6) + blur(8px) */
.glass-dialog::backdrop {
  background: rgba(5, 8, 20, 0.6);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  opacity: 0;
  transition:
    opacity 200ms var(--ease-standard),
    overlay 200ms allow-discrete,
    display 200ms allow-discrete;
}
.glass-dialog[open]::backdrop {
  opacity: 1;
  transition:
    opacity var(--dur-page) var(--ease-standard),
    overlay var(--dur-page) allow-discrete,
    display var(--dur-page) allow-discrete;
}
@starting-style {
  .glass-dialog[open]::backdrop { opacity: 0; }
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
