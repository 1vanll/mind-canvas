import { describe, it, expect } from 'vitest'
import { parseMd, serializeMd } from './tree'
import { addAnnotation, updateAnnotation, deleteAnnotation, moveNode, deleteSubtree, updateNodeContent, setEdgeLabel } from './lineOps'

const md = '```shell\n「根」\n├─ A\n│  └─ A1\n└─ B\n```\n'
const apply = (text: string) => parseMd(text)

describe('卡片附注', () => {
  it('添加/编辑/删除：始终是附注，不变成续行或子结点', () => {
    let pr = apply(md)
    const a = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    let lines = addAnnotation(pr.lines, pr, a.id, '第一条附注')
    pr = apply(serializeMd(pr, lines))
    let a2 = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    expect(a2.annotations.map((x) => x.text)).toEqual(['第一条附注'])
    expect(a2.contLines.length).toBe(0)
    expect(a2.children.length).toBe(1) // A1

    lines = addAnnotation(lines, pr, a2.id, '第二条附注')
    pr = apply(serializeMd(pr, lines))
    a2 = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    expect(a2.annotations.length).toBe(2)

    lines = updateAnnotation(lines, pr, a2.id, a2.annotations[0].lineIndex, '改过的附注')
    pr = apply(serializeMd(pr, lines))
    a2 = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    expect(a2.annotations.map((x) => x.text)).toContain('改过的附注')

    lines = deleteAnnotation(lines, pr, a2.id, a2.annotations[0].lineIndex)
    pr = apply(serializeMd(pr, lines))
    a2 = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    expect(a2.annotations.length).toBe(1)
  })

  it('移动结点时附注跟随', () => {
    let pr = apply(md)
    const a = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    let lines = addAnnotation(pr.lines, pr, a.id, '跟随附注')
    pr = apply(serializeMd(pr, lines))
    const a2 = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    const b = pr.blocks[0].nodes.find((n) => n.text === 'B')!
    lines = moveNode(lines, pr, a2.id, b.id)
    pr = apply(serializeMd(pr, lines))
    const moved = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    expect(moved.annotations.map((x) => x.text)).toEqual(['跟随附注'])
  })

  it('删除子树时附注一并删除', () => {
    let pr = apply(md)
    const a = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    let lines = addAnnotation(pr.lines, pr, a.id, '删除附注')
    pr = apply(serializeMd(pr, lines))
    const a2 = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    const res = deleteSubtree(lines, pr, a2.id)
    const pr2 = apply(serializeMd(pr, res.lines))
    expect(pr2.blocks[0].nodes.some((n) => n.text === 'A')).toBe(false)
    expect(res.lines.some((l) => l.includes('删除附注'))).toBe(false)
  })

  it('多行编辑：首行进主行，其余行成为续行，内容不丢失', () => {
    let pr = apply(md)
    const a = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    const lines = updateNodeContent(pr.lines, pr, a.id, '第一行\n第二行\n第三行')
    pr = apply(serializeMd(pr, lines))
    const a2 = pr.blocks[0].nodes.find((n) => n.text === '第一行')!
    expect(a2.text).toBe('第一行')
    expect(a2.contLines.map((i) => pr.lines[i].replace(/^[\s│　]+/, ''))).toEqual(['第二行', '第三行'])
    expect(a2.children.length).toBe(1) // A1 仍在
  })
})

describe('卡片入边标签', () => {
  it('添加/修改/删除标签：卡片上方只有一条 ↓ 行', () => {
    let pr = apply(md)
    const a = pr.blocks[0].nodes.find((n) => n.text === 'A')!

    let lines = setEdgeLabel(pr.lines, pr, a.id, '展开')
    pr = apply(serializeMd(pr, lines))
    let a2 = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    expect(a2.edgeLabel).toBe('展开')
    expect(a2.edgeLabelLine).toBe(a2.lineIndex - 1)

    lines = setEdgeLabel(lines, pr, a2.id, '剪枝')
    pr = apply(serializeMd(pr, lines))
    a2 = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    expect(a2.edgeLabel).toBe('剪枝')
    expect(pr.lines.filter((l) => /↓/.test(l)).length).toBe(1) // 仍然只有一个标签

    lines = setEdgeLabel(lines, pr, a2.id, null)
    pr = apply(serializeMd(pr, lines))
    a2 = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    expect(a2.edgeLabel).toBeUndefined()
    expect(pr.lines.some((l) => /↓/.test(l))).toBe(false)
  })

  it('多行编辑时同时设置标签：一次提交完成', () => {
    let pr = apply(md)
    const a = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    const lines = updateNodeContent(pr.lines, pr, a.id, '新内容\n续行', '展开')
    pr = apply(serializeMd(pr, lines))
    const a2 = pr.blocks[0].nodes.find((n) => n.text === '新内容')!
    expect(a2.edgeLabel).toBe('展开')
    expect(a2.contLines.length).toBe(1)
  })

  it('空行与前导空格保留（NBSP 保护）', () => {
    let pr = apply(md)
    const a = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    const lines = updateNodeContent(pr.lines, pr, a.id, '第一行\n\n  缩进行')
    pr = apply(serializeMd(pr, lines))
    const a2 = pr.blocks[0].nodes.find((n) => n.text === '第一行')!
    expect(a2.contLines.length).toBe(2)
    const blank = pr.lines[a2.contLines[0]]
    const indented = pr.lines[a2.contLines[1]]
    expect(blank).toContain(' ')
    expect(indented).toContain('  缩进行')
  })
})
