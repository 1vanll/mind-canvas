import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseMd, serializeMd, type ParseResult } from './tree'
import { insertSibling, toggleTodo, insertCandidates, rejectCandidate, updateNodeText } from './lineOps'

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

  it('横向子结点的兄弟继承同侧：〔右侧〕旁插入 → 新兄弟也带 〔右侧〕', () => {
    const pr = parseMd('```shell\n「根」\n├─ 普通子\n└─ 右横 〔右侧〕\n```\n')
    const node = byText(pr, 0, '右横')
    const lines = insertSibling(pr.lines, pr, node.id, '第二右横')
    const pr2 = apply(pr, lines)
    const sib = byText(pr2, 0, '第二右横')
    expect(sib.parent).toBe(byText(pr2, 0, '「根」').id)
    expect(sib.flags.sideRight).toBe(true)
    expect(sib.flags.sideLeft).toBeFalsy()
    expect(lines.some((l) => l.includes('└─ 第二右横 〔右侧〕'))).toBe(true)
  })

  it('横向子结点的兄弟继承同侧：〔左侧〕旁插入 → 新兄弟也带 〔左侧〕', () => {
    const pr = parseMd('```shell\n「根」\n└─ 左横 〔左侧〕\n```\n')
    const node = byText(pr, 0, '左横')
    const lines = insertSibling(pr.lines, pr, node.id, '第二左横')
    const pr2 = apply(pr, lines)
    const sib = byText(pr2, 0, '第二左横')
    expect(sib.flags.sideLeft).toBe(true)
    expect(sib.flags.sideRight).toBeFalsy()
  })

  it('普通向下子结点的兄弟不带横向标记（保持默认向下）', () => {
    const pr = parseMd('```shell\n「根」\n└─ 普通子\n```\n')
    const node = byText(pr, 0, '普通子')
    const lines = insertSibling(pr.lines, pr, node.id, '第二普通子')
    const pr2 = apply(pr, lines)
    const sib = byText(pr2, 0, '第二普通子')
    expect(sib.flags.sideLeft).toBeFalsy()
    expect(sib.flags.sideRight).toBeFalsy()
  })
})

describe('候选树符与编辑语义', () => {
  it('多条候选：前 N-1 ├、最后 └；拒绝末条后前者归一化为 └', () => {
    const pr = parseMd(raw)
    const target = byText(pr, 0, '2）意识到，没有认识到要做的事')
    const lines = insertCandidates(pr.lines, pr, target.id, ['候选甲', '候选乙'])
    const idxA = lines.findIndex((l) => l.includes('候选甲'))
    const idxB = lines.findIndex((l) => l.includes('候选乙'))
    expect(lines[idxA]).toMatch(/├─.*❓ 候选甲/)
    expect(lines[idxB]).toMatch(/└─.*❓ 候选乙/)

    const pr2 = apply(pr, lines)
    const b = byText(pr2, 0, '候选乙')
    const after = rejectCandidate(lines, pr2, b.id)
    const pr3 = apply(pr2, after)
    const a = byText(pr3, 0, '候选甲')
    const aLine = after[a.lineIndex]
    expect(aLine).toMatch(/└─.*❓ 候选甲/)
    expect(pr3.blocks[0].roots.length).toBe(1)
  })

  it('拒绝候选：连同其子结点/续行一起删除', () => {
    const md = '```shell\n「根」\n└─ ❓ 候选\n   └─ 候选的子卡\n```\n'
    const pr = parseMd(md)
    const candidate = pr.blocks[0].nodes.find((n) => n.text.includes('候选'))!
    const lines = rejectCandidate(pr.lines, pr, candidate.id)
    expect(lines.some((l) => l.includes('候选的子卡'))).toBe(false)
    expect(lines.some((l) => l.includes('❓ 候选'))).toBe(false)
  })

  it('编辑待定候选保留 ❓（不能绕过候选机制）', () => {
    const pr = parseMd(raw)
    const pending = byText(pr, 0, '❓ 候选')
    const lines = updateNodeText(pr.lines, pr, pending.id, '候选改写')
    const n = byText(apply(pr, lines), 0, '候选改写')
    expect(n.flags.pending).toBe(true)
    expect(lines[n.lineIndex]).toContain('❓')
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
