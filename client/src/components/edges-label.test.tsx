// @vitest-environment jsdom
// 关系标签统一橘黄色（分类讨论色）
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import Edges from './Edges'

const positions = {
  a: { id: 'a', x: 0, y: 0, w: 280, h: 60 },
  b: { id: 'b', x: 0, y: 200, w: 280, h: 60 },
}

describe('Edges 关系标签', () => {
  it('所有标签统一橘黄色描边和文字', () => {
    const { container } = render(
      <Edges
        positions={positions}
        edges={[
          { from: 'a', to: 'b', label: '分类讨论', labelFrom: 'a' },
        ]}
        dir="TB"
      />,
    )
    const rect = container.querySelector('.edge-label-badge rect')!
    const text = container.querySelector('.edge-label-badge text')!
    expect(rect.getAttribute('stroke')).toBe('#c28f4a')
    expect(text.getAttribute('fill')).toBe('#c28f4a')
  })
})

describe('Edges 向上分叉徽标（^）', () => {
  const positions3 = {
    a: { id: 'a', x: 0, y: 0, w: 280, h: 60 },
    b: { id: 'b', x: 0, y: 200, w: 280, h: 60 },
    c: { id: 'c', x: 320, y: 200, w: 280, h: 60 },
  }
  const edges = [
    { from: 'a', to: 'b', labelFrom: 'a' },
    { from: 'a', to: 'c', labelFrom: 'a' },
  ]

  it('只给 hover 父结点的出边渲染 ^；单击回调 (from,to,anchor)', () => {
    const onUpFork = vi.fn()
    const { container } = render(
      <Edges positions={positions3} edges={edges} dir="TB" upForkFrom="a" onUpFork={onUpFork} />,
    )
    const badges = container.querySelectorAll('.edge-upfork-badge')
    expect(badges).toHaveLength(2)
    ;(badges[0] as Element).dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onUpFork).toHaveBeenCalledTimes(1)
    expect(onUpFork.mock.calls[0][0]).toBe('a')
    expect(onUpFork.mock.calls[0][1]).toBe('b')
  })

  it('upForkFrom 不匹配的边不渲染 ^', () => {
    const { container } = render(
      <Edges positions={positions3} edges={edges} dir="TB" upForkFrom="b" onUpFork={() => {}} />,
    )
    expect(container.querySelectorAll('.edge-upfork-badge')).toHaveLength(0)
  })

  it('同一条边同时有 ↓ 标签与 ^：两者位置错开（不被整块盖住）', () => {
    const { container } = render(
      <Edges
        positions={positions3}
        edges={[{ from: 'a', to: 'b', label: '分类讨论', labelFrom: 'a' }]}
        dir="TB"
        upForkFrom="a"
        onUpFork={() => {}}
      />,
    )
    const upT = container.querySelector('.edge-upfork-badge')!.getAttribute('transform')
    const labelT = container.querySelector('.edge-label-badge')!.getAttribute('transform')
    expect(upT).toBeTruthy()
    expect(labelT).toBeTruthy()
    expect(upT).not.toBe(labelT)
  })

  it('双击 ^ 不触发改标签', () => {
    const onEditLabel = vi.fn()
    const onUpFork = vi.fn()
    const { container } = render(
      <Edges positions={positions3} edges={edges} dir="TB" upForkFrom="a" onUpFork={onUpFork} onEditLabel={onEditLabel} />,
    )
    const badge = container.querySelector('.edge-upfork-badge')!
    badge.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(onEditLabel).not.toHaveBeenCalled()
  })
})

