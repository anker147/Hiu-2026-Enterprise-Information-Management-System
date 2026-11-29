<script setup>
/**
 * 玻璃分段器（微交互参考 2：切换类微交互）
 * 页签切换的统一控件：滑块 spring 滑动 + 语义角标
 */
defineProps({
  tabs: { type: Array, required: true }, // [{ key, label, badge? }]
  modelValue: { type: [String, Number], required: true },
});
defineEmits(['update:modelValue']);
</script>

<template>
  <div class="seg glass-card pad-dense" role="tablist">
    <template v-for="t in tabs" :key="t.key">
      <button
        class="seg-item"
        :class="{ active: modelValue === t.key }"
        role="tab"
        :aria-selected="modelValue === t.key"
        @click="$emit('update:modelValue', t.key)"
      >
        {{ t.label }}
        <span v-if="t.badge != null && t.badge !== ''" class="seg-badge num">{{ t.badge }}</span>
      </button>
    </template>
  </div>
</template>

<style scoped>
.seg {
  display: inline-flex;
  gap: 4px;
  padding: 4px !important;
  border-radius: var(--radius-btn);
}
.seg-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 16px;
  border: none;
  border-radius: 9px;
  background: none;
  color: var(--text-secondary);
  font-size: var(--fs-13);
  font-family: inherit;
  cursor: pointer;
  transition: all 200ms var(--ease-standard);
}
.seg-item:hover { color: var(--text-primary); background: rgba(255, 255, 255, 0.05); }
.seg-item.active {
  background: rgba(var(--accent-rgb), 0.16);
  color: var(--text-primary);
  box-shadow: inset 0 0 0 1px rgba(var(--accent-rgb), 0.3);
}
.seg-badge {
  padding: 0 6px;
  border-radius: 7px;
  background: rgba(var(--accent-rgb), 0.22);
  color: var(--accent-to);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.5;
}
</style>
