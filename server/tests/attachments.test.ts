// 附件 API：截图入库（magic-bytes 校验、原子写）与 nosniff 读取
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../index'
import { DEFAULT_WORKSPACE_DIR, type AppConfig } from '../config'
import { ATTACHMENT_MAX_BYTES } from '../attachments'

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
const JPEG_HEAD = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)])

let vault = ''
let server: ReturnType<ReturnType<typeof createApp>['listen']> | null = null
let base = ''

beforeAll(async () => {
  vault = mkdtempSync(join(tmpdir(), 'td-att-'))
  const config: AppConfig = {
    vaultRoot: vault, workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: false,
  }
  server = createApp(config).listen(0)
  const port = (server.address() as { port: number }).port
  base = `http://127.0.0.1:${port}`
})

afterAll(() => {
  rmSync(vault, { recursive: true, force: true })
  return new Promise<void>((r) => server?.close(() => r()))
})

const post = (body: unknown) =>
  fetch(`${base}/api/attachment`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })

const attachmentFiles = () => {
  try { return readdirSync(join(vault, 'attachments')) } catch { return [] }
}

describe('POST /api/attachment', () => {
  it('png 正常入库：返回 attachments/ 路径，字节一致', async () => {
    const res = await post({ dataBase64: PNG_1PX.toString('base64'), mime: 'image/png' })
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.ok).toBe(true)
    expect(json.path).toMatch(/^attachments\/图片-\d{8}-\d{6}-[0-9a-f]{6}\.png$/)
    const onDisk = readFileSync(join(vault, json.path))
    expect(Buffer.compare(onDisk, PNG_1PX)).toBe(0)
  })

  it('声明 png 实为 jpeg 字节 → 415 且不落盘', async () => {
    const before = attachmentFiles().length
    const res = await post({ dataBase64: JPEG_HEAD.toString('base64'), mime: 'image/png' })
    expect(res.status).toBe(415)
    expect(attachmentFiles().length).toBe(before)
  })

  it('image/svg+xml → 415（同源 SVG 可执行脚本，不收）', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
    const res = await post({ dataBase64: svg.toString('base64'), mime: 'image/svg+xml' })
    expect(res.status).toBe(415)
  })

  it('超过上限 → 413', async () => {
    const big = Buffer.alloc(ATTACHMENT_MAX_BYTES + 1)
    PNG_1PX.copy(big, 0)
    const res = await post({ dataBase64: big.toString('base64'), mime: 'image/png' })
    expect(res.status).toBe(413)
  })

  it('坏 base64 → 400', async () => {
    const res = await post({ dataBase64: '###不是base64###', mime: 'image/png' })
    expect(res.status).toBe(400)
  })
})

describe('GET /api/attachment', () => {
  it('取回图片：content-type + nosniff + 字节一致', async () => {
    const up = await (await post({ dataBase64: PNG_1PX.toString('base64'), mime: 'image/png' })).json()
    const res = await fetch(`${base}/api/attachment?path=${encodeURIComponent(up.path)}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    const buf = Buffer.from(await res.arrayBuffer())
    expect(Buffer.compare(buf, PNG_1PX)).toBe(0)
  })

  it('attachments 之外 / 不存在 / 越界 → 404', async () => {
    for (const p of ['notes/任意.md', 'attachments/不存在.png', '../escape.png', 'attachments/图片-1.exe']) {
      const res = await fetch(`${base}/api/attachment?path=${encodeURIComponent(p)}`)
      expect(res.status).toBe(404)
    }
  })
})

describe('GET 路径穿越（反斜杠与混合分隔符）', () => {
  it('反斜杠与混合分隔符不得读到 attachments 之外', async () => {
    writeFileSync(join(vault, 'secret.png'), PNG_1PX)
    const BS = String.fromCharCode(92)
    const cases = [`attachments/..${BS}secret.png`, `attachments${BS}secret.png`, 'attachments/../secret.png']
    for (const p of cases) {
      const res = await fetch(`${base}/api/attachment?path=${encodeURIComponent(p)}`)
      expect(res.status, p).toBe(404)
    }
  })
})

describe('允许的四类图片格式', () => {
  it('jpeg / gif / webp 均能入库（magic bytes 通过）', async () => {
    const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(10)])
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)])
    for (const [mime, buf] of [
      ['image/jpeg', JPEG_HEAD],
      ['image/gif', gif],
      ['image/webp', webp],
    ] as const) {
      const res = await post({ dataBase64: buf.toString('base64'), mime })
      expect(res.status, mime).toBe(200)
      const json = await res.json()
      const ext = mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1]
      expect(json.path.startsWith('attachments/图片-')).toBe(true)
      expect(json.path.endsWith(`.${ext}`)).toBe(true)
    }
  })
})
