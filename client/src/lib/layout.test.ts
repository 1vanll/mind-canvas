import { describe, it, expect } from 'vitest'
import { layoutGraph } from './layout'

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
})
