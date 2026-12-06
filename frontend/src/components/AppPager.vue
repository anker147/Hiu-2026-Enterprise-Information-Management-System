<script setup>
/**
 * 统一分页（PRD §7：?page=1&page_size=10 → { total, items }）。配合 lib/pagination.js 的 usePagination 使用。
 */
defineProps({
  page: { type: Number, required: true },
  totalPages: { type: Number, required: true },
  total: { type: Number, required: true },
  pageSize: { type: Number, default: 10 },
  pageList: { type: Array, required: true },
});
const emit = defineEmits(['update:page']);
</script>

<template>
  <nav v-if="total" class="pager" aria-label="分页">
    <span>共 {{ total }} 条 · 每页 {{ pageSize }} 条</span>
    <button class="pg" :disabled="page === 1" aria-label="上一页" @click="emit('update:page', page - 1)">‹</button>
    <button
      v-for="p in pageList"
      :key="p"
      class="pg num"
      :class="{ cur: p === page }"
      :aria-label="`第 ${p} 页`"
      :aria-current="p === page ? 'page' : undefined"
      @click="emit('update:page', p)"
    >{{ p }}</button>
    <button class="pg" :disabled="page === totalPages" aria-label="下一页" @click="emit('update:page', page + 1)">›</button>
  </nav>
</template>

<style scoped>
@import '../pages/page.css';
.pager .pg:disabled { opacity: 0.35; cursor: not-allowed; }
</style>
