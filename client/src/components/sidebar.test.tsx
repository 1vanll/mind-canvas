// @vitest-environment jsdom
// 侧栏只显示 workspace：根文件默认可见，子目录可展开，搜索只搜 workspace
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import FileSidebar from './FileSidebar'
import { useAppStore } from '../store'

const files = [
  'MindCanvas/workspace/a.md',
  'MindCanvas/workspace/Invest/b.md',
  'MindCanvas/workspace/Invest/量化价投/c.md',
  'Other/outside.md',
]

function jsonRes(obj: unknown) {
  return { status: 200, ok: true, json: async () => obj } as Response
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/api/file/rename')) {
      return jsonRes({ ok: true, path: 'MindCanvas/workspace/新a.md' })
    }
    return jsonRes({ files })
  }))
  useAppStore.setState({ files, workspaceDir: 'MindCanvas/workspace', filePath: null, lastFile: null })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('FileSidebar 只显示 workspace', () => {
  it('workspace 根默认展开：根文件可见；子目录默认收起；workspace 外文件不显示', () => {
    render(<FileSidebar />)
    expect(screen.getByText('a')).toBeTruthy() // workspace 根文件默认可见
    expect(screen.getByText('Invest')).toBeTruthy()
    expect(screen.queryByText('b')).toBeNull() // 子目录收起
    expect(screen.queryByText('outside')).toBeNull() // workspace 外不显示
    expect(screen.queryByText('Other')).toBeNull()

    fireEvent.click(screen.getByText('Invest'))
    expect(screen.getByText('b')).toBeTruthy()
    expect(screen.getByText('量化价投')).toBeTruthy()
    expect(screen.queryByText('c')).toBeNull()

    fireEvent.click(screen.getByText('量化价投'))
    expect(screen.getByText('c')).toBeTruthy()
  })

  it('搜索只搜 workspace 内的文件', () => {
    render(<FileSidebar />)
    const input = screen.getByPlaceholderText('搜索文件名…')
    fireEvent.change(input, { target: { value: '量化' } })
    expect(screen.getByText('Invest/量化价投/c')).toBeTruthy()
    expect(screen.queryByText('outside')).toBeNull()

    fireEvent.change(input, { target: { value: 'outside' } })
    expect(screen.queryByText('outside')).toBeNull()
  })

  it('右键文件 → 重命名：请求体带原路径与新文件名', async () => {
    render(<FileSidebar />)
    const item = screen.getByText('a')
    fireEvent.contextMenu(item, { clientX: 60, clientY: 60 })
    fireEvent.click(screen.getByText('✎ 重命名…'))

    const input = document.querySelector('.rename-input') as HTMLInputElement
    expect(input.value).toBe('a')
    fireEvent.change(input, { target: { value: '新a' } })
    fireEvent.click(screen.getByRole('button', { name: '重命名' }))

    await waitFor(() => {
      const call = (fetch as any).mock.calls.find((c: any[]) => String(c[0]).includes('/api/file/rename'))
      const body = JSON.parse(call[1].body)
      expect(body.path).toBe('MindCanvas/workspace/a.md')
      expect(body.newName).toBe('新a')
    })
  })

  it('自定义 workspaceDir：只显示配置目录下的文件', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ files: ['我的思考/独立.md', 'Other/outside.md'] })))
    useAppStore.setState({ workspaceDir: '我的思考', files: ['我的思考/独立.md'] })
    render(<FileSidebar />)
    expect(await screen.findByText('独立')).toBeTruthy()
    expect(screen.queryByText('outside')).toBeNull() // 配置目录之外不显示
  })
})
