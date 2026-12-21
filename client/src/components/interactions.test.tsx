// @vitest-environment jsdom
// 卡片交互：+ 直接加空白子卡；✦ 打开 AI 菜单；删除整子树确认；点击编辑保留行尾标记
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import Card from './Card'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'
import raw from '../lib/fixtures/sample.md?raw'

const POS = { id: 'test-pos', x: 0, y: 0, w: 230, h: 60 }

function jsonRes(obj: unknown, status = 200) {
  return { status, ok: status < 400, json: async () => obj } as Response
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ ok: true, hash: 'h2' })))
  const pr = parseMd(raw)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'fixture.md', hash: 'h1', dirty: false,
    view: 'canvas', dir: 'TB', collapsed: new Set<string>(), error: null,
    selectedId: null, addingTo: null, focusRequest: 0, lastFile: null,
  })
})
afterEach(cleanup)

function findNodeByText(part: string) {
  const pr = useAppStore.getState().pr!
  return pr.blocks[0].nodes.find((n) => n.text.includes(part))!
}

describe('+ 直接新增空白子卡', () => {
  it('点击 + 立即新增一张空白子卡并选中', () => {
    const node = findNodeByText('「新功能上线计划」')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    const before = node.children.length

    fireEvent.click(screen.getByRole('button', { name: '+' }))

    const s = useAppStore.getState()
    const parent = s.pr!.blocks[0].nodes.find((n) => n.id === node.id)!
    expect(parent.children.length).toBe(before + 1)
    const created = s.pr!.blocks[0].nodes.find((n) => n.id === parent.children[parent.children.length - 1])!
    expect(s.selectedId).toBe(created.id)
    expect(s.focusRequest).toBe(0) // 新增后视图保持原位，不因聚焦请求跳到中心
    expect(s.pr!.blocks[0].nodes.filter((n) => n.text.trim() === '' || n.text.trim() === ' ').length).toBeGreaterThan(0)
  })

  it('键盘 Tab 仍可打开输入框，选择分叉类型后插入 ↓ 标注行', () => {
    const node = findNodeByText('「新功能上线计划」')
    useAppStore.getState().setSelectedId(node.id)
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    act(() => useAppStore.getState().beginAdd('child', node.id))

    fireEvent.click(screen.getByText('分类讨论'))
    const input = screen.getByPlaceholderText(/按你的体例/)
    fireEvent.change(input, { target: { value: '新分支思考' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    const s = useAppStore.getState()
    expect(s.dirty).toBe(true)
    expect(s.lines.some((l) => l.includes('↓ 分类讨论'))).toBe(true)
    expect(s.lines.some((l) => l.includes('新分支思考'))).toBe(true)
  })

  it('输入框 Esc 取消：行不变', () => {
    const node = findNodeByText('「新功能上线计划」')
    useAppStore.getState().setSelectedId(node.id)
    const before = useAppStore.getState().lines.length
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    act(() => useAppStore.getState().beginAdd('child', node.id))
    const input = screen.getByPlaceholderText(/按你的体例/)
    fireEvent.change(input, { target: { value: 'X' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(useAppStore.getState().lines.length).toBe(before)
  })

  it('✦ AI 按钮打开 AI 菜单（推理/检验）', () => {
    const node = findNodeByText('「新功能上线计划」')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '✦ AI' }))
    expect(screen.getByText('✚ 进一步推理')).toBeTruthy()
    expect(screen.getByText('🔍 检验此卡片')).toBeTruthy()
  })
})

describe('AI 候选卡片上直接处理', () => {
  it('点击卡片上的「采纳」→ 去掉 ❓ 并留 ✦', () => {
    const node = findNodeByText('候选：被更高优先级事项挤出')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: '✓ 采纳' }))

    const line = useAppStore.getState().lines.find((l) => l.includes('候选：被更高优先级事项挤出'))!
    expect(line).not.toContain('❓')
    expect(line).toContain('✦')
  })

  it('点击卡片上的「不采纳」→ 候选行消失', () => {
    const node = findNodeByText('候选：被更高优先级事项挤出')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: '✕ 不采纳' }))

    expect(useAppStore.getState().lines.some((l) => l.includes('候选：被更高优先级事项挤出'))).toBe(false)
  })
})

