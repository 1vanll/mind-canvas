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

  it('父居中：同一深度顶部对齐，层间按最高卡片留间距', () => {
    const nodes = [
      { id: 'root', w: 230, h: 100 },
      { id: 'a', w: 230, h: 60 },
      { id: 'b', w: 230, h: 120 },
      { id: 'a1', w: 230, h: 80 },
    ]
    const es = [{ from: 'root', to: 'a' }, { from: 'root', to: 'b' }, { from: 'a', to: 'a1' }]
    const pos = layoutGraph(nodes, es, 'TB', 'center')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.a.y).toBe(by.b.y) // 同层顶部对齐
    expect(by.a1.y).toBeGreaterThanOrEqual(by.a.y + Math.max(by.a.h, by.b.h) + 69.5)
  })

  it('父居中：浅层叶子与深层结点同层（不被叶子拉齐）', () => {
    // root -> a -> a1；root -> b（b 是浅层叶子，不应被拉到 a1 的深度）
    const nodes = [
      { id: 'root', w: 230, h: 100 },
      { id: 'a', w: 230, h: 60 },
      { id: 'b', w: 230, h: 120 },
      { id: 'a1', w: 230, h: 80 },
    ]
    const es = [{ from: 'root', to: 'a' }, { from: 'root', to: 'b' }, { from: 'a', to: 'a1' }]
    const pos = layoutGraph(nodes, es, 'TB', 'center')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.a.y).toBe(by.b.y) // 深度 1 同层
    expect(by.a1.y).toBeGreaterThan(by.a.y) // 深度 2 在下一层
  })

  it('父居中布局遇到非法环不死循环', () => {
    const pos = layoutGraph(
      [{ id: 'a', w: 200, h: 60 }, { id: 'b', w: 200, h: 60 }],
      [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }],
      'TB',
      'center',
    )
    expect(pos).toHaveLength(2)
  })

  it('父居中（LR）：同一深度左侧对齐', () => {
    const nodes = [
      { id: 'root', w: 230, h: 60 },
      { id: 'a', w: 230, h: 60 },
      { id: 'b', w: 300, h: 60 },
    ]
    const es = [{ from: 'root', to: 'a' }, { from: 'root', to: 'b' }]
    const pos = layoutGraph(nodes, es, 'LR', 'center')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.a.x).toBe(by.b.x)
  })
})

