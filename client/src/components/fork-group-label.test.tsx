// @vitest-environment jsdom
// 统一分叉名：双击连线弹窗切换范围 → 写父结点标记 → 画在分叉线之间；与单条标签互斥
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { forkGroupPoint } from './Edges'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const MD = '```shell\n「根」\n├─ A\n├─ B\n└─ C\n```\n'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true, hash: 'h' }) } as Response)))
  const pr = parseMd(MD)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'fork-group.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'center', collapsed: new Set<string>(), collapsedSides: {},
    error: null, selectedId: null, selectedIds: [], editingId: null,
    addingTo: null, aiBusy: false, streamText: null, streamAction: null,
    checkDraft: null, treeDraft: null, converge: null,
  } as never)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const edgeFor = (text: string) => {
  const n = useAppStore.getState().pr!.blocks[0].nodes.find((x) => x.text.startsWith(text))!
  return document.querySelector(`.edge-hit[data-edge-to="${n.id}"]`) as Element
}

describe('统一分叉名 UI', () => {
  it('双击边 → 选「所有垂直分叉」→ 保存：写父结点〔下分叉名〕并在分叉线之间画一个统一名', async () => {
    render(<Canvas />)
    fireEvent.doubleClick(edgeFor('A'), { clientX: 100, clientY: 100 })
    expect(screen.getByText('分叉标签')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /该结点所有垂直分叉（3 条）/ }))
    fireEvent.change(screen.getByPlaceholderText('或输入自定义文字…'), { target: { value: '归因' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() => {
      const s = useAppStore.getState()
      const root = s.pr!.blocks[0].nodes.find((n) => n.text.startsWith('「根」'))!
      expect(root.flags.forkLabelDown).toBe('归因')
      expect(s.lines.some((l) => l.includes('〔下分叉名:归因〕'))).toBe(true)
    })
    const group = document.querySelectorAll('.edge-group-label')
    expect(group).toHaveLength(1)
    expect(group[0].textContent).toBe('归因')
    // 单独边标签不显示
    expect(document.querySelectorAll('.edge-label-badge')).toHaveLength(0)
    expect(document.body.textContent).not.toContain('下分叉名')
  })

  it('双击统一名 → 切回「仅这条边」保存：清掉父结点统一名，恢复单条标签', async () => {
    const md = '```shell\n「根」 〔下分叉名:归因〕\n├─ A\n├─ B\n└─ C\n```\n'
    const pr = parseMd(md)
    useAppStore.setState({ pr, lines: pr.lines } as never)
    render(<Canvas />)
    const group = document.querySelector('.edge-group-label') as Element
    expect(group).toBeTruthy()
    fireEvent.doubleClick(group, { clientX: 100, clientY: 100 })
    const input = screen.getByPlaceholderText('或输入自定义文字…') as HTMLInputElement
    expect(input.value).toBe('归因')
    fireEvent.click(screen.getByRole('button', { name: '仅这条边' }))
    fireEvent.change(input, { target: { value: '展开' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() => {
      const s = useAppStore.getState()
      const root = s.pr!.blocks[0].nodes.find((n) => n.text.startsWith('「根」'))!
      const a = s.pr!.blocks[0].nodes.find((n) => n.text.startsWith('A'))!
      expect(root.flags.forkLabelDown).toBeUndefined()
      expect(a.edgeLabel).toBe('展开')
    })
    expect(document.querySelector('.edge-group-label')).toBeNull()
    expect(document.querySelectorAll('.edge-label-badge').length).toBe(1)
  })

  it('左/右横向层级各自可设统一名；选项按组内条数出现', async () => {
    const md = '```shell\n「根」\n├─ A\n├─ B\n├─ C 〔右侧〕\n└─ D 〔右侧〕\n```\n'
    const pr = parseMd(md)
    useAppStore.setState({ pr, lines: pr.lines } as never)
    render(<Canvas />)
    fireEvent.doubleClick(edgeFor('C'), { clientX: 100, clientY: 100 })
    expect(screen.getByRole('button', { name: /该结点所有垂直分叉（2 条）/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /该结点所有右侧横向分叉（2 条）/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /左侧横向分叉/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /该结点所有右侧横向分叉（2 条）/ }))
    fireEvent.change(screen.getByPlaceholderText('或输入自定义文字…'), { target: { value: '右因' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      const root = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text.startsWith('「根」'))!
      expect(root.flags.forkLabelRight).toBe('右因')
    })
    const group = document.querySelector('.edge-group-label') as Element
    expect(group?.textContent).toBe('右因')
    expect(group?.getAttribute('data-fork-scope')).toBe('right')
  })
})

describe('统一分叉名锚点位置', () => {
  it('垂直分叉统一名紧贴父卡底部（分叉线起点之间），不落在下方空白正中', () => {
    const p = { id: 'p', x: 0, y: 0, w: 280, h: 80 }
    const kids = [
      { id: 'c1', x: -120, y: 300, w: 280, h: 80 },
      { id: 'c2', x: 320, y: 300, w: 280, h: 80 },
    ]
    const pt = forkGroupPoint(p, kids, 'down', 'TB')
    expect(pt.x).toBe(140) // 父卡水平中心
    const dy = pt.y - (p.y + p.h)
    expect(dy).toBeGreaterThanOrEqual(8)
    expect(dy).toBeLessThanOrEqual(20) // 紧贴父卡底部的分叉起点，而不是 gap/2=110 的空白中间
  })

  it('LR 垂直分叉统一名紧贴父卡右侧起点', () => {
    const p = { id: 'p', x: 0, y: 0, w: 280, h: 80 }
    const kids = [
      { id: 'c1', x: 500, y: -100, w: 280, h: 80 },
      { id: 'c2', x: 500, y: 200, w: 280, h: 80 },
    ]
    const pt = forkGroupPoint(p, kids, 'down', 'LR')
    expect(pt.y).toBe(40)
    const dx = pt.x - (p.x + p.w)
    expect(dx).toBeGreaterThanOrEqual(8)
    expect(dx).toBeLessThanOrEqual(20)
  })
})

describe('统一分叉名范围计数排除汇聚结点', () => {
  it('父卡有 3 个普通子卡 + 1 个汇聚结点时，垂直分叉统一名显示 3 条', () => {
    const md = '```shell\n「根」\n├─ A 〔#a1〕\n├─ B 〔#b2〕\n├─ C\n└─ N 〔汇聚 #a1 #b2〕\n```\n'
    const pr = parseMd(md)
    useAppStore.setState({ pr, lines: pr.lines } as never)
    render(<Canvas />)
    fireEvent.doubleClick(edgeFor('C'), { clientX: 100, clientY: 100 })
    expect(screen.getByRole('button', { name: /该结点所有垂直分叉（3 条）/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /垂直分叉（4 条）/ })).toBeNull()
  })
})
