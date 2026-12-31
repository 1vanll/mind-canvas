// @vitest-environment jsdom
// 新建文档：文件名自动 .md，默认存到 MindCanvas/workspace/
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import NewFileDialog from './NewFileDialog'
import { useAppStore } from '../store'

function jsonRes(obj: unknown) { return { status: 200, ok: true, json: async () => obj } as Response }

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/api/file/new')) return jsonRes({ ok: true, path: 'MindCanvas/workspace/我的思考.md', hash: 'h' })
    if (url.includes('/api/tree')) return jsonRes({ files: [] })
    if (url.includes('/api/file?')) return jsonRes({ content: '# 我的思考\n', hash: 'h' })
    return jsonRes({ ok: true, hash: 'h' })
  }))
  useAppStore.setState({ files: [], workspaceDir: 'MindCanvas/workspace', filePath: null, pr: null, lines: [], dialog: 'new' })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('NewFileDialog', () => {
  it('只填文件名：提交 workspace/<文件名>.md', async () => {
    render(<NewFileDialog />)
    fireEvent.change(screen.getByPlaceholderText('如：如何缩短线上故障定位时间'), { target: { value: '我的思考' } })
    fireEvent.click(screen.getByText('创建并打开'))

    await waitFor(() => {
      const call = (fetch as any).mock.calls.find((c: any[]) => String(c[0]).includes('/api/file/new'))
      expect(call).toBeTruthy()
      const body = JSON.parse(call[1].body)
      expect(body.path).toBe('MindCanvas/workspace/我的思考.md')
      expect(body.title).toBe('我的思考')
    })
  })

  it('文件名已带 .md 不会重复叠加', async () => {
    render(<NewFileDialog />)
    fireEvent.change(screen.getByPlaceholderText('如：如何缩短线上故障定位时间'), { target: { value: '带后缀.md' } })
    fireEvent.click(screen.getByText('创建并打开'))
    await waitFor(() => {
      const call = (fetch as any).mock.calls.find((c: any[]) => String(c[0]).includes('/api/file/new'))
      expect(JSON.parse(call[1].body).path).toBe('MindCanvas/workspace/带后缀.md')
    })
  })

  it('自定义 workspaceDir 成为存放目录默认值', () => {
    useAppStore.setState({ workspaceDir: '我的思考' })
    render(<NewFileDialog />)
    expect(screen.getByDisplayValue('我的思考')).toBeTruthy()
  })
})
