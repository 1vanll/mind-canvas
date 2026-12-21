import { describe, it, expect } from 'vitest'
import { layoutGraph, estimateSize } from './layout'

const items = [
  { id: 'root', w: 230, h: 60 },
  { id: 'a', w: 230, h: 60 },
  { id: 'b', w: 230, h: 60 },
  { id: 'a1', w: 230, h: 60 },
]
const edges = [
  { from: 'root', to: 'a' },
  { from: 'root', to: 'b' },
  { from: 'a', to: 'a1' },
]

describe('estimateSize 卡片尺寸', () => {
  it('短内容 280，长内容 320/360 自适应', () => {
    expect(estimateSize({ text: '短内容', contLines: [] }).w).toBe(280)
    expect(estimateSize({ text: 'x'.repeat(120), contLines: [] }).w).toBe(320)
    expect(estimateSize({ text: 'x'.repeat(220), contLines: [] }).w).toBe(360)
  })
})

describe('layoutGraph（dagre 封装）', () => {
  it('TB：父在子上方（parent.y+h ≤ child.y），兄弟不重叠', () => {
    const pos = layoutGraph(items, edges, 'TB')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.root.y + by.root.h).toBeLessThanOrEqual(by.a.y)
    expect(by.a.y + by.a.h).toBeLessThanOrEqual(by.a1.y)
    // 兄弟 a/b 同层不横向重叠
    const overlap = Math.min(by.a.x + by.a.w, by.b.x + by.b.w) - Math.max(by.a.x, by.b.x)
    expect(overlap).toBeLessThanOrEqual(0)
    // 全部结点都有坐标
    expect(pos.length).toBe(4)
  })

  it('LR：父在子左侧（parent.x+w ≤ child.x）', () => {
    const pos = layoutGraph(items, edges, 'LR')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.root.x + by.root.w).toBeLessThanOrEqual(by.a.x)
    expect(by.a.x + by.a.w).toBeLessThanOrEqual(by.a1.x)
  })

  it('多根（无入边结点）均参与布局', () => {
    const pos = layoutGraph([...items, { id: 'r2', w: 230, h: 60 }], [...edges, { from: 'r2', to: 'a1' }], 'TB')
    expect(pos.map((p) => p.id)).toContain('r2')
  })

  it('长链 + 旁支：父结点居中于其 3 个子结点', () => {
    // A -> B -> D -> E -> F -> G；G -> H/I/J；A -> C -> K/L/M
    const ids = ['A', 'B', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'C', 'K', 'L', 'M']
    const nodes = ids.map((id) => ({ id, w: 230, h: 60 }))
    const es = [
      ['A', 'B'], ['B', 'D'], ['D', 'E'], ['E', 'F'], ['F', 'G'],
      ['G', 'H'], ['G', 'I'], ['G', 'J'],
      ['A', 'C'], ['C', 'K'], ['C', 'L'], ['C', 'M'],
    ].map(([from, to]) => ({ from, to }))
    const pos = layoutGraph(nodes, es, 'TB')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    const center = (id: string) => by[id].x + by[id].w / 2
    const childAvg = (center('H') + center('I') + center('J')) / 3
    expect(Math.abs(center('G') - childAvg)).toBeLessThanOrEqual(1)
    // 同级不重叠
    const byRank = new Map<number, typeof pos>()
    for (const p of pos) {
      const k = Math.round(p.y)
      if (!byRank.has(k)) byRank.set(k, [])
      byRank.get(k)!.push(p)
    }
    for (const arr of byRank.values()) {
      arr.sort((a, b) => a.x - b.x)
      for (let i = 1; i < arr.length; i++) {
        expect(arr[i - 1].x + arr[i - 1].w).toBeLessThanOrEqual(arr[i].x + 0.5)
      }
    }
  })

  it('层次对齐：同一深度顶部对齐，层间按最高卡片留间距', () => {
    const nodes = [
      { id: 'root', w: 230, h: 100 },
      { id: 'a', w: 230, h: 60 },
      { id: 'b', w: 230, h: 120 },
      { id: 'a1', w: 230, h: 80 },
    ]
    const es = [{ from: 'root', to: 'a' }, { from: 'root', to: 'b' }, { from: 'a', to: 'a1' }]
    const pos = layoutGraph(nodes, es, 'TB', 'level')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.a.y).toBe(by.b.y) // 同层顶部对齐
    expect(by.a1.y).toBeGreaterThanOrEqual(by.a.y + Math.max(by.a.h, by.b.h) + 69.5)
  })

  it('层次对齐：浅层叶子与深层结点同层（不被叶子拉齐）', () => {
    // root -> a -> a1；root -> b（b 是浅层叶子，不应被拉到 a1 的深度）
    const nodes = [
      { id: 'root', w: 230, h: 100 },
      { id: 'a', w: 230, h: 60 },
      { id: 'b', w: 230, h: 120 },
      { id: 'a1', w: 230, h: 80 },
    ]
    const es = [{ from: 'root', to: 'a' }, { from: 'root', to: 'b' }, { from: 'a', to: 'a1' }]
    const pos = layoutGraph(nodes, es, 'TB', 'level')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.a.y).toBe(by.b.y) // 深度 1 同层
    expect(by.a1.y).toBeGreaterThan(by.a.y) // 深度 2 在下一层
  })

  it('层次对齐遇到非法环不死循环', () => {
    const pos = layoutGraph(
      [{ id: 'a', w: 200, h: 60 }, { id: 'b', w: 200, h: 60 }],
      [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }],
      'TB',
      'level',
    )
    expect(pos).toHaveLength(2)
  })

  it('层次对齐（LR）：同一深度左侧对齐', () => {
    const nodes = [
      { id: 'root', w: 230, h: 60 },
      { id: 'a', w: 230, h: 60 },
      { id: 'b', w: 300, h: 60 },
    ]
    const es = [{ from: 'root', to: 'a' }, { from: 'root', to: 'b' }]
    const pos = layoutGraph(nodes, es, 'LR', 'level')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.a.x).toBe(by.b.x)
  })
})