describe('Mind map 布局（存在横向子结点时启用）', () => {
  const S = (id: string) => ({ id, w: 280, h: 80 })
  it('TB：左横子与父同一行、在父左缘；右横子与父同一行、在父右缘；下方子在下一层', () => {
    const items = ['root', 'left', 'right', 'down'].map(S)
    const edges = [
      { from: 'root', to: 'left', side: 'left' as const },
      { from: 'root', to: 'right', side: 'right' as const },
      { from: 'root', to: 'down' },
    ]
    const by = Object.fromEntries(layoutGraph(items, edges, 'TB').map((p) => [p.id, p]))
    expect(by.left.y).toBe(by.root.y)                     // 同一行
    expect(by.left.x + by.left.w).toBeLessThanOrEqual(by.root.x) // 紧贴左缘
    expect(by.right.y).toBe(by.root.y)
    expect(by.right.x).toBeGreaterThanOrEqual(by.root.x + by.root.w)
    expect(by.down.y).toBeGreaterThanOrEqual(by.root.y + by.root.h) // 下方子往下
    expect(by.down.x + by.down.w / 2).toBeCloseTo(by.root.x + by.root.w / 2, 0) // 父居中于下方子
  })

  it('TB：横向子自己的后代往下长（它是子树根）', () => {
    const items = ['root', 'left', 'grand'].map(S)
    const edges = [{ from: 'root', to: 'left', side: 'left' as const }, { from: 'left', to: 'grand' }]
    const by = Object.fromEntries(layoutGraph(items, edges, 'TB').map((p) => [p.id, p]))
    expect(by.left.y).toBe(by.root.y)
    expect(by.grand.y).toBeGreaterThanOrEqual(by.left.y + by.left.h)
    expect(by.grand.x + by.grand.w / 2).toBeCloseTo(by.left.x + by.left.w / 2, 0)
  })

  it('TB：同侧多个横向子沿 rank 轴堆叠，不重叠', () => {
    const items = ['root', 'r1', 'r2'].map(S)
    const edges = [{ from: 'root', to: 'r1', side: 'right' as const }, { from: 'root', to: 'r2', side: 'right' as const }]
    const by = Object.fromEntries(layoutGraph(items, edges, 'TB').map((p) => [p.id, p]))
    expect(by.r1.x).toBe(by.r2.x) // 同列（都紧贴父右缘）
    const [top, bottom] = by.r1.y < by.r2.y ? [by.r1, by.r2] : [by.r2, by.r1]
    expect(bottom.y).toBeGreaterThanOrEqual(top.y + top.h)
  })

  it('TB：三类并存——左横、右横、下方互不重叠', () => {
    const items = ['root', 'left', 'right', 'down'].map(S)
    const edges = [
      { from: 'root', to: 'left', side: 'left' as const },
      { from: 'root', to: 'right', side: 'right' as const },
      { from: 'root', to: 'down' },
    ]
    const pos = layoutGraph(items, edges, 'TB')
    const overlap = (a: typeof pos[0], b: typeof pos[0]) =>
      Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y)
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) expect(overlap(pos[i], pos[j])).toBe(false)
  })

  it('LR：左横子在父上方（同列），右横子在父下方（同列）', () => {
    const items = ['root', 'left', 'right'].map(S)
    const edges = [{ from: 'root', to: 'left', side: 'left' as const }, { from: 'root', to: 'right', side: 'right' as const }]
    const by = Object.fromEntries(layoutGraph(items, edges, 'LR').map((p) => [p.id, p]))
    expect(by.left.x).toBe(by.root.x)
    expect(by.left.y + by.left.h).toBeLessThanOrEqual(by.root.y)
    expect(by.right.x).toBe(by.root.x)
    expect(by.right.y).toBeGreaterThanOrEqual(by.root.y + by.root.h)
  })

  it('无横向边时不进入本布局（零回归）；坐标归一正象限', () => {
    const items = ['root', 'a', 'b'].map(S)
    const edges = [{ from: 'root', to: 'a' }, { from: 'root', to: 'b' }]
    const by = Object.fromEntries(layoutGraph(items, edges, 'TB').map((p) => [p.id, p]))
    expect(by.a.y).toBeGreaterThanOrEqual(by.root.y + by.root.h) // 普通布局：子在下
    const pos = layoutGraph(['root', 'left'].map(S), [{ from: 'root', to: 'left', side: 'left' as const }], 'TB')
    expect(pos.every((p) => p.x >= 0 && p.y >= 0)).toBe(true)
  })

  it('TB：同侧多个横向分叉纵向排布；第二个横向分叉自己的横向子结点与它同行（不掉回第一行）', () => {
    const items = ['p', 'a', 'b', 'c'].map(S)
    const edges = [
      { from: 'p', to: 'a', side: 'right' as const },
      { from: 'p', to: 'b', side: 'right' as const },
      { from: 'b', to: 'c', side: 'right' as const },
    ]
    const by = Object.fromEntries(layoutGraph(items, edges, 'TB').map((p) => [p.id, p]))
    expect(by.a.x).toBe(by.b.x) // 同一列
    expect(by.b.y).toBeGreaterThan(by.a.y) // 纵向排布
    expect(by.c.y).toBe(by.b.y) // 横向孙与第二个横向子同行
    expect(by.c.x).toBeGreaterThan(by.b.x + by.b.w)
  })

  it('TB：同侧多个横向分叉纵向堆叠，下方子树被推到整列之下（不压住下方子结点）', () => {
    const items = ['root', 'a', 'down', 'r1', 'r2'].map(S)
    const edges = [
      { from: 'root', to: 'a' },
      { from: 'a', to: 'down' },
      { from: 'a', to: 'r1', side: 'right' as const },
      { from: 'a', to: 'r2', side: 'right' as const },
    ]
    const pos = layoutGraph(items, edges, 'TB')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.r1.x).toBe(by.r2.x) // 同一列
    expect(by.r2.y).toBeGreaterThanOrEqual(by.r1.y + by.r1.h) // 纵向堆叠不重叠
    expect(by.down.y).toBeGreaterThanOrEqual(by.r2.y + by.r2.h) // 下方子树在整列之下
    const overlap = (p: typeof pos[0], q: typeof pos[0]) =>
      Math.min(p.x + p.w, q.x + q.w) > Math.max(p.x, q.x) && Math.min(p.y + p.h, q.y + q.h) > Math.max(p.y, q.y)
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) expect(overlap(pos[i], pos[j])).toBe(false)
  })

  it('横向子结点避开父结点的下方子树占地（多个下方子比父卡宽时不被撞）', () => {
    // 复现审查发现：P 有下方子 D1/D2（宽于自身）和右横子 R（R 有下方子 C）
    const items = ['P', 'D1', 'D2', 'R', 'C'].map(S)
    const edges = [
      { from: 'P', to: 'D1' },
      { from: 'P', to: 'D2' },
      { from: 'P', to: 'R', side: 'right' as const },
      { from: 'R', to: 'C' },
    ]
    for (const dir of ['TB', 'LR'] as const) {
      const pos = layoutGraph(items, edges, dir)
      const overlap = (p: typeof pos[0], q: typeof pos[0]) =>
        Math.min(p.x + p.w, q.x + q.w) > Math.max(p.x, q.x) && Math.min(p.y + p.h, q.y + q.h) > Math.max(p.y, q.y)
      for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) expect(overlap(pos[i], pos[j])).toBe(false)
    }
  })

  it('横向兄弟堆叠按前一个横子（含其嵌套横向子）的实际高度让位', () => {
    const items = [
      { id: 'P', w: 280, h: 80 },
      { id: 'R1', w: 280, h: 54 },
      { id: 'R2', w: 280, h: 54 },
      { id: 'X', w: 280, h: 129 },
    ]
    const edges = [
      { from: 'P', to: 'R1', side: 'right' as const },
      { from: 'P', to: 'R2', side: 'right' as const },
      { from: 'R1', to: 'X', side: 'right' as const },
    ]
    const pos = layoutGraph(items, edges, 'TB')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.R2.x).toBe(by.R1.x)
    expect(by.R2.y).toBeGreaterThanOrEqual(by.X.y + by.X.h) // R2 让开 R1 的横向子 X
  })

  it('横向子树占地计入兄弟排布：右横孙不会压到相邻分支的同一层卡片上', () => {
    // 复现 真实文件：a 有右横子 s，s 又有右横子 s2；b 是 a 的同层兄弟分支。
    // 修复前 span 只算「下方」子树，兄弟排布不给横向分支留空间 → s2 压在 b 上。
    const items = ['root', 'a', 'a1', 'a2', 's', 's2', 'b', 'b1'].map((id) => ({ id, w: 280, h: 80 }))
    const edges = [
      { from: 'root', to: 'a' }, { from: 'root', to: 'b' },
      { from: 'a', to: 'a1' }, { from: 'a', to: 'a2' },
      { from: 'a', to: 's', side: 'right' as const },
      { from: 's', to: 's2', side: 'right' as const },
      { from: 'b', to: 'b1' },
    ]
    const pos = layoutGraph(items, edges, 'TB')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    const overlap = (p: typeof pos[0], q: typeof pos[0]) =>
      Math.min(p.x + p.w, q.x + q.w) > Math.max(p.x, q.x) && Math.min(p.y + p.h, q.y + q.h) > Math.max(p.y, q.y)
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) expect(overlap(pos[i], pos[j])).toBe(false)
    expect(by.b.x).toBeGreaterThanOrEqual(by.s2.x + by.s2.w) // b 让出 s2 的横向占地
  })
  it('只有一条向下分叉：子卡与父卡中心对齐（横向子树造成的非对称占地不推偏，线条保持垂直/水平）', () => {
    // 复现 真实文件 L2-d→L3-d：L3-d 只有一个右横子 L4-e，占地偏右，旧逻辑按占地居中把 L3-d 推偏
    const items = [
      { id: 'p', w: 280, h: 80 },
      { id: 'c', w: 280, h: 80 },
      { id: 'r', w: 320, h: 80 },
    ]
    const edges = [
      { from: 'p', to: 'c' },
      { from: 'c', to: 'r', side: 'right' as const },
    ]
    const tb = Object.fromEntries(layoutGraph(items, edges, 'TB').map((p) => [p.id, p]))
    expect(tb.c.x + tb.c.w / 2).toBeCloseTo(tb.p.x + tb.p.w / 2, 0) // TB：竖直对齐
    expect(tb.r.y).toBe(tb.c.y)

    const lr = Object.fromEntries(layoutGraph(items, edges, 'LR').map((p) => [p.id, p]))
    expect(lr.c.y + lr.c.h / 2).toBeCloseTo(lr.p.y + lr.p.h / 2, 0) // LR：水平对齐
  })

  it('单链分支带横向子树时，仍给相邻兄弟留足空间（不重叠）', () => {
    const items = [
      { id: 'root', w: 280, h: 80 },
      { id: 'a', w: 280, h: 80 },
      { id: 'c', w: 280, h: 80 },
      { id: 'r', w: 320, h: 80 },
      { id: 'b', w: 280, h: 80 },
    ]
    const edges = [
      { from: 'root', to: 'a' }, { from: 'root', to: 'b' },
      { from: 'a', to: 'c' },
      { from: 'c', to: 'r', side: 'right' as const },
    ]
    const pos = layoutGraph(items, edges, 'TB')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    const overlap = (p: typeof pos[0], q: typeof pos[0]) =>
      Math.min(p.x + p.w, q.x + q.w) > Math.max(p.x, q.x) && Math.min(p.y + p.h, q.y + q.h) > Math.max(p.y, q.y)
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) expect(overlap(pos[i], pos[j])).toBe(false)
    expect(by.b.x).toBeGreaterThanOrEqual(by.r.x + by.r.w)
    expect(by.c.x + by.c.w / 2).toBeCloseTo(by.a.x + by.a.w / 2, 0)
  })
})

