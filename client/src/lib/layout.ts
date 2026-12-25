// 自动布局：TB=自上而下，LR=自左向右；返回左上角坐标。
// 可见结点集合（折叠过滤后）由 Canvas 决定，这里只做纯图布局。
// 两种模式：
//   center（默认）— 同层同行、父居中于其子树跨度、兄弟按子树宽度紧凑排列（自写递归）
//   leaf          — dagre longest-path，所有叶子拉到同一深度
// 存在「横向」边（〔左侧〕/〔右侧〕）时一律走 mind map 双侧布局（align 不参与）。

import dagre from '@dagrejs/dagre'
import { parseImageRef } from './imageRef'
import { stripNodeDecorations } from './decorations'

export interface SizeItem { id: string; w: number; h: number; parentId?: string | null }
export interface GraphEdge { from: string; to: string; side?: 'left' | 'right'; label?: string; gapLabel?: string; converge?: boolean }
export interface PositionedNode { id: string; x: number; y: number; w: number; h: number }
export type AlignMode = 'center' | 'leaf'

const GAP_SIB = 48   // 兄弟方向间距
const GAP_RANK = 70  // 层间间距
const MARGIN = 24

export function layoutGraph(
  items: SizeItem[],
  edges: GraphEdge[],
  dir: 'TB' | 'LR',
  align: AlignMode = 'center',
): PositionedNode[] {
  // 汇聚结点（多入边）构成 DAG：用保序的汇聚布局，同层兄弟左右顺序与文档顺序一致
  const conv = convergenceSources(edges)
  if (conv.size > 0) return layoutConvergeTree(items, edges, dir, conv)
  if (edges.some((e) => e.side)) return layoutMindMap(items, edges, dir)
  if (align === 'leaf') return layoutDagre(items, edges, dir)
  return layoutTree(items, edges, dir)
}

/** 解析汇聚来源：target → [来源...]。Canvas 会给汇聚边打 converge 标记；裸多入边也可识别 */
function convergenceSources(edges: GraphEdge[]): Map<string, string[]> {
  const marked = edges.some((e) => e.converge)
  const incoming = new Map<string, string[]>()
  for (const e of edges) {
    if (marked && !e.converge) continue
    const arr = incoming.get(e.to) ?? []
    arr.push(e.from)
    incoming.set(e.to, arr)
  }
  for (const [to, srcs] of [...incoming]) if (new Set(srcs).size < 2) incoming.delete(to)
  return incoming
}

/**
 * 汇聚布局（保序）：不改变任何一层兄弟结点的左右顺序，汇聚卡落在来源下一层、居中于来源之间。
 * 做法是把原树改写成仍可交给 layoutTree 的普通树：
 * - 选中来源偶数：在兄弟序列的「中点」插入零宽虚拟结点 V，汇聚卡作为 V 的子结点 → 居中且占位避让
 * - 选中来源奇数：汇聚卡挂到正中间来源结点下（单一子结点时正好居中）
 * - 没有可选来源时兜底当普通子结点，保证不丢卡、不重排
 */
