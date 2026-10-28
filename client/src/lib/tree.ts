// 树解析器：把 markdown 里的 shell 树块解析为结点树，保留原文行实现无损 round-trip。
// 规则见 docs/superpowers/specs/2026-10-28-think-dashboard-design.md 决策表：
//   树符行（├─/└─）深度=前缀中 │ 计数；↓ 行=边标签；→/↩/⚠/❓/*/（ 开头的无树符行=上一结点续行；
//   裸 │ 行与空行跳过；块内 # 行=注释；非续行开头的裸文本行=新根（多根森林）。
// 行内标记：行首 ❓=pending；行尾 ✓可控=controllable；含 ✦=aiOrigin；含 ↩=backref；行首 ⚠=warn。

export type Eol = '\n' | '\r\n'

export interface TreeNodeFlags {
  pending?: boolean
  controllable?: boolean
  aiOrigin?: boolean
  backref?: boolean
  warn?: boolean
  todo?: boolean
}

export interface TreeNode {
  id: string // `${blockIndex}:${lineIndex}`
  blockIndex: number
  lineIndex: number // 主行（树符行/根行）在文件 lines 中的下标
  text: string // 主行的内容部分（不含树符前缀；含 ❓ 等标记原文）
  contLines: number[] // 续行下标（原文保留，编辑时整组跟随主行）
  depth: number
  parent: string | null
  children: string[]
  edgeLabel?: string // 由上方最近的 ↓ 注释行提供
  flags: TreeNodeFlags
}

export interface TreeBlock {
  blockIndex: number
  startLine: number // ``` 围栏行
  endLine: number
  nodes: TreeNode[]
  roots: string[]
}

export interface ParseResult {
  eol: Eol
  hasTrailingEol: boolean
  lines: string[] // 文件原文行（唯一事实；所有编辑都作用于此）
  blocks: TreeBlock[]
  headings: { line: number; text: string; level: number }[]
}

export function detectEol(text: string): Eol {
  const i = text.indexOf('\n')
  return i > 0 && text[i - 1] === '\r' ? '\r\n' : '\n'
}

// 无树符行中，这些前缀表示「续行」而非新根
const CONTINUATION_STARTERS = ['→', '↩', '⚠', '❓', '*', '（', '(']

function parseFlags(text: string): TreeNodeFlags {
  const flags: TreeNodeFlags = {}
  if (text.startsWith('❓') || text.startsWith('❓ ')) flags.pending = true
  // 标记可共存，不要求位于行尾（✦ → ✓可控 → ★待续 依序排列）
  if (text.includes('✓可控')) flags.controllable = true
  if (text.includes('✦')) flags.aiOrigin = true
  if (text.includes('↩')) flags.backref = true
  if (text.startsWith('⚠')) flags.warn = true
  if (text.includes('★待续')) flags.todo = true
  return flags
}

export function parseMd(text: string): ParseResult {
  const eol = detectEol(text)
  const hasTrailingEol = text.endsWith(eol)
  let lines = text.split(/\r?\n/)
  if (hasTrailingEol && lines.length > 0) lines = lines.slice(0, -1)

  const headings: ParseResult['headings'] = []
  const blocks: TreeBlock[] = []

  let inFence = false
  let fenceStart = -1
  let blockIndex = 0

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const t = line.trim()

    if (!inFence && /^(```|~~~)/.test(t)) {
      inFence = true
      fenceStart = i
      continue
    }
    if (inFence && /^(```|~~~)/.test(t)) {
      inFence = false
      const content = lines.slice(fenceStart + 1, i)
      // 判定为树块：块内存在「结点行」——非空、非 # 注释、非 ↓ 标签。
      // 这样单根的新建树（只有一行「根」、没有 ├─/└─）也能渲染。
      const hasNodeLine = content.some((l) => {
        const r = l.replace(/^[\s│　]+/, '').trim()
        return r !== '' && !r.startsWith('#') && !r.startsWith('↓')
      })
      if (hasNodeLine) {
        blocks.push(parseTreeBlock(blockIndex, fenceStart, i, lines))
        blockIndex++
      }
      continue
    }

    if (!inFence) {
      const h = /^(#{1,6})\s+(.*)$/.exec(t)
      if (h) headings.push({ line: i, text: h[2].trim(), level: h[1].length })
    }
  }

  return { eol, hasTrailingEol, lines, blocks, headings }
}

