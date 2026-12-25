import { describe, it, expect } from 'vitest'
import { parseMd, serializeMd, type ParseResult } from './tree'
import { setEdgeLabel, setForkLabel, forkLabelOf, forkScopeOf, updateNodeContent, updateNodeText } from './lineOps'
import { stripNodeDecorations } from './decorations'
import { estimateSize } from './layout'

const apply = (pr: ParseResult, lines: string[]) => parseMd(serializeMd(pr, lines))
const byText = (pr: ParseResult, text: string) => pr.blocks[0].nodes.find((n) => n.text.startsWith(text))!

describe('统一分叉名 setForkLabel', () => {
  it('设置垂直统一名：写父结点标记，并清除该组所有单独边标签；其他范围不受影响', () => {
    const md = '```shell\n「根」\n├─ A\n├─ B\n└─ C 〔右侧〕\n```\n'
    let pr = parseMd(md)
    let lines = setEdgeLabel(pr.lines, pr, byText(pr, 'A').id, '甲')
    pr = apply(pr, lines)
    lines = setEdgeLabel(lines, pr, byText(pr, 'B').id, '乙')
    pr = apply(pr, lines)
    lines = setEdgeLabel(lines, pr, byText(pr, 'C').id, '丙')
    pr = apply(pr, lines)

    lines = setForkLabel(lines, pr, byText(pr, '「根」').id, 'down', '归因')
    pr = apply(pr, lines)
    const root = byText(pr, '「根」')
    expect(root.flags.forkLabelDown).toBe('归因')
    expect(pr.lines.some((l) => l.includes('〔下分叉名:归因〕'))).toBe(true)
    expect(byText(pr, 'A').edgeLabel).toBeUndefined()
    expect(byText(pr, 'B').edgeLabel).toBeUndefined()
    expect(byText(pr, 'C').edgeLabel).toBe('丙') // 不同范围不受影响
    expect(pr.lines.filter((l) => l.includes('↓')).length).toBe(1)
  })

  it('单条边标签与所属范围的统一名互斥：设单条会清掉父结点对应统一名标记（其他范围名保留）', () => {
    const md = '```shell\n「根」 〔下分叉名:归因〕 〔右分叉名:右因〕\n├─ A\n├─ B\n└─ C 〔右侧〕\n```\n'
    let pr = parseMd(md)
    const lines = setEdgeLabel(pr.lines, pr, byText(pr, 'A').id, '单独')
    pr = apply(pr, lines)
    const root = byText(pr, '「根」')
    expect(byText(pr, 'A').edgeLabel).toBe('单独')
    expect(root.flags.forkLabelDown).toBeUndefined()
    expect(root.flags.forkLabelRight).toBe('右因')
    expect(pr.lines.some((l) => l.includes('〔下分叉名'))).toBe(false)
    expect(pr.lines.some((l) => l.includes('〔右分叉名:右因〕'))).toBe(true)
  })

  it('左/右/下三个范围互相独立；空值只删除对应统一名', () => {
    const md = '```shell\n「根」\n├─ A\n├─ B 〔右侧〕\n├─ C 〔右侧〕\n└─ D 〔左侧〕\n```\n'
    let pr = parseMd(md)
    let lines = setEdgeLabel(pr.lines, pr, byText(pr, 'B').id, 'B单')
    pr = apply(pr, lines)
    lines = setEdgeLabel(lines, pr, byText(pr, 'C').id, 'C单')
    pr = apply(pr, lines)
    lines = setEdgeLabel(lines, pr, byText(pr, 'D').id, 'D单')
    pr = apply(pr, lines)

    lines = setForkLabel(lines, pr, byText(pr, '「根」').id, 'right', '右组')
    pr = apply(pr, lines)
    expect(byText(pr, '「根」').flags.forkLabelRight).toBe('右组')
    expect(byText(pr, 'B').edgeLabel).toBeUndefined()
    expect(byText(pr, 'C').edgeLabel).toBeUndefined()
    expect(byText(pr, 'D').edgeLabel).toBe('D单')

    lines = setForkLabel(lines, pr, byText(pr, '「根」').id, 'left', '左组')
    pr = apply(pr, lines)
    expect(byText(pr, '「根」').flags.forkLabelRight).toBe('右组')
    expect(byText(pr, '「根」').flags.forkLabelLeft).toBe('左组')
    expect(byText(pr, 'D').edgeLabel).toBeUndefined()

    lines = setForkLabel(lines, pr, byText(pr, '「根」').id, 'right', null)
    pr = apply(pr, lines)
    expect(byText(pr, '「根」').flags.forkLabelRight).toBeUndefined()
    expect(byText(pr, '「根」').flags.forkLabelLeft).toBe('左组')
  })

  it('forkScopeOf / forkLabelOf 按子结点侧标记归类', () => {
    const pr = parseMd('```shell\n「根」 〔下分叉名:下〕 〔左分叉名:左〕 〔右分叉名:右〕\n├─ A\n├─ B 〔左侧〕\n└─ C 〔右侧〕\n```\n')
    const root = byText(pr, '「根」')
    const a = byText(pr, 'A')
    const b = byText(pr, 'B')
    const c = byText(pr, 'C')
    expect(forkScopeOf(a)).toBe('down')
    expect(forkScopeOf(b)).toBe('left')
    expect(forkScopeOf(c)).toBe('right')
    expect(forkLabelOf(root, 'down')).toBe('下')
    expect(forkLabelOf(root, 'left')).toBe('左')
    expect(forkLabelOf(root, 'right')).toBe('右')
  })
})

