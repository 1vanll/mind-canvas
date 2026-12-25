// @vitest-environment jsdom
// 汇聚结点：按钮 → 选择同级结点 → 生成下一层的新结点；标记隐藏写入 .md
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const MD = '```shell\n「根」\n├─ A\n├─ B\n└─ C\n```\n'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true, hash: 'h2' }) } as Response)))
  const pr = parseMd(MD)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'conv.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'center', collapsed: new Set<string>(), collapsedSides: {},
    error: null, selectedId: null, selectedIds: [], editingId: null, addingTo: null, focusRequest: 0,
    converge: null,
  } as never)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const cardOf = (text: string) => screen.getByText(text).closest('.card') as HTMLElement

describe('汇聚结点交互', () => {
  it('点加号右侧汇聚按钮 → 选同级其他结点 → 生成下层新汇聚结点（.md 写入标记、界面隐藏标记）', async () => {
    render(<Canvas />)
    const cardA = cardOf('A')
    const btn = cardA.querySelector('.converge-btn') as HTMLElement
    expect(btn).toBeTruthy()
    fireEvent.click(btn)
    expect(useAppStore.getState().converge?.selected).toHaveLength(1)
    expect(document.querySelector('.converge-bar')).toBeTruthy()

    fireEvent.click(screen.getByText('B'))
    expect(useAppStore.getState().converge?.selected).toHaveLength(2)

    fireEvent.click(screen.getByText('生成汇聚结点'))
    await waitFor(() => expect(useAppStore.getState().converge).toBeNull())

    const s = useAppStore.getState()
    const nodes = s.pr!.blocks[0].nodes
    const target = nodes.find((n) => n.flags.convergeFrom?.length === 2)!
    expect(target).toBeTruthy()
    expect(target.parent).toBe(nodes.find((n) => n.text === '「根」')!.id)
    expect(s.lines.some((l) => l.includes('〔汇聚 '))).toBe(true)
    // 标记在界面上不可见
    expect(document.body.textContent).not.toContain('〔汇聚')
    expect(document.body.textContent).not.toMatch(/〔#/)
  })

  it('只能选同级结点（父结点相同的兄弟）；取消后退出选择态', () => {
    const md = '```shell\n「根」\n├─ A\n│  └─ A1\n└─ B\n```\n'
    const pr = parseMd(md)
    useAppStore.setState({ pr, lines: pr.lines, converge: null, files: [] } as never)
    render(<Canvas />)
    fireEvent.click(cardOf('A').querySelector('.converge-btn')!)

    fireEvent.click(screen.getByText('A1')) // 子结点不是同级 → 不可选
    expect(useAppStore.getState().converge?.selected).toEqual([pr.blocks[0].nodes.find((n) => n.text === 'A')!.id])

    fireEvent.click(screen.getByText('B'))
    expect(useAppStore.getState().converge?.selected).toHaveLength(2)

    fireEvent.click(screen.getByText('取消'))
    expect(useAppStore.getState().converge).toBeNull()
  })

  it('没有同级结点的根卡片不显示汇聚按钮', () => {
    render(<Canvas />)
    expect(cardOf('「根」').querySelector('.converge-btn')).toBeNull()
  })
})

describe('汇聚结点不可再作为汇聚来源', () => {
  it('汇聚卡不显示汇聚按钮，选择态中点击它不会被选中', () => {
    const md = '```shell\n「根」\n├─ A 〔#a1〕\n├─ B 〔#b2〕\n├─ C\n└─ N 〔汇聚 #a1 #b2〕\n```\n'
    const pr = parseMd(md)
    useAppStore.setState({ pr, lines: pr.lines, converge: null } as never)
    render(<Canvas />)
    expect(cardOf('N').querySelector('.converge-btn')).toBeNull()
    const c = pr.blocks[0].nodes.find((n) => n.text === 'C')!
    const n = pr.blocks[0].nodes.find((n) => n.text.startsWith('N'))!
    fireEvent.click(cardOf('C').querySelector('.converge-btn')!)
    expect(useAppStore.getState().converge?.selected).toEqual([c.id])
    fireEvent.click(screen.getByText('N'))
    expect(useAppStore.getState().converge?.selected).toEqual([c.id])
    fireEvent.click(screen.getByText('A'))
    expect(useAppStore.getState().converge?.selected).toEqual([c.id, pr.blocks[0].nodes.find((x) => x.text.startsWith('A'))!.id])
    void n
  })

  it('store.startConverge 对汇聚结点无效', () => {
    const md = '```shell\n「根」\n├─ A 〔#a1〕\n├─ B 〔#b2〕\n└─ N 〔汇聚 #a1 #b2〕\n```\n'
    const pr = parseMd(md)
    useAppStore.setState({ pr, lines: pr.lines, converge: null } as never)
    const n = pr.blocks[0].nodes.find((x) => x.text.startsWith('N'))!
    useAppStore.getState().startConverge(n.id)
    expect(useAppStore.getState().converge).toBeNull()
  })
})

describe('汇聚选择态键盘焦点', () => {
  it('点汇按钮后焦点回到画布，Esc 可立即取消', () => {
    render(<Canvas />)
    fireEvent.click(cardOf('A').querySelector('.converge-btn')!)
    const vp = document.querySelector('.canvas-viewport') as HTMLElement
    expect(document.activeElement).toBe(vp)
    fireEvent.keyDown(vp, { key: 'Escape' })
    expect(useAppStore.getState().converge).toBeNull()
  })
})
