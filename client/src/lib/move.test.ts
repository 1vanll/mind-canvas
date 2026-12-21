import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseMd, serializeMd, type ParseResult } from './tree'
import { moveNode, nodeLabels, absorbSiblings, splitNodeToNewBlock, mergeNodeToBlock, deleteNodes, deleteSubtree, updateNodeContent, treeSpecToLines } from './lineOps'

const raw = readFileSync(new URL('./fixtures/sample.md', import.meta.url), 'utf8')
const apply = (pr: ParseResult, lines: string[]) => parseMd(serializeMd(pr, lines))
const byText = (pr: ParseResult, part: string) => {
  for (const b of pr.blocks) {
    const n = b.nodes.find((x) => x.text.includes(part))
    if (n) return n
  }
  throw new Error('not found ' + part)
}

describe('nodeLabels 编号', () => {
  it('根 L0，一级 L1-a/b，二级 L2-a…', () => {
    const pr = parseMd(raw)
    const labels = nodeLabels(pr)
    expect(labels.get(byText(pr, '「新功能上线计划」').id)).toBe('L0')
    expect(labels.get(byText(pr, '「方案 A」').id)).toBe('L1-a')
    expect(labels.get(byText(pr, '「方案 B」').id)).toBe('L1-b')
    expect(labels.get(byText(pr, '对这件事要不要做').id)).toBe('L2-a')
  })
})

describe('moveNode 同层排序', () => {
  it('把「方案 B」移到「方案 A」左边', () => {
    const pr = parseMd(raw)
    const a = byText(pr, '「方案 A」')
    const b = byText(pr, '「方案 B」')
    const lines = moveNode(pr.lines, pr, b.id, a.id)
    const pr2 = apply(pr, lines)

    const nodes = pr2.blocks[0].nodes
    const a2 = nodes.find((n) => n.text.includes('「方案 A」'))!
    const b2 = nodes.find((n) => n.text.includes('「方案 B」'))!
    expect(b2.depth).toBe(0)
    expect(b2.parent).toBe(a2.parent)
    expect(b2.lineIndex).toBeLessThan(a2.lineIndex)
    // 末子树符归一化
    const root = nodes.find((n) => n.text.includes('「新功能上线计划」'))!
    expect(root.children[0]).toBe(b2.id)
    expect(root.children[root.children.length - 1]).toBe(a2.id)
  })
})

describe('moveNode 上一层 / 下一层', () => {
  it('上一层：子结点移到父结点左边 → 变成父结点的兄弟', () => {
    const pr = parseMd(raw)
    const child = byText(pr, '2）意识到，没有认识到要做的事') // depth 2
    const parent = byText(pr, '对这件事要不要做') // depth 1
    const lines = moveNode(pr.lines, pr, child.id, parent.id)
    const pr2 = apply(pr, lines)
    const moved = byText(pr2, '2）意识到')
    expect(moved.depth).toBe(1)
    expect(moved.parent).toBe(byText(pr2, '「方案 A」').id)
  })

  it('下一层：结点移到下一层的某个结点左边 → 成为其兄弟', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '1）没有意识到的事') // depth 2
    const target = byText(pr, '❓ 候选') // depth 3，兄弟的孩子
    const lines = moveNode(pr.lines, pr, node.id, target.id)
    const pr2 = apply(pr, lines)
    const moved = byText(pr2, '1）没有意识到')
    expect(moved.depth).toBe(3)
    expect(moved.parent).toBe(byText(pr2, '2）意识到').id)
  })
})

