import { reactive } from 'vue';

/**
 * 模拟接口时延与失败（仅 mock 阶段）：让「加载骨架屏 / 失败重试」在接 API 前就能定稿与演示。
 * - 同一 key 每次整页加载只「请求」一次，之后命中缓存；数据的响应式更新仍由各 store 负责
 * - 调试：控制台执行 `window.__eims.failNext = true` 让下一次请求失败；`window.__eims.delay = 3000` 放慢时延，用来预览失败态 / 骨架屏
 */
const cache = new Set();

export function mockFetch(key, { delay = 280 } = {}) {
  return new Promise((resolve, reject) => {
    const dbg = globalThis.__eims || {};
    // 调试开关优先于缓存，方便随时预览骨架屏 / 失败态
    if (dbg.failNext) {
      dbg.failNext = false;
      reject(new Error('模拟接口失败'));
      return;
    }
    if (cache.has(key)) {
      resolve();
      return;
    }
    setTimeout(() => {
      cache.add(key);
      resolve();
    }, dbg.delay > 0 ? dbg.delay : delay);
  });
}

/**
 * 用法：const { state, retry } = useMockLoad({ stats: { delay: 280 }, notices: {} })
 * state[key]：'loading' | 'error' | 'ready'
 */
export function useMockLoad(plan) {
  const state = reactive(Object.fromEntries(Object.keys(plan).map((k) => [k, 'loading'])));
  const run = (key) => {
    state[key] = 'loading';
    mockFetch(key, plan[key]).then(
      () => {
        state[key] = 'ready';
      },
      () => {
        state[key] = 'error';
      },
    );
  };
  Object.keys(plan).forEach(run);
  return { state, retry: run };
}