describe('横向分叉线文字 → 间距随文字自适应', () => {
  const S = (id: string) => ({ id, w: 280, h: 80 })
  it('TB：右横边带 label 时间距按文字宽度留足（大于默认 GAP）', () => {
    const items = ['root', 'side'].map(S)
    const gapOf = (label?: string) => {
      const edges = [{ from: 'root', to: 'side', side: 'right' as const, label }]
      const by = Object.fromEntries(layoutGraph(items, edges, 'TB').map((p) => [p.id, p]))
      return by.side.x - (by.root.x + by.root.w)
    }
    const base = gapOf()
    const long = gapOf('一段非常非常长的分叉说明文字')
    expect(long).toBeGreaterThan(base)
  })

  it('TB：无 label 时保持默认间距（零回归）', () => {
    const items = ['root', 'side'].map(S)
    const by = Object.fromEntries(
      layoutGraph(items, [{ from: 'root', to: 'side', side: 'right' as const }], 'TB').map((p) => [p.id, p]),
    )
    expect(by.side.x - (by.root.x + by.root.w)).toBe(48)
  })
})

describe('estimateSize 忽略横向标记', () => {
  it('只带 〔左侧〕 的空白子卡仍是空白卡尺寸（108 高）', () => {
    expect(estimateSize({ text: '\u00A0 〔左侧〕', contLines: [] })).toEqual({ w: 280, h: 108 })
    expect(estimateSize({ text: '\u00A0 〔右侧〕', contLines: [] })).toEqual({ w: 280, h: 108 })
  })
})