describe('统一分叉名的编辑与显示剥离', () => {
  it('updateNodeContent 保留父结点统一分叉名标记', () => {
    const md = '```shell\n「根」 〔下分叉名:归因〕 〔左分叉名:左〕 〔右分叉名:右〕\n└─ A\n```\n'
    const pr = parseMd(md)
    const root = byText(pr, '「根」')
    const lines = updateNodeContent(pr.lines, pr, root.id, '新根')
    const next = apply(pr, lines)
    const nr = byText(next, '新根')
    expect(nr.flags.forkLabelDown).toBe('归因')
    expect(nr.flags.forkLabelLeft).toBe('左')
    expect(nr.flags.forkLabelRight).toBe('右')
    expect(stripNodeDecorations(nr.text)).toBe('新根')
  })

  it('显示剥离与尺寸估算忽略统一分叉名标记', () => {
    const text = '正文 〔下分叉名:归因〕 〔右分叉名:右组名〕'
    expect(stripNodeDecorations(text)).toBe('正文')
    expect(estimateSize({ text, contLines: [] })).toEqual(estimateSize({ text: '正文', contLines: [] }))
  })
})

describe('统一分叉名安全与共用保留', () => {
  it('名称中的 〔 / 〕 转全角，不伪造其他标记（如 〔左侧〕/〔#id〕）', () => {
    const md = '```shell\n「根」\n├─ A\n└─ B\n```\n'
    const pr = parseMd(md)
    const lines = setForkLabel(pr.lines, pr, byText(pr, '「根」').id, 'down', '见〔左侧〕〔#123')
    const next = apply(pr, lines)
    const root = byText(next, '「根」')
    expect(root.flags.forkLabelDown).toBe('见［左侧］［#123')
    expect(root.flags.sideLeft).toBeFalsy()
    expect(root.flags.nodeId).toBeUndefined()
    expect(stripNodeDecorations(root.text)).toBe('「根」')
  })

  it('updateNodeText 也保留 〔#id〕/〔汇聚〕/统一分叉名等新标记', () => {
    const md = '```shell\n「根」 〔下分叉名:归因〕 〔#c3〕\n└─ A\n```\n'
    const pr = parseMd(md)
    const root = byText(pr, '「根」')
    const lines = updateNodeText(pr.lines, pr, root.id, '新根')
    const next = apply(pr, lines)
    const nr = byText(next, '新根')
    expect(nr.flags.forkLabelDown).toBe('归因')
    expect(nr.flags.nodeId).toBe('c3')
    expect(stripNodeDecorations(nr.text)).toBe('新根')
  })
})
