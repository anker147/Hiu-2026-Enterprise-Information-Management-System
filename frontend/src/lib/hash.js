/**
 * 口令预处理（前端不再做摘要）。
 *
 * 背景：身份认证已改为服务端 Argon2id（POST /auth/login、POST /auth/password），
 * 浏览器只负责把用户输入的口令原样交给后端，**不再**在本地生成 SHA-256 摘要 ——
 * 摘要不能当作口令使用，且在服务端换算法后无法兼容。
 *
 * 保留这个函数（以及它的异步形态）是因为登录表单、新建员工、改密弹窗都以
 * `await hashSecret(...)` 的写法调用它；这里只做原样透传，保持调用方零改动。
 */
export async function hashSecret(text) {
  return String(text ?? '');
}
