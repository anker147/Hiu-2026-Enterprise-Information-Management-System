<script setup>
import { storeToRefs } from 'pinia';
import { fileLinks, files } from '../mock/data';
import { useLibraryStore } from '../stores/library';
import { useToastStore } from '../stores/toast';
import LibraryGalaxy from '../components/LibraryGalaxy.vue';

/**
 * 资料库关联星系预览（视觉复刻 luoluo-121/neural-creator-dashboard 的 hub 场景）
 * 星系板本体在 components/LibraryGalaxy.vue（资料库页嵌入的是它的紧凑档），这里只负责整页展示与点击提示。
 * 许可：PolyForm Noncommercial 1.0.0，课程学习用途，见 NOTICE.md
 */
const toast = useToastStore();
const { folders } = storeToRefs(useLibraryStore());

function openModule(folder) {
  if (!folder) return;
  toast.info(`打开「${folder.name}」· ${folder.count} 份（示例）`);
}
</script>

<template>
  <LibraryGalaxy :folders="folders" :files="files" :links="fileLinks" @open="openModule" />
</template>
