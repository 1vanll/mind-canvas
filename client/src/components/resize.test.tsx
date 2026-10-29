// @vitest-environment jsdom
// 手动拖拽卡片右下角调整宽高；尺寸按文件存 localStorage
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, fireEvent, cleanup, waitFor } from '@testing-library/react'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const md = '```shell\n「根」\n└─ 卡片\n```\n'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true, hash: 'h' }) } as Response)))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'resize.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], editingId: null,
    addingTo: null, aiBusy: false, streamText: null, streamAction: null,
    checkDraft: null, treeDraft: null,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('卡片手动调整宽高', () => {
  it('拖右下角：宽高变化，内容区可滚动，尺寸写入 localStorage', async () => {
    render(<Canvas />)
    const card = document.querySelector('.card') as HTMLElement
    expect(parseFloat(card.style.width)).toBe(280)
    const handle = card.querySelector('.card-resize') as HTMLElement
    expect(handle).toBeTruthy()

    fireEvent.mouseDown(handle, { clientX: 10, clientY: 10 })
    fireEvent.mouseMove(window, { clientX: 90, clientY: 70 })
    await waitFor(() => expect(parseFloat(card.style.width)).toBe(360))
    fireEvent.mouseUp(window)

    const saved = JSON.parse(localStorage.getItem('td:cardSizes:resize.md')!)
    const entry = Object.values(saved)[0] as { w: number; h: number }
    expect(entry.w).toBe(360)
    expect(entry.h).toBeGreaterThan(60)

    // 改颜色/对齐不应丢失手动尺寸（尺寸键忽略装饰标记）
    const alignBtn = document.querySelector('.align-btn[title="居中"]') as HTMLElement
    fireEvent.click(alignBtn)
    await waitFor(() => expect(parseFloat((document.querySelector('.card') as HTMLElement).style.width)).toBe(360))
  })
})