describe('estimateSize 的字符计数与远端一致（不剥 🔴/🔵 装饰）', () => {
  it('带 🔵 的 12 字 + 2 续行仍估 320 宽（剥掉 🔵 会掉到 280）', () => {
    expect(estimateSize({ text: '事件的**记录** 〔居中〕 🔵', contLines: [1, 2] }).w).toBe(320)
  })
})

describe('estimateSize 图片结点', () => {
  it('主行是图片引用且无续行 → 320×240 起估', () => {
    expect(estimateSize({ text: '![](attachments/a.png)', contLines: [] })).toEqual({ w: 320, h: 240 })
  })
})

describe('estimateSize 图片结点（带标记）', () => {
  it('行尾标记不影响图片识别：仍按 320×240 起估', () => {
    expect(estimateSize({ text: '![](attachments/a.png) 〔文在上〕', contLines: [] })).toEqual({ w: 320, h: 240 })
    expect(estimateSize({ text: '![](attachments/a.png) ✦', contLines: [] })).toEqual({ w: 320, h: 240 })
  })
})

describe('汇聚结点布局（多入边 → 下一层居中）', () => {
  const S = (id: string) => ({ id, w: 280, h: 80 })
  const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
    Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y)

  it('TB：汇聚结点在来源下一层、水平居中于选中来源的中间位置，互不重叠', () => {
    const items = ['root', 'A', 'B', 'C', 'N'].map(S)
    const edges = [
      { from: 'root', to: 'A' }, { from: 'root', to: 'B' }, { from: 'root', to: 'C' },
      { from: 'A', to: 'N' }, { from: 'B', to: 'N' },
    ]
    const pos = layoutGraph(items, edges, 'TB', 'center')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.N.y).toBeGreaterThanOrEqual(by.A.y + by.A.h) // 下一层
    expect(by.N.y).toBe(by.A.y + by.A.h + 70) // 与下一层的层间距一致
    expect(by.A.y).toBe(by.B.y) // 来源同级同行
    const mid = ((by.A.x + by.A.w / 2) + (by.B.x + by.B.w / 2)) / 2
    expect(by.N.x + by.N.w / 2).toBeCloseTo(mid, 0) // 选中两者中间
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) expect(overlap(pos[i], pos[j])).toBe(false)
  })

  it('来源各自有子结点时，汇聚卡也不与它们重叠', () => {
    const items = ['root', 'A', 'B', 'a1', 'b1', 'N'].map(S)
    const edges = [
      { from: 'root', to: 'A' }, { from: 'root', to: 'B' },
      { from: 'A', to: 'a1' }, { from: 'B', to: 'b1' },
      { from: 'A', to: 'N' }, { from: 'B', to: 'N' },
    ]
    const pos = layoutGraph(items, edges, 'TB', 'center')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.N.y).toBeGreaterThanOrEqual(by.A.y + by.A.h)
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) expect(overlap(pos[i], pos[j])).toBe(false)
  })

  it('LR：汇聚卡在来源右侧一列、垂直居中', () => {
    const items = ['root', 'A', 'B', 'N'].map(S)
    const edges = [
      { from: 'root', to: 'A' }, { from: 'root', to: 'B' },
      { from: 'A', to: 'N' }, { from: 'B', to: 'N' },
    ]
    const pos = layoutGraph(items, edges, 'LR', 'center')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.N.x).toBeGreaterThanOrEqual(by.A.x + by.A.w)
    const mid = ((by.A.y + by.A.h / 2) + (by.B.y + by.B.h / 2)) / 2
    expect(by.N.y + by.N.h / 2).toBeCloseTo(mid, 0)
  })
})

