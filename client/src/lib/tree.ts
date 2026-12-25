// 树解析器：把 markdown 里的 shell 树块解析为结点树，保留原文行实现无损 round-trip。
// 规则见 docs/superpowers/specs/2026-10-28-think-dashboard-design.md 决策表：
//   树符行（├─/└─）深度=前缀中 │ 计数；↓ <标签> 行=边标签；只有 ↓ 的行=上一结点续行；
//   →/↩/⚠/❓/*/（ 开头的无树符行=上一结点续行；
//   裸 │ 行与空行跳过；块内 # 行=注释；非续行开头的裸文本行=新根（多根森林）。
// 行内标记：行首 ❓=pending；行尾 ✓可控=controllable；含 ✦=aiOrigin；含 ↩=backref；行首 ⚠=warn。

import { FORK_COLOR_MARKERS, type ForkColor } from './forkColors'

export type Eol = '\n' | '\r\n'
/** 分叉层级：垂直（下方子结点）/ 左侧横向 / 右侧横向 */
export type ForkScope = 'down' | 'left' | 'right'

export interface TreeNodeFlags {
  pending?: boolean
  controllable?: boolean
  aiOrigin?: boolean
  backref?: boolean
  warn?: boolean
  todo?: boolean
  red?: boolean
  blue?: boolean
  alignCenter?: boolean
  alignRight?: boolean
  sideLeft?: boolean
  sideRight?: boolean
  forkColor?: ForkColor // 该结点到其子结点的出边颜色（〔分叉蓝〕等），子结点的分叉不受影响
  /** 图片结点：说明文字放图片上方（默认下方） */
  imageTextAbove?: boolean
  /** 汇聚关系的稳定引用 id（〔#a1〕），只在结点参与汇聚时写入 */
  nodeId?: string
  /** 汇聚结点：从这些 id 的结点汇入（〔汇聚 #a1 #b2〕） */
  convergeFrom?: string[]
  /** 统一分叉名（父结点出边的分组名称）：与同组单独边标签互斥 */
  forkLabelDown?: string
  forkLabelLeft?: string
  forkLabelRight?: string
}