describe('moveNode 挂到结点下', () => {
  it('当前卡片连同子树成为目标结点的最后一个子结点', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '对这件事要不要做')
    const target = byText(pr, '「方案 B」')
    const lines = moveNode(pr.lines, pr, node.id, target.id, 'child')
    const pr2 = apply(pr, lines)

    const moved = byText(pr2, '对这件事要不要做')
    const target2 = byText(pr2, '「方案 B」')
    expect(moved.depth).toBe(target2.depth + 1)
    expect(moved.parent).toBe(target2.id)
    expect(target2.children[target2.children.length - 1]).toBe(moved.id)
    // 原卡片的所有子结点随迁
    expect(byText(pr2, '1）没有意识到的事').parent).toBe(moved.id)
  })

  it('挂到紧邻的前一个兄弟下：插入点等于自身起点也应允许', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '「方案 B」') // 紧跟在「方案 A」之后
    const target = byText(pr, '「方案 A」')
    const lines = moveNode(pr.lines, pr, node.id, target.id, 'child')
    const pr2 = apply(pr, lines)

    const moved = byText(pr2, '「方案 B」')
    const target2 = byText(pr2, '「方案 A」')
    expect(moved.parent).toBe(target2.id)
    expect(target2.children[target2.children.length - 1]).toBe(moved.id)
  })

  it('挂到紧邻的前一个兄弟下：缩进随新的末子关系重排', () => {
    const md = '```shell\n「根」\n├─ A\n│  └─ A1\n└─ B\n   └─ B1\n```\n'
    const pr = parseMd(md)
    const a = byText(pr, 'A')
    const b = byText(pr, 'B')
    const lines = moveNode(pr.lines, pr, b.id, a.id, 'child')
    expect(lines.slice(1, 6)).toEqual([
      '「根」',
      '└─ A',
      '   ├─ A1',
      '   └─ B',
      '      └─ B1',
    ])
  })

  it('挂到有子结点的目标下：目标原末子的后代补回 │ 单位', () => {
    const md = '```shell\n「根」\n├─ A\n│  └─ A1\n│     └─ A2\n└─ B\n```\n'
    const pr = parseMd(md)
    const a = byText(pr, 'A')
    const b = byText(pr, 'B')
    const lines = moveNode(pr.lines, pr, b.id, a.id, 'child')
    expect(lines.slice(1, 7)).toEqual([
      '「根」',
      '└─ A',
      '   ├─ A1',
      '   │  └─ A2',
      '   └─ B',
      '```',
    ])
  })

  it('移到紧邻前一个兄弟的右边：不产生任何行改动', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '「方案 B」')
    const target = byText(pr, '「方案 A」')
    expect(moveNode(pr.lines, pr, node.id, target.id, 'right')).toEqual(pr.lines)
  })

  it('移到深层末子右边：应成为该末子父结点下的兄弟', () => {
    const md = '```shell\n「根」\n├─ A\n│  └─ A1\n└─ B\n```\n'
    const pr = parseMd(md)
    const a = byText(pr, 'A')
    const a1 = byText(pr, 'A1')
    const b = byText(pr, 'B')
    const lines = moveNode(pr.lines, pr, b.id, a1.id, 'right')
    const pr2 = apply(pr, lines)

    const moved = byText(pr2, 'B')
    expect(moved.parent).toBe(a.id)
    const a2 = byText(pr2, 'A')
    expect(a2.children).toEqual([byText(pr2, 'A1').id, moved.id])
  })

  it('删除子树：递归删除后代边标签，下一结点不继承', () => {
    const md = '```shell\n「根」\n├─ A\n│  ↓ LA\n│  └─ A1\n│     ↓ LA1\n│     └─ A11\n└─ B\n```\n'
    const pr = parseMd(md)
    const a = byText(pr, 'A')
    const lines = deleteSubtree(pr.lines, pr, a.id).lines
    const pr2 = apply(pr, lines)
    expect(lines.some((l) => l.includes('LA1') || l.trim() === '↓ LA')).toBe(false)
    expect(byText(pr2, 'B').edgeLabel).toBeUndefined()
  })

  it('删除结点：不删紧邻的裸 ↓ 续行；非相邻标签随结点删除', () => {
    const md = '```shell\n「根」\n├─ A\n│  ↓\n└─ B\n```\n'
    const pr = parseMd(md)
    const b = byText(pr, 'B')
    const lines = deleteSubtree(pr.lines, pr, b.id).lines
    expect(lines.some((l) => l.endsWith('↓'))).toBe(true)

    const md2 = '```shell\n「根」\n↓ 标签\n# 注释\n├─ A\n└─ B\n```\n'
    const pr2 = parseMd(md2)
    const a = byText(pr2, 'A')
    const out2 = deleteSubtree(pr2.lines, pr2, a.id).lines
    const pr3 = apply(pr2, out2)
    expect(out2.some((l) => l.includes('↓ 标签'))).toBe(false)
    expect(byText(pr3, 'B').edgeLabel).toBeUndefined()
  })

  it('移动子树保留注释、空行与裸 │', () => {
    const md = '```shell\n「根」\n├─ A\n│  # 卡片内注释\n│\n│  └─ A1\n└─ B\n```\n'
    const pr = parseMd(md)
    const a = byText(pr, 'A')
    const b = byText(pr, 'B')
    const lines = moveNode(pr.lines, pr, a.id, b.id, 'child')
    const text = lines.join('\n')
    expect(text).toContain('# 卡片内注释')
    expect(lines.some((l) => l.trim() === '│')).toBe(true)
    const pr2 = apply(pr, lines)
    expect(byText(pr2, 'A').parent).toBe(byText(pr2, 'B').id)
    expect(byText(pr2, 'A1').parent).toBe(byText(pr2, 'A').id)
  })

  it('分离/合并/吸收也保留子树内注释', () => {
    const md = '```shell\n「根」\n├─ A\n│  # 注释A\n│  └─ A1\n└─ B\n```\n\n```shell\n「另一根」\n└─ C\n```\n'
    const pr = parseMd(md)
    const a = byText(pr, 'A')
    expect(splitNodeToNewBlock(pr.lines, pr, a.id).some((l) => l.includes('# 注释A'))).toBe(true)

    const c = byText(pr, 'C')
    expect(mergeNodeToBlock(pr.lines, pr, a.id, c.id, 'child').some((l) => l.includes('# 注释A'))).toBe(true)

    const b = byText(pr, 'B')
    expect(absorbSiblings(pr.lines, pr, a.id).some((l) => l.includes('# 注释A'))).toBe(true)
    expect(b).toBeTruthy()
  })

  it('不把会被重新分类的文本输出为裸根', () => {
    const pr = parseMd('```shell\n「根」\n└─ #标签卡\n```\n')
    const child = byText(pr, '#标签卡')
    const root0 = byText(pr, '「根」')
    expect(() => splitNodeToNewBlock(pr.lines, pr, child.id)).toThrow(/根结点内容/)
    expect(() => moveNode(pr.lines, pr, child.id, root0.id, 'right')).toThrow(/根结点内容/)

    const pr2 = parseMd(raw)
    const root = byText(pr2, '「新功能上线计划」')
    expect(() => treeSpecToLines({ root: '#问题' })).toThrow(/根结点内容/)
    expect(() => updateNodeContent(pr2.lines, pr2, root.id, '# 新标题')).toThrow(/根结点内容/)
  })

  it('不能挂到自己的后代下', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '对这件事要不要做')
    const descendant = byText(pr, '1）没有意识到的事')
    expect(() => moveNode(pr.lines, pr, node.id, descendant.id, 'child')).toThrow()
  })
})

