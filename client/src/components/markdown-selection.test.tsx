// @vitest-environment jsdom
// Markdown 视图：右键选中 → 转化为另一棵树（保留原文）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import MarkdownView from './MarkdownView'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'
import raw from '../lib/fixtures/sample.md?raw'

function jsonRes(obj: unknown) {
  return { status: 200, ok: true, json: async () => obj } as Response
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ ok: true, hash: 'h2' })))
  const pr = parseMd(raw)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'fixture.md', hash: 'h1', dirty: false,
    view: 'markdown', dir: 'TB', collapsed: new Set<string>(), error: null,
    selectedId: null, addingTo: null, focusRequest: 0, lastFile: null,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Markdown 视图右键转树', () => {
  it('选中内容 → 右键菜单 → 转为新的树块，原文保留', () => {
    vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => '第一行结论\n第二行理由' } as any)
    render(<MarkdownView />)
    const editor = screen.getByRole('textbox')

    fireEvent.contextMenu(editor, { clientX: 120, clientY: 80 })
    expect(screen.getByText('转化为树（作为另一棵树，保留原文）')).toBeTruthy()

    fireEvent.click(screen.getByText('转化为树（作为另一棵树，保留原文）'))
    const s = useAppStore.getState()
    const newBlock = s.pr!.blocks[s.pr!.blocks.length - 1]
    const root = newBlock.nodes.find((n) => n.id === newBlock.roots[0])!
    expect(root.text).toBe('第一行结论')
    expect(root.contLines.length).toBe(1)
    expect(s.view).toBe('canvas') // 转换后回画布看结果
    expect(s.selectedId).toBe(root.id)
    // 原文仍在（文件行数增加但原前缀未变）
    expect(s.lines.slice(0, parseMd(raw).lines.length)).toEqual(parseMd(raw).lines)
  })

  it('无选中内容：不弹自定义菜单', () => {
    vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => '' } as any)
    render(<MarkdownView />)
    fireEvent.contextMenu(screen.getByRole('textbox'), { clientX: 10, clientY: 10 })
    expect(screen.queryByText('转化为树（作为另一棵树，保留原文）')).toBeNull()
  })
})
