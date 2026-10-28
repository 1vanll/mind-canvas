import express from 'express'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Express 应用工厂：测试与启动共用；后续 Task 4/5 在此挂文件与 AI 路由
export function createApp(): express.Express {
  const app = express()
  app.use(express.json({ limit: '10mb' }))

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true })
  })

  // 生产模式：托管前端产物 dist/
  const dist = resolve(fileURLToPath(import.meta.url), '../../dist')
  if (existsSync(dist)) {
    app.use(express.static(dist))
  }

  return app
}
