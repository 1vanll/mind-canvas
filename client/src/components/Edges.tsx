// 连线层：SVG 贝塞尔 + 边徽章（edgeLabel → 分叉类型标注）
import type { PositionedNode } from '../lib/layout'

const FORK_COLORS: Record<string, string> = {
  等价转换: '#3498db',
  分类讨论: '#ff9f1c',
  剪枝: '#9b59b6',
  展开: '#2ec471',
}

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
}: {
  positions: Record<string, PositionedNode>
  edges: (EdgeSpec & { labelFrom: string })[]
  dir: 'TB' | 'LR'
  onEditLabel?: (toId: string, anchor: { x: number; y: number }) => void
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
        <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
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
              markerEnd="url(#arr)"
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
                  fill="rgba(52,152,219,.12)" stroke={FORK_COLORS[e.label] ?? 'rgba(52,152,219,.35)'} strokeWidth="1" />
                <text textAnchor="middle" dominantBaseline="middle" fontSize="10.5" fill="#9fd0f0">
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
