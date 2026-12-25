// 连线层：SVG 贝塞尔 + 边徽章（edgeLabel → 分叉类型标注）
import type { ForkScope } from '../lib/tree'
import type { PositionedNode } from '../lib/layout'
import { FORK_COLOR_HEX, FORK_COLOR_ORDER, type ForkColor } from '../lib/forkColors'

// 关系标签统一使用橘黄色（分类讨论色），整体调淡、调暗
const LABEL_COLOR = '#c28f4a'

export interface EdgeSpec {
  from: string
  to: string
  label?: string
  dashed?: boolean // 候选（❓）路径用虚线
  side?: 'left' | 'right' // 横向子结点（〔左侧〕/〔右侧〕标记）：连线从父卡侧缘出入
  color?: ForkColor // 该父结点下分叉线颜色（〔分叉蓝〕等），无则默认色
  converge?: boolean // 汇聚边（来源→汇聚结点）：不支持改分叉标签 / 向上分叉
  gapLabel?: string // 仅布局用：横向间距按此文字宽度留足（统一分叉名）
}

/** 父结点某个分叉层级的统一名称（渲染在分叉线之间） */
export interface ForkGroupLabel {
  parentId: string
  scope: ForkScope
  label: string
  childIds: string[]
}

/** 统一分叉名锚点：落在该组分叉线之间（垂直分叉紧贴父卡出线口，侧向分叉在两列之间的间隙中点） */
export function forkGroupPoint(p: PositionedNode, kids: PositionedNode[], scope: ForkScope, dir: 'TB' | 'LR'): { x: number; y: number } {
  const OUTLET_GAP = 16 // 垂直分叉统一名距父卡出线口的距离
  if (dir === 'TB') {
    if (scope === 'down') {
      return { x: p.x + p.w / 2, y: p.y + p.h + OUTLET_GAP }
    }
    const cy = p.y + p.h / 2
    if (scope === 'right') {
      const childLeft = Math.min(...kids.map((k) => k.x))
      return { x: (p.x + p.w + childLeft) / 2, y: cy }
    }
    const childRight = Math.max(...kids.map((k) => k.x + k.w))
    return { x: (p.x + childRight) / 2, y: cy }
  }
  if (scope === 'down') {
    return { x: p.x + p.w + OUTLET_GAP, y: p.y + p.h / 2 }
  }
  const cx = p.x + p.w / 2
  if (scope === 'right') {
    const childTop = Math.min(...kids.map((k) => k.y))
    return { x: cx, y: (p.y + p.h + childTop) / 2 }
  }
  const childBottom = Math.max(...kids.map((k) => k.y + k.h))
  return { x: cx, y: (p.y + childBottom) / 2 }
}