describe('汇聚结点不改变同层兄弟的左右顺序', () => {
  const S = (id: string, w = 280) => ({ id, w, h: 80 })
  const order = (pos: ReturnType<typeof layoutGraph>, ids: string[]) =>
    ids.map((id) => pos.find((p) => p.id === id)!.x)

  it('带子树的兄弟汇聚后，本层顺序仍按文档顺序 A → B → C', () => {
    const items = ['P', 'A', 'B', 'C', 'a1', 'b1', 'b2', 'c1', 'N'].map((id) => S(id))
    const edges = [
      { from: 'P', to: 'A' }, { from: 'P', to: 'B' }, { from: 'P', to: 'C' },
      { from: 'A', to: 'a1' }, { from: 'B', to: 'b1' }, { from: 'B', to: 'b2' }, { from: 'C', to: 'c1' },
      { from: 'A', to: 'N', converge: true }, { from: 'C', to: 'N', converge: true },
    ]
    const pos = layoutGraph(items, edges, 'TB', 'center')
    const xs = order(pos, ['A', 'B', 'C'])
    expect(xs[0]).toBeLessThan(xs[1])
    expect(xs[1]).toBeLessThan(xs[2])
    const n = pos.find((p) => p.id === 'N')!
    const a = pos.find((p) => p.id === 'A')!
    expect(n.y).toBeGreaterThanOrEqual(a.y + a.h) // 汇聚卡在下一层
  })

  it('4 个兄弟汇聚中间两个：A,B,C,D 顺序不变，汇聚卡居中于 B、C 之间', () => {
    const items = ['P', 'A', 'B', 'C', 'D', 'N'].map((id) => S(id))
    const edges = [
      { from: 'P', to: 'A' }, { from: 'P', to: 'B' }, { from: 'P', to: 'C' }, { from: 'P', to: 'D' },
      { from: 'B', to: 'N', converge: true }, { from: 'C', to: 'N', converge: true },
    ]
    const pos = layoutGraph(items, edges, 'TB', 'center')
    const xs = order(pos, ['A', 'B', 'C', 'D'])
    expect(xs[0]).toBeLessThan(xs[1])
    expect(xs[1]).toBeLessThan(xs[2])
    expect(xs[2]).toBeLessThan(xs[3])
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    const mid = ((by.B.x + by.B.w / 2) + (by.C.x + by.C.w / 2)) / 2
    expect(by.N.x + by.N.w / 2).toBeCloseTo(mid, 0)
  })
})