function layoutConvergeTree(
  items: SizeItem[],
  edges: GraphEdge[],
  dir: 'TB' | 'LR',
  conv: Map<string, string[]>,
): PositionedNode[] {
  const hasMarked = edges.some((e) => e.converge)
  const convEdge = (e: GraphEdge): boolean => {
    if (hasMarked) return !!e.converge
    const srcs = conv.get(e.to)
    return !!srcs && srcs.includes(e.from)
  }
  const itemById = new Map(items.map((i) => [i.id, i]))
  const parentOf = new Map<string, string | null>()
  for (const it of items) {
    if (it.parentId !== undefined) parentOf.set(it.id, it.parentId)
  }
  for (const e of edges) {
    if (convEdge(e)) continue
    if (itemById.has(e.to) && !parentOf.has(e.to)) parentOf.set(e.to, e.from)
  }
  // 汇聚目标的结构父结点：优先 item.parentId；否则从来源的父结点推断
  for (const [to, srcs] of conv) {
    if (parentOf.has(to)) continue
    const ps = new Set(srcs.map((s) => parentOf.get(s) ?? null))
    parentOf.set(to, ps.size === 1 ? [...ps][0] : null)
  }

  // 改写后的树（含零宽虚拟结点 / 居中平衡占位），最后只返回真实结点的位置
  const synthetic: SizeItem[] = [...items]
  const sizeById = new Map<string, SizeItem>(items.map((i) => [i.id, i]))
  const siblingSize = (it: SizeItem) => (dir === 'TB' ? it.w : it.h)
  const childLists = new Map<string | null, string[]>()
  const spanCache = new Map<string, number>()
  const spanVisiting = new Set<string>()
  // 子树在兄弟轴上的跨度（与 layoutTree 的 span 定义一致）
  const spanOf = (id: string): number => {
    const cached = spanCache.get(id)
    if (cached !== undefined) return cached
    if (spanVisiting.has(id)) return 0
    spanVisiting.add(id)
    const it = sizeById.get(id)
    const own = it ? siblingSize(it) : 0
    const kids = childLists.get(id) ?? []
    const kidsSpan = kids.length ? kids.reduce((sum, k) => sum + spanOf(k), 0) + GAP_SIB * (kids.length - 1) : 0
    const res = Math.max(own, kidsSpan)
    spanVisiting.delete(id)
    spanCache.set(id, res)
    return res
  }
  const addChild = (p: string | null, c: string) => {
    const arr = childLists.get(p) ?? []
    if (!arr.includes(c)) arr.push(c)
    childLists.set(p, arr)
    spanCache.clear()
  }
  const insertChildren = (p: string | null, idx: number, ids: string[]) => {
    const arr = (childLists.get(p) ?? []).slice()
    arr.splice(idx, 0, ...ids)
    childLists.set(p, arr)
    spanCache.clear()
  }
  for (const it of items) {
    if (conv.has(it.id)) continue
    addChild(parentOf.get(it.id) ?? null, it.id)
  }

  let gapSeq = 0
  const makeSpacer = (size: number): string => {
    const id = `__conv_gap__${gapSeq++}`
    const it: SizeItem = dir === 'TB' ? { id, w: Math.max(0, size), h: 0 } : { id, w: 0, h: Math.max(0, size) }
    synthetic.push(it)
    sizeById.set(id, it)
    return id
  }

  // 把 childId 插入 parentId 的既有子结点队列并让其中心与父卡中心对齐：
  // 选一个插入点，必要时在该侧插入不可见的平衡占位（等宽挪开已有子卡），避免被挤到队列末尾。
  const attachCenteredChild = (parentId: string, childId: string) => {
    const kids = (childLists.get(parentId) ?? []).slice()
    if (kids.length === 0) { addChild(parentId, childId); return }
    const m = kids.length
    const prefix = [0]
    for (const k of kids) prefix.push(prefix[prefix.length - 1] + spanOf(k))
    let best: { p: number; side: 'left' | 'right' | null; spacer: number; exact: boolean; cost: number; dist: number } | null = null
    for (let p = 0; p <= m; p++) {
      const L = prefix[p] + GAP_SIB * p
      const R = (prefix[m] - prefix[p]) + GAP_SIB * (m - p)
      const diff = R - L
      let side: 'left' | 'right' | null = null
      let spacer = 0
      if (diff >= GAP_SIB) { side = 'left'; spacer = diff - GAP_SIB }
      else if (-diff >= GAP_SIB) { side = 'right'; spacer = -diff - GAP_SIB }
      const exact = diff === 0 || Math.abs(diff) >= GAP_SIB
      const cost = exact ? spacer : Math.abs(diff)
      const dist = Math.abs(p - m / 2)
      if (
        !best ||
        (exact && !best.exact) ||
        (exact === best.exact && (cost < best.cost - 1e-6 || (Math.abs(cost - best.cost) <= 1e-6 && dist < best.dist - 1e-6)))
      ) {
        best = { p, side, spacer, exact, cost, dist }
      }
    }
    if (!best) { addChild(parentId, childId); return }
    const insert: string[] = []
    if (best.side === 'left') insert.push(makeSpacer(best.spacer), childId)
    else if (best.side === 'right') insert.push(childId, makeSpacer(best.spacer))
    else insert.push(childId)
    insertChildren(parentId, best.p, insert)
  }

  for (const [nId, rawSrcs] of conv) {
    if (!itemById.has(nId)) continue
    const srcs = [...new Set(rawSrcs)]
    const P = parentOf.get(nId) ?? null
    const siblings = childLists.get(P) ?? []
    const valid = srcs.filter((s) => siblings.includes(s))
    if (valid.length === 0) { addChild(P, nId); continue }
    const sorted = [...valid].sort((a, b) => siblings.indexOf(a) - siblings.indexOf(b))
    const k = sorted.length
    if (k % 2 === 1) {
      // 奇数个来源：挂到正中间的来源下并让 N 与中间来源中心对齐（若对方有其它子结点则加平衡占位）
      attachCenteredChild(sorted[(k - 1) / 2], nId)
      continue
    }
    const leftMid = sorted[k / 2 - 1]
    const rightMid = sorted[k / 2]
    const iL = siblings.indexOf(leftMid)
    const iR = siblings.indexOf(rightMid)
    const sum = iL + iR
    if (sum % 2 === 0) {
      const center = siblings[sum / 2]
      if (center) { attachCenteredChild(center, nId); continue }
    }
    // 偶数来源且中点在两个兄弟之间：插入零宽虚拟结点 V 占出居中通道
    const rightSibling = siblings[Math.floor(sum / 2) + 1]
    const vId = `__conv__${nId}`
    const v: SizeItem = { id: vId, w: 0, h: 0 }
    // 相邻两个中间来源跨度不等时，在较小一侧加平衡占位，让 V 仍居中于两者卡片中心
    const extraBefore: string[] = []
    const extraAfter: string[] = []
    if (P !== null && iR === iL + 1) {
      const delta = (spanOf(rightMid) - spanOf(leftMid)) / 2
      if (delta >= GAP_SIB) extraBefore.push(makeSpacer(delta - GAP_SIB))
      else if (-delta >= GAP_SIB) extraAfter.push(makeSpacer(-delta - GAP_SIB))
    }
    const rightIdx = siblings.indexOf(rightSibling)
    const insertAt = rightIdx >= 0 ? rightIdx : siblings.length
    insertChildren(P, insertAt, [...extraBefore, vId, ...extraAfter])
    sizeById.set(vId, v)
    if (P === null) {
      // 多根：根顺序由 items 顺序决定 → 虚拟结点插到右兄弟之前
      const pos = synthetic.findIndex((x) => x.id === rightSibling)
      if (pos >= 0) synthetic.splice(pos, 0, v)
      else synthetic.push(v)
    } else {
      synthetic.push(v)
    }
    addChild(vId, nId)
  }

  // 按顺序生成普通树边，交给 layoutTree 计算（保持兄弟顺序）；保留原边的 side/label 等元数据
  const edgeMeta = new Map<string, GraphEdge>()
  for (const e of edges) if (!convEdge(e)) edgeMeta.set(`${e.from}->${e.to}`, e)
  const outEdges: GraphEdge[] = []
  for (const [p, kids] of childLists) {
    if (p === null) continue
    for (const kid of kids) {
      const meta = edgeMeta.get(`${p}->${kid}`)
      outEdges.push(meta ? { ...meta, from: p, to: kid } : { from: p, to: kid })
    }
  }
  // 含横向展开（〔左侧〕/〔右侧〕）时，改写后的树仍交给 layoutMindMap，保证横向结点与父同行、贴侧缘
  const hasSide = edges.some((e) => e.side)
  const positioned = hasSide ? layoutMindMap(synthetic, outEdges, dir) : layoutTree(synthetic, outEdges, dir)
  return positioned.filter((p) => itemById.has(p.id))
}

