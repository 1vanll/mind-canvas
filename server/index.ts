import express from 'express'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AppConfig } from './config'
import { createFilesRouter, errorMiddleware } from './files'
import { createAiRouter, type AiDeps } from './ai'
import { createAttachmentsRouter } from './attachments'

// Express 应用工厂：测试与启动共用；传 config 才挂文件/AI 路由（测试可注入临时 vault 与 fake runner）

// 本机服务边界：只接受本机 Host/Origin，挡住 DNS rebinding 页面。
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])
export function isLocalHostHeader(host: string | undefined): boolean {
  if (!host) return false
  try {
    return LOCAL_HOSTS.has(new URL(`http://${host}`).hostname)
  } catch {
    return false
  }
}
function isLocalOrigin(origin: string): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(origin).hostname)
  } catch {
    return false
  }
}

export function createApp(config?: AppConfig, aiDeps?: AiDeps): express.Express {
  const app = express()
  app.disable('x-powered-by')
  // 16mb：10MB 图片转 base64 ≈ 13.4MB（附件路由再按解码后大小校验 10MB 上限）
  app.use(express.json({ limit: '16mb' }))

  app.use((req, res, next) => {
    if (!isLocalHostHeader(req.headers.host)) {
      res.status(403).json({ error: 'forbidden-host' })
      return
    }
    const origin = req.headers.origin
    if (origin && !isLocalOrigin(origin)) {
      res.status(403).json({ error: 'forbidden-origin' })
      return
    }
    next()
  })

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true })
  })

  if (config) {
    app.use(createFilesRouter(config))
    app.use(createAiRouter(config, aiDeps))
    app.use(createAttachmentsRouter(config))
  }

  // 生产模式：托管前端产物 dist/
  const dist = resolve(fileURLToPath(import.meta.url), '../../dist')
  if (existsSync(dist)) {
    app.use(express.static(dist))
  }

  // 错误中间件必须在所有路由/静态之后
  app.use(errorMiddleware)

  return app
}
