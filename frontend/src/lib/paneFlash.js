/**
 * v-pane-flash="key"：筛选 / 翻页后让列表容器轻量重入（8px 位移 + 淡入，240ms）。
 * key 变化时在容器上重放一次 .pane-flash 动画；不重挂子元素，卡片自身的入场动效不会跟着重放。
 * 关键字输入不要并入 key，避免逐字触发。样式与降级规则见 styles/motion.css。
 */
export const vPaneFlash = {
  mounted(el, binding) {
    el.__paneFlash = binding.value;
  },
  updated(el, binding) {
    if (binding.value === el.__paneFlash) return;
    el.__paneFlash = binding.value;
    el.classList.remove('pane-flash');
    void el.offsetWidth; // 强制回流，保证同名动画可以重放
    el.classList.add('pane-flash');
  },
};
