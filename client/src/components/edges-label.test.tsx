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
    expect(rect.getAttribute('stroke')).toBe('#ff9f1c')
    expect(text.getAttribute('fill')).toBe('#ff9f1c')
  })
})