/** dagre 封装：叶子优先（所有叶子同一深度） */
function layoutDagre(
  items: SizeItem[],
  edges: GraphEdge[],
  dir: 'TB' | 'LR',
): PositionedNode[] {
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
    if (dir === 'TB') {
      const t = e.gapLabel ?? e.label // 统一分叉名也要占出横向间距
      if (t) sideLabel.set(e.to, t)
    }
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

  // 向下子树相对本结点中心的横向伸展（至少含自身卡片半宽）。
  // 横向子必须从这之外再留 gap 放置，否则会与下方子树（尤其多个下方子时）重叠。
  const downExt = (id: string): { l: number; r: number } => {
    const own = sib(size.get(id)!)
    const dk = downKids(id)
    if (dk.length === 1) {
      // 只有一条向下分叉：子卡与父卡中心对齐（线条保持垂直），占地按子子树实际左右伸展计入
      const e = ext(dk[0])
      return { l: Math.max(own / 2, e.l), r: Math.max(own / 2, e.r) }
    }
    if (dk.length > 1) {
      const kidsSpan = dk.reduce((sum, c) => sum + span(c), 0) + GAP_SIB * (dk.length - 1)
      return { l: Math.max(own / 2, kidsSpan / 2), r: Math.max(own / 2, kidsSpan / 2) }
    }
    return { l: own / 2, r: own / 2 }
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
    const de = downExt(id)
    let l = de.l
    let r = de.r
    for (const k of sideKids(id)) {
      const ks = span(k)
      const g = sideGap(k)
      if (sideOf.get(k) === 'right') r = Math.max(r, de.r + g + ks)
      else l = Math.max(l, de.l + g + ks)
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
  // 结点在本 rank 行内占用的纵向范围（相对自身卡片顶部：high ≤ 0 向上，low ≥ 高度 向下）。
  // 横向子组以父卡垂直中心上下居中，故上下两侧延伸都要计入；横向兄弟堆叠步进必须用它，
  // 否则前一个横子的横向子（较高）会被下一个横子压住。
  interface BandRange { high: number; low: number }
  const bandCache = new Map<string, BandRange>()
  const bandVisiting = new Set<string>()
  const band = (id: string): BandRange => {
    const c = bandCache.get(id)
    if (c) return c
    const own = rank(size.get(id)!)
    if (bandVisiting.has(id)) return { high: 0, low: own }
    bandVisiting.add(id)
    let high = 0
    let low = own
    for (const side of ['left', 'right'] as const) {
      const group = sideKids(id).filter((k) => sideOf.get(k) === side)
      if (!group.length) continue
      const ranges = group.map((k) => band(k))
      const total = ranges.reduce((sum, r) => sum + (r.low - r.high), 0) + GAP_RANK * (group.length - 1)
      let cursor = own / 2 - total / 2
      for (const r of ranges) {
        const kh = r.low - r.high
        high = Math.min(high, cursor)
        low = Math.max(low, cursor + kh)
        cursor += kh + GAP_RANK
      }
    }
    bandVisiting.delete(id)
    const res = { high, low }
    bandCache.set(id, res)
    return res
  }
  // 同一侧的子结点组：每个子卡顶部相对父卡顶部的偏移（整列以父卡垂直中心居中）
  const sideStack = (parentId: string, group: string[]): { kid: string; offset: number }[] => {
    if (!group.length) return []
    const parentH = rank(size.get(parentId)!)
    const ranges = group.map((k) => band(k))
    const total = ranges.reduce((sum, r) => sum + (r.low - r.high), 0) + GAP_RANK * (group.length - 1)
    let cursor = parentH / 2 - total / 2
    const out: { kid: string; offset: number }[] = []
    group.forEach((kid, i) => {
      const r = ranges[i]
      out.push({ kid, offset: cursor - r.high })
      cursor += r.low - r.high + GAP_RANK
    })
    return out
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
    // 横向子：左组从父左缘向负方向、右组从父右缘向正方向；各自以父卡垂直中心纵向居中排列
    for (const side of ['left', 'right'] as const) {
      const group = sideKids(id).filter((k) => sideOf.get(k) === side)
      const de = downExt(id)
      for (const { kid: k, offset } of sideStack(id, group)) {
        const ke = ext(k)
        const g = sideGap(k)
        const kCenter = side === 'right' ? center + de.r + g + ke.l : center - de.l - g - ke.r
        rankAdj.set(k, offset)
        layoutSub(k, kCenter, offset)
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
    // 横向子自己也可能有横向孙：纵向居中偏移要叠加父级的 rOff，否则会掉回第一行
    for (const side of ['left', 'right'] as const) {
      const group = sideKids(id).filter((k) => sideOf.get(k) === side)
      const de = downExt(id)
      for (const { kid: k, offset } of sideStack(id, group)) {
        const ke = ext(k)
        const g = sideGap(k)
        const kCenter = side === 'right' ? center + de.r + g + ke.l : center - de.l - g - ke.r
        layoutSub(k, kCenter, rOff + offset)
      }
    }
  }

  let cursor = 0
  for (const rt of roots) { layout(rt, cursor + ext(rt).l); cursor += span(rt) + GAP_SIB }

  // 每层 rank 起点：兼顾横向子居中后向上/向下的延伸（rankAdj 可为负），层间保持 GAP_RANK
  const rankStart = new Map<number, number>()
  let prevBottom = 0
  let firstRank = true
  for (const d of depths) {
    const layer = items.filter((i) => rankOf.get(i.id) === d)
    const minOff = Math.min(0, ...layer.map((i) => rankAdj.get(i.id) ?? 0))
    const maxOff = Math.max(...layer.map((i) => (rankAdj.get(i.id) ?? 0) + rank(i)))
    const start = firstRank ? 0 : prevBottom + GAP_RANK - minOff
    rankStart.set(d, start)
    prevBottom = start + maxOff
    firstRank = false
  }

  // 归一到正象限
  const minSib = Math.min(...items.map((i) => sibStart.get(i.id) ?? 0))
  const shift = MARGIN - minSib
  const positioned = items.map((i) => {
    const r = rankStart.get(rankOf.get(i.id) ?? 0) ?? 0
    return toPos(i.id, (sibStart.get(i.id) ?? 0) + shift, r + MARGIN + (rankAdj.get(i.id) ?? 0), i.w, i.h)
  })
  // 归一到正象限：TB 的负偏移在 y、LR 的负偏移在 x（rankAdj 落到 rank 轴），两个轴都要兜底
  const minX = Math.min(...positioned.map((p) => p.x))
  const minY = Math.min(...positioned.map((p) => p.y))
  const dx = minX < MARGIN ? MARGIN - minX : 0
  const dy = minY < MARGIN ? MARGIN - minY : 0
  return dx || dy ? positioned.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) : positioned
}

/** 新建空白子卡的默认高度：普通空内容高度的 2 倍 */
export const BLANK_CARD_HEIGHT = 108

/** 卡片尺寸估算：内容越长卡片越宽（280/320/360），高按行数估算 */
export function estimateSize(node: { text: string; contLines: number[] }): { w: number; h: number } {
  // 图片结点：用完整剥离链识别（〔文在上〕/✦ 等标记不破坏图片识别），按图片起始尺寸估，说明按行追加
  const imageText = stripNodeDecorations(node.text).trim()
  if (parseImageRef(imageText)) return { w: 320, h: 240 + node.contLines.length * 21 }
  // 尺寸估算与远端/Mac 保持一致：只剥 ❓ 和 〔…〕 标记；🔴/🔵/✦ 等仍计入字符数
  const display = node.text
    .replace(/^❓\s*/, '')
    .replace(/\s*〔(?:居中|右对齐|左侧|右侧|分叉[红橙绿蓝紫]|文在上|#[^〕]*|汇聚[^〕]*|[下左右]分叉名:[^〕]*)〕/g, '')
    .trim()
  if (!display && node.contLines.length === 0) return { w: 280, h: BLANK_CARD_HEIGHT }
  const totalChars = display.length + node.contLines.length * 40
  const w = totalChars > 180 ? 360 : totalChars > 90 ? 320 : 280
  const perLine = Math.max(10, Math.floor((w - 30) / 13.5))
  const lines = Math.max(1, Math.ceil(display.length / perLine)) + node.contLines.length
  return { w, h: Math.max(54, 42 + 21 * lines) }
}
