import { describe, it, expect } from 'vitest'
import { parseMd, getNode } from './tree'
import { createConvergenceNode, updateNodeContent, nodeLabels } from './lineOps'
import { stripNodeDecorations } from './decorations'
import { estimateSize } from './layout'

describe('createConvergenceNode 生成汇聚结点', () => {
  const md = '```shell\n「根」\n├─ A\n├─ B\n└─ C\n```\n'

  it('给来源补稳定 id，并在同一父结点下追加带〔汇聚〕标记的新结点', () => {
    const pr = parseMd(md)
    const b = pr.blocks[0]
    const a = b.nodes.find((n) => n.text === 'A')!
    const c = b.nodes.find((n) => n.text === 'C')!
    const res = createConvergenceNode(pr.lines, pr, [a.id, c.id])
    const text = res.lines.join('\n') + '\n'
    const next = parseMd(text)
    const nb = next.blocks[0]
    const a2 = nb.nodes.find((n) => n.text.startsWith('A '))!
    const c2 = nb.nodes.find((n) => n.text.startsWith('C '))!
    expect(a2.flags.nodeId).toBeTruthy()
    expect(c2.flags.nodeId).toBeTruthy()
    const target = getNode(next, `${nb.blockIndex}:${res.lineIndex}`)!
    expect(target.parent).toBe(nb.nodes.find((n) => n.text === '「根」')!.id)
    expect(target.flags.convergeFrom).toEqual([a2.flags.nodeId, c2.flags.nodeId])
    // 作为公共父结点的末子插入：原末子 C 的 └ 变 ├，新行用 └─
    expect(res.lines.some((l) => l.includes('└─ 〔汇聚'))).toBe(true)
    // 显示文本里标记被剥掉，空白卡可正常渲染
    expect(stripNodeDecorations(target.text).trim()).toBe('')
  })

  it('来源已有 id 时复用，不重复添加；新结点可带正文', () => {
    const md2 = '```shell\n「根」\n├─ A 〔#keep〕\n└─ B\n```\n'
    const pr = parseMd(md2)
    const b = pr.blocks[0]
    const a = b.nodes.find((n) => n.text.startsWith('A'))!
    const bb = b.nodes.find((n) => n.text === 'B')!
    const res = createConvergenceNode(pr.lines, pr, [a.id, bb.id], '总结')
    const next = parseMd(res.lines.join('\n') + '\n')
    const a2 = next.blocks[0].nodes.find((n) => n.text.includes('#keep'))!
    expect(a2.text.match(/〔#/g)?.length).toBe(1)
    const target = getNode(next, `${next.blocks[0].blockIndex}:${res.lineIndex}`)!
    expect(target.text).toMatch(/^总结 〔汇聚 #/)
    expect(target.flags.convergeFrom).toHaveLength(2)
    expect(target.flags.convergeFrom![0]).toBe('keep')
  })

  it('少于 2 个或不同级的结点拒绝创建', () => {
    const pr = parseMd(md)
    const b = pr.blocks[0]
    const a = b.nodes.find((n) => n.text === 'A')!
    expect(() => createConvergenceNode(pr.lines, pr, [a.id])).toThrow()
    const nested = parseMd('```shell\n「根」\n├─ A\n│  └─ A1\n└─ B\n```\n')
    const a2 = nested.blocks[0].nodes.find((n) => n.text === 'A')!
    const a1 = nested.blocks[0].nodes.find((n) => n.text === 'A1')!
    expect(() => createConvergenceNode(nested.lines, nested, [a2.id, a1.id])).toThrow()
  })
})

describe('汇聚标记在编辑与尺寸估算中的行为', () => {
  it('updateNodeContent 保留 〔#id〕 与 〔汇聚 …〕，显示时被剥掉', () => {
    const md = '```shell\n「根」\n├─ A 〔#a1〕\n└─ 旧内容 〔#c3〕 〔汇聚 #a1 #b2〕\n```\n'
    const pr = parseMd(md)
    const target = pr.blocks[0].nodes.find((n) => n.text.includes('旧内容'))!
    const lines = updateNodeContent(pr.lines, pr, target.id, '新内容')
    const next = parseMd(lines.join('\n') + '\n')
    const updated = next.blocks[0].nodes.find((n) => n.text.includes('新内容'))!
    expect(updated.flags.nodeId).toBe('c3')
    expect(updated.flags.convergeFrom).toEqual(['a1', 'b2'])
    expect(stripNodeDecorations(updated.text)).toBe('新内容')
  })

  it('estimateSize 忽略汇聚标记，与纯正文估算一致', () => {
    const a = estimateSize({ text: '汇总结论 〔#c3〕 〔汇聚 #a1 #b2 #d4 #e5〕', contLines: [] })
    const b = estimateSize({ text: '汇总结论', contLines: [] })
    expect(a).toEqual(b)
  })
})

describe('汇聚结点的层级编号', () => {
  it('汇聚卡按实际所在层级编号（来源下一层），其后代继续顺延', () => {
    const md = '```shell\n「根」\n├─ A 〔#a1〕\n├─ B 〔#b2〕\n└─ 汇聚 〔汇聚 #a1 #b2〕\n   └─ 子结点\n```\n'
    const pr = parseMd(md)
    const labels = nodeLabels(pr)
    const by = (t: string) => labels.get(pr.blocks[0].nodes.find((n) => n.text.startsWith(t))!.id)
    expect(by('「根」')).toBe('L0')
    expect(by('A')).toBe('L1-a')
    expect(by('B')).toBe('L1-b')
    expect(by('汇聚')).toBe('L2-a') // 视觉上在 A/B 下一层
    expect(by('子结点')).toBe('L3-a') // 汇聚卡的后代再下一层
  })
})

describe('禁止链式汇聚（汇聚结点不能再作为来源）', () => {
  it('以汇聚结点作来源时 createConvergenceNode 抛错', () => {
    const md = '```shell\n「根」\n├─ A\n├─ B\n└─ C\n```\n'
    let pr = parseMd(md)
    const res = createConvergenceNode(pr.lines, pr, [pr.blocks[0].nodes.find((n) => n.text === 'A')!.id, pr.blocks[0].nodes.find((n) => n.text === 'B')!.id])
    pr = parseMd(res.lines.join('\n') + '\n')
    const n1 = pr.blocks[0].nodes.find((n) => n.flags.convergeFrom?.length)!
    const c = pr.blocks[0].nodes.find((n) => n.text === 'C')!
    expect(() => createConvergenceNode(pr.lines, pr, [n1.id, c.id])).toThrow(/不能作为汇聚来源/)
  })
})

describe('无来源兜底与根结汇聚边界', () => {
  it('来源引用全部失效时，汇聚卡按普通子结点层级编号（parent+1）', () => {
    const md = '```shell\n「根」\n├─ A\n└─ 汇聚 〔汇聚 #x #y〕\n   └─ 子\n```\n'
    const pr = parseMd(md)
    const labels = nodeLabels(pr)
    const by = (t: string) => labels.get(pr.blocks[0].nodes.find((n) => n.text.startsWith(t))!.id)
    expect(by('「根」')).toBe('L0')
    expect(by('A')).toBe('L1-a')
    expect(by('汇聚')).toBe('L1-b')
    expect(by('子')).toBe('L2-a')
  })

  it('多根森林汇聚：新根保留多行正文续行', () => {
    const md = '```shell\n「根一」\n「根二」\n```\n'
    const pr = parseMd(md)
    const roots = pr.blocks[0].roots
    const res = createConvergenceNode(pr.lines, pr, roots, '总结\n说明行')
    const next = parseMd(res.lines.join('\n') + '\n')
    const target = getNode(next, `${res.blockIndex}:${res.lineIndex}`)!
    expect(target.flags.convergeFrom).toHaveLength(2)
    expect(target.contLines).toHaveLength(1)
    expect(next.lines[target.contLines[0]]).toContain('说明行')
  })
})
