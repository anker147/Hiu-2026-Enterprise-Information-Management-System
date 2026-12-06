/**
 * v-scroll-fade：列表内容超出可视高度时给元素加 .is-overflow（配合样式做底部渐隐），放得下时不加。
 * 用在卡片内部可滚动的列表上：被裁掉的半行以渐隐收尾，而不是硬切。
 * 样式由使用方按 .is-overflow 编写；降级（reduced-motion / fx-off）不需要特殊处理——渐隐是静态的。
 */
const observers = new WeakMap();

function check(el) {
  el.classList.toggle('is-overflow', el.scrollHeight > el.clientHeight + 2);
}

export const vScrollFade = {
  mounted(el) {
    // 容器自身尺寸变化 + 首行尺寸变化都要重判；行数变化由组件更新时的 updated 钩子补上
    const ro = new ResizeObserver(() => check(el));
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    observers.set(el, ro);
    check(el);
  },
  updated(el) {
    check(el);
  },
  unmounted(el) {
    observers.get(el)?.disconnect();
    observers.delete(el);
  },
};
