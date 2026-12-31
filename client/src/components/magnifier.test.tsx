// @vitest-environment jsdom
// 放大镜：顶部开关 + 画布悬停时的局部放大镜片
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import Canvas from './Canvas'
import TopBar from './TopBar'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const md = '```shell\n「根」\n└─ 卡片内容\n```\n'

function setup(magnifier: boolean, magnifierScale = 2) {
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'mag.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', magnifier, magnifierScale,
    collapsed: new Set<string>(), collapsedSides: {},
    error: null, selectedId: null, selectedIds: [], editingId: null,
    addingTo: null, aiBusy: false, streamText: null, streamAction: null,
    checkDraft: null, treeDraft: null, regenTarget: null,
    promptHistory: [], showPrompts: false, showCandidates: false, undoStack: [],
  } as never)
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true }) } as Response)))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('顶部放大镜开关', () => {
  it('点击顶部「放大镜」按钮切换开关并高亮，再点关闭', () => {
    setup(false)
    render(<TopBar />)
    const btn = () => screen.getByRole('button', { name: /放大镜/ })
    expect(btn().textContent).toContain('🔍 放大镜')
    expect(btn().getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(btn())
    expect(useAppStore.getState().magnifier).toBe(true)
    expect(btn().getAttribute('aria-pressed')).toBe('true')
    expect(btn().className).toContain('primary')

    fireEvent.click(btn())
    expect(useAppStore.getState().magnifier).toBe(false)
  })

  it('未打开文件时禁用', () => {
    setup(false)
    useAppStore.setState({ filePath: null } as never)
    render(<TopBar />)
    expect((screen.getByRole('button', { name: /放大镜/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('开启后出现放大倍数下拉（2×–5×），切换即写入 store；关闭时下拉隐藏', () => {
    setup(false)
    render(<TopBar />)
    expect(screen.queryByLabelText('放大倍数')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /放大镜/ }))
    const sel = screen.getByLabelText('放大倍数') as HTMLSelectElement
    expect(sel.value).toBe('2')
    expect([...sel.options].map((o) => o.textContent)).toEqual(['2×', '3×', '4×', '5×'])

    fireEvent.change(sel, { target: { value: '5' } })
    expect(useAppStore.getState().magnifierScale).toBe(5)

    fireEvent.click(screen.getByRole('button', { name: /放大镜/ }))
    expect(screen.queryByLabelText('放大倍数')).toBeNull()
  })

  it('倍率范围钳制在 1–5（最高 5 倍）', () => {
    setup(true)
    act(() => useAppStore.getState().setMagnifierScale(9))
    expect(useAppStore.getState().magnifierScale).toBe(5)
    act(() => useAppStore.getState().setMagnifierScale(0))
    expect(useAppStore.getState().magnifierScale).toBe(1)
  })
})

describe('画布放大镜片', () => {
  it('未开启时不渲染镜片元素', () => {
    setup(false)
    const { container } = render(<Canvas />)
    expect(container.querySelector('.magnifier')).toBeNull()
  })

  it('开启后克隆画布到镜片舞台；鼠标移动时镜片跟随并对指针处 2× 放大；移出画布隐藏', () => {
    setup(true)
    const { container } = render(<Canvas />)
    const lens = container.querySelector('.magnifier') as HTMLElement
    expect(lens).toBeTruthy()
    const clone = container.querySelector('.magnifier-stage .canvas-inner') as HTMLElement
    expect(clone).toBeTruthy()
    // 克隆快照与画布内容一致（同样的卡片）
    const original = container.querySelector('.canvas-viewport > .canvas-inner') as HTMLElement
    expect(clone.querySelectorAll('.card').length).toBe(original.querySelectorAll('.card').length)
    expect(clone.querySelectorAll('.card').length).toBeGreaterThan(0)

    const vp = container.querySelector('.canvas-viewport') as HTMLElement
    fireEvent.mouseMove(vp, { clientX: 500, clientY: 300 })
    expect(lens.style.display).toBe('block')
    // 镜片直径 220：左上角 = 鼠标 - 半径
    expect(lens.style.left).toBe('390px')
    expect(lens.style.top).toBe('190px')
    // 克隆沿用当前画布平移/缩放；舞台把鼠标位置放到镜片中心并按 2 倍放大
    expect(clone.style.transform).toBe(original.style.transform)
    const stage = container.querySelector('.magnifier-stage') as HTMLElement
    expect(stage.style.transform).toBe('translate(110px, 110px) scale(2) translate(-500px, -300px)')

    fireEvent.mouseMove(vp, { clientX: 600, clientY: 400 })
    expect(stage.style.transform).toBe('translate(110px, 110px) scale(2) translate(-600px, -400px)')
    expect(lens.style.left).toBe('490px')

    // 贴窗口边缘时镜片保持在窗口内（取景中心仍是鼠标位置）
    fireEvent.mouseMove(vp, { clientX: 30, clientY: 20 })
    expect(lens.style.left).toBe('0px')
    expect(lens.style.top).toBe('0px')
    expect(stage.style.transform).toBe('translate(110px, 110px) scale(2) translate(-30px, -20px)')

    fireEvent.mouseLeave(vp)
    expect(lens.style.display).toBe('none')
  })

  it('切换放大倍数后立即按最后鼠标位置重算取景（无需再动鼠标）', () => {
    setup(true, 2)
    const { container } = render(<Canvas />)
    const vp = container.querySelector('.canvas-viewport') as HTMLElement
    const stage = container.querySelector('.magnifier-stage') as HTMLElement
    fireEvent.mouseMove(vp, { clientX: 500, clientY: 300 })
    expect(stage.style.transform).toBe('translate(110px, 110px) scale(2) translate(-500px, -300px)')

    act(() => useAppStore.getState().setMagnifierScale(5))
    expect(stage.style.transform).toBe('translate(110px, 110px) scale(5) translate(-500px, -300px)')

    // 移出画布后改倍率不应把镜片重新显示出来
    fireEvent.mouseLeave(vp)
    act(() => useAppStore.getState().setMagnifierScale(3))
    expect((container.querySelector('.magnifier') as HTMLElement).style.display).toBe('none')
  })

  it('初始倍率取自 store（如 4× 开启）', () => {
    setup(true, 4)
    const { container } = render(<Canvas />)
    const vp = container.querySelector('.canvas-viewport') as HTMLElement
    fireEvent.mouseMove(vp, { clientX: 400, clientY: 300 })
    expect((container.querySelector('.magnifier-stage') as HTMLElement).style.transform).toBe(
      'translate(110px, 110px) scale(4) translate(-400px, -300px)',
    )
  })
})