function parseTreeBlock(blockIndex: number, startLine: number, endLine: number, lines: string[]): TreeBlock {
  const block: TreeBlock = { blockIndex, startLine, endLine, nodes: [], roots: [] }
  let pendingLabel: string | undefined
  let lastNode: TreeNode | undefined // 续行归属目标（最近创建的结点）

  const isBarePipe = (t: string) => t.length > 0 && /^[\s│　]+$/.test(t) && t.includes('│')
  // 剥掉行首的 │/空白前缀，续行、标签、注释、根的判定都看剥掉后的内容
  const rest = (line: string) => line.replace(/^[\s│　]+/, '')

  for (let i = startLine + 1; i < endLine; i++) {
    const line = lines[i]
    const t = line.trim()
    if (t === '' || isBarePipe(line)) continue // 空行/裸│：跳过，不重置续行上下文
    const r = rest(line)

    if (r.startsWith('#')) {
      lastNode = undefined // 块内注释行
      continue
    }
    if (r.startsWith('↓')) {
      pendingLabel = r.slice(1).trim()
      continue
    }

    // 树符行：深度 = round(前缀长度/3)。树符单位宽 3（"│  " 或 └─ 之后的 "   "），
    // 兼容全角空格（宽≈2 计 1 单位）；树序性质保证新结点深度 ≤ 上一结点深度+1，做钳制。
    const m = /^([\s│　]*)([├└])([─—━]+)\s?(.*)$/.exec(line)
    if (m) {
      let depth = Math.round(m[1].length / 3)
      if (lastNode) depth = Math.min(depth, lastNode.depth + 1)
      const node: TreeNode = {
        id: `${blockIndex}:${i}`,
        blockIndex,
        lineIndex: i,
        text: m[4],
        contLines: [],
        depth,
        parent: null,
        children: [],
        edgeLabel: pendingLabel,
        flags: parseFlags(m[4]),
      }
      pendingLabel = undefined
      if (depth === 0) {
        const rootId = block.roots[block.roots.length - 1]
        node.parent = rootId ?? null
        if (rootId) byId(block, rootId).children.push(node.id)
      } else {
        // 父 = 最近一个深度更小的结点
        for (let j = block.nodes.length - 1; j >= 0; j--) {
          if (block.nodes[j].depth < depth) {
            node.parent = block.nodes[j].id
            block.nodes[j].children.push(node.id)
            break
          }
        }
      }
      block.nodes.push(node)
      lastNode = node
      continue
    }

    // 无树符行：续行 or 新根（判定看剥前缀后的内容）
    if (lastNode && CONTINUATION_STARTERS.some((s) => r.startsWith(s))) {
      lastNode.contLines.push(i)
      // 标记解析剥掉续行箭头前缀：→ ⚠ / → ❓ 的标记要落在所属结点上
      const f = parseFlags(r.replace(/^→\s*/, ''))
      lastNode.flags = { ...lastNode.flags, ...f }
      continue
    }

    // 新根（多根森林）
    const root: TreeNode = {
      id: `${blockIndex}:${i}`,
      blockIndex,
      lineIndex: i,
      text: r,
      contLines: [],
      depth: -1,
      parent: null,
      children: [],
      flags: parseFlags(r),
    }
    block.nodes.push(root)
    block.roots.push(root.id)
    lastNode = root
  }

  return block
}

function byId(block: TreeBlock, id: string): TreeNode {
  const n = block.nodes.find((n) => n.id === id)
  if (!n) throw new Error(`结点不存在：${id}`)
  return n
}

export function serializeMd(pr: ParseResult, lines: string[] = pr.lines): string {
  return lines.join(pr.eol) + (pr.hasTrailingEol ? pr.eol : '')
}

// 便捷查找：跨块按 id 找结点
export function getNode(pr: ParseResult, id: string): TreeNode | undefined {
  const [bi] = id.split(':')
  return pr.blocks[Number(bi)]?.nodes.find((n) => n.id === id)
}
