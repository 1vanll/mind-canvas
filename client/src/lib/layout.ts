// 自动布局：TB=自上而下，LR=自左向右；返回左上角坐标。
// 可见结点集合（折叠过滤后）由 Canvas 决定，这里只做纯图布局。
// 三种模式：
//   center（默认）— 同层同行、父居中于其子树跨度、兄弟按子树宽度紧凑排列（自写递归）
//   leaf          — dagre longest-path，所有叶子拉到同一深度
//   level         — 按真实深度分层、同层顶部对齐（与 center 的差别：兄弟按自身宽度排，不看子树）
// 存在「左侧」边时一律走双侧布局（左右分组）。

import dagre from '@dagrejs/dagre'

export interface SizeItem { id: string; w: number; h: number }
export interface GraphEdge { from: string; to: string; side?: 'left' }
export interface PositionedNode { id: string; x: number; y: number; w: number; h: number }
export type AlignMode = 'leaf' | 'level' | 'center'

const GAP_SIB = 48   // 兄弟方向间距
const GAP_RANK = 70  // 层间间距
const MARGIN = 24

export function layoutGraph(
  items: SizeItem[],
  edges: GraphEdge[],
  dir: 'TB' | 'LR',
  align: AlignMode = 'center',
): PositionedNode[] {
  if (edges.some((e) => e.side === 'left')) return layoutTwoSided(items, edges, dir)
  if (align === 'center') return layoutTree(items, edges, dir)
  if (align === 'level') return layoutByDepth(items, edges, dir)
  return layoutDagre(items, edges, dir)
}

/** dagre 封装：叶子优先（所有叶子同一深度） */
function layoutDagre(items: SizeItem[], edges: GraphEdge[], dir: 'TB' | 'LR'): PositionedNode[] {
  const g = new dagre.graphlib.Graph({ multigraph: false })
  // longest-path 让叶子对齐；network-simplex 在「长链 + 旁支」下会把父对齐到链上
  g.setGraph({ rankdir: dir, nodesep: GAP_SIB, ranksep: GAP_RANK, marginx: MARGIN, marginy: MARGIN, ranker: 'longest-path' })
  g.setDefaultEdgeLabel(() => ({}))
  for (const it of items) g.setNode(it.id, { width: it.w, height: it.h })
  for (const e of edges) {
    if (items.some((i) => i.id === e.from) && items.some((i) => i.id === e.to)) g.setEdge(e.from, e.to)
  }
  dagre.layout(g)
  return g.nodes().map((id) => {
    const n = g.node(id) as { x: number; y: number; width: number; height: number }
    return { id, x: n.x - n.width / 2, y: n.y - n.height / 2, w: n.width, h: n.height }
  })
}

/** 建图：children 邻接表 + 入度 + 根列表（非法环时至少保证 items[0] 参与） */
function buildTree(items: SizeItem[], edges: GraphEdge[]) {
  const ids = new Set(items.map((i) => i.id))
  const children = new Map<string, string[]>()
  const indeg = new Map<string, number>()
  for (const i of items) { children.set(i.id, []); indeg.set(i.id, 0) }
  for (const e of edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) continue
    children.get(e.from)!.push(e.to)
    indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1)
  }
  const roots = items.filter((i) => (indeg.get(i.id) ?? 0) === 0).map((i) => i.id)
  if (roots.length === 0 && items.length > 0) roots.push(items[0].id)
  return { ids, children, roots }
}

/** 轴抽象：TB 兄弟轴=x/尺寸=w，LR 兄弟轴=y/尺寸=h；rank 轴反之 */
function axes(dir: 'TB' | 'LR') {
  return {
    sib: (p: { w: number; h: number }) => (dir === 'TB' ? p.w : p.h),
    rank: (p: { w: number; h: number }) => (dir === 'TB' ? p.h : p.w),
    toPos: (id: string, s: number, r: number, w: number, h: number): PositionedNode =>
      dir === 'TB' ? { id, x: s, y: r, w, h } : { id, x: r, y: s, w, h },
  }
}

/**
 * 父居中树布局（默认）：
 * - 每个结点的 rank = 真实深度（同层同行；浅层叶子不被拉到最深层）
 * - 兄弟轴：按子树跨度紧凑排列，父结点居中于其全部子结点的跨度
 * - dagre 的「叶子优先」在分支深度不等时会把深的那条下推、父挤向一侧（根像挂在侧边），
 *   本布局从根递归，不依赖边分配 rank，天然避免该问题。
 */
