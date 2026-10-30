// 连线层：SVG 贝塞尔 + 边徽章（edgeLabel → 分叉类型标注）
import type { PositionedNode } from '../lib/layout'

// 关系标签统一使用橘黄色（分类讨论色），整体调淡、调暗
const LABEL_COLOR = '#c28f4a'

export interface EdgeSpec {
  from: string
  to: string
  label?: string
  dashed?: boolean // 候选（❓）路径用虚线
}

export default function Edges({
  positions,
  edges,
  dir,
  onEditLabel,
  markerId = 'arr',
  upForkFrom,
  onUpFork,
  onUpForkHover,
}: {
  positions: Record<string, PositionedNode>
  edges: (EdgeSpec & { labelFrom: string })[]
  dir: 'TB' | 'LR'
  onEditLabel?: (toId: string, anchor: { x: number; y: number }) => void
  markerId?: string
  /** hover 中的父结点：只给它的出边显示 ^ 向上分叉徽标 */
  upForkFrom?: string | null
  onUpFork?: (fromId: string, toId: string, anchor: { x: number; y: number }) => void
  /** 指针进入 ^ 徽标：调用方据此取消 hover 清除定时器 */
  onUpForkHover?: () => void
}) {
  const pathOf = (a: PositionedNode, b: PositionedNode) => {
    if (dir === 'TB') {
      const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y
      const my = (y1 + y2) / 2
      return `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`
    }
    const y1 = a.y + a.h / 2, x1 = a.x + a.w, y2 = b.y + b.h / 2, x2 = b.x
    const mx = (x1 + x2) / 2
    return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`
  }

  return (
    <svg className="edge-layer">
      <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#5a6274" />
        </marker>
      </defs>
      {edges.map((e) => {
        const a = positions[e.from]
        const b = positions[e.to]
        if (!a || !b) return null
        const showBadge = dir === 'TB'
                  ? `translate(${(a.x + a.w / 2 + b.x + b.w / 2) / 2},${(a.y + a.h + b.y) / 2})`
                  : `translate(${(a.x + a.w + b.x) / 2},${(a.y + a.h / 2 + b.y + b.h / 2) / 2})`
        return (
          <g key={`${e.from}->${e.to}`}>
            <path
              d={pathOf(a, b)}
              fill="none"
              stroke={e.dashed ? '#9b59b6' : '#5a6274'}
              strokeWidth={e.dashed ? 1.8 : 1.6}
              strokeDasharray={e.dashed ? '6 5' : undefined}
              markerEnd={`url(#${markerId})`}
              style={e.dashed ? { filter: 'drop-shadow(0 0 4px rgba(155,89,182,.6))' } : undefined}
            />
            {/* 透明加粗命中区：双击箭头编辑分叉标签（无标签也能加） */}
            <path
              d={pathOf(a, b)}
              fill="none"
              stroke="transparent"
              strokeWidth={16}
              className="edge-hit"
              data-edge-to={e.to}
              style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
              onDoubleClick={(ev) => {
                ev.stopPropagation()
                onEditLabel?.(e.to, { x: ev.clientX, y: ev.clientY })
              }}
            />
            {onUpFork && e.from === upForkFrom && (
              <g
                /* 沿边 35% 处（靠父卡）：边中点常被 ↓ 标签徽标整块盖住 */
                /* 沿边 35% 处（靠父卡）：边中点常被 ↓ 标签徽标整块盖住 */
                transform={dir === 'TB'
                  ? `translate(${(a.x + a.w / 2) + 0.35 * ((b.x + b.w / 2) - (a.x + a.w / 2))},${(a.y + a.h) + 0.35 * (b.y - (a.y + a.h))})`
                  : `translate(${(a.x + a.w) + 0.35 * (b.x - (a.x + a.w))},${(a.y + a.h / 2) + 0.35 * ((b.y + b.h / 2) - (a.y + a.h / 2))})`}
                onMouseEnter={() => onUpForkHover?.()}
                className="edge-upfork-badge"
                data-edge-from={e.from}
                data-edge-to={e.to}
                style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                onClick={(ev) => {
                  ev.stopPropagation()
                  onUpFork(e.from, e.to, { x: ev.clientX, y: ev.clientY })
                }}
                onDoubleClick={(ev) => ev.stopPropagation()}
              >
                <circle r={10} fill="rgba(23,28,38,.92)" stroke="#4f7ad1" strokeWidth="1" />
                <text textAnchor="middle" dominantBaseline="middle" fontSize="11" fill="#7aa2f7">^</text>
              </g>
            )}
            {e.label && (
              <g
                transform={
                  dir === 'TB'
                    ? `translate(${(a.x + a.w / 2 + b.x + b.w / 2) / 2},${(a.y + a.h + b.y) / 2})`
                    : `translate(${(a.x + a.w + b.x) / 2},${(a.y + a.h / 2 + b.y + b.h / 2) / 2})`
                }
                className="edge-label-badge"
                data-edge-to={e.to}
                style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                onDoubleClick={(ev) => {
                  ev.stopPropagation()
                  onEditLabel?.(e.to, { x: ev.clientX, y: ev.clientY })
                }}
              >
                <rect x={-e.label.length * 6 - 8} y={-10} rx={10} ry={10} width={e.label.length * 12 + 16} height={20}
                  fill="rgba(194,143,74,.10)" stroke={LABEL_COLOR} strokeWidth="1" />
                <text textAnchor="middle" dominantBaseline="middle" fontSize="10.5" fill={LABEL_COLOR}>
                  {e.label}
                </text>
              </g>
            )}
          </g>
        )
      })}
    </svg>
  )
}