describe('Edges 端点锚定：仅 side=left 走侧缘，普通边一律 底→顶', () => {
  // 回归：曾按「子中心在父左侧」猜侧边——任何分支布局里左边那个子都满足，
  // 导致 真实文件 文件的根→左子连线从根底弯向侧边（视觉像挂在侧边）。
  const pos = {
    root: { id: 'root', x: 400, y: 0, w: 280, h: 80 },
    leftKid: { id: 'leftKid', x: 0, y: 200, w: 280, h: 80 },   // 中心 140 < 根中心 540
    rightKid: { id: 'rightKid', x: 800, y: 200, w: 280, h: 80 },
  }
  const firstPath = (c: HTMLElement) => c.querySelector('path.edge-hit')!.getAttribute('d')!

  it('默认布局：子在父左侧仍是 底→顶 垂直边（起点=根底中心，终点=子顶中心）', () => {
    const { container } = render(
      <Edges positions={pos} edges={[{ from: 'root', to: 'leftKid', labelFrom: 'root' }]} dir="TB" />,
    )
    expect(firstPath(container)).toBe('M540,80 C540,140 140,140 140,200')
  })

  it('side=left（〔左侧〕标记）单分支：保持水平，从父左缘直线连到子右缘', () => {
    const { container } = render(
      <Edges positions={pos} edges={[{ from: 'root', to: 'leftKid', side: 'left', labelFrom: 'root' }]} dir="TB" />,
    )
    // 无竖直重叠时退回子卡中线 y=240：两端同一 y，连线水平
    expect(firstPath(container)).toBe('M400,240 L280,240')
  })

  it('LR 默认：子在父上方仍是 右→左 水平边', () => {
    const { container } = render(
      <Edges positions={pos} edges={[{ from: 'root', to: 'leftKid', labelFrom: 'root' }]} dir="LR" />,
    )
    // 起点 (680,40) 父右缘中点 → 终点 (0,240) 子左缘中点
    expect(firstPath(container)).toBe('M680,40 C340,40 340,240 0,240')
  })

  it('↓ 标签徽章落在曲线中点', () => {
    const { container } = render(
      <Edges positions={pos} edges={[{ from: 'root', to: 'leftKid', label: '进一步', labelFrom: 'root' }]} dir="TB" />,
    )
    const t = container.querySelector('.edge-label-badge')!.getAttribute('transform')!
    // 垂直边 t=0.5：x 恰为两端中点
    expect(t).toContain('340,')
  })
})

describe('Edges 右侧横边（side=right）', () => {
  const pos = {
    root: { id: 'root', x: 400, y: 100, w: 280, h: 80 },
    rightKid: { id: 'rightKid', x: 728, y: 100, w: 280, h: 80 }, // 与父同行，紧贴右缘
    rightKid2: { id: 'rightKid2', x: 728, y: 220, w: 280, h: 80 },
  }
  it('TB：单分支从父右缘中点直线进入子左缘中点', () => {
    const { container } = render(
      <Edges positions={pos} edges={[{ from: 'root', to: 'rightKid', side: 'right', labelFrom: 'root' }]} dir="TB" />,
    )
    // 起点 (680,140) 父右缘 → 终点 (728,140) 子左缘：单分支直线
    expect(container.querySelector('path.edge-hit')!.getAttribute('d')).toBe('M680,140 L728,140')
  })

  it('同侧多个横向子：仍用曲线（贝塞尔）', () => {
    const { container } = render(
      <Edges
        positions={pos}
        edges={[
          { from: 'root', to: 'rightKid', side: 'right', labelFrom: 'root' },
          { from: 'root', to: 'rightKid2', side: 'right', labelFrom: 'root' },
        ]}
        dir="TB"
      />,
    )
    const ds = [...container.querySelectorAll('path.edge-hit')].map((p) => p.getAttribute('d')!)
    expect(ds).toHaveLength(2)
    for (const d of ds) expect(d).toContain(' C')
  })

  it('同侧多个横向子：从父卡右缘中点成扇形发散（同一起点，分别到达各子左缘中点）', () => {
    const { container } = render(
      <Edges
        positions={pos}
        edges={[
          { from: 'root', to: 'rightKid', side: 'right', labelFrom: 'root' },
          { from: 'root', to: 'rightKid2', side: 'right', labelFrom: 'root' },
        ]}
        dir="TB"
      />,
    )
    const ds = [...container.querySelectorAll('path.edge-hit')].map((p) => p.getAttribute('d')!)
    // 父卡右缘中点 (680,140)；两子左缘中点分别为 (728,140) / (728,260)
    expect(ds[0].startsWith('M680,140 C')).toBe(true)
    expect(ds[1].startsWith('M680,140 C')).toBe(true)
    expect(ds[0].endsWith(' 728,140')).toBe(true)
    expect(ds[1].endsWith(' 728,260')).toBe(true)
  })
})

