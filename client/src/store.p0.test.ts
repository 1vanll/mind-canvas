// @vitest-environment jsdom
// P0：键盘导航 + 新建（键盘入口）+ 续思（★待续 / 最后位置恢复）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { useAppStore, readAlign } from './store'
import { parseMd } from './lib/tree'
import raw from './lib/fixtures/sample.md?raw'

function jsonRes(obj: unknown, status = 200) {
  return { status, ok: status < 400, json: async () => obj } as Response
}

beforeEach(() => {
  localStorage.clear()
  const pr = parseMd(raw)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'fixture.md', hash: 'h1', dirty: false,
    view: 'canvas', dir: 'TB', collapsed: new Set<string>(), error: null,
    aiBusy: false, selectedId: null, addingTo: null, focusRequest: 0,
    lastFile: null,
  })
})

afterEach(() => vi.unstubAllGlobals())

function nodeOf(part: string) {
  const pr = useAppStore.getState().pr!
  for (const b of pr.blocks) {
    const n = b.nodes.find((x) => x.text.includes(part))
    if (n) return n
  }
  throw new Error('not found ' + part)
}

describe('键盘导航（选中卡片的父子/兄弟移动）', () => {
  it('selectParent / selectSibling 移动焦点；根无父→不变', () => {
    const s = useAppStore.getState()
    s.setSelectedId(nodeOf('「方案 A」').id)

    s.selectParent()
    expect(useAppStore.getState().selectedId).toBe(nodeOf('「新功能上线计划」').id)

    // 兄弟移动：回到「方案 A」再试
    useAppStore.getState().setSelectedId(nodeOf('「方案 A」').id)
    useAppStore.getState().selectSibling(1)
    expect(useAppStore.getState().selectedId).toBe(nodeOf('「方案 B」').id)

    useAppStore.getState().selectSibling(-1)
    expect(useAppStore.getState().selectedId).toBe(nodeOf('「方案 A」').id)

    // 根再往上不变
    useAppStore.getState().setSelectedId(nodeOf('「新功能上线计划」').id)
    useAppStore.getState().selectParent()
    expect(useAppStore.getState().selectedId).toBe(nodeOf('「新功能上线计划」').id)
  })
})

describe('键盘新建（Tab 子 / Enter 兄弟）', () => {
  it('beginAdd(child)+submitAdd 插入子卡；sibling 插入兄弟卡', () => {
    useAppStore.getState().setSelectedId(nodeOf('「新功能上线计划」').id)
    useAppStore.getState().beginAdd('child')
    expect(useAppStore.getState().addingTo?.mode).toBe('child')

    useAppStore.getState().submitAdd('键盘子卡')
    let s = useAppStore.getState()
    expect(s.addingTo).toBeNull()
    expect(s.lines.some((l) => l.includes('键盘子卡'))).toBe(true)

    useAppStore.getState().setSelectedId(nodeOf('键盘子卡').id)
    useAppStore.getState().beginAdd('sibling')
    useAppStore.getState().submitAdd('键盘兄弟')
    s = useAppStore.getState()
    expect(s.lines.some((l) => l.includes('键盘兄弟'))).toBe(true)
    const sibling = s.pr!.blocks[0].nodes.find((n) => n.text.includes('键盘兄弟'))!
    const child = s.pr!.blocks[0].nodes.find((n) => n.text.includes('键盘子卡'))!
    expect(sibling.parent).toBe(child.parent)
  })

  it('cancelAdd 清空不插入', () => {
    const before = useAppStore.getState().lines.length
    useAppStore.getState().setSelectedId(nodeOf('「新功能上线计划」').id)
    useAppStore.getState().beginAdd('child')
    useAppStore.getState().cancelAdd()
    expect(useAppStore.getState().addingTo).toBeNull()
    expect(useAppStore.getState().lines.length).toBe(before)
  })
})

describe('空白文档创建根结点', () => {
  it('addRoot：追加 shell 块、解析出根、选中并保存', async () => {
    const emptyPr = parseMd('# 空白\n\n')
    expect(emptyPr.blocks.length).toBe(0)
    useAppStore.setState({ pr: emptyPr, lines: emptyPr.lines, filePath: '空白.md', hash: 'h0', dirty: false })
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ ok: true, hash: 'h1' })))

    useAppStore.getState().addRoot('要不要跳槽')
    const s = useAppStore.getState()
    expect(s.lines).toContain('```shell')
    expect(s.lines).toContain('要不要跳槽')
    expect(s.pr!.blocks.length).toBe(1)
    expect(s.pr!.blocks[0].nodes[0].text).toBe('要不要跳槽')
    expect(s.selectedId).toBe(s.pr!.blocks[0].nodes[0].id)
    expect(s.dirty).toBe(true)
    await new Promise((r) => setTimeout(r, 0))
    expect(fetch).toHaveBeenCalled()
  })
})