describe('汇聚与横向展开（〔左侧〕/〔右侧〕）共存', () => {
  const S = (id: string) => ({ id, w: 280, h: 80 })

  it('同一棵树有汇聚结点时，右侧展开的子卡仍与父卡同行在右侧；汇聚卡仍在下层居中', () => {
    const items = ['root', 'A', 'B', 'N', 'A1', 'S'].map(S)
    const edges = [
      { from: 'root', to: 'A' }, { from: 'root', to: 'B' },
      { from: 'A', to: 'A1' },
      { from: 'A', to: 'S', side: 'right' as const },
      { from: 'A', to: 'N', converge: true }, { from: 'B', to: 'N', converge: true },
    ]
    const pos = layoutGraph(items, edges, 'TB', 'center')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(by.S.y).toBeCloseTo(by.A.y, 0) // 同行
    expect(by.S.x).toBeGreaterThanOrEqual(by.A.x + by.A.w) // 紧贴右侧
    expect(by.N.y).toBeGreaterThanOrEqual(by.A.y + by.A.h) // 汇聚卡在下一层
  })
})

describe('横向子结点纵列以父卡为中心', () => {
  const S = (id: string, h = 80) => ({ id, w: 280, h })

  it('右侧展开 3 个子结点纵向排列：父卡中心与中间子卡对齐，整列上下对称', () => {
    const items = ['p', 'r1', 'r2', 'r3'].map((id) => S(id))
    const edges = [
      { from: 'p', to: 'r1', side: 'right' as const },
      { from: 'p', to: 'r2', side: 'right' as const },
      { from: 'p', to: 'r3', side: 'right' as const },
    ]
    const pos = layoutGraph(items, edges, 'TB', 'center')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    const parentMid = by.p.y + by.p.h / 2
    // 纵向顺序
    expect(by.r1.y).toBeLessThan(by.r2.y)
    expect(by.r2.y).toBeLessThan(by.r3.y)
    // 父卡位于整列中间：整列上下沿关于父卡中心对称，中间子卡中心与父卡中心对齐
    expect((by.r1.y + (by.r3.y + by.r3.h)) / 2).toBeCloseTo(parentMid, 0)
    expect(by.r2.y + by.r2.h / 2).toBeCloseTo(parentMid, 0)
    // 子卡之间不重叠
    expect(by.r2.y).toBeGreaterThanOrEqual(by.r1.y + by.r1.h)
    expect(by.r3.y).toBeGreaterThanOrEqual(by.r2.y + by.r2.h)
  })

  it('左侧展开 2 个子结点：父卡中心落在两个子卡之间的正中', () => {
    const items = ['p', 'l1', 'l2'].map((id) => S(id))
    const edges = [
      { from: 'p', to: 'l1', side: 'left' as const },
      { from: 'p', to: 'l2', side: 'left' as const },
    ]
    const pos = layoutGraph(items, edges, 'TB', 'center')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    const parentMid = by.p.y + by.p.h / 2
    expect((by.l1.y + by.l1.h / 2 + by.l2.y + by.l2.h / 2) / 2).toBeCloseTo(parentMid, 0)
    expect(by.l1.x + by.l1.w).toBeLessThanOrEqual(by.p.x)
  })
})

