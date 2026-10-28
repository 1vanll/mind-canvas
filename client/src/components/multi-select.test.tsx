// @vitest-environment jsdom
// 多选删除：Ctrl/⌘+点击选多个结点，右键一次删除（选中父与子只删一次）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'
import raw from '../lib/fixtures/sample.md?raw'

function jsonRes(obj: unknown) { return { status: 200, ok: true, json: async () => obj } as Response }

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ ok: true, hash: 'h' })))
  const pr = parseMd(raw)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'multi.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], addingTo: null, aiBusy: false,
    streamText: null, streamAction: null, checkDraft: null, treeDraft: null,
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

describe('多选删除', () => {
  it('Ctrl+点击选中 2 个结点 → 右键多选删除 → 两棵子树都消失', () => {
    render(<Canvas />)
    const a = nodeOf('1）没有意识到的事')
    const b = nodeOf('「有明确的判断」做不做')
    const elA = document.querySelector(`[data-node-id="${a.id}"] .card-text`) as HTMLElement
    const elB = document.querySelector(`[data-node-id="${b.id}"] .card-text`) as HTMLElement

    fireEvent.click(elA, { ctrlKey: true })
    fireEvent.click(elB, { ctrlKey: true })
    expect(useAppStore.getState().selectedIds.length).toBe(2)
    expect(document.querySelector(`[data-node-id="${a.id}"]`)!.className).toContain('card-selected')
    expect(document.querySelector(`[data-node-id="${b.id}"]`)!.className).toContain('card-selected')
    expect(document.querySelector('.card-edit')).toBeNull() // 多选不进入编辑

    fireEvent.contextMenu(document.querySelector(`[data-node-id="${b.id}"]`)!, { clientX: 80, clientY: 80 })
    fireEvent.click(screen.getByText(/删除选中的 2 个结点/))
    fireEvent.click(screen.getByText('确认删除'))

    const s = useAppStore.getState()
    expect(s.pr!.blocks[0].nodes.some((n) => n.text.includes('1）没有意识到'))).toBe(false)
    expect(s.pr!.blocks[0].nodes.some((n) => n.text.includes('「有明确的判断」'))).toBe(false)
    expect(s.selectedIds).toEqual([])
  })

  it('同时选中父与子：按父删一次，不重复', () => {
    render(<Canvas />)
    const parent = nodeOf('2）意识到，没有认识到要做的事')
    const child = nodeOf('检查清单')
    fireEvent.click(document.querySelector(`[data-node-id="${parent.id}"] .card-text`)!, { ctrlKey: true })
    fireEvent.click(document.querySelector(`[data-node-id="${child.id}"] .card-text`)!, { ctrlKey: true })
    fireEvent.contextMenu(document.querySelector(`[data-node-id="${parent.id}"]`)!, { clientX: 80, clientY: 80 })
    fireEvent.click(screen.getByText(/删除选中的 2 个结点/))
    fireEvent.click(screen.getByText('确认删除'))

    const s = useAppStore.getState()
    expect(s.pr!.blocks[0].nodes.some((n) => n.text.includes('2）意识到'))).toBe(false)
    expect(s.pr!.blocks[0].nodes.some((n) => n.text.includes('检查清单'))).toBe(false)
  })
})
