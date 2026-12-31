// 画布：每个 shell 树块 = 一棵卡片树（dagre 自动布局）；块间纵向堆叠 + 标题标签；
// 滚轮缩放、空白拖拽平移；折叠隐藏整棵子树。
import { useMemo, useState, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore, focusCanvas, nodeTextKey } from '../store'
import { clipboardImageFile, uploadPastedImage } from '../lib/pasteImage'
import { stripNodeDecorations } from '../lib/decorations'
import { parseImageRef } from '../lib/imageRef'
import { getNode, type TreeNode, type ForkScope } from '../lib/tree'
import { layoutGraph, estimateSize, type PositionedNode } from '../lib/layout'
import { nodeLabels, forkLabelOf, forkScopeOf } from '../lib/lineOps'
import Card from './Card'
import ExplainDialog from './ExplainDialog'
import Edges, { type EdgeSpec, type ForkGroupLabel } from './Edges'
import EdgeLabelDialog from './EdgeLabelDialog'
import RootNodeDialog from './RootNodeDialog'

const MIN_ZOOM = 0.1 // 最小缩放 10%（大文件可缩到整棵树总览）
const MAX_ZOOM = 2.5
const ZOOM_WHEEL_RATE = 0.0005 // 滚轮缩放灵敏度：每 100 deltaY 约 ±5%（指数缩放，低倍率下也不会一步跳过头）
const MAGNIFIER_SIZE = 220 // 放大镜直径（px，与 styles.css 的 .magnifier 对应，尺寸由内联 style 给出）
// 放大镜倍率可选档位/上限在 store.ts（MAGNIFIER_SCALES / MAGNIFIER_MAX_SCALE），取景用 store.magnifierScale

function cardSizeKey(text: string): string {
  return stripNodeDecorations(text).trim()
}

function parseOffsets(raw: string | null): Record<number, { x: number; y: number }> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<number, { x: number; y: number }> = {}
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(k)
      const p = v as { x?: unknown; y?: unknown }
      if (Number.isFinite(n) && typeof p?.x === 'number' && Number.isFinite(p.x) && typeof p?.y === 'number' && Number.isFinite(p.y)) {
        out[n] = { x: p.x, y: p.y }
      }
    }
    return out
  } catch {
    return {}
  }
}

function parseSizes(raw: string | null): Record<string, { w: number; h: number }> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, { w: number; h: number }> = {}
    for (const [k, v] of Object.entries(parsed)) {
      const s = v as { w?: unknown; h?: unknown }
      if (typeof s?.w === 'number' && s.w > 0 && typeof s?.h === 'number' && s.h > 0) out[k] = { w: s.w, h: s.h }
    }
    return out
  } catch {
    return {}
  }
}

