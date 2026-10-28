import { describe, it, expect, afterAll } from 'vitest'
import { createApp } from '../index'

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
