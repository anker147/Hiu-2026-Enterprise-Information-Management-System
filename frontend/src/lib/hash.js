/**
 * 演示用口令摘要（SHA-256，Web Crypto）：浏览器只保存摘要，不保存明文。
 * 仅用于 mock 阶段演示「初始密码 / 修改密码后可登录」；真实方案为服务端 Argon2id（PRD §4.1 / §8.1）。
 * 非安全上下文（无 crypto.subtle）返回 null，此时所有账号回退为统一演示密码。
 */
export async function hashSecret(text) {
  if (!globalThis.crypto?.subtle) return null;
  const data = new TextEncoder().encode(`hiu-eims-demo:${text}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
