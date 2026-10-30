import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest'
import { createApp } from '../index'
import { request } from 'node:http'

// Task1：健康检查——服务端基座可创建、可监听、可响应
describe('GET /api/health', () => {
  let server: import('http').Server | undefined
  afterAll(() => new Promise<void>((r) => server?.close(() => r())))

  it('返回 200 与 {ok:true}', async () => {
    const app = createApp()
    server = app.listen(0)
    const port = (server.address() as { port: number }).port
    const res = await fetch(`http://127.0.0.1:${port}/api/health`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })
})

describe('本机 Host/Origin 边界', () => {
  let server: import('http').Server | undefined

  function statusFor(headers: Record<string, string>): Promise<number> {
    const port = (server!.address() as { port: number }).port
    return new Promise((resolve, reject) => {
      const req = request({ hostname: '127.0.0.1', port, path: '/api/health', headers }, (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      })
      req.on('error', reject)
      req.end()
    })
  }

  afterEach(() => new Promise<void>((r) => server?.close(() => r())))
  beforeEach(async () => {
    server = createApp().listen(0)
    await new Promise<void>((r) => server!.once('listening', () => r()))
  })

  it('拒绝非本机 Host（DNS rebinding）', async () => {
    expect(await statusFor({ Host: 'evil.example:5170' })).toBe(403)
  })

  it('拒绝非本机 Origin；本机 Origin 放行', async () => {
    expect(await statusFor({ Host: '127.0.0.1', Origin: 'https://evil.example' })).toBe(403)
    expect(await statusFor({ Host: '127.0.0.1', Origin: 'http://localhost:5173' })).toBe(200)
  })
})
