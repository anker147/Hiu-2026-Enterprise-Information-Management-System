<script setup>
import { computed } from 'vue';

/**
 * iOS 质感玻璃开关（微交互参考 2：开关切换）
 * - 滑块 spring 弹性 + 选中态 accent 渐变 + 发光
 * - 尺寸随 scale 令牌：w 40 / h 22 / knob 16
 */
const props = defineProps({
  modelValue: { type: Boolean, default: false },
  label: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue']);

const checked = computed(() => props.modelValue);
function toggle() {
  if (!props.disabled) emit('update:modelValue', !props.modelValue);
}
</script>

<template>
  <button
    class="mswitch"
    :class="{ on: checked }"
    role="switch"
    :aria-checked="checked"
    :aria-label="label"
    :disabled="disabled"
    @click="toggle"
  >
    <span class="knob" aria-hidden="true"></span>
  </button>
</template>

<style scoped>
.mswitch {
  position: relative;
  width: 40px;
  height: 22px;
  border-radius: 12px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.08);
  cursor: pointer;
  transition: background 220ms var(--ease-standard), border-color 220ms var(--ease-standard), box-shadow 220ms var(--ease-standard);
  padding: 0;
}
.mswitch:disabled { opacity: 0.5; cursor: not-allowed; }

.knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #E8EEF6;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
  transition: transform 380ms var(--ease-spring), background 200ms var(--ease-standard);
}

.mswitch.on {
  background: var(--accent);
  border-color: rgba(var(--accent-rgb), 0.6);
  box-shadow: 0 0 14px rgba(var(--accent-rgb), 0.35);
}
.mswitch.on .knob {
  transform: translateX(18px);
  background: #ffffff;
}
.mswitch:active:not(:disabled) .knob { transform: scale(0.9); }
.mswitch.on:active:not(:disabled) .knob { transform: translateX(18px) scale(0.9); }
</style>
