// 自动布局：TB=自上而下，LR=自左向右；返回左上角坐标。
// 可见结点集合（折叠过滤后）由 Canvas 决定，这里只做纯图布局。
// 三种模式：
//   center（默认）— 同层同行、父居中于其子树跨度、兄弟按子树宽度紧凑排列（自写递归）
//   leaf          — dagre longest-path，所有叶子拉到同一深度
//   level         — 按真实深度分层、同层顶部对齐（与 center 的差别：兄弟按自身宽度排，不看子树）
// 存在「左侧」边时一律走双侧布局（左右分组）。

import dagre from '@dagrejs/dagre'

export interface SizeItem { id: string; w: number; h: number }
export interface GraphEdge { from: string; to: string; side?: 'left' | 'right'; label?: string }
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
  if (edges.some((e) => e.side)) return layoutMindMap(items, edges, dir)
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
 * Mind map 布局（存在横向子结点时启用）：
 * 每个父的子结点按标记分三组——
 *   左横（side=left）：兄弟轴负方向、与父卡**同一 rank**、紧贴父卡左缘（TB=左邻，LR=上邻）
 *   右横（side=right）：兄弟轴正方向、与父卡同一 rank、紧贴父卡右缘（TB=右邻，LR=下邻）
 *   下方（无标记）：rank+1，父卡居中于它们
 * 横向子结点自身的后代按普通规则往下长（它是自己子树的根）。
 * 多个横向子结点在同一侧时沿 rank 轴堆叠（像 mind map 的左右分支）。
 */
