// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useAppStore } from './store'

const mdText = [
  '# 测试树',
  '',
  '```shell',
  '「根」',
  '├─ A',
  '└─ B',
  '```',
  '',
].join('\n')

function mockFetchOk() {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(init.body as string) : {}
    if (url.includes('/api/tree')) return jsonRes({ files: ['notes/a.md', 'b.md'] })
    if (url.includes('/api/file?')) return jsonRes({ content: mdText, hash: 'h1' })
    if (url.includes('/api/file') && init?.method === 'PUT') {
      expect(body.baseHash).toBe('h1')
      return jsonRes({ ok: true, hash: 'h2' })
    }
    throw new Error('unexpected url ' + url)
  })
}
function jsonRes(obj: unknown, status = 200) {
  return { status, ok: status < 400, json: async () => obj } as Response
}

beforeEach(() => {
  vi.stubGlobal('fetch', mockFetchOk())
  useAppStore.setState({
    files: [], filePath: null, pr: null, lines: [], hash: null,
    dirty: false, view: 'canvas', dir: 'TB', collapsed: new Set<string>(),
    saving: false, aiBusy: false, error: null,
  })
})

describe('store', () => {
  it('loadFiles 拉取列表', async () => {
    await useAppStore.getState().loadFiles()
    expect(useAppStore.getState().files).toEqual(['notes/a.md', 'b.md'])
  })

  it('openFile 装载 pr/lines/hash', async () => {
    await useAppStore.getState().openFile('notes/a.md')
    const s = useAppStore.getState()
    expect(s.filePath).toBe('notes/a.md')
    expect(s.hash).toBe('h1')
    expect(s.dirty).toBe(false)
    expect(s.pr!.blocks.length).toBe(1)
    expect(s.pr!.blocks[0].nodes.length).toBe(3) // 根+A+B
  })

  it('applyLines 更新行且置 dirty', async () => {
    await useAppStore.getState().openFile('notes/a.md')
    useAppStore.getState().applyLines((lines) => [...lines, '尾部'])
    const s = useAppStore.getState()
    expect(s.lines.at(-1)).toBe('尾部')
    expect(s.dirty).toBe(true)
  })

  it('save 成功清 dirty 并更新 hash', async () => {
    await useAppStore.getState().openFile('notes/a.md')
    useAppStore.getState().applyLines((lines) => [...lines, '尾部'])
    const ok = await useAppStore.getState().save()
    const s = useAppStore.getState()
    expect(ok).toBe(true)
    expect(s.dirty).toBe(false)
    expect(s.hash).toBe('h2')
  })

  it('save 冲突(409)：error=conflict，行不回滚、dirty 保持', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/api/file?')) return jsonRes({ content: mdText, hash: 'h1' })
      if (url.includes('/api/file') && init?.method === 'PUT') return jsonRes({ error: 'conflict' }, 409)
      throw new Error('unexpected')
    }))
    await useAppStore.getState().openFile('notes/a.md')
    useAppStore.getState().applyLines((lines) => [...lines, '尾部'])
    const ok = await useAppStore.getState().save()
    const s = useAppStore.getState()
    expect(ok).toBe(false)
    expect(s.error).toBe('conflict')
    expect(s.dirty).toBe(true)
    expect(s.lines.at(-1)).toBe('尾部')
  })

  it('setMarkdownAll 整文编辑后重新解析', async () => {
    await useAppStore.getState().openFile('notes/a.md')
    useAppStore.getState().setMarkdownAll(mdText + '\n<!-- 注释 -->\n')
    const s = useAppStore.getState()
    expect(s.dirty).toBe(true)
    expect(s.pr).not.toBeNull()
  })
})

describe('loadFiles 捕获 workspaceDir', () => {
  it('响应带 workspaceDir 时写入状态', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/api/tree')) return jsonRes({ files: ['a.md'], workspaceDir: '我的思考' })
      throw new Error('unexpected url ' + url)
    }))
    await useAppStore.getState().loadFiles()
    expect(useAppStore.getState().workspaceDir).toBe('我的思考')
    expect(useAppStore.getState().files).toEqual(['a.md'])
  })

  it('响应缺 workspaceDir 时保持现值（兼容旧 mock/旧 server）', async () => {
    useAppStore.setState({ workspaceDir: '我的思考' })
    await useAppStore.getState().loadFiles() // mockFetchOk 的 tree 响应无 workspaceDir 字段
    expect(useAppStore.getState().workspaceDir).toBe('我的思考')
  })
})