describe('统一分叉名统一占位', () => {
  const S = (id: string) => ({ id, w: 280, h: 80 })
  it('TB：gapLabel（统一分叉名）让横向分叉间距按文字宽度留足', () => {
    const items = ['root', 'side'].map(S)
    const gapOf = (gapLabel?: string) => {
      const edges = [{ from: 'root', to: 'side', side: 'right' as const, gapLabel }]
      const by = Object.fromEntries(layoutGraph(items, edges, 'TB', 'center').map((p) => [p.id, p]))
      return by.side.x - (by.root.x + by.root.w)
    }
    expect(gapOf()).toBe(48)
    expect(gapOf('一段非常非常长的统一分叉名')).toBeGreaterThan(48)
  })
})

describe('汇聚居中：中间来源已有子结点时仍居中', () => {
  const S = (id: string) => ({ id, w: 280, h: 80 })
  const center = (p: { x: number; w: number }) => p.x + p.w / 2

  it('奇数 3 个来源，中间来源有子结点：汇聚卡与中间来源中心对齐（不偏到其子卡队列末尾）', () => {
    const items = ['P', 'A', 'B', 'C', 'b1', 'N'].map(S)
    const edges = [
      { from: 'P', to: 'A' }, { from: 'P', to: 'B' }, { from: 'P', to: 'C' },
      { from: 'B', to: 'b1' },
      { from: 'A', to: 'N', converge: true }, { from: 'B', to: 'N', converge: true }, { from: 'C', to: 'N', converge: true },
    ]
    const pos = layoutGraph(items, edges, 'TB', 'center')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(center(by.N)).toBeCloseTo(center(by.B), 0)
    expect(center(by.N)).toBeCloseTo((center(by.A) + center(by.C)) / 2, 0)
    expect(by.N.y).toBeGreaterThanOrEqual(by.A.y + by.A.h)
    expect(by.N.x + by.N.w <= by.b1.x || by.b1.x + by.b1.w <= by.N.x).toBe(true) // 不与 b1 重叠
  })

  it('非相邻偶数来源 A,C（中间 B 有两个子卡）：汇聚卡仍居中于 A、C 之间', () => {
    const items = ['P', 'A', 'B', 'C', 'b1', 'b2', 'N'].map(S)
    const edges = [
      { from: 'P', to: 'A' }, { from: 'P', to: 'B' }, { from: 'P', to: 'C' },
      { from: 'B', to: 'b1' }, { from: 'B', to: 'b2' },
      { from: 'A', to: 'N', converge: true }, { from: 'C', to: 'N', converge: true },
    ]
    const pos = layoutGraph(items, edges, 'TB', 'center')
    const by = Object.fromEntries(pos.map((p) => [p.id, p]))
    expect(center(by.N)).toBeCloseTo((center(by.A) + center(by.C)) / 2, 0)
    const overlap = (p: typeof pos[0], q: typeof pos[0]) =>
      Math.min(p.x + p.w, q.x + q.w) > Math.max(p.x, q.x) && Math.min(p.y + p.h, q.y + q.h) > Math.max(p.y, q.y)
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) expect(overlap(pos[i], pos[j])).toBe(false)
  })

  it('LR：多横向子结点居中后所有坐标仍 >= 0（不因负偏移被画布裁掉）且互不重叠', () => {
    const items = ['P', 'l1', 'l2', 'r1', 'r2', 'r3'].map(S)
    const edges = [
      { from: 'P', to: 'l1', side: 'left' as const }, { from: 'P', to: 'l2', side: 'left' as const },
      { from: 'P', to: 'r1', side: 'right' as const }, { from: 'P', to: 'r2', side: 'right' as const }, { from: 'P', to: 'r3', side: 'right' as const },
    ]
    const pos = layoutGraph(items, edges, 'LR', 'center')
    for (const p of pos) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.y).toBeGreaterThanOrEqual(0) }
    const overlap = (p: typeof pos[0], q: typeof pos[0]) =>
      Math.min(p.x + p.w, q.x + q.w) > Math.max(p.x, q.x) && Math.min(p.y + p.h, q.y + q.h) > Math.max(p.y, q.y)
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) expect(overlap(pos[i], pos[j])).toBe(false)
  })
})