describe('moveNode 横向展开（side-left / side-right）', () => {
  it('挂到目标右侧：成为目标最后一个子结点并写 〔右侧〕，子树随迁', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '2）意识到，没有认识到要做的事')
    const target = byText(pr, '「方案 B」')
    const lines = moveNode(pr.lines, pr, node.id, target.id, 'side-right')
    const pr2 = apply(pr, lines)

    const moved = byText(pr2, '2）意识到')
    const target2 = byText(pr2, '「方案 B」')
    expect(moved.parent).toBe(target2.id)
    expect(moved.depth).toBe(target2.depth + 1)
    expect(target2.children[target2.children.length - 1]).toBe(moved.id)
    expect(moved.flags.sideRight).toBe(true)
    expect(moved.flags.sideLeft).toBeFalsy()
    // 子树跟着走
    expect(byText(pr2, '检查清单').parent).toBe(moved.id)
  })

  it('挂到目标左侧：写 〔左侧〕', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '「方案 A」')
    const target = byText(pr, '「方案 B」')
    const lines = moveNode(pr.lines, pr, node.id, target.id, 'side-left')
    const pr2 = apply(pr, lines)

    const moved = byText(pr2, '「方案 A」')
    expect(moved.parent).toBe(byText(pr2, '「方案 B」').id)
    expect(moved.flags.sideLeft).toBe(true)
    expect(moved.flags.sideRight).toBeFalsy()
  })

  it('已有 〔左侧〕 的结点移到右侧：改写成 〔右侧〕（不残留旧标记）', () => {
    const md = '```shell\n「根」\n├─ A\n├─ B 〔左侧〕\n└─ C\n```\n'
    const pr = parseMd(md)
    const b = byText(pr, 'B')
    const a = byText(pr, 'A')
    const lines = moveNode(pr.lines, pr, b.id, a.id, 'side-right')
    const pr2 = apply(pr, lines)

    const moved = byText(pr2, 'B')
    expect(moved.parent).toBe(a.id)
    expect(moved.flags.sideRight).toBe(true)
    expect(moved.flags.sideLeft).toBeFalsy()
    expect(lines.some((l) => l.includes('〔左侧〕'))).toBe(false)
  })

  it('移到下方子结点 / 同级位置时清除旧横向侧标记', () => {
    const md = '```shell\n「根」\n├─ A\n└─ B 〔右侧〕\n```\n'
    const pr = parseMd(md)
    const b = byText(pr, 'B')
    const a = byText(pr, 'A')
    const lines = moveNode(pr.lines, pr, b.id, a.id, 'child')
    const pr2 = apply(pr, lines)
    const moved = byText(pr2, 'B')
    expect(moved.flags.sideLeft).toBeFalsy()
    expect(moved.flags.sideRight).toBeFalsy()
    expect(lines.some((l) => l.includes('〔右侧〕'))).toBe(false)
  })

  it('侧标记写在分叉色标记之前（保持既有行尾标记顺序）', () => {
    const md = '```shell\n「根」\n├─ A\n└─ B 〔分叉蓝〕\n```\n'
    const pr = parseMd(md)
    const b = byText(pr, 'B')
    const a = byText(pr, 'A')
    const lines = moveNode(pr.lines, pr, b.id, a.id, 'side-right')
    const pr2 = apply(pr, lines)
    const moved = byText(pr2, 'B')
    expect(moved.flags.sideRight).toBe(true)
    expect(moved.flags.forkColor).toBe('blue')
    expect(lines.some((l) => l.trimEnd().endsWith('B 〔右侧〕 〔分叉蓝〕'))).toBe(true)
  })

  it('紧邻前一个兄弟也能挂到它的横向侧（不被「无操作」短路）', () => {
    const md = '```shell\n「根」\n├─ A\n└─ B\n```\n'
    const pr = parseMd(md)
    const a = byText(pr, 'A')
    const b = byText(pr, 'B')
    const lines = moveNode(pr.lines, pr, b.id, a.id, 'side-right')
    const pr2 = apply(pr, lines)
    const moved = byText(pr2, 'B')
    expect(moved.parent).toBe(a.id)
    expect(moved.flags.sideRight).toBe(true)
  })
})

