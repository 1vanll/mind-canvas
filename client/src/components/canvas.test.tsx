// @vitest-environment jsdom
// 画布冒烟：fixture 树渲染出卡片、候选卡有标记 class、折叠后子树隐藏
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'
import raw from '../lib/fixtures/sample.md?raw'

afterEach(cleanup)

beforeEach(() => {
  localStorage.clear()
  const pr = parseMd(raw)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'fixture.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', collapsed: new Set<string>(), error: null,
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
    await waitFor(() => expect(inner.style.transform).toContain('scale(0.88'))
  })
})
