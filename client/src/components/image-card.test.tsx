// @vitest-environment jsdom
// 图片结点渲染：主行是图片引用 → <img>；说明按 〔文在上〕 排在图上/图下
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import Card from './Card'
import Canvas from './Canvas'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const POS = { id: 'p', x: 0, y: 0, w: 320, h: 240 }

function setup(md: string) {
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'i.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], editingId: null, addingTo: null,
    aiBusy: false, streamText: null, streamAction: null, checkDraft: null, treeDraft: null, regenTarget: null,
  })
  return pr.blocks[0].nodes.find((n) => n.text.includes('attachments/'))!
}

beforeEach(() => { localStorage.clear() })
afterEach(cleanup)

describe('图片结点渲染', () => {
  it('纯图卡：渲染 img.card-image，src 指向同源附件 API', () => {
    const node = setup('```shell\n「根」\n└─ ![](attachments/a.png)\n```\n')
    const { container } = render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    const img = container.querySelector('img.card-image') as HTMLImageElement
    expect(img).toBeTruthy()
    expect(img.getAttribute('src')).toBe('/api/attachment?path=attachments%2Fa.png')
    expect(container.querySelectorAll('.card-cont').length).toBe(0)
  })

  it('默认说明在图下：说明节点排在 img 之后', () => {
    const node = setup('```shell\n「根」\n└─ ![](attachments/a.png)\n   → 登录失败的报错\n```\n')
    const { container } = render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    const img = container.querySelector('img.card-image')!
    const cap = screen.getByText(/登录失败的报错/)
    // compareDocumentPosition: FOLLOWING = 4
    expect(img.compareDocumentPosition(cap) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('〔文在上〕：说明排在 img 之前', () => {
    const node = setup('```shell\n「根」\n└─ ![](attachments/a.png) 〔文在上〕\n   → 说明在上\n```\n')
    const { container } = render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    const img = container.querySelector('img.card-image')!
    const cap = screen.getByText(/说明在上/)
    expect(img.compareDocumentPosition(cap) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
  })

  it('图片加载失败 → 显示缺失占位', () => {
    const node = setup('```shell\n「根」\n└─ ![](attachments/缺.png)\n```\n')
    const { container } = render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.error(container.querySelector('img.card-image')!)
    expect(screen.getByText(/图片缺失/)).toBeTruthy()
  })
})

describe('说明位置切换按钮', () => {
  it('点工具按钮写入 〔文在上〕，再点移除', () => {
    const node = setup('```shell\n「根」\n└─ ![](attachments/a.png)\n   → 说明\n```\n')
    render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.click(screen.getByTitle('说明放图上方'))
    let line = useAppStore.getState().lines.find((l) => l.includes('attachments/a.png'))!
    expect(line).toContain('〔文在上〕')

    // 重新解析后的结点再点一次
    const again = useAppStore.getState().pr!.blocks[0].nodes.find((n) => n.text.includes('attachments/a.png'))!
    cleanup()
    render(<Card node={again} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.click(screen.getByTitle('说明放图下方'))
    line = useAppStore.getState().lines.find((l) => l.includes('attachments/a.png'))!
    expect(line).not.toContain('〔文在上〕')
  })
})

describe('编辑器与说明位置标记（CR 修复）', () => {
  it('编辑器不显示 〔文在上〕；编辑保存后行尾只有一个标记', () => {
    const node = setup('```shell\n「根」\n└─ ![](attachments/a.png) 〔文在上〕\n   → 旧说明\n```\n')
    const { container } = render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)
    fireEvent.doubleClick(container.querySelector('.card-text')!)
    const ta = container.querySelector('textarea.card-edit') as HTMLTextAreaElement
    expect(ta.value).not.toContain('〔文在上〕')

    fireEvent.change(ta, { target: { value: '![](attachments/a.png)\n→ 新说明' } })
    fireEvent.keyDown(ta, { key: 'Enter' })

    const line = useAppStore.getState().lines.find((l) => l.includes('attachments/a.png'))!
    expect(line.match(/〔文在上〕/g)?.length).toBe(1)
    expect(useAppStore.getState().lines.some((l) => l.includes('新说明'))).toBe(true)
  })
})

describe('图片结点缩放', () => {
  it('拖动右下角等比缩放：横向拖也会同步放大高度（图片随卡片放大）', () => {
    const node = setup('```shell\n「根」\n└─ ![](attachments/a.png)\n```\n')
    const onResize = vi.fn()
    const { container } = render(
      <Card node={node} pos={{ id: 'p', x: 0, y: 0, w: 320, h: 148 }} collapsed={false} descendantCount={0} onToggle={() => {}} onResize={onResize} />,
    )
    const handle = container.querySelector('.card-resize')!
    fireEvent.mouseDown(handle, { clientX: 0, clientY: 0 })
    fireEvent.mouseMove(window, { clientX: 160, clientY: 0 })
    fireEvent.mouseUp(window)
    expect(onResize).toHaveBeenCalledWith({ w: 480, h: 222 }) // 148/320 * 480 = 222
  })

  it('普通文字卡片仍可自由调宽高（不强制等比）', () => {
    const pr = parseMd('```shell\n「根」\n└─ 文字卡\n```\n')
    useAppStore.setState({ pr, lines: pr.lines, filePath: 'i.md', hash: 'h', dirty: false } as never)
    const node = pr.blocks[0].nodes.find((n) => n.text === '文字卡')!
    const onResize = vi.fn()
    const { container } = render(
      <Card node={node} pos={{ id: 'p', x: 0, y: 0, w: 280, h: 80 }} collapsed={false} descendantCount={0} onToggle={() => {}} onResize={onResize} />,
    )
    const handle = container.querySelector('.card-resize')!
    fireEvent.mouseDown(handle, { clientX: 0, clientY: 0 })
    fireEvent.mouseMove(window, { clientX: 100, clientY: 5 })
    fireEvent.mouseUp(window)
    expect(onResize).toHaveBeenCalledWith({ w: 380, h: 85 })
  })
})

describe('图片结点自动高度跟随图片比例', () => {
  it('即使传入固定高度 / autoFit=false，图片卡仍保持 auto 高度（去掉上下留白）', () => {
    const node = setup('```shell\n「根」\n└─ ![](attachments/a.png)\n```\n')
    const { container } = render(
      <Card node={node} pos={{ id: 'p', x: 0, y: 0, w: 480, h: 360 }} autoFit={false} collapsed={false} descendantCount={0} onToggle={() => {}} />,
    )
    const card = container.querySelector('.card') as HTMLElement
    expect(card.className).toContain('card-auto')
    expect(card.style.height).toBe('auto')
    expect(card.style.width).toBe('480px')
  })
})

describe('图片清晰度上限（原图 1:1）', () => {
  function loadWithNatural(img: HTMLImageElement, naturalWidth: number) {
    Object.defineProperty(img, 'naturalWidth', { value: naturalWidth, configurable: true })
    fireEvent.load(img)
  }

  it('图片加载后按原图宽设 maxWidth 并居中：卡片再宽也不把图片拉伸超过原图像素', () => {
    const node = setup('```shell\n「根」\n└─ ![](attachments/a.png)\n```\n')
    const { container } = render(
      <Card node={node} pos={{ id: 'p', x: 0, y: 0, w: 700, h: 240 }} collapsed={false} descendantCount={0} onToggle={() => {}} />,
    )
    const img = container.querySelector('img.card-image') as HTMLImageElement
    loadWithNatural(img, 526)
    expect(img.style.maxWidth).toBe('526px')
    expect(img.style.alignSelf).toBe('center')
  })

  it('拖动放大图片卡：宽度钳制在原图 1:1（原图宽 + 卡片左右 padding/border 30），拖不过原图', () => {
    const node = setup('```shell\n「根」\n└─ ![](attachments/a.png)\n```\n')
    const onResize = vi.fn()
    const { container } = render(
      <Card node={node} pos={{ id: 'p', x: 0, y: 0, w: 320, h: 148 }} collapsed={false} descendantCount={0} onToggle={() => {}} onResize={onResize} />,
    )
    const img = container.querySelector('img.card-image') as HTMLImageElement
    loadWithNatural(img, 526)
    const handle = container.querySelector('.card-resize')!
    fireEvent.mouseDown(handle, { clientX: 0, clientY: 0 })
    fireEvent.mouseMove(window, { clientX: 600, clientY: 0 }) // 想拖到 920 宽
    fireEvent.mouseUp(window)
    expect(onResize).toHaveBeenCalledWith({ w: 556, h: Math.round(556 * (148 / 320)) }) // 526 + 30 = 556
  })

  it('未手动调尺寸：加载后按原图 1:1 回报自动宽度（原图宽 + 30），超大原图封顶 560', () => {
    const node = setup('```shell\n「根」\n└─ ![](attachments/a.png)\n```\n')
    const onAutoWidth = vi.fn()
    const { container } = render(
      <Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} autoFit onAutoWidth={onAutoWidth} />,
    )
    loadWithNatural(container.querySelector('img.card-image') as HTMLImageElement, 526)
    expect(onAutoWidth).toHaveBeenLastCalledWith(556)

    cleanup()
    const node2 = setup('```shell\n「根」\n└─ ![](attachments/big.png)\n```\n')
    const onAutoWidth2 = vi.fn()
    const r2 = render(
      <Card node={node2} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} autoFit onAutoWidth={onAutoWidth2} />,
    )
    loadWithNatural(r2.container.querySelector('img.card-image') as HTMLImageElement, 1200)
    expect(onAutoWidth2).toHaveBeenLastCalledWith(560)
  })

  it('Canvas 接线：图片加载后按自动宽度重新排布卡片（526 → 卡片 556 宽）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true }) } as Response)))
    const md = '```shell\n「根」\n└─ ![](attachments/a.png)\n```\n'
    const pr = parseMd(md)
    useAppStore.setState({
      pr, lines: pr.lines, filePath: 'autoimg.md', hash: 'h', dirty: false,
      view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(), collapsedSides: {},
      error: null, selectedId: null, selectedIds: [], editingId: null, addingTo: null,
      aiBusy: false, streamText: null, streamAction: null, checkDraft: null, treeDraft: null, regenTarget: null,
    } as never)
    const { container } = render(<Canvas />)
    const img = container.querySelector('img.card-image') as HTMLImageElement
    loadWithNatural(img, 526)
    await waitFor(() => {
      const card = container.querySelector('img.card-image')!.closest('.card') as HTMLElement
      expect(card.style.width).toBe('556px')
    })
    vi.unstubAllGlobals()
  })
})
