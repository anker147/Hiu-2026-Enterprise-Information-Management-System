/**
 * HTTP 客户端（唯一出口）：/api/v1 + 会话 Cookie + 统一错误。
 *
 * 约定：
 * - 开发期由 Vite 代理 `/api` → http://localhost:8080，生产期由 Rust 托管 dist，均同源；
 *   因此用 `credentials: 'same-origin'`，HttpOnly 会话 Cookie 自动携带。
 * - 后端错误统一为 `{ error: { code, message, details } }`，这里翻译成 ApiError，
 *   页面只需要读 `error.message` 就能直接展示中文文案。
 * - 401 统一交给 `onUnauthorized`（由 bootstrap 注入：清会话 + 回登录页）。
 */

const BASE = '/api/v1';

export class ApiError extends Error {
  constructor(message, { code = 'ERROR', status = 0, details = null } = {}) {
    super(message || '请求失败');
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

let unauthorizedHandler = null;

/** 注入 401 处理器；只在 bootstrap 里调用一次 */
export function onUnauthorized(fn) {
  unauthorizedHandler = fn;
}

function buildUrl(path, query) {
  const url = `${BASE}${path}`;
  if (!query) return url;
  const qs = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    qs.set(key, String(value));
  });
  const s = qs.toString();
  return s ? `${url}?${s}` : url;
}

/**
 * @param {string} path  以 / 开头的资源路径（不含 /api/v1）
 * @param {{ method?: string, body?: any, query?: object, signal?: AbortSignal, silent?: boolean }} options
 *        silent = true 时不触发全局 401 处理（登录、会话探测自己处理）
 */
export async function request(path, { method = 'GET', body, query, signal, silent = false } = {}) {
  const options = {
    method,
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal,
  };
  if (body instanceof FormData) {
    options.body = body;
  } else if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(buildUrl(path, query), options);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError('网络异常，请确认后端服务已启动', { code: 'NETWORK_ERROR' });
  }

  if (res.status === 204) return null;

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const detail = data?.error || {};
    if (res.status === 401 && !silent) unauthorizedHandler?.();
    throw new ApiError(detail.message || `请求失败（HTTP ${res.status}）`, {
      code: detail.code || `HTTP_${res.status}`,
      status: res.status,
      details: detail.details ?? null,
    });
  }
  return data;
}

export const get = (path, query, options = {}) => request(path, { ...options, query });
export const post = (path, body, options = {}) => request(path, { ...options, method: 'POST', body });
export const put = (path, body, options = {}) => request(path, { ...options, method: 'PUT', body });
export const patch = (path, body, options = {}) => request(path, { ...options, method: 'PATCH', body });
export const del = (path, options = {}) => request(path, { ...options, method: 'DELETE' });

/**
 * multipart 上传（XHR 才能拿到进度）。
 * 成功 resolve 后端 JSON；失败 reject ApiError（message 可直接展示）。
 *
 * @param {string} path   以 / 开头的资源路径（不含 /api/v1）
 * @param {FormData} formData
 * @param {Function|{ method?: string, onProgress?: Function }} [options]
 *        第三个参数兼容旧写法（直接传 onProgress 函数）；
 *        method 默认 POST —— 头像接口契约是 PUT /employees/:id/avatar，必须显式指定，
 *        否则 Axum 会因方法不匹配直接返回 405。
 *
 * 注意：不要手动设置 Content-Type，浏览器会自动带上 multipart 的 boundary；
 * 手写 `multipart/form-data` 反而会丢掉 boundary 导致后端解析失败。
 */
export function upload(path, formData, options = {}) {
  const { method = 'POST', onProgress } = typeof options === 'function'
    ? { onProgress: options }
    : (options || {});
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, BASE + path);
    xhr.withCredentials = true;
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.onload = () => {
      const data = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve(data);
        return;
      }
      const detail = data?.error || {};
      reject(new ApiError(detail.message || `上传失败（HTTP ${xhr.status}）`, {
        code: detail.code || `HTTP_${xhr.status}`,
        status: xhr.status,
        details: detail.details ?? null,
      }));
    };
    xhr.onerror = () => reject(new ApiError('上传中断：网络错误，请重试', { code: 'NETWORK_ERROR' }));
    xhr.onabort = () => reject(new ApiError('上传已取消', { code: 'ABORTED' }));
    xhr.send(formData);
  });
}
