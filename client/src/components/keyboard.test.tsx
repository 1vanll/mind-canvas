// @vitest-environment jsdom
// 键盘流：Tab 子卡 / Enter 兄弟卡 / Shift+Tab 父卡 / Esc 取消；★待续 工具按钮
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import Canvas from './Canvas'
import NewRootPrompt from './NewRootPrompt'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'
import raw from '../lib/fixtures/sample.md?raw'

function jsonRes(obj: unknown) {
  return { status: 200, ok: true, json: async () => obj } as Response
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ ok: true, hash: 'h2' })))
  const pr = parseMd(raw)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'fixture.md', hash: 'h1', dirty: false,
    view: 'canvas', dir: 'TB', collapsed: new Set<string>(), error: null,
    selectedId: null, addingTo: null, focusRequest: 0, lastFile: null, aiBusy: false,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function nodeOf(part: string) {
  const pr = useAppStore.getState().pr!
  for (const b of pr.blocks) {
    const n = b.nodes.find((x) => x.text.includes(part))
    if (n) return n
  }
  throw new Error('not found ' + part)
}

describe('Canvas 键盘流', () => {
  it('Tab → 输入子卡 → Enter 提交，选中新卡', () => {
    useAppStore.getState().setSelectedId(nodeOf('「新功能上线计划」').id)
    render(<Canvas />)
    const viewport = document.querySelector('.canvas-viewport')!
    fireEvent.keyDown(viewport, { key: 'Tab' })

    const input = screen.getByPlaceholderText(/按你的体例/)
    fireEvent.change(input, { target: { value: 'Tab子卡' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    const s = useAppStore.getState()
    expect(s.lines.some((l) => l.includes('Tab子卡'))).toBe(true)
    expect(s.addingTo).toBeNull()
    expect(s.selectedId).toBe(nodeOf('Tab子卡').id)
  })

  it('Enter → 输入兄弟卡（不是子卡）', () => {
    useAppStore.getState().setSelectedId(nodeOf('「方案 A」').id)
    render(<Canvas />)
    const viewport = document.querySelector('.canvas-viewport')!
    fireEvent.keyDown(viewport, { key: 'Enter' })
    const input = screen.getByPlaceholderText(/按你的体例/)
    fireEvent.change(input, { target: { value: 'Enter兄弟' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    const s = useAppStore.getState()
    const sib = s.pr!.blocks[0].nodes.find((n) => n.text.includes('Enter兄弟'))!
    const anchor = nodeOf('「方案 A」')
    expect(sib.parent).toBe(anchor.parent) // 与锚点同父
  })

  it('Shift+Tab → 选中父卡；Esc → 取消输入', () => {
    useAppStore.getState().setSelectedId(nodeOf('「方案 A」').id)
    render(<Canvas />)
    const viewport = document.querySelector('.canvas-viewport')!
    fireEvent.keyDown(viewport, { key: 'Tab', shiftKey: true })
    expect(useAppStore.getState().selectedId).toBe(nodeOf('「新功能上线计划」').id)

    fireEvent.keyDown(viewport, { key: 'Tab' }) // 打开输入
    expect(useAppStore.getState().addingTo).not.toBeNull()
    const input = screen.getByPlaceholderText(/按你的体例/)
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(useAppStore.getState().addingTo).toBeNull()
  })

  it('输入框内按 Tab 不触发新建（不劫持文本编辑）', () => {
    useAppStore.getState().setSelectedId(nodeOf('「新功能上线计划」').id)
    render(<Canvas />)
    fireEvent.keyDown(document.querySelector('.canvas-viewport')!, { key: 'Tab' })
    const input = screen.getByPlaceholderText(/按你的体例/) as HTMLInputElement
    input.focus()
    fireEvent.keyDown(input, { key: 'Tab' })
    // 仍然只有当前输入框，没有在原卡片下再开一层
    expect(useAppStore.getState().addingTo?.anchorId).toBe(nodeOf('「新功能上线计划」').id)
  })
})

describe('空白文档空态', () => {
  it('输入根结点 → 创建 shell 块并可继续编辑', () => {
    const empty = parseMd('# 空白\n\n')
    useAppStore.setState({ pr: empty, lines: empty.lines, filePath: '空白.md', hash: 'h0' })
    render(<NewRootPrompt />)
    expect(screen.getByText('这个文档还没有树')).toBeTruthy()
    const input = screen.getByPlaceholderText(/如何用最短路径/)
    fireEvent.change(input, { target: { value: '如何用最短路径学会一项新技能？' } })
    fireEvent.click(screen.getByText('创建根结点'))

    const s = useAppStore.getState()
    expect(s.pr!.blocks.length).toBe(1)
    expect(s.pr!.blocks[0].nodes[0].text).toBe('如何用最短路径学会一项新技能？')
  })
})

describe('★待续 卡片按钮', () => {  it('点击 ★ 工具写入标记并渲染角标', () => {
    const node = nodeOf('检查清单')
    useAppStore.getState().setSelectedId(node.id)
    render(<Canvas />)
    const card = document.querySelector(`[data-node-id="${node.id}"]`)!
    fireEvent.click(card.querySelector('.tool-btn.todo')!)
    expect(useAppStore.getState().lines.some((l) => l.includes('★待续'))).toBe(true)
    expect(card.textContent).toContain('★待续')
  })
})

describe('Cmd/Ctrl+Z 撤销', () => {
  it('画布焦点下 Cmd+Z 撤销最近修改；编辑态放行给输入框', () => {
    render(<Canvas />)
    const viewport = document.querySelector('.canvas-viewport')!
    const before = useAppStore.getState().lines

    useAppStore.getState().applyLines((lines) => [...lines, '临时行'], { autosave: false })
    expect(useAppStore.getState().lines.length).toBe(before.length + 1)

    fireEvent.keyDown(viewport, { key: 'z', metaKey: true })
    expect(useAppStore.getState().lines).toEqual(before)
  })
})
