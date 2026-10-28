// @vitest-environment jsdom
// AI 推理主动提问入口：+ → 进一步推理 → 填写方向 → 请求体带 userPrompt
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

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => sse([frame('done', { ok: true, candidates: ['候选'] })])))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'r.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], editingId: null,
    addingTo: null, aiBusy: false, streamText: null, streamAction: null,
    checkDraft: null, treeDraft: null,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('AI 推理主动提问', () => {
  it('推理前可填写针对性问题，请求体包含 userPrompt', async () => {
    const node = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text === '卡片')!
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: '+' }))
    fireEvent.click(screen.getByText('✚ AI · 进一步推理'))
    expect(screen.getByText('AI 进一步推理')).toBeTruthy()

    const input = screen.getByPlaceholderText(/你想让 AI 往哪个方向推理/)
    fireEvent.change(input, { target: { value: '重点看成本端' } })
    fireEvent.click(screen.getByText('开始推理'))

    await waitFor(() => {
      const body = JSON.parse((fetch as any).mock.calls[0][1].body)
      expect(body.action).toBe('reason')
      expect(body.userPrompt).toBe('重点看成本端')
    })
  })
})
