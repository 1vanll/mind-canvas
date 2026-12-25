// @vitest-environment jsdom
// 画布冒烟：fixture 树渲染出卡片、候选卡有标记 class、折叠后子树隐藏
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'
import raw from '../lib/fixtures/sample.md?raw'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true, hash: 'h2' }) } as Response)))
  const pr = parseMd(raw)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'fixture.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', collapsed: new Set<string>(), error: null,
    selectedId: null, selectedIds: [], editingId: null, focusRequest: 0,
  })
})

describe('Canvas 渲染', () => {
  it('所有结点渲染为卡片', () => {
    render(<Canvas />)
    expect(screen.getByText(/「新功能上线计划」/)).toBeTruthy()
    expect(screen.getByText(/检查清单：评审 & 排期/)).toBeTruthy()
    expect(screen.getByText(/「目标状态」FAIL/)).toBeTruthy()
    // 每张卡片显示编号（底部居中）
    expect(screen.getAllByText('L1-a')[0].className).toBe('card-label')
    expect(screen.getAllByText('L0').length).toBeGreaterThan(0)
    // 候选卡标记
    expect(screen.getByText(/候选：被更高优先级事项挤出/).closest('.card')?.className).toContain('card-pending')
    // 可控标记卡
    expect(screen.getByText(/✓ 可控环节/)).toBeTruthy()
  })

  it('折叠：点击折叠钮后后代隐藏，再点恢复', () => {
    render(<Canvas />)
    // 「2）意识到」有折叠钮（有子结点）
    const card = screen.getByText(/2）意识到，没有认识到要做的事/).closest('.card')!
    const btn = card.querySelector('.collapse-btn') as HTMLElement
    fireEvent.click(btn)
    expect(screen.queryByText(/候选：被更高优先级事项挤出/)).toBeNull()
    expect(screen.queryByText(/检查清单：评审 & 排期/)).toBeNull()
    fireEvent.click(btn)
    expect(screen.getByText(/检查清单：评审 & 排期/)).toBeTruthy()
  })

  it('两个 shell 块各自渲染（块标题存在）', () => {
    render(<Canvas />)
    expect(screen.getByText(/第 1 页：示例计划树/)).toBeTruthy()
  })

  it('从卡片拖动：只移动这张卡所在的树，不影响其他树与画布平移', async () => {
    render(<Canvas />)
    const inner = document.querySelector('.canvas-inner') as HTMLElement
    const card0 = document.querySelector('.card[data-node-id^="0:"]') as HTMLElement
    const card1 = document.querySelector('.card[data-node-id^="1:"]') as HTMLElement
    const top0 = parseFloat(card0.style.top)
    const top1 = parseFloat(card1.style.top)

    fireEvent.mouseDown(card0, { clientX: 10, clientY: 10 })
    fireEvent.mouseMove(card0, { clientX: 10, clientY: 110 })
    await waitFor(() => expect(parseFloat(card0.style.top)).toBeCloseTo(top0 + 100, 0))
    fireEvent.mouseUp(document.querySelector('.canvas-viewport')!)

    expect(parseFloat(card1.style.top)).toBeCloseTo(top1, 0) // 另一棵树没动
    expect(inner.style.transform).toContain('translate(0px, 0px)') // 画布没整体平移
    const saved = JSON.parse(localStorage.getItem('td:blockOffsets:fixture.md')!)
    expect(saved['0'].y).toBeCloseTo(100, 0)
    fireEvent.click(card0)
    expect(document.querySelector('.card-edit')).toBeNull() // 拖动后不误触编辑
  })

  it('从空白拖动：平移整个画布', async () => {
    render(<Canvas />)
    const vp = document.querySelector('.canvas-viewport') as HTMLElement
    const inner = document.querySelector('.canvas-inner') as HTMLElement
    fireEvent.mouseDown(vp, { clientX: 10, clientY: 10 })
    fireEvent.mouseMove(vp, { clientX: 10, clientY: 110 })
    await waitFor(() => expect(inner.style.transform).toContain('translate(0px, 100px)'))
  })

  it('滚轮默认上下平移；Ctrl+滚轮才缩放', async () => {
    render(<Canvas />)
    const vp = document.querySelector('.canvas-viewport') as HTMLElement
    const inner = document.querySelector('.canvas-inner') as HTMLElement

    fireEvent.wheel(vp, { deltaY: 100 })
    await waitFor(() => expect(inner.style.transform).toContain('translate(0px, -100px)'))

    fireEvent.wheel(vp, { deltaY: 100, ctrlKey: true })
    await waitFor(() => {
      const m = /scale\(([-\d.]+)\)/.exec(inner.style.transform)
      expect(m).toBeTruthy()
      const z = Number(m![1])
      // 一次滚轮 deltaY=100 缩放幅度要小（旧实现 0.88 一步太大）
      expect(z).toBeLessThan(1)
      expect(z).toBeGreaterThan(0.93)
    })
  })

  it('Ctrl+滚轮缩放围绕视野中心：缩放前后视口中心对应的画布内容不变', async () => {
    render(<Canvas />)
    const vp = document.querySelector('.canvas-viewport') as HTMLElement
    const inner = document.querySelector('.canvas-inner') as HTMLElement
    Object.defineProperty(vp, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(vp, 'clientHeight', { value: 600, configurable: true })
    // 先平移，确保视野中心不是画布原点
    fireEvent.wheel(vp, { deltaY: 100 })
    await waitFor(() => expect(inner.style.transform).toContain('translate(0px, -100px)'))
    const parse = () => {
      const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+)\)/.exec(inner.style.transform)!
      return { x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) }
    }
    const before = parse()
    const centerBefore = { x: (400 - before.x) / before.z, y: (300 - before.y) / before.z }
    fireEvent.wheel(vp, { deltaY: 100, ctrlKey: true })
    await waitFor(() => expect(parse().z).not.toBe(before.z))
    const after = parse()
    expect((400 - after.x) / after.z).toBeCloseTo(centerBefore.x, 5)
    expect((300 - after.y) / after.z).toBeCloseTo(centerBefore.y, 5)
  })

  it('可缩小到 10%（最小缩放幅度足够看全大树），继续滚不再变小', async () => {
    render(<Canvas />)
    const vp = document.querySelector('.canvas-viewport') as HTMLElement
    const inner = document.querySelector('.canvas-inner') as HTMLElement
    for (let i = 0; i < 20; i++) fireEvent.wheel(vp, { deltaY: 500, ctrlKey: true })
    await waitFor(() => expect(inner.style.transform).toContain('scale(0.1)'))
    fireEvent.wheel(vp, { deltaY: 500, ctrlKey: true })
    await waitFor(() => expect(inner.style.transform).toContain('scale(0.1)'))
  })

  it('右键空白画布：在点击位置新增根结点，镜头不跳', async () => {
    render(<Canvas />)
    const vp = document.querySelector('.canvas-viewport') as HTMLElement
    const before = useAppStore.getState().pr!.blocks.length

    fireEvent.contextMenu(vp, { clientX: 240, clientY: 180 })
    fireEvent.click(screen.getByText('＋ 新增根结点'))
    const input = screen.getByPlaceholderText(/输入根结点/)
    fireEvent.change(input, { target: { value: '新根问题' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => expect(useAppStore.getState().pr!.blocks.length).toBe(before + 1))
    const s = useAppStore.getState()
    expect(s.selectedId).toBeTruthy()
    expect(s.focusRequest).toBe(0)
    const offsets = JSON.parse(localStorage.getItem('td:blockOffsets:fixture.md')!)
    expect(Object.keys(offsets).length).toBeGreaterThan(0)
  })

  it('移动结点后镜头居中到移动后的位置', async () => {
    const sizeKey = '「新功能上线计划」||「方案 B」，已采用'
    localStorage.setItem('td:cardSizes:fixture.md', JSON.stringify({ [sizeKey]: { w: 240, h: 80 } }))
    render(<Canvas />)
    const vp = document.querySelector('.canvas-viewport') as HTMLElement
    Object.defineProperty(vp, 'clientWidth', { configurable: true, value: 800 })
    Object.defineProperty(vp, 'clientHeight', { configurable: true, value: 600 })

    const pr = useAppStore.getState().pr!
    const node = pr.blocks[0].nodes.find((n) => n.text.includes('「方案 B」'))!
    const target = pr.blocks[0].nodes.find((n) => n.text.includes('「方案 A」'))!
    act(() => useAppStore.getState().moveNodeTo(node.id, target.id, 'child'))

    await waitFor(() => {
      const selectedId = useAppStore.getState().selectedId!
      const card = document.querySelector(`[data-node-id="${selectedId}"]`) as HTMLElement
      const inner = document.querySelector('.canvas-inner') as HTMLElement
      const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(inner.style.transform)!
      expect(parseFloat(m[1])).toBeCloseTo(400 - (parseFloat(card.style.left) + 120), 0)
      expect(parseFloat(m[2])).toBeCloseTo(300 - (parseFloat(card.style.top) + 40), 0)
    })
  })
})
