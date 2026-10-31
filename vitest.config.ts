import { defineConfig } from 'vitest/config'

// 服务端测试跑 node 环境；组件测试在文件头用 // @vitest-environment jsdom 声明
export default defineConfig({
  test: {
    include: ['server/tests/**/*.test.ts', 'client/**/*.test.{ts,tsx}'],
    environment: 'node',
    // 本机 jsdom 组件测试在并行满载时会超过默认 5s（单独跑均 ~2s）：抬高到 15s 防误报
    testTimeout: 15000,
  },
})
