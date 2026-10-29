import { describe, it, expect, afterAll } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
    const c = loadConfig(cfgPath('a.json', { vaultRoot: '/tmp/v' }))
    expect(c.workspaceDir).toBe('MindCanvas/workspace')
    expect(c.workspaceDir).toBe(DEFAULT_WORKSPACE_DIR)
  })

  it('自定义子目录原样保留', () => {
    const c = loadConfig(cfgPath('b.json', { vaultRoot: '/tmp/v', workspaceDir: 'notes/想法' }))
    expect(c.workspaceDir).toBe('notes/想法')
  })

  it('归一化：反斜杠→斜杠；去首尾空白与首尾斜杠', () => {
    const c = loadConfig(cfgPath('c.json', { vaultRoot: '/tmp/v', workspaceDir: ' notes\\想法/ ' }))
    expect(c.workspaceDir).toBe('notes/想法')
  })

  it('绝对路径 → 启动报错', () => {
    expect(() => loadConfig(cfgPath('d.json', { vaultRoot: '/tmp/v', workspaceDir: '/abs/path' }))).toThrow()
  })

  it('含 .. → 启动报错', () => {
    expect(() => loadConfig(cfgPath('e.json', { vaultRoot: '/tmp/v', workspaceDir: 'a/../b' }))).toThrow()
  })

  it('空白字符串 → 启动报错（想用默认请删除该字段）', () => {
    expect(() => loadConfig(cfgPath('f.json', { vaultRoot: '/tmp/v', workspaceDir: '  ' }))).toThrow()
  })

  it('非字符串 → 启动报错', () => {
    expect(() => loadConfig(cfgPath('g.json', { vaultRoot: '/tmp/v', workspaceDir: 123 }))).toThrow()
  })

  it('缺 vaultRoot → 启动报错（既有行为钉住）', () => {
    expect(() => loadConfig(cfgPath('h.json', { workspaceDir: 'x' }))).toThrow()
  })
})
