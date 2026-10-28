// @vitest-environment jsdom
// 编辑卡片：再次双击退出；点空白画布退出；编辑框高度跟卡片一致
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, fireEvent, cleanup } from '@testing-library/react'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const md = '```shell\n「根」\n└─ 卡片内容\n```\n'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true, hash: 'h' }) } as Response)))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'edit.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], editingId: null,
    addingTo: null, aiBusy: false, streamText: null, streamAction: null,
    checkDraft: null, treeDraft: null,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function editor() { return document.querySelector('.card-edit') as HTMLTextAreaElement | null }

describe('卡片编辑交互', () => {
  it('点击进入编辑；再次双击退出；编辑框高度不小于卡片可用高度', () => {
    render(<Canvas />)
    const text = document.querySelector('.card-text') as HTMLElement
    fireEvent.doubleClick(text)
    const ta = editor()!
    expect(ta).toBeTruthy()
    expect(parseFloat(ta.style.minHeight)).toBeGreaterThanOrEqual(54)

    fireEvent.doubleClick(ta)
    expect(editor()).toBeNull()
    expect(useAppStore.getState().editingId).toBeNull()
  })

  it('点击旁边空白画布退出编辑', () => {
    render(<Canvas />)
    fireEvent.doubleClick(document.querySelector('.card-text') as HTMLElement)
    expect(editor()).toBeTruthy()
    fireEvent.mouseDown(document.querySelector('.canvas-viewport')!, { clientX: 900, clientY: 700 })
    expect(editor()).toBeNull()
    expect(useAppStore.getState().editingId).toBeNull()
  })

  it('编辑时滚轮滚动卡片内容，不平移画布', () => {
    render(<Canvas />)
    fireEvent.doubleClick(document.querySelector('.card-text') as HTMLElement)
    const ta = editor()!
    const inner = document.querySelector('.canvas-inner') as HTMLElement
    const before = inner.style.transform
    fireEvent.wheel(ta, { deltaY: 120 })
    expect(inner.style.transform).toBe(before) // 画布没有平移
  })
})