describe('删除整子树', () => {
  it('工具栏删除：确认框贴在卡片旁，不用居中遮罩', () => {
    const node = findNodeByText('「方案 B」')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={3} onToggle={() => {}} />)

    fireEvent.click(screen.getByTitle('删除整棵子树'))

    expect(document.querySelector('.move-popover')).toBeTruthy()
    expect(document.querySelector('.modal-overlay')).toBeNull()
  })

  it('确认后子树消失；取消不动', () => {
    const node = findNodeByText('「方案 B」') // 有子树
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={3} onToggle={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: '✕' }))
    expect(screen.getByText(/将删除/)).toBeTruthy()
    fireEvent.click(screen.getByText('取消'))
    expect(useAppStore.getState().lines.some((l) => l.includes('做了「资源不足」'))).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: '✕' }))
    fireEvent.click(screen.getByText('确认删除'))
    const s = useAppStore.getState()
    expect(s.lines.some((l) => l.includes('做了「资源不足」'))).toBe(false)
    expect(s.lines.some((l) => l.includes('「能做的事情，没做好」'))).toBe(false)
  })
})

describe('续行展示', () => {
  it('卡片显示续行内容（真实体例的关键信息不丢失）', () => {
    const node = findNodeByText('1）没有意识到的事')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    expect(screen.getByText(/②补充：换行正文续写/)).toBeTruthy()
  })
})

describe('点击编辑', () => {
  it('改文本保留 ✓可控 标记', () => {
    const node = findNodeByText('检查清单')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.doubleClick(screen.getByText(/检查清单：评审 & 排期/))
    const ta = screen.getByDisplayValue(/检查清单/) as HTMLTextAreaElement
    fireEvent.change(ta, { target: { value: '新检查清单' } })
    fireEvent.keyDown(ta, { key: 'Enter' })
    const line = useAppStore.getState().lines.find((l) => l.includes('新检查清单'))
    expect(line).toBeTruthy()
    expect(line).toMatch(/✓可控/)
    const s = useAppStore.getState()
    const selected = s.pr!.blocks.flatMap((b) => b.nodes).find((n) => n.id === s.selectedId)
    expect(selected?.text).toContain('新检查清单')
  })
})

