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
  it('目录默认全部收起；点击一级目录出现文件，再点二级目录出现深层文件', () => {
    render(<FileSidebar />)
    expect(screen.getByText('Invest')).toBeTruthy()
    expect(screen.queryByText('b')).toBeNull() // 默认收起
    expect(screen.queryByText('量化价投')).toBeNull()

    fireEvent.click(screen.getByText('Invest'))
    expect(screen.getByText('b')).toBeTruthy()
    expect(screen.getByText('量化价投')).toBeTruthy()
    expect(screen.queryByText('c')).toBeNull() // 二级仍收起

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
