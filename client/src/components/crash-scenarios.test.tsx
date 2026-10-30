// @vitest-environment jsdom
// 失效 id / 重复操作的崩溃防护回归
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'
import TopBar from './TopBar'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'
import { deleteSubtree } from '../lib/lineOps'

const md = '```shell\n「根」\n└─ 父\n   ├─ 子1\n   ├─ 子2\n   └─ 子3\n```\n'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true, hash: 'h' }) } as Response)))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'crash.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, addingTo: null, aiBusy: false,
    streamText: null, streamAction: null, checkDraft: null, treeDraft: null,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('失效 id 防护', () => {
  it('重复删除同一结点：第二次被 applyLines 捕获，不抛错', () => {
    const node = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text === '子3')!
    act(() => {
      useAppStore.getState().applyLines((l, p) => deleteSubtree(l, p, node.id).lines)
    })
    expect(() => {
      act(() => {
        useAppStore.getState().applyLines((l, p) => deleteSubtree(l, p, node.id).lines)
      })
    }).not.toThrow()
    expect(useAppStore.getState().error?.startsWith('op:')).toBe(true)
    expect(useAppStore.getState().pr!.blocks[0].nodes.some((n) => n.text === '子3')).toBe(false)
  })

  it('选中项悬空时 TopBar 不崩溃、归档按钮禁用', () => {
    act(() => { useAppStore.setState({ selectedId: '0:999' }) })
    expect(() => render(<TopBar />)).not.toThrow()
    expect((document.querySelector('.topbar .primary') as HTMLButtonElement).disabled).toBe(true)
  })

  it('检验草稿的目标被删除后采纳：只提示 stale，不抛错', () => {
    const child = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text === '子3')!
    act(() => {
      useAppStore.setState({ checkDraft: { filePath: 'crash.md', blockIndex: 0, blockRootText: '「根」', targetText: child.text, targetLine: child.lineIndex, text: '审查内容' } })
      useAppStore.getState().applyLines((l, p) => deleteSubtree(l, p, child.id).lines)
    })
    expect(() => act(() => useAppStore.getState().adoptCheck())).not.toThrow()
    expect(useAppStore.getState().error).toBe('ai:stale')
    expect(useAppStore.getState().checkDraft).toBeNull()
  })

  it('输入框锚点被删除后提交：静默取消，不抛错', () => {
    const child = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text === '子3')!
    act(() => {
      useAppStore.getState().setSelectedId(child.id)
      useAppStore.getState().beginAdd('child')
      useAppStore.getState().applyLines((l, p) => deleteSubtree(l, p, child.id).lines)
    })
    expect(() => act(() => useAppStore.getState().submitAdd('孤儿输入'))).not.toThrow()
    expect(useAppStore.getState().addingTo).toBeNull()
    expect(useAppStore.getState().lines.some((l) => l.includes('孤儿输入'))).toBe(false)
  })
})