function layoutTree(items: SizeItem[], edges: GraphEdge[], dir: 'TB' | 'LR'): PositionedNode[] {
  const size = new Map(items.map((i) => [i.id, i]))
  const { children, roots } = buildTree(items, edges)
  const { sib, rank, toPos } = axes(dir)

  const spanCache = new Map<string, number>()
  const visiting = new Set<string>()
  const span = (id: string): number => {
    const cached = spanCache.get(id)
    if (cached !== undefined) return cached
    if (visiting.has(id)) return sib(size.get(id)!) // 非法环：按自身尺寸截断
    visiting.add(id)
    const own = sib(size.get(id)!)
    const kids = children.get(id) ?? []
    const kidsSpan = kids.length ? kids.reduce((sum, c) => sum + span(c), 0) + GAP_SIB * (kids.length - 1) : 0
    const s = Math.max(own, kidsSpan)
    spanCache.set(id, s)
    visiting.delete(id)
    return s
  }

  const sibStart = new Map<string, number>()
  const depthOf = new Map<string, number>()
  const placed = new Set<string>()
  const place = (id: string, start: number, depth: number) => {
    if (placed.has(id)) return // 非法环：已放置过，停止递归
    placed.add(id)
    const own = sib(size.get(id)!)
    const s = span(id)
    sibStart.set(id, start + (s - own) / 2) // 父居中于自己的子树跨度
    depthOf.set(id, depth)
    const kids = children.get(id) ?? []
    const kidsSpan = kids.length ? kids.reduce((sum, c) => sum + span(c), 0) + GAP_SIB * (kids.length - 1) : 0
    let cursor = start + (s - kidsSpan) / 2
    for (const kid of kids) {
      place(kid, cursor, depth + 1)
      cursor += span(kid) + GAP_SIB
    }
  }

  let cursor = 0
  for (const r of roots) {
    place(r, cursor, 0)
    cursor += span(r) + GAP_SIB
  }

  // 每个深度的 rank 起点：前一层最高卡片 + 间距（同层顶部对齐）
  const depths = [...new Set(depthOf.values())].sort((a, b) => a - b)
  const rankStart = new Map<number, number>()
  let rankPos = 0
  for (const d of depths) {
    rankStart.set(d, rankPos)
    const maxExtent = Math.max(...items.filter((i) => depthOf.get(i.id) === d).map((i) => rank(i)))
    rankPos += maxExtent + GAP_RANK
  }

  return items.map((i) => toPos(i.id, (sibStart.get(i.id) ?? 0) + MARGIN, (rankStart.get(depthOf.get(i.id) ?? 0) ?? 0) + MARGIN, i.w, i.h))
}

/**
 * 按树的深度分层（层次对齐）：
 * - rank = 从根开始的深度（浅层叶子不会被拉到最深层）
 * - 同 rank 的卡片沿深度轴的起点相同（TB 同 y / LR 同 x）
 * - 父结点居中于子结点；子树宽度决定兄弟间距
 */
function layoutByDepth(items: SizeItem[], edges: GraphEdge[], dir: 'TB' | 'LR'): PositionedNode[] {
  const size = new Map(items.map((i) => [i.id, i]))
  const { children, roots } = buildTree(items, edges)
  const { sib, rank, toPos } = axes(dir)

  const spanCache = new Map<string, number>()
  const visiting = new Set<string>()
  const span = (id: string): number => {
    const cached = spanCache.get(id)
    if (cached !== undefined) return cached
    if (visiting.has(id)) return sib(size.get(id)!)
    visiting.add(id)
    const own = sib(size.get(id)!)
    const kids = children.get(id) ?? []
    const kidsSpan = kids.length ? kids.reduce((sum, c) => sum + span(c), 0) + GAP_SIB * (kids.length - 1) : 0
    const s = Math.max(own, kidsSpan)
    spanCache.set(id, s)
    visiting.delete(id)
    return s
  }

  const sibStart = new Map<string, number>()
  const depthOf = new Map<string, number>()
  const placed = new Set<string>()
  const place = (id: string, start: number, depth: number) => {
    if (placed.has(id)) return
    placed.add(id)
    const own = sib(size.get(id)!)
    const s = span(id)
    sibStart.set(id, start + (s - own) / 2)
    depthOf.set(id, depth)
    const kids = children.get(id) ?? []
    const kidsSpan = kids.length ? kids.reduce((sum, c) => sum + span(c), 0) + GAP_SIB * (kids.length - 1) : 0
    let cursor = start + (s - kidsSpan) / 2
    for (const kid of kids) {
      place(kid, cursor, depth + 1)
      cursor += span(kid) + GAP_SIB
    }
  }

  let cursor = 0
  for (const r of roots) {
    place(r, cursor, 0)
    cursor += span(r) + GAP_SIB
  }

  const depths = [...new Set(depthOf.values())].sort((a, b) => a - b)
  const rankStart = new Map<number, number>()
  let rankPos = 0
  for (const d of depths) {
    rankStart.set(d, rankPos)
    const maxExtent = Math.max(...items.filter((i) => depthOf.get(i.id) === d).map((i) => rank(i)))
    rankPos += maxExtent + GAP_RANK
  }

  return items.map((i) => toPos(i.id, (sibStart.get(i.id) ?? 0) + MARGIN, (rankStart.get(depthOf.get(i.id) ?? 0) ?? 0) + MARGIN, i.w, i.h))
}