describe('layoutTwoSided 双侧布局（存在「左侧」子结点时启用）', () => {
  const twoSideItems = [
    { id: 'root', w: 230, h: 60 },
    { id: 'right', w: 230, h: 60 },
    { id: 'left', w: 230, h: 60 },
  ]
  const twoSideEdges = [
    { from: 'root', to: 'right' },
    { from: 'root', to: 'left', side: 'left' as const },
  ]

  it('TB：右子在父右侧、左子在父左侧、父水平居中（左右偏移对称）', () => {
    const by = Object.fromEntries(layoutGraph(twoSideItems, twoSideEdges, 'TB').map((p) => [p.id, p]))
    expect(by.right.x).toBeGreaterThanOrEqual(by.root.x + by.root.w)
    expect(by.left.x + by.left.w).toBeLessThanOrEqual(by.root.x)
    const rc = by.root.x + by.root.w / 2
    const rOff = by.right.x + by.right.w / 2 - rc
    const lOff = rc - (by.left.x + by.left.w / 2)
    expect(Math.abs(rOff - lOff)).toBeLessThanOrEqual(1)
  })

  it('LR：右子在父下方（sib 轴正方向）、左子标记在父上方', () => {
    const by = Object.fromEntries(layoutGraph(twoSideItems, twoSideEdges, 'LR').map((p) => [p.id, p]))
    expect(by.right.y).toBeGreaterThanOrEqual(by.root.y + by.root.h)
    expect(by.left.y + by.left.h).toBeLessThanOrEqual(by.root.y)
  })

  it('左子的子树正常向右延伸（标记只作用于直接父子侧向）；坐标归一正象限', () => {
    const deep = [...twoSideItems, { id: 'grand', w: 230, h: 60 }]
    const deepEdges = [...twoSideEdges, { from: 'left', to: 'grand' }]
    const by = Object.fromEntries(layoutGraph(deep, deepEdges, 'TB').map((p) => [p.id, p]))
    expect(by.grand.y).toBeGreaterThanOrEqual(by.left.y + by.left.h) // 孙子在下一层
    expect(by.grand.x).toBeGreaterThanOrEqual(by.left.x)             // 孙子在左子树内部向右排
    const pos = layoutGraph(deep, deepEdges, 'TB')
    expect(pos.every((p) => p.x >= 0 && p.y >= 0)).toBe(true)
  })
})