describe('子结点左右侧展开', () => {
  it('有子结点的卡片工具栏有「↔」：点击写入 〔左侧〕；再点切 〔右侧〕；再点清除', () => {
    const node = findNodeByText('对这件事要不要做') // 非根且有子结点
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.click(screen.getByTitle('横向展开到左侧'))
    expect(useAppStore.getState().lines.some((l) => l.includes('〔左侧〕'))).toBe(true)

    cleanup()
    render(<Card node={findNodeByText('对这件事要不要做')} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.click(screen.getByTitle('横向在左侧（点击切到右侧）'))
    expect(useAppStore.getState().lines.some((l) => l.includes('〔右侧〕'))).toBe(true)
    expect(useAppStore.getState().lines.some((l) => l.includes('〔左侧〕'))).toBe(false)

    cleanup()
    render(<Card node={findNodeByText('对这件事要不要做')} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.click(screen.getByTitle('横向在右侧（点击切回下方）'))
    expect(useAppStore.getState().lines.some((l) => l.includes('〔右侧〕'))).toBe(false)
  })

  it('叶子卡片不显示「◀」按钮', () => {
    const leaf = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.children.length === 0)!
    render(<Card node={leaf} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    expect(screen.queryByTitle('子结点展开到左侧')).toBeNull()
  })
})

describe('左右侧 + 新增分支', () => {
  it('点左侧 +：新子卡带 〔左侧〕 并选中；点右侧 +：带 〔右侧〕', () => {
    const node = findNodeByText('「新功能上线计划」')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.click(screen.getByTitle('左侧横向新增分支'))
    let s = useAppStore.getState()
    let parent = s.pr!.blocks[0].nodes.find((n) => n.id === node.id)!
    const created = s.pr!.blocks[0].nodes.find((n) => n.id === parent.children.at(-1))!
    expect(created.flags.sideLeft).toBe(true)
    expect(s.selectedId).toBe(created.id)

    fireEvent.click(screen.getByTitle('右侧横向新增分支'))
    s = useAppStore.getState()
    parent = s.pr!.blocks[0].nodes.find((n) => n.id === node.id)!
    const created2 = s.pr!.blocks[0].nodes.find((n) => n.id === parent.children.at(-1))!
    expect(created2.flags.sideRight).toBe(true)
    expect(created2.flags.sideLeft).toBeFalsy()
  })

  it('同一结点可横向分叉多个：连点两次右侧 + → 两个 〔右侧〕 兄弟', () => {
    const node = findNodeByText('「新功能上线计划」')
    const before = node.children.length
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.click(screen.getByTitle('右侧横向新增分支'))
    cleanup()
    const node2 = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text.includes('「新功能上线计划」'))!
    render(<Card node={node2} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.click(screen.getByTitle('右侧横向新增分支'))

    const s = useAppStore.getState()
    const parent = s.pr!.blocks[0].nodes.find((n) => n.text.includes('「新功能上线计划」'))!
    expect(parent.children.length).toBe(before + 2)
    for (const cid of parent.children.slice(-2)) {
      const c = s.pr!.blocks[0].nodes.find((n) => n.id === cid)!
      expect(c.flags.sideRight).toBe(true)
    }
  })

  it('横向子结点按 Enter 新建兄弟：新兄弟继承 〔右侧〕（同一结点多个横向分叉）', () => {
    const pr = parseMd('```shell\n「根」\n├─ 普通子\n└─ 右横 〔右侧〕\n```\n')
    useAppStore.setState({
      pr, lines: pr.lines, filePath: 'side.md', hash: 'h', dirty: false,
      collapsed: new Set<string>(), collapsedSides: {}, editingId: null, addingTo: null,
      selectedId: null, selectedIds: [], error: null,
    })
    const side = pr.blocks[0].nodes.find((n) => n.text.includes('右横'))!
    useAppStore.getState().setSelectedId(side.id)
    render(<Canvas />)
    fireEvent.keyDown(document.querySelector('.canvas-viewport')!, { key: 'Enter' })
    const input = screen.getByPlaceholderText(/按你的体例/)
    fireEvent.change(input, { target: { value: '第二右横' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    const pr2 = useAppStore.getState().pr!
    const root = pr2.blocks[0].nodes.find((n) => n.text === '「根」')!
    const kids = root.children.map((id) => pr2.blocks[0].nodes.find((n) => n.id === id)!)
    expect(kids.map((k) => k.text.replace(/\s*〔右侧〕$/, ''))).toEqual(['普通子', '右横', '第二右横'])
    expect(kids[2].flags.sideRight).toBe(true)
  })
})

describe('单侧收起', () => {
  const mdSide = '```shell\n「根」\n├─ 左横 〔左侧〕\n│  └─ 左横的后代\n├─ 下方子\n└─ 右横 〔右侧〕\n```\n'
  function setState() {
    const pr = parseMd(mdSide)
    useAppStore.setState({ pr, lines: pr.lines, filePath: 'side.md', hash: 'h', dirty: false, collapsed: new Set(), collapsedSides: {}, editingId: null })
    return pr.blocks[0].roots[0]
  }
  it('点侧旁收起按钮：写入该结点的单侧收起状态', () => {
    const root = setState()
    render(<Card node={useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.id === root)!} pos={POS} collapsed={false}
      sideCounts={{ left: 1, right: 1, down: 1 }} onToggleSide={useAppStore.getState().toggleCollapseSide}
      descendantCount={3} onToggle={() => {}} />)
    fireEvent.click(screen.getByTitle('收起右侧 1 个分支'))
    expect(useAppStore.getState().collapsedSides[root]).toEqual(new Set(['right']))
    fireEvent.click(screen.getByTitle('收起下方 1 个分支'))
    expect(useAppStore.getState().collapsedSides[root]).toEqual(new Set(['right', 'down']))
  })
  it('收起态下按钮常显并显示计数', () => {
    const root = setState()
    const pr = useAppStore.getState().pr!
    render(<Card node={pr.blocks[0].nodes.find((n) => n.id === root)!} pos={POS} collapsed={false} collapsedSides={new Set(['left'])}
      sideCounts={{ left: 2, right: 1, down: 1 }} onToggleSide={useAppStore.getState().toggleCollapseSide}
      descendantCount={4} onToggle={() => {}} />)
    const btn = screen.getByTitle('展开左侧 2 个分支')
    expect(btn.className).toContain('on')
    expect(btn.textContent).toContain('2')
  })
  it('单侧操作会取消「全收」；全收会清掉单侧状态', () => {
    const root = setState()
    useAppStore.getState().toggleCollapse(root)
    expect(useAppStore.getState().collapsed.has(root)).toBe(true)
    useAppStore.getState().toggleCollapseSide(root, 'down')
    expect(useAppStore.getState().collapsed.has(root)).toBe(false)
    expect(useAppStore.getState().collapsedSides[root]).toEqual(new Set(['down']))
    useAppStore.getState().toggleCollapse(root)
    expect(useAppStore.getState().collapsedSides[root]).toBeUndefined()
  })
  it('Canvas：收起左侧后左横的后代不再渲染，其他分支仍在', () => {
    const root = setState()
    act(() => useAppStore.getState().toggleCollapseSide(root, 'left'))
    render(<Canvas />)
    expect(document.querySelector('.canvas-inner')!.textContent).not.toContain('左横的后代')
    expect(document.querySelector('.canvas-inner')!.textContent).toContain('下方子')
    expect(document.querySelector('.canvas-inner')!.textContent).toContain('右横')
  })
})
