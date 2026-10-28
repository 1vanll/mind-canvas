// @vitest-environment jsdom
// 侧栏：目录分级展开/折叠 + 文件名搜索
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import FileSidebar from './FileSidebar'
import { useAppStore } from '../store'

const files = ['a.md', 'Invest/b.md', 'Invest/量化价投/c.md']

function jsonRes(obj: unknown) {
  return { status: 200, ok: true, json: async () => obj } as Response
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ files })))
  useAppStore.setState({ files, filePath: null, lastFile: null })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('FileSidebar 目录分级', () => {
  it('一级目录默认展开、二级折叠；点击展开后出现文件', () => {
    render(<FileSidebar />)
    expect(screen.getByText('Invest')).toBeTruthy()
    expect(screen.getByText('b')).toBeTruthy() // 一级目录默认展开
    expect(screen.queryByText('c')).toBeNull() // 二级折叠

    fireEvent.click(screen.getByText('量化价投'))
    expect(screen.getByText('c')).toBeTruthy()
  })

  it('搜索：输入文件名后平铺匹配结果，清空恢复目录树', () => {
    render(<FileSidebar />)
    const input = screen.getByPlaceholderText('搜索文件名…')
    fireEvent.change(input, { target: { value: '量化' } })
    expect(screen.getByText('Invest/量化价投/c')).toBeTruthy()
    expect(screen.queryByText('Invest')).toBeNull() // 搜索态不显示目录树

    fireEvent.change(input, { target: { value: '' } })
    expect(screen.getByText('Invest')).toBeTruthy()
  })
})
