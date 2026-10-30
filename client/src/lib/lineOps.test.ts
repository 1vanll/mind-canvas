import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseMd, serializeMd, type ParseResult, type TreeNode } from './tree'
import {
  insertChild, updateNodeText, updateNodeContent, deleteSubtree, insertCandidates,
  adoptCandidate, rejectCandidate, toggleControllable, subtreeMarkdown,
} from './lineOps'

const raw = readFileSync(new URL('./fixtures/sample.md', import.meta.url), 'utf8')

// 操作 → 序列化 → 重新解析，用结构断言验证行为（而非字符串比对）
function apply(pr: ParseResult, lines: string[]): ParseResult {
  return parseMd(serializeMd(pr, lines))
}
function byText(pr: ParseResult, block: number, part: string): TreeNode {
  const n = pr.blocks[block].nodes.find((n) => n.text.includes(part))
  if (!n) throw new Error(`找不到结点：${part}`)
  return n
}

describe('insertChild', () => {
  it('插入末子：新行为 └─，原末子 └─ 修正为 ├─，再解析后父子/深度正确', () => {
    const pr = parseMd(raw)
    const target = byText(pr, 0, '「新功能上线计划」')
    const lines = insertChild(pr.lines, pr, target.id, '新子结点')

    // 原末子 「方案 B」 的行被修正
    expect(lines.some((l) => l.includes('├─ 「方案 B」'))).toBe(true)
    expect(lines.some((l) => l.includes('└─ 新子结点'))).toBe(true)

    const pr2 = apply(pr, lines)
    const child = byText(pr2, 0, '新子结点')
    expect(child.depth).toBe(0)
    expect(child.parent).toBe(byText(pr2, 0, '「新功能上线计划」').id)
    // 「方案 B」仍挂根下
    expect(byText(pr2, 0, '「方案 B」').parent).toBe(child.parent)
  })

  it('插入/删除后分支缩进单位同步更新', () => {
    const md = '```shell\n「根」\n├─ A\n│  └─ A1\n└─ B\n```\n'
    const pr = parseMd(md)
    const b = byText(pr, 0, 'B')
    const afterDelete = deleteSubtree(pr.lines, pr, b.id).lines
    expect(afterDelete.some((l) => l === '   └─ A1')).toBe(true)

    const pr2 = parseMd(md)
    const root = byText(pr2, 0, '「根」')
    const afterInsert = insertChild(pr2.lines, pr2, root.id, 'C')
    expect(afterInsert.some((l) => l === '│  └─ A1')).toBe(true)
  })

  it('续行以 # 开头时用 NBSP 逃逸，不被吞成注释', () => {
    const pr = parseMd(raw)
    const node = byText(pr, 0, '检查清单')
    const lines = updateNodeContent(pr.lines, pr, node.id, '第一行\n# 标题\n第三行')
    const pr2 = apply(pr, lines)
    const n = byText(pr2, 0, '第一行')
    expect(n.contLines.length).toBe(2)
    expect(pr2.lines[n.contLines[0]]).toContain('# 标题')
    expect(pr2.lines[n.contLines[1]]).toContain('第三行')
  })

  it('不修改输入的 lines 数组（叶子结点也返回新数组）', () => {
    const pr = parseMd(raw)
    const target = byText(pr, 0, '检查清单')
    const before = pr.lines.slice()
    insertChild(pr.lines, pr, target.id, '新子')
    expect(pr.lines).toEqual(before)
  })

  it('带 fork：子行上方插入一行 ↓ <fork>，再解析后成为 edgeLabel', () => {
    const pr = parseMd(raw)
    const target = byText(pr, 0, '「新功能上线计划」')
    const lines = insertChild(pr.lines, pr, target.id, '新子', '分类讨论')
    expect(lines.some((l) => l.trim() === '↓ 分类讨论')).toBe(true)

    const pr2 = apply(pr, lines)
    expect(byText(pr2, 0, '新子').edgeLabel).toBe('分类讨论')
  })

  it('深结点：前缀正确（含 └─ 祖先用空格单位），插在整棵子树之后', () => {
    const pr = parseMd(raw)
    const target = byText(pr, 0, '1）没有意识到的事') // d2，有2条续行
    const lines = insertChild(pr.lines, pr, target.id, '新叶子')

    const pr2 = apply(pr, lines)
    const leaf = byText(pr2, 0, '新叶子')
    expect(leaf.depth).toBe(3)
    expect(leaf.parent).toBe(byText(pr2, 0, '1）没有意识到的事').id)
    // 续行仍归属原结点
    expect(byText(pr2, 0, '1）没有意识到的事').contLines.length).toBe(3)
  })
})

