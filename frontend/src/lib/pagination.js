import { ref, computed, watch } from 'vue';

/**
 * 列表分页（对齐 PRD §7 的分页约定：?page=1&page_size=10 → { total, items }）。
 * 用法：const pager = usePagination(filtered, 10, [keyword, filter])
 * - source：完整列表的 ref / computed；items：当前页切片；total / totalPages 交给 <AppPager>
 * - resetOn：这些依赖变化时回到第 1 页（筛选条件）；列表缩短时自动收敛到最后一页
 */
export function usePagination(source, pageSize = 10, resetOn = []) {
  const page = ref(1);
  const total = computed(() => source.value.length);
  const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));
  const items = computed(() => source.value.slice((page.value - 1) * pageSize, page.value * pageSize));
  /** 页码窗口：最多 5 个，围绕当前页 */
  const pageList = computed(() => {
    const n = totalPages.value;
    const start = Math.max(1, Math.min(page.value - 2, n - 4));
    return Array.from({ length: Math.min(5, n) }, (_, i) => start + i);
  });

  watch(totalPages, (n) => {
    if (page.value > n) page.value = n;
  });
  watch(resetOn, () => {
    page.value = 1;
  });

  return { page, total, totalPages, pageList, items };
}
