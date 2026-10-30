import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../index'
import { DEFAULT_WORKSPACE_DIR, type AppConfig } from '../config'

// 临时 vault：覆盖中文路径/隐藏目录跳过/冲突保护/穿越守卫/新建模板
let vault = ''
let server: import('http').Server
let port = 0
let customServer: import('http').Server
let customPort = 0
const base = 'http://127.0.0.1'

beforeAll(async () => {
  vault = mkdtempSync(join(tmpdir(), 'td-vault-'))
  mkdirSync(join(vault, 'notes/assets'), { recursive: true })
  mkdirSync(join(vault, 'notes'), { recursive: true })
  mkdirSync(join(vault, '.superpowers'), { recursive: true })
  writeFileSync(join(vault, 'notes/assets/示例计划.md'), '# 示例计划\n\n```shell\n「新功能上线计划」\n└─ 测试\n```\n', 'utf8')
  writeFileSync(join(vault, 'notes/GTD.md'), '# GTD\n', 'utf8')
  writeFileSync(join(vault, '.superpowers/hidden.md'), '# hidden\n', 'utf8')
  writeFileSync(join(vault, '外部.md'), 'outside\n', 'utf8')

  const config: AppConfig = { vaultRoot: vault, workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 5, claudeModel: '', explainSearch: false }
  server = createApp(config).listen(0)
  port = (server.address() as { port: number }).port

  // 第二个实例：自定义 workspaceDir，验证可配置性
  const customConfig: AppConfig = { vaultRoot: vault, workspaceDir: '我的思考', aiTimeoutSec: 5, claudeModel: '', explainSearch: false }
  customServer = createApp(customConfig).listen(0)
  customPort = (customServer.address() as { port: number }).port
})

afterAll(() => new Promise<void>((r) => {
  server?.close(() => customServer?.close(() => r()))
}))

describe('GET /api/tree', () => {
  it('列出 .md 相对路径；跳过隐藏/开发目录；含中文路径', async () => {
    const res = await fetch(`${base}:${port}/api/tree`)
    const { files } = (await res.json()) as { files: string[] }
    expect(files).toContain('notes/assets/示例计划.md')
    expect(files).toContain('notes/GTD.md')
    expect(files.some((f) => f.includes('.superpowers'))).toBe(false)
    // 相对路径统一用 / 分隔（不得出现反斜杠，双平台一致）
    expect(files.every((f) => !f.includes('\\'))).toBe(true)
    expect((await fetch(`${base}:${port}/api/tree`).then((r) => r.json())).workspaceDir).toBe('MindCanvas/workspace')
  })
})

describe('GET /api/file', () => {
  it('中文路径可读，返回内容与哈希', async () => {
    const path = encodeURIComponent('notes/assets/示例计划.md')
    const res = await fetch(`${base}:${port}/api/file?path=${path}`)
    expect(res.status).toBe(200)
    const { content, hash } = await res.json()
    expect(content).toContain('「新功能上线计划」')
    expect(hash).toMatch(/^[a-f0-9]{64}$/)
  })

  it('路径穿越被拒绝', async () => {
    const path = encodeURIComponent('../../../外部.md')
    const res = await fetch(`${base}:${port}/api/file?path=${path}`)
    expect(res.status).toBe(400)
  })
})

describe('PUT /api/file', () => {
  const rel = 'notes/GTD.md'
  const abs = () => join(vault, rel)

  it('哈希匹配则写入', async () => {
    const g = await fetch(`${base}:${port}/api/file?path=${encodeURIComponent(rel)}`).then((r) => r.json())
    const next = '# GTD\n- 新增\n'
    const res = await fetch(`${base}:${port}/api/file`, {
      method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: rel, content: next, baseHash: g.hash }),
    })
    expect(res.status).toBe(200)
    expect(readFileSync(abs(), 'utf8')).toBe(next)
  })

  it('哈希不符返回 409 且磁盘不动', async () => {
    const disk = readFileSync(abs(), 'utf8')
    const res = await fetch(`${base}:${port}/api/file`, {
      method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: rel, content: '# 篡改\n', baseHash: '0'.repeat(64) }),
    })
    expect(res.status).toBe(409)
    expect(readFileSync(abs(), 'utf8')).toBe(disk) // 未落盘
  })
  it('并发同 baseHash：只允许一个写入，另一个 409', async () => {
    const g = await fetch(`${base}:${port}/api/file?path=${encodeURIComponent(rel)}`).then((r) => r.json())
    const put = (content: string) => fetch(`${base}:${port}/api/file`, {
      method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: rel, content, baseHash: g.hash }),
    })
    const [a, b] = await Promise.all([put('# A\n'), put('# B\n')])
    expect([a.status, b.status].sort()).toEqual([200, 409])
    expect(['# A\n', '# B\n']).toContain(readFileSync(abs(), 'utf8'))
  })
})

