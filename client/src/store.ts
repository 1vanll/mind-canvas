// 全局状态（zustand）：文件装载/行编辑/保存冲突/视图切换/折叠集合
// 数据唯一事实是 lines（文件行数组）；pr 是它的解析视图，任何行变更后重建

import { create } from 'zustand'
import { api, ApiError, streamAi, streamAiStructure } from './api'
import { parseMd, serializeMd, getNode, type ParseResult, type TreeBlock, type TreeNode, type ForkScope } from './lib/tree'
import { WORKSPACE_DIR } from './lib/workspace'
import { stripNodeDecorations } from './lib/decorations'
import { insertBetween, updateNodeText, setImageTextAbove, insertCandidates, type NodeSide, insertChild, insertChildWithInfo, insertSiblingWithInfo, adoptCandidate, rejectCandidate, subtreeMarkdown, toggleTodo, treeSpecToLines, appendTreeSpecBlock, moveNodeWithInfo, absorbSiblingsWithInfo, splitNodeToNewBlock, mergeNodeToBlockWithInfo, createConvergenceNode, addAnnotation, updateAnnotation, deleteAnnotation, setCardColor, setCardAlign, toggleNodeSide, setForkColor as setForkColorOp, setEdgeLabel as setEdgeLabelOp, setForkLabel as setForkLabelOp, nodeLabels, assertSafeRootText, type MovePlacement, type MergeMode, type CardColor, type CardAlign } from './lib/lineOps'
import type { ForkColor } from './lib/forkColors'

export type ViewMode = 'canvas' | 'markdown'
export type LayoutDir = 'TB' | 'LR'
export type AlignMode = 'center' | 'leaf'
export type AddMode = 'child' | 'sibling'
export type CollapseSide = 'left' | 'right' | 'down'

const ALIGN_KEY = 'td:align'
const ALIGN_MIGRATED_KEY = 'td:alignMigrated'

// 放大镜倍率：可选档位与上下限（单一真源；TopBar 下拉选项与 Canvas 取景共用）
export const MAGNIFIER_SCALES = [2, 3, 4, 5] as const
export const MAGNIFIER_MIN_SCALE = 1
export const MAGNIFIER_MAX_SCALE = 5

const LAST_FILE_KEY = 'td:lastFile'
const lastCardKey = (path: string) => `td:lastCard:${path}`
let fileLoadSeq = 0
let aiRequestSeq = 0
let aiAbort: AbortController | null = null
function isAbort(e: unknown): boolean {
  return e instanceof DOMException ? e.name === 'AbortError' : (e as { name?: string })?.name === 'AbortError'
}

function readLastFile(): string | null {
  try { return localStorage.getItem(LAST_FILE_KEY) } catch { return null }
}
export function readAlign(): AlignMode {
  try {
    const raw = localStorage.getItem(ALIGN_KEY)
    // 一次性迁移：旧默认 'leaf' 与旧三态里的 'level' 都归为新的默认 'center'；
    // 迁移之后用户再主动选择的 'leaf' 正常持久化
    if (!localStorage.getItem(ALIGN_MIGRATED_KEY)) {
      localStorage.setItem(ALIGN_MIGRATED_KEY, '1')
      if (raw === 'leaf' || raw === 'level') localStorage.setItem(ALIGN_KEY, 'center')
      return 'center'
    }
    return raw === 'leaf' ? 'leaf' : 'center'
  } catch { return 'center' }
}
function readLastCard(path: string): { text: string; lineIndex: number } | null {
  try {
    const raw = localStorage.getItem(lastCardKey(path))
    return raw ? (JSON.parse(raw) as { text: string; lineIndex: number }) : null
  } catch { return null }
}
function writeLastCard(path: string, node: { text: string; lineIndex: number }): void {
  try { localStorage.setItem(lastCardKey(path), JSON.stringify({ text: node.text, lineIndex: node.lineIndex })) } catch { /* 隐私模式等 */ }
}

/** 一条 AI 推理主动提问：记下提问内容与当时对应的结点（视图历史，不写入 .md） */
export interface PromptEntry {
  id: string
  prompt: string
  nodeText: string
  nodeLabel: string
  at: number
  /** 发起动作；旧记录无此字段（读取时兼容） */
  kind?: 'reason' | 'explain-down' | 'explain-up'
}

const promptsKey = (path: string) => `td:aiPrompts:${path}`
function readPromptHistory(path: string): PromptEntry[] {
  try {
    const raw = localStorage.getItem(promptsKey(path))
    const parsed = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    return parsed.filter((e): e is PromptEntry =>
      !!e && typeof e.id === 'string' && typeof e.prompt === 'string' && e.prompt.trim() !== '' &&
      typeof e.nodeText === 'string' && typeof e.nodeLabel === 'string' && typeof e.at === 'number')
  } catch {
    return []
  }
}
function writePromptHistory(path: string, entries: PromptEntry[]): void {
  try { localStorage.setItem(promptsKey(path), JSON.stringify(entries.slice(-500))) } catch { /* 隐私模式等 */ }
}

/** 追加一条主动提问（推理/解释共用）：返回新数组并落该文件的 localStorage */
function appendPromptHistory(
  current: PromptEntry[],
  path: string,
  kind: NonNullable<PromptEntry['kind']>,
  nodeText: string,
  nodeLabel: string,
  prompt: string,
): PromptEntry[] {
  const entry: PromptEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    prompt,
    nodeText,
    nodeLabel,
    at: Date.now(),
    kind,
  }
  const next = [...current, entry].slice(-500)
  writePromptHistory(path, next)
  return next
}

/** 键盘流用：操作结束后把焦点还给画布，保证「Tab→输入→Enter→再 Tab」连续 */
export function focusCanvas(): void {
  if (typeof document === 'undefined') return
  document.querySelector<HTMLElement>('.canvas-viewport')?.focus()
}

