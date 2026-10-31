// @vitest-environment jsdom
// 卡片正文 Markdown 渲染：加粗/下划线/链接/代码
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import Card from './Card'
import MarkdownText from './MarkdownText'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const POS = { id: 'p', x: 0, y: 0, w: 230, h: 60 }

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ ok: true }) } as Response)))
  const pr = parseMd('```shell\n「根」\n└─ **加粗** 与 <u>下划线</u> 与 *斜体* 和 [链接](https://example.com) 与 `code`\n```\n')
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'md.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', aligned: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, addingTo: null, aiBusy: false,
  } as any)
})
afterEach(cleanup)

describe('MarkdownText', () => {
  it('渲染加粗、下划线、链接、行内代码；原文不显示星号标签', () => {
    const pr = useAppStore.getState().pr!
    const node = pr.blocks[0].nodes.find((n) => n.text.includes('加粗'))!
    const { container } = render(<Card node={node} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    expect(container.querySelector('strong')?.textContent).toBe('加粗')
    expect(container.querySelector('u')?.textContent).toBe('下划线')
    expect(container.querySelector('em')?.textContent).toBe('斜体')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://example.com')
    expect(container.querySelector('code')?.textContent).toBe('code')
    expect(screen.queryByText(/\*\*加粗\*\*/)).toBeNull() // 不显示原始标记
  })
})

describe('MarkdownText 图片路径映射', () => {
  it('相对 attachments/ 路径改写到同源附件 API；外链与 /api 路径不动', () => {
    const { container } = render(<MarkdownText text={'![](attachments/a.png)'} />)
    const img = container.querySelector('img')!
    expect(img.getAttribute('src')).toBe('/api/attachment?path=attachments%2Fa.png')

    cleanup()
    const { container: c2 } = render(<MarkdownText text={'![x](https://example.com/a.png)'} />)
    expect(c2.querySelector('img')!.getAttribute('src')).toBe('https://example.com/a.png')
  })
})