export interface TreeNode {
  id: string // `${blockIndex}:${lineIndex}`
  blockIndex: number
  lineIndex: number // 主行（树符行/根行）在文件 lines 中的下标
  text: string // 主行的内容部分（不含树符前缀；含 ❓ 等标记原文）
  contLines: number[] // 续行下标（原文保留，编辑时整组跟随主行）
  annotations: { lineIndex: number; text: string }[] // AI 检验附注（独立行，不参与子结点）
  depth: number
  parent: string | null
  children: string[]
  edgeLabel?: string // 由上方最近的 ↓ 注释行提供
  edgeLabelLine?: number // ↓ 标签所在行号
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
  mixedEol: boolean // 文件同时含 CRLF 与 LF：保存会破坏字节级往返，必须拒绝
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
  if (text.includes('🔴')) flags.red = true
  if (text.includes('🔵')) flags.blue = true
  if (text.includes('〔居中〕')) flags.alignCenter = true
  if (text.includes('〔右对齐〕')) flags.alignRight = true
  if (text.includes('〔左侧〕')) flags.sideLeft = true
  if (text.includes('〔右侧〕')) flags.sideRight = true
  for (const [c, marker] of Object.entries(FORK_COLOR_MARKERS) as [ForkColor, string][]) {
    if (text.includes(marker)) flags.forkColor = c
  }
  if (text.includes('〔文在上〕')) flags.imageTextAbove = true
  const idm = /〔#([A-Za-z0-9_-]+)〕/.exec(text)
  if (idm) flags.nodeId = idm[1]
  const convm = /〔汇聚([^〕]*)〕/.exec(text)
  if (convm) {
    const ids = convm[1].split(/[\s,，、]+/).map((s) => s.replace(/^#/, '')).filter(Boolean)
    if (ids.length) flags.convergeFrom = ids
  }
  const flDown = /〔下分叉名:([^〕]*)〕/.exec(text)
  if (flDown?.[1].trim()) flags.forkLabelDown = flDown[1].trim()
  const flLeft = /〔左分叉名:([^〕]*)〕/.exec(text)
  if (flLeft?.[1].trim()) flags.forkLabelLeft = flLeft[1].trim()
  const flRight = /〔右分叉名:([^〕]*)〕/.exec(text)
  if (flRight?.[1].trim()) flags.forkLabelRight = flRight[1].trim()
  return flags
}

export function parseMd(text: string): ParseResult {
  const eol = detectEol(text)
  const crlf = (text.match(/\r\n/g) ?? []).length
  const lf = (text.match(/(?<!\r)\n/g) ?? []).length
  const mixedEol = crlf > 0 && lf > 0
  const hasTrailingEol = text.endsWith(eol)
  let lines = text.split(/\r?\n/)
  if (hasTrailingEol && lines.length > 0) lines = lines.slice(0, -1)

  const headings: ParseResult['headings'] = []
  const blocks: TreeBlock[] = []

  let inFence = false
  let fenceStart = -1
  let fenceLang = ''
  let fenceMark = ''
  let fenceLen = 0
  let blockIndex = 0

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const t = line.trim()
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)

    if (!inFence) {
      if (fence) {
        inFence = true
        fenceStart = i
        fenceMark = fence[1][0]
        fenceLen = fence[1].length
        fenceLang = fence[2].trim().toLowerCase()
        continue
      }
    } else if (fence && fence[1][0] === fenceMark && fence[1].length >= fenceLen && fence[2].trim() === '') {
      // 关闭围栏：同字符、长度不短于开启、只允许空白；缩进 >3 不算关闭
      inFence = false
      const content = lines.slice(fenceStart + 1, i)
      // 判定为树块：①围栏语言为 shell 且存在结点行；或 ②内容含树符（兼容裸围栏的树）。
      // 结点行 = 非空、非 # 注释、非 ↓ 标签。这样单根新建树可渲染，代码块不会被误当树。
      const hasNodeLine = content.some((l) => {
        const r = l.replace(/^[\s│　]+/, '').trim()
        return r !== '' && !r.startsWith('#') && !r.startsWith('↓')
      })
      const hasGlyph = content.some((l) => /[├└][─—━]/.test(l))
      if ((fenceLang === 'shell' && hasNodeLine) || hasGlyph) {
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

  return { eol, hasTrailingEol, mixedEol, lines, blocks, headings }
}

function parseTreeBlock(blockIndex: number, startLine: number, endLine: number, lines: string[]): TreeBlock {
  const block: TreeBlock = { blockIndex, startLine, endLine, nodes: [], roots: [] }
  let pendingLabel: string | undefined
  let pendingLabelLine: number | undefined
  let lastNode: TreeNode | undefined // 续行归属目标（最近创建的结点）

  const isBarePipe = (t: string) => t.length > 0 && /^[\s│　]+$/.test(t) && t.includes('│') && !t.includes(' ')
  // 剥掉行首的 │/空白前缀，续行、标签、注释、根的判定都看剥掉后的内容
  // 注意：只剥普通空格/Tab，不剥 NBSP——NBSP 是行首缩进内容的一部分
  const rest = (line: string) => line.replace(/^[ \t│　]+/, '')

  for (let i = startLine + 1; i < endLine; i++) {
    const line = lines[i]
    const t = line.trim()
    if (t === '') {
      // 受保护的空白行（至少含一个 NBSP）保留为上一卡片的续行
      if (lastNode && line.includes(' ')) lastNode.contLines.push(i)
      continue
    }
    if (isBarePipe(line)) continue // 裸│：跳过，不重置续行上下文
    const r = rest(line)

    if (r.startsWith('#')) {
      // 块内注释：跳过，但不重置 lastNode（注释后的缩进续行仍属于上一张卡）
      continue
    }
    if (r.startsWith('↓')) {
      const label = r.slice(1).trim()
      if (label) {
        pendingLabel = label
        pendingLabelLine = i
        continue
      }
      // 只有箭头、没有标签文字：当作上一卡片的续行内容（例如正文里单独一行的 ↓）
      if (lastNode) {
        lastNode.contLines.push(i)
        continue
      }
      continue
    }

    // 树符行：深度按前缀显示宽度/3（`│  ` 与 `│　` 都是一个 3 列单位；全角空格按 2 列）
    const m = /^([ \t│　]*)([├└])([─—━]+)\s?(.*)$/.exec(line)
    if (m) {
      const width = [...m[1]].reduce((n, ch) => n + (ch === '　' ? 2 : ch === '\t' ? 4 : 1), 0)
      let depth = Math.round(width / 3)
      if (lastNode) depth = Math.min(depth, lastNode.depth + 1)
      const node: TreeNode = {
        id: `${blockIndex}:${i}`,
        blockIndex,
        lineIndex: i,
        text: m[4],
        contLines: [],
        annotations: [],
        depth,
        parent: null,
        children: [],
        edgeLabel: pendingLabel,
        edgeLabelLine: pendingLabelLine,
        flags: parseFlags(m[4]),
      }
      pendingLabel = undefined
      pendingLabelLine = undefined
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

    // 无树符行：续行 or 新根。
    // 判定：只要行首有缩进前缀（空白/│/全角空格），或列 0 以续行符号开头，就是上一结点的续行；
    // 只有列 0 且不带续行符号的行才是新根（真实体例里换行正文常带缩进但没有 → 前缀）。
    const hasIndent = /^[ \t│　]+/.test(line)
    if (lastNode && (hasIndent || CONTINUATION_STARTERS.some((s) => r.startsWith(s)))) {
      // 独立 ⚠ 行 = 卡片附注（AI 检验结果），不进入 contLines / 子结点
      if (r.startsWith('⚠')) {
        lastNode.annotations.push({ lineIndex: i, text: r.replace(/^⚠\s*/, '') })
        continue
      }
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
      annotations: [],
      depth: -1,
      parent: null,
      children: [],
      edgeLabel: pendingLabel,
      edgeLabelLine: pendingLabelLine,
      flags: parseFlags(r),
    }
    pendingLabel = undefined
    pendingLabelLine = undefined
    block.nodes.push(root)
    block.roots.push(root.id)
    lastNode = root
  }

  // 兜底：块以树符行开头（如首行就是 ├─）时没有根，把第一个 depth 0 结点提升为根
  if (block.roots.length === 0) {
    const first = block.nodes.find((n) => n.depth === 0)
    if (first) block.roots.push(first.id)
  }
  // 所有 parent=null 的结点都必须是根，避免出现 roots 覆盖不到的无父结点
  for (const node of block.nodes) {
    if (!node.parent && !block.roots.includes(node.id)) block.roots.push(node.id)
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