function layoutMindMap(items: SizeItem[], edges: GraphEdge[], dir: 'TB' | 'LR'): PositionedNode[] {
  const size = new Map(items.map((i) => [i.id, i]))
  const { ids, children, roots } = buildTree(items, edges)
  const { sib, rank, toPos } = axes(dir)
  const sideOf = new Map<string, 'left' | 'right'>()
  const sideLabel = new Map<string, string>()
  for (const e of edges) if (e.side && ids.has(e.to)) {
    sideOf.set(e.to, e.side)
    if (dir === 'TB' && e.label) sideLabel.set(e.to, e.label)
  }
  const sideKids = (id: string) => (children.get(id) ?? []).filter((k) => sideOf.has(k))
  const downKids = (id: string) => (children.get(id) ?? []).filter((k) => !sideOf.has(k))
  // 横向分叉间距：TB 时线条上方的文字要能放下（至少按文字宽度留足，线条随文字变长）
  const sideGap = (kid: string): number => {
    const t = sideLabel.get(kid)
    if (!t) return GAP_SIB
    let w = 0
    for (const ch of t) w += ch.charCodeAt(0) > 255 ? 12 : 7
    return Math.max(GAP_SIB, Math.ceil(w) + 24)
  }

  // 子树横向占地（相对自身中心）：l=向左占多少，r=向右占多少。
  // 必须含横向子结点的子树（它们和父同行、向左右伸展），否则兄弟子树分配空间时
  // 不会给横向分支留位置，导致横向子/孙压到相邻分支的同一层卡片上（被遮挡）。
  const visiting = new Set<string>()
  const extCache = new Map<string, { l: number; r: number }>()
  const ext = (id: string): { l: number; r: number } => {
    const cached = extCache.get(id)
    if (cached) return cached
    const own = sib(size.get(id)!)
    if (visiting.has(id)) return { l: own / 2, r: own / 2 }
    visiting.add(id)
    let l = own / 2
    let r = own / 2
    const dk = downKids(id)
    if (dk.length === 1) {
      // 只有一条向下分叉：子卡与父卡中心对齐（线条保持垂直），占地按子子树实际左右伸展计入
      const e = ext(dk[0])
      l = Math.max(l, e.l)
      r = Math.max(r, e.r)
    } else if (dk.length > 1) {
      const kidsSpan = dk.reduce((sum, c) => sum + span(c), 0) + GAP_SIB * (dk.length - 1)
      l = Math.max(l, kidsSpan / 2)
      r = Math.max(r, kidsSpan / 2)
    }
    for (const k of sideKids(id)) {
      const ks = span(k)
      const g = sideGap(k)
      if (sideOf.get(k) === 'right') r = Math.max(r, own / 2 + g + ks)
      else l = Math.max(l, own / 2 + g + ks)
    }
    visiting.delete(id)
    extCache.set(id, { l, r })
    return { l, r }
  }
  const span = (id: string): number => {
    const e = ext(id)
    return e.l + e.r
  }
  // 横向子结点沿 rank 轴堆叠所需的高度（它自己 + 下方子树的最大深度）
  const depthCache = new Map<string, number>()
  const depthOf = (id: string): number => {
    const c = depthCache.get(id)
    if (c !== undefined) return c
    if (visiting.has(id)) return 0
    visiting.add(id)
    const kids = downKids(id)
    const d = kids.length ? 1 + Math.max(...kids.map(depthOf)) : 0
    depthCache.set(id, d)
    visiting.delete(id)
    return d
  }

  // 第一遍：确定每个结点的 rank（横向子=父的 rank，下方子=父 rank+1 之后的分层）
  const rankOf = new Map<string, number>()
  const placed = new Set<string>()
  const assign = (id: string, r: number) => {
    if (placed.has(id)) return
    placed.add(id)
    rankOf.set(id, r)
    // 下方子结点：rank 至少 r+1，但同一 rank 层要容纳该层最高卡片，这里先给基础值，
    // 真正的 rank 坐标在下面按层统一计算
    const dk = downKids(id)
    if (dk.length) for (const k of dk) assign(k, r + 1)
    // 横向子：与父同 rank
    for (const k of sideKids(id)) assign(k, r)
  }
  let r0 = 0
  for (const rt of roots) { assign(rt, r0); r0 += depthOf(rt) + 1 }

  // 每层 rank 起点（放在第二遍布局之后算：同层横向子沿 rank 轴堆叠的高度也要计入层高，
  // 否则堆积的横向子会压到下一层的下方子树卡片上）
  const depths = [...new Set(rankOf.values())].sort((a, b) => a - b)

  // 第二遍：兄弟轴坐标。父卡居中于「下方」子树跨度；横向子紧贴父卡两侧、沿 rank 轴堆叠
  const sibStart = new Map<string, number>()
  const rankAdj = new Map<string, number>() // 横向子在层内的 rank 轴偏移（堆叠）
  const laidOut = new Set<string>()
  const layout = (id: string, center: number) => {
    if (laidOut.has(id)) return
    laidOut.add(id)
    const own = sib(size.get(id)!)
    sibStart.set(id, center - own / 2)
    const dk = downKids(id)
    const kidsSpan = dk.length ? dk.reduce((sum, c) => sum + span(c), 0) + GAP_SIB * (dk.length - 1) : 0
    // 只有一条向下分叉时子卡中心直接对齐父卡中心（不被横向子树造成的非对称占地推偏）
    if (dk.length === 1) {
      layout(dk[0], center)
    } else {
      let cursor = center - kidsSpan / 2
      for (const k of dk) { layout(k, cursor + ext(k).l); cursor += span(k) + GAP_SIB }
    }
    // 横向子：左组从父左缘向负方向、右组从父右缘向正方向；各自沿 rank 轴堆叠
    for (const side of ['left', 'right'] as const) {
      const group = sideKids(id).filter((k) => sideOf.get(k) === side)
      let stackCursor = 0 // rank 轴堆叠游标（相对父卡 rank 起点）
      for (const k of group) {
        const ke = ext(k)
        const kh = rank(size.get(k)!) + GAP_RANK // 堆叠步进：自身高度 + 层间距
        const g = sideGap(k)
        const kCenter = side === 'right' ? center + own / 2 + g + ke.l : center - own / 2 - g - ke.r
        rankAdj.set(k, stackCursor)
        layoutSub(k, kCenter, stackCursor)
        stackCursor += kh
      }
    }
  }
  // 横向子及其下方子树：子树根在 rank 层内有额外偏移
  const layoutSub = (id: string, center: number, rOff: number) => {
    if (laidOut.has(id)) return
    laidOut.add(id)
    rankAdj.set(id, rOff)
    const own = sib(size.get(id)!)
    sibStart.set(id, center - own / 2)
    const dk = downKids(id)
    const kidsSpan = dk.length ? dk.reduce((sum, c) => sum + span(c), 0) + GAP_SIB * (dk.length - 1) : 0
    if (dk.length === 1) {
      layoutSub(dk[0], center, rOff)
    } else {
      let cursor = center - kidsSpan / 2
      for (const k of dk) { layoutSub(k, cursor + ext(k).l, rOff); cursor += span(k) + GAP_SIB }
    }
    // 横向子自己也可能有横向孙：沿 rank 轴堆叠偏移要叠加父级的 rOff，否则会掉回第一行
    for (const side of ['left', 'right'] as const) {
      const group = sideKids(id).filter((k) => sideOf.get(k) === side)
      let stackCursor = 0
      for (const k of group) {
        const ke = ext(k)
        const kh = rank(size.get(k)!) + GAP_RANK
        const g = sideGap(k)
        const kCenter = side === 'right' ? center + own / 2 + g + ke.l : center - own / 2 - g - ke.r
        layoutSub(k, kCenter, rOff + stackCursor)
        stackCursor += kh
      }
    }
  }

  let cursor = 0
  for (const rt of roots) { layout(rt, cursor + ext(rt).l); cursor += span(rt) + GAP_SIB }

  // 每层 rank 起点：前一层最底边（含横向子堆叠偏移）+ 间距
  const rankStart = new Map<number, number>()
  let rankPos = 0
  for (const d of depths) {
    rankStart.set(d, rankPos)
    const maxExtent = Math.max(
      ...items
        .filter((i) => rankOf.get(i.id) === d)
        .map((i) => (rankAdj.get(i.id) ?? 0) + rank(i)),
    )
    rankPos += maxExtent + GAP_RANK
  }

  // 归一到正象限
  const minSib = Math.min(...items.map((i) => sibStart.get(i.id) ?? 0))
  const shift = MARGIN - minSib
  return items.map((i) => {
    const r = rankStart.get(rankOf.get(i.id) ?? 0) ?? 0
    return toPos(i.id, (sibStart.get(i.id) ?? 0) + shift, r + MARGIN + (rankAdj.get(i.id) ?? 0), i.w, i.h)
  })
}

/** 新建空白子卡的默认高度：普通空内容高度的 2 倍 */
export const BLANK_CARD_HEIGHT = 108

/** 卡片尺寸估算：内容越长卡片越宽（280/320/360），高按行数估算 */
export function estimateSize(node: { text: string; contLines: number[] }): { w: number; h: number } {
  // 剥离装饰标记后判空：带 〔左侧〕/〔右侧〕 等标记的空白子卡仍是空白卡
  const display = node.text.replace(/^❓\s*/, '').replace(/\s*〔[^〕]*〕/g, '').trim()
  if (!display && node.contLines.length === 0) return { w: 280, h: BLANK_CARD_HEIGHT }
  const totalChars = display.length + node.contLines.length * 40
  const w = totalChars > 180 ? 360 : totalChars > 90 ? 320 : 280
  const perLine = Math.max(10, Math.floor((w - 30) / 13.5))
  const lines = Math.max(1, Math.ceil(display.length / perLine)) + node.contLines.length
  return { w, h: Math.max(54, 42 + 21 * lines) }
}
