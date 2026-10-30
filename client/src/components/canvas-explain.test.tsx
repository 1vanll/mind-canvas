// @vitest-environment jsdom
// CR 修复回归：^ 向上分叉入口必须真实指针可达（hover 离开卡片后仍有宽限），
// 且点徽标不能被画布拖动吞掉。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const md = '```shell\n「根」\n└─ 子卡片\n```\n'
const frame = (event: string, obj: unknown) => `event: ${event}\ndata: ${JSON.stringify(obj)}\n\n`
function sse(frames: string[]): Response {
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(c) { frames.forEach((f) => c.enqueue(enc.encode(f))); c.close() },
  })
  return { status: 200, ok: true, body } as Response
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => sse([frame('done', { ok: true, premise: '中间层' })])))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'c.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', collapsed: new Set<string>(), error: null,
    selectedId: null, selectedIds: [], editingId: null, focusRequest: 0,
    aiBusy: false, streamText: null, streamAction: null, regenTarget: null, promptHistory: [],
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function hoverRootThenLeave() {
  const root = document.querySelector('.card[data-node-id^="0:"]') as HTMLElement
  fireEvent.mouseEnter(root)
  // 鼠标从卡片移向边中点徽标：Card 的 mouseleave 先触发
  fireEvent.mouseLeave(root)
}

describe('^ 向上分叉入口可达性', () => {
  it('hover 卡片后离开，宽限期内徽标仍在且可点击打开弹框', async () => {
    render(<Canvas />)
    hoverRootThenLeave()
    const badge = document.querySelector('.edge-upfork-badge') as Element
    expect(badge).toBeTruthy()
    fireEvent.click(badge)
    expect(screen.getByText('AI 解释：向上分叉')).toBeTruthy()
  })

  it('徽标上按下+微移+抬起+点击，不被画布拖动吞掉', async () => {
    render(<Canvas />)
    hoverRootThenLeave()
    const badge = document.querySelector('.edge-upfork-badge') as Element
    fireEvent.mouseDown(badge, { button: 0, clientX: 100, clientY: 100 })
    const viewport = document.querySelector('.canvas-viewport') as Element
    fireEvent.mouseMove(viewport, { clientX: 112, clientY: 100 })
    fireEvent.mouseUp(viewport, { clientX: 112, clientY: 100 })
    fireEvent.click(badge)
    expect(screen.getByText('AI 解释：向上分叉')).toBeTruthy()
  })

  it('提交后请求体为 explain-up', async () => {
    render(<Canvas />)
    hoverRootThenLeave()
    fireEvent.click(document.querySelector('.edge-upfork-badge') as Element)
    fireEvent.click(screen.getByText('补中间层'))
    await waitFor(() => {
      const body = JSON.parse((fetch as any).mock.calls[0][1].body)
      expect(body.action).toBe('explain-up')
      expect(body.parentText).toContain('「根」')
      expect(body.childText).toContain('子卡片')
    })
  })
})
