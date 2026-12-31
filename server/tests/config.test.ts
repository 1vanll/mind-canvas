import { describe, it, expect, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { loadConfig, DEFAULT_WORKSPACE_DIR } from '../config'

// loadConfig(path?) 注入临时 config.json：覆盖 workspaceDir 缺省/归一化/非法值早失败
const dir = mkdtempSync(join(tmpdir(), 'td-cfg-'))
const cfgPath = (name: string, obj: unknown) => {
  const p = join(dir, name)
  writeFileSync(p, JSON.stringify(obj), 'utf8')
  return p
}
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('loadConfig workspaceDir', () => {
  it('缺省 → 默认 MindCanvas/workspace（老配置零迁移）', () => {
    const c = loadConfig(cfgPath('a.json', { vaultRoot: dir }))
    expect(c.workspaceDir).toBe('MindCanvas/workspace')
    expect(c.workspaceDir).toBe(DEFAULT_WORKSPACE_DIR)
  })

  it('自定义子目录原样保留', () => {
    const c = loadConfig(cfgPath('b.json', { vaultRoot: dir, workspaceDir: 'notes/想法' }))
    expect(c.workspaceDir).toBe('notes/想法')
  })

  it('归一化：反斜杠→斜杠；去首尾空白与首尾斜杠', () => {
    const c = loadConfig(cfgPath('c.json', { vaultRoot: dir, workspaceDir: ' notes\\想法/ ' }))
    expect(c.workspaceDir).toBe('notes/想法')
  })

  it('绝对路径 → 启动报错', () => {
    expect(() => loadConfig(cfgPath('d.json', { vaultRoot: dir, workspaceDir: '/abs/path' }))).toThrow()
  })

  it('含 .. → 启动报错', () => {
    expect(() => loadConfig(cfgPath('e.json', { vaultRoot: dir, workspaceDir: 'a/../b' }))).toThrow()
  })

  it('空白字符串 → 启动报错（想用默认请删除该字段）', () => {
    expect(() => loadConfig(cfgPath('f.json', { vaultRoot: dir, workspaceDir: '  ' }))).toThrow()
  })

  it('非字符串 → 启动报错', () => {
    expect(() => loadConfig(cfgPath('g.json', { vaultRoot: dir, workspaceDir: 123 }))).toThrow()
  })

  it('缺 vaultRoot → 启动报错（既有行为钉住）', () => {
    expect(() => loadConfig(cfgPath('h.json', { workspaceDir: 'x' }))).toThrow()
  })

  it('非法 JSON / 非数字超时 / 非字符串模型 / workspace 为 . 或 UNC 都早失败', () => {
    const badJson = join(dir, 'bad.json')
    writeFileSync(badJson, '{not json', 'utf8')
    expect(() => loadConfig(badJson)).toThrow(/不是合法 JSON/)
    expect(() => loadConfig(cfgPath('i.json', { vaultRoot: dir, aiTimeoutSec: '600' }))).toThrow(/aiTimeoutSec/)
    expect(() => loadConfig(cfgPath('j.json', { vaultRoot: dir, aiTimeoutSec: -1 }))).toThrow(/aiTimeoutSec/)
    expect(() => loadConfig(cfgPath('k.json', { vaultRoot: dir, claudeModel: 123 }))).toThrow(/claudeModel/)
    expect(() => loadConfig(cfgPath('l.json', { vaultRoot: dir, workspaceDir: '.' }))).toThrow(/workspaceDir/)
    expect(() => loadConfig(cfgPath('m.json', { vaultRoot: dir, workspaceDir: '\\\\server\\share' }))).toThrow(/workspaceDir/)
  })
})

describe('loadConfig explainSearch', () => {
  it('缺省 → false（老配置零迁移）', () => {
    expect(loadConfig(cfgPath('n.json', { vaultRoot: dir })).explainSearch).toBe(false)
  })

  it('显式 true 通过', () => {
    expect(loadConfig(cfgPath('o.json', { vaultRoot: dir, explainSearch: true })).explainSearch).toBe(true)
  })

  it('非布尔值 → 启动报错', () => {
    expect(() => loadConfig(cfgPath('p.json', { vaultRoot: dir, explainSearch: 'yes' }))).toThrow(/explainSearch/)
  })
})

describe('loadConfig aiContextFiles / aiCasesFile', () => {
  it('缺省 → 默认 4 个 context 文件与案例库路径', () => {
    const c = loadConfig(cfgPath('q.json', { vaultRoot: dir }))
    expect(c.aiContextFiles).toEqual([
      'context/methodology-1.md', 'context/methodology-2.md', 'context/style-1.md', 'context/style-2.md',
    ])
    expect(c.aiCasesFile).toBe('context/cases.md')
  })

  it('自定义：反斜杠归一化为斜杠并保留', () => {
    const c = loadConfig(cfgPath('r.json', {
      vaultRoot: dir,
      aiContextFiles: ['ctx\\m1.md', 'ctx/m2.md', 'ctx/s1.md', 'ctx/s2.md'],
      aiCasesFile: 'cases\\my.md',
    }))
    expect(c.aiContextFiles).toEqual(['ctx/m1.md', 'ctx/m2.md', 'ctx/s1.md', 'ctx/s2.md'])
    expect(c.aiCasesFile).toBe('cases/my.md')
  })

  it('非法：数量不对/非字符串/绝对路径/含 .. → 启动报错', () => {
    expect(() => loadConfig(cfgPath('s.json', { vaultRoot: dir, aiContextFiles: ['a', 'b', 'c'] }))).toThrow(/aiContextFiles/)
    expect(() => loadConfig(cfgPath('t.json', { vaultRoot: dir, aiContextFiles: [1, 'b', 'c', 'd'] }))).toThrow(/aiContextFiles/)
    expect(() => loadConfig(cfgPath('u.json', { vaultRoot: dir, aiContextFiles: ['a.md', 'b.md', 'c.md', 'd.md'], aiCasesFile: 123 }))).toThrow(/aiCasesFile/)
    expect(() => loadConfig(cfgPath('v.json', { vaultRoot: dir, aiCasesFile: '/abs/a.md' }))).toThrow(/aiCasesFile/)
    expect(() => loadConfig(cfgPath('w.json', { vaultRoot: dir, aiCasesFile: 'a/../b.md' }))).toThrow(/aiCasesFile/)
    expect(() => loadConfig(cfgPath('x.json', { vaultRoot: dir, aiContextFiles: ['a.md', 'b.md', 'c.md', '..\\d.md'] }))).toThrow(/aiContextFiles/)
  })
})

describe('loadConfig Windows 单反斜杠路径容错', () => {
  it('vaultRoot 直接写单个反斜杠（含 \\U、\\t 等片段）也能解析', () => {
    const sub = join(dir, 'temp')
    mkdirSync(sub, { recursive: true })
    // JSON.stringify 会把 Windows 路径转成双反斜杠；这里还原成用户直接粘贴路径时的单反斜杠
    const singleQuoted = JSON.stringify(sub).replace(/\\\\/g, '\\')
    const p = join(dir, 'single-backslash.json')
    writeFileSync(p, `{\n  "vaultRoot": ${singleQuoted}\n}\n`, 'utf8')
    expect(loadConfig(p).vaultRoot).toBe(resolve(sub))
  })

  it('双反斜杠标准写法仍兼容；真正非法 JSON 仍报错', () => {
    const sub = join(dir, 'temp')
    const p = join(dir, 'double-backslash.json')
    writeFileSync(p, JSON.stringify({ vaultRoot: sub }), 'utf8')
    expect(loadConfig(p).vaultRoot).toBe(resolve(sub))
    const bad = join(dir, 'really-bad.json')
    writeFileSync(bad, '{not json', 'utf8')
    expect(() => loadConfig(bad)).toThrow(/不是合法 JSON/)
  })
})
