// @vitest-environment jsdom
// 回归：删除当前选中的结点后，不能因为 selectedId 悬空而让整页崩溃
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'
import TopBar from './TopBar'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'
import { deleteSubtree } from '../lib/lineOps'

const md = '```shell\n「根」\n└─ 父\n   ├─ 子1\n   ├─ 子2\n   └─ 子3\n```\n'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true }) } as Response)))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'crash.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, addingTo: null, aiBusy: false,
    streamText: null, streamAction: null,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('删除选中结点', () => {
  it('依次删除 3 个子结点（含最后选中的那个）不崩溃，selectedId 自动清空', () => {
    const pr = useAppStore.getState().pr!
    const parent = pr.blocks[0].nodes.find((n) => n.text === '父')!
    const child3 = pr.blocks[0].nodes.find((n) => n.text === '子3')!
    useAppStore.getState().setSelectedId(child3.id)
    render(<Canvas />)
    render(<TopBar />)

    expect(() => {
      // 删前两个
      for (const text of ['子1', '子2']) {
        const cur = useAppStore.getState().pr!
        const node = cur.blocks[0].nodes.find((n) => n.text === text)!
        act(() => {
          useAppStore.getState().applyLines((l, p) => deleteSubtree(l, p, node.id).lines, { autosave: false })
        })
      }
      // 重新选中当前的子3（模拟右键它），再删除
      const cur = useAppStore.getState().pr!
      const current3 = cur.blocks[0].nodes.find((n) => n.text === '子3')!
      act(() => { useAppStore.getState().setSelectedId(current3.id) })
      act(() => {
        useAppStore.getState().applyLines((l, p) => deleteSubtree(l, p, current3.id).lines, { autosave: false })
      })
    }).not.toThrow()

    const s = useAppStore.getState()
    expect(s.pr!.blocks[0].nodes.some((n) => n.text === '子3')).toBe(false)
    expect(s.selectedId).toBeNull()
    expect(() => render(<TopBar />)).not.toThrow()
    expect(parent.children.length).toBe(3) // 原 pr 快照不变
  })
})
