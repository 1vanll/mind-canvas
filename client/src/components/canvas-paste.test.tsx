// @vitest-environment jsdom
// 画布粘贴截图：上传 → 插入图片结点（有选中→子结点；无选中→新根）；输入框内不拦截
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const md = '```shell\n「根」\n└─ A\n```\n'
// 1×1 PNG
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
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'p.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], editingId: null, addingTo: null,
    aiBusy: false, streamText: null, streamAction: null, checkDraft: null, treeDraft: null,
    regenTarget: null, focusRequest: 0,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const nodeOf = (part: string) => {
  for (const b of useAppStore.getState().pr!.blocks) {
    const n = b.nodes.find((x) => x.text.includes(part))
    if (n) return n
  }
  throw new Error('not found ' + part)
}

describe('画布粘贴图片', () => {
  it('选中卡片时粘贴 → 上传（mime 正确）→ 成为它的子结点', async () => {
    const a = nodeOf('A')
    useAppStore.setState({ selectedId: a.id, selectedIds: [a.id] })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/api/attachment')) return jsonRes({ ok: true, path: 'attachments/图片-x.png' })
      return jsonRes({ ok: true, hash: 'h2' })
    }))

    const { container } = render(<Canvas />)
    const viewport = container.querySelector('.canvas-viewport') as HTMLElement
    fireEvent.paste(viewport, { clipboardData: clipboardWithImage() })

    await waitFor(() => {
      const call = (fetch as any).mock.calls.find((c: any[]) => String(c[0]).includes('/api/attachment'))
      expect(call).toBeTruthy()
      const body = JSON.parse(call[1].body)
      expect(body.mime).toBe('image/png')
      expect(typeof body.dataBase64).toBe('string')
      expect(body.dataBase64.length).toBeGreaterThan(10)
    })
    await waitFor(() => {
      const img = nodeOf('attachments/图片-x.png')
      expect(img.parent).toBe(nodeOf('A').id)
      expect(useAppStore.getState().selectedId).toBe(img.id)
    })
  })

  it('无选中时粘贴 → 新增根结点块', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/api/attachment')) return jsonRes({ ok: true, path: 'attachments/图片-y.png' })
      return jsonRes({ ok: true, hash: 'h2' })
    }))
    const blocksBefore = useAppStore.getState().pr!.blocks.length
    const { container } = render(<Canvas />)
    fireEvent.paste(container.querySelector('.canvas-viewport') as HTMLElement, { clipboardData: clipboardWithImage() })

    await waitFor(() => {
      expect(useAppStore.getState().pr!.blocks.length).toBe(blocksBefore + 1)
      expect(nodeOf('attachments/图片-y.png').depth).toBe(-1)
    })
  })

  it('焦点在 textarea 内 → 不拦截、不上传', () => {
    const fetchMock = vi.fn(async () => jsonRes({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(<Canvas />)
    const viewport = container.querySelector('.canvas-viewport') as HTMLElement
    const ta = document.createElement('textarea')
    viewport.appendChild(ta)
    fireEvent.paste(ta, { clipboardData: clipboardWithImage() })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('剪贴板无图片项 → 不拦截、不上传', () => {
    const fetchMock = vi.fn(async () => jsonRes({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(<Canvas />)
    fireEvent.paste(container.querySelector('.canvas-viewport') as HTMLElement, {
      clipboardData: { items: [{ type: 'text/plain', getAsFile: () => null }] },
    })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByText(/图片/)).toBeNull()
  })
})

describe('粘贴失败与切文件（CR 修复）', () => {
  it('上传被拒（413）→ error=attachment:too-large，不插入', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/api/attachment')) return jsonRes({ ok: false, error: 'too-large' }, 413)
      return jsonRes({ ok: true, hash: 'h2' })
    }))
    const { container } = render(<Canvas />)
    fireEvent.paste(container.querySelector('.canvas-viewport') as HTMLElement, { clipboardData: clipboardWithImage() })
    await waitFor(() => {
      expect(useAppStore.getState().error).toBe('attachment:too-large')
      expect(useAppStore.getState().lines.some((l) => l.includes('attachments/'))).toBe(false)
    })
  })

  it('网络异常 → error=attachment:failed，不插入', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/api/attachment')) throw new Error('network down')
      return jsonRes({ ok: true, hash: 'h2' })
    }))
    const { container } = render(<Canvas />)
    fireEvent.paste(container.querySelector('.canvas-viewport') as HTMLElement, { clipboardData: clipboardWithImage() })
    await waitFor(() => expect(useAppStore.getState().error).toBe('attachment:failed'))
  })

  it('上传期间切文件 → error=attachment:file-switched，当前文件不插入', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/api/attachment')) {
        useAppStore.setState({ filePath: 'other.md' })
        return jsonRes({ ok: true, path: 'attachments/图片-late.png' })
      }
      return jsonRes({ ok: true, hash: 'h2' })
    }))
    const { container } = render(<Canvas />)
    fireEvent.paste(container.querySelector('.canvas-viewport') as HTMLElement, { clipboardData: clipboardWithImage() })
    await waitFor(() => {
      expect(useAppStore.getState().error).toBe('attachment:file-switched')
      expect(useAppStore.getState().lines.some((l) => l.includes('图片-late'))).toBe(false)
    })
  })
})