export default function Edges({
  positions,
  edges,
  dir,
  onEditLabel,
  groupLabels,
  onEditGroupLabel,
  markerId = 'arr',
  upForkFrom,
  onUpFork,
  onUpForkHover,
}: {
  positions: Record<string, PositionedNode>
  edges: (EdgeSpec & { labelFrom: string })[]
  dir: 'TB' | 'LR'
  onEditLabel?: (toId: string, anchor: { x: number; y: number }) => void
  /** 统一分叉名（画在分叉线之间） */
  groupLabels?: ForkGroupLabel[]
  onEditGroupLabel?: (parentId: string, scope: ForkScope, childId: string, anchor: { x: number; y: number }) => void
  markerId?: string
  /** hover 中的父结点：只给它的出边显示 ^ 向上分叉徽标 */
  upForkFrom?: string | null
  onUpFork?: (fromId: string, toId: string, anchor: { x: number; y: number }) => void
  /** 指针进入 ^ 徽标：调用方据此取消 hover 清除定时器 */
  onUpForkHover?: () => void
}) {
  // 端点：默认底→顶（TB）/ 右→左（LR）；仅 side='left'（〔左侧〕标记）的边用侧缘出入。
  // 绝不按「子中心在父左侧」猜——任何分支布局里左边那个子都满足，会把普通边画成侧弧。
  // 两个区间的中点（无交集时用 fallback）
  const overlapMid = (lo1: number, hi1: number, lo2: number, hi2: number, fallback: number) => {
    const lo = Math.max(lo1, lo2), hi = Math.min(hi1, hi2)
    return hi > lo ? (lo + hi) / 2 : fallback
  }
  const anchors = (a: PositionedNode, b: PositionedNode, side?: 'left' | 'right', fan = false) => {
    if (dir === 'TB') {
      if (side === 'left' || side === 'right') {
        if (fan) {
          // 同侧多个横向分叉：像向下分叉一样，从父卡侧缘中点成扇形发散（线条连贯）
          const y1 = a.y + a.h / 2, y2 = b.y + b.h / 2
          if (side === 'left') {
            const x1 = a.x, x2 = b.x + b.w
            return { x1, y1, x2, y2, c1: (x1 + x2) / 2, vertical: false }
          }
          const x1 = a.x + a.w, x2 = b.x
          return { x1, y1, x2, y2, c1: (x1 + x2) / 2, vertical: false }
        }
        // 单分支横向线保持水平：两端取同一个 y（父子卡片竖直范围的重叠中点）
        const y = overlapMid(a.y, a.y + a.h, b.y, b.y + b.h, b.y + b.h / 2)
        if (side === 'left') return { x1: a.x, y1: y, x2: b.x + b.w, y2: y, c1: (a.x + b.x + b.w) / 2, vertical: false }
        return { x1: a.x + a.w, y1: y, x2: b.x, y2: y, c1: (a.x + a.w + b.x) / 2, vertical: false }
      }
      const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y
      return { x1, y1, x2, y2, c1: (y1 + y2) / 2, vertical: true }
    }
    if (side === 'left' || side === 'right') { // LR：左横=父上方、右横=父下方
      if (fan) {
        // 同侧多个横向分叉：从父卡上/下缘中点成扇形发散（线条连贯）
        const x1 = a.x + a.w / 2, x2 = b.x + b.w / 2
        if (side === 'left') {
          const y1 = a.y, y2 = b.y + b.h
          return { x1, y1, x2, y2, c1: (y1 + y2) / 2, vertical: true }
        }
        const y1 = a.y + a.h, y2 = b.y
        return { x1, y1, x2, y2, c1: (y1 + y2) / 2, vertical: true }
      }
      // 单分支保持竖直
      const x = overlapMid(a.x, a.x + a.w, b.x, b.x + b.w, b.x + b.w / 2)
      if (side === 'left') return { x1: x, y1: a.y, x2: x, y2: b.y + b.h, c1: (a.y + b.y + b.h) / 2, vertical: true }
      return { x1: x, y1: a.y + a.h, x2: x, y2: b.y, c1: (a.y + a.h + b.y) / 2, vertical: true }
    }
    const y1 = a.y + a.h / 2, x1 = a.x + a.w, y2 = b.y + b.h / 2, x2 = b.x
    return { x1, y1, x2, y2, c1: (x1 + x2) / 2, vertical: false }
  }
  type Anchor = ReturnType<typeof anchors>
  const pathOf = (k: Anchor, straight = false) => {
    if (straight) return `M${k.x1},${k.y1} L${k.x2},${k.y2}`
    return k.vertical
      ? `M${k.x1},${k.y1} C${k.x1},${k.c1} ${k.x2},${k.c1} ${k.x2},${k.y2}`
      : `M${k.x1},${k.y1} C${k.c1},${k.y1} ${k.c1},${k.y2} ${k.x2},${k.y2}`
  }
  // 采样一条连线的若干点，判断是否会穿过其他卡片（分叉线不遮挡其他结点）
  const hitsOtherCard = (k: Anchor, fromId: string, toId: string): boolean => {
    for (let i = 1; i < 24; i++) {
      const pt = bezierAt(k, i / 24)
      for (const [id, p] of Object.entries(positions)) {
        if (id === fromId || id === toId) continue
        if (pt.x > p.x + 2 && pt.x < p.x + p.w - 2 && pt.y > p.y + 2 && pt.y < p.y + p.h - 2) return true
      }
    }
    return false
  }
  // 向下（TB）/ 向右（LR）的分叉线若穿过其他卡片（如 L3-a→L4-d 穿过右侧横子 L4-b），
  // 逐步把控制点向终点方向推（先竖直下探再拐弯），直到绕开挡住的卡片
  const routeAvoidingCards = (k: Anchor, fromId: string, toId: string): Anchor => {
    if (!hitsOtherCard(k, fromId, toId)) return k
    for (const r of [0.75, 0.87, 0.94, 1]) {
      const c1 = k.vertical ? k.y1 + (k.y2 - k.y1) * r : k.x1 + (k.x2 - k.x1) * r
      const kk: Anchor = { ...k, c1 }
      if (!hitsOtherCard(kk, fromId, toId)) return kk
    }
    return k
  }
  // 沿边取点：直线按线性插值，曲线用三次贝塞尔
  const pointAt = (k: ReturnType<typeof anchors>, t: number, straight = false) => {
    if (straight) return { x: k.x1 + (k.x2 - k.x1) * t, y: k.y1 + (k.y2 - k.y1) * t }
    return bezierAt(k, t)
  }
  // 贝塞尔在 t 处的点：与 pathOf 同一组控制点——垂直边 (x1,c1)/(x2,c1)，水平边 (c1,y1)/(c1,y2)
  const bezierAt = (k: ReturnType<typeof anchors>, t: number) => {
    const mt = 1 - t
    const p1x = k.vertical ? k.x1 : k.c1, p1y = k.vertical ? k.c1 : k.y1
    const p2x = k.vertical ? k.x2 : k.c1, p2y = k.vertical ? k.c1 : k.y2
    const x = mt * mt * mt * k.x1 + 3 * mt * mt * t * p1x + 3 * mt * t * t * p2x + t * t * t * k.x2
    const y = mt * mt * mt * k.y1 + 3 * mt * mt * t * p1y + 3 * mt * t * t * p2y + t * t * t * k.y2
    return { x, y }
  }

  // 每个父结点每侧的横向子结点数：该侧只有一个分支时连线用直线（不需要弯）
  const sideCounts = new Map<string, number>()
  for (const e of edges) {
    if (!e.side) continue
    const key = `${e.from}|${e.side}`
    sideCounts.set(key, (sideCounts.get(key) ?? 0) + 1)
  }

  return (
    <svg className="edge-layer">
      <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#5a6274" />
        </marker>
        {FORK_COLOR_ORDER.map((c) => (
          <marker key={c} id={`${markerId}-${c}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={FORK_COLOR_HEX[c]} />
          </marker>
        ))}
      </defs>
      {edges.map((e) => {
        const a = positions[e.from]
        const b = positions[e.to]
        if (!a || !b) return null
        const isSide = e.side === 'left' || e.side === 'right'
        const singleSide = isSide && sideCounts.get(`${e.from}|${e.side}`) === 1
        // 单分支横向线保持水平/竖直（直线）；同侧多分支改为从父卡中点成扇形发散的曲线
        const baseK = anchors(a, b, isSide ? e.side : undefined, isSide && !singleSide)
        const k = isSide ? baseK : routeAvoidingCards(baseK, e.from, e.to)
        const d = pathOf(k, singleSide)
        const strokeColor = e.color ? FORK_COLOR_HEX[e.color] : e.dashed ? '#9b59b6' : '#5a6274'
        const markerEnd = e.color && !e.dashed ? `url(#${markerId}-${e.color})` : `url(#${markerId})`
        return (
          <g key={`${e.from}->${e.to}`}>
            <path
              d={d}
              fill="none"
              stroke={strokeColor}
              strokeWidth={e.dashed ? 1.8 : 1.6}
              strokeDasharray={e.dashed ? '6 5' : undefined}
              markerEnd={markerEnd}
              style={e.dashed ? { filter: 'drop-shadow(0 0 4px rgba(155,89,182,.6))' } : undefined}
            />
            {/* 透明加粗命中区：双击箭头编辑分叉标签（无标签也能加） */}
            <path
              d={d}
              fill="none"
              stroke="transparent"
              strokeWidth={16}
              className="edge-hit"
              data-edge-to={e.to}
              style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
              onDoubleClick={(ev) => {
                ev.stopPropagation()
                if (!e.converge) onEditLabel?.(e.to, { x: ev.clientX, y: ev.clientY })
              }}
            />
            {onUpFork && e.from === upForkFrom && !e.converge && (
              <g
                /* 沿边 35% 处（靠父卡）：边中点常被 ↓ 标签徽标整块盖住 */
                transform={`translate(${pointAt(k, 0.35, singleSide).x},${pointAt(k, 0.35, singleSide).y})`}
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
            {e.label && isSide && dir === 'TB' ? (
              /* 水平侧分叉：文字放在线条上方（线条长度在布局里按文字宽度自动留足） */
              <text
                x={pointAt(k, 0.5, singleSide).x}
                y={pointAt(k, 0.5, singleSide).y - 6}
                textAnchor="middle"
                fontSize="10.5"
                fill={LABEL_COLOR}
                className="edge-label-text"
                data-edge-to={e.to}
                style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                onDoubleClick={(ev) => {
                  ev.stopPropagation()
                  onEditLabel?.(e.to, { x: ev.clientX, y: ev.clientY })
                }}
              >
                {e.label}
              </text>
            ) : e.label ? (
              <g
                transform={`translate(${pointAt(k, 0.5, singleSide).x},${pointAt(k, 0.5, singleSide).y})`}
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
            ) : null}
          </g>
        )
      })}
      {groupLabels?.map((g) => {
        const p = positions[g.parentId]
        const kids = g.childIds.map((id) => positions[id]).filter((x): x is PositionedNode => !!x)
        if (!p || kids.length === 0) return null
        const pt = forkGroupPoint(p, kids, g.scope, dir)
        const w = g.label.length * 12 + 18
        return (
          <g
            key={`fork-group-${g.parentId}-${g.scope}`}
            transform={`translate(${pt.x},${pt.y})`}
            className="edge-group-label"
            data-fork-parent={g.parentId}
            data-fork-scope={g.scope}
            style={{ pointerEvents: 'auto', cursor: 'pointer' }}
            onDoubleClick={(ev) => {
              ev.stopPropagation()
              onEditGroupLabel?.(g.parentId, g.scope, g.childIds[0], { x: ev.clientX, y: ev.clientY })
            }}
          >
            <rect x={-w / 2} y={-10} rx={10} ry={10} width={w} height={20}
              fill="rgba(194,143,74,.16)" stroke={LABEL_COLOR} strokeWidth="1.2" />
            <text textAnchor="middle" dominantBaseline="middle" fontSize="10.5" fill={LABEL_COLOR}>
              {g.label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
