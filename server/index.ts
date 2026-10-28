import express from 'express'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AppConfig } from './config'
import { createFilesRouter, errorMiddleware } from './files'
import { createAiRouter, type AiDeps } from './ai'

// Express 应用工厂：测试与启动共用；传 config 才挂文件/AI 路由（测试可注入临时 vault 与 fake runner）
export function createApp(config?: AppConfig, aiDeps?: AiDeps): express.Express {
  const app = express()
  app.use(express.json({ limit: '10mb' }))

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true })
  })

  if (config) {
    app.use(createFilesRouter(config))
    app.use(createAiRouter(config, aiDeps))
  }

  app.use(errorMiddleware)

  // 生产模式：托管前端产物 dist/
  const dist = resolve(fileURLToPath(import.meta.url), '../../dist')
  if (existsSync(dist)) {
    app.use(express.static(dist))
  }

  return app
}
