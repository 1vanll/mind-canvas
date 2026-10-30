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
