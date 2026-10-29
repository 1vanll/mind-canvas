// 画布：每个 shell 树块 = 一棵卡片树（dagre 自动布局）；块间纵向堆叠 + 标题标签；
// 滚轮缩放、空白拖拽平移；折叠隐藏整棵子树。
import { useMemo, useState, useRef, useEffect } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../store'
import { getNode, type TreeNode } from '../lib/tree'
import { layoutGraph, estimateSize, type PositionedNode } from '../lib/layout'
import { nodeLabels } from '../lib/lineOps'
import Card from './Card'
import Edges, { type EdgeSpec } from './Edges'
import EdgeLabelDialog from './EdgeLabelDialog'

function cardSizeKey(text: string): string {
  return text
    .replace(/^❓\s*/, '')
    .replace(/\s*✦\s*/g, ' ')
    .replace(/\s*✓可控\s*/g, ' ')
    .replace(/\s*★待续\s*/g, ' ')
    .replace(/\s*(?:🔴|🔵)/g, '')
    .replace(/\s*〔居中〕/g, '')
    .replace(/\s*〔右对齐〕/g, '')
    .trim()
}

export default function Canvas() {
  const { pr, filePath, dir, align, collapsed, toggleCollapse, selectedId, focusRequest, beginAdd, cancelAdd, selectParent, selectSibling, stopEditing, clearSelectedIds } = useAppStore(useShallow((s) => ({
    pr: s.pr, filePath: s.filePath, dir: s.dir, align: s.align, collapsed: s.collapsed,
    toggleCollapse: s.toggleCollapse, selectedId: s.selectedId, focusRequest: s.focusRequest,
    beginAdd: s.beginAdd, cancelAdd: s.cancelAdd, selectParent: s.selectParent,
    selectSibling: s.selectSibling, stopEditing: s.stopEditing, clearSelectedIds: s.clearSelectedIds,
  })))
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  // 每棵树（shell 块）独立偏移；按文件持久化到 localStorage，不写进 .md
  const [blockOffsets, setBlockOffsets] = useState<Record<number, { x: number; y: number }>>({})
  const offsetsRef = useRef<Record<number, { x: number; y: number }>>({})
  offsetsRef.current = blockOffsets
  const [cardSizes, setCardSizes] = useState<Record<string, { w: number; h: number }>>({})
  const sizesRef = useRef<Record<string, { w: number; h: number }>>({})
  sizesRef.current = cardSizes
  // 未手动调尺寸的卡片：实测内容高度（按结点 id，随文件重建）
  const [autoSizes, setAutoSizes] = useState<Record<string, number>>({})
  const [edgeLabelTarget, setEdgeLabelTarget] = useState<{ nodeId: string; anchor: { x: number; y: number } } | null>(null)
  const dragRef = useRef<{ sx: number; sy: number; px: number; py: number } | null>(null)
  const dragBlockRef = useRef<number | null>(null)
  const blockStartRef = useRef({ x: 0, y: 0 })
  const movedRef = useRef(false)
  const viewportRef = useRef<HTMLDivElement>(null)
  const positionsRef = useRef<Map<string, PositionedNode>>(new Map())
  const labels = useMemo(() => (pr ? nodeLabels(pr) : new Map<string, string>()), [pr])

  const offsetsKey = (path: string) => `td:blockOffsets:${path}`
  const sizesKey = (path: string) => `td:cardSizes:${path}`
  const persistOffsets = (path: string, value: Record<number, { x: number; y: number }>) => {
    try { localStorage.setItem(offsetsKey(path), JSON.stringify(value)) } catch { /* 忽略 */ }
  }
  const persistSizes = (path: string, value: Record<string, { w: number; h: number }>) => {
    try { localStorage.setItem(sizesKey(path), JSON.stringify(value)) } catch { /* 忽略 */ }
  }
  const reportAutoSize = (id: string, h: number) => {
    const rounded = Math.max(1, Math.round(h))
    setAutoSizes((prev) => (prev[id] === rounded ? prev : { ...prev, [id]: rounded }))
  }

  // 切换文件：载入该文件的独立树位置与卡片尺寸
  useEffect(() => {
    setAutoSizes({})
    if (!filePath) { setBlockOffsets({}); setCardSizes({}); return }
    try {
      const raw = localStorage.getItem(offsetsKey(filePath))
      setBlockOffsets(raw ? JSON.parse(raw) : {})
    } catch {
      setBlockOffsets({})
    }
    try {
      const raw = localStorage.getItem(sizesKey(filePath))
      setCardSizes(raw ? JSON.parse(raw) : {})
    } catch {
      setCardSizes({})
    }
  }, [filePath])

  // 画布挂载即接管键盘，思考时无需先用鼠标点空白
  useEffect(() => { viewportRef.current?.focus() }, [])

  // 滚轮：默认上下平移；Ctrl/⌘ + 滚轮才缩放（原生监听以阻止页面滚动）
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement
      // 编辑框/滚动容器内：让内容自己滚动，不劫持为画布平移
      if (target.closest('textarea, input, .card-edit, .stream-pre, .move-popover, .modal, .annotation-edit')) return
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) {
        setZoom((z) => Math.min(2.5, Math.max(0.4, z - e.deltaY * 0.0012)))
      } else {
        setPan((p) => ({ x: p.x, y: p.y - e.deltaY }))
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const blocksLayout = useMemo(() => {
    if (!pr) return []
    return pr.blocks.map((block) => {
      // 可见结点：被折叠祖先的后代全部隐藏
      const hidden = new Set<string>()
      const hideSubtree = (id: string) => {
        const n = getNode(pr, id)
        if (!n) return
        for (const c of n.children) {
          hidden.add(c)
          hideSubtree(c)
        }
      }
      for (const n of block.nodes) if (collapsed.has(n.id)) hideSubtree(n.id)
      const visible = block.nodes.filter((n) => !hidden.has(n.id))

      const rootText = block.nodes.find((n) => n.id === block.roots[0])?.text ?? ''
      const items = visible.map((n) => {
        const key = `${cardSizeKey(rootText)}||${cardSizeKey(n.text)}`
        const manual = cardSizes[key]
        const estimate = estimateSize(n)
        return {
          id: n.id,
          w: manual?.w ?? estimate.w,
          h: manual?.h ?? autoSizes[n.id] ?? estimate.h,
          key,
        }
      })
      const edges: (EdgeSpec & { labelFrom: string })[] = []
      for (const n of visible) {
        for (const c of n.children) {
          if (hidden.has(c)) continue
          const child = getNode(pr, c)
          edges.push({ from: n.id, to: c, label: child?.edgeLabel, dashed: child?.flags.pending, labelFrom: n.id })
        }
      }
      const positions = layoutGraph(items, edges, dir, align)
      const posMap = Object.fromEntries(positions.map((p) => [p.id, p]))

      // 块标题：块围栏上方最近的标题
      const heading = [...pr.headings].reverse().find((h) => h.line < block.startLine)
      const w = Math.max(...positions.map((p) => p.x + p.w), 200)
      const h = Math.max(...positions.map((p) => p.y + p.h), 100)
      return { block, visible, posMap, edges, positions, heading: heading?.text, w, h }
    })
  }, [pr, dir, align, collapsed, cardSizes, autoSizes])

  if (!pr) return null
  const totalH = blocksLayout.reduce((acc, b) => acc + b.h + 80, 40)
  const totalW = Math.max(...blocksLayout.map((b) => b.w), 400)

  let offsetY = 30
  const placed = blocksLayout.map((b) => {
    const off = blockOffsets[b.block.blockIndex] ?? { x: 0, y: 0 }
    const withOffset: typeof b & { offsetY: number } = {
      ...b,
      posMap: Object.fromEntries(Object.entries(b.posMap).map(([k, p]) => [k, { ...p, x: p.x + off.x, y: p.y + offsetY + off.y }])),
      offsetY,
    }
    offsetY += b.h + 70
    return withOffset
  })

  // 定位索引（续思/nextTodo 时居中跳转用）
  positionsRef.current = new Map(placed.flatMap((b) => Object.entries(b.posMap)))

  // 选中跳转：焦点请求变化时把目标卡片移到视口中央
  useEffect(() => {
    if (!selectedId) return
    const pos = positionsRef.current.get(selectedId)
    const el = viewportRef.current
    if (!pos || !el) return
    setPan({
      x: el.clientWidth / 2 - (pos.x + pos.w / 2) * zoom,
      y: el.clientHeight / 2 - (pos.y + pos.h / 2) * zoom,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest])

  // 键盘流：Tab 子卡 / Enter 兄弟 / Shift+Tab 父卡 / ↑↓ 兄弟 / Esc 取消
  const onKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement
    // 输入控件、按钮、模态框/弹层内的按键一律放行（避免回车确认删除变成新建卡片）
    if (target.closest('input, textarea, select, button, a, [contenteditable="true"], .modal, .popover-card, .inline-add')) return
    if (!selectedId) return
    if (e.key === 'Tab') {
      e.preventDefault()
      if (e.shiftKey) selectParent()
      else beginAdd('child')
    } else if (e.key === 'Enter') {
      e.preventDefault()
      beginAdd('sibling')
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      selectSibling(-1)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      selectSibling(1)
    } else if (e.key === 'Escape') {
      cancelAdd()
    }
  }

  return (
    <div
      className="canvas-viewport"
      ref={viewportRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onMouseDown={(e) => {
        const target = e.target as HTMLElement
        // 输入/按钮/链接/弹窗内不启动拖动，也不把这次操作当成“点击空白”
        if (target.closest('input, textarea, select, button, a, [contenteditable="true"], .modal, .move-layer, .popover-card, .inline-add, .card-ctx-menu, .card-resize, .edge-hit, .edge-label-badge')) {
          dragBlockRef.current = -1
          return
        }
        const card = target.closest('.card') as HTMLElement | null
        if (!card) {
          // 点空白画布：先让编辑框失焦保存，再退出编辑
          const ae = document.activeElement as HTMLElement | null
          if (ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT')) ae.blur()
          stopEditing()
        }
        if (card) {
          const bi = Number((card.getAttribute('data-node-id') ?? '').split(':')[0])
          dragBlockRef.current = Number.isFinite(bi) ? bi : null
          blockStartRef.current = blockOffsets[bi] ?? { x: 0, y: 0 }
        } else {
          dragBlockRef.current = null
        }
        dragRef.current = { sx: e.clientX, sy: e.clientY, px: pan.x, py: pan.y }
        movedRef.current = false
        e.preventDefault() // 拖动时避免选中文字
      }}
      onMouseMove={(e) => {
        const d = dragRef.current
        if (!d) return
        const dx = e.clientX - d.sx
        const dy = e.clientY - d.sy
        if (!movedRef.current && Math.hypot(dx, dy) < 3) return
        movedRef.current = true
        if (dragBlockRef.current !== null) {
          // 拖卡片：只移动这张卡所在的树
          const bi = dragBlockRef.current
          const next = { ...blockOffsets, [bi]: { x: blockStartRef.current.x + dx, y: blockStartRef.current.y + dy } }
          offsetsRef.current = next
          setBlockOffsets(next)
        } else {
          // 拖空白：平移整个画布
          setPan({ x: d.px + dx, y: d.py + dy })
        }
      }}
      onMouseUp={() => {
        const blankClick = dragBlockRef.current === null && !movedRef.current
        if (dragBlockRef.current !== null && filePath) persistOffsets(filePath, offsetsRef.current)
        dragRef.current = null
        dragBlockRef.current = null
        movedRef.current = false
        // 点击空白画布：取消选中
        if (blankClick) clearSelectedIds()
      }}
      onMouseLeave={() => {
        if (dragBlockRef.current !== null && filePath) persistOffsets(filePath, offsetsRef.current)
        dragRef.current = null
        dragBlockRef.current = null
      }}
      onClickCapture={(e) => {
        // 刚刚是拖动：抑制这次 click（否则会误进入卡片编辑）
        if (movedRef.current) {
          e.preventDefault()
          e.stopPropagation()
          movedRef.current = false
        }
      }}
    >
      <div
        className="canvas-inner"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, width: totalW, height: totalH }}
      >
        {placed.map((b) => (
          <div key={b.block.blockIndex}>
            {b.heading && (
              <div className="block-heading" style={{ top: b.offsetY - 26 }}>{b.heading}</div>
            )}
            <Edges
              positions={b.posMap}
              edges={b.edges}
              dir={dir}
              onEditLabel={(toId, anchor) => setEdgeLabelTarget({ nodeId: toId, anchor })}
            />
            {b.visible.map((n: TreeNode) => {
              const p = b.posMap[n.id]
              if (!p) return null
              const rootText = b.block.nodes.find((x) => x.id === b.block.roots[0])?.text ?? ''
              const sizeKey = `${cardSizeKey(rootText)}||${cardSizeKey(n.text)}`
              return (
                <Card
                  key={n.id}
                  node={n}
                  pos={p}
                  label={labels.get(n.id)}
                  collapsed={collapsed.has(n.id)}
                  descendantCount={countDescendants(b.block.nodes, n.id)}
                  onToggle={() => toggleCollapse(n.id)}
                  autoFit={!cardSizes[sizeKey]}
                  onAutoSize={(h) => reportAutoSize(n.id, h)}
                  onResize={(size) => {
                    const next = { ...sizesRef.current, [sizeKey]: size }
                    sizesRef.current = next
                    setCardSizes(next)
                    if (filePath) persistSizes(filePath, next)
                  }}
                />
              )
            })}
          </div>
        ))}
      </div>
      <div className="zoom-hint">滚轮上下平移 · Ctrl+滚轮缩放 {Math.round(zoom * 100)}% · 拖空白平移画布 · 拖卡片移动该树 · Tab 子卡 · Enter 兄弟</div>
      <button
        className="reset-pos-btn"
        onClick={() => {
          setBlockOffsets({})
          setCardSizes({})
          setAutoSizes({})
          sizesRef.current = {}
          if (filePath) { persistOffsets(filePath, {}); persistSizes(filePath, {}) }
        }}
        title="把当前文件里所有拖动的树、手动调整的卡片尺寸恢复到自动布局"
      >
        重置布局
      </button>
      {edgeLabelTarget && (
        <EdgeLabelDialog
          nodeId={edgeLabelTarget.nodeId}
          anchor={edgeLabelTarget.anchor}
          onClose={() => setEdgeLabelTarget(null)}
        />
      )}
    </div>
  )
}

function countDescendants(nodes: TreeNode[], id: string): number {
  const n = nodes.find((x) => x.id === id)
  if (!n) return 0
  let count = n.children.length
  for (const c of n.children) count += countDescendants(nodes, c)
  return count
}