describe('父居中（默认布局）：分支深度不等时根不被挤偏', () => {
  // 复现 真实文件 文件：根 → 左支（深 3 层）、右支（深 3 层且更宽）。
  // dagre longest-path 会把右支下推、根挤向右上，左支连线从根底弯向左侧像「挂在侧边」。
  const items = ['root', 'a', 'a1', 'a2', 'b', 'b1', 'b2', 'c', 'c1'].map((id) => ({ id, w: 280, h: 84 }))
  const edges = [
    ['root', 'a'], ['root', 'b'],
    ['a', 'a1'], ['a1', 'a2'],
    ['b', 'b1'], ['b', 'b2'],
    ['b1', 'c'], ['c', 'c1'],
  ].map(([from, to]) => ({ from, to }))
  // 子树在兄弟轴上的跨度（含全部后代）
  const treeSpan = (by: Record<string, { x: number; y: number; w: number; h: number }>, id: string, dir: 'TB' | 'LR'): [number, number] => {
    const kids = edges.filter((e) => e.from === id).map((e) => e.to)
    const k = by[id]
    const lo0 = dir === 'TB' ? k.x : k.y
    const hi0 = lo0 + (dir === 'TB' ? k.w : k.h)
    let lo = lo0, hi = hi0
    for (const c of kids) { const [a, b] = treeSpan(by, c, dir); lo = Math.min(lo, a); hi = Math.max(hi, b) }
    return [lo, hi]
  }

  it('TB：两个子结点同一行；根居中于两棵子树的跨度', () => {
    const by = Object.fromEntries(layoutGraph(items, edges, 'TB').map((p) => [p.id, p]))
    expect(Math.abs(by.a.y - by.b.y)).toBeLessThanOrEqual(1)
    const [aLo, aHi] = treeSpan(by, 'a', 'TB')
    const [bLo, bHi] = treeSpan(by, 'b', 'TB')
    const rc = by.root.x + by.root.w / 2
    expect(Math.abs(rc - (aLo + bHi) / 2)).toBeLessThanOrEqual(1)
  })

  it('TB：兄弟子树不重叠，父在子之上，同层同行', () => {
    const by = Object.fromEntries(layoutGraph(items, edges, 'TB').map((p) => [p.id, p]))
    expect(treeSpan(by, 'a', 'TB')[1]).toBeLessThanOrEqual(treeSpan(by, 'b', 'TB')[0])
    expect(by.root.y + by.root.h).toBeLessThanOrEqual(by.a.y)
    expect(by.b.y + by.b.h).toBeLessThanOrEqual(by.b1.y)
    expect(by.b1.y + by.b1.h).toBeLessThanOrEqual(by.c.y)
    expect(Math.abs(by.a1.y - by.b1.y)).toBeLessThanOrEqual(1) // 同深度同层
    expect(Math.abs(by.a1.y - by.b2.y)).toBeLessThanOrEqual(1)
  })

  it('LR：两个子结点同一列；根垂直居中于两棵子树的跨度', () => {
    const by = Object.fromEntries(layoutGraph(items, edges, 'LR').map((p) => [p.id, p]))
    expect(Math.abs(by.a.x - by.b.x)).toBeLessThanOrEqual(1)
    const [aLo, aHi] = treeSpan(by, 'a', 'LR')
    const [bLo, bHi] = treeSpan(by, 'b', 'LR')
    const rc = by.root.y + by.root.h / 2
    expect(Math.abs(rc - (aLo + bHi) / 2)).toBeLessThanOrEqual(1)
  })

  it('叶子优先（dagre）仍可显式选择，且与其原行为一致', () => {
    const by = Object.fromEntries(layoutGraph(items, edges, 'TB', 'leaf').map((p) => [p.id, p]))
    expect(by.root.y + by.root.h).toBeLessThanOrEqual(by.a.y)
    // dagre 叶子对齐：a2 与 c1（均为叶子）同一深度
    expect(Math.abs(by.a2.y - by.c1.y)).toBeLessThanOrEqual(1)
  })
})
