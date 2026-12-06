<script setup>
import AppIcon from './AppIcon.vue';

/**
 * 统一空状态（PRD §6.1 反馈原则：无数据 / 无匹配时说明原因并给出下一步）
 * 图标 + 标题 + 补充说明 + 操作入口（默认插槽）；compact 为表格单元格内嵌的紧凑版
 */
defineProps({
  icon: { type: String, default: 'folder' },
  title: { type: String, required: true },
  hint: { type: String, default: '' },
  compact: { type: Boolean, default: false },
});
</script>

<template>
  <div class="empty-state" :class="{ compact }">
    <span class="es-icon" aria-hidden="true">
      <AppIcon :name="icon" :size="compact ? 16 : 20" />
    </span>
    <p class="es-title">{{ title }}</p>
    <p v-if="hint" class="es-hint">{{ hint }}</p>
    <div v-if="$slots.default" class="es-action"><slot /></div>
  </div>
</template>

<style scoped>
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 40px 16px;
  text-align: center;
}
.es-icon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin-bottom: 4px;
  border-radius: 14px;
  color: var(--accent-to);
  background: rgba(var(--accent-rgb), 0.12);
  border: 1px solid rgba(var(--accent-rgb), 0.22);
}
.es-title {
  margin: 0;
  font-size: var(--fs-14);
  font-weight: 600;
  color: var(--text-secondary);
}
.es-hint {
  margin: 0;
  max-width: 360px;
  font-size: var(--fs-13);
  line-height: 1.6;
  color: var(--text-tertiary);
}
.es-action { margin-top: 8px; }

/* 紧凑版：表格单元格内 */
.compact { padding: 12px; gap: 4px; }
.compact .es-icon {
  width: 36px;
  height: 36px;
  margin-bottom: 2px;
  border-radius: 12px;
}
.compact .es-title {
  font-size: var(--fs-13);
  font-weight: 500;
  color: var(--text-tertiary);
}
.compact .es-hint { font-size: var(--fs-12); }
</style>