describe('moveNode 横向侧标记生命周期', () => {
  it('横向分叉标记生命周期：移到紧邻前兄弟右边（无操作路径）也会清除旧标记', () => {
    const md = '```shell\n「根」\n├─ A\n└─ B 〔右侧〕\n```\n'
    const pr = parseMd(md)
    const a = byText(pr, 'A')
    const b = byText(pr, 'B')
    const lines = moveNode(pr.lines, pr, b.id, a.id, 'right')
    const pr2 = apply(pr, lines)
    const moved = byText(pr2, 'B')
    expect(moved.flags.sideRight).toBeFalsy()
    expect(lines.some((l) => l.includes('〔右侧〕'))).toBe(false)
  })

  it('横向分叉标记生命周期：分离为新树根清除旧横向标记', () => {
    const md = '```shell\n「根」\n└─ 横子 〔右侧〕\n   └─ 孙\n```\n'
    const pr = parseMd(md)
    const child = byText(pr, '横子')
    const lines = splitNodeToNewBlock(pr.lines, pr, child.id)
    const pr2 = apply(pr, lines)
    const root = byText(pr2, '横子')
    expect(root.parent).toBeNull()
    expect(root.flags.sideRight).toBeFalsy()
  })

  it('横向分叉标记生命周期：合并到其他树（下方）清除旧横向标记', () => {
    const md = '```shell\n「源」\n└─ 横子 〔右侧〕\n```\n\n```shell\n「目标」\n└─ T\n```\n'
    const pr = parseMd(md)
    const child = byText(pr, '横子')
    const lines = mergeNodeToBlock(pr.lines, pr, child.id, byText(pr, 'T').id, 'child')
    const pr2 = apply(pr, lines)
    const merged = byText(pr2, '横子')
    expect(merged.parent).toBe(byText(pr2, 'T').id)
    expect(merged.flags.sideRight).toBeFalsy()
  })

  it('横向分叉标记生命周期：增加一层吸收的兄弟清除旧横向标记（X自身标记保留）', () => {
    const md = '```shell\n「根」\n├─ X 〔右侧〕\n└─ Y 〔右侧〕\n```\n'
    const pr = parseMd(md)
    const x = byText(pr, 'X')
    const lines = absorbSiblings(pr.lines, pr, x.id)
    const pr2 = apply(pr, lines)
    const x2 = byText(pr2, 'X')
    const y2 = byText(pr2, 'Y')
    expect(x2.flags.sideRight).toBe(true) // X 仍在原父横向侧
    expect(y2.parent).toBe(x2.id)
    expect(y2.flags.sideRight).toBeFalsy() // 被吸收的兄弟成为 X 的下方子结点
  })
})

