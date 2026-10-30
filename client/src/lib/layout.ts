// 自动布局：dagre 树模式封装。TB=自上而下，LR=自左向右；返回左上角坐标。
// 可见结点集合（折叠过滤后）由 Canvas 决定，这里只做纯图布局。

import dagre from '@dagrejs/dagre'

export interface SizeItem { id: string; w: number; h: number }
export interface GraphEdge { from: string; to: string }
export interface PositionedNode { id: string; x: number; y: number; w: number; h: number }
export type AlignMode = 'leaf' | 'level'

export function layoutGraph(
  items: SizeItem[],
  edges: GraphEdge[],
  dir: 'TB' | 'LR',
  align: AlignMode = 'leaf',
): PositionedNode[] {
  if (align === 'level') return layoutByDepth(items, edges, dir)
  const g = new dagre.graphlib.Graph({ multigraph: false })
  // longest-path：父结点会居中于其子结点；network-simplex 在「长链 + 旁支」形状下
  // 会把父结点对齐到链上，导致 3 个叶子结点的父卡看起来偏左。
  g.setGraph({ rankdir: dir, nodesep: 48, ranksep: 70, marginx: 24, marginy: 24, ranker: 'longest-path' })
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

/**
 * 按树的深度分层（层次对齐）：
 * - rank = 从根开始的深度（浅层叶子不会被拉到最深层）
 * - 同 rank 的卡片沿深度轴的起点相同（TB 同 y / LR 同 x）
 * - 父结点居中于子结点；子树宽度决定兄弟间距
 */
function layoutByDepth(items: SizeItem[], edges: GraphEdge[], dir: 'TB' | 'LR'): PositionedNode[] {
  const ids = new Set(items.map((i) => i.id))
  const size = new Map(items.map((i) => [i.id, i]))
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

  const GAP_SIB = 48   // 兄弟方向间距
  const GAP_RANK = 70  // 层间间距
  const sibExtent = (id: string) => (dir === 'TB' ? size.get(id)!.w : size.get(id)!.h)
  const rankExtent = (id: string) => (dir === 'TB' ? size.get(id)!.h : size.get(id)!.w)

  const spanCache = new Map<string, number>()
  const visiting = new Set<string>()
  const span = (id: string): number => {
    const cached = spanCache.get(id)
    if (cached !== undefined) return cached
    if (visiting.has(id)) return sibExtent(id) // 非法环：按自身尺寸截断，避免无限递归
    visiting.add(id)
    const kids = children.get(id) ?? []
    const own = sibExtent(id)
    const kidsSpan = kids.length
      ? kids.reduce((sum, c) => sum + span(c), 0) + GAP_SIB * (kids.length - 1)
      : 0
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
    const own = sibExtent(id)
    const s = span(id)
    sibStart.set(id, start + (s - own) / 2)
    depthOf.set(id, depth)
    const kids = children.get(id) ?? []
    const kidsSpan = kids.length
      ? kids.reduce((sum, c) => sum + span(c), 0) + GAP_SIB * (kids.length - 1)
      : 0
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

  // 每个深度的 rank 起点：前一层最高卡片 + 间距
  const depths = [...new Set(depthOf.values())].sort((a, b) => a - b)
  const rankStart = new Map<number, number>()
  let rankPos = 0
  for (const d of depths) {
    rankStart.set(d, rankPos)
    const maxExtent = Math.max(...items.filter((i) => depthOf.get(i.id) === d).map((i) => rankExtent(i.id)))
    rankPos += maxExtent + GAP_RANK
  }

  return items.map((i) => {
    const sib = sibStart.get(i.id) ?? 0
    const rank = rankStart.get(depthOf.get(i.id) ?? 0) ?? 0
    return dir === 'TB'
      ? { id: i.id, x: sib, y: rank, w: i.w, h: i.h }
      : { id: i.id, x: rank, y: sib, w: i.w, h: i.h }
  })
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
