// 行操作：所有编辑都作用于文件行数组（唯一事实），返回新数组（不可变）。
// 约定见 spec 决策表：插入=末子+└─+修正原末子└→├；删除=整子树+续行；候选=❓行首，采纳=去❓+行尾✦。

import type { ForkScope, ParseResult, TreeNode } from './tree'
import { getNode, parseMd } from './tree'
import { FORK_COLOR_MARKER_RE, FORK_COLOR_MARKERS, type ForkColor } from './forkColors'

export const FORK_LABELS = ['等价转换', '分类讨论', '剪枝', '展开', '进一步'] as const
export type ForkType = typeof FORK_LABELS[number]
export type MoveSide = 'left' | 'right'
// side-left / side-right：作为目标的横向子结点（同行挂在目标左/右侧，写 〔左侧〕/〔右侧〕）
export type MovePlacement = MoveSide | 'child' | 'side-left' | 'side-right'
export type MergeMode = MoveSide | 'child'

const UNIT_PIPE = '│  ' // 有弟妹的层级单位
const UNIT_SPACE = '   ' // └─（末子）之下的层级单位
const NBSP = ' '

/** 保护行首空格与空行：空格转 NBSP，避免 Markdown/trim 吞掉；空行至少留一个 NBSP */
export function protectContentLine(line: string): string {
  const lead = /^[ \t]*/.exec(line)?.[0] ?? ''
  if (line.trim() === '') return NBSP.repeat(Math.max(1, lead.length))
  return line.replace(/^[ \t]+/, (s) => NBSP.repeat(s.length))
}

/** 编辑框展示时把 NBSP 还原成普通空格 */
export function unprotectContentLine(line: string): string {
  return line.replace(/ /g, ' ')
}

function nodeOf(pr: ParseResult, nodeId: string): TreeNode {
  const n = getNode(pr, nodeId)
  if (!n) throw new Error(`结点不存在：${nodeId}`)
  return n
}

/** 结点子树覆盖的行号集合（标签+主行+续行+附注+全部后代） */
function subtreeLineIndexes(pr: ParseResult, node: TreeNode): number[] {
  const idx = [node.lineIndex, ...node.contLines, ...node.annotations.map((a) => a.lineIndex)]
  if (node.edgeLabelLine !== undefined) idx.push(node.edgeLabelLine)
  for (const cid of node.children) idx.push(...subtreeLineIndexes(pr, nodeOf(pr, cid)))
  return idx
}

/** 结点子树的最后一行 +1 = 子代插入点 */
function insertPoint(pr: ParseResult, node: TreeNode): number {
  return Math.max(...subtreeLineIndexes(pr, node)) + 1
}

/** 新子行的树符前缀：各级单位 = 祖先（含本结点）是否末子 → │ 或 空格 */
function childPrefix(pr: ParseResult, node: TreeNode): string {
  if (node.depth < 0) return '' // 根的子代无前缀
  // 收集从根到本结点的链
  const chain: TreeNode[] = []
  let cur: TreeNode | undefined = node
  while (cur && cur.depth >= 0) {
    chain.unshift(cur)
    cur = cur.parent ? nodeOf(pr, cur.parent) : undefined
  }
  // 每一级的单位由「该级结点是否为其父的末子」决定
  return chain
    .map((n) => {
      const parent = n.parent ? nodeOf(pr, n.parent) : undefined
      const isLast = parent ? parent.children[parent.children.length - 1] === n.id : true
      return isLast ? UNIT_SPACE : UNIT_PIPE
    })
    .join('')
}

/** 原末子的 └ 修正为 ├ */
function fixPrevLastChild(lines: string[], pr: ParseResult, node: TreeNode): string[] {
  if (node.children.length === 0) return lines.slice()
  const lastChild = nodeOf(pr, node.children[node.children.length - 1])
  const i = lastChild.lineIndex
  const out = lines.slice()
  out[i] = out[i].replace('└', '├')
  return out
}

/** 是否为其父的末子（根无父 → 视为末子，决定新兄弟用 └ 还是 ├） */
function isLastChild(pr: ParseResult, node: TreeNode): boolean {
  if (!node.parent) return true
  const parent = nodeOf(pr, node.parent)
  return parent.children[parent.children.length - 1] === node.id
}

