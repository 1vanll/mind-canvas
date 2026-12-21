import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseMd, serializeMd, type ParseResult, type TreeNode } from './tree'
import {
  insertChild, updateNodeText, updateNodeContent, deleteSubtree, insertCandidates, toggleNodeSide,
  adoptCandidate, rejectCandidate, toggleControllable, subtreeMarkdown, insertBetween, setForkColor,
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

describe('insertBetween（AI解释·向上分叉：中间层插入）', () => {
  it('新结点顶替子结点槽位、原子树整体降一级', () => {
    const md = '```shell\n「根」\n├─ b1\n├─ b2\n└─ b5\n```\n'
    const pr = parseMd(md)
    const root = byText(pr, 0, '「根」')
    const b5 = byText(pr, 0, 'b5')

    const { lines, lineIndex } = insertBetween(pr.lines, pr, root.id, b5.id, 'M')
    expect(lines[lineIndex]).toContain('M')

    const pr2 = apply(pr, lines)
    const m = byText(pr2, 0, 'M')
    const b5After = byText(pr2, 0, 'b5')
    expect(m.parent).toBe(byText(pr2, 0, '「根」').id)
    expect(b5After.parent).toBe(m.id)
    expect(b5After.depth).toBe(m.depth + 1)
    // 兄弟顺序：b1/b2/M
    const rootAfter = byText(pr2, 0, '「根」')
    expect(rootAfter.children.map((id) => pr2.blocks[0].nodes.find((n) => n.id === id)!.text.trim())).toEqual(['b1', 'b2', 'M'])
  })

  it('子树带 ↓ 边标签与 ⚠ 附注行时整段搬运无损（块外字节不变）', () => {
    const md = '```shell\n「根」\n↓ 分类讨论\n└─ b5\n   └─ g\n      ⚠ 某附注\n```\n'
    const pr = parseMd(md)
    const root = byText(pr, 0, '「根」')
    const b5 = byText(pr, 0, 'b5')

    const { lines } = insertBetween(pr.lines, pr, root.id, b5.id, 'M')
    const pr2 = apply(pr, lines)
    const b5After = byText(pr2, 0, 'b5')
    const gAfter = byText(pr2, 0, 'g')
    expect(b5After.edgeLabelLine).toBeDefined()
    expect(gAfter.annotations.map((a) => a.text)).toEqual(['某附注'])
    // 结构外行（围栏/根）不变
    expect(lines[0]).toBe('```shell')
    expect(lines[1]).toBe('「根」')
    expect(lines[lines.length - 1]).toBe('```')
  })

  it('树符归一：中间结点保留原槽位树符，子结点变为唯一子结点 └', () => {
    const md = '```shell\n「根」\n├─ b1\n├─ b5\n└─ b9\n```\n'
    const pr = parseMd(md)
    const root = byText(pr, 0, '「根」')
    const b5 = byText(pr, 0, 'b5')

    const { lines } = insertBetween(pr.lines, pr, root.id, b5.id, 'M')
    expect(lines.some((l) => l === '├─ M')).toBe(true)
    expect(lines.some((l) => l === '│  └─ b5')).toBe(true)
    expect(lines.some((l) => l === '└─ b9')).toBe(true)

    // 末子槽位：M 用 └
    const pr2 = parseMd(md)
    const b9 = byText(pr2, 0, 'b9')
    const r2 = insertBetween(pr2.lines, pr2, byText(pr2, 0, '「根」').id, b9.id, 'N')
    expect(r2.lines.some((l) => l === '└─ N')).toBe(true)
    expect(r2.lines.some((l) => l === '   └─ b9')).toBe(true)
  })

  it('child 不是 parent 的直接子结点 → throw', () => {
    const md = '```shell\n「根」\n└─ b5\n   └─ g\n```\n'
    const pr = parseMd(md)
    expect(() => insertBetween(pr.lines, pr, byText(pr, 0, '「根」').id, byText(pr, 0, 'g').id, 'M')).toThrow('只能插入到父子结点之间')
  })
})

describe('toggleNodeSide 横向展开侧三态循环', () => {
  it('无标记 → 〔左侧〕 → 〔右侧〕 → 无标记（还原）', () => {
    const md = '```shell\n「根」\n└─ 分支\n```\n'
    const pr = parseMd(md)
    const target = byText(pr, 0, '分支')

    const l1 = toggleNodeSide(pr.lines, pr, target.id)
    expect(l1.some((x) => x.trimEnd().endsWith('〔左侧〕'))).toBe(true)
    const pr1 = apply(pr, l1)
    expect(byText(pr1, 0, '分支').flags.sideLeft).toBe(true)

    const l2 = toggleNodeSide(pr1.lines, pr1, byText(pr1, 0, '分支').id)
    expect(l2.some((x) => x.trimEnd().endsWith('〔右侧〕'))).toBe(true)
    expect(l2.some((x) => x.includes('〔左侧〕'))).toBe(false)
    const pr2 = apply(pr1, l2)
    expect(byText(pr2, 0, '分支').flags.sideRight).toBe(true)

    const l3 = toggleNodeSide(pr2.lines, pr2, byText(pr2, 0, '分支').id)
    expect(l3).toEqual(pr.lines)
  })

  it('结点已有 〔分叉蓝〕：侧标记写在分叉色之前（保持规范顺序）', () => {
    const md = '```shell\n「根」\n└─ 分支 〔分叉蓝〕\n```\n'
    const pr = parseMd(md)
    const target = byText(pr, 0, '分支')
    const out = toggleNodeSide(pr.lines, pr, target.id)
    expect(out.some((l) => l.trimEnd().endsWith('分支 〔左侧〕 〔分叉蓝〕'))).toBe(true)
    const pr2 = apply(pr, out)
    expect(byText(pr2, 0, '分支').flags.sideLeft).toBe(true)
    expect(byText(pr2, 0, '分支').flags.forkColor).toBe('blue')
  })
})

describe('insertBetween 横向子结点标记转移', () => {
  it('横向子结点被中间结点顶替：M 继承 〔右侧〕，child 降为下方子结点（清标记）', () => {
    const md = '```shell\n「根」\n└─ 横向子 〔右侧〕\n```\n'
    const pr = parseMd(md)
    const root = byText(pr, 0, '「根」')
    const child = byText(pr, 0, '横向子')
    const { lines } = insertBetween(pr.lines, pr, root.id, child.id, '中间 M')
    const pr2 = apply(pr, lines)
    const m = byText(pr2, 0, '中间 M')
    const c = byText(pr2, 0, '横向子')
    expect(m.parent).toBe(root.id)
    expect(m.flags.sideRight).toBe(true)
    expect(c.parent).toBe(m.id)
    expect(c.flags.sideRight).toBeFalsy()
    expect(c.flags.sideLeft).toBeFalsy()
  })
})

describe('insertChild side 左右侧', () => {
  it('side=left：新行带 〔左侧〕 标记；默认不带；round-trip', () => {
    const pr = parseMd(raw)
    const target = byText(pr, 0, '「新功能上线计划」')

    const left = insertChild(pr.lines, pr, target.id, '左分支', undefined, 'left')
    expect(left.some((l) => l.includes('└─ 左分支 〔左侧〕'))).toBe(true)
    const pl = apply(pr, left)
    expect(byText(pl, 0, '左分支').flags.sideLeft).toBe(true)

    const right = insertChild(pr.lines, pr, target.id, '右分支')
    expect(right.some((l) => l.includes('〔左侧〕'))).toBe(false)
  })
})

describe('横向标记随编辑保留', () => {
  it('编辑带 〔右侧〕 的卡片正文：标记保留（不悄悄跳回下方）', () => {
    const md = '```shell\n「根」\n└─ 分支 〔右侧〕\n```\n'
    const pr = parseMd(md)
    const target = byText(pr, 0, '分支')
    const out = updateNodeText(pr.lines, pr, target.id, '新正文')
    expect(out.some((l) => l.trimEnd().endsWith('新正文 〔右侧〕'))).toBe(true)
    expect(apply(pr, out).blocks[0].nodes.find((n) => n.text === '新正文 〔右侧〕')!.flags.sideRight).toBe(true)
  })
})

describe('insertChild side=right', () => {
  it('新行带 〔右侧〕 标记', () => {
    const pr = parseMd('```shell\n「根」\n└─ 已有\n```\n')
    const out = insertChild(pr.lines, pr, pr.blocks[0].roots[0], '右横子', undefined, 'right')
    expect(out.some((l) => l.includes('└─ 右横子 〔右侧〕'))).toBe(true)
  })
})

describe('setForkColor 分叉线颜色', () => {
  it('追加 〔分叉蓝〕 标记；再设为 null 清除；改色替换', () => {
    const md = '```shell\n「根」\n└─ 子\n```\n'
    const pr = parseMd(md)
    const root = pr.blocks[0].roots[0]

    const blue = setForkColor(pr.lines, pr, root, 'blue')
    expect(blue.some((l) => l.includes('「根」 〔分叉蓝〕'))).toBe(true)
    const p2 = apply(pr, blue)
    expect(p2.blocks[0].nodes.find((n) => n.id === p2.blocks[0].roots[0])!.flags.forkColor).toBe('blue')

    const red = setForkColor(pr.lines, pr, root, 'red')
    expect(red.some((l) => l.includes('〔分叉红〕'))).toBe(true)
    expect(red.some((l) => l.includes('〔分叉蓝〕'))).toBe(false)

    const cleared = setForkColor(pr.lines, pr, root, null)
    expect(cleared.some((l) => l.includes('〔分叉'))).toBe(false)
  })

  it('编辑卡片正文保留 〔分叉蓝〕 标记', () => {
    const md = '```shell\n「根」 〔分叉蓝〕\n└─ 子\n```\n'
    const pr = parseMd(md)
    const root = pr.blocks[0].nodes[0]
    const out = updateNodeText(pr.lines, pr, root.id, '新根')
    expect(apply(pr, out).blocks[0].nodes[0].flags.forkColor).toBe('blue')
  })
})
