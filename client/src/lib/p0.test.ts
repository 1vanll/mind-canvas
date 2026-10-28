import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseMd, serializeMd, type ParseResult } from './tree'
import { insertSibling, toggleTodo } from './lineOps'

const raw = readFileSync(new URL('./fixtures/sample.md', import.meta.url), 'utf8')
const apply = (pr: ParseResult, lines: string[]) => parseMd(serializeMd(pr, lines))
const byText = (pr: ParseResult, b: number, part: string) => {
  const n = pr.blocks[b].nodes.find((x) => x.text.includes(part))
  if (!n) throw new Error('not found ' + part)
  return n
}

describe('insertSibling（Enter 新建兄弟）', () => {
  it('末子后插入：新行成为末子，原末子 └ 修正为 ├', () => {
    const pr = parseMd(raw)
    const node = byText(pr, 0, '「方案 B」') // 根的末子（有子树）
    const lines = insertSibling(pr.lines, pr, node.id, '新兄弟')
    const pr2 = apply(pr, lines)
    const sib = byText(pr2, 0, '新兄弟')
    expect(sib.depth).toBe(0)
    expect(sib.parent).toBe(byText(pr2, 0, '「新功能上线计划」').id)
    expect(lines.some((l) => l.includes('├─ 「方案 B」'))).toBe(true)
    expect(lines.some((l) => l.includes('└─ 新兄弟'))).toBe(true)
  })

  it('中间子后插入：保持后面兄弟的 └ 不变，新行用 ├', () => {
    const pr = parseMd(raw)
    const node = byText(pr, 0, '「方案 A」') // 根的第一子（非末子）
    const lines = insertSibling(pr.lines, pr, node.id, '中间兄弟')
    const pr2 = apply(pr, lines)
    const sib = byText(pr2, 0, '中间兄弟')
    expect(sib.parent).toBe(byText(pr2, 0, '「新功能上线计划」').id)
    expect(lines.some((l) => l.includes('├─ 中间兄弟'))).toBe(true)
    // 「方案 B」仍是末子 └
    expect(lines.some((l) => l.includes('└─ 「方案 B」'))).toBe(true)
    // 顺序：新兄弟在「方案 A」子树之后、「方案 B」之前
    const idxNew = lines.findIndex((l) => l.includes('中间兄弟'))
    const idxB = lines.findIndex((l) => l.includes('「方案 B」'))
    expect(idxNew).toBeLessThan(idxB)
  })

  it('带 fork：新兄弟上方插入 ↓ 标注行', () => {
    const pr = parseMd(raw)
    const node = byText(pr, 0, '「方案 A」')
    const lines = insertSibling(pr.lines, pr, node.id, '分类兄弟', '分类讨论')
    const pr2 = apply(pr, lines)
    expect(byText(pr2, 0, '分类兄弟').edgeLabel).toBe('分类讨论')
  })
})

describe('toggleTodo（★待续）', () => {
  it('加/去往返；解析 flag.todo 正确', () => {
    const pr = parseMd(raw)
    const node = byText(pr, 0, '「有明确的判断」做不做')
    const on = toggleTodo(pr.lines, pr, node.id)
    const prOn = apply(pr, on)
    expect(byText(prOn, 0, '「有明确的判断」').flags.todo).toBe(true)
    expect(on[node.lineIndex]).toMatch(/★待续\s*$/)

    const off = toggleTodo(on, prOn, byText(prOn, 0, '「有明确的判断」').id)
    expect(byText(apply(pr, off), 0, '「有明确的判断」').flags.todo).toBeFalsy()
  })

  it('与 ✓可控 标记共存', () => {
    const pr = parseMd(raw)
    const node = byText(pr, 0, '检查清单') // 已有 ✓可控
    const lines = toggleTodo(pr.lines, pr, node.id)
    const n = byText(apply(pr, lines), 0, '检查清单')
    expect(n.flags.todo).toBe(true)
    expect(n.flags.controllable).toBe(true)
  })
})