// 作为裸根行时会被 parser 重新分类的前导字符（空白/#/↓/树符/续行符/代码围栏）
const UNSAFE_ROOT_START = /^(?:[ \t 　]|#|↓|[├└][─—━]|→|↩|⚠|❓|\*|（|\(|```|~~~)/

// 续行若以这些字符开头，parser 会把它当注释/标签/附注/结点/围栏/裸│；用 NBSP 逃逸
const UNSAFE_CONT_START = /^(?:#|↓|⚠|[├└][─—━]|```|~~~|│+\s*$|\|+\s*$)/
function protectContinuationLine(line: string): string {
  if (line.startsWith(' ')) return line
  const protectedLine = protectContentLine(line)
  return UNSAFE_CONT_START.test(protectedLine) ? ' ' + protectedLine : protectedLine
}

/** 根结点必须能作为裸文本行存活；否则报错，避免卡片静默消失 */
export function assertSafeRootText(text: string): void {
  const first = text.split(/\r?\n/)[0] ?? ''
  if (!first.trim() || UNSAFE_ROOT_START.test(first)) {
    throw new Error('根结点内容不能为空，或以 # / ↓ / 树符 / 箭头 / 列表符 / 代码围栏 / 缩进 开头')
  }
}

export type NodeSide = 'left' | 'right'

export function insertChild(lines: string[], pr: ParseResult, nodeId: string, text: string, fork?: ForkType, side?: NodeSide): string[] {
  return insertChildWithInfo(lines, pr, nodeId, text, fork, side).lines
}

export function insertChildWithInfo(lines: string[], pr: ParseResult, nodeId: string, text: string, fork?: ForkType, side?: NodeSide): { lines: string[]; lineIndex: number } {
  const node = nodeOf(pr, nodeId)
  const out = fixPrevLastChild(lines, pr, node)
  const prefix = childPrefix(pr, node)
  const at = insertPoint(pr, node)
  const parts = text.split(/\r?\n/)
  const main = protectContentLine(parts[0] ?? '')
  const cont = parts.slice(1).map((l) => `${prefix}   ${protectContinuationLine(l)}`)
  const marked = side === 'left' ? `${main} 〔左侧〕` : side === 'right' ? `${main} 〔右侧〕` : main
  const newLines = [
    ...(fork ? [`${prefix}↓ ${fork}`] : []),
    `${prefix}└─ ${marked}`,
    ...cont,
  ]
  out.splice(at, 0, ...newLines)
  return { lines: out, lineIndex: at + (fork ? 1 : 0) }
}

/** 按当前树结构重排所有分支的缩进单位（│/空格），修复插入/删除后的陈旧单位 */
function normalizeBranchUnits(lines: string[], pr: ParseResult): string[] {
  let out = lines
  for (const block of pr.blocks) {
    for (const node of block.nodes) {
      if (!node.parent) continue
      out = setBranchLastUnit(out, pr, node.id, isLastChild(pr, node))
    }
  }
  return out
}

/** 按树的兄弟顺序归一化树符：末子 └，其余 ├（删除/拒绝候选后修复体例） */
function normalizeGlyphs(lines: string[], eol: '\n' | '\r\n'): string[] {
  const pr = parseMd(lines.join(eol))
  const out = lines.slice()
  for (const block of pr.blocks) {
    for (const node of block.nodes) {
      if (node.children.length === 0) continue
      node.children.forEach((cid, idx) => {
        const child = getNode(pr, cid)
        if (!child) return
        const glyph = idx === node.children.length - 1 ? '└' : '├'
        out[child.lineIndex] = out[child.lineIndex].replace(/[├└](?=[─—━])/, glyph)
      })
    }
  }
  return normalizeBranchUnits(out, pr)
}

/**
 * 分支的「是否末子」变化后，更新该分支所有行（树符/标签/续行/附注/注释）
 * 中表示这一级分支的缩进单位。只改这一级单位，保留其余缩进。
 */
function setBranchLastUnit(lines: string[], pr: ParseResult, branchId: string, last: boolean): string[] {
  const branch = nodeOf(pr, branchId)
  if (branch.depth < 0) return lines // 根的子代没有缩进单位
  const offset = branch.depth * 3
  const structuralPrefix = new RegExp(`^(?:│  |   ){${branch.depth}}`)
  const want = last ? '   ' : '│  '
  const end = Math.max(...subtreeLineIndexes(pr, branch))
  const out = lines.slice()
  for (let i = branch.lineIndex + 1; i <= end; i++) {
    const line = out[i]
    if (!structuralPrefix.test(line)) continue
    const unit = line.slice(offset, offset + 3)
    if (unit !== want && (unit === '│  ' || unit === '   ')) {
      out[i] = line.slice(0, offset) + want + line.slice(offset + 3)
    }
  }
  return out
}

export function insertCandidates(lines: string[], pr: ParseResult, nodeId: string, texts: string[]): string[] {
  const node = nodeOf(pr, nodeId)
  const out = fixPrevLastChild(lines, pr, node)
  const prefix = childPrefix(pr, node)
  const at = insertPoint(pr, node)
  // 多条候选：前 N-1 条 ├，最后一条 └，保持树符末位语义
  const rows = texts.map((t, i) => `${prefix}${i === texts.length - 1 ? '└─' : '├─'} ❓ ${t}`)
  out.splice(at, 0, ...rows)
  return out
}

/**
 * 在该结点之后插入兄弟结点（Enter 新建兄弟）：
 * 位置 = 该结点子树末尾之后；末子→新行用 └ 且原行 └→├；中间子→新行用 ├，后续末子不变。
 * 根结点（多根森林）→ 新根行（无前缀）。
 */
export function insertSibling(lines: string[], pr: ParseResult, nodeId: string, text: string, fork?: ForkType): string[] {
  return insertSiblingWithInfo(lines, pr, nodeId, text, fork).lines
}

export function insertSiblingWithInfo(lines: string[], pr: ParseResult, nodeId: string, text: string, fork?: ForkType): { lines: string[]; lineIndex: number } {
  const node = nodeOf(pr, nodeId)
  if (!node.parent) assertSafeRootText(text)
  const out = lines.slice()
  let glyph = ''
  let prefix = ''
  let sideMark = ''
  if (node.parent) {
    const parent = nodeOf(pr, node.parent)
    prefix = childPrefix(pr, parent)
    // 横向子结点（〔左侧〕/〔右侧〕）的兄弟继承同一侧：同一父结点下的多个横向分叉保持同列纵向排布
    sideMark = node.flags.sideLeft ? ' 〔左侧〕' : node.flags.sideRight ? ' 〔右侧〕' : ''
    if (isLastChild(pr, node)) {
      glyph = '└─ '
      out[node.lineIndex] = out[node.lineIndex].replace('└', '├')
    } else {
      glyph = '├─ '
    }
  }
  const at = insertPoint(pr, node)
  const parts = text.split(/\r?\n/)
  const main = protectContentLine(parts[0] ?? '')
  const cont = parts.slice(1).map((l) => `${prefix}   ${protectContinuationLine(l)}`)
  const newLines = [
    ...(fork ? [`${prefix}↓ ${fork}`] : []),
    `${prefix}${glyph}${main}${sideMark}`,
    ...cont,
  ]
  out.splice(at, 0, ...newLines)
  return { lines: out, lineIndex: at + (fork ? 1 : 0) }
}

export interface ConvergeResult {
  lines: string[]
  blockIndex: number
  lineIndex: number
}

/**
 * 汇聚结点：把同一父结点下的多个同级结点汇聚到一张新的下层卡。
 * - 来源结点若还没有稳定引用 id，在其行尾补 `〔#id〕`
 * - 新结点作为公共父结点的末子插入（child 缩进结构），行尾带 `〔汇聚 #id…〕`
 * - 渲染/布局时该标记会隐藏父→新结点的直连边，改为各来源→新结点的边
 */
export function createConvergenceNode(
  lines: string[],
  pr: ParseResult,
  sourceIds: string[],
  text = '',
): ConvergeResult {
  const uniq = [...new Set(sourceIds)]
  if (uniq.length < 2) throw new Error('汇聚至少需要选择 2 个同级结点')
  const sources = uniq.map((id) => nodeOf(pr, id))
  if (sources.some((n) => n.flags.convergeFrom?.length)) {
    throw new Error('汇聚结点不能作为汇聚来源（请选择同级的普通结点）')
  }
  const blockIndex = sources[0].blockIndex
  if (sources.some((n) => n.blockIndex !== blockIndex)) throw new Error('汇聚结点必须来自同一棵树')
  const parentId = sources[0].parent
  if (sources.some((n) => n.parent !== parentId)) throw new Error('汇聚结点必须同级（同一父结点）')

  const block = pr.blocks[blockIndex]
  const used = new Set(block.nodes.map((n) => n.flags.nodeId).filter((x): x is string => !!x))
  const genId = () => {
    for (;;) {
      const id = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
      if (!used.has(id)) { used.add(id); return id }
    }
  }

  const out = lines.slice()
  const refIds = sources.map((s) => {
    if (s.flags.nodeId) return s.flags.nodeId
    const id = genId()
    out[s.lineIndex] = `${out[s.lineIndex].replace(/\s+$/, '')} 〔#${id}〕`
    return id
  })

  const marker = `〔汇聚 ${refIds.map((id) => `#${id}`).join(' ')}〕`
  const parts = text.split(/\r?\n/)
  const first = (parts[0] ?? '').replace(/\s+$/, '')
  const firstLine = first.trim() ? `${first} ${marker}` : marker
  const fullText = [firstLine, ...parts.slice(1)].join('\n')

  if (parentId) {
    const res = insertChildWithInfo(out, pr, parentId, fullText)
    return { lines: res.lines, blockIndex, lineIndex: res.lineIndex }
  }
  // 多根森林：作为文末新根插入块末（闭合围栏前）；多行文本按根续行缩进保真
  assertSafeRootText(firstLine)
  const at = block.endLine
  const rootCont = parts.slice(1).map((l) => `   ${protectContinuationLine(l)}`)
  out.splice(at, 0, protectContentLine(firstLine), ...rootCont)
  return { lines: out, blockIndex, lineIndex: at }
}

/**
 * 父子之间插入中间结点（AI解释·向上分叉）：M 顶替 child 的原槽位，
 * child 连同整个子树（含 ↓ 标签、⚠ 附注、续行）降一级挂到 M 下。
 * 不复用 reindentSpan：它只在「末子状态翻转」时补缩进单位，
 * 表达不了「有父结点、但整体无条件降一级」。
 */
export function insertBetween(
  lines: string[],
  pr: ParseResult,
  parentId: string,
  childId: string,
  text: string,
): { lines: string[]; lineIndex: number } {
  const parent = nodeOf(pr, parentId)
  const child = nodeOf(pr, childId)
  if (child.parent !== parent.id) throw new Error('只能插入到父子结点之间')

  const start = child.edgeLabelLine ?? child.lineIndex
  const end = Math.max(...subtreeLineIndexes(pr, child))
  const oldBase = /^[ \t│　]*/.exec(lines[child.lineIndex])?.[0] ?? ''
  // M 是否末子 = child 原本是否末子（槽位不变）；该级单位决定子树整体加深的缩进
  const unit = isLastChild(pr, child) ? UNIT_SPACE : UNIT_PIPE
  const glyph = /^[├└][─—━]+\s?/.exec(lines[child.lineIndex].slice(oldBase.length))?.[0] ?? '└─ '
  const main = protectContentLine((text.split(/\r?\n/)[0] ?? '').replace(/\s+$/, ''))

  const shifted = lines.slice(start, end + 1).map((line) => {
    if (line.trim() === '') return line // 真空行保持原样
    const rel = line.startsWith(oldBase) ? line.slice(oldBase.length) : line
    return `${oldBase}${unit}${rel}`
  })

  const out = [
    ...lines.slice(0, start),
    `${oldBase}${glyph}${main}`,
    ...shifted,
    ...lines.slice(end + 1),
  ]
  // 横向子结点被插入的中间结点顶替：M 继承 child 的横向侧标记（同一槽位），child 降为 M 的下方子结点（清标记）
  const side: MoveSide | null = child.flags.sideLeft ? 'left' : child.flags.sideRight ? 'right' : null
  out[start] = withSideMarker(out[start], side)
  const childMain = child.lineIndex + 1
  if (childMain >= 0 && childMain < out.length) out[childMain] = withSideMarker(out[childMain], null)
  return { lines: normalizeGlyphs(out, pr.eol), lineIndex: start }
}

export type CardAlign = 'left' | 'center' | 'right'

/** 图片结点：说明文字放图片上方（行尾 〔文在上〕）或下方（默认） */
export function setImageTextAbove(lines: string[], pr: ParseResult, nodeId: string, above: boolean): string[] {
  const node = nodeOf(pr, nodeId)
  const out = lines.slice()
  const i = node.lineIndex
  if (above) {
    if (!node.flags.imageTextAbove) out[i] = `${out[i].replace(/\s+$/, '')} 〔文在上〕`
  } else {
    out[i] = out[i].replace(/\s*〔文在上〕/g, '')
  }
  return out
}

/** 设置卡片正文对齐；标记写进行尾，默认左对齐不加标记 */
export function setCardAlign(lines: string[], pr: ParseResult, nodeId: string, align: CardAlign): string[] {
  const node = nodeOf(pr, nodeId)
  const out = lines.slice()
  let line = out[node.lineIndex].replace(/\s*〔居中〕/g, '').replace(/\s*〔右对齐〕/g, '')
  if (align === 'center') line = line.replace(/\s*$/, '') + ' 〔居中〕'
  else if (align === 'right') line = line.replace(/\s*$/, '') + ' 〔右对齐〕'
  out[node.lineIndex] = line
  return out
}

/** 行尾侧标记（〔左侧〕/〔右侧〕）：替换或清除，保留其它标记；分叉色标记保持在侧标记之后 */
function withSideMarker(line: string, side: MoveSide | null): string {
  let next = line.replace(/\s*〔(?:左侧|右侧)〕/g, '')
  if (!side) return next
  const marker = side === 'left' ? ' 〔左侧〕' : ' 〔右侧〕'
  const fork = /\s*〔分叉[红橙绿蓝紫]〕/.exec(next)
  if (fork) next = next.slice(0, fork.index) + marker + next.slice(fork.index)
  else next = next.replace(/\s*$/, '') + marker
  return next
}

/** 重排搬运后的子树行：清掉主行上的横向侧标记（非横向去向不再挂在原父的横向侧） */
function clearSideMarkerAt(rendered: string[], mainOffset: number): void {
  if (mainOffset >= 0 && mainOffset < rendered.length) {
    rendered[mainOffset] = withSideMarker(rendered[mainOffset], null)
  }
}

/** 切换子结点的展开侧：下方(无标记) → 左侧 → 右侧 → 下方；默认无标记 */
export function toggleNodeSide(lines: string[], pr: ParseResult, nodeId: string): string[] {
  const node = nodeOf(pr, nodeId)
  const out = lines.slice()
  // 循环：无 → 左 → 右 → 无（withSideMarker 保证侧标记在分叉色标记之前）
  const next: MoveSide | null = node.flags.sideLeft ? 'right' : node.flags.sideRight ? null : 'left'
  out[node.lineIndex] = withSideMarker(out[node.lineIndex], next)
  return out
}

/** 设置该结点「分叉线颜色」（作用于 该结点 → 其子结点 的所有出边；子结点自己的分叉不受影响）；null=默认色 */
export function setForkColor(lines: string[], pr: ParseResult, nodeId: string, color: ForkColor | null): string[] {
  const node = nodeOf(pr, nodeId)
  const out = lines.slice()
  let line = out[node.lineIndex].replace(FORK_COLOR_MARKER_RE, '')
  if (color) line = line.replace(/\s*$/, '') + ' ' + FORK_COLOR_MARKERS[color]
  out[node.lineIndex] = line
  return out
}

export function forkScopeOf(node: TreeNode): ForkScope {
  return node.flags.sideLeft ? 'left' : node.flags.sideRight ? 'right' : 'down'
}

export function forkLabelOf(node: TreeNode, scope: ForkScope): string | undefined {
  return scope === 'down' ? node.flags.forkLabelDown
    : scope === 'left' ? node.flags.forkLabelLeft
    : node.flags.forkLabelRight
}

const FORK_LABEL_PREFIX: Record<ForkScope, string> = { down: '下', left: '左', right: '右' }
const forkLabelMarkerRe = (scope: ForkScope) => new RegExp(`\\s*〔${FORK_LABEL_PREFIX[scope]}分叉名:[^〕]*〕`, 'g')

/** 结点行尾全部统一分叉名标记（canonical 顺序：下→左→右） */
function forkLabelMarkers(node: TreeNode): string {
  return (['down', 'left', 'right'] as ForkScope[])
    .map((s) => {
      const v = forkLabelOf(node, s)
      return v ? ` 〔${FORK_LABEL_PREFIX[s]}分叉名:${v}〕` : ''
    })
    .join('')
}

/** 统一分叉名：写在父结点行尾，作用于该结点同一分叉层级的全部子结点；与同组单独边标签互斥 */
export function setForkLabel(lines: string[], pr: ParseResult, parentId: string, scope: ForkScope, label: string | null): string[] {
  const parent = nodeOf(pr, parentId)
  const out = lines.slice()
  // 括号也转全角，避免名称里的 〔左侧〕/〔#id〕 等片段被解析成其他标记
  const value = label?.replace(/〔/g, '［').replace(/〕/g, '］').replace(/[\r\n]/g, ' ').trim()
  // 设置统一名时清掉该范围内子结点已有的单独入边标签；清空统一名时不动单条标签
  if (value) {
    const labelLines = parent.children
      .map((id) => nodeOf(pr, id))
      .filter((c) => forkScopeOf(c) === scope && c.edgeLabelLine !== undefined)
      .map((c) => c.edgeLabelLine!)
      .sort((a, b) => b - a)
    for (const i of labelLines) out.splice(i, 1)
  }
  // 父结点主行在子结点之前，删除子结点标签行不改变 parent.lineIndex
  let line = out[parent.lineIndex].replace(forkLabelMarkerRe(scope), '')
  if (value) line = `${line.replace(/\s+$/, '')} 〔${FORK_LABEL_PREFIX[scope]}分叉名:${value}〕`
  out[parent.lineIndex] = line
  return out
}

/** 设置/删除卡片的入边标签（卡片上方那条 ↓ 行）；label=null 表示删除。与父结点对应范围的统一名互斥 */
export function setEdgeLabel(lines: string[], pr: ParseResult, nodeId: string, label: string | null): string[] {
  const node = nodeOf(pr, nodeId)
  const out = lines.slice()
  const value = label?.trim()
  if (!value) {
    if (node.edgeLabelLine !== undefined) out.splice(node.edgeLabelLine, 1)
    return out
  }
  // 与所属分叉层级的统一分叉名互斥：设置单条标签时清掉父结点对应标记
  if (node.parent) {
    const parent = nodeOf(pr, node.parent)
    const scope = forkScopeOf(node)
    out[parent.lineIndex] = out[parent.lineIndex].replace(forkLabelMarkerRe(scope), '')
  }
  const prefix = /^[\s│　]*/.exec(out[node.lineIndex])?.[0] ?? ''
  if (node.edgeLabelLine !== undefined) {
    out[node.edgeLabelLine] = `${prefix}↓ ${value}`
  } else {
    out.splice(node.lineIndex, 0, `${prefix}↓ ${value}`)
  }
  return out
}

/** 编辑卡片正文（支持多行）：首行进主行，其余行写成续行，避免换行内容丢失 */
export function updateNodeContent(
  lines: string[],
  pr: ParseResult,
  nodeId: string,
  text: string,
  label?: string | null,
  align?: CardAlign,
): string[] {
  const node = nodeOf(pr, nodeId)
  const parts = text.split(/\r?\n/).map((s) => s.replace(/\s+$/, ''))
  if (node.depth < 0) assertSafeRootText(text)
  const first = protectContentLine(parts[0] ?? '')
  const out = lines.slice()

  const keepAi = node.flags.aiOrigin ? ' ✦' : ''
  const keepCtrl = node.flags.controllable ? ' ✓可控' : ''
  const keepTodo = node.flags.todo ? ' ★待续' : ''
  const keepPending = node.flags.pending ? '❓ ' : ''
  const keepRed = node.flags.red ? ' 🔴' : ''
  const keepBlue = node.flags.blue ? ' 🔵' : ''
  const alignMode = align ?? (node.flags.alignCenter ? 'center' : node.flags.alignRight ? 'right' : 'left')
  const keepAlign = alignMode === 'center' ? ' 〔居中〕' : alignMode === 'right' ? ' 〔右对齐〕' : ''
  // 横向展开侧标记随编辑保留（否则编辑一次卡片就悄悄跳回下方）
  const keepSide = node.flags.sideLeft ? ' 〔左侧〕' : node.flags.sideRight ? ' 〔右侧〕' : ''
  const keepFork = node.flags.forkColor ? ' ' + FORK_COLOR_MARKERS[node.flags.forkColor] : ''
  const keepImgAbove = node.flags.imageTextAbove ? ' 〔文在上〕' : ''
  const keepNodeId = node.flags.nodeId ? ` 〔#${node.flags.nodeId}〕` : ''
  const keepConverge = node.flags.convergeFrom?.length
    ? ` 〔汇聚 ${node.flags.convergeFrom.map((id) => `#${id}`).join(' ')}〕`
    : ''
  const keepForkLabels = forkLabelMarkers(node)
  const old = out[node.lineIndex]
  const m = /^([ \t│　]*[├└][─—━]+)(\s?)(.*)$/.exec(old)
  const tail = `${keepImgAbove}${keepNodeId}${keepConverge}${keepForkLabels}`
  out[node.lineIndex] = m
    ? `${m[1]} ${keepPending}${first}${keepAi}${keepCtrl}${keepTodo}${keepRed}${keepBlue}${keepAlign}${keepSide}${keepFork}${tail}`
    : `${keepPending}${first}${keepAi}${keepCtrl}${keepTodo}${keepRed}${keepBlue}${keepAlign}${keepSide}${keepFork}${tail}`

  // 删掉旧续行（从后往前），再在主行后插入新续行
  for (const i of [...node.contLines].sort((a, b) => b - a)) out.splice(i, 1)
  const prefix = childPrefix(pr, node) + '   '
  const cont = parts.slice(1).map((l) => `${prefix}${protectContinuationLine(l)}`)
  out.splice(node.lineIndex + 1, 0, ...cont)

  // 入边标签（可选）：与正文一起提交，避免编辑中插入/删除行导致卡片重挂
  if (label !== undefined) {
    const mainPrefix = /^[ \t│　]*/.exec(out[node.lineIndex])?.[0] ?? ''
    const value = label?.trim()
    if (!value) {
      if (node.edgeLabelLine !== undefined) out.splice(node.edgeLabelLine, 1)
    } else if (node.edgeLabelLine !== undefined) {
      out[node.edgeLabelLine] = `${mainPrefix}↓ ${value}`
    } else {
      out.splice(node.lineIndex, 0, `${mainPrefix}↓ ${value}`)
    }
  }
  return out
}

export function updateNodeText(lines: string[], pr: ParseResult, nodeId: string, text: string): string[] {
  const node = nodeOf(pr, nodeId)
  const out = lines.slice()
  const old = out[node.lineIndex]
  // 保留行尾标记（与 updateNodeContent 保持一致，避免重生成/替换正文时丢标记与汇聚链接）
  const keepAi = node.flags.aiOrigin ? ' ✦' : ''
  const keepCtrl = node.flags.controllable ? ' ✓可控' : ''
  const keepTodo = node.flags.todo ? ' ★待续' : ''
  const keepPending = node.flags.pending ? '❓ ' : ''
  const keepRed = node.flags.red ? ' 🔴' : ''
  const keepBlue = node.flags.blue ? ' 🔵' : ''
  const keepAlign = node.flags.alignCenter ? ' 〔居中〕' : node.flags.alignRight ? ' 〔右对齐〕' : ''
  const keepSide = node.flags.sideLeft ? ' 〔左侧〕' : node.flags.sideRight ? ' 〔右侧〕' : ''
  const keepFork = node.flags.forkColor ? ' ' + FORK_COLOR_MARKERS[node.flags.forkColor] : ''
  const keepImgAbove = node.flags.imageTextAbove ? ' 〔文在上〕' : ''
  const keepNodeId = node.flags.nodeId ? ` 〔#${node.flags.nodeId}〕` : ''
  const keepConverge = node.flags.convergeFrom?.length
    ? ` 〔汇聚 ${node.flags.convergeFrom.map((id) => `#${id}`).join(' ')}〕`
    : ''
  const tail = `${keepImgAbove}${keepNodeId}${keepConverge}${forkLabelMarkers(node)}`
  const m = /^([\s│　]*[├└][─—━]+)(\s?)(.*)$/.exec(old)
  out[node.lineIndex] = m
    ? `${m[1]} ${keepPending}${text}${keepAi}${keepCtrl}${keepTodo}${keepRed}${keepBlue}${keepAlign}${keepSide}${keepFork}${tail}`
    : `${keepPending}${text}${keepAi}${keepCtrl}${keepTodo}${keepRed}${keepBlue}${keepAlign}${keepSide}${keepFork}${tail}` // 根行无树符
  return out
}

export function deleteSubtree(lines: string[], pr: ParseResult, nodeId: string): { lines: string[]; removed: number } {
  const node = nodeOf(pr, nodeId)
  const idx = new Set(subtreeLineIndexes(pr, node))
  const out = lines.filter((_, i) => !idx.has(i))
  return { lines: normalizeGlyphs(out, pr.eol), removed: idx.size }
}

export function adoptCandidate(lines: string[], pr: ParseResult, nodeId: string): string[] {
  const node = nodeOf(pr, nodeId)
  const out = lines.slice()
  const line = out[node.lineIndex]
  const at = line.indexOf('❓')
  if (at < 0) return out
  out[node.lineIndex] = line.slice(0, at) + line.slice(at).replace(/^❓\s*/, '') + ' ✦'
  return out
}

export function rejectCandidate(lines: string[], pr: ParseResult, nodeId: string): string[] {
  const node = nodeOf(pr, nodeId)
  return deleteSubtree(lines, pr, node.id).lines
}

export function toggleControllable(lines: string[], pr: ParseResult, nodeId: string): string[] {
  const node = nodeOf(pr, nodeId)
  const out = lines.slice()
  const i = node.lineIndex
  if (node.flags.controllable) {
    out[i] = out[i].replace(/\s*✓可控/, '')
  } else {
    // 依序：✦ → ✓可控 → ★待续；可控标记插在 ★待续 之前
    out[i] = out[i].includes('★待续')
      ? out[i].replace(/\s*★待续\s*$/, ' ✓可控 ★待续')
      : out[i].replace(/\s*$/, '') + ' ✓可控'
  }
  return out
}

export type CardColor = 'none' | 'red' | 'blue'

/** 设置卡片边框颜色：none 清除，red/blue 加标记 */
export function setCardColor(lines: string[], pr: ParseResult, nodeId: string, color: CardColor): string[] {
  const node = nodeOf(pr, nodeId)
  const out = lines.slice()
  let line = out[node.lineIndex]
  // 先清掉已有颜色标记
  line = line.replace(/\s*(?:🔴|🔵)/g, '')
  if (color === 'red') line = line.replace(/\s*$/, '') + ' 🔴'
  else if (color === 'blue') line = line.replace(/\s*$/, '') + ' 🔵'
  out[node.lineIndex] = line
  return out
}

/** ★待续 标记：中断标记，续思入口用 */
export function toggleTodo(lines: string[], pr: ParseResult, nodeId: string): string[] {
  const node = nodeOf(pr, nodeId)
  const out = lines.slice()
  const i = node.lineIndex
  if (node.flags.todo) {
    out[i] = out[i].replace(/\s*★待续/, '')
  } else {
    out[i] = out[i].replace(/\s*$/, '') + ' ★待续'
  }
  return out
}

/** 为卡片添加一条附注（AI 检验结果）；多行合并为一行，保持附注可单行编辑 */
export function addAnnotation(lines: string[], pr: ParseResult, nodeId: string, text: string): string[] {
  const node = nodeOf(pr, nodeId)
  const t = text.replace(/\s*\n\s*/g, '；').trim()
  if (!t) return lines
  const out = lines.slice()
  const prefix = childPrefix(pr, node) + '   '
  out.splice(node.lineIndex + 1, 0, `${prefix}⚠ ${t}`)
  return out
}

/** 编辑某条附注（保留缩进前缀） */
export function updateAnnotation(lines: string[], pr: ParseResult, nodeId: string, lineIndex: number, text: string): string[] {
  const node = nodeOf(pr, nodeId)
  if (!node.annotations.some((a) => a.lineIndex === lineIndex)) return lines
  const t = text.replace(/\s*\n\s*/g, '；').trim()
  if (!t) return lines
  const out = lines.slice()
  const indent = /^[\s│　]*/.exec(out[lineIndex])?.[0] ?? '   '
  out[lineIndex] = `${indent}⚠ ${t}`
  return out
}

/** 删除某条附注 */
export function deleteAnnotation(lines: string[], pr: ParseResult, nodeId: string, lineIndex: number): string[] {
  const node = nodeOf(pr, nodeId)
  if (!node.annotations.some((a) => a.lineIndex === lineIndex)) return lines
  const out = lines.slice()
  out.splice(lineIndex, 1)
  return out
}

/** AI 提炼出的树结构（JSON 形状，服务端已校验） */
export interface TreeSpec {
  root: string
  children?: TreeSpec[]
}

/** TreeSpec → 体例树行：根在列 0，子结点用 ├─/└─ 与 │ 缩进 */
export function treeSpecToLines(spec: TreeSpec): string[] {
  const out: string[] = []
  const emit = (n: TreeSpec, prefix: string, isLast: boolean, isRoot: boolean) => {
    const text = n.root.trim()
    if (!text) return
    if (isRoot) assertSafeRootText(text)
    out.push(isRoot ? text : `${prefix}${isLast ? '└─' : '├─'} ${text}`)
    const kids = n.children ?? []
    const childPrefix = isRoot ? '' : prefix + (isLast ? '   ' : '│  ')
    kids.forEach((c, i) => emit(c, childPrefix, i === kids.length - 1, false))
  }
  emit(spec, '', true, true)
  return out
}

/** 把一段已成形的树行追加为文末新 shell 块（AI 提炼结果 / 用户编辑后都走这里） */
export function appendTreeSpecBlock(lines: string[], body: string[]): string[] {
  const clean = body.map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim() !== '')
  if (clean.length === 0) return lines
  const out = lines.slice()
  if (out.length > 0 && out[out.length - 1].trim() !== '') out.push('')
  out.push('```shell', ...clean, '```', '')
  return out
}

/** 结点编号：L0（单根）/ L0-a、L1-a、L1-b…（按层内文档顺序；汇聚结点按实际所在层级编号） */
export function nodeLabels(pr: ParseResult): Map<string, string> {
  const out = new Map<string, string>()
  for (const b of pr.blocks) {
    const byId = new Map(b.nodes.map((n) => [n.id, n]))
    const idByRef = new Map<string, string>()
    for (const n of b.nodes) if (n.flags.nodeId) idByRef.set(n.flags.nodeId, n.id)
    // 实际层级：汇聚结点在来源下一层（及其后代随之顺延），其余按父子关系
    const depthCache = new Map<string, number>()
    const visiting = new Set<string>()
    const visualDepth = (n: TreeNode): number => {
      const cached = depthCache.get(n.id)
      if (cached !== undefined) return cached
      if (visiting.has(n.id)) return n.depth
      visiting.add(n.id)
      let d: number
      if (n.flags.convergeFrom?.length) {
        const srcs = n.flags.convergeFrom
          .map((ref) => idByRef.get(ref))
          .filter((id): id is string => !!id && id !== n.id)
          .map((id) => byId.get(id))
          .filter((x): x is TreeNode => !!x)
        d = srcs.length
          ? Math.max(...srcs.map((s) => visualDepth(s))) + 1
          : (n.parent && byId.get(n.parent) ? visualDepth(byId.get(n.parent)!) + 1 : n.depth)
      } else if (n.parent) {
        const parent = byId.get(n.parent)
        d = parent ? visualDepth(parent) + 1 : n.depth
      } else {
        d = -1 // 根：level = depth + 1 → L0
      }
      visiting.delete(n.id)
      depthCache.set(n.id, d)
      return d
    }
    // 每个树块内部独立编号：单根 L0；多根 L0-a/b…
    const counts = new Map<number, number>()
    for (const n of b.nodes) {
      const d = visualDepth(n)
      counts.set(d, (counts.get(d) ?? 0) + 1)
    }
    const idx = new Map<number, number>()
    for (const n of [...b.nodes].sort((a, c) => a.lineIndex - c.lineIndex)) {
      const d = visualDepth(n)
      const k = idx.get(d) ?? 0
      idx.set(d, k + 1)
      const letter = k < 26 ? String.fromCharCode(97 + k) : String(k + 1)
      const level = d + 1
      out.set(n.id, level === 0 ? (counts.get(d) === 1 ? 'L0' : `L0-${letter}`) : `L${level}-${letter}`)
    }
  }
  return out
}

/**
 * 原样搬运一段子树行：只重排结构缩进，保留注释、空行、裸 │、NBSP 等原始行。
 * prefix = 目标位置主行前缀；isRoot = 变成裸根；newNodeLast = 新位置是否末子。
 */
function reindentSpan(
  lines: string[],
  pr: ParseResult,
  node: TreeNode,
  start: number,
  end: number,
  prefix: string,
  isRoot: boolean,
  newNodeLast: boolean,
): { rendered: string[]; hasLabel: boolean } {
  const span = lines.slice(start, end + 1)
  const oldBase = /^[ \t│　]*/.exec(lines[node.lineIndex])?.[0] ?? ''
  const hasLabel = node.edgeLabelLine === start
  const mainOffset = node.lineIndex - start
  const oldNodeLast = node.parent ? isLastChild(pr, node) : false
  const insertedUnderTarget = !node.parent && !isRoot
  const removedFromTree = !!node.parent && isRoot
  const toggled = !!node.parent && !isRoot && oldNodeLast !== newNodeLast
  if (isRoot) assertSafeRootText(node.text)
  const rendered = span.map((line, i) => {
    const rel = line.startsWith(oldBase) ? line.slice(oldBase.length) : line
    if (line.trim() === '') return line // 真空行保持原样
    if (i === mainOffset) {
      if (isRoot) return prefix + rel.replace(/^[├└][─—━]+\s?/, '')
      if (!node.parent) return prefix + `${newNodeLast ? '└─' : '├─'} ${rel}`
      return prefix + rel
    }
    if (i < mainOffset) return prefix + rel // 边标签
    let next = rel
    if (insertedUnderTarget) {
      next = (newNodeLast ? '   ' : '│  ') + rel
    } else if (removedFromTree) {
      if (next.startsWith('│  ') || next.startsWith('   ')) next = next.slice(3)
    } else if (toggled) {
      if (next.startsWith('│  ')) next = (newNodeLast ? '   ' : '│  ') + next.slice(3)
      else if (next.startsWith('   ')) next = (newNodeLast ? '   ' : '│  ') + next.slice(3)
    }
    return prefix + next
  })
  return { rendered, hasLabel }
}

function isDescendant(pr: ParseResult, ancestorId: string, id: string): boolean {
  let cur = getNode(pr, id)
  while (cur?.parent) {
    if (cur.parent === ancestorId) return true
    cur = getNode(pr, cur.parent)
  }
  return false
}

export function isDescendantOf(pr: ParseResult, ancestorId: string, id: string): boolean {
  return isDescendant(pr, ancestorId, id)
}

/**
 * 移动结点：targetId 为空 → 作为根追加到块末；
 * placement='left'/'right' → 挂到 target 左边的同级前 / 右边的同级后；
 * placement='child' → 成为 target 的最后一个下方子结点；
 * placement='side-left'/'side-right' → 成为 target 的横向子结点（同行贴在左/右侧，写 〔左侧〕/〔右侧〕）。
 * 上一层/同层/下一层只是 target 的选择范围，最终都由 target 的层级决定新深度。
 */
export function moveNode(
  lines: string[],
  pr: ParseResult,
  nodeId: string,
  targetId: string | null,
  placement: MovePlacement = 'left',
): string[] {
  return moveNodeWithInfo(lines, pr, nodeId, targetId, placement).lines
}

/** 同 moveNode，额外返回移动后主行所在行号（重复文本时用于准确选中/居中） */
export function moveNodeWithInfo(
  lines: string[],
  pr: ParseResult,
  nodeId: string,
  targetId: string | null,
  placement: MovePlacement = 'left',
): { lines: string[]; movedLine: number } {
  const node = nodeOf(pr, nodeId)
  const target = targetId ? nodeOf(pr, targetId) : null
  if (target && (target.id === node.id || isDescendant(pr, node.id, target.id))) {
    throw new Error('不能移动到自身或自己的子树内')
  }
  const sidePlacement: MoveSide | null =
    placement === 'side-left' ? 'left' : placement === 'side-right' ? 'right' : null
  // child / side-* 都是「成为目标的最后一个子结点」，区别只在是否写横向侧标记
  const isChildLike = placement === 'child' || sidePlacement !== null

  const block = pr.blocks[node.blockIndex]
  const start = node.edgeLabelLine ?? node.lineIndex
  const end = Math.max(...subtreeLineIndexes(pr, node))

  let insertAt: number
  let isRoot: boolean
  if (target) {
    if (isChildLike) {
      insertAt = insertPoint(pr, target)
    } else if (placement === 'left') {
      insertAt = target.edgeLabelLine ?? target.lineIndex
    } else {
      insertAt = Math.max(...subtreeLineIndexes(pr, target)) + 1
    }
    isRoot = isChildLike ? false : target.depth < 0
  } else {
    insertAt = block.endLine
    isRoot = true
  }

  // 插入点恰好等于自身起点是合法的（挂到紧邻的前一个兄弟下）：
  // 移走自身后在该位置插入，不会落进自己的子树。
  if (insertAt > start && insertAt <= end) throw new Error('不能移动到自身子树内')

  const sourceParent = node.parent ? nodeOf(pr, node.parent) : undefined
  const siblingIndex = sourceParent ? sourceParent.children.indexOf(node.id) : -1
  const prevSibling = siblingIndex > 0 ? nodeOf(pr, sourceParent!.children[siblingIndex - 1]) : undefined
  // 仅「移到紧邻前一个兄弟的右边」是无操作；目标的深层末子也可能算出行号相同，
  // 但那是合法移动（成为该末子父结点下的兄弟）。side-* 即使是紧邻前兄弟也要改写标记。
  // 带横向侧标记的结点即使目标紧邻前兄弟也要走正常路径（清除旧标记，不再挂在横向侧）。
  if (
    (placement === 'left' || placement === 'right') &&
    insertAt === start &&
    !!target &&
    prevSibling?.id === target.id &&
    target.parent === node.parent &&
    !node.flags.sideLeft &&
    !node.flags.sideRight
  ) {
    return { lines, movedLine: node.lineIndex }
  }

  const removed = end - start + 1
  const removesLastChild = !!sourceParent && !!prevSibling && siblingIndex === sourceParent.children.length - 1
  // child / side 模式挂回原父结点时，原父结点下又变回「有末子」，不需要重排分支缩进
  const reinsertsUnderOldParent = isChildLike && !!target && target.id === node.parent
  const targetIsLast = target
    ? !target.parent || nodeOf(pr, target.parent).children.slice(-1)[0] === target.id
    : false
  if (insertAt > start) insertAt -= removed

  let out = lines.slice()
  out.splice(start, removed)
  const afterPr = parseMd(out.join(pr.eol))

  if (removesLastChild && !reinsertsUnderOldParent) {
    const prevAfter = getNode(afterPr, `${node.blockIndex}:${prevSibling.lineIndex}`)
    if (prevAfter) out = setBranchLastUnit(out, afterPr, prevAfter.id, true)
  }

  const targetAfter = target
    ? getNode(afterPr, `${target.blockIndex}:${target.lineIndex > end ? target.lineIndex - removed : target.lineIndex}`)
    : undefined

  // 插入新末子后，目标原来的末子/目标自身不再是末子：它们的后代缩进要补回“│”
  if (isChildLike && targetAfter && targetAfter.children.length > 0) {
    const oldLast = nodeOf(afterPr, targetAfter.children[targetAfter.children.length - 1])
    out = setBranchLastUnit(out, afterPr, oldLast.id, false)
  } else if (placement === 'right' && targetIsLast && targetAfter) {
    out = setBranchLastUnit(out, afterPr, targetAfter.id, false)
  }

  const tgt = targetAfter ?? target
  const targetParentAfter = tgt?.parent ? getNode(afterPr, tgt.parent) : undefined
  const prefix = isRoot
    ? ''
    : isChildLike
      ? tgt ? childPrefix(afterPr, tgt) : ''
      : targetParentAfter ? childPrefix(afterPr, targetParentAfter) : ''
  const newNodeLast = isRoot ? false : isChildLike ? true : placement === 'right' ? targetIsLast : false

  // 原样搬运子树行（注释/空行/裸 │/NBSP 续行都不丢），只重排结构缩进
  const { rendered, hasLabel } = reindentSpan(lines, pr, node, start, end, prefix, isRoot, newNodeLast)
  // 横向侧标记：side-* 写入/改写成 〔左侧〕/〔右侧〕；其它去向清除旧标记（不再挂在某父的横向侧）
  const mainOffset = node.lineIndex - start
  if (mainOffset >= 0 && mainOffset < rendered.length) {
    rendered[mainOffset] = withSideMarker(rendered[mainOffset], sidePlacement)
  }
  out.splice(insertAt, 0, ...rendered)
  return {
    lines: normalizeGlyphs(out, pr.eol),
    movedLine: insertAt + (hasLabel ? 1 : 0),
  }
}

/** 增加一层：X 留在原父结点下，把原兄弟全部收为 X 的子结点（X 原有子结点保留在前） */
export function absorbSiblings(lines: string[], pr: ParseResult, nodeId: string): string[] {
  return absorbSiblingsWithInfo(lines, pr, nodeId).lines
}

export function absorbSiblingsWithInfo(lines: string[], pr: ParseResult, nodeId: string): { lines: string[]; lineIndex: number } {
  const node = nodeOf(pr, nodeId)
  if (!node.parent) return { lines, lineIndex: node.lineIndex }
  const parent = nodeOf(pr, node.parent)
  const siblingIds = parent.children.filter((id) => id !== node.id)
  if (siblingIds.length === 0) return { lines, lineIndex: node.lineIndex }

  const nodeSubStart = node.edgeLabelLine ?? node.lineIndex
  const nodeSubEnd = Math.max(...subtreeLineIndexes(pr, node))
  const siblingSpans = siblingIds.map((id) => {
    const n = nodeOf(pr, id)
    return {
      node: n,
      start: n.edgeLabelLine ?? n.lineIndex,
      end: Math.max(...subtreeLineIndexes(pr, n)),
    }
  })

  // 移除父结点下所有子结点（含 X），再把 X 作为唯一子结点写回
  const ranges = parent.children.map((id) => {
    const n = nodeOf(pr, id)
    const s = n.edgeLabelLine ?? n.lineIndex
    const e = Math.max(...subtreeLineIndexes(pr, n))
    return { s, e }
  })
  const first = Math.min(...ranges.map((r) => r.s))
  const removeSet = new Set<number>()
  for (const r of ranges) for (let i = r.s; i <= r.e; i++) removeSet.add(i)

  const out = lines.filter((_, i) => !removeSet.has(i))
  const prefix = childPrefix(pr, parent)
  const nodeRendered = reindentSpan(lines, pr, node, nodeSubStart, nodeSubEnd, prefix, false, true)
  const rendered: string[] = [...nodeRendered.rendered]
  const childBase = childPrefix(pr, node)
  siblingSpans.forEach((s, i) => {
    const r = reindentSpan(
      lines, pr, s.node, s.start, s.end,
      childBase, false, i === siblingSpans.length - 1,
    )
    // 被收为 X 子结点的原兄弟改为下方子结点：清掉它们相对原父的横向侧标记
    clearSideMarkerAt(r.rendered, s.node.lineIndex - s.start)
    rendered.push(...r.rendered)
  })
  out.splice(first, 0, ...rendered)
  return { lines: normalizeGlyphs(out, pr.eol), lineIndex: first + (nodeRendered.hasLabel ? 1 : 0) }
}

/** 分离：非根结点从当前树脱离，成为文末新树块的根（子树跟随） */
export function splitNodeToNewBlock(lines: string[], pr: ParseResult, nodeId: string): string[] {
  const node = nodeOf(pr, nodeId)
  if (node.depth < 0) throw new Error('根结点不能分离')
  const start = node.edgeLabelLine ?? node.lineIndex
  const end = Math.max(...subtreeLineIndexes(pr, node))
  const out = lines.slice()
  out.splice(start, end - start + 1)

  // 原样搬运子树行到新树块，只去掉原缩进；注释/空行/裸 │ 都保留
  const { rendered } = reindentSpan(lines, pr, node, start, end, '', true, false)
  // 根结点不挂在任何父的横向侧：清除原横向侧标记
  clearSideMarkerAt(rendered, node.lineIndex - start)
  if (out.length > 0 && out[out.length - 1].trim() !== '') out.push('')
  out.push('```shell', ...rendered, '```', '')
  return normalizeGlyphs(out, pr.eol)
}

/** 合并：把结点子树移到另一个树块的目标结点左边/右边；mode=child 时追加为目标的子结点 */
export function mergeNodeToBlock(
  lines: string[],
  pr: ParseResult,
  nodeId: string,
  targetId: string,
  mode: MergeMode = 'left',
): string[] {
  return mergeNodeToBlockWithInfo(lines, pr, nodeId, targetId, mode).lines
}

export function mergeNodeToBlockWithInfo(
  lines: string[],
  pr: ParseResult,
  nodeId: string,
  targetId: string,
  mode: MergeMode = 'left',
): { lines: string[]; lineIndex: number } {
  const node = nodeOf(pr, nodeId)
  const target = nodeOf(pr, targetId)
  if (node.blockIndex === target.blockIndex) {
    const r = moveNodeWithInfo(lines, pr, nodeId, targetId, mode)
    return { lines: r.lines, lineIndex: r.movedLine }
  }
  if (isDescendant(pr, node.id, target.id)) throw new Error('不能移动到自身子树')

  const start = node.edgeLabelLine ?? node.lineIndex
  const end = Math.max(...subtreeLineIndexes(pr, node))
  const removed = end - start + 1

  const targetEnd = Math.max(...subtreeLineIndexes(pr, target))
  let insertAt =
    mode === 'left'
      ? (target.edgeLabelLine ?? target.lineIndex)
      : targetEnd + 1

  // 删除行会让目标行号前移（源块在目标块之前）
  if (node.blockIndex < target.blockIndex) insertAt -= removed

  const out = lines.slice()
  out.splice(start, removed)

  const isRoot = mode === 'child' ? false : target.depth < 0
  const prefix = mode === 'child'
    ? childPrefix(pr, target)
    : isRoot
      ? ''
      : target.parent
        ? childPrefix(pr, nodeOf(pr, target.parent))
        : ''
  const targetIsLast = !target.parent || nodeOf(pr, target.parent).children.slice(-1)[0] === target.id
  const newNodeLast = isRoot ? false : mode === 'child' ? true : mode === 'right' ? targetIsLast : false
  const moved = reindentSpan(lines, pr, node, start, end, prefix, isRoot, newNodeLast)
  // 合并只支持同级/下方去向：清除原树的横向侧标记
  clearSideMarkerAt(moved.rendered, node.lineIndex - start)
  out.splice(insertAt, 0, ...moved.rendered)
  return { lines: normalizeGlyphs(out, pr.eol), lineIndex: insertAt + (moved.hasLabel ? 1 : 0) }
}

/** 多选删除：删除多个结点的整棵子树；若同时选中祖先后代，只删祖先一次 */
export function deleteNodes(lines: string[], pr: ParseResult, nodeIds: string[]): { lines: string[]; removed: number } {
  const nodes = nodeIds.map((id) => getNode(pr, id)).filter((n): n is TreeNode => !!n)
  if (nodes.length === 0) return { lines, removed: 0 }
  // 去掉被其他选中结点包含的后代，避免重复删除
  const roots = nodes.filter((n) => !nodes.some((m) => m.id !== n.id && isDescendant(pr, m.id, n.id)))
  const idx = new Set<number>()
  for (const n of roots) {
    for (const i of subtreeLineIndexes(pr, n)) idx.add(i)
  }
  const out = lines.filter((_, i) => !idx.has(i))
  return { lines: normalizeGlyphs(out, pr.eol), removed: idx.size }
}

/** 子树片段（供归档预览与 ❓ 门禁检查） */
export function subtreeMarkdown(lines: string[], pr: ParseResult, nodeId: string): string {
  const node = nodeOf(pr, nodeId)
  const idx = subtreeLineIndexes(pr, node).sort((a, b) => a - b)
  return idx.map((i) => lines[i]).join('\n')
}
