<script setup>
import { ref } from 'vue';

/**
 * 按钮规范（PRD §6.4）：主按钮 accent 渐变底 + 液态按压 scale(0.96)
 * 微交互（参考 2）：点击处涟漪扩散——状态反馈"已接收到你的操作"
 */
defineProps({
  variant: { type: String, default: 'glass' }, // glass | primary
  type: { type: String, default: 'button' },
  disabled: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
});

const ripples = ref([]);
let seq = 0;

function spawnRipple(e) {
  const rect = e.currentTarget.getBoundingClientRect();
  const id = ++seq;
  ripples.value.push({
    id,
    x: e.clientX - rect.left,
    y: e.clientY - rect.top,
  });
  setTimeout(() => {
    ripples.value = ripples.value.filter((r) => r.id !== id);
  }, 650);
}
</script>

<template>
  <button
    class="glass-btn"
    :class="[variant, { loading }]"
    :type="type"
    :disabled="disabled || loading"
    @click="spawnRipple"
  >
    <span v-if="loading" class="spinner" aria-hidden="true"></span>
    <slot />
    <span
      v-for="r in ripples"
      :key="r.id"
      class="ripple-dot"
      :style="{ left: r.x + 'px', top: r.y + 'px' }"
      aria-hidden="true"
    ></span>
  </button>
</template>

<style scoped>
.glass-btn { min-width: 88px; position: relative; overflow: hidden; }
.loading { pointer-events: none; }

.spinner {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.25);
  border-top-color: currentColor;
  animation: spin 700ms linear infinite;
}
.primary .spinner { border-color: rgba(var(--on-accent-rgb), 0.25); border-top-color: var(--on-accent); }
@keyframes spin { to { transform: rotate(360deg); } }

/* 点击涟漪：从点击点扩散淡出 */
.ripple-dot {
  position: absolute;
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  border-radius: 50%;
  pointer-events: none;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.55), rgba(255, 255, 255, 0.18) 55%, transparent 70%);
  animation: ripple-spread 620ms var(--ease-standard) forwards;
}
.primary .ripple-dot {
  background: radial-gradient(circle, rgba(255, 255, 255, 0.75), rgba(255, 255, 255, 0.25) 55%, transparent 70%);
}
@keyframes ripple-spread {
  from { transform: scale(1); opacity: 0.9; }
  to { transform: scale(16); opacity: 0; }
}
</style>
