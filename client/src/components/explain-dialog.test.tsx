// @vitest-environment jsdom
// AI解释·向下分叉入口：卡片底边 ⌄ → 可空提问 → 请求体 action=explain-down
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import Card from './Card'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const md = '```shell\n「根」\n└─ 卡片\n```\n'
const POS = { id: 'p', x: 0, y: 0, w: 230, h: 60 }

const frame = (event: string, obj: unknown) => `event: ${event}\ndata: ${JSON.stringify(obj)}\n\n`
function sse(frames: string[]): Response {
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(c) { frames.forEach((f) => c.enqueue(enc.encode(f))); c.close() },
  })
  return { status: 200, ok: true, body } as Response
}

function renderCard() {
  const node = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text === '卡片')!
  render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
  return node
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => sse([frame('done', { ok: true, candidates: ['分支甲'] })])))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'e.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], editingId: null,
    addingTo: null, aiBusy: false, streamText: null, streamAction: null,
    checkDraft: null, treeDraft: null, regenTarget: null, promptHistory: [],
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('AI解释·向下分叉入口', () => {
  it('卡片渲染 ⌄ 按钮，点击弹出提问框', () => {
    renderCard()
    fireEvent.click(screen.getByTitle(/向下分叉/))
    expect(screen.getByText('AI 解释：向下分叉')).toBeTruthy()
    expect(screen.getByPlaceholderText(/哪个方向铺开/)).toBeTruthy()
  })

  it('空提问提交 → action=explain-down 且不带 userPrompt', async () => {
    renderCard()
    fireEvent.click(screen.getByTitle(/向下分叉/))
    fireEvent.click(screen.getByText('生成分支'))
    await waitFor(() => {
      const body = JSON.parse((fetch as any).mock.calls[0][1].body)
      expect(body.action).toBe('explain-down')
      expect(body.userPrompt).toBeUndefined()
      expect(body.targetText).toContain('卡片')
    })
  })

  it('填写提问 → userPrompt 进请求体', async () => {
    renderCard()
    fireEvent.click(screen.getByTitle(/向下分叉/))
    fireEvent.change(screen.getByPlaceholderText(/哪个方向铺开/), { target: { value: '先讲物理层' } })
    fireEvent.click(screen.getByText('生成分支'))
    await waitFor(() => {
      const body = JSON.parse((fetch as any).mock.calls[0][1].body)
      expect(body.userPrompt).toBe('先讲物理层')
    })
  })
})

describe('↻ 重新生成徽标', () => {
  it('regenTarget 匹配当前卡片时渲染 ↻；点击弹附注框，提交调 aiExplainRegen', async () => {
    const node = renderCard()
    useAppStore.setState({
      regenTarget: { filePath: 'e.md', blockIndex: 0, rootText: '「根」', key: '卡片', parentText: '「根」', childText: '卡片', hintLine: node.lineIndex },
    })
    // 重新渲染让订阅生效
    cleanup()
    renderCard()
    fireEvent.click(screen.getByTitle(/重新生成这个中间结点/))
    expect(screen.getByText(/上一版哪里不对/)).toBeTruthy()
    const input = screen.getByPlaceholderText(/从物理距离讲起/)
    fireEvent.change(input, { target: { value: '太抽象' } })
    fireEvent.click(screen.getByText('↻ 重新生成'))
    await waitFor(() => {
      const body = JSON.parse((fetch as any).mock.calls[0][1].body)
      expect(body.action).toBe('explain-up')
      expect(body.prevText).toContain('卡片')
      expect(body.note).toBe('太抽象')
    })
  })

  it('regenTarget 指向别的文件 → 不渲染 ↻', () => {
    renderCard()
    useAppStore.setState({
      regenTarget: { filePath: 'other.md', blockIndex: 0, rootText: '「根」', key: '卡片', parentText: '「根」', childText: '卡片', hintLine: 1 },
    })
    cleanup()
    renderCard()
    expect(screen.queryByTitle(/重新生成这个中间结点/)).toBeNull()
  })
})