describe('moveNode 边界', () => {
  it('不能移进自己的子树', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '对这件事要不要做')
    const descendant = byText(pr, '1）没有意识到的事')
    expect(() => moveNode(pr.lines, pr, node.id, descendant.id)).toThrow()
  })

  it('targetId=null：作为根追加到块末', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '2）意识到，没有认识到要做的事')
    const before = pr.blocks[0].roots.length
    const lines = moveNode(pr.lines, pr, node.id, null)
    const pr2 = apply(pr, lines)
    expect(pr2.blocks[0].roots.length).toBe(before + 1)
    expect(pr2.blocks[0].roots.some((id) => pr2.blocks[0].nodes.find((n) => n.id === id)?.text.includes('2）意识到'))).toBe(true)
  })

  it('移动保留子树与续行', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '2）意识到，没有认识到要做的事')
    const target = byText(pr, '「有明确的判断」做不做')
    const lines = moveNode(pr.lines, pr, node.id, target.id)
    const pr2 = apply(pr, lines)
    const moved = byText(pr2, '2）意识到')
    // 原子结点（检查清单 / ❓ 候选）跟着走
    expect(moved.children.length).toBe(2)
    expect(byText(pr2, '检查清单').parent).toBe(moved.id)
  })

  it('挂到右边：移到目标子树之后', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '「方案 A」')
    const target = byText(pr, '「方案 B」')
    const lines = moveNode(pr.lines, pr, node.id, target.id, 'right')
    const pr2 = apply(pr, lines)
    const root = byText(pr2, '「新功能上线计划」')
    const children = root.children.map((id) => pr2.blocks[0].nodes.find((n) => n.id === id)!.text)
    expect(children[children.length - 1]).toContain('「方案 A」')
  })
})

describe('absorbSiblings 增加一层', () => {
  it('X 留在父下，原兄弟收为 X 的子结点；X 原有子结点保留', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '2）意识到，没有认识到要做的事')
    const parent = byText(pr, '对这件事要不要做')
    const lines = absorbSiblings(pr.lines, pr, node.id)
    const pr2 = apply(pr, lines)

    const parent2 = byText(pr2, '对这件事要不要做')
    const node2 = byText(pr2, '2）意识到')
    expect(parent2.children).toEqual([node2.id]) // 只剩 X
    // 原兄弟「1）没有意识到」成为 X 的子结点
    const childTexts = node2.children.map((id) => pr2.blocks[0].nodes.find((n) => n.id === id)!.text)
    expect(childTexts.some((t) => t.includes('1）没有意识到'))).toBe(true)
    // X 原有两个子结点保留
    expect(childTexts.some((t) => t.includes('检查清单'))).toBe(true)
    expect(childTexts.some((t) => t.includes('❓ 候选'))).toBe(true)
    // 原兄弟深度 +1
    expect(byText(pr2, '1）没有意识到').depth).toBe(node2.depth + 1)
    expect(parent.children.length).toBe(2)
  })
})

