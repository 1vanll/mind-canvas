// @vitest-environment jsdom
// 卡片交互：+菜单 → 自己写一行（分叉选择+体例输入+回车）；删除整子树确认；点击编辑保留行尾标记
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import Card from './Card'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'
import raw from '../lib/fixtures/sample.md?raw'

const POS = { id: 'test-pos', x: 0, y: 0, w: 230, h: 60 }

function jsonRes(obj: unknown, status = 200) {
  return { status, ok: status < 400, json: async () => obj } as Response
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ ok: true, hash: 'h2' })))
  const pr = parseMd(raw)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'fixture.md', hash: 'h1', dirty: false,
    view: 'canvas', dir: 'TB', collapsed: new Set<string>(), error: null,
    selectedId: null, addingTo: null, focusRequest: 0, lastFile: null,
  })
})
afterEach(cleanup)

function findNodeByText(part: string) {
  const pr = useAppStore.getState().pr!
  return pr.blocks[0].nodes.find((n) => n.text.includes(part))!
}

describe('+菜单 → 自己写一行', () => {
  it('选分叉类型+输入+回车：插入 ↓标注行 与子行，置 dirty 并自动保存', () => {
    const node = findNodeByText('「新功能上线计划」')
    useAppStore.getState().setSelectedId(node.id)
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: '+' }))
    fireEvent.click(screen.getByText('✍ 自己写一行'))
    fireEvent.click(screen.getByText('分类讨论'))
    const input = screen.getByPlaceholderText(/按你的体例/)
    fireEvent.change(input, { target: { value: '新分支思考' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    const s = useAppStore.getState()
    expect(s.dirty).toBe(true)
    expect(s.lines.some((l) => l.includes('↓ 分类讨论'))).toBe(true)
    expect(s.lines.some((l) => l.includes('新分支思考'))).toBe(true)
  })

  it('未预选卡片时点 + → 自己写一行：仍在被点击卡片上打开输入并写入', () => {
    const node = findNodeByText('「新功能上线计划」')
    useAppStore.setState({ selectedId: null })
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '+' }))
    fireEvent.click(screen.getByText('✍ 自己写一行'))
    const input = screen.getByPlaceholderText(/按你的体例/)
    fireEvent.change(input, { target: { value: '未预选子卡' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    const s = useAppStore.getState()
    const created = s.pr!.blocks[0].nodes.find((n) => n.text.includes('未预选子卡'))!
    expect(created.parent).toBe(node.id)
  })

  it('Esc 取消：行不变', () => {
    const node = findNodeByText('「新功能上线计划」')
    useAppStore.getState().setSelectedId(node.id)
    const before = useAppStore.getState().lines.length
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '+' }))
    fireEvent.click(screen.getByText('✍ 自己写一行'))
    const input = screen.getByPlaceholderText(/按你的体例/)
    fireEvent.change(input, { target: { value: 'X' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(useAppStore.getState().lines.length).toBe(before)
  })
})

describe('删除整子树', () => {
  it('确认后子树消失；取消不动', () => {
    const node = findNodeByText('「方案 B」') // 有子树
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={3} onToggle={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: '✕' }))
    expect(screen.getByText(/将删除/)).toBeTruthy()
    fireEvent.click(screen.getByText('取消'))
    expect(useAppStore.getState().lines.some((l) => l.includes('做了「资源不足」'))).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: '✕' }))
    fireEvent.click(screen.getByText('确认删除'))
    const s = useAppStore.getState()
    expect(s.lines.some((l) => l.includes('做了「资源不足」'))).toBe(false)
    expect(s.lines.some((l) => l.includes('「能做的事情，没做好」'))).toBe(false)
  })
})

describe('续行展示', () => {
  it('卡片显示续行内容（真实体例的关键信息不丢失）', () => {
    const node = findNodeByText('1）没有意识到的事')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    expect(screen.getByText(/②补充：换行正文续写/)).toBeTruthy()
  })
})

describe('点击编辑', () => {
  it('改文本保留 ✓可控 标记', () => {
    const node = findNodeByText('检查清单')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.doubleClick(screen.getByText(/检查清单：评审 & 排期/))
    const ta = screen.getByDisplayValue(/检查清单/) as HTMLTextAreaElement
    fireEvent.change(ta, { target: { value: '新检查清单' } })
    fireEvent.keyDown(ta, { key: 'Enter' })
    const line = useAppStore.getState().lines.find((l) => l.includes('新检查清单'))
    expect(line).toBeTruthy()
    expect(line).toMatch(/✓可控/)
  })
})
