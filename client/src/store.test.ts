// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useAppStore, nodeTextKey } from './store'
import { parseMd } from './lib/tree'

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

  it('混合换行文件拒绝保存', async () => {
    await useAppStore.getState().openFile('notes/a.md')
    useAppStore.setState({ mixedEol: true })
    useAppStore.getState().applyLines((lines) => [...lines, 'x'])
    expect(await useAppStore.getState().save()).toBe(false)
    expect(useAppStore.getState().error).toBe('mixed-eol')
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

describe('renameFile 迁移视图历史', () => {
  function mockRename(target: string) {
    return vi.fn(async (url: string) => {
      if (url.includes('/api/file/rename')) return jsonRes({ ok: true, path: target })
      if (url.includes('/api/tree')) return jsonRes({ files: [] })
      throw new Error('unexpected url ' + url)
    })
  }

  it('同名重命名不清空提问记录', async () => {
    localStorage.clear()
    const prompts = JSON.stringify([{ id: 'p', prompt: 'q', nodeText: 'n', nodeLabel: 'L1-a', at: 1 }])
    localStorage.setItem('td:aiPrompts:A.md', prompts)
    vi.stubGlobal('fetch', mockRename('A.md'))
    useAppStore.setState({ filePath: 'A.md' })

    expect(await useAppStore.getState().renameFile('A.md', 'A')).toBeNull()
    expect(localStorage.getItem('td:aiPrompts:A.md')).toBe(prompts)
  })

  it('重命名非当前文件也迁移提问记录与视图位置/尺寸', async () => {
    localStorage.clear()
    const prompts = JSON.stringify([{ id: 'p', prompt: 'q', nodeText: 'n', nodeLabel: 'L1-a', at: 1 }])
    localStorage.setItem('td:aiPrompts:dir/B.md', prompts)
    localStorage.setItem('td:cardSizes:dir/B.md', JSON.stringify({ k: { w: 1, h: 2 } }))
    localStorage.setItem('td:blockOffsets:dir/B.md', JSON.stringify({ 0: { x: 3, y: 4 } }))
    vi.stubGlobal('fetch', mockRename('dir/B2.md'))
    useAppStore.setState({ filePath: 'dir/C.md' })

    expect(await useAppStore.getState().renameFile('dir/B.md', 'B2')).toBeNull()
    expect(localStorage.getItem('td:aiPrompts:dir/B2.md')).toBe(prompts)
    expect(localStorage.getItem('td:cardSizes:dir/B2.md')).toBeTruthy()
    expect(localStorage.getItem('td:blockOffsets:dir/B2.md')).toBeTruthy()
    expect(localStorage.getItem('td:aiPrompts:dir/B.md')).toBeNull()
  })
})

describe('moveNodeTo 选中实际移动的结点', () => {
  it('文本重复时，不选中同名的另一张卡', () => {
    const md = '```shell\n「根」\n├─ A\n│  └─ 卡片\n└─ B\n   └─ 卡片\n```\n'
    const pr = parseMd(md)
    useAppStore.setState({
      pr, lines: pr.lines, filePath: 'dup.md', hash: 'h', dirty: false,
      error: null, selectedId: null, selectedIds: [], focusRequest: 0,
    })
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ ok: true, hash: 'h2' })))

    const nodes = pr.blocks[0].nodes
    const a = nodes.find((n) => n.text === 'A')!
    const b = nodes.find((n) => n.text === 'B')!
    const moved = nodes.find((n) => n.text === '卡片' && n.parent === b.id)!
    useAppStore.getState().moveNodeTo(moved.id, a.id, 'child')

    const s = useAppStore.getState()
    const a2 = s.pr!.blocks[0].nodes.find((n) => n.text === 'A')!
    const actualMovedId = a2.children[a2.children.length - 1]
    expect(s.selectedId).toBe(actualMovedId)
    expect(s.focusRequest).toBe(1)
  })
})

describe('openFile 保护未保存改动', () => {
  it('有 dirty 时先保存成功，再打开目标文件', async () => {
    await useAppStore.getState().openFile('notes/a.md')
    useAppStore.getState().applyLines((lines) => [...lines, '待保存行'])
    await useAppStore.getState().openFile('b.md')

    const s = useAppStore.getState()
    expect(s.filePath).toBe('b.md')
    const put = (fetch as any).mock.calls.find((c: any[]) => c[1]?.method === 'PUT')
    expect(put).toBeTruthy()
  })

  it('保存失败（409）时不切换文件，改动与错误都保留', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/api/file?')) return jsonRes({ content: mdText, hash: 'h1' })
      if (url.includes('/api/file') && init?.method === 'PUT') return jsonRes({ error: 'conflict' }, 409)
      throw new Error('unexpected url ' + url)
    }))
    await useAppStore.getState().openFile('notes/a.md')
    useAppStore.getState().applyLines((lines) => [...lines, '不能丢的行'])
    await useAppStore.getState().openFile('b.md')

    const s = useAppStore.getState()
    expect(s.filePath).toBe('notes/a.md')
    expect(s.lines).toContain('不能丢的行')
    expect(s.error).toBe('conflict')
  })
})

describe('loadFiles 捕获 workspaceDir', () => {  it('响应带 workspaceDir 时写入状态', async () => {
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

describe('nodeTextKey 忽略装饰标记', () => {
  it('〔左侧〕与其他行尾标记不改变键值', () => {
    expect(nodeTextKey('分支 〔左侧〕')).toBe(nodeTextKey('分支'))
    expect(nodeTextKey('分支 〔居中〕 ✦ ✓可控')).toBe(nodeTextKey('分支'))
  })
})

describe('undo 撤销最近修改', () => {
  it('撤销恢复上一次 lines 并写盘；栈深最多 5 次', async () => {
    await useAppStore.getState().openFile('notes/a.md')
    const before = useAppStore.getState().lines

    // 连续 7 次修改：栈只保留 5 个快照
    for (let i = 0; i < 7; i++) {
      useAppStore.getState().applyLines((lines) => [...lines, `尾行${i}`], { autosave: false })
    }
    expect(useAppStore.getState().undoStack.length).toBe(5)

    await useAppStore.getState().undo()
    const s = useAppStore.getState()
    expect(s.lines.at(-1)).toBe('尾行5') // 撤销第 7 次修改
    expect(s.dirty).toBe(true)

    // 连续撤销 5 次（栈上限）：回到第 3 次修改前，更早的修改不可撤销
    for (let i = 0; i < 5; i++) await useAppStore.getState().undo()
    expect(useAppStore.getState().lines).toEqual([...before, '尾行0', '尾行1'])
    expect(useAppStore.getState().undoStack.length).toBe(0)
    await useAppStore.getState().undo()
    expect(useAppStore.getState().lines).toEqual([...before, '尾行0', '尾行1'])
  })

  it('切换文件清空撤销历史', async () => {
    await useAppStore.getState().openFile('notes/a.md')
    useAppStore.getState().applyLines((lines) => [...lines, '标记'], { autosave: false })
    expect(useAppStore.getState().undoStack.length).toBe(1)
    await useAppStore.getState().openFile('notes/a.md') // 重开同一文件也清栈
    expect(useAppStore.getState().undoStack.length).toBe(0)
  })
})
