// @vitest-environment jsdom
// 图片结点插入：有选中 → 子结点；无选中 → 新根；都选中并居中
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { useAppStore } from './store'
import { parseMd } from './lib/tree'

const md = '```shell\n「根」\n├─ A\n└─ B\n```\n'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true, hash: 'h2' }) } as Response)))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'img.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], editingId: null, addingTo: null,
    aiBusy: false, streamText: null, streamAction: null, checkDraft: null, treeDraft: null,
    regenTarget: null, focusRequest: 0,
  })
})
afterEach(() => vi.unstubAllGlobals())

const nodeOf = (part: string) => {
  for (const b of useAppStore.getState().pr!.blocks) {
    const n = b.nodes.find((x) => x.text.includes(part))
    if (n) return n
  }
  throw new Error('not found ' + part)
}

describe('store.addImageNode', () => {
  it('有父结点 → 插入子结点、选中、居中请求递增', () => {
    const parent = nodeOf('A')
    const fr = useAppStore.getState().focusRequest
    useAppStore.getState().addImageNode('attachments/x.png', parent.id)

    const s = useAppStore.getState()
    const img = nodeOf('attachments/x.png')
    expect(img.text).toContain('![](attachments/x.png)')
    expect(img.parent).toBe(nodeOf('A').id)
    expect(s.selectedId).toBe(img.id)
    expect(s.focusRequest).toBe(fr + 1)
    expect(s.dirty).toBe(true)
  })

  it('无父结点 → 文件末尾新增一块（根）', () => {
    const blocksBefore = useAppStore.getState().pr!.blocks.length
    useAppStore.getState().addImageNode('attachments/y.png', null)
    const s = useAppStore.getState()
    expect(s.pr!.blocks.length).toBe(blocksBefore + 1)
    const img = nodeOf('attachments/y.png')
    expect(img.depth).toBe(-1)
    expect(s.selectedId).toBe(img.id)
  })

  it('父结点折叠时自动展开', () => {
    const parent = nodeOf('A')
    useAppStore.setState({ collapsed: new Set([parent.id]) })
    useAppStore.getState().addImageNode('attachments/z.png', parent.id)
    expect(useAppStore.getState().collapsed.has(nodeOf('A').id)).toBe(false)
  })
})

describe('addImageNode 折叠祖先（CR 修复）', () => {
  it('选中卡被折叠祖先隐藏时，沿途所有祖先都展开', () => {
    const md2 = '```shell\n「根」\n└─ P\n   └─ C\n```\n'
    const pr2 = parseMd(md2)
    useAppStore.setState({ pr: pr2, lines: pr2.lines, collapsed: new Set(['0:1']), selectedId: '0:2', selectedIds: ['0:2'] })
    useAppStore.getState().addImageNode('attachments/w.png', '0:2')
    const s = useAppStore.getState()
    expect(s.collapsed.has('0:1')).toBe(false) // 祖先 P 已展开
  })
})
