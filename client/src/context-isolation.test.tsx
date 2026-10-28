// @vitest-environment jsdom
// 树与树之间无 context 关联：AI 候选/选中恢复只在发起时的那棵树内定位
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { useAppStore } from './store'
import { parseMd } from './lib/tree'
import { deleteSubtree } from './lib/lineOps'

const md = [
  '```shell',
  '「树A」',
  '└─ 共同点',
  '```',
  '',
  '```shell',
  '「树B」',
  '├─ 前结点',
  '└─ 共同点',
  '```',
  '',
].join('\n')

const frame = (event: string, obj: unknown) => `event: ${event}\ndata: ${JSON.stringify(obj)}\n\n`
function sse(frames: string[]): Response {
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(c) { frames.forEach((f) => c.enqueue(enc.encode(f))); c.close() },
  })
  return { status: 200, ok: true, body } as Response
}

beforeEach(() => {
  localStorage.clear()
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'trees.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], addingTo: null, aiBusy: false,
    streamText: null, streamAction: null, checkDraft: null, treeDraft: null,
  })
})
afterEach(() => vi.unstubAllGlobals())

function nodeIn(blockIndex: number, text: string) {
  const block = useAppStore.getState().pr!.blocks[blockIndex]
  return block.nodes.find((n) => n.text === text)!
}

describe('树间无 context 关联', () => {
  it('AI 推理：同文本结点在另一棵树也有，候选只写进发起的那棵树', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sse([
      frame('done', { ok: true, candidates: ['树B候选'] }),
    ])))
    const targetB = nodeIn(1, '共同点')
    await useAppStore.getState().aiReason(targetB.id)

    const pr = useAppStore.getState().pr!
    const a = pr.blocks[0].nodes.find((n) => n.text === '共同点')!
    const b = pr.blocks[1].nodes.find((n) => n.text === '共同点')!
    expect(b.children.some((id) => pr.blocks[1].nodes.find((n) => n.id === id)?.text.includes('树B候选'))).toBe(true)
    expect(a.children.length).toBe(0) // 树A 不受影响
  })

  it('删除前面的结点后，选中项仍留在原树（不被另一棵同文本结点吸走）', () => {
    const targetB = nodeIn(1, '共同点')
    useAppStore.getState().setSelectedId(targetB.id)
    const prev = nodeIn(1, '前结点')
    useAppStore.getState().applyLines((l, p) => deleteSubtree(l, p, prev.id).lines)

    const st = useAppStore.getState()
    expect(st.selectedId).toBeTruthy()
    const sel = st.pr!.blocks.flatMap((b) => b.nodes).find((n) => n.id === st.selectedId)!
    expect(sel.text).toBe('共同点')
    expect(sel.blockIndex).toBe(1) // 仍是树B，不是树A
  })

  it('输入框锚点只在原树内创建子结点', () => {
    const targetB = nodeIn(1, '共同点')
    useAppStore.getState().setSelectedId(targetB.id)
    useAppStore.getState().beginAdd('child')
    useAppStore.getState().submitAdd('树B子卡')

    const pr = useAppStore.getState().pr!
    const b = pr.blocks[1].nodes.find((n) => n.text === '共同点')!
    expect(b.children.some((id) => pr.blocks[1].nodes.find((n) => n.id === id)?.text.includes('树B子卡'))).toBe(true)
    expect(pr.blocks[0].nodes.some((n) => n.text.includes('树B子卡'))).toBe(false)
  })
})
