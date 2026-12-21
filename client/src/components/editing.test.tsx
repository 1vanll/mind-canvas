// @vitest-environment jsdom
// 编辑卡片：再次双击退出；点空白画布退出；编辑框高度跟卡片一致
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const md = '```shell\n「根」\n└─ 卡片内容\n```\n'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true, hash: 'h' }) } as Response)))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'edit.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], editingId: null,
    addingTo: null, aiBusy: false, streamText: null, streamAction: null,
    checkDraft: null, treeDraft: null,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function editor() { return document.querySelector('.card-edit') as HTMLTextAreaElement | null }

describe('卡片编辑交互', () => {
  it('点击进入编辑；再次双击退出；编辑框高度不小于卡片可用高度', () => {
    render(<Canvas />)
    const text = document.querySelector('.card-text') as HTMLElement
    fireEvent.doubleClick(text)
    const ta = editor()!
    expect(ta).toBeTruthy()
    expect(ta.style.height).toBe('100%')
    expect(ta.style.minHeight).toBe('0')

    fireEvent.doubleClick(ta)
    expect(editor()).toBeNull()
    expect(useAppStore.getState().editingId).toBeNull()
  })

  it('点击旁边空白画布退出编辑', () => {
    render(<Canvas />)
    fireEvent.doubleClick(document.querySelector('.card-text') as HTMLElement)
    expect(editor()).toBeTruthy()
    fireEvent.mouseDown(document.querySelector('.canvas-viewport')!, { clientX: 900, clientY: 700 })
    expect(editor()).toBeNull()
    expect(useAppStore.getState().editingId).toBeNull()
  })

  it('编辑时 Ctrl+B 对选中内容加粗；再按一次取消', async () => {
    render(<Canvas />)
    const textEl = [...document.querySelectorAll('.card-text')].find((e) => e.textContent?.includes('卡片内容')) as HTMLElement
    fireEvent.doubleClick(textEl)
    const ta = editor()!
    ta.setSelectionRange(0, 4) // 选中「卡片内容」
    fireEvent.keyDown(ta, { key: 'b', ctrlKey: true })
    await waitFor(() => expect(ta.value).toContain('**卡片内容**'))

    // 再按一次取消加粗（选中的是加粗内部文字）
    ta.setSelectionRange(2, 6)
    fireEvent.keyDown(ta, { key: 'b', ctrlKey: true })
    await waitFor(() => expect(ta.value).toBe('卡片内容'))
  })

  it('编辑时 Ctrl/Cmd+U 对选中内容加下划线；再按一次取消', async () => {
    render(<Canvas />)
    const textEl = [...document.querySelectorAll('.card-text')].find((e) => e.textContent?.includes('卡片内容')) as HTMLElement
    fireEvent.doubleClick(textEl)
    const ta = editor()!
    ta.setSelectionRange(0, 4) // 选中「卡片内容」
    fireEvent.keyDown(ta, { key: 'u', metaKey: true })
    await waitFor(() => expect(ta.value).toContain('<u>卡片内容</u>'))

    // 再按一次取消下划线（选中的是 <u> 内部文字）
    ta.setSelectionRange(3, 7)
    fireEvent.keyDown(ta, { key: 'u', metaKey: true })
    await waitFor(() => expect(ta.value).toBe('卡片内容'))
  })

  it('编辑时 Ctrl/Cmd+I 对选中内容加斜体（*…*）；再按一次取消', async () => {
    render(<Canvas />)
    const textEl = [...document.querySelectorAll('.card-text')].find((e) => e.textContent?.includes('卡片内容')) as HTMLElement
    fireEvent.doubleClick(textEl)
    const ta = editor()!
    ta.setSelectionRange(0, 4) // 选中「卡片内容」
    fireEvent.keyDown(ta, { key: 'i', metaKey: true })
    await waitFor(() => expect(ta.value).toContain('*卡片内容*'))

    // 再按一次取消斜体（选中的是 * 内部文字）
    ta.setSelectionRange(1, 5)
    fireEvent.keyDown(ta, { key: 'i', metaKey: true })
    await waitFor(() => expect(ta.value).toBe('卡片内容'))
  })

  it('编辑时 Ctrl/Cmd+I 与加粗兼容：**加粗** 内按 I → ***粗斜体***；再按恢复 **加粗**', async () => {
    render(<Canvas />)
    const textEl = [...document.querySelectorAll('.card-text')].find((e) => e.textContent?.includes('卡片内容')) as HTMLElement
    fireEvent.doubleClick(textEl)
    const ta = editor()!
    ta.setSelectionRange(0, 4)
    fireEvent.keyDown(ta, { key: 'b', ctrlKey: true })
    await waitFor(() => expect(ta.value).toBe('**卡片内容**'))

    ta.setSelectionRange(2, 6) // 选中 ** 内部的「卡片内容」
    fireEvent.keyDown(ta, { key: 'i', metaKey: true })
    await waitFor(() => expect(ta.value).toBe('***卡片内容***'))

    ta.setSelectionRange(3, 7)
    fireEvent.keyDown(ta, { key: 'i', metaKey: true })
    await waitFor(() => expect(ta.value).toBe('**卡片内容**'))
  })

  it('编辑时滚轮滚动卡片内容，不平移画布', () => {
    render(<Canvas />)
    fireEvent.doubleClick(document.querySelector('.card-text') as HTMLElement)
    const ta = editor()!
    const inner = document.querySelector('.canvas-inner') as HTMLElement
    const before = inner.style.transform
    fireEvent.wheel(ta, { deltaY: 120 })
    expect(inner.style.transform).toBe(before) // 画布没有平移
  })

  it('编辑输入多行：后续行成为续行，内容不丢失', () => {
    render(<Canvas />)
    fireEvent.doubleClick(document.querySelector('.card-text') as HTMLElement)
    const ta = editor()!
    fireEvent.change(ta, { target: { value: '第一行\n第二行' } })
    fireEvent.doubleClick(ta)

    const node = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text === '第一行')!
    expect(node).toBeTruthy()
    expect(node.contLines.length).toBe(1)
    expect(useAppStore.getState().lines[node.contLines[0]]).toContain('第二行')
    expect(document.querySelector('.card-text')!.textContent).toContain('第二行')
  })

  it('箭头开启下一行；↓ 右侧内容再下一行；手动换行不被合并', () => {
    const pr = parseMd('```shell\n「根」\n└─ A → B ↓ C 👉 D\n```\n')
    useAppStore.setState({ pr, lines: pr.lines })
    render(<Canvas />)
    const target = [...document.querySelectorAll('.card-text')].find((e) => e.textContent?.includes('A'))!
    expect(target.textContent).toContain('A\n→ B\n↓\nC\n👉 D')
  })

  it('单独一行的 ↓ 作为卡片内容显示，不被吞成边标签', () => {
    const pr = parseMd('```shell\n「根」\n└─ A\n   ↓\n```\n')
    useAppStore.setState({ pr, lines: pr.lines })
    render(<Canvas />)
    const target = [...document.querySelectorAll('.card-text')].find((e) => e.textContent?.includes('A'))!
    expect(target.textContent).toContain('↓')
  })

  it('点击空白画布取消选中', () => {
    render(<Canvas />)
    const text = document.querySelector('.card-text') as HTMLElement
    fireEvent.click(text)
    expect(useAppStore.getState().selectedId).toBeTruthy()
    const vp = document.querySelector('.canvas-viewport') as HTMLElement
    fireEvent.mouseDown(vp, { clientX: 900, clientY: 700 })
    fireEvent.mouseUp(vp)
    expect(useAppStore.getState().selectedId).toBeNull()
    expect(document.querySelector('.card-selected')).toBeNull()
  })

  it('空白行在卡片里保留为独立空行', () => {
    const pr = parseMd('```shell\n「根」\n└─ 第一行\n    \n   第二行\n```\n')
    useAppStore.setState({ pr, lines: pr.lines })
    render(<Canvas />)
    const card = [...document.querySelectorAll('.card')].find((c) => c.textContent?.includes('第一行'))!
    const conts = card.querySelectorAll('.card-cont')
    expect(conts.length).toBe(2)
    expect(conts[0].textContent).toContain(' ')
    expect(conts[1].textContent).toContain('第二行')
  })

  it('悬停工具栏设置对齐：居中/居右写入标记并作用于正文', async () => {
    render(<Canvas />)
    const cardText = () => [...document.querySelectorAll('.card-text')].find((e) => e.textContent?.includes('卡片内容')) as HTMLElement
    const card = cardText().closest('.card') as HTMLElement
    fireEvent.click(card.querySelector('.align-btn[title="居中"]')!)

    await waitFor(() => {
      const node = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text.startsWith('卡片内容'))!
      expect(node.flags.alignCenter).toBe(true)
      expect(cardText().style.textAlign).toBe('center')
    })

    const card2 = cardText().closest('.card') as HTMLElement
    fireEvent.click(card2.querySelector('.align-btn[title="居右"]')!)
    await waitFor(() => {
      const node = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text.startsWith('卡片内容'))!
      expect(node.flags.alignRight).toBe(true)
      expect(cardText().style.textAlign).toBe('right')
    })
  })

  it('已经以箭头开头的行保持原样，不重复断行', () => {
    const pr = parseMd('```shell\n「根」\n└─ A → B\n   → 手动续行\n```\n')
    useAppStore.setState({ pr, lines: pr.lines })
    render(<Canvas />)
    const target = [...document.querySelectorAll('.card-text')].find((e) => e.textContent?.includes('A'))!
    expect(target.textContent).toContain('→ 手动续行')
  })

  it('双击箭头设置/删除当前卡片的入边标签（无标签也能添加）', async () => {
    render(<Canvas />)
    const edgeFor = (text: string) => {
      const n = useAppStore.getState().pr!.blocks[0].nodes.find((x) => x.text.startsWith(text))!
      return document.querySelector(`.edge-hit[data-edge-to="${n.id}"]`) as Element
    }

    fireEvent.doubleClick(edgeFor('卡片内容'), { clientX: 100, clientY: 100 })
    expect(screen.getByText('分叉标签')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '展开' }))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      const n = useAppStore.getState().pr!.blocks[0].nodes.find((x) => x.text.startsWith('卡片内容'))!
      expect(n.edgeLabel).toBe('展开')
    })

    fireEvent.doubleClick(edgeFor('卡片内容'), { clientX: 100, clientY: 100 })
    fireEvent.click(screen.getByRole('button', { name: '无' }))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      const n = useAppStore.getState().pr!.blocks[0].nodes.find((x) => x.text.startsWith('卡片内容'))!
      expect(n.edgeLabel).toBeUndefined()
    })
  })
})

