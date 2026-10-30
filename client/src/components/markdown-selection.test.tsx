// @vitest-environment jsdom
// Markdown 视图：右键选中 → AI 提炼为树 → 草稿确认 → 追加新树（保留原文）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import MarkdownView from './MarkdownView'
import TreeDraftDialog from './TreeDraftDialog'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'
import raw from '../lib/fixtures/sample.md?raw'

function jsonRes(obj: unknown) {
  return { status: 200, ok: true, json: async () => obj } as Response
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/api/ai/stream')) {
      const enc = new TextEncoder()
      const spec = { root: '第一行结论', children: [{ root: '第二行理由' }, { root: '第三行证据' }] }
      const frame = (event: string, obj: unknown) => `event: ${event}\ndata: ${JSON.stringify(obj)}\n\n`
      const frames = [
        frame('token', { text: '<TREE>' }),
        frame('token', { text: JSON.stringify(spec) }),
        frame('token', { text: '</TREE>' }),
        frame('done', { ok: true, tree: spec }),
      ]
      const body = new ReadableStream<Uint8Array>({
        start(c) { frames.forEach((f) => c.enqueue(enc.encode(f))); c.close() },
      })
      return { ok: true, status: 200, body } as Response
    }
    return jsonRes({ ok: true, hash: 'h2' })
  }))
  const pr = parseMd(raw)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'fixture.md', hash: 'h1', dirty: false,
    view: 'markdown', dir: 'TB', collapsed: new Set<string>(), error: null,
    selectedId: null, addingTo: null, focusRequest: 0, lastFile: null,
    aiBusy: false, treeDraft: null, dialog: null, streamText: null,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Markdown 选区 AI 转树', () => {
  it('选中 → 右键 → AI 转化为树 → 草稿确认 → 追加新树，原文保留', async () => {
    render(<MarkdownView />)
    const editor = screen.getByRole('textbox') as HTMLTextAreaElement
    editor.setSelectionRange(0, editor.value.length)

    fireEvent.contextMenu(editor, { clientX: 120, clientY: 80 })
    fireEvent.click(screen.getByText('AI 转化为树（作为另一棵树，保留原文）'))

    // AI 草稿对话框（应用层通常同时挂载，这里单独挂载验证交互）
    await waitFor(() => expect(useAppStore.getState().treeDraft).toContain('第一行结论'))
    render(<TreeDraftDialog />)
    expect(screen.getByText('AI 提炼结果（可编辑后追加）')).toBeTruthy()
    fireEvent.click(screen.getByText('采纳并追加'))

    const s = useAppStore.getState()
    const newBlock = s.pr!.blocks[s.pr!.blocks.length - 1]
    const root = newBlock.nodes.find((n) => n.id === newBlock.roots[0])!
    expect(root.text).toBe('第一行结论')
    expect(root.children.length).toBe(2)
    expect(s.view).toBe('canvas')
    expect(s.selectedId).toBe(root.id)
    expect(s.lines.slice(0, parseMd(raw).lines.length)).toEqual(parseMd(raw).lines)
  })

  it('无选中内容：不弹自定义菜单', () => {
    render(<MarkdownView />)
    const editor = screen.getByRole('textbox') as HTMLTextAreaElement
    editor.setSelectionRange(0, 0)
    fireEvent.contextMenu(editor, { clientX: 10, clientY: 10 })
    expect(screen.queryByText('AI 转化为树（作为另一棵树，保留原文）')).toBeNull()
  })

  it('输入即写入 store 并标记 dirty（刷新前会提示）', () => {
    render(<MarkdownView />)
    const editor = screen.getByRole('textbox') as HTMLTextAreaElement
    fireEvent.change(editor, { target: { value: '# 草稿改动\n' } })
    const s = useAppStore.getState()
    expect(s.dirty).toBe(true)
    expect(s.lines).toContain('# 草稿改动')
  })
})
