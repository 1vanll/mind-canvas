// @vitest-environment jsdom
// 压力测试：随机编辑序列下，不出现「失效 id / 结构损坏 / 渲染崩溃」
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'
import Canvas from './components/Canvas'
import TopBar from './components/TopBar'
import { useAppStore } from './store'
import { parseMd, getNode } from './lib/tree'
import { layoutGraph, estimateSize } from './lib/layout'
import raw from './lib/fixtures/sample.md?raw'
import {
  insertChild, insertSibling, deleteSubtree, updateNodeText,
  toggleControllable, moveNode, absorbSiblings, splitNodeToNewBlock,
} from './lib/lineOps'

function makeRng(seed: number) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

function checkIntegrity() {
  const st = useAppStore.getState()
  const pr = st.pr
  expect(pr).toBeTruthy()
  if (!pr) return
  expect(st.lines).toEqual(pr.lines)
  if (st.selectedId) expect(getNode(pr, st.selectedId)).toBeTruthy()
  if (st.addingTo) expect(getNode(pr, st.addingTo.anchorId)).toBeTruthy()

  for (const b of pr.blocks) {
    const ids = new Set<string>()
    for (const n of b.nodes) {
      expect(ids.has(n.id)).toBe(false)
      ids.add(n.id)
      if (n.parent) {
        const p = getNode(pr, n.parent)
        expect(p).toBeTruthy()
        expect(p!.children).toContain(n.id)
      }
    }
    // 从 roots 可达全部结点（无孤儿/环）
    const seen = new Set<string>()
    const dfs = (id: string) => {
      if (seen.has(id)) return
      seen.add(id)
      const n = getNode(pr, id)
      if (n) n.children.forEach(dfs)
    }
    b.roots.forEach(dfs)
    expect(seen.size).toBe(b.nodes.length)

    const items = b.nodes.map((n) => ({ id: n.id, ...estimateSize(n) }))
    const edges = b.nodes.flatMap((n) => n.children.map((c) => ({ from: n.id, to: c })))
    expect(() => layoutGraph(items, edges, 'TB', 'leaf')).not.toThrow()
    expect(() => layoutGraph(items, edges, 'TB', 'center')).not.toThrow()
  }
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true, hash: 'h' }) } as Response)))
  const pr = parseMd(raw)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'stress.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, addingTo: null, aiBusy: false,
    streamText: null, streamAction: null, checkDraft: null, treeDraft: null,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('随机编辑压力测试', () => {
  it('300 次随机操作后：选中项有效、树结构完整、布局不抛错、页面不崩', () => {
    render(<div><Canvas /><TopBar /></div>)
    const rnd = makeRng(20261028)

    for (let i = 0; i < 300; i++) {
      const st = useAppStore.getState()
      const pr = st.pr!
      const nodes = pr.blocks.flatMap((b) => b.nodes)
      if (nodes.length === 0) {
        // 全删空：恢复初始树继续
        const fresh = parseMd(raw)
        act(() => useAppStore.setState({ pr: fresh, lines: fresh.lines, selectedId: null }))
        continue
      }
      const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)]
      const node = pick(nodes)
      const op = Math.floor(rnd() * 12)

      try {
        act(() => {
          switch (op) {
            case 0:
              if (nodes.length < 60) useAppStore.getState().applyLines((l, p) => insertChild(l, p, node.id, `压子${i}`))
              break
            case 1:
              if (nodes.length < 60) useAppStore.getState().applyLines((l, p) => insertSibling(l, p, node.id, `压兄${i}`))
              break
            case 2:
              useAppStore.getState().applyLines((l, p) => deleteSubtree(l, p, node.id).lines)
              break
            case 3:
              useAppStore.getState().applyLines((l, p) => updateNodeText(l, p, node.id, `改写${i}`))
              break
            case 4:
              useAppStore.getState().applyLines((l, p) => toggleControllable(l, p, node.id))
              break
            case 5:
              useAppStore.getState().toggleTodoNode(node.id)
              break
            case 6: {
              const target = rnd() < 0.2 ? null : pick(nodes.filter((n) => n.id !== node.id))
              useAppStore.getState().moveNodeTo(node.id, target?.id ?? null, rnd() < 0.5 ? 'left' : 'right')
              break
            }
            case 7:
              useAppStore.getState().absorbSiblingsOf(node.id)
              break
            case 8:
              useAppStore.getState().splitNodeToNewTree(node.id)
              break
            case 9: {
              const otherBlocks = pr.blocks.filter((b) => b.blockIndex !== node.blockIndex)
              if (otherBlocks.length) {
                const tb = pick(otherBlocks)
                const target = pick(tb.nodes)
                useAppStore.getState().mergeNodeTo(node.id, target.id, rnd() < 0.5 ? 'left' : 'right')
              }
              break
            }
            case 10:
              useAppStore.getState().setSelectedId(node.id)
              break
            default:
              if (rnd() < 0.5) useAppStore.getState().setAlign('center')
              else useAppStore.getState().setDir('LR')
          }
        })
      } finally {
        checkIntegrity()
      }
    }
  }, 60000)
})