export default function Canvas() {
  const { pr, filePath, dir, align, magnifier, magnifierScale, collapsed, collapsedSides, converge, toggleCollapse, toggleCollapseSide, selectedId, editingId, focusRequest, beginAdd, cancelAdd, selectParent, selectSibling, stopEditing, clearSelectedIds, addRoot, undo, confirmConverge, cancelConverge } = useAppStore(useShallow((s) => ({
    pr: s.pr, filePath: s.filePath, dir: s.dir, align: s.align, magnifier: s.magnifier, magnifierScale: s.magnifierScale, collapsed: s.collapsed, collapsedSides: s.collapsedSides, converge: s.converge,
    toggleCollapse: s.toggleCollapse, toggleCollapseSide: s.toggleCollapseSide, selectedId: s.selectedId, editingId: s.editingId, focusRequest: s.focusRequest,
    beginAdd: s.beginAdd, cancelAdd: s.cancelAdd, selectParent: s.selectParent,
    selectSibling: s.selectSibling, stopEditing: s.stopEditing, clearSelectedIds: s.clearSelectedIds,
    addRoot: s.addRoot, undo: s.undo, confirmConverge: s.confirmConverge, cancelConverge: s.cancelConverge,
  })))
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  // 滚轮监听只挂一次，用 ref 读取最新 zoom/pan（避免闭包拿到旧值）
  const zoomRef = useRef(1)
  const panRef = useRef({ x: 0, y: 0 })
  zoomRef.current = zoom
  panRef.current = pan
  const [viewPath, setViewPath] = useState<string | null>(null)
  // 每棵树（shell 块）独立偏移；按文件持久化到 localStorage，不写进 .md
  const [blockOffsets, setBlockOffsets] = useState<Record<number, { x: number; y: number }>>({})
  const offsetsRef = useRef<Record<number, { x: number; y: number }>>({})
  offsetsRef.current = blockOffsets
  const [cardSizes, setCardSizes] = useState<Record<string, { w: number; h: number }>>({})
  const sizesRef = useRef<Record<string, { w: number; h: number }>>({})
  sizesRef.current = cardSizes
  // 未手动调尺寸的卡片：实测内容高度（按结点 id，随文件重建）
  const [autoSizes, setAutoSizes] = useState<Record<string, number>>({})
  // 未手动调尺寸的图片结点：按原图 1:1 的自动宽度（按结点 id，随文件重建）
  const [autoWidths, setAutoWidths] = useState<Record<string, number>>({})
  const [edgeLabelTarget, setEdgeLabelTarget] = useState<{ nodeId: string; scope?: ForkScope; anchor: { x: number; y: number } } | null>(null)
  const [hoverNodeId, setHoverNodeId] = useState<string | null>(null)
  // hover 宽限：从卡片移向边中点徽标时会先触发 mouseleave，立即卸载徽标会让 ^ 永不可点
  const hoverClearRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scheduleHover = useCallback((id: string | null) => {
    if (hoverClearRef.current) { clearTimeout(hoverClearRef.current); hoverClearRef.current = null }
    if (id) setHoverNodeId(id)
    else hoverClearRef.current = setTimeout(() => setHoverNodeId(null), 250)
  }, [])
  const cancelHoverClear = useCallback(() => {
    if (hoverClearRef.current) { clearTimeout(hoverClearRef.current); hoverClearRef.current = null }
  }, [])
  useEffect(() => () => { if (hoverClearRef.current) clearTimeout(hoverClearRef.current) }, [])
  const [explainUpTarget, setExplainUpTarget] = useState<{ parentId: string; childId: string; anchor: { x: number; y: number } } | null>(null)
  const [blankCtx, setBlankCtx] = useState<{ x: number; y: number; worldX: number; worldY: number } | null>(null)
  const [rootPrompt, setRootPrompt] = useState<{ anchor: { x: number; y: number }; worldX: number; worldY: number } | null>(null)
  const pendingRootRef = useRef<{ x: number; y: number; prevBlocks: number } | null>(null)
  const dragRef = useRef<{ sx: number; sy: number; px: number; py: number } | null>(null)
  const dragBlockRef = useRef<number | null>(null)
  const blockStartRef = useRef({ x: 0, y: 0 })
  const movedRef = useRef(false)
  const viewportRef = useRef<HTMLDivElement>(null)
  const positionsRef = useRef<Map<string, PositionedNode>>(new Map())
  // 放大镜：浮层元素 + 舞台（承载画布静态克隆，跟随鼠标改 transform）+ 克隆出的 .canvas-inner
  const magnifierRef = useRef<HTMLDivElement>(null)
  const magnifierStageRef = useRef<HTMLDivElement>(null)
  const magInnerRef = useRef<HTMLElement | null>(null)
  // 最后一次鼠标位置（调倍率时不用等鼠标再动，立即按当前位置重算取景）
  const magPointerRef = useRef<{ x: number; y: number } | null>(null)
  // 拖整棵树时卡片位置在实时变，先藏放大镜；松手后靠这个版本号触发重新克隆快照
  const [magVersion, setMagVersion] = useState(0)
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
  const reportAutoWidth = (id: string, w: number) => {
    const rounded = Math.max(1, Math.round(w))
    setAutoWidths((prev) => (prev[id] === rounded ? prev : { ...prev, [id]: rounded }))
  }

  // 切换文件：载入该文件的独立树位置与卡片尺寸
  useEffect(() => {
    pendingRootRef.current = null
    setAutoSizes({})
    setAutoWidths({})
    setViewPath(null)
    setPan({ x: 0, y: 0 })
    setZoom(1)
    if (!filePath) { setBlockOffsets({}); setCardSizes({}); return }
    setBlockOffsets(parseOffsets(localStorage.getItem(offsetsKey(filePath))))
    setCardSizes(parseSizes(localStorage.getItem(sizesKey(filePath))))
    setViewPath(filePath)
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
        const z = zoomRef.current
        const p = panRef.current
        // 指数缩放：同一 deltaY 在任意倍率下都是固定比例变化
        const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z * Math.exp(-e.deltaY * ZOOM_WHEEL_RATE)))
        if (next === z) return
        // 围绕视野中心缩放：缩放前后视口中心对应的画布世界坐标不变
        const cx = el.clientWidth / 2
        const cy = el.clientHeight / 2
        const nextPan = {
          x: cx - ((cx - p.x) / z) * next,
          y: cy - ((cy - p.y) / z) * next,
        }
        zoomRef.current = next
        panRef.current = nextPan
        setZoom(next)
        setPan(nextPan)
      } else {
        const next = { x: panRef.current.x, y: panRef.current.y - e.deltaY }
        panRef.current = next
        setPan(next)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    if (!blankCtx) return
    const close = () => setBlankCtx(null)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [blankCtx])

  const blocksLayout = useMemo(() => {
    if (!pr) return []
    return pr.blocks.map((block) => {
      // 可见结点：全收的结点隐藏整棵子树；单侧收起只隐藏该侧的子结点及其子树
      const hidden = new Set<string>()
      const hideSubtree = (id: string) => {
        const n = getNode(pr, id)
        if (!n) return
        for (const c of n.children) {
          hidden.add(c)
          hideSubtree(c)
        }
      }
      const sideOfChild = (c: string) => {
        const k = getNode(pr, c)
        return k?.flags.sideLeft ? 'left' : k?.flags.sideRight ? 'right' : 'down'
      }
      for (const n of block.nodes) {
        if (collapsed.has(n.id)) { hideSubtree(n.id); continue }
        const sides = collapsedSides[n.id]
        if (sides) for (const c of n.children) if (sides.has(sideOfChild(c))) { hidden.add(c); hideSubtree(c) }
      }
      const visible = block.nodes.filter((n) => !hidden.has(n.id))

      const rootText = block.nodes.find((n) => n.id === block.roots[0])?.text ?? ''
      const items = visible.map((n) => {
        const key = `${nodeTextKey(rootText)}||${nodeTextKey(n.text)}`
        const manual = cardSizes[key]
        const estimate = estimateSize(n)
        const isImage = !!parseImageRef(stripNodeDecorations(n.text).trim())
        return {
          id: n.id,
          // 图片结点未手动调尺寸时按原图 1:1 自动宽度适配（上限见 Card.IMAGE_AUTO_MAX_W）
          w: manual?.w ?? (isImage ? (autoWidths[n.id] ?? estimate.w) : estimate.w),
          // 图片结点高度始终跟随图片比例（由卡片实测回报），忽略手动/估算固定高度
          h: isImage ? (autoSizes[n.id] ?? estimate.h) : (manual?.h ?? autoSizes[n.id] ?? estimate.h),
          key,
          parentId: n.parent,
        }
      })
      const edges: (EdgeSpec & { labelFrom: string })[] = []
      // 统一分叉名：按 父结点 × 分叉层级 分组，画在分叉线之间（与同组单独边标签互斥）
      const groupLabels: ForkGroupLabel[] = []
      const groupMap = new Map<string, ForkGroupLabel>()
      // 稳定引用 id（〔#a1〕）→ 结点行 id；汇聚结点据此解析来源
      const refToLine = new Map<string, string>()
      for (const n of block.nodes) if (n.flags.nodeId) refToLine.set(n.flags.nodeId, n.id)
      const resolvedConverge = (n: TreeNode) => !!n.flags.convergeFrom?.some((id) => {
        const lineId = refToLine.get(id)
        return !!lineId && !hidden.has(lineId)
      })
      for (const n of visible) {
        for (const c of n.children) {
          if (hidden.has(c)) continue
          const child = getNode(pr, c)
          // 汇聚结点不画结构父→子直连（它属于下层），改由下方「来源→汇聚」边连接
          if (child && resolvedConverge(child)) continue
          const scope: ForkScope = child ? forkScopeOf(child) : 'down'
          const groupLabel = child ? forkLabelOf(n, scope) : undefined
          if (child && groupLabel) {
            const key = `${n.id}|${scope}`
            let g = groupMap.get(key)
            if (!g) {
              g = { parentId: n.id, scope, label: groupLabel, childIds: [] }
              groupMap.set(key, g)
              groupLabels.push(g)
            }
            g.childIds.push(c)
          }
          edges.push({
            from: n.id, to: c,
            // 同组有统一分叉名时隐藏单独标签（互斥）
            label: groupLabel ? undefined : child?.edgeLabel,
            gapLabel: groupLabel,
            dashed: child?.flags.pending,
            side: child?.flags.sideLeft ? 'left' : child?.flags.sideRight ? 'right' : undefined,
            color: n.flags.forkColor,
            labelFrom: n.id,
          })
        }
      }
      // 汇聚边：每个来源 → 汇聚结点（多入边，layoutGraph 会走 DAG 分层布局）
      for (const n of visible) {
        if (!n.flags.convergeFrom?.length) continue
        for (const refId of n.flags.convergeFrom) {
          const srcLineId = refToLine.get(refId)
          if (!srcLineId || hidden.has(srcLineId)) continue
          const src = getNode(pr, srcLineId)
          edges.push({
            from: srcLineId, to: n.id,
            dashed: n.flags.pending,
            color: src?.flags.forkColor,
            labelFrom: srcLineId,
            converge: true,
          })
        }
      }
      const positions = layoutGraph(items, edges, dir, align)
      const posMap = Object.fromEntries(positions.map((p) => [p.id, p]))

      // 块标题：块围栏上方最近的标题
      const heading = [...pr.headings].reverse().find((h) => h.line < block.startLine)
      const w = Math.max(...positions.map((p) => p.x + p.w), 200)
      const h = Math.max(...positions.map((p) => p.y + p.h), 100)
      return { block, visible, posMap, edges, positions, heading: heading?.text, w, h, groupLabels }
    })
  }, [pr, dir, align, collapsed, collapsedSides, cardSizes, autoSizes, autoWidths])

  // 放大镜内容：克隆当前画布快照（.canvas-inner）放进镜片舞台；鼠标移动时只改 transform，不重渲染 React。
  // 内容/布局变化（blocksLayout）或拖动树结束（magVersion）时重新克隆，保证快照不过期。
  useEffect(() => {
    if (!magnifier) {
      magInnerRef.current = null
      return
    }
    const source = viewportRef.current?.querySelector('.canvas-inner') as HTMLElement | null
    const stage = magnifierStageRef.current
    if (!source || !stage) return
    const clone = source.cloneNode(true) as HTMLElement
    stage.replaceChildren(clone)
    magInnerRef.current = clone
  }, [magnifier, blocksLayout, magVersion])

  // 放大镜定位：克隆的 .canvas-inner 保留当前 translate/scale，其坐标即视口坐标 v；
  // 舞台 transform 把鼠标处（视口坐标 mx,my）映射到镜片中心并按 MAGNIFIER_SCALE 放大。
  const updateMagnifier = (clientX: number, clientY: number, transformOverride?: string) => {
    if (!magnifier) return
    const vp = viewportRef.current
    const lens = magnifierRef.current
    const stage = magnifierStageRef.current
    const clone = magInnerRef.current
    if (!vp || !lens || !stage || !clone) return
    const source = vp.querySelector('.canvas-inner') as HTMLElement | null
    const r = vp.getBoundingClientRect()
    const half = MAGNIFIER_SIZE / 2
    // 镜片贴边时钳在窗口内（仍按鼠标位置取景，只是镜片整体不越出窗口）；否则仍以指针为圆心
    const maxLeft = Math.max(0, window.innerWidth - MAGNIFIER_SIZE)
    const maxTop = Math.max(0, window.innerHeight - MAGNIFIER_SIZE)
    lens.style.display = 'block'
    lens.style.left = `${Math.min(maxLeft, Math.max(0, clientX - half))}px`
    lens.style.top = `${Math.min(maxTop, Math.max(0, clientY - half))}px`
    clone.style.transform = transformOverride ?? source?.style.transform ?? clone.style.transform
    const mx = clientX - r.left
    const my = clientY - r.top
    magPointerRef.current = { x: clientX, y: clientY }
    stage.style.transform = `translate(${half}px, ${half}px) scale(${magnifierScale}) translate(${-mx}px, ${-my}px)`
  }
  const hideMagnifier = () => {
    if (magnifierRef.current) magnifierRef.current.style.display = 'none'
  }
  // 倍率变化：镜片正显示时按最后一次鼠标位置立即重算取景（不必等下一次鼠标移动）
  useEffect(() => {
    const lens = magnifierRef.current
    const p = magPointerRef.current
    if (magnifier && lens && lens.style.display === 'block' && p) updateMagnifier(p.x, p.y)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [magnifierScale])

  // 空白画布新建根结点：新树块默认排在文末，用块偏移把它挪到右键的世界坐标
  useEffect(() => {
    const pending = pendingRootRef.current
    if (!pending || !pr || pr.blocks.length <= pending.prevBlocks) return
    const last = pr.blocks[pr.blocks.length - 1]
    const layout = blocksLayout.find((b) => b.block.blockIndex === last.blockIndex)
    const rootId = last.roots[0]
    const base = rootId ? layout?.posMap[rootId] : undefined
    if (!layout || !base) return
    pendingRootRef.current = null
    let offsetY = 30
    for (const b of blocksLayout) {
      if (b.block.blockIndex === last.blockIndex) break
      offsetY += b.h + 70
    }
    const next = {
      ...offsetsRef.current,
      [last.blockIndex]: {
        x: pending.x - (base.x + base.w / 2),
        y: pending.y - (offsetY + base.y + base.h / 2),
      },
    }
    offsetsRef.current = next
    setBlockOffsets(next)
    if (filePath) persistOffsets(filePath, next)
  }, [pr, blocksLayout, filePath])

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
    if (!selectedId || viewPath !== filePath) return
    const pos = positionsRef.current.get(selectedId)
    const el = viewportRef.current
    if (!pos || !el) return
    setPan({
      x: el.clientWidth / 2 - (pos.x + pos.w / 2) * zoom,
      y: el.clientHeight / 2 - (pos.y + pos.h / 2) * zoom,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest, viewPath, filePath])

  // 键盘流：Tab 子卡 / Enter 兄弟 / Shift+Tab 父卡 / ↑↓ 兄弟 / Esc 取消 / Cmd+Z 撤销
  const onKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement
    // 输入控件、按钮、模态框/弹层内的按键一律放行（避免回车确认删除变成新建卡片）
    if (target.closest('input, textarea, select, button, a, [contenteditable="true"], .modal, .popover-card, .inline-add')) return
    // 撤销：不要求选中卡片；Shift+Cmd+Z（重做组合键）不劫持；编辑态放行给 textarea 原生撤销
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (!editingId) void undo()
      return
    }
    // 汇聚选择态：Esc 取消，Enter 确认（选了 ≥2 个时）
    if (converge) {
      if (e.key === 'Escape') { e.preventDefault(); cancelConverge(); return }
      if (e.key === 'Enter' && converge.selected.length >= 2) { e.preventDefault(); confirmConverge(); return }
    }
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
      onContextMenu={(e) => {
        const target = e.target as HTMLElement
        if (target.closest('.card, button, input, textarea, select, a, [contenteditable="true"], .modal, .move-layer, .popover-card, .inline-add, .card-ctx-menu, .edge-hit, .edge-label-badge, .edge-group-label')) return
        e.preventDefault()
        const r = viewportRef.current?.getBoundingClientRect()
        setBlankCtx({
          x: e.clientX,
          y: e.clientY,
          worldX: ((e.clientX - (r?.left ?? 0)) - pan.x) / zoom,
          worldY: ((e.clientY - (r?.top ?? 0)) - pan.y) / zoom,
        })
      }}
      onPaste={(e) => {
        // 输入框/编辑器里的粘贴保持原生；只接画布上的图片粘贴
        const target = e.target as HTMLElement
        if (target.closest('input, textarea, [contenteditable="true"]')) return
        const file = clipboardImageFile(e.clipboardData)
        if (!file) return
        e.preventDefault()
        const startedIn = filePath
        const parentId = useAppStore.getState().selectedId
        void (async () => {
          const res = await uploadPastedImage(file)
          if (!res.ok) {
            useAppStore.setState({ error: `attachment:${res.code}` })
            return
          }
          // 上传期间切了文件：丢弃，不把图插到别的文件里
          if (useAppStore.getState().filePath !== startedIn) {
            useAppStore.setState({ error: 'attachment:file-switched' })
            return
          }
          useAppStore.getState().addImageNode(res.path, parentId)
        })()
      }}
      onMouseDown={(e) => {
        if (e.button !== 0) return // 右键只开菜单，不启动拖动/不改变选中
        const target = e.target as HTMLElement
        // 输入/按钮/链接/弹窗内不启动拖动，也不把这次操作当成“点击空白”
        if (target.closest('input, textarea, select, button, a, [contenteditable="true"], .modal, .move-layer, .popover-card, .inline-add, .card-ctx-menu, .card-resize, .edge-hit, .edge-label-badge, .edge-upfork-badge, .edge-group-label')) {
          dragBlockRef.current = -1
          return
        }
        const card = target.closest('.card') as HTMLElement | null
        // 点击画布/卡片：提交正在编辑的输入框并接管键盘（preventDefault 会阻止浏览器默认聚焦）
        const ae = document.activeElement as HTMLElement | null
        if (ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT')) ae.blur()
        viewportRef.current?.focus({ preventScroll: true })
        if (!card) stopEditing()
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
        if (!d) {
          // 未按住鼠标：放大镜跟随指针放大该位置
          if (magnifier) updateMagnifier(e.clientX, e.clientY)
          return
        }
        const dx = e.clientX - d.sx
        const dy = e.clientY - d.sy
        if (!movedRef.current && Math.hypot(dx, dy) < 3) return
        movedRef.current = true
        if (dragBlockRef.current !== null) {
          // 拖卡片：只移动这张卡所在的树（屏幕像素换算成世界坐标）
          // 卡片在实时移动、快照已过期：先藏起放大镜，松手后重新克隆
          hideMagnifier()
          const bi = dragBlockRef.current
          const next = { ...blockOffsets, [bi]: { x: blockStartRef.current.x + dx / zoom, y: blockStartRef.current.y + dy / zoom } }
          offsetsRef.current = next
          setBlockOffsets(next)
        } else {
          // 拖空白：平移整个画布（放大镜的克隆也同步用新的平移量，否则会慢一帧）
          const nextPan = { x: d.px + dx, y: d.py + dy }
          setPan(nextPan)
          if (magnifier) updateMagnifier(e.clientX, e.clientY, `translate(${nextPan.x}px, ${nextPan.y}px) scale(${zoom})`)
        }
      }}
      onMouseUp={(e) => {
        const blankClick = e.button === 0 && dragBlockRef.current === null && !movedRef.current
        if (dragBlockRef.current !== null && filePath) persistOffsets(filePath, offsetsRef.current)
        if (dragBlockRef.current !== null && movedRef.current) setMagVersion((v) => v + 1)
        dragRef.current = null
        dragBlockRef.current = null
        movedRef.current = false
        // 点击空白画布：取消选中
        if (blankClick) clearSelectedIds()
      }}
      onMouseLeave={() => {
        if (dragBlockRef.current !== null && filePath) persistOffsets(filePath, offsetsRef.current)
        if (dragBlockRef.current !== null && movedRef.current) setMagVersion((v) => v + 1)
        hideMagnifier()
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
              markerId={`arr-${b.block.blockIndex}`}
              onEditLabel={(toId, anchor) => setEdgeLabelTarget({ nodeId: toId, anchor })}
              groupLabels={b.groupLabels}
              onEditGroupLabel={(_parentId, scope, childId, anchor) => setEdgeLabelTarget({ nodeId: childId, scope, anchor })}
              upForkFrom={hoverNodeId}
              onUpFork={(fromId, toId, anchor) => setExplainUpTarget({ parentId: fromId, childId: toId, anchor })}
              onUpForkHover={cancelHoverClear}
            />
            {b.visible.map((n: TreeNode) => {
              const p = b.posMap[n.id]
              if (!p) return null
              const rootText = b.block.nodes.find((x) => x.id === b.block.roots[0])?.text ?? ''
              const sizeKey = `${nodeTextKey(rootText)}||${nodeTextKey(n.text)}`
              return (
                <Card
                  key={n.id}
                  node={n}
                  pos={p}
                  label={labels.get(n.id)}
                  dir={dir}
                  collapsed={collapsed.has(n.id)}
                  collapsedSides={collapsedSides[n.id]}
                  sideCounts={{
                    left: n.children.filter((c) => getNode(pr, c)?.flags.sideLeft).length,
                    right: n.children.filter((c) => getNode(pr, c)?.flags.sideRight).length,
                    down: n.children.filter((c) => { const k = getNode(pr, c); return k && !k.flags.sideLeft && !k.flags.sideRight }).length,
                  }}
                  onToggleSide={toggleCollapseSide}
                  descendantCount={countDescendants(b.block.nodes, n.id)}
                  onToggle={() => toggleCollapse(n.id)}
                  autoFit={!cardSizes[sizeKey]}
                  onAutoSize={(h) => reportAutoSize(n.id, h)}
                  onAutoWidth={(w) => reportAutoWidth(n.id, w)}
                  onHover={scheduleHover}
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
      {explainUpTarget && (
        <ExplainDialog
          mode="up"
          parentId={explainUpTarget.parentId}
          childId={explainUpTarget.childId}
          anchor={explainUpTarget.anchor}
          onClose={() => setExplainUpTarget(null)}
        />
      )}
      <div className="zoom-hint">滚轮上下平移 · Ctrl+滚轮缩放 {Math.round(zoom * 100)}% · 拖空白平移画布 · 拖卡片移动该树 · Tab 子卡 · Enter 兄弟</div>
      {converge && (
        <div className="converge-bar" role="status" onMouseDown={(e) => e.stopPropagation()}>
          <span className="converge-tip">⤵ 汇聚到新结点：已选 {converge.selected.length} 张 · 点击同级卡片增减</span>
          <button className="primary" disabled={converge.selected.length < 2} onClick={confirmConverge}>生成汇聚结点</button>
          <button onClick={cancelConverge}>取消</button>
        </div>
      )}
      <button
        className="reset-pos-btn"
        onClick={() => {
          setBlockOffsets({})
          setCardSizes({})
          setAutoSizes({})
          setAutoWidths({})
          setPan({ x: 0, y: 0 })
          setZoom(1)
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
          scope={edgeLabelTarget.scope}
          anchor={edgeLabelTarget.anchor}
          onClose={() => setEdgeLabelTarget(null)}
        />
      )}
      {blankCtx && createPortal(
        <div
          className="card-ctx-menu"
          style={{ left: Math.min(blankCtx.x, window.innerWidth - 220), top: Math.min(blankCtx.y, window.innerHeight - 120) }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => {
              setRootPrompt({
                anchor: { x: blankCtx.x, y: blankCtx.y },
                worldX: blankCtx.worldX,
                worldY: blankCtx.worldY,
              })
              setBlankCtx(null)
            }}
          >
            ＋ 新增根结点
          </button>
        </div>,
        document.body,
      )}
      {rootPrompt && (
        <RootNodeDialog
          anchor={rootPrompt.anchor}
          onClose={() => setRootPrompt(null)}
          onSubmit={(text) => {
            pendingRootRef.current = {
              x: rootPrompt.worldX,
              y: rootPrompt.worldY,
              prevBlocks: pr.blocks.length,
            }
            addRoot(text, { focus: false })
            setRootPrompt(null)
            window.setTimeout(focusCanvas, 0)
          }}
        />
      )}
      {magnifier && (
        <div
          className="magnifier"
          ref={magnifierRef}
          style={{ width: MAGNIFIER_SIZE, height: MAGNIFIER_SIZE }}
          aria-hidden="true"
        >
          <div className="magnifier-stage" ref={magnifierStageRef} />
          <div className="magnifier-crosshair" />
        </div>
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