describe('splitNodeToNewBlock 分离', () => {
  it('非根结点成为文末新树根，子树跟随；原树移除', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '2）意识到，没有认识到要做的事')
    const before = pr.blocks.length
    const lines = splitNodeToNewBlock(pr.lines, pr, node.id)
    const pr2 = apply(pr, lines)

    expect(pr2.blocks.length).toBe(before + 1)
    const last = pr2.blocks[pr2.blocks.length - 1]
    const root = last.nodes.find((n) => n.id === last.roots[0])!
    expect(root.text).toContain('2）意识到')
    expect(root.children.length).toBe(2)
    expect(pr2.blocks[0].nodes.some((n) => n.text.includes('2）意识到'))).toBe(false)
  })

  it('根结点不能分离', () => {
    const pr = parseMd(raw)
    const root = byText(pr, '「新功能上线计划」')
    expect(() => splitNodeToNewBlock(pr.lines, pr, root.id)).toThrow()
  })
})

describe('deleteNodes 多选删除', () => {
  it('同时选中父与子：只按父删一次，不重复计数', () => {
    const pr = parseMd(raw)
    const parent = byText(pr, '2）意识到，没有认识到要做的事') // 有 2 个子
    const child = byText(pr, '检查清单')
    const r = deleteNodes(pr.lines, pr, [parent.id, child.id])
    const pr2 = apply(pr, r.lines)
    expect(pr2.blocks[0].nodes.some((n) => n.text.includes('2）意识到'))).toBe(false)
    expect(pr2.blocks[0].nodes.some((n) => n.text.includes('检查清单'))).toBe(false)
    expect(r.removed).toBe(3) // 主行+2子行（父的续行另计？父无续行）
  })

  it('选中两个兄弟：各自整棵子树删除', () => {
    const pr = parseMd(raw)
    const a = byText(pr, '1）没有意识到的事')
    const b = byText(pr, '2）意识到，没有认识到要做的事')
    const r = deleteNodes(pr.lines, pr, [a.id, b.id])
    const pr2 = apply(pr, r.lines)
    expect(pr2.blocks[0].nodes.some((n) => n.text.includes('1）没有意识到'))).toBe(false)
    expect(pr2.blocks[0].nodes.some((n) => n.text.includes('2）意识到'))).toBe(false)
    expect(pr2.blocks[0].roots.length).toBe(1)
  })
})

describe('mergeNodeToBlock 合并', () => {
  it('跨树块：结点挂到目标树结点的左边', () => {
    const pr = parseMd(raw)
    const node = byText(pr, '「有明确的判断」做不做') // block 0
    const target = byText(pr, '做了不符合预期的事') // block 1/2
    const lines = mergeNodeToBlock(pr.lines, pr, node.id, target.id, 'left')
    const pr2 = apply(pr, lines)

    expect(pr2.blocks[0].nodes.some((n) => n.text.includes('「有明确的判断」'))).toBe(false)
    const merged = byText(pr2, '「有明确的判断」')
    expect(merged.blockIndex).toBe(target.blockIndex)
    expect(merged.parent).toBe(byText(pr2, '做了不符合预期的事').parent)
  })

  it('目标树只有根结点：直接作为根的子结点（无需左右）', () => {
    const md = '```shell\n「源树」\n├─ A\n└─ B\n```\n\n```shell\n「目标根」\n```\n'
    const pr = parseMd(md)
    const a = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    const root = pr.blocks[1].nodes.find((n) => n.id === pr.blocks[1].roots[0])!
    const lines = mergeNodeToBlock(pr.lines, pr, a.id, root.id, 'child')
    const pr2 = parseMd(serializeMd(pr, lines))

    expect(pr2.blocks[0].nodes.some((n) => n.text === 'A')).toBe(false)
    const root2 = pr2.blocks[1].nodes.find((n) => n.id === pr2.blocks[1].roots[0])!
    const child = pr2.blocks[1].nodes.find((n) => n.text === 'A')!
    expect(root2.children).toEqual([child.id])
    expect(child.depth).toBe(0)
  })
})
