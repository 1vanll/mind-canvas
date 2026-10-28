// 全局状态（zustand）：文件装载/行编辑/保存冲突/视图切换/折叠集合
// 数据唯一事实是 lines（文件行数组）；pr 是它的解析视图，任何行变更后重建

import { create } from 'zustand'
import { api, ApiError } from './api'
import { parseMd, serializeMd, type ParseResult } from './lib/tree'

export type ViewMode = 'canvas' | 'markdown'
export type LayoutDir = 'TB' | 'LR'

interface AppState {
  files: string[]
  filePath: string | null
  pr: ParseResult | null
  lines: string[]
  hash: string | null
  dirty: boolean
  view: ViewMode
  dir: LayoutDir
  collapsed: Set<string>
  saving: boolean
  aiBusy: boolean
  error: string | null // 'conflict' | 'save-failed' | 'ai:cli-missing' ...
  loadFiles(): Promise<void>
  openFile(path: string): Promise<void>
  save(): Promise<boolean>
  applyLines(mut: (lines: string[], pr: ParseResult) => string[], opts?: { autosave?: boolean }): void
  setMarkdownAll(text: string): void
  setView(v: ViewMode): void
  setDir(d: LayoutDir): void
  toggleCollapse(id: string): void
  clearError(): void
}

export const useAppStore = create<AppState>((set, get) => ({
  files: [],
  filePath: null,
  pr: null,
  lines: [],
  hash: null,
  dirty: false,
  view: 'canvas',
  dir: 'TB',
  collapsed: new Set<string>(),
  saving: false,
  aiBusy: false,
  error: null,

  async loadFiles() {
    try {
      const { files } = await api.tree()
      set({ files })
    } catch (e) {
      set({ error: 'load-files-failed' })
    }
  },

  async openFile(path) {
    const { content, hash } = await api.file(path)
    const pr = parseMd(content)
    set({ filePath: path, pr, lines: pr.lines, hash, dirty: false, collapsed: new Set<string>(), error: null })
  },

  async save() {
    const { filePath, lines, pr, hash, saving } = get()
    if (!filePath || !pr || saving) return false
    set({ saving: true })
    try {
      const content = serializeMd(pr, lines)
      const res = await api.putFile(filePath, content, hash!)
      set({ hash: res.hash, dirty: false, saving: false, error: null })
      return true
    } catch (e) {
      const code = e instanceof ApiError && e.code === 'conflict' ? 'conflict' : 'save-failed'
      set({ saving: false, error: code })
      return false
    }
  },

  applyLines(mut, opts) {
    const { lines, pr } = get()
    if (!pr) return
    const next = mut(lines, pr)
    const nextPr = parseMd(serializeMd(pr, next))
    set({ lines: next, pr: nextPr, dirty: true })
    if (opts?.autosave) void get().save()
  },

  setMarkdownAll(text) {
    const pr = parseMd(text)
    set({ lines: pr.lines, pr, dirty: true })
  },

  setView(view) { set({ view }) },
  setDir(dir) { set({ dir }) },
  toggleCollapse(id) {
    const collapsed = new Set(get().collapsed)
    collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id)
    set({ collapsed })
  },
  clearError() { set({ error: null }) },
}))
