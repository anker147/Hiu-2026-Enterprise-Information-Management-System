import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// 开发期经代理访问后端（PRD §2：生产期由 Rust 托管 dist，无 CORS）
export default defineConfig({
  base: './',
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2021',
    cssCodeSplit: true,
  },
});
