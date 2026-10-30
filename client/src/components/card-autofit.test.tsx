// @vitest-environment jsdom
// 卡片自动容纳内容：未手动调整尺寸时高度随内容自然增长，并回传实测高度给画布布局
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'
import Card from './Card'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const md = '```shell\n「根」\n└─ 卡片\n```\n'
const POS = { id: 'p', x: 0, y: 0, w: 280, h: 70 }
const originalOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')

function jsonRes(obj: unknown) { return { status: 200, ok: true, json: async () => obj } as Response }

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ ok: true, hash: 'h' })))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'auto.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], editingId: null,
    addingTo: null, aiBusy: false, streamText: null, streamAction: null,
    checkDraft: null, treeDraft: null,
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  if (originalOffsetHeight) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', originalOffsetHeight)
  else delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight
})

function cardNode() {
  return useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text === '卡片')!
}

describe('卡片自动容纳内容', () => {
  it('自动模式：高度交给内容，并把实测高度上报给布局', () => {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get() { return this.classList?.contains('card') ? 137 : 0 },
    })
    const onAutoSize = vi.fn()
    render(
      <Card
        node={cardNode()}
        pos={POS}
        collapsed={false}
        descendantCount={0}
        onToggle={() => {}}
        autoFit
        onAutoSize={onAutoSize}
      />,
    )

    const card = document.querySelector('.card') as HTMLElement
    expect(card.className).toContain('card-auto')
    expect(card.style.height).toBe('auto')
    expect(onAutoSize).toHaveBeenCalledWith(137)
  })

  it('手动尺寸模式：保持固定高度，不自动改写', () => {
    const onAutoSize = vi.fn()
    render(
      <Card
        node={cardNode()}
        pos={POS}
        collapsed={false}
        descendantCount={0}
        onToggle={() => {}}
        autoFit={false}
        onAutoSize={onAutoSize}
      />,
    )

    const card = document.querySelector('.card') as HTMLElement
    expect(card.className).not.toContain('card-auto')
    expect(card.style.height).toBe('70px')
    expect(onAutoSize).not.toHaveBeenCalled()
  })

  it('新增的空白子卡默认高度是普通卡片的 2 倍（108px）', () => {
    const parent = cardNode()
    act(() => useAppStore.getState().addBlankChild(parent.id))
    const parent2 = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.id === parent.id)!
    const blank = useAppStore.getState().pr!.blocks[0].nodes.find(
      (n) => n.id === parent2.children[parent2.children.length - 1],
    )!

    render(<Card node={blank} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} autoFit />)

    const card = document.querySelector('.card') as HTMLElement
    expect(card.style.minHeight).toBe('108px')
  })
})