interface AppState {
  files: string[]
  workspaceDir: string
  filePath: string | null
  pr: ParseResult | null
  lines: string[]
  hash: string | null
  dirty: boolean
  mixedEol: boolean
  view: ViewMode
  dir: LayoutDir
  align: AlignMode
  /** 放大镜模式：开启后鼠标悬停画布，指针位置局部放大（纯视图态，不写 .md） */
  magnifier: boolean
  /** 放大镜倍率（1–5，默认 2；相对当前画布显示） */
  magnifierScale: number
  collapsed: Set<string>
  /** 单侧收起：结点 id → 已收起的侧集合（left/right/down）；与 collapsed 互斥使用（collapsed=全收） */
  collapsedSides: Record<string, Set<CollapseSide>>
  saving: boolean
  aiBusy: boolean
  error: string | null // 'conflict' | 'save-failed' | 'ai:xxx' | 'archive-gate'
  selectedId: string | null
  selectedIds: string[]
  editingId: string | null
  addingTo: { anchorId: string; mode: AddMode; side?: NodeSide } | null
  /** 汇聚结点选择态：锚点卡片 + 已选中的同级结点 id（含锚点） */
  converge: { anchorId: string; selected: string[] } | null
  focusRequest: number
  lastFile: string | null
  docVersion: number
  checkDraft: { filePath: string; blockIndex: number; blockRootText: string; targetText: string; targetLine: number; text: string } | null
  /** 向上分叉刚插入的中间层：↻ 重新生成的上下文（任何其他编辑即失效） */
  regenTarget: { filePath: string; blockIndex: number; rootText: string; key: string; parentText: string; childText: string; hintLine: number } | null
  undoStack: string[][]
  treeDraft: string | null
  streamText: string | null
  streamAction: 'structure' | 'reason' | 'check' | 'explain-down' | 'explain-up' | null
  archiveDraft: string | null
  dialog: 'archive' | 'new' | 'tree' | null
  showCandidates: boolean
  promptHistory: PromptEntry[]
  showPrompts: boolean
  loadFiles(): Promise<void>
  openFile(path: string): Promise<void>
  renameFile(path: string, newName: string): Promise<string | null>
  save(): Promise<boolean>
  undo(): Promise<void>
  applyLines(mut: (lines: string[], pr: ParseResult) => string[], opts?: { autosave?: boolean; keepRegen?: boolean }): void
  setMarkdownAll(text: string): void
  setView(v: ViewMode): void
  setDir(d: LayoutDir): void
  setAlign(a: AlignMode): void
  setMagnifier(v: boolean): void
  setMagnifierScale(v: number): void
  toggleCollapse(id: string): void
  toggleCollapseSide(id: string, side: CollapseSide): void
  clearError(): void
  setSelectedId(id: string | null): void
  toggleSelected(id: string): void
  clearSelectedIds(): void
  startEditing(id: string): void
  stopEditing(): void
  selectParent(): void
  selectSibling(delta: number): void
  beginAdd(mode: AddMode, anchorId?: string, side?: NodeSide): void
  addBlankChild(nodeId: string, side?: NodeSide): void
  cancelAdd(): void
  startConverge(nodeId: string): void
  toggleConvergeNode(nodeId: string): void
  confirmConverge(): void
  cancelConverge(): void
  submitAdd(text: string, fork?: import('./lib/lineOps').ForkType): void
  toggleTodoNode(id: string): void
  moveNodeTo(nodeId: string, targetId: string | null, side?: MovePlacement): void
  absorbSiblingsOf(nodeId: string): void
  splitNodeToNewTree(nodeId: string): void
  mergeNodeTo(nodeId: string, targetId: string, mode?: MergeMode): void
  nextTodo(): void
  addRoot(text: string, opts?: { focus?: boolean }): void
  addImageNode(path: string, parentId: string | null): void
  aiStructureSelection(text: string): Promise<void>
  submitTreeDraft(): Promise<boolean>
  setTreeDraft(text: string): void
  blockMarkdownOf(nodeId: string): string
  aiReason(nodeId: string, userPrompt?: string): Promise<void>
  aiExplainDown(nodeId: string, userPrompt?: string): Promise<void>
  aiExplainUp(parentId: string, childId: string, userPrompt?: string): Promise<void>
  aiExplainRegen(note?: string): Promise<void>
  aiCheck(nodeId: string): Promise<void>
  cancelAi(): void
  adoptCheck(): void
  editAnnotation(nodeId: string, lineIndex: number, text: string): void
  removeAnnotation(nodeId: string, lineIndex: number): void
  setColor(nodeId: string, color: CardColor): void
  setNodeAlign(nodeId: string, align: CardAlign): void
  toggleNodeSide(nodeId: string): void
  setForkColor(nodeId: string, color: ForkColor | null): void
  toggleImageTextAbove(nodeId: string): void
  setRelationLabel(nodeId: string, label: string | null): void
  setForkLabel(nodeId: string, scope: ForkScope, label: string | null): void
  rejectCheck(): void
  startArchive(nodeId: string): Promise<boolean>
  submitArchive(): Promise<boolean>
  adoptCandidateNode(id: string): void
  rejectCandidateNode(id: string): void
  setDialog(d: 'archive' | 'new' | 'tree' | null): void
  setShowCandidates(v: boolean): void
  setShowPrompts(v: boolean): void
}

/** 目标结点所在 shell 块的原文（AI 第三层 context） */
function blockMarkdownOf(pr: ParseResult, nodeId: string): string {
  const block = pr.blocks.find((b) => b.nodes.some((n) => n.id === nodeId))
  if (!block) return '' // 找不到所属树：宁可不给上下文，也不泄露其他树
  return pr.lines.slice(block.startLine + 1, block.endLine).join('\n')
}

/** 编辑后重定位选中项：只在原来那棵树内按文本找回（树与树之间无 context 关联） */
function blockRootText(pr: ParseResult, block: TreeBlock): string {
  const root = block.nodes.find((n) => n.id === block.roots[0])
  return root?.text ?? ''
}

export function nodeTextKey(text: string): string {
  return stripNodeDecorations(text).trim()
}

function findSameBlock(pr: ParseResult, blockIndex: number, rootText: string): TreeBlock | undefined {
  // 只认发起时的块序号 + 根文本；绝不回退到另一棵同根树（AI 不得跨树写）
  // 用 nodeTextKey 比较：行尾装饰/引用标记变化（如根卡补 〔#id〕）不影响同块判定
  const rootKey = nodeTextKey(rootText)
  return pr.blocks.find((b) => b.blockIndex === blockIndex && nodeTextKey(blockRootText(pr, b)) === rootKey)
}

function relocateSelection(prevPr: ParseResult, nextPr: ParseResult, selectedId: string | null): string | null {
  if (!selectedId) return null
  const old = getNode(prevPr, selectedId)
  if (!old) return null
  const block = prevPr.blocks[old.blockIndex]
  if (!block) return null
  const nextBlock = findSameBlock(nextPr, block.blockIndex, blockRootText(prevPr, block))
  if (!nextBlock) return null
  const targetKey = nodeTextKey(old.text)
  const candidates = nextBlock.nodes.filter((n) => nodeTextKey(n.text) === targetKey)
  if (candidates.length === 0) return null
  candidates.sort((a, b) => Math.abs(a.lineIndex - old.lineIndex) - Math.abs(b.lineIndex - old.lineIndex))
  return candidates[0].id
}

function relocateSelections(prevPr: ParseResult, nextPr: ParseResult, ids: string[]): string[] {
  const out: string[] = []
  for (const id of ids) {
    const next = relocateSelection(prevPr, nextPr, id)
    if (next && !out.includes(next)) out.push(next)
  }
  return out
}

/** 编辑提交改变了文本：按同块内行号最近原则保留正在编辑的结点 */
function nearestEditingNode(prevPr: ParseResult, nextPr: ParseResult, id: string): string | null {
  const old = getNode(prevPr, id)
  if (!old) return null
  const block = prevPr.blocks[old.blockIndex]
  if (!block) return null
  const nextBlock = findSameBlock(nextPr, block.blockIndex, blockRootText(prevPr, block))
  if (!nextBlock || nextBlock.nodes.length === 0) return null
  return [...nextBlock.nodes].sort((a, b) => Math.abs(a.lineIndex - old.lineIndex) - Math.abs(b.lineIndex - old.lineIndex))[0].id
}

/** 在同一棵树内按文本定位结点；树被删/结点被删返回 null（不跨树匹配） */
function sameBlockNode(pr: ParseResult, blockIndex: number, rootText: string, text: string, hintLine?: number): TreeNode | undefined {
  const block = findSameBlock(pr, blockIndex, rootText)
  if (!block) return undefined
  const key = nodeTextKey(text)
  const candidates = block.nodes.filter((n) => nodeTextKey(n.text) === key)
  if (candidates.length === 0) return undefined
  candidates.sort((a, b) => Math.abs(a.lineIndex - (hintLine ?? a.lineIndex)) - Math.abs(b.lineIndex - (hintLine ?? b.lineIndex)))
  return candidates[0]
}

/** 子树里是否有未处理的 AI 候选（按 flags，不做正文子串匹配） */
function subtreeHasPending(pr: ParseResult, node: TreeNode): boolean {
  if (node.flags.pending) return true
  return node.children.some((cid) => {
    const child = getNode(pr, cid)
    return child ? subtreeHasPending(pr, child) : false
  })
}

/** 去掉附注行：AI 检验时旧附注不进入 context */
function withoutAnnotationLines(markdown: string): string {
  return markdown.split(/\r?\n/).filter((l) => !/^[\s│　]*⚠/.test(l)).join('\n')
}

/**
 * AI 返回时用户已切到别的文件：把候选写回发起时的文件。
 * 重新读盘再定位，避免覆盖等待期间的外部修改；conflict 重试一次。
 */
