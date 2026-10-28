// @vitest-environment jsdom
// 侧栏只显示 workspace：根文件默认可见，子目录可展开，搜索只搜 workspace
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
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
  vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ files })))
  useAppStore.setState({ files, filePath: null, lastFile: null })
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
})