describe('Edges 横向分叉线：保持水平 + 颜色 + 文字在线上方', () => {
  const pos = {
    root: { id: 'root', x: 400, y: 100, w: 280, h: 252 }, // 高卡
    kid: { id: 'kid', x: 728, y: 100, w: 280, h: 108 },   // 矮卡，与父同行
  }
  it('父子高度不同：连线两端 y 相同（保持水平）', () => {
    const { container } = render(
      <Edges positions={pos} edges={[{ from: 'root', to: 'kid', side: 'right', labelFrom: 'root' }]} dir="TB" />,
    )
    const d = container.querySelector('path.edge-hit')!.getAttribute('d')!
    const m = /^M([\d.]+),([\d.]+) L([\d.]+),([\d.]+)$/.exec(d)!
    expect(m).toBeTruthy()
    expect(m[2]).toBe(m[4]) // y1 === y2
  })

  it('带 color 的边：描边用对应颜色，箭头 marker 也换色', () => {
    const { container } = render(
      <Edges positions={pos} edges={[{ from: 'root', to: 'kid', side: 'right', color: 'blue', labelFrom: 'root' }]} dir="TB" />,
    )
    const p = container.querySelector('g > path')!
    expect(p.getAttribute('stroke')).toBe('#3498db')
    expect(p.getAttribute('marker-end')).toBe('url(#arr-blue)')
  })

  it('横向边有 label：文字渲染在线条上方（edge-label-text），不占线中徽章', () => {
    const { container } = render(
      <Edges positions={pos} edges={[{ from: 'root', to: 'kid', side: 'right', label: '分类讨论', labelFrom: 'root' }]} dir="TB" />,
    )
    const txt = container.querySelector('text.edge-label-text')!
    expect(txt.textContent).toBe('分类讨论')
    const d = container.querySelector('path.edge-hit')!.getAttribute('d')!
    const y = Number(/^M[\d.]+,([\d.]+)/.exec(d)![1])
    expect(Number(txt.getAttribute('y'))).toBeLessThan(y) // 在线上方
    expect(container.querySelector('.edge-label-badge')).toBeNull()
  })
})

describe('Edges 向下分叉线避让横向子结点', () => {
  // 复现 真实文件：a 的向下子 c 在右侧远处，中间挡着 a 的右侧横子 s
  const pos = {
    a: { id: 'a', x: 964, y: 549, w: 280, h: 105 }, // 底 y=654，中心 x=1104
    s: { id: 's', x: 1292, y: 549, w: 360, h: 231 }, // 右侧横子，挡住 x 1292..1652 / y 549..780
    c: { id: 'c', x: 1740, y: 871, w: 280, h: 105 }, // 向下子，顶 y=871，中心 x=1880
  }
  const pathD = (container: HTMLElement) => container.querySelector('path.edge-hit')!.getAttribute('d')!
  // 采样三次贝塞尔，看是否落在 s 卡片内
  const hitsSide = (d: string) => {
    const m = /^M([\d.]+),([\d.]+) C([\d.]+),([\d.]+) ([\d.]+),([\d.]+) ([\d.]+),([\d.]+)$/.exec(d)!
    if (!m) return true
    const [x1, y1, c1x, c1y, c2x, c2y, x2, y2] = m.slice(1).map(Number)
    for (let i = 1; i < 40; i++) {
      const t = i / 40, mt = 1 - t
      const x = mt ** 3 * x1 + 3 * mt ** 2 * t * c1x + 3 * mt * t ** 2 * c2x + t ** 3 * x2
      const y = mt ** 3 * y1 + 3 * mt ** 2 * t * c1y + 3 * mt * t ** 2 * c2y + t ** 3 * y2
      if (x > pos.s.x && x < pos.s.x + pos.s.w && y > pos.s.y && y < pos.s.y + pos.s.h) return true
    }
    return false
  }

  it('默认曲线会穿过横子卡片（问题复现）', () => {
    expect(hitsSide('M1104,654 C1104,762.5 1880,762.5 1880,871')).toBe(true)
  })

  it('检测到遮挡后调整控制点，连线绕开横子卡片且端点不变', () => {
    const { container } = render(
      <Edges positions={pos} edges={[{ from: 'a', to: 'c', labelFrom: 'a' }]} dir="TB" />,
    )
    const d = pathD(container)
    expect(d).not.toBe('M1104,654 C1104,762.5 1880,762.5 1880,871')
    expect(d.startsWith('M1104,654 ')).toBe(true)
    expect(d.endsWith(' 1880,871')).toBe(true)
    expect(hitsSide(d)).toBe(false)
  })

  it('没有遮挡时保持默认曲线不变', () => {
    const { container } = render(
      <Edges
        positions={{ a: pos.a, c: pos.c }}
        edges={[{ from: 'a', to: 'c', labelFrom: 'a' }]}
        dir="TB"
      />,
    )
    expect(pathD(container)).toBe('M1104,654 C1104,762.5 1880,762.5 1880,871')
  })
})