async function writeCandidatesToFile(
  filePath: string,
  blockIndex: number,
  rootText: string,
  targetText: string,
  candidates: string[],
  hintLine?: number,
): Promise<'ok' | 'stale' | 'conflict'> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { content, hash } = await api.file(filePath)
    const pr = parseMd(content)
    const block = findSameBlock(pr, blockIndex, rootText)
    const key = nodeTextKey(targetText)
    const matches = block?.nodes.filter((n) => nodeTextKey(n.text) === key) ?? []
    matches.sort((a, b) => Math.abs(a.lineIndex - (hintLine ?? a.lineIndex)) - Math.abs(b.lineIndex - (hintLine ?? b.lineIndex)))
    const current = matches[0]
    if (!current) return 'stale'
    const lines = insertCandidates(pr.lines, pr, current.id, candidates)
    const nextPr = parseMd(serializeMd(pr, lines))
    try {
      await api.putFile(filePath, serializeMd(nextPr, lines), hash)
      return 'ok'
    } catch (e) {
      if (e instanceof ApiError && e.code === 'conflict') {
        if (attempt === 0) continue
        return 'conflict'
      }
      throw e
    }
  }
  return 'conflict'
}

/**
 * AI 返回时用户已切到别的文件（向上分叉）：把中间层写回发起时的文件。
 * 重新读盘再定位父/子两结点（校验父子关系仍在），conflict 重试一次。
 */
async function insertBetweenToFile(
  filePath: string,
  blockIndex: number,
  rootText: string,
  parentText: string,
  childText: string,
  premise: string,
  parentHint?: number,
  childHint?: number,
): Promise<{ outcome: 'ok' | 'stale' | 'conflict'; lineIndex: number }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { content, hash } = await api.file(filePath)
    const pr = parseMd(content)
    const block = findSameBlock(pr, blockIndex, rootText)
    if (!block) return { outcome: 'stale', lineIndex: -1 }
    const pick = (text: string, hint?: number) => {
      const key = nodeTextKey(text)
      const matches = block.nodes.filter((n) => nodeTextKey(n.text) === key)
      matches.sort((a, b) => Math.abs(a.lineIndex - (hint ?? a.lineIndex)) - Math.abs(b.lineIndex - (hint ?? b.lineIndex)))
      return matches[0]
    }
    const parent = pick(parentText, parentHint)
    const child = pick(childText, childHint)
    if (!parent || !child || child.parent !== parent.id) return { outcome: 'stale', lineIndex: -1 }
    const { lines, lineIndex } = insertBetween(pr.lines, pr, parent.id, child.id, premise)
    const nextPr = parseMd(serializeMd(pr, lines))
    try {
      await api.putFile(filePath, serializeMd(nextPr, lines), hash)
      return { outcome: 'ok', lineIndex }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'conflict') {
        if (attempt === 0) continue
        return { outcome: 'conflict', lineIndex: -1 }
      }
      throw e
    }
  }
  return { outcome: 'conflict', lineIndex: -1 }
}

