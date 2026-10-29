// @vitest-environment jsdom
// AI 星号只在编号左侧显示，不进入正文
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import Card from './Card'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const md = '```shell\n「根」\n└─ AI生成的内容 ✦\n```\n'
const POS = { id: 'p', x: 0, y: 0, w: 280, h: 63 }

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true }) } as Response)))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'star.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], editingId: null,
    addingTo: null, aiBusy: false, streamText: null, streamAction: null,
    checkDraft: null, treeDraft: null,
  })
})
afterEach(cleanup)

describe('AI 星号位置', () => {
  it('✦ 只出现在编号旁，不在正文里', () => {
    const node = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text.includes('AI生成'))!
    const { container } = render(<Card node={node} pos={POS} label="L1-a" collapsed={false} descendantCount={0} onToggle={() => {}} />)
    expect(container.querySelector('.card-label')!.textContent).toContain('✦')
    expect(container.querySelector('.card-label')!.textContent).toContain('L1-a')
    expect(container.querySelector('.card-text')!.textContent).not.toContain('✦')
  })
})
