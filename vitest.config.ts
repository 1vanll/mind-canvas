import { defineConfig } from 'vitest/config'

// 服务端测试跑 node 环境；组件测试在文件头用 // @vitest-environment jsdom 声明
export default defineConfig({
  test: {
    include: ['server/tests/**/*.test.ts', 'client/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
})