export const useAppStore = create<AppState>((set, get) => ({
  files: [],
  filePath: null,
  workspaceDir: WORKSPACE_DIR,
  pr: null,
  lines: [],
  hash: null,
  dirty: false,
  mixedEol: false,
  view: 'canvas',
  dir: 'TB',
  align: readAlign(),
  magnifier: false,
  magnifierScale: 2,
  collapsed: new Set<string>(),
  collapsedSides: {},
  saving: false,
  aiBusy: false,
  error: null,
  selectedId: null,
  selectedIds: [],
  editingId: null,
  addingTo: null,
  converge: null,
  focusRequest: 0,
  lastFile: readLastFile(),
  docVersion: 0,
  checkDraft: null,
  regenTarget: null,
  undoStack: [],
  treeDraft: null,
  streamText: null,
  streamAction: null,
  archiveDraft: null,
  dialog: null,
  showCandidates: false,
  promptHistory: [],
  showPrompts: false,

  async loadFiles() {
    try {
      const { files, workspaceDir } = await api.tree()
      // workspaceDir 缺字段（旧 server / 旧 mock）时保持现值
      set({ files, workspaceDir: workspaceDir ?? get().workspaceDir })
    } catch (e) {
      set({ error: 'load-files-failed' })
    }
  },

  async openFile(path) {
    const seq = ++fileLoadSeq
    const before = get()
    // 切换/重开文件前先保存当前改动；保存失败或仍有保存进行中时不允许切换
    if (before.saving || before.dirty) {
      if (before.saving) { set({ error: 'save-pending' }); return }
      const ok = await get().save()
      if (!ok || seq !== fileLoadSeq) return
      if (get().dirty || get().saving) { set({ error: 'save-pending' }); return }
    }
    try {
      const { content, hash } = await api.file(path)
      if (seq !== fileLoadSeq) return // 已有更新的打开请求，旧响应作废
      const pr = parseMd(content)
      set({
        filePath: path, pr, lines: pr.lines, hash, dirty: false, mixedEol: pr.mixedEol, collapsed: new Set<string>(), collapsedSides: {},
        error: null, addingTo: null, converge: null, lastFile: path, selectedId: null, selectedIds: [], editingId: null, saving: false,
        aiBusy: false, checkDraft: null, docVersion: get().docVersion + 1, streamText: null, streamAction: null, treeDraft: null,
        undoStack: [],
        promptHistory: readPromptHistory(path),
      })
      try { localStorage.setItem(LAST_FILE_KEY, path) } catch { /* 忽略 */ }
      // 续思：恢复上次选中的卡片（文本优先；重复文本取行号最近者，行号仅作兜底）
      const last = readLastCard(path)
      if (last) {
        const nodes = pr.blocks.flatMap((b) => b.nodes)
        const sameText = nodes.filter((n) => n.text === last.text)
        const byText = sameText.sort((a, b) => Math.abs(a.lineIndex - last.lineIndex) - Math.abs(b.lineIndex - last.lineIndex))[0]
        const byLine = nodes.find((n) => n.lineIndex === last.lineIndex)
        const target = byText ?? byLine
        if (target) set({ selectedId: target.id, selectedIds: [target.id], focusRequest: get().focusRequest + 1 })
      }
    } catch {
      if (seq !== fileLoadSeq) return
      // 上次文件已不存在/不可读：清掉恢复记录，避免每次回到前台反复失败
      try { localStorage.removeItem(LAST_FILE_KEY) } catch { /* 忽略 */ }
      set({ error: 'open-failed', lastFile: null })
    }
  },

  async renameFile(path, newName) {
    try {
      const res = await api.renameFile(path, newName)
      // 视图历史按路径存：任何文件重命名都要迁移；同名重命名不能先写后删把键删掉
      if (res.path !== path) {
        try {
          const card = localStorage.getItem(lastCardKey(path))
          if (card) localStorage.setItem(lastCardKey(res.path), card)
          localStorage.removeItem(lastCardKey(path))
          const prompts = localStorage.getItem(promptsKey(path))
          if (prompts) localStorage.setItem(promptsKey(res.path), prompts)
          localStorage.removeItem(promptsKey(path))
          for (const prefix of ['td:cardSizes:', 'td:blockOffsets:']) {
            const value = localStorage.getItem(prefix + path)
            if (value) localStorage.setItem(prefix + res.path, value)
            localStorage.removeItem(prefix + path)
          }
        } catch { /* 忽略 */ }
      }
      if (get().filePath === path) {
        // 当前打开的文件：只更新内存路径；内容与 hash 不变
        try { localStorage.setItem(LAST_FILE_KEY, res.path) } catch { /* 忽略 */ }
        set({ filePath: res.path, lastFile: res.path })
      }
      await get().loadFiles()
      return null
    } catch (e) {
      return e instanceof ApiError ? e.code : 'rename-failed'
    }
  },

  async save() {
    const { filePath, lines, pr, hash, saving, docVersion } = get()
    if (!filePath || !pr || saving) return false
    if (get().mixedEol) {
      set({ error: 'mixed-eol' })
      return false
    }
    set({ saving: true })
    const version = docVersion
    try {
      const content = serializeMd(pr, lines)
      const res = await api.putFile(filePath, content, hash!)
      // 请求期间切换了文件：丢弃结果，不污染新文件状态
      if (get().filePath !== filePath) { set({ saving: false }); return false }
      set({ hash: res.hash })
      if (get().docVersion === version) {
        const err = get().error
        const clearSaveError = err === 'conflict' || err === 'save-failed' || err === 'save-pending'
        set({ dirty: false, saving: false, ...(clearSaveError ? { error: null } : {}) })
      } else {
        // 保存期间又有新编辑：保持 dirty，排队再存一次
        set({ saving: false })
        void get().save()
      }
      return true
    } catch (e) {
      if (get().filePath !== filePath) { set({ saving: false }); return false }
      const code = e instanceof ApiError && e.code === 'conflict' ? 'conflict' : 'save-failed'
      set({ saving: false, error: code })
      return false
    }
  },

  applyLines(mut, opts) {
    const { lines, pr, selectedId, selectedIds, collapsed, addingTo, editingId } = get()
    if (!pr) return
    let next: string[]
    try {
      next = mut(lines, pr)
    } catch (e) {
      // 失效 id / 非法移动等操作错误：给出提示，不让事件处理器抛成页面崩溃
      set({ error: `op:${(e as Error).message}` })
      return
    }
    const nextPr = parseMd(serializeMd(pr, next))
    // 行号 id 会随编辑移动：同一棵树内按文本重定位；被删结点自动消失
    const nextSelectedIds = relocateSelections(pr, nextPr, selectedIds)
    const nextEditing = editingId ? (relocateSelection(pr, nextPr, editingId) ?? nearestEditingNode(pr, nextPr, editingId)) : null
    if (selectedId === editingId && nextEditing && !nextSelectedIds.includes(nextEditing)) nextSelectedIds.push(nextEditing)
    const nextSelected = selectedId === editingId && nextEditing
      ? nextEditing
      : selectedId ? relocateSelection(pr, nextPr, selectedId) : null
    const nextCollapsed = new Set<string>()
    for (const id of collapsed) {
      const nid = relocateSelection(pr, nextPr, id)
      if (nid) nextCollapsed.add(nid)
    }
    const nextCollapsedSides: Record<string, Set<CollapseSide>> = {}
    for (const [id, sides] of Object.entries(get().collapsedSides)) {
      const nid = relocateSelection(pr, nextPr, id)
      if (nid) nextCollapsedSides[nid] = sides
    }
    const nextAdding = addingTo
      ? (() => {
          const id = relocateSelection(pr, nextPr, addingTo.anchorId)
          return id ? { ...addingTo, anchorId: id } : null
        })()
      : null
    const prevConverge = get().converge
    const nextConverge = prevConverge
      ? (() => {
          const anchorId = relocateSelection(pr, nextPr, prevConverge.anchorId)
          if (!anchorId) return null
          const selected = prevConverge.selected
            .map((id) => relocateSelection(pr, nextPr, id))
            .filter((id): id is string => !!id)
          return { anchorId, selected: selected.length ? selected : [anchorId] }
        })()
      : null
    set({
      lines: next, pr: nextPr, dirty: true, docVersion: get().docVersion + 1,
      selectedIds: nextSelectedIds,
      selectedId: nextSelected,
      editingId: nextEditing,
      collapsed: nextCollapsed,
      collapsedSides: nextCollapsedSides,
      addingTo: nextAdding,
      converge: nextConverge,
      // 任何非本次 explain-up 结果的编辑都让 ↻ 失效（不挂到语义已变的行上）
      regenTarget: opts?.keepRegen ? get().regenTarget : null,
      // 撤销历史：存修改前的 lines 快照，最多 5 次
      undoStack: [...get().undoStack.slice(-4), lines],
    })
    if (opts?.autosave) void get().save()
  },

  /** 撤销最近一次修改：恢复上一快照并立即写盘（栈深 5，见 applyLines） */
  async undo() {
    const { undoStack, pr } = get()
    if (undoStack.length === 0 || !pr) return
    const lines = undoStack[undoStack.length - 1]
    set({ undoStack: undoStack.slice(0, -1) })
    const nextPr = parseMd(serializeMd(pr, lines))
    set({
      lines: nextPr.lines, pr: nextPr, dirty: true, docVersion: get().docVersion + 1,
      error: null, selectedId: null, selectedIds: [], editingId: null, addingTo: null, converge: null,
      regenTarget: null,
    })
    void get().save()
  },

  setMarkdownAll(text) {
    const { pr, selectedId, selectedIds } = get()
    const nextPr = parseMd(text)
    set({
      lines: nextPr.lines, pr: nextPr, dirty: true, docVersion: get().docVersion + 1,
      selectedIds: pr ? relocateSelections(pr, nextPr, selectedIds) : [],
      selectedId: pr ? relocateSelection(pr, nextPr, selectedId) : null,
      editingId: null,
      addingTo: null,
      converge: null,
      regenTarget: null,
    })
  },

  setView(view) { set({ view }) },
  setDir(dir) { set({ dir }) },
  setMagnifier(magnifier) { set({ magnifier }) },
  setMagnifierScale(scale) {
    // 放大倍率：1–5（上限 5 倍）
    const n = Number.isFinite(scale) ? Math.min(MAGNIFIER_MAX_SCALE, Math.max(MAGNIFIER_MIN_SCALE, scale)) : 2
    set({ magnifierScale: n })
  },
  setAlign(align) {
    set({ align })
    try {
      localStorage.setItem(ALIGN_KEY, align)
      localStorage.setItem(ALIGN_MIGRATED_KEY, '1') // 显式选择永不被当作旧默认迁移
    } catch { /* 忽略 */ }
  },
  toggleCollapse(id) {
    const collapsed = new Set(get().collapsed)
    collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id)
    // 全收/全展与单侧收起互斥：切换整体时清掉该结点的单侧状态
    const collapsedSides = { ...get().collapsedSides }
    delete collapsedSides[id]
    set({ collapsed, collapsedSides })
  },
  toggleCollapseSide(id, side) {
    const collapsedSides = { ...get().collapsedSides }
    const cur = new Set(collapsedSides[id] ?? [])
    cur.has(side) ? cur.delete(side) : cur.add(side)
    if (cur.size === 0) delete collapsedSides[id]
    else collapsedSides[id] = cur
    // 单侧操作取消「全收」
    const collapsed = new Set(get().collapsed)
    collapsed.delete(id)
    set({ collapsed, collapsedSides })
  },
  clearError() { set({ error: null }) },
  setSelectedId(selectedId) {
    set({ selectedId, selectedIds: selectedId ? [selectedId] : [] })
    const { filePath, pr } = get()
    if (filePath && pr && selectedId) {
      const node = getNode(pr, selectedId)
      if (node) writeLastCard(filePath, { text: node.text, lineIndex: node.lineIndex })
    }
  },

  toggleSelected(id) {
    const { selectedIds } = get()
    const exists = selectedIds.includes(id)
    const next = exists ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]
    set({ selectedIds: next, selectedId: exists ? (next[next.length - 1] ?? null) : id })
  },

  clearSelectedIds() { set({ selectedIds: [], selectedId: null, editingId: null }) },
  startEditing(id) {
    const { pr } = get()
    if (pr && getNode(pr, id)) set({ editingId: id, selectedId: id, selectedIds: [id] })
  },
  stopEditing() { set({ editingId: null }) },

  selectParent() {
    const { pr, selectedId } = get()
    if (!pr || !selectedId) return
    const node = getNode(pr, selectedId)
    if (node?.parent) get().setSelectedId(node.parent)
  },

  selectSibling(delta) {
    const { pr, selectedId } = get()
    if (!pr || !selectedId) return
    const node = getNode(pr, selectedId)
    if (!node) return
    const block = pr.blocks[node.blockIndex]
    const siblings = node.parent
      ? getNode(pr, node.parent)?.children ?? []
      : block.roots
    const i = siblings.indexOf(node.id)
    const next = siblings[Math.max(0, Math.min(siblings.length - 1, i + delta))]
    if (next) get().setSelectedId(next)
  },

  beginAdd(mode, anchorId, side) {
    const { pr } = get()
    const id = anchorId ?? get().selectedId
    if (!id || !pr || !getNode(pr, id)) return
    set({ addingTo: { anchorId: id, mode, side }, selectedId: id })
  },

  /** 直接新增一张空白子卡（不弹输入框）；关系标签之后双击箭头设置；side 指定左/右侧 */
  addBlankChild(nodeId, side) {
    const { pr } = get()
    if (!pr || !getNode(pr, nodeId)) return
    if (get().collapsed.has(nodeId)) {
      const collapsed = new Set(get().collapsed)
      collapsed.delete(nodeId)
      set({ collapsed })
    }
    get().applyLines((l, p) => insertChild(l, p, nodeId, '', undefined, side), { autosave: true })
    const nextPr = get().pr!
    const parent = getNode(nextPr, nodeId)
    const createdId = parent?.children[parent.children.length - 1]
    if (createdId) set({ selectedId: createdId, selectedIds: [createdId] })
  },
  cancelAdd() { set({ addingTo: null }); focusCanvas() },

  /** 进入汇聚选择态：锚点卡片默认选中，等待点选同级其他结点（汇聚结点不可再作为来源） */
  startConverge(nodeId) {
    const { pr } = get()
    const node = pr && getNode(pr, nodeId)
    if (!pr || !node || node.flags.convergeFrom?.length) return
    const siblings = node.parent ? getNode(pr, node.parent)?.children ?? [] : pr.blocks[node.blockIndex]?.roots ?? []
    const eligible = siblings.filter((id) => !getNode(pr, id)?.flags.convergeFrom?.length)
    if (eligible.length < 2 || !eligible.includes(nodeId)) return
    set({ converge: { anchorId: nodeId, selected: [nodeId] }, editingId: null, addingTo: null, selectedId: nodeId, selectedIds: [] })
    focusCanvas()
  },

  /** 选择态下点同级结点：勾选/取消（锚点本身不可取消；汇聚结点不可选） */
  toggleConvergeNode(nodeId) {
    const { converge, pr } = get()
    if (!converge || !pr) return
    const anchor = getNode(pr, converge.anchorId)
    if (!anchor || nodeId === anchor.id) return
    const target = getNode(pr, nodeId)
    if (!target || target.flags.convergeFrom?.length) return
    const siblings = anchor.parent ? getNode(pr, anchor.parent)?.children ?? [] : pr.blocks[anchor.blockIndex]?.roots ?? []
    if (!siblings.includes(nodeId)) return
    const selected = converge.selected.includes(nodeId)
      ? converge.selected.filter((id) => id !== nodeId)
      : [...converge.selected, nodeId]
    set({ converge: { ...converge, selected } })
  },

  /** 生成汇聚结点（至少 2 个同级结点）；新卡放在来源下一层，居中于来源之间 */
  confirmConverge() {
    const { converge, pr } = get()
    if (!pr || !converge || converge.selected.length < 2) return
    if (!getNode(pr, converge.anchorId)) { set({ converge: null }); return }
    let created: { blockIndex: number; lineIndex: number } | undefined
    get().applyLines((l, p) => {
      const res = createConvergenceNode(l, p, converge.selected)
      created = { blockIndex: res.blockIndex, lineIndex: res.lineIndex }
      return res.lines
    }, { autosave: true })
    if (!created) return
    set({ converge: null })
    const node = getNode(get().pr!, `${created.blockIndex}:${created.lineIndex}`)
    if (node) set({ selectedId: node.id, selectedIds: [node.id], focusRequest: get().focusRequest + 1 })
    focusCanvas()
  },

  cancelConverge() { set({ converge: null }); focusCanvas() },
  submitAdd(text, fork) {
    const { addingTo, pr } = get()
    if (!pr || !addingTo || !text.trim()) { set({ addingTo: null }); focusCanvas(); return }
    const anchor = getNode(pr, addingTo.anchorId)
    if (!anchor) { set({ addingTo: null }); focusCanvas(); return }
    if (addingTo.mode === 'child' && get().collapsed.has(anchor.id)) {
      const collapsed = new Set(get().collapsed)
      collapsed.delete(anchor.id)
      set({ collapsed })
    }
    const content = text.replace(/\s+$/, '')
    let createdLine: number | undefined
    get().applyLines((l, p) => {
      const res = addingTo.mode === 'child'
        ? insertChildWithInfo(l, p, anchor.id, content, fork, addingTo.side)
        : insertSiblingWithInfo(l, p, anchor.id, content, fork)
      createdLine = res.lineIndex
      return res.lines
    }, { autosave: true })
    set({ addingTo: null })
    // 用实际插入行号选中，避免重复/前缀相同文本选错
    const created = createdLine !== undefined ? getNode(get().pr!, `${anchor.blockIndex}:${createdLine}`) : undefined
    if (created) get().setSelectedId(created.id)
    focusCanvas()
  },

  toggleTodoNode(id) {
    get().applyLines((l, p) => toggleTodo(l, p, id), { autosave: true })
  },

  /** 移动结点：targetId=null → 作为根追加；否则移到 target 左边/右边/其下 */
  moveNodeTo(nodeId, targetId, side = 'left') {
    const { pr } = get()
    const node = pr && getNode(pr, nodeId)
    if (!node) return
    const targetBlock = targetId ? getNode(pr, targetId)?.blockIndex ?? node.blockIndex : node.blockIndex
    let movedLine: number | undefined
    try {
      get().applyLines((l, p) => {
        const res = moveNodeWithInfo(l, p, nodeId, targetId, side)
        movedLine = res.movedLine
        return res.lines
      }, { autosave: true })
    } catch (e) {
      set({ error: `move:${(e as Error).message}` })
      return
    }
    // 用移动后的实际行号定位，避免文本重复时选到同名的另一张卡
    const moved = movedLine !== undefined
      ? getNode(get().pr!, `${targetBlock}:${movedLine}`)
      : undefined
    if (moved) set({ selectedId: moved.id, selectedIds: [moved.id], focusRequest: get().focusRequest + 1 })
  },

  /** 增加一层：X 吸收原兄弟为子结点 */
  absorbSiblingsOf(nodeId) {
    const { pr } = get()
    const node = pr && getNode(pr, nodeId)
    if (!node) return
    const blockIndex = node.blockIndex
    let movedLine: number | undefined
    try {
      get().applyLines((l, p) => {
        const res = absorbSiblingsWithInfo(l, p, nodeId)
        movedLine = res.lineIndex
        return res.lines
      }, { autosave: true })
    } catch (e) {
      set({ error: `move:${(e as Error).message}` })
      return
    }
    const moved = movedLine !== undefined ? getNode(get().pr!, `${blockIndex}:${movedLine}`) : undefined
    if (moved) set({ selectedId: moved.id, selectedIds: [moved.id], focusRequest: get().focusRequest + 1 })
  },

  /** 分离：结点成为文末新树的根 */
  splitNodeToNewTree(nodeId) {
    const { pr } = get()
    const node = pr && getNode(pr, nodeId)
    if (!node) return
    try {
      get().applyLines((l, p) => splitNodeToNewBlock(l, p, nodeId), { autosave: true })
    } catch (e) {
      set({ error: `move:${(e as Error).message}` })
      return
    }
    const next = get().pr!
    const last = next.blocks[next.blocks.length - 1]
    const root = last?.nodes.find((n) => n.id === last.roots[0])
    if (root) set({ selectedId: root.id, selectedIds: [root.id], focusRequest: get().focusRequest + 1 })
  },

  /** 合并：跨树挂到目标结点左边/右边 */
  mergeNodeTo(nodeId, targetId, mode = 'left') {
    const { pr } = get()
    const node = pr && getNode(pr, nodeId)
    const target = pr && getNode(pr, targetId)
    if (!node || !target) return
    const targetBlock = target.blockIndex
    let movedLine: number | undefined
    try {
      get().applyLines((l, p) => {
        const res = mergeNodeToBlockWithInfo(l, p, nodeId, targetId, mode)
        movedLine = res.lineIndex
        return res.lines
      }, { autosave: true })
    } catch (e) {
      set({ error: `move:${(e as Error).message}` })
      return
    }
    const moved = movedLine !== undefined ? getNode(get().pr!, `${targetBlock}:${movedLine}`) : undefined
    if (moved) set({ selectedId: moved.id, selectedIds: [moved.id], focusRequest: get().focusRequest + 1 })
  },

  nextTodo() {
    const { pr, selectedId } = get()
    if (!pr) return
    const todos = pr.blocks.flatMap((b) => b.nodes.filter((n) => n.flags.todo))
    if (todos.length === 0) return
    const i = todos.findIndex((n) => n.id === selectedId)
    const next = todos[(i + 1) % todos.length]
    set({ selectedId: next.id, selectedIds: [next.id], focusRequest: get().focusRequest + 1 })
  },

  /** 空白文档创建第一棵树的根结点：追加一个 shell 块，根行即输入文本 */
  addRoot(text, opts) {
    const { pr } = get()
    const t = text.trim()
    if (!pr || !t) return
    try {
      assertSafeRootText(t)
    } catch (e) {
      set({ error: (e as Error).message })
      return
    }
    const lines = [...pr.lines]
    // 文件末尾保证有空行分隔，再追加树块
    if (lines.length > 0 && lines[lines.length - 1].trim() !== '') lines.push('')
    lines.push('```shell', t, '```', '')
    const nextPr = parseMd(serializeMd(pr, lines))
    set({ lines: nextPr.lines, pr: nextPr, dirty: true, docVersion: get().docVersion + 1, error: null })
    const last = nextPr.blocks[nextPr.blocks.length - 1]
    const created = last?.nodes.find((n) => n.text === t)
    if (created) {
      set({ selectedId: created.id, selectedIds: [created.id] })
      if (opts?.focus !== false) set({ focusRequest: get().focusRequest + 1 })
    }
    void get().save()
  },

  /** 图片结点：有父结点 → 子结点；无父结点 → 新根（addRoot 的形态）；插入后选中并居中 */
  addImageNode(path, parentId) {
    const { pr } = get()
    if (!pr || !path) return
    const text = `![](${path})`
    if (!parentId) {
      get().addRoot(text)
      return
    }
    const parent = getNode(pr, parentId)
    if (!parent) return
    // 选中卡可能藏在折叠的祖先里：沿途全部展开，否则插入后看不见
    const chain: string[] = []
    for (let cur: TreeNode | undefined = parent; cur; cur = cur.parent ? getNode(pr, cur.parent) : undefined) {
      chain.push(cur.id)
    }
    if (chain.some((id) => get().collapsed.has(id))) {
      const collapsed = new Set(get().collapsed)
      for (const id of chain) collapsed.delete(id)
      set({ collapsed })
    }
    let createdLine: number | undefined
    get().applyLines((l, p) => {
      const res = insertChildWithInfo(l, p, parentId, text)
      createdLine = res.lineIndex
      return res.lines
    }, { autosave: true })
    const created = createdLine !== undefined ? getNode(get().pr!, `${parent.blockIndex}:${createdLine}`) : undefined
    if (created) set({ selectedId: created.id, selectedIds: [created.id], focusRequest: get().focusRequest + 1 })
  },

  /** Markdown 选区 → AI 提炼为树（流式）：token 实时显示，完成后弹草稿，确认才追加 */
  async aiStructureSelection(text) {
    const { filePath } = get()
    if (!text.trim() || !filePath) return
    aiAbort?.abort()
    const controller = new AbortController()
    aiAbort = controller
    const reqId = ++aiRequestSeq
    set({ aiBusy: true, streamText: '', streamAction: 'structure', error: null })
    try {
      const res = await streamAiStructure(text, (chunk) => {
        if (reqId !== aiRequestSeq || get().filePath !== filePath) return
        set((s) => ({ streamText: (s.streamText ?? '') + chunk, streamAction: 'structure' }))
      }, controller.signal)
      if (!res.ok || !res.tree) {
        if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: `ai:${res.error ?? 'bad-output'}` })
        return
      }
      if (get().filePath !== filePath) {
        if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: 'ai:file-changed' })
        return
      }
      if (reqId !== aiRequestSeq) return
      set({ aiBusy: false, streamText: null, streamAction: null, treeDraft: treeSpecToLines(res.tree).join('\n'), dialog: 'tree' })
    } catch (e) {
      if (isAbort(e)) return
      if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: 'ai:internal' })
    }
  },

  setTreeDraft(text) { set({ treeDraft: text }) },

  async submitTreeDraft() {
    const { treeDraft, pr } = get()
    if (!treeDraft || !pr || !treeDraft.trim()) return false
    const body = treeDraft.split(/\r?\n/)
    const lines = appendTreeSpecBlock(pr.lines, body)
    if (lines.length === pr.lines.length) return false
    const nextPr = parseMd(serializeMd(pr, lines))
    set({ lines: nextPr.lines, pr: nextPr, dirty: true, docVersion: get().docVersion + 1, view: 'canvas', dialog: null, treeDraft: null, error: null })
    const lastBlock = nextPr.blocks[nextPr.blocks.length - 1]
    const rootId = lastBlock?.roots[0]
    if (rootId) set({ selectedId: rootId, selectedIds: [rootId], focusRequest: get().focusRequest + 1 })
    await get().save()
    return true
  },

  blockMarkdownOf(nodeId) {
    const { pr } = get()
    return pr ? blockMarkdownOf(pr, nodeId) : ''
  },

  async aiReason(nodeId, userPrompt) {
    const { pr, filePath } = get()
    const node = pr && getNode(pr, nodeId)
    if (!node || !filePath) return
    const targetText = node.text
    const targetLine = node.lineIndex
    const block = pr!.blocks[node.blockIndex]
    const blockIndex = block.blockIndex
    const rootText = blockRootText(pr!, block)
    const prompt = userPrompt?.trim() || ''
    // 只记录人主动写的提问；留空走默认推理的不进历史
    if (prompt) {
      const label = nodeLabels(pr!).get(node.id) ?? ''
      set({ promptHistory: appendPromptHistory(get().promptHistory, filePath, 'reason', targetText, label, prompt) })
    }
    aiAbort?.abort()
    const controller = new AbortController()
    aiAbort = controller
    const reqId = ++aiRequestSeq
    set({ aiBusy: true, streamText: '', streamAction: 'reason', error: null })
    try {
      const res = await streamAi(
        {
          action: 'reason',
          blockMarkdown: withoutAnnotationLines(get().blockMarkdownOf(nodeId)),
          targetText: targetText.replace(/^❓\s*/, ''),
          annotations: node.annotations.map((a) => a.text),
          userPrompt: prompt || undefined,
        },
        (chunk) => {
          // 已切到别的文件/已有更新的 AI 请求：不把旧 token 混进当前面板
          if (reqId !== aiRequestSeq || get().filePath !== filePath) return
          set((s) => ({ streamText: (s.streamText ?? '') + chunk, streamAction: 'reason' }))
        },
        controller.signal,
      )
      if (!res.ok || !res.candidates) {
        if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: `ai:${res.error ?? 'bad-output'}` })
        return
      }
      if (get().filePath !== filePath) {
        // 切走了：把结果写回发起时的文件；不碰当前文件的 AI 状态
        try {
          const outcome = await writeCandidatesToFile(filePath, blockIndex, rootText, targetText, res.candidates, targetLine)
          if (outcome !== 'ok') set({ error: outcome === 'stale' ? 'ai:stale' : 'ai:write-failed' })
        } catch {
          set({ error: 'ai:write-failed' })
        }
        return
      }
      if (reqId !== aiRequestSeq) return // 已被更新的请求取代
      // 只在发起时那棵树内重新定位；绝不把候选写进另一棵树
      const current = sameBlockNode(get().pr!, blockIndex, rootText, targetText, targetLine)
      if (!current) {
        set({ aiBusy: false, streamText: null, streamAction: null, error: 'ai:stale' })
        return
      }
      get().applyLines((l, p) => insertCandidates(l, p, current.id, res.candidates!), { autosave: true })
      set({ aiBusy: false, streamText: null, streamAction: null })
    } catch (e) {
      if (isAbort(e)) return
      if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: 'ai:internal' })
    }
  },

  async aiExplainDown(nodeId, userPrompt) {
    const { pr, filePath } = get()
    const node = pr && getNode(pr, nodeId)
    if (!node || !filePath) return
    const targetText = node.text
    const targetLine = node.lineIndex
    const block = pr!.blocks[node.blockIndex]
    const blockIndex = block.blockIndex
    const rootText = blockRootText(pr!, block)
    const prompt = userPrompt?.trim() || ''
    if (prompt) {
      const label = nodeLabels(pr!).get(node.id) ?? ''
      set({ promptHistory: appendPromptHistory(get().promptHistory, filePath, 'explain-down', targetText, label, prompt) })
    }
    aiAbort?.abort()
    const controller = new AbortController()
    aiAbort = controller
    const reqId = ++aiRequestSeq
    set({ aiBusy: true, streamText: '', streamAction: 'explain-down', error: null })
    try {
      const res = await streamAi(
        {
          action: 'explain-down',
          blockMarkdown: withoutAnnotationLines(get().blockMarkdownOf(nodeId)),
          targetText: targetText.replace(/^❓\s*/, ''),
          userPrompt: prompt || undefined,
        },
        (chunk) => {
          if (reqId !== aiRequestSeq || get().filePath !== filePath) return
          set((s) => ({ streamText: (s.streamText ?? '') + chunk, streamAction: 'explain-down' }))
        },
        controller.signal,
      )
      if (!res.ok || !res.candidates) {
        if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: `ai:${res.error ?? 'bad-output'}` })
        return
      }
      if (get().filePath !== filePath) {
        // 切走了：分支候选写回发起时的文件（与 aiReason 同一条回写路径）
        try {
          const outcome = await writeCandidatesToFile(filePath, blockIndex, rootText, targetText, res.candidates, targetLine)
          if (outcome !== 'ok') set({ error: outcome === 'stale' ? 'ai:stale' : 'ai:write-failed' })
        } catch {
          set({ error: 'ai:write-failed' })
        }
        return
      }
      if (reqId !== aiRequestSeq) return
      const current = sameBlockNode(get().pr!, blockIndex, rootText, targetText, targetLine)
      if (!current) {
        set({ aiBusy: false, streamText: null, streamAction: null, error: 'ai:stale' })
        return
      }
      get().applyLines((l, p) => insertCandidates(l, p, current.id, res.candidates!), { autosave: true })
      set({ aiBusy: false, streamText: null, streamAction: null })
    } catch (e) {
      if (isAbort(e)) return
      if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: 'ai:internal' })
    }
  },

  async aiExplainUp(parentId, childId, userPrompt) {
    const { pr, filePath } = get()
    if (!pr || !filePath) return
    const parent = getNode(pr, parentId)
    const child = getNode(pr, childId)
    if (!parent || !child || child.parent !== parent.id) return
    const parentText = parent.text
    const childText = child.text
    const parentLine = parent.lineIndex
    const childLine = child.lineIndex
    const block = pr.blocks[parent.blockIndex]
    const blockIndex = block.blockIndex
    const rootText = blockRootText(pr, block)
    const prompt = userPrompt?.trim() || ''
    if (prompt) {
      const label = nodeLabels(pr).get(parent.id) ?? ''
      set({ promptHistory: appendPromptHistory(get().promptHistory, filePath, 'explain-up', parentText, label, prompt) })
    }
    aiAbort?.abort()
    const controller = new AbortController()
    aiAbort = controller
    const reqId = ++aiRequestSeq
    set({ aiBusy: true, streamText: '', streamAction: 'explain-up', error: null })
    try {
      const res = await streamAi(
        {
          action: 'explain-up',
          blockMarkdown: withoutAnnotationLines(blockMarkdownOf(pr, parent.id)),
          targetText: parentText.replace(/^❓\s*/, ''),
          parentText: parentText.replace(/^❓\s*/, ''),
          childText: childText.replace(/^❓\s*/, ''),
          userPrompt: prompt || undefined,
        },
        (chunk) => {
          if (reqId !== aiRequestSeq || get().filePath !== filePath) return
          set((s) => ({ streamText: (s.streamText ?? '') + chunk, streamAction: 'explain-up' }))
        },
        controller.signal,
      )
      const premise = (res.premise ?? '').trim()
      if (!res.ok || !premise) {
        if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: `ai:${res.error ?? 'bad-output'}` })
        return
      }
      const withMark = premise.replace(/\s*✦\s*$/, '') + ' ✦'
      if (get().filePath !== filePath) {
        // 切走了：中间层写回发起时的文件（与 aiReason 同一条回写路径）
        try {
          const { outcome, lineIndex } = await insertBetweenToFile(filePath, blockIndex, rootText, parentText, childText, withMark, parentLine, childLine)
          if (outcome !== 'ok') {
            set({ error: outcome === 'stale' ? 'ai:stale' : 'ai:write-failed' })
          } else if (reqId === aiRequestSeq) {
            // 切回原文件且会话仍在时 ↻ 可用（spec 承诺）
            set({ regenTarget: { filePath, blockIndex, rootText, key: nodeTextKey(premise), parentText, childText, hintLine: lineIndex } })
          }
        } catch {
          set({ error: 'ai:write-failed' })
        }
        return
      }
      if (reqId !== aiRequestSeq) return
      const curParent = sameBlockNode(get().pr!, blockIndex, rootText, parentText, parentLine)
      const curChild = sameBlockNode(get().pr!, blockIndex, rootText, childText, childLine)
      if (!curParent || !curChild || curChild.parent !== curParent.id) {
        set({ aiBusy: false, streamText: null, streamAction: null, error: 'ai:stale' })
        return
      }
      let newLine = curChild.lineIndex
      get().applyLines((l, p) => {
        const r = insertBetween(l, p, curParent.id, curChild.id, withMark)
        newLine = r.lineIndex
        return r.lines
      }, { autosave: true, keepRegen: true })
      set({
        aiBusy: false, streamText: null, streamAction: null,
        regenTarget: { filePath, blockIndex, rootText, key: nodeTextKey(premise), parentText, childText, hintLine: newLine },
      })
    } catch (e) {
      if (isAbort(e)) return
      if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: 'ai:internal' })
    }
  },

  async aiExplainRegen(note) {
    const { pr, filePath, regenTarget: rt } = get()
    if (!pr || !filePath || !rt || rt.filePath !== filePath) return
    // 限定在发起时的那棵树：另一棵树的同文本结点绝不误改
    const current = sameBlockNode(pr, rt.blockIndex, rt.rootText, rt.key, rt.hintLine)
    if (!current) return
    const prevText = current.text.replace(/^❓\s*/, '').replace(/\s*✦\s*$/, '')
    const block = pr.blocks[current.blockIndex]
    const blockIndex = block.blockIndex
    const rootText = blockRootText(pr, block)
    const noteText = note?.trim() || ''
    if (noteText) {
      const label = nodeLabels(pr).get(current.id) ?? ''
      set({ promptHistory: appendPromptHistory(get().promptHistory, filePath, 'explain-up', current.text, label, noteText) })
    }
    aiAbort?.abort()
    const controller = new AbortController()
    aiAbort = controller
    const reqId = ++aiRequestSeq
    set({ aiBusy: true, streamText: '', streamAction: 'explain-up', error: null })
    try {
      const res = await streamAi(
        {
          action: 'explain-up',
          blockMarkdown: withoutAnnotationLines(blockMarkdownOf(pr, current.id)),
          targetText: rt.parentText,
          parentText: rt.parentText,
          childText: rt.childText,
          prevText,
          note: noteText || undefined,
        },
        (chunk) => {
          if (reqId !== aiRequestSeq || get().filePath !== filePath) return
          set((s) => ({ streamText: (s.streamText ?? '') + chunk, streamAction: 'explain-up' }))
        },
        controller.signal,
      )
      const premise = (res.premise ?? '').trim()
      if (!res.ok || !premise) {
        if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: `ai:${res.error ?? 'bad-output'}` })
        return
      }
      if (reqId !== aiRequestSeq) return
      // 期间若有其他编辑：regenTarget 已被清空，不往语义已变的行上写
      const still = get().regenTarget
      if (!still || still.key !== rt.key || get().filePath !== filePath) {
        set({ aiBusy: false, streamText: null, streamAction: null, error: 'ai:stale' })
        return
      }
      const target = sameBlockNode(get().pr!, rt.blockIndex, rt.rootText, rt.key, rt.hintLine)
      if (!target) {
        set({ aiBusy: false, streamText: null, streamAction: null, error: 'ai:stale' })
        return
      }
      // 传裸文本：updateNodeText 会按 aiOrigin 标记补且只补一个 ✦
      const bare = premise.replace(/\s*✦\s*$/g, '').replace(/\s*✦\s*/g, ' ').trim()
      get().applyLines((l, p) => updateNodeText(l, p, target.id, bare), { autosave: true, keepRegen: true })
      set({
        aiBusy: false, streamText: null, streamAction: null,
        regenTarget: { ...rt, key: nodeTextKey(bare), hintLine: target.lineIndex },
      })
    } catch (e) {
      if (isAbort(e)) return
      if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: 'ai:internal' })
    }
  },

  async aiCheck(nodeId) {
    const { pr, filePath } = get()
    const node = pr && getNode(pr, nodeId)
    if (!node || !filePath) return
    const targetText = node.text
    const targetLine = node.lineIndex
    const block = pr!.blocks[node.blockIndex]
    const blockIndex = block.blockIndex
    const rootText = blockRootText(pr!, block)
    aiAbort?.abort()
    const controller = new AbortController()
    aiAbort = controller
    const reqId = ++aiRequestSeq
    set({ aiBusy: true, streamText: '', streamAction: 'check', error: null })
    try {
      const res = await streamAi(
        { action: 'check', blockMarkdown: withoutAnnotationLines(get().blockMarkdownOf(nodeId)), targetText: targetText.replace(/^❓\s*/, '') },
        (chunk) => {
          if (reqId !== aiRequestSeq || get().filePath !== filePath) return
          set((s) => ({ streamText: (s.streamText ?? '') + chunk, streamAction: 'check' }))
        },
        controller.signal,
      )
      if (!res.ok || !res.check) {
        if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: `ai:${res.error ?? 'bad-output'}` })
        return
      }
      if (get().filePath !== filePath) {
        if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: 'ai:file-changed' })
        return
      }
      if (reqId !== aiRequestSeq) return
      set({ aiBusy: false, streamText: null, streamAction: null, checkDraft: { filePath, blockIndex, blockRootText: rootText, targetText, targetLine, text: res.check } })
    } catch (e) {
      if (isAbort(e)) return
      if (reqId === aiRequestSeq) set({ aiBusy: false, streamText: null, streamAction: null, error: 'ai:internal' })
    }
  },

  cancelAi() {
    aiAbort?.abort()
    aiAbort = null
    aiRequestSeq++
    set({ aiBusy: false, streamText: null, streamAction: null, error: null })
  },

  adoptCheck() {
    const { checkDraft } = get()
    if (!checkDraft) return
    if (get().filePath !== checkDraft.filePath) {
      set({ checkDraft: null, error: 'ai:file-changed' })
      return
    }
    const current = sameBlockNode(get().pr!, checkDraft.blockIndex, checkDraft.blockRootText, checkDraft.targetText, checkDraft.targetLine)
    if (!current) {
      set({ checkDraft: null, error: 'ai:stale' })
      return
    }
    get().applyLines((l, p) => addAnnotation(l, p, current.id, checkDraft.text), { autosave: true })
    set({ checkDraft: null })
  },

  editAnnotation(nodeId, lineIndex, text) {
    get().applyLines((l, p) => updateAnnotation(l, p, nodeId, lineIndex, text), { autosave: true })
  },

  removeAnnotation(nodeId, lineIndex) {
    get().applyLines((l, p) => deleteAnnotation(l, p, nodeId, lineIndex), { autosave: true })
  },

  setColor(nodeId, color) {
    get().applyLines((l, p) => setCardColor(l, p, nodeId, color), { autosave: true })
  },

  toggleImageTextAbove(nodeId) {
    const { pr } = get()
    const node = pr && getNode(pr, nodeId)
    if (!pr || !node) return
    get().applyLines((l, p) => setImageTextAbove(l, p, nodeId, !node.flags.imageTextAbove), { autosave: true })
  },

  setNodeAlign(nodeId, align) {
    get().applyLines((l, p) => setCardAlign(l, p, nodeId, align), { autosave: true })
  },

  toggleNodeSide(nodeId) {
    get().applyLines((l, p) => toggleNodeSide(l, p, nodeId), { autosave: true })
  },

  setForkColor(nodeId, color) {
    get().applyLines((l, p) => setForkColorOp(l, p, nodeId, color), { autosave: true })
  },

  setRelationLabel(nodeId, label) {
    get().applyLines((l, p) => setEdgeLabelOp(l, p, nodeId, label), { autosave: true })
  },

  setForkLabel(nodeId, scope, label) {
    get().applyLines((l, p) => setForkLabelOp(l, p, nodeId, scope, label), { autosave: true })
  },
  rejectCheck() { set({ checkDraft: null }) },

  async startArchive(nodeId) {
    const { lines, pr } = get()
    const node = pr && getNode(pr, nodeId)
    if (!node || !pr) return false
    // 门禁：范围内还有 ❓ 候选未处理（只看结点 flags，正文里的 ❓ 不误堵）
    if (subtreeHasPending(pr, node)) {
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
      // 取案例库当前哈希，多设备并发归档时由服务端 409 保护
      const cases = await api.file('context/cases.md')
      await api.archive(archiveDraft, cases.hash)
      set({ archiveDraft: null, dialog: null, error: null })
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
  // 右侧内容栏互斥，避免两个面板叠在一起
  setShowCandidates(showCandidates) { set(showCandidates ? { showCandidates, showPrompts: false } : { showCandidates }) },
  setShowPrompts(showPrompts) { set(showPrompts ? { showPrompts, showCandidates: false } : { showPrompts }) },
}))
