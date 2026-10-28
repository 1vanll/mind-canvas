// 全局状态（zustand）：文件装载/行编辑/保存冲突/视图切换/折叠集合
// 数据唯一事实是 lines（文件行数组）；pr 是它的解析视图，任何行变更后重建

import { create } from 'zustand'
import { api, ApiError } from './api'
import { parseMd, serializeMd, getNode, type ParseResult } from './lib/tree'
import { insertCandidates, insertChild, adoptCandidate, rejectCandidate, subtreeMarkdown } from './lib/lineOps'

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
  error: string | null // 'conflict' | 'save-failed' | 'ai:xxx' | 'archive-gate'
  selectedId: string | null
  checkDraft: { nodeId: string; text: string } | null
  archiveDraft: string | null
  dialog: 'archive' | 'new' | null
  showCandidates: boolean
  loadFiles(): Promise<void>
  openFile(path: string): Promise<void>
  save(): Promise<boolean>
  applyLines(mut: (lines: string[], pr: ParseResult) => string[], opts?: { autosave?: boolean }): void
  setMarkdownAll(text: string): void
  setView(v: ViewMode): void
  setDir(d: LayoutDir): void
  toggleCollapse(id: string): void
  clearError(): void
  setSelectedId(id: string | null): void
  blockMarkdownOf(nodeId: string): string
  aiReason(nodeId: string): Promise<void>
  aiCheck(nodeId: string): Promise<void>
  adoptCheck(): void
  rejectCheck(): void
  startArchive(nodeId: string): Promise<boolean>
  submitArchive(): Promise<boolean>
  adoptCandidateNode(id: string): void
  rejectCandidateNode(id: string): void
  setDialog(d: 'archive' | 'new' | null): void
  setShowCandidates(v: boolean): void
}

/** 目标结点所在 shell 块的原文（AI 第三层 context） */
function blockMarkdownOf(pr: ParseResult, nodeId: string): string {
  const block = pr.blocks.find((b) => b.nodes.some((n) => n.id === nodeId))
  if (!block) return pr.lines.join('\n')
  return pr.lines.slice(block.startLine + 1, block.endLine).join('\n')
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
  selectedId: null,
  checkDraft: null,
  archiveDraft: null,
  dialog: null,
  showCandidates: false,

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
  setSelectedId(selectedId) { set({ selectedId }) },

  blockMarkdownOf(nodeId) {
    const { pr } = get()
    return pr ? blockMarkdownOf(pr, nodeId) : ''
  },

  async aiReason(nodeId) {
    const { pr } = get()
    const node = pr && getNode(pr, nodeId)
    if (!node) return
    set({ aiBusy: true })
    try {
      const res = await api.ai({
        action: 'reason',
        blockMarkdown: get().blockMarkdownOf(nodeId),
        targetText: node.text.replace(/^❓\s*/, ''),
      })
      if (!res.ok || !res.candidates) {
        set({ aiBusy: false, error: `ai:${res.error ?? 'bad-output'}` })
        return
      }
      get().applyLines((l, p) => insertCandidates(l, p, nodeId, res.candidates!), { autosave: true })
      set({ aiBusy: false, showCandidates: true })
    } catch (e) {
      set({ aiBusy: false, error: 'ai:internal' })
    }
  },

  async aiCheck(nodeId) {
    const { pr } = get()
    const node = pr && getNode(pr, nodeId)
    if (!node) return
    set({ aiBusy: true })
    try {
      const res = await api.ai({
        action: 'check',
        blockMarkdown: get().blockMarkdownOf(nodeId),
        targetText: node.text.replace(/^❓\s*/, ''),
      })
      if (!res.ok || !res.check) {
        set({ aiBusy: false, error: `ai:${res.error ?? 'bad-output'}` })
        return
      }
      set({ aiBusy: false, checkDraft: { nodeId, text: res.check } })
    } catch (e) {
      set({ aiBusy: false, error: 'ai:internal' })
    }
  },

  adoptCheck() {
    const { checkDraft } = get()
    if (!checkDraft) return
    get().applyLines((l, p) => insertChild(l, p, checkDraft.nodeId, `⚠ ${checkDraft.text}`), { autosave: true })
    set({ checkDraft: null })
  },
  rejectCheck() { set({ checkDraft: null }) },

  async startArchive(nodeId) {
    const { lines, pr } = get()
    const node = pr && getNode(pr, nodeId)
    if (!node || !pr) return false
    // 门禁：范围内还有 ❓ 候选未处理
    if (subtreeMarkdown(lines, pr, nodeId).includes('❓')) {
      set({ error: 'archive-gate' })
      return false
    }
    set({ aiBusy: true })
    try {
      const res = await api.ai({
        action: 'archive',
        blockMarkdown: subtreeMarkdown(lines, pr, nodeId),
        targetText: node.text.replace(/^❓\s*/, ''),
      })
      if (!res.ok || !res.caseMd) {
        set({ aiBusy: false, error: `ai:${res.error ?? 'bad-output'}` })
        return false
      }
      set({ aiBusy: false, archiveDraft: res.caseMd, dialog: 'archive' })
      return true
    } catch (e) {
      set({ aiBusy: false, error: 'ai:internal' })
      return false
    }
  },

  async submitArchive() {
    const { archiveDraft } = get()
    if (!archiveDraft) return false
    try {
      await api.archive(archiveDraft)
      set({ archiveDraft: null, dialog: null })
      return true
    } catch (e) {
      set({ error: e instanceof ApiError && e.code === 'conflict' ? 'conflict' : 'save-failed' })
      return false
    }
  },

  adoptCandidateNode(id) {
    get().applyLines((l, p) => adoptCandidate(l, p, id), { autosave: true })
  },
  rejectCandidateNode(id) {
    get().applyLines((l, p) => rejectCandidate(l, p, id), { autosave: true })
  },

  setDialog(dialog) { set({ dialog }) },
  setShowCandidates(showCandidates) { set({ showCandidates }) },
}))
