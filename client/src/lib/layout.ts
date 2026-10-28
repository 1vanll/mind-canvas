// 自动布局：dagre 树模式封装。TB=自上而下，LR=自左向右；返回左上角坐标。
// 可见结点集合（折叠过滤后）由 Canvas 决定，这里只做纯图布局。

import dagre from '@dagrejs/dagre'

export interface SizeItem { id: string; w: number; h: number }
export interface GraphEdge { from: string; to: string }
export interface PositionedNode { id: string; x: number; y: number; w: number; h: number }

export function layoutGraph(items: SizeItem[], edges: GraphEdge[], dir: 'TB' | 'LR'): PositionedNode[] {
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

/** 卡片尺寸估算：宽固定 230，高按行数（含续行）估算 */
export function estimateSize(node: { text: string; contLines: number[] }): { w: number; h: number } {
  const display = node.text.replace(/^❓\s*/, '')
  const lines = Math.max(1, Math.ceil(display.length / 14)) + node.contLines.length
  return { w: 230, h: Math.max(48, 40 + 20 * lines) }
}