describe('保存竞态', () => {
  it('保存期间再次编辑：排队第二次保存，最终 dirty=false 且第二次内容落盘', async () => {
    const puts: { body: { content: string }; resolve: (r: Response) => void }[] = []
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (url.includes('/api/file?')) return Promise.resolve(jsonRes({ content: raw, hash: 'h0' }))
      if (url.includes('/api/file') && init?.method === 'PUT') {
        return new Promise<Response>((resolve) => puts.push({ body: JSON.parse(init.body as string), resolve }))
      }
      return Promise.resolve(jsonRes({ ok: true }))
    }))

    await useAppStore.getState().openFile('A.md')
    useAppStore.getState().applyLines((l) => [...l, '第一次'])
    const p = useAppStore.getState().save()
    useAppStore.getState().applyLines((l) => [...l, '第二次'])

    puts[0].resolve(jsonRes({ ok: true, hash: 'h1' }))
    await p
    await new Promise((r) => setTimeout(r, 0))
    expect(puts.length).toBe(2)
    expect(puts[1].body.content).toContain('第二次')

    puts[1].resolve(jsonRes({ ok: true, hash: 'h2' }))
    await new Promise((r) => setTimeout(r, 0))
    const s = useAppStore.getState()
    expect(s.dirty).toBe(false)
    expect(s.hash).toBe('h2')
  })
})

describe('布局偏好', () => {
  it('setAlign 在父居中/叶子优先之间切换并持久化到 localStorage', () => {
    useAppStore.getState().setAlign('leaf')
    expect(useAppStore.getState().align).toBe('leaf')
    expect(localStorage.getItem('td:align')).toBe('leaf')
    expect(readAlign()).toBe('leaf') // 重新加载后仍记住「叶子优先」
    useAppStore.getState().setAlign('center')
    expect(localStorage.getItem('td:align')).toBe('center')
    expect(readAlign()).toBe('center')
  })

  it('readAlign 一次性迁移旧存储：旧 leaf / level → center，迁移后显式 leaf 正常保留', () => {
    localStorage.setItem('td:align', 'level')
    expect(readAlign()).toBe('center')
    expect(localStorage.getItem('td:align')).toBe('center')
    expect(localStorage.getItem('td:alignMigrated')).toBe('1')

    localStorage.setItem('td:align', 'leaf')
    expect(readAlign()).toBe('leaf') // 已迁移过：用户主动选择的 leaf 生效
  })

  it('readAlign 旧默认 leaf 首次读取迁移为 center', () => {
    localStorage.clear()
    localStorage.setItem('td:align', 'leaf')
    expect(readAlign()).toBe('center')
    expect(localStorage.getItem('td:align')).toBe('center')
  })
})

describe('续思：★待续 与最后位置', () => {
  it('toggleTodoNode 写入标记；nextTodo 循环选中', () => {
    const a = nodeOf('「有明确的判断」')
    const b = nodeOf('「能做的事情，没做好」')
    useAppStore.getState().toggleTodoNode(a.id)
    useAppStore.getState().toggleTodoNode(b.id)
    const s = useAppStore.getState()
    const ids = s.pr!.blocks[0].nodes.filter((n) => n.flags.todo).map((n) => n.id)
    expect(ids.length).toBe(2)

    s.setSelectedId(null)
    useAppStore.getState().nextTodo()
    expect(ids).toContain(useAppStore.getState().selectedId)
    const first = useAppStore.getState().selectedId
    useAppStore.getState().nextTodo()
    expect(useAppStore.getState().selectedId).not.toBe(first)
    useAppStore.getState().nextTodo()
    expect(useAppStore.getState().selectedId).toBe(first) // 循环
  })

  it('openFile 恢复上次选中的卡片（按文本匹配，行号变化也能找到）', async () => {
    localStorage.setItem('td:lastCard:fixture.md', JSON.stringify({ text: '检查清单：评审 & 排期 ✓可控', lineIndex: 999 }))
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ content: raw, hash: 'h1' })))
    await useAppStore.getState().openFile('fixture.md')
    const s = useAppStore.getState()
    expect(s.selectedId).toBe(nodeOf('检查清单').id)
    expect(s.focusRequest).toBeGreaterThan(0)
  })

  it('setSelectedId 持久化最后位置；openFile 记录 lastFile', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ content: raw, hash: 'h1' })))
    await useAppStore.getState().openFile('fixture.md')
    const id = nodeOf('检查清单').id
    useAppStore.getState().setSelectedId(id)
    const saved = JSON.parse(localStorage.getItem('td:lastCard:fixture.md')!)
    expect(saved.text).toContain('检查清单')
    expect(useAppStore.getState().lastFile).toBe('fixture.md')
    expect(localStorage.getItem('td:lastFile')).toBe('fixture.md')
  })
})