describe('双击箭头设置分叉线颜色', () => {
  it('选「蓝」保存：源结点（父）写 〔分叉蓝〕 标记，子结点自身分叉默认', async () => {
    render(<Canvas />)
    const child = useAppStore.getState().pr!.blocks[0].nodes.find((x) => x.text.startsWith('卡片内容'))!
    fireEvent.doubleClick(document.querySelector(`.edge-hit[data-edge-to="${child.id}"]`)!, { clientX: 100, clientY: 100 })
    fireEvent.click(screen.getByRole('button', { name: '蓝' }))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      const s = useAppStore.getState()
      const root = s.pr!.blocks[0].nodes.find((x) => x.text.startsWith('「根」'))!
      expect(root.flags.forkColor).toBe('blue')
      expect(s.lines.some((l) => l.includes('〔分叉蓝〕'))).toBe(true)
    })
  })

  it('设为「默认」保存：清除分叉颜色标记', async () => {
    const pr = parseMd('```shell\n「根」 〔分叉红〕\n└─ 卡片内容\n```\n')
    useAppStore.setState({ pr, lines: pr.lines, view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>() })
    render(<Canvas />)
    const child = useAppStore.getState().pr!.blocks[0].nodes.find((x) => x.text.startsWith('卡片内容'))!
    fireEvent.doubleClick(document.querySelector(`.edge-hit[data-edge-to="${child.id}"]`)!, { clientX: 100, clientY: 100 })
    fireEvent.click(screen.getByRole('button', { name: '默认' }))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      const s = useAppStore.getState()
      const root = s.pr!.blocks[0].nodes.find((x) => x.text.startsWith('「根」'))!
      expect(root.flags.forkColor).toBeFalsy()
      expect(s.lines.some((l) => l.includes('〔分叉'))).toBe(false)
    })
  })
})