describe('POST /api/file/new', () => {
  it('按模板建新文档（frontmatter+H1，不再自动建根结点）；重复创建 409', async () => {
    const rel = 'notes/新思考.md'
    const res = await fetch(`${base}:${port}/api/file/new`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: rel, title: '新思考' }),
    })
    expect(res.status).toBe(200)
    const content = readFileSync(join(vault, rel), 'utf8')
    expect(content).toContain('# 新思考')
    expect(content).not.toContain('```shell') // 根结点由用户打开后创建
    expect(content).not.toContain('「新思考」')

    const again = await fetch(`${base}:${port}/api/file/new`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: rel, title: '新思考' }),
    })
    expect(again.status).toBe(409)
  })

  it('只给文件名：自动补 .md 并放到默认 workspace 目录', async () => {
    const res = await fetch(`${base}:${port}/api/file/new`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: '只给文件名' }),
    })
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.path).toBe('MindCanvas/workspace/只给文件名.md')
    const content = readFileSync(join(vault, 'MindCanvas/workspace/只给文件名.md'), 'utf8')
    expect(content).toContain('# 只给文件名')
  })

  it('无扩展名但指定目录：自动补 .md', async () => {
    const res = await fetch(`${base}:${port}/api/file/new`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'notes/无扩展' }),
    })
    expect(res.status).toBe(200)
    expect(existsSync(join(vault, 'notes/无扩展.md'))).toBe(true)
  })

  it('非 .md 路径拒绝', async () => {
    const res = await fetch(`${base}:${port}/api/file/new`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'notes/x.txt', title: 'x' }),
    })
    expect(res.status).toBe(400)
  })
})

describe('POST /api/file/rename', () => {
  it('同目录重命名：内容不变，旧文件消失；自动补 .md', async () => {
    writeFileSync(join(vault, 'notes/旧名.md'), '# 旧名\n', 'utf8')
    const res = await fetch(`${base}:${port}/api/file/rename`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'notes/旧名.md', newName: '新名' }),
    })
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.path).toBe('notes/新名.md')
    expect(existsSync(join(vault, 'notes/旧名.md'))).toBe(false)
    expect(readFileSync(join(vault, 'notes/新名.md'), 'utf8')).toBe('# 旧名\n')
  })

  it('目标已存在 → 409，原文件保留', async () => {
    writeFileSync(join(vault, 'notes/A.md'), 'A\n', 'utf8')
    writeFileSync(join(vault, 'notes/B.md'), 'B\n', 'utf8')
    const res = await fetch(`${base}:${port}/api/file/rename`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'notes/A.md', newName: 'B' }),
    })
    expect(res.status).toBe(409)
    expect(readFileSync(join(vault, 'notes/A.md'), 'utf8')).toBe('A\n')
  })

  it('新文件名含路径分隔符 / 非 md → 400', async () => {
    const slash = await fetch(`${base}:${port}/api/file/rename`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'notes/A.md', newName: 'x/y' }),
    })
    expect(slash.status).toBe(400)
    const txt = await fetch(`${base}:${port}/api/file/rename`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'notes/A.md', newName: 'x.txt' }),
    })
    expect(txt.status).toBe(400)
  })
})

describe('路径守卫兜底', () => {
  it('PUT 穿越路径拒绝且不产生文件', async () => {
    const res = await fetch(`${base}:${port}/api/file`, {
      method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: '../x.md', content: 'x', baseHash: '0'.repeat(64) }),
    })
    expect(res.status).toBe(400)
    expect(existsSync(join(vault, '../x.md'))).toBe(false)
  })
})

describe('workspaceDir 可配置（实例二：我的思考）', () => {
  it('/api/tree 带出配置的 workspaceDir', async () => {
    const res = await fetch(`${base}:${customPort}/api/tree`)
    expect((await res.json()).workspaceDir).toBe('我的思考')
  })

  it('裸文件名新建落到配置目录（目录按需创建）', async () => {
    const res = await fetch(`${base}:${customPort}/api/file/new`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: '配置目录测试' }),
    })
    expect(res.status).toBe(200)
    expect((await res.json()).path).toBe('我的思考/配置目录测试.md')
    expect(existsSync(join(vault, '我的思考/配置目录测试.md'))).toBe(true)
  })
})
