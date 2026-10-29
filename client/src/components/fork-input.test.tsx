// @vitest-environment jsdom
// 分叉输入：可关闭、Shift+Enter 多行
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import Card from './Card'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const md = '```shell\n「根」\n└─ 卡片\n```\n'
const POS = { id: 'p', x: 0, y: 0, w: 280, h: 70 }

function jsonRes(obj: unknown) { return { status: 200, ok: true, json: async () => obj } as Response }

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ ok: true, hash: 'h' })))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'fork.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], editingId: null,
    addingTo: null, aiBusy: false, streamText: null, streamAction: null,
    checkDraft: null, treeDraft: null,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function cardNode() {
  return useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text === '卡片')!
}

describe('创建分叉输入框', () => {
  it('点击外部可关闭', () => {
    render(<Card node={cardNode()} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '+' }))
    fireEvent.click(screen.getByText('✍ 自己写一行'))
    expect(screen.getByPlaceholderText(/按你的体例/)).toBeTruthy()

    fireEvent.mouseDown(document.body)
    expect(screen.queryByPlaceholderText(/按你的体例/)).toBeNull()
  })

  it('多行输入：首行进主行，其余行成为续行', async () => {
    render(<Card node={cardNode()} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '+' }))
    fireEvent.click(screen.getByText('✍ 自己写一行'))
    const input = screen.getByPlaceholderText(/按你的体例/)
    fireEvent.change(input, { target: { value: '第一行\n第二行' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => {
      const created = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text === '第一行')!
      expect(created).toBeTruthy()
      expect(created.contLines.length).toBe(1)
      expect(useAppStore.getState().lines[created.contLines[0]]).toContain('第二行')
    })
  })

  it('Shift+Enter 不提交（保留给换行）', () => {
    render(<Card node={cardNode()} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '+' }))
    fireEvent.click(screen.getByText('✍ 自己写一行'))
    const input = screen.getByPlaceholderText(/按你的体例/)
    fireEvent.change(input, { target: { value: '第一行' } })
    const before = useAppStore.getState().lines.length
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    expect(useAppStore.getState().lines.length).toBe(before)
  })
})