describe('updateNodeText / 标记保留', () => {
  it('改文本保留行尾标记（✓可控）', () => {
    const pr = parseMd(raw)
    const target = byText(pr, 0, '检查清单')
    const lines = updateNodeText(pr.lines, pr, target.id, '新检查清单')
    const pr2 = apply(pr, lines)
    const n = byText(pr2, 0, '新检查清单')
    expect(n.flags.controllable).toBe(true)
    expect(n.parent).not.toBeNull()
  })
})

describe('deleteSubtree', () => {
  it('删子树=主行+续行+全部后代；removed 计数正确', () => {
    const pr = parseMd(raw)
    const n1 = byText(pr, 0, '2）意识到，没有认识到要做的事') // 主行+2子
    const r1 = deleteSubtree(pr.lines, pr, n1.id)
    expect(r1.removed).toBe(3)
    const pr2 = apply(pr, r1.lines)
    expect(pr2.blocks[0].nodes.some((n) => n.text.includes('意识到，没有认识'))).toBe(false)
    expect(pr2.blocks[0].nodes.some((n) => n.text.includes('检查清单'))).toBe(false)

    const n2 = byText(pr, 0, '「能做的事情，没做好」') // 主行+2续行
    const r2 = deleteSubtree(pr.lines, pr, n2.id)
    expect(r2.removed).toBe(3)
  })
})

describe('候选：insertCandidates / adopt / reject', () => {
  it('多条 ❓ 行插入为子行；采纳=去❓+加✦；拒绝=删行', () => {
    const pr = parseMd(raw)
    const target = byText(pr, 0, '2）意识到，没有认识到要做的事')
    const lines = insertCandidates(pr.lines, pr, target.id, ['候选A', '候选B'])

    const pr2 = apply(pr, lines)
    const a = byText(pr2, 0, '候选A')
    const b = byText(pr2, 0, '候选B')
    expect(a.flags.pending && b.flags.pending).toBe(true)
    expect(a.parent).toBe(byText(pr2, 0, '2）意识到').id)
    expect(b.parent).toBe(a.parent)

    // 采纳 A
    const lines2 = adoptCandidate(lines, pr2, a.id)
    const pr3 = apply(pr2, lines2)
    const a2 = byText(pr3, 0, '候选A')
    expect(a2.flags.pending).toBeFalsy()
    expect(a2.flags.aiOrigin).toBe(true)

    // 拒绝 B
    const lines3 = rejectCandidate(lines2, pr3, byText(pr3, 0, '候选B').id)
    const pr4 = apply(pr3, lines3)
    expect(pr4.blocks[0].nodes.some((n) => n.text.includes('候选B'))).toBe(false)
  })
})

describe('toggleControllable / subtreeMarkdown', () => {
  it('可控标记加/去往返；子树片段含 ❓ 供归档门禁', () => {
    const pr = parseMd(raw)
    const target = byText(pr, 0, '「有明确的判断」做不做')

    const on = toggleControllable(pr.lines, pr, target.id)
    expect(byText(apply(pr, on), 0, '「有明确的判断」').flags.controllable).toBe(true)

    const off = toggleControllable(on, parseMd(serializeMd(pr, on)), byText(apply(pr, on), 0, '「有明确的判断」').id)
    expect(byText(apply(pr, off), 0, '「有明确的判断」').flags.controllable).toBeFalsy()

    // 候选未清零 → 子树片段含 ❓
    const lines = insertCandidates(pr.lines, pr, byText(pr, 0, '1）没有意识到的事').id, ['候选X'])
    const md = subtreeMarkdown(lines, parseMd(serializeMd(pr, lines)), byText(parseMd(serializeMd(pr, lines)), 0, '1）没有意识到的事').id)
    expect(md.includes('❓')).toBe(true)
    expect(md.includes('没有意识到')).toBe(true)
  })
})
