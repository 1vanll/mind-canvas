// @vitest-environment jsdom
// 卡片附注 UI：气泡按钮 → 面板 → 编辑/删除
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import Card from './Card'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const md = '```shell\n「根」\n└─ 卡片\n   ⚠ 附注内容\n```\n'
const POS = { id: 'p', x: 0, y: 0, w: 230, h: 60 }

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true, hash: 'h' }) } as Response)))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'a.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], addingTo: null, aiBusy: false,
    streamText: null, streamAction: null, checkDraft: null, treeDraft: null,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function cardNode() {
  return useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text === '卡片')!
}

describe('卡片附注 UI', () => {
  it('气泡显示数量；打开后可编辑、删除', () => {
    const { rerender } = render(<Card node={cardNode()} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    const bubble = document.querySelector('.annotation-bubble') as HTMLElement
    expect(bubble.textContent).toContain('1')

    fireEvent.click(bubble)
    expect(screen.getByText('卡片附注（1）')).toBeTruthy()
    expect(screen.getByText('附注内容')).toBeTruthy()

    fireEvent.click(screen.getByText('编辑'))
    const ta = document.querySelector('.annotation-edit') as HTMLTextAreaElement
    fireEvent.change(ta, { target: { value: '改后的附注' } })
    fireEvent.click(screen.getByText('保存'))
    expect(cardNode().annotations.map((a) => a.text)).toEqual(['改后的附注'])

    fireEvent.click(screen.getByText('删除'))
    expect(cardNode().annotations.length).toBe(0)
    rerender(<Card node={cardNode()} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    expect(document.querySelector('.annotation-bubble')).toBeNull()
  })

  it('长附注按分号分段显示', () => {
    const pr = parseMd('```shell\n「根」\n└─ 卡片\n   ⚠ 第一段；第二段；第三段\n```\n')
    useAppStore.setState({ pr, lines: pr.lines, filePath: 'a.md' })
    render(<Card node={cardNode()} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.click(document.querySelector('.annotation-bubble')!)
    expect(document.querySelectorAll('.annotation-para').length).toBe(3)
  })
})
