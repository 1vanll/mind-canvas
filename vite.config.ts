import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 前端：client/ 为根，/api 代理到本地 Express(5170)，产物输出到 dist/ 由 server 托管
export default defineConfig({
  root: 'client',
  plugins: [react()],
  server: {
    port: 5173,
    open: true, // 启动后自动用默认浏览器打开 http://localhost:5173
    proxy: { '/api': 'http://localhost:5170' },
  },
  build: { outDir: '../dist', emptyOutDir: true },
})
