// @vitest-environment jsdom
// 结点编辑框粘贴图片：上传后在光标处插入 Markdown 图片引用；纯图正文保存后成为图片结点
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'
import { parseImageRef } from '../lib/imageRef'

const MD = '```shell\n「根」\n└─ A\n```\n'
const PNG = Uint8Array.from(atob(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
), (c) => c.charCodeAt(0))
const jsonRes = (obj: unknown, status = 200) =>
  ({ status, ok: status < 400, json: async () => obj } as Response)

function clipboardWithImage() {
  const file = new File([PNG], 'shot.png', { type: 'image/png' })
  return { items: [{ type: 'image/png', getAsFile: () => file }] }
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (String(url).includes('/api/attachment')) return jsonRes({ ok: true, path: 'attachments/编辑图.png' })
    return jsonRes({ ok: true, hash: 'h2' })
  }))
  const pr = parseMd(MD)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'ed.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'center', collapsed: new Set<string>(), collapsedSides: {},
    error: null, selectedId: null, selectedIds: [], editingId: null, addingTo: null,
    aiBusy: false, streamText: null, streamAction: null, checkDraft: null, treeDraft: null,
    regenTarget: null, focusRequest: 0, converge: null,
  } as never)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function openEditor() {
  const textEl = screen.getByText('A').closest('.card')!.querySelector('.card-text') as HTMLElement
  fireEvent.doubleClick(textEl)
  return document.querySelector('.card-edit') as HTMLTextAreaElement
}

describe('编辑框粘贴图片', () => {
  it('在光标处插入 ![](attachments/…)；Enter 保存后正文包含引用', async () => {
    render(<Canvas />)
    const ta = openEditor()
    expect(ta.value).toBe('A')
    ta.setSelectionRange(1, 1)
    fireEvent.paste(ta, { clipboardData: clipboardWithImage() })

    await waitFor(() => expect(ta.value).toBe('A![](attachments/编辑图.png)'))
    const call = (fetch as any).mock.calls.find((c: any[]) => String(c[0]).includes('/api/attachment'))
    expect(JSON.parse(call[1].body).mime).toBe('image/png')

    fireEvent.keyDown(ta, { key: 'Enter' })
    await waitFor(() => {
      const node = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text.includes('attachments/编辑图'))!
      expect(node.text).toBe('A![](attachments/编辑图.png)')
    })
  })

  it('空编辑框粘贴图片并保存 → 成为图片结点（渲染 img）', async () => {
    render(<Canvas />)
    const ta = openEditor()
    fireEvent.change(ta, { target: { value: '' } })
    ta.setSelectionRange(0, 0)
    fireEvent.paste(ta, { clipboardData: clipboardWithImage() })
    await waitFor(() => expect(ta.value).toBe('![](attachments/编辑图.png)'))

    fireEvent.keyDown(ta, { key: 'Enter' })
    await waitFor(() => {
      const node = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text.includes('attachments/编辑图'))!
      expect(parseImageRef(node.text)).toEqual({ alt: '', path: 'attachments/编辑图.png' })
      expect(document.querySelector('.card-image')).toBeTruthy()
    })
  })

  it('粘贴失败（超限）→ error=attachment:too-large，正文不插入也不上传写入', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/api/attachment')) return jsonRes({ ok: false, error: 'too-large' }, 413)
      return jsonRes({ ok: true, hash: 'h2' })
    }))
    render(<Canvas />)
    const ta = openEditor()
    fireEvent.paste(ta, { clipboardData: clipboardWithImage() })
    await waitFor(() => expect(useAppStore.getState().error).toBe('attachment:too-large'))
    expect(ta.value).toBe('A')
  })

  it('粘贴纯文本（无图片项）不拦截、不上传', () => {
    const fetchMock = vi.fn(async () => jsonRes({ ok: true, hash: 'h2' }))
    vi.stubGlobal('fetch', fetchMock)
    render(<Canvas />)
    const ta = openEditor()
    fireEvent.paste(ta, { clipboardData: { items: [{ type: 'text/plain', getAsFile: () => null }] } })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
