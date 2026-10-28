// @vitest-environment jsdom
// 右键卡片 → 调整位置：编号列表、同层排序、移到上一层作为根
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import Card from './Card'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'
import raw from '../lib/fixtures/sample.md?raw'

const POS = { id: 'p', x: 0, y: 0, w: 230, h: 60 }

function jsonRes(obj: unknown) { return { status: 200, ok: true, json: async () => obj } as Response }

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ ok: true, hash: 'h2' })))
  const pr = parseMd(raw)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'fixture.md', hash: 'h1', dirty: false,
    view: 'canvas', dir: 'TB', collapsed: new Set<string>(), error: null,
    selectedId: null, addingTo: null, focusRequest: 0, lastFile: null, aiBusy: false,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function nodeOf(part: string) {
  const pr = useAppStore.getState().pr!
  for (const b of pr.blocks) {
    const n = b.nodes.find((x) => x.text.includes(part))
    if (n) return n
  }
  throw new Error('not found ' + part)
}

describe('右键调整位置', () => {
  it('同层排序：选 L1-a 移到它左边，顺序改变', () => {
    const node = nodeOf('「方案 B」')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    const card = document.querySelector(`[data-node-id="${node.id}"]`)!
    fireEvent.contextMenu(card, { clientX: 100, clientY: 100 })
    fireEvent.click(screen.getByText('↕ 调整位置…'))

    expect(screen.getByText('调整位置')).toBeTruthy()
    expect(screen.getByText('L1-a')).toBeTruthy() // 方案 A
    fireEvent.click(screen.getByText('L1-a'))
    fireEvent.click(screen.getByText('移动'))

    const pr2 = useAppStore.getState().pr!
    const root = pr2.blocks[0].nodes.find((n) => n.text.includes('「新功能上线计划」'))!
    const first = pr2.blocks[0].nodes.find((n) => n.id === root.children[0])!
    expect(first.text).toContain('「方案 B」')
  })

  it('移到上一层：作为根追加到末尾', () => {
    const node = nodeOf('2）意识到，没有认识到要做的事')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.contextMenu(document.querySelector(`[data-node-id="${node.id}"]`)!, { clientX: 80, clientY: 80 })
    fireEvent.click(screen.getByText('↕ 调整位置…'))
    fireEvent.click(screen.getByText('移到上一层'))
    fireEvent.click(screen.getByText('作为根结点追加到本块末尾'))
    fireEvent.click(screen.getByText('移动'))

    const pr2 = useAppStore.getState().pr!
    const roots = pr2.blocks[0].roots
    const lastRoot = pr2.blocks[0].nodes.find((n) => n.id === roots[roots.length - 1])!
    expect(lastRoot.text).toContain('2）意识到')
    expect(lastRoot.depth).toBe(-1)
  })
})
