// @vitest-environment jsdom
// 右键卡片 → 调整位置：编号列表、同层排序、移到上一层作为根
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import Card from './Card'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'
import raw from '../lib/fixtures/sample.md?raw'

const POS = { id: 'p', x: 0, y: 0, w: 230, h: 60 }

function jsonRes(obj: unknown) { return { status: 200, ok: true, json: async () => obj } as Response }

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ ok: true, hash: 'h2' })))
  const pr = parseMd(raw)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'fixture.md', hash: 'h1', dirty: false,
    view: 'canvas', dir: 'TB', collapsed: new Set<string>(), error: null,
    selectedId: null, addingTo: null, focusRequest: 0, lastFile: null, aiBusy: false,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function nodeOf(part: string) {
  const pr = useAppStore.getState().pr!
  for (const b of pr.blocks) {
    const n = b.nodes.find((x) => x.text.includes(part))
    if (n) return n
  }
  throw new Error('not found ' + part)
}

describe('右键调整位置', () => {
  it('同层排序：选 L1-a 移到它左边，顺序改变', () => {
    const node = nodeOf('「方案 B」')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    const card = document.querySelector(`[data-node-id="${node.id}"]`)!
    fireEvent.contextMenu(card, { clientX: 100, clientY: 100 })
    expect(document.querySelector('.card-ctx-menu')!.parentElement).toBe(document.body) // portal 到 body
    fireEvent.click(screen.getByText('↕ 调整位置…'))

    expect(screen.getByText('调整位置')).toBeTruthy()
    expect(document.querySelector('.move-popover')).toBeTruthy() // 浮层贴在结点旁
    expect(document.querySelector('.move-popover')!.closest('.canvas-inner')).toBeNull() // 不受画布 transform 影响
    fireEvent.click(screen.getByText('L1-a'))
    fireEvent.click(screen.getByText('移动'))

    const pr2 = useAppStore.getState().pr!
    const root = pr2.blocks[0].nodes.find((n) => n.text.includes('「新功能上线计划」'))!
    const first = pr2.blocks[0].nodes.find((n) => n.id === root.children[0])!
    expect(first.text).toContain('「方案 B」')
  })

  it('移到上一层：作为根追加到末尾', () => {
    const node = nodeOf('2）意识到，没有认识到要做的事')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.contextMenu(document.querySelector(`[data-node-id="${node.id}"]`)!, { clientX: 80, clientY: 80 })
    fireEvent.click(screen.getByText('↕ 调整位置…'))
    fireEvent.click(screen.getByText('移到上一层'))
    fireEvent.click(screen.getByText('作为根结点追加到本块末尾'))
    fireEvent.click(screen.getByText('移动'))

    const pr2 = useAppStore.getState().pr!
    const roots = pr2.blocks[0].roots
    const lastRoot = pr2.blocks[0].nodes.find((n) => n.id === roots[roots.length - 1])!
    expect(lastRoot.text).toContain('2）意识到')
    expect(lastRoot.depth).toBe(-1)
  })

  it('移动到…：选目标 + 「下面」，当前卡片和子树成为目标最后一个子结点', () => {
    const node = nodeOf('对这件事要不要做')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.contextMenu(document.querySelector(`[data-node-id="${node.id}"]`)!, { clientX: 80, clientY: 80 })
    fireEvent.click(screen.getByText('↕ 调整位置…'))
    fireEvent.click(screen.getByText('移动到…'))
    fireEvent.click(screen.getByText('L1-b')) // 「方案 B」
    fireEvent.click(screen.getByText('下面'))
    fireEvent.click(screen.getByText('移动', { selector: '.primary' }))

    const pr2 = useAppStore.getState().pr!
    const moved = pr2.blocks[0].nodes.find((n) => n.text.includes('对这件事要不要做'))!
    const target = pr2.blocks[0].nodes.find((n) => n.text.includes('「方案 B」'))!
    expect(moved.parent).toBe(target.id)
    expect(target.children[target.children.length - 1]).toBe(moved.id)
    expect(pr2.blocks[0].nodes.find((n) => n.text.includes('1）没有意识到的事'))!.parent).toBe(moved.id)
  })

  it('移动到…：跨层任意目标 + 「目标右边」成其后兄弟', () => {
    const node = nodeOf('1）没有意识到的事')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.contextMenu(document.querySelector(`[data-node-id="${node.id}"]`)!, { clientX: 80, clientY: 80 })
    fireEvent.click(screen.getByText('↕ 调整位置…'))
    fireEvent.click(screen.getByText('移动到…'))
    fireEvent.click(screen.getByText('「有明确的判断」做不做')) // 跨层：另一条分支的 L2 结点
    fireEvent.click(screen.getByText('目标右边'))
    fireEvent.click(screen.getByText('移动', { selector: '.primary' }))

    const pr2 = useAppStore.getState().pr!
    const moved = pr2.blocks[0].nodes.find((n) => n.text.includes('1）没有意识到的事'))!
    const target = pr2.blocks[0].nodes.find((n) => n.text.includes('「有明确的判断」'))!
    expect(moved.parent).toBe(target.parent) // 升到目标的层级
    const siblings = pr2.blocks[0].nodes.find((n) => n.id === moved.parent)!.children
    expect(siblings[siblings.indexOf(moved.id) - 1]).toBe(target.id) // 目标紧邻其左
  })

  it('移动到…：「右侧展开」挂到目标右侧（横向子结点，写 〔右侧〕）', () => {
    const node = nodeOf('1）没有意识到的事')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.contextMenu(document.querySelector(`[data-node-id="${node.id}"]`)!, { clientX: 80, clientY: 80 })
    fireEvent.click(screen.getByText('↕ 调整位置…'))
    fireEvent.click(screen.getByText('移动到…'))
    fireEvent.click(screen.getByText('「有明确的判断」做不做'))
    fireEvent.click(screen.getByText('右侧展开'))
    fireEvent.click(screen.getByText('移动', { selector: '.primary' }))

    const pr2 = useAppStore.getState().pr!
    const moved = pr2.blocks[0].nodes.find((n) => n.text.includes('1）没有意识到的事'))!
    const target = pr2.blocks[0].nodes.find((n) => n.text.includes('「有明确的判断」'))!
    expect(moved.parent).toBe(target.id)
    expect(target.children[target.children.length - 1]).toBe(moved.id)
    expect(moved.flags.sideRight).toBe(true)
    expect(useAppStore.getState().lines.some((l) => l.includes('〔右侧〕'))).toBe(true)
  })

  it('移动到…：「左侧展开」挂到目标左侧（写 〔左侧〕）', () => {
    const node = nodeOf('1）没有意识到的事')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.contextMenu(document.querySelector(`[data-node-id="${node.id}"]`)!, { clientX: 80, clientY: 80 })
    fireEvent.click(screen.getByText('↕ 调整位置…'))
    fireEvent.click(screen.getByText('移动到…'))
    fireEvent.click(screen.getByText('「有明确的判断」做不做'))
    fireEvent.click(screen.getByText('左侧展开'))
    fireEvent.click(screen.getByText('移动', { selector: '.primary' }))

    const pr2 = useAppStore.getState().pr!
    const moved = pr2.blocks[0].nodes.find((n) => n.text.includes('1）没有意识到的事'))!
    const target = pr2.blocks[0].nodes.find((n) => n.text.includes('「有明确的判断」'))!
    expect(moved.parent).toBe(target.id)
    expect(moved.flags.sideLeft).toBe(true)
  })

  it('移动到…：候选排除自己与自己的子树', () => {
    const node = nodeOf('2）意识到，没有认识到要做的事') // 有后代：❓候选、检查清单
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.contextMenu(document.querySelector(`[data-node-id="${node.id}"]`)!, { clientX: 80, clientY: 80 })
    fireEvent.click(screen.getByText('↕ 调整位置…'))
    fireEvent.click(screen.getByText('移动到…'))

    const listText = document.querySelector('.move-list')!.textContent ?? ''
    expect(listText).not.toContain('2）意识到，没有认识到要做') // 自己不出现
    expect(listText).not.toContain('检查清单') // 自己的后代不出现
    expect(listText).toContain('有明确的判断') // 其他分支结点在列
  })

  it('增加一层：X 吸收原兄弟', () => {
    const node = nodeOf('2）意识到，没有认识到要做的事')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.contextMenu(document.querySelector(`[data-node-id="${node.id}"]`)!, { clientX: 80, clientY: 80 })
    fireEvent.click(screen.getByText('↕ 调整位置…'))
    fireEvent.click(screen.getByText('增加一层'))
    fireEvent.click(screen.getAllByText('增加一层').at(-1)!) // 确认按钮

    const pr2 = useAppStore.getState().pr!
    const parent = pr2.blocks[0].nodes.find((n) => n.text.includes('对这件事'))!
    const x = pr2.blocks[0].nodes.find((n) => n.text.includes('2）意识到'))!
    expect(parent.children).toEqual([x.id])
    expect(x.children.length).toBeGreaterThan(2)
  })

  it('分离为新树：非根结点成为文末新树根', () => {
    const node = nodeOf('2）意识到，没有认识到要做的事')
    const before = useAppStore.getState().pr!.blocks.length
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.contextMenu(document.querySelector(`[data-node-id="${node.id}"]`)!, { clientX: 80, clientY: 80 })
    fireEvent.click(screen.getByText('⤴ 分离为新树'))
    expect(document.querySelector('.move-popover')?.closest('.move-layer')?.parentElement).toBe(document.body)
    fireEvent.click(screen.getByText('确认分离'))

    const pr2 = useAppStore.getState().pr!
    expect(pr2.blocks.length).toBe(before + 1)
    const last = pr2.blocks[pr2.blocks.length - 1]
    expect(last.nodes.find((n) => n.id === last.roots[0])!.text).toContain('2）意识到')
  })

  it('合并到其他树：弹窗列出其他树与目标结点', () => {
    const node = nodeOf('「有明确的判断」做不做')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.contextMenu(document.querySelector(`[data-node-id="${node.id}"]`)!, { clientX: 80, clientY: 80 })
    fireEvent.click(screen.getByText('⇄ 合并到其他树…'))
    expect(screen.getByText('合并到其他树')).toBeTruthy()
    expect(screen.getByText(/树2/)).toBeTruthy() // 第二棵树
  })
})
