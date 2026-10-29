// @vitest-environment jsdom
// 回到页面：自动恢复上次打开的文件（浏览器挂起/丢弃标签页后）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, waitFor, cleanup } from '@testing-library/react'
import App from './App'
import { useAppStore } from './store'

const path = 'MindCanvas/workspace/恢复.md'
const md = '```shell\n「恢复的根」\n└─ 卡片\n```\n'

function jsonRes(obj: unknown, status = 200) {
  return { status, ok: status < 400, json: async () => obj } as Response
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('td:lastFile', path)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/api/tree')) return jsonRes({ files: [path] })
    if (url.includes('/api/file?')) return jsonRes({ content: md, hash: 'h' })
    return jsonRes({ ok: true, hash: 'h' })
  }))
  useAppStore.setState({
    files: [], filePath: null, pr: null, lines: [], hash: null, dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, selectedIds: [], editingId: null,
    addingTo: null, aiBusy: false, streamText: null, streamAction: null,
    checkDraft: null, treeDraft: null, dialog: null, lastFile: path,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('启动恢复', () => {
  it('刷新/回到页面后自动打开上次文件', async () => {
    render(<App />)
    await waitFor(() => expect(useAppStore.getState().filePath).toBe(path))
    expect(useAppStore.getState().pr!.blocks[0].nodes[0].text).toBe('「恢复的根」')
  })
})