/**
 * 双侧树布局（存在「左侧」子结点时启用）：
 * - 每个父的子结点按标记分左右两组（各保持顺序）：右组沿兄弟轴正方向排，
 *   左组沿负方向排（TB=父卡左边，LR=父卡上方）；父结点居中于全部子结点。
 * - rank 轴照旧按真实深度分层。
 */
function layoutTwoSided(items: SizeItem[], edges: GraphEdge[], dir: 'TB' | 'LR'): PositionedNode[] {
  const size = new Map(items.map((i) => [i.id, i]))
  const { ids, children, roots } = buildTree(items, edges)
  const { sib, rank, toPos } = axes(dir)
  const sideLeftOf = new Set(edges.filter((e) => e.side === 'left' && ids.has(e.to)).map((e) => e.to))

  const spanCache = new Map<string, number>()
  const visiting = new Set<string>()
  const span = (id: string): number => {
    const cached = spanCache.get(id)
    if (cached !== undefined) return cached
    if (visiting.has(id)) return sib(size.get(id)!)
    visiting.add(id)
    const own = sib(size.get(id)!)
    const kids = children.get(id) ?? []
    const kidsSpan = kids.length ? kids.reduce((sum, c) => sum + span(c), 0) + GAP_SIB * kids.length : 0
    const s = kids.length ? Math.max(own, own + GAP_SIB + kidsSpan) : own
    spanCache.set(id, s)
    visiting.delete(id)
    return s
  }

  const sibStart = new Map<string, number>()
  const depthOf = new Map<string, number>()
  const placed = new Set<string>()
  const place = (id: string, start: number, depth: number) => {
    if (placed.has(id)) return
    placed.add(id)
    const own = sib(size.get(id)!)
    const s = span(id)
    const center = start + s / 2
    sibStart.set(id, center - own / 2)
    depthOf.set(id, depth)
    const kids = children.get(id) ?? []
    if (kids.length === 0) return
    const rightKids = kids.filter((k) => !sideLeftOf.has(k))
    const leftKids = kids.filter((k) => sideLeftOf.has(k))
    let cursor = center + own / 2 + GAP_SIB
    for (const kid of rightKids) {
      place(kid, cursor, depth + 1)
      cursor += span(kid) + GAP_SIB
    }
    let cursorL = center - own / 2 - GAP_SIB
    for (const kid of leftKids) {
      place(kid, cursorL - span(kid), depth + 1)
      cursorL -= span(kid) + GAP_SIB
    }
  }

  let cursor = 0
  for (const r of roots) {
    place(r, cursor, 0)
    cursor += span(r) + GAP_SIB
  }

  // 左侧布局会产生负坐标：整体平移回正象限
  const minSib = Math.min(...items.map((i) => sibStart.get(i.id) ?? 0))
  const shift = MARGIN - minSib

  const depths = [...new Set(depthOf.values())].sort((a, b) => a - b)
  const rankStart = new Map<number, number>()
  let rankPos = 0
  for (const d of depths) {
    rankStart.set(d, rankPos)
    const maxExtent = Math.max(...items.filter((i) => depthOf.get(i.id) === d).map((i) => rank(i)))
    rankPos += maxExtent + GAP_RANK
  }

  return items.map((i) => toPos(i.id, (sibStart.get(i.id) ?? 0) + shift, (rankStart.get(depthOf.get(i.id) ?? 0) ?? 0) + MARGIN, i.w, i.h))
}

/** 新建空白子卡的默认高度：普通空内容高度的 2 倍 */
export const BLANK_CARD_HEIGHT = 108

/** 卡片尺寸估算：内容越长卡片越宽（280/320/360），高按行数估算 */
export function estimateSize(node: { text: string; contLines: number[] }): { w: number; h: number } {
  const display = node.text.replace(/^❓\s*/, '')
  if (!display.trim() && node.contLines.length === 0) return { w: 280, h: BLANK_CARD_HEIGHT }
  const totalChars = display.length + node.contLines.length * 40
  const w = totalChars > 180 ? 360 : totalChars > 90 ? 320 : 280
  const perLine = Math.max(10, Math.floor((w - 30) / 13.5))
  const lines = Math.max(1, Math.ceil(display.length / perLine)) + node.contLines.length
  return { w, h: Math.max(54, 42 + 21 * lines) }
}
