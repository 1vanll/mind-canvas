// 卡片：一个推理步骤。
// 交互：hover 显示「+」（加分叉）与「✕」（删除整子树，需确认）；点文本就地编辑（保留行尾标记）；
// 角标 ✓ 切换可控环节；折叠钮收起/展开子树。
import { useState, useEffect, useLayoutEffect, useRef, memo } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import type { TreeNode } from '../lib/tree'
import type { PositionedNode } from '../lib/layout'
import { BLANK_CARD_HEIGHT } from '../lib/layout'
import { useAppStore, focusCanvas, nodeTextKey } from '../store'
import { getNode } from '../lib/tree'
import { updateNodeContent, deleteSubtree, deleteNodes, toggleControllable, unprotectContentLine } from '../lib/lineOps'
import type { CardColor } from '../lib/lineOps'
import PlusMenu from './PlusMenu'
import InlineAdd from './InlineAdd'
import ExplainDialog from './ExplainDialog'
import ConfirmDialog from './ConfirmDialog'
import MoveNodeDialog from './MoveNodeDialog'
import MergeNodeDialog from './MergeNodeDialog'
import MarkdownText from './MarkdownText'
import DialogShell from './DialogShell'
import { parseImageRef, attachmentUrl } from '../lib/imageRef'
import { stripNodeDecorations } from '../lib/decorations'
import { clipboardImageFile, uploadPastedImage } from '../lib/pasteImage'
import AnnotationPanel from './AnnotationPanel'
import ReasonPromptDialog from './ReasonPromptDialog'

// 性能：拖动/平移时只有位置变化的卡片重渲染；node 不变则跳过
const MemoCard = memo(Card, (a, b) =>
  a.node === b.node &&
  a.label === b.label &&
  a.dir === b.dir &&
  a.collapsed === b.collapsed && a.collapsedSides === b.collapsedSides &&
  a.sideCounts?.left === b.sideCounts?.left &&
  a.sideCounts?.right === b.sideCounts?.right &&
  a.sideCounts?.down === b.sideCounts?.down &&
  a.autoFit === b.autoFit &&
  a.descendantCount === b.descendantCount &&
  a.pos.x === b.pos.x && a.pos.y === b.pos.y &&
  a.pos.w === b.pos.w && a.pos.h === b.pos.h,
)
export default MemoCard

// 图片卡左右内边距（14×2）+ 边框（1×2）：卡片宽 = 图片显示宽 + 该值
const IMAGE_CARD_CHROME_W = 30
// 图片卡自动宽度上限（按原图 1:1 适配，但默认不超过此宽度；更大由用户手动拖，手动最大到原图 1:1）
const IMAGE_AUTO_MAX_W = 560

function Card({
  node,
  pos,
  label,
  dir = 'TB',
  collapsed,
  collapsedSides,
  sideCounts,
  onToggleSide,
  descendantCount,
  onToggle,
  onResize,
  autoFit,
  onAutoSize,
  onAutoWidth,
  onHover,
}: {
  node: TreeNode
  pos: PositionedNode
  label?: string
  dir?: 'TB' | 'LR'
  collapsed: boolean
  collapsedSides?: Set<'left' | 'right' | 'down'>
  sideCounts?: { left: number; right: number; down: number }
  onToggleSide?: (id: string, side: 'left' | 'right' | 'down') => void
  descendantCount: number
  onToggle: () => void
  onResize?: (size: { w: number; h: number }) => void
  /** 未手动调尺寸：卡片高度随内容自然增长，由 onAutoSize 回报布局 */
  autoFit?: boolean
  onAutoSize?: (h: number) => void
  /** 图片结点未手动调尺寸时：按原图 1:1 回报自动宽度 */
  onAutoWidth?: (w: number) => void
  /** hover 上报：画布据此显示该结点出边上的 ^ 向上分叉徽标 */
  onHover?: (id: string | null) => void
}) {
  const { applyLines, aiReason, aiCheck, aiBusy, selectedId, selectedIds, setSelectedId, toggleSelected, editingId, startEditing, stopEditing, addingTo, beginAdd, addBlankChild, cancelAdd, submitAdd, toggleTodoNode, lines, splitNodeToNewTree, setColor, setNodeAlign, toggleNodeSide, adoptCandidateNode, rejectCandidateNode, regenTarget, filePath, aiExplainRegen, toggleImageTextAbove, pr, converge, startConverge, toggleConvergeNode, cancelConverge } = useAppStore(useShallow((s) => ({
    applyLines: s.applyLines, aiReason: s.aiReason, aiCheck: s.aiCheck, aiBusy: s.aiBusy,
    selectedId: s.selectedId, selectedIds: s.selectedIds, setSelectedId: s.setSelectedId,
    toggleSelected: s.toggleSelected, editingId: s.editingId, startEditing: s.startEditing,
    stopEditing: s.stopEditing, addingTo: s.addingTo, beginAdd: s.beginAdd, addBlankChild: s.addBlankChild,
    cancelAdd: s.cancelAdd, submitAdd: s.submitAdd, toggleTodoNode: s.toggleTodoNode,
    lines: s.lines, splitNodeToNewTree: s.splitNodeToNewTree, setColor: s.setColor, setNodeAlign: s.setNodeAlign, toggleNodeSide: s.toggleNodeSide,
    adoptCandidateNode: s.adoptCandidateNode, rejectCandidateNode: s.rejectCandidateNode,
    regenTarget: s.regenTarget, filePath: s.filePath, aiExplainRegen: s.aiExplainRegen,
    toggleImageTextAbove: s.toggleImageTextAbove,
    pr: s.pr, converge: s.converge, startConverge: s.startConverge, toggleConvergeNode: s.toggleConvergeNode, cancelConverge: s.cancelConverge,
  })))
  const [menuOpen, setMenuOpen] = useState(false)
  const editing = editingId === node.id
  const [confirmDel, setConfirmDel] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [explainOpen, setExplainOpen] = useState(false)
  const [regenOpen, setRegenOpen] = useState(false)
  const [regenNote, setRegenNote] = useState('')
  const [imgError, setImgError] = useState(false)
  // 图片原始像素宽度（naturalWidth）：用来把显示宽度和拖拽上限钉在原图 1:1，避免放大过原图变糊
  const [imgNaturalW, setImgNaturalW] = useState(0)
  const [splitConfirm, setSplitConfirm] = useState(false)
  const [annotationsOpen, setAnnotationsOpen] = useState(false)
  const [reasonOpen, setReasonOpen] = useState(false)
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null)
  const [liveSize, setLiveSize] = useState<{ w: number; h: number } | null>(null)
  const liveRef = useRef<{ w: number; h: number } | null>(null)
  const isAdding = addingTo?.anchorId === node.id
  // ↻ 只挂在「本次会话刚由向上分叉插入、且未被其他编辑挪动」的那张中间层卡上
  const regenMatch = !!regenTarget && regenTarget.filePath === filePath && nodeTextKey(node.text) === regenTarget.key
  // 展示文本：去掉行内标记；箭头开启下一行（手动换行不合并、不改写）
  const display = breakArrows(stripNodeDecorations(node.text).trim())
  const img = parseImageRef(display)
  const isImageNode = !!img
  // 原图 1:1 对应的 CSS 宽度 = 图片像素 ÷ devicePixelRatio；显示/拖拽超过它只是把像素拉伸变糊
  const dpr = typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1
  const naturalCssW = imgNaturalW > 0 ? Math.max(1, Math.round(imgNaturalW / dpr)) : 0
  // 图片结点始终跟随图片比例自动高度（去掉固定高度造成的上下留白）
  const autoHeight = isImageNode || (!!autoFit && !liveSize)
  const autoSizeRef = useRef(onAutoSize)
  autoSizeRef.current = onAutoSize
  const autoWidthRef = useRef(onAutoWidth)
  autoWidthRef.current = onAutoWidth

  // 自动高度：内容变化/字体回流后把实测高度回报给画布，由布局重新排位
  useLayoutEffect(() => {
    if (!autoFit && !isImageNode) return
    const el = cardRef.current
    if (!el) return
    const report = () => {
      const h = el.offsetHeight
      if (h > 0) autoSizeRef.current?.(h)
    }
    report()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(report)
    ro.observe(el)
    return () => ro.disconnect()
  }, [autoFit, node, isImageNode])

  // 图片结点未手动调尺寸时：按原图 1:1 回报自动宽度（= 原图 CSS 宽 + 卡片左右 padding/border，封顶 IMAGE_AUTO_MAX_W），
  // 这样粘贴截图后默认就按原图清晰度显示，而不是被缩到 320 宽变糊
  useLayoutEffect(() => {
    if (!isImageNode || !autoFit || naturalCssW <= 0) return
    const w = Math.max(180, Math.min(naturalCssW + IMAGE_CARD_CHROME_W, IMAGE_AUTO_MAX_W))
    autoWidthRef.current?.(w)
  }, [isImageNode, autoFit, naturalCssW])

  const startResize = (e: React.MouseEvent) => {
    if (!onResize) return
    e.preventDefault()
    e.stopPropagation()
    // 图片结点：按卡片当前宽高比等比缩放（横向拖也能让图片一起放大），保证图片在画布上随卡片缩放
    const isImage = isImageNode
    const startH = cardRef.current?.offsetHeight || pos.h
    const start = { x: e.clientX, y: e.clientY, w: pos.w, h: startH, ratio: startH / pos.w }
    // 图片结点最大只拖到原图 1:1（内容宽 = naturalWidth / dpr，卡片宽再加左右 padding/border）；再大只会把像素拉伸变糊
    const domNaturalW = isImage ? (cardRef.current?.querySelector('img.card-image') as HTMLImageElement | null)?.naturalWidth ?? 0 : 0
    const natW = imgNaturalW || domNaturalW
    const maxW = isImage && natW > 0 ? Math.max(180, Math.round(natW / dpr) + IMAGE_CARD_CHROME_W) : Infinity
    const move = (ev: MouseEvent) => {
      const dx = ev.clientX - start.x
      const dy = ev.clientY - start.y
      let w = Math.max(180, Math.round(start.w + dx))
      let h = Math.max(60, Math.round(start.h + dy))
      if (isImage) {
        if (Math.abs(dx) >= Math.abs(dy)) h = Math.max(60, Math.round(w * start.ratio))
        else w = Math.max(180, Math.round(h / start.ratio))
        if (w > maxW) {
          w = maxW
          h = Math.max(60, Math.round(w * start.ratio))
        }
      }
      const size = { w, h }
      liveRef.current = size
      setLiveSize(size)
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      const size = liveRef.current
      liveRef.current = null
      setLiveSize(null)
      if (size) onResize(size)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  useEffect(() => {
    if (!ctx) return
    const close = () => setCtx(null)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [ctx])

  const f = node.flags
  // 同级结点（同一父结点；多根森林则是同块根结点）：用于汇聚按钮与选择态
  // 汇聚结点本身不能再作为来源（它的视觉层级不同），不作为可选同级
  const siblings = pr
    ? (node.parent ? getNode(pr, node.parent)?.children ?? [] : pr.blocks[node.blockIndex]?.roots ?? [])
    : []
  const eligibleSiblings = pr
    ? siblings.filter((id) => !getNode(pr, id)?.flags.convergeFrom?.length)
    : []
  const isConvergeNode = !!f.convergeFrom?.length
  const hasSibling = !isConvergeNode && eligibleSiblings.length >= 2
  const convergeEligible = !!converge && converge.anchorId !== node.id && eligibleSiblings.includes(node.id)
  const convergePicked = !!converge && converge.selected.includes(node.id)
  const cls = [
    'card',
    dir === 'LR' ? 'card-lr' : '',
    autoHeight ? 'card-auto' : '',
    node.depth < 0 ? 'card-root' : '',
    f.pending ? 'card-pending' : '',
    f.controllable ? 'card-controllable' : '',
    f.warn ? 'card-warn' : '',
    f.red ? 'card-red' : '',
    f.blue ? 'card-blue' : '',
    selectedId === node.id || selectedIds.includes(node.id) ? 'card-selected' : '',
    convergePicked ? 'card-converge-picked' : '',
    convergeEligible ? 'card-converge-eligible' : '',
    editing ? 'card-editing' : '',
  ].filter(Boolean).join(' ')
  const textAlign: 'left' | 'center' | 'right' = f.alignCenter ? 'center' : f.alignRight ? 'right' : 'left'
  const rect = cardRef.current?.getBoundingClientRect()
  const popupAnchor = rect ? { x: rect.right + 14, y: rect.top } : undefined
  const blankCard = autoHeight && !display.trim() && node.contLines.length === 0
  // 所有节点级弹窗统一贴结点：右侧优先，空间不足放左侧
  const anchorBesideCard = (width = 540) => {
    const r = cardRef.current?.getBoundingClientRect()
    if (!r) return
    const x = r.right + 14 + width < window.innerWidth ? r.right + 14 : Math.max(8, r.left - width)
    setAnchor({ x, y: Math.max(8, r.top) })
  }

  // 换图（编辑主行）后清掉上一张的加载失败状态与原始宽度
  useEffect(() => { setImgError(false); setImgNaturalW(0) }, [img?.path])

  const captionNodes = !editing && node.contLines.length > 0
    ? node.contLines.map((i) => {
        const raw = (lines[i]?.replace(/^[ 	│　]+/, '') ?? '').replace(/\s*✦\s*/g, ' ')
        // 空白行（NBSP 保护）原样保留，避免 trim 后高度归零
        if (/^[  ]*$/.test(raw)) {
          return <div className="card-cont" key={i}>{' '}</div>
        }
        return (
          <div className="card-cont" key={i}>
            <MarkdownText text={breakArrows(raw)} />
          </div>
        )
      })
    : null

  return (
    <div
      ref={cardRef}
      className={cls}
      style={{
        left: pos.x,
        top: pos.y,
        width: liveSize?.w ?? pos.w,
        height: autoHeight ? 'auto' : liveSize?.h ?? pos.h,
        minHeight: blankCard ? BLANK_CARD_HEIGHT : undefined,
      }}
      data-node-id={node.id}
      onMouseEnter={() => onHover?.(node.id)}
      onMouseLeave={() => onHover?.(null)}
      onContextMenu={(e) => {
        // 编辑框内保留浏览器原生右键（复制/粘贴）
        if ((e.target as HTMLElement).closest('.card-edit')) return
        e.preventDefault()
        e.stopPropagation()
        // 右键的结点不在多选集合里 → 切回单选；已在集合里 → 保留多选
        if (!selectedIds.includes(node.id)) setSelectedId(node.id)
        setCtx({ x: e.clientX, y: e.clientY })
        anchorBesideCard()
      }}
    >
      <div className="card-tools">
        <button className={`tool-btn align-btn${textAlign === 'left' ? ' active' : ''}`} title="居左" onClick={() => setNodeAlign(node.id, 'left')}>
          <span className="align-icon align-left"><i /><i /><i /></span>
        </button>
        <button className={`tool-btn align-btn${textAlign === 'center' ? ' active' : ''}`} title="居中" onClick={() => setNodeAlign(node.id, 'center')}>
          <span className="align-icon align-center"><i /><i /><i /></span>
        </button>
        <button className={`tool-btn align-btn${textAlign === 'right' ? ' active' : ''}`} title="居右" onClick={() => setNodeAlign(node.id, 'right')}>
          <span className="align-icon align-right"><i /><i /><i /></span>
        </button>
        <button className={`tool-btn color-red${f.red ? ' active' : ''}`} title="红色边框" onClick={() => setColor(node.id, f.red ? 'none' : 'red')}>🔴</button>
        <button className={`tool-btn color-blue${f.blue ? ' active' : ''}`} title="蓝色边框" onClick={() => setColor(node.id, f.blue ? 'none' : 'blue')}>🔵</button>
        <button className="tool-btn todo" title="标记/取消 待续" onClick={() => toggleTodoNode(node.id)}>★</button>
        <button className="tool-btn toggle-ctrl" title="标记/取消 可控环节" onClick={() => applyLines((l, pr) => toggleControllable(l, pr, node.id), { autosave: true })}>✓</button>
        {node.children.length > 0 && node.parent !== null && (
          <button
            className={`tool-btn side-btn${f.sideLeft || f.sideRight ? ' active' : ''}`}
            title={f.sideLeft ? '横向在左侧（点击切到右侧）' : f.sideRight ? '横向在右侧（点击切回下方）' : '横向展开到左侧'}
            onClick={() => toggleNodeSide(node.id)}
          >{f.sideLeft ? '◀' : f.sideRight ? '▶' : '↔'}</button>
        )}
        {img && (
          <button
            className="tool-btn img-pos"
            title={f.imageTextAbove ? '说明放图下方' : '说明放图上方'}
            onClick={() => toggleImageTextAbove(node.id)}
          >⇅</button>
        )}
        <button className="tool-btn del" title="删除整棵子树" onClick={() => { anchorBesideCard(420); setConfirmDel(true) }}>✕</button>
      </div>

      {/* 左右侧 +：点哪边就在哪边新增分支（TB=左右缘；LR=上/下缘，与 〔左侧〕 语义同轴） */}
      <button
        className="side-add side-add-left" aria-label="左侧新增分支" title={dir === 'TB' ? '左侧横向新增分支' : '上方横向新增分支（左侧）'}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); setMenuOpen(false); addBlankChild(node.id, 'left') }}
      >＋</button>
      {!collapsed && !!sideCounts?.left && onToggleSide && (
        <button
          className={`side-fold side-fold-left${collapsedSides?.has('left') ? ' on' : ''}`}
          title={collapsedSides?.has('left') ? `展开左侧 ${sideCounts.left} 个分支` : `收起左侧 ${sideCounts.left} 个分支`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onToggleSide(node.id, 'left') }}
        >{collapsedSides?.has('left') ? `▸${sideCounts.left}` : '◂'}</button>
      )}
      <button
        className="side-add side-add-right" aria-label="右侧新增分支" title={dir === 'TB' ? '右侧横向新增分支' : '下方横向新增分支（右侧）'}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); setMenuOpen(false); addBlankChild(node.id, 'right') }}
      >＋</button>
      {!collapsed && !!sideCounts?.right && onToggleSide && (
        <button
          className={`side-fold side-fold-right${collapsedSides?.has('right') ? ' on' : ''}`}
          title={collapsedSides?.has('right') ? `展开右侧 ${sideCounts.right} 个分支` : `收起右侧 ${sideCounts.right} 个分支`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onToggleSide(node.id, 'right') }}
        >{collapsedSides?.has('right') ? `◂${sideCounts.right}` : '▸'}</button>
      )}

      <div className={`card-text${img ? ' card-text-image' : ''}`} style={{ textAlign }} onClick={(e) => {
          if (converge) {
            e.stopPropagation()
            if (convergeEligible) toggleConvergeNode(node.id)
            return
          }
          if (e.ctrlKey || e.metaKey || e.shiftKey) {
            toggleSelected(node.id)
            return
          }
          setSelectedId(node.id) // 单击只选中，不进入编辑
        }}
        onDoubleClick={() => { if (!converge) startEditing(node.id) }} // 双击才进入编辑
      >
        {f.pending && <span className="chip chip-ai">AI候选</span>}
        {f.backref && <span className="chip chip-backref">↩</span>}
        {f.todo && <span className="chip chip-todo">★待续</span>}
        {editing ? (
          <CardEditor
            node={node}
            onDone={() => { stopEditing(); focusCanvas() }}
          />
        ) : img ? (
          <>
            {f.imageTextAbove && captionNodes}
            {imgError
              ? <div className="card-image-missing">图片缺失：{img.path}</div>
              : (
                <img
                  className="card-image"
                  src={attachmentUrl(img.path)}
                  alt={img.alt}
                  draggable={false}
                  // 显示宽度不超过原图 1:1（自然宽可按卡片变宽而放大，但不越过原图像素；小图不拉伸居中）
                  style={naturalCssW ? { maxWidth: naturalCssW, alignSelf: 'center' } : undefined}
                  onLoad={(e) => { const w = e.currentTarget.naturalWidth; if (w > 0) setImgNaturalW(w) }}
                  onError={() => setImgError(true)}
                />
              )}
            {!f.imageTextAbove && captionNodes}
          </>
        ) : (
          <>
            <MarkdownText text={display} />
            {captionNodes}
          </>
        )}
      </div>

      {f.pending && (
        <div className="card-cand-actions">
          <button className="ok" onClick={(e) => { e.stopPropagation(); adoptCandidateNode(node.id) }}>✓ 采纳</button>
          <button className="no" onClick={(e) => { e.stopPropagation(); rejectCandidateNode(node.id) }}>✕ 不采纳</button>
        </div>
      )}

      {node.children.length > 0 && (
        <button className="collapse-btn" onClick={onToggle} title={collapsed ? '展开' : '折叠'}>
          {collapsed ? `▸ ${descendantCount}张已折叠` : '▾'}
        </button>
      )}
      {/* 下方单收按钮：仅当同时有横向分支时才有意义（否则与全收 ▾ 等价，避免两个 ▾ 挤在一起） */}
      {!collapsed && !!sideCounts?.down && !!sideCounts && (sideCounts.left > 0 || sideCounts.right > 0) && onToggleSide && (
        <button
          className={`collapse-btn side-fold-down${collapsedSides?.has('down') ? ' on' : ''}`}
          onClick={() => onToggleSide(node.id, 'down')}
          title={collapsedSides?.has('down') ? `展开下方 ${sideCounts.down} 个分支` : `收起下方 ${sideCounts.down} 个分支`}
        >{collapsedSides?.has('down') ? `▾${sideCounts.down}` : '▾˅'}</button>
      )}
      {f.controllable && !editing && <div className="controllable-tag">✓ 可控环节</div>}
      {label && (
        <div className="card-label">
          {f.aiOrigin && <span className="label-ai">✦</span>}
          {label}
        </div>
      )}
      {!editing && onResize && (
        <div className="card-resize" title={isImageNode ? '拖动调整卡片宽高（图片最大到原图 1:1）' : '拖动调整卡片宽高'} onMouseDown={startResize} />
      )}
      {node.annotations.length > 0 && (
        <button
          className="annotation-bubble"
          title="查看卡片附注"
          onClick={(e) => {
            e.stopPropagation()
            const r = cardRef.current?.getBoundingClientRect()
            setAnchor(r ? { x: r.right + 14, y: r.top } : { x: 40, y: 40 })
            setAnnotationsOpen(true)
          }}
        >
          💬 {node.annotations.length}
        </button>
      )}

      <button
        className="explain-down-btn"
        aria-label="⌄ 向下分叉"
        title="AI 解释：向下分叉（把这张卡里面是什么铺开）"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => { setMenuOpen(false); setExplainOpen(true) }}
      >⌄</button>
      <button className="plus-btn" aria-label="+" title="新增子卡片" onClick={() => { setMenuOpen(false); addBlankChild(node.id) }}>+</button>
      {hasSibling && (
        <button
          className={`converge-btn${converge?.anchorId === node.id ? ' active' : ''}`}
          aria-label="汇聚结点"
          title={converge?.anchorId === node.id ? '取消汇聚选择' : '生成汇聚结点（选择同级结点汇聚到下一层）'}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => {
            setMenuOpen(false)
            if (converge?.anchorId === node.id) cancelConverge()
            else startConverge(node.id)
          }}
        >汇</button>
      )}
      <button className="ai-btn" aria-label="✦ AI" title="AI 思考" onMouseDown={(e) => e.stopPropagation()} onClick={() => setMenuOpen((v) => !v)}>✦</button>
      {menuOpen && !isAdding && (
        <PlusMenu
          onReason={() => { setMenuOpen(false); setReasonOpen(true) }}
          onCheck={() => { setMenuOpen(false); void aiCheck(node.id) }}
          onClose={() => setMenuOpen(false)}
          aiBusy={aiBusy}
          anchor={popupAnchor}
        />
      )}
      {explainOpen && (
        <ExplainDialog mode="down" nodeId={node.id} anchor={popupAnchor} onClose={() => setExplainOpen(false)} />
      )}
      {regenMatch && (
        <button
          className="regen-badge"
          aria-label="↻ 重新生成"
          title="重新生成这个中间结点（可附注告诉 AI 哪里不对）"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => { setMenuOpen(false); setRegenOpen(true) }}
        >↻</button>
      )}
      {regenOpen && regenMatch && (
        <DialogShell anchor={popupAnchor} onClose={() => setRegenOpen(false)} className="explain-modal" width={420}>
          <h4>↻ 重新生成中间结点</h4>
          <p className="move-current">上一版哪里不对？告诉 AI（可空）</p>
          <textarea
            className="reason-prompt"
            autoFocus
            value={regenNote}
            onChange={(e) => setRegenNote(e.target.value)}
            placeholder="例：太抽象，从物理距离讲起"
          />
          <div className="modal-actions">
            <button onClick={() => setRegenOpen(false)}>取消</button>
            <button
              className="primary"
              onClick={() => { void aiExplainRegen(regenNote.trim() || undefined); setRegenOpen(false) }}
            >↻ 重新生成</button>
          </div>
        </DialogShell>
      )}
      {isAdding && (
        <InlineAdd
          anchor={popupAnchor}
          onSubmit={(text, fork) => submitAdd(text, fork)}
          onCancel={() => cancelAdd()}
        />
      )}

      {confirmDel && (
        <ConfirmDialog
          title={selectedIds.length > 1 && selectedIds.includes(node.id) ? '删除选中的结点' : '删除整棵子树'}
          message={
            selectedIds.length > 1 && selectedIds.includes(node.id)
              ? `将删除选中的 ${selectedIds.length} 个结点及其子树，共 ${previewMultiRemovalCount(selectedIds)} 行，确认？`
              : `将删除「${display.slice(0, 24)}」及其全部后代，共 ${previewRemovalCount(node.id)} 行（含续行/标签），确认？`
          }
          anchor={anchor ?? undefined}
          onConfirm={() => {
            if (selectedIds.length > 1 && selectedIds.includes(node.id)) {
              applyLines((l, pr) => deleteNodes(l, pr, selectedIds).lines, { autosave: true })
            } else {
              applyLines((l, pr) => deleteSubtree(l, pr, node.id).lines, { autosave: true })
            }
            setConfirmDel(false)
          }}
          onCancel={() => setConfirmDel(false)}
        />
      )}

      {ctx && !moveOpen && createPortal(
        <div
          className="card-ctx-menu"
          style={{ left: Math.min(ctx.x, window.innerWidth - 220), top: Math.min(ctx.y, window.innerHeight - 120) }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {selectedIds.length > 1 && selectedIds.includes(node.id) ? (
            <button onClick={() => { setCtx(null); setConfirmDel(true) }}>
              🗑 删除选中的 {selectedIds.length} 个结点（含子树）
            </button>
          ) : (
            <>
              <button onClick={() => { setCtx(null); setMoveOpen(true) }}>↕ 调整位置…</button>
              <button
                disabled={node.depth < 0}
                onClick={() => { setCtx(null); setSplitConfirm(true) }}
                title={node.depth < 0 ? '根结点不能分离' : '脱离当前树，成为新树的根'}
              >
                ⤴ 分离为新树
              </button>
              <button onClick={() => { setCtx(null); setMergeOpen(true) }}>⇄ 合并到其他树…</button>
              <button onClick={() => { setCtx(null); setConfirmDel(true) }}>🗑 删除整棵子树</button>
            </>
          )}
        </div>,
        document.body,
      )}
      {moveOpen && <MoveNodeDialog nodeId={node.id} anchor={anchor ?? undefined} onClose={() => setMoveOpen(false)} />}
      {mergeOpen && <MergeNodeDialog nodeId={node.id} anchor={anchor ?? undefined} onClose={() => setMergeOpen(false)} />}
      {splitConfirm && (
        <ConfirmDialog
          title="分离为新树"
          message={`将把「${display.slice(0, 24)}」及其子树从当前树移出，作为文末新树，确认？`}
          confirmText="确认分离"
          anchor={anchor ?? undefined}
          onConfirm={() => {
            splitNodeToNewTree(node.id)
            setSplitConfirm(false)
          }}
          onCancel={() => setSplitConfirm(false)}
        />
      )}
      {annotationsOpen && (
        <AnnotationPanel nodeId={node.id} anchor={anchor ?? undefined} onClose={() => setAnnotationsOpen(false)} />
      )}
      {reasonOpen && (
        <ReasonPromptDialog nodeId={node.id} anchor={anchor ?? undefined} onClose={() => setReasonOpen(false)} />
      )}
    </div>
  )
}

// 预览删除数量（纯计算，不落盘；结点已失效时返回 0）
function previewRemovalCount(nodeId: string): number {
  const { lines, pr } = useAppStore.getState()
  if (!pr || !getNode(pr, nodeId)) return 0
  try {
    return deleteSubtree(lines, pr, nodeId).removed
  } catch {
    return 0
  }
}

function previewMultiRemovalCount(ids: string[]): number {
  const { lines, pr } = useAppStore.getState()
  if (!pr) return 0
  try {
    return deleteNodes(lines, pr, ids).removed
  } catch {
    return 0
  }
}

// 就地编辑器：初始值=去标记文本；Enter 保存（补回标记），Esc 取消
/**
 * 箭头开启下一行：A → B 显示为 A / → B。
 * ↓ 右侧内容再下一行：↓ C 显示为 ↓ / C。
 * 只对「行内」箭头插入断行：已经以箭头开头的行原样保留；手动换行不会被合并。
 */
function breakArrows(text: string): string {
  return text
    .split(/\r?\n/) // 先尊重用户已有换行
    .flatMap((line) => splitLineArrows(line))
    .join('\n')
}

function splitLineArrows(line: string): string[] {
  const trimmed = line.trim()
  if (!trimmed) return [line] // 空白行原样保留（含 NBSP），不要 trim 成空串
  // 行首已经是箭头：保持原样（用户自己排的）
  if (/^(?:→|↓|👉|👇)/.test(trimmed)) {
    const m = /^↓\s*(.*)$/.exec(trimmed)
    return m && m[1].trim() ? ['↓', m[1].trim()] : [trimmed]
  }
  const parts = trimmed.split(/(?=\s*(?:→|↓|👉|👇))/).map((s) => s.trim()).filter(Boolean)
  const out: string[] = []
  for (const seg of parts) {
    const m = /^↓\s*(.*)$/.exec(seg)
    if (m && m[1].trim()) out.push('↓', m[1].trim())
    else out.push(seg)
  }
  return out
}

function CardEditor({ node, onDone }: { node: TreeNode; onDone: () => void }) {
  const { applyLines, lines, filePath } = useAppStore(useShallow((s) => ({ applyLines: s.applyLines, lines: s.lines, filePath: s.filePath })))
  const main = unprotectContentLine(stripNodeDecorations(node.text).replace(/\s+$/, ''))
  const cont = node.contLines.map((i) =>
    unprotectContentLine((lines[i]?.replace(/^[ \t│　]+/, '') ?? '').replace(/\s+$/, '')),
  )
  const initial = [main, ...cont].join('\n')
  const [text, setText] = useState(initial)
  const cancelledRef = useRef(false)
  const committedRef = useRef(false)
  const aliveRef = useRef(true)
  useEffect(() => () => { aliveRef.current = false }, [])

  // 编辑框内粘贴剪贴板图片：上传到 attachments/ 后在光标处插入 Markdown 图片引用
  const pasteImage = (ta: HTMLTextAreaElement, file: File) => {
    const start = ta.selectionStart ?? ta.value.length
    const end = ta.selectionEnd ?? start
    const startedIn = filePath
    void (async () => {
      const res = await uploadPastedImage(file)
      if (!aliveRef.current) return
      if (!res.ok) {
        useAppStore.setState({ error: `attachment:${res.code}` })
        return
      }
      if (useAppStore.getState().filePath !== startedIn) {
        useAppStore.setState({ error: 'attachment:file-switched' })
        return
      }
      const ref = `![](${res.path})`
      setText((prev) => {
        const s = Math.min(start, prev.length)
        const e = Math.min(end, prev.length)
        return prev.slice(0, s) + ref + prev.slice(e)
      })
      requestAnimationFrame(() => {
        if (!aliveRef.current) return
        ta.focus()
        const pos = Math.min(start, ta.value.length) + ref.length
        ta.setSelectionRange(pos, pos)
      })
    })()
  }

  const commit = () => {
    if (committedRef.current) return
    committedRef.current = true
    if (text.trim() && text !== initial) {
      applyLines((l, pr) => updateNodeContent(l, pr, node.id, text), { autosave: true })
    }
  }

  // Ctrl/Cmd+B：对选中内容加粗（再按一次取消）
  const toggleBold = (ta: HTMLTextAreaElement) => {
    const value = ta.value
    const start = ta.selectionStart
    const end = ta.selectionEnd
    if (start === end) {
      const next = value.slice(0, start) + '****' + value.slice(end)
      setText(next)
      requestAnimationFrame(() => { ta.setSelectionRange(start + 2, start + 2); ta.focus() })
      return
    }
    const before = value.slice(0, start)
    const selected = value.slice(start, end)
    const after = value.slice(end)
    let next: string
    let selStart: number
    let selEnd: number
    if (before.endsWith('**') && after.startsWith('**')) {
      next = before.slice(0, -2) + selected + after.slice(2)
      selStart = start - 2
      selEnd = end - 2
    } else if (selected.startsWith('**') && selected.endsWith('**') && selected.length >= 4) {
      next = before + selected.slice(2, -2) + after
      selStart = start
      selEnd = end - 4
    } else {
      next = before + '**' + selected + '**' + after
      selStart = start + 2
      selEnd = end + 2
    }
    setText(next)
    requestAnimationFrame(() => { ta.setSelectionRange(selStart, selEnd); ta.focus() })
  }
  // Ctrl/Cmd+U：对选中内容加下划线（<u> 包裹，再按一次取消）
  const toggleUnderline = (ta: HTMLTextAreaElement) => {
    const value = ta.value
    const start = ta.selectionStart
    const end = ta.selectionEnd
    if (start === end) {
      const next = value.slice(0, start) + '<u></u>' + value.slice(end)
      setText(next)
      requestAnimationFrame(() => { ta.setSelectionRange(start + 3, start + 3); ta.focus() })
      return
    }
    const before = value.slice(0, start)
    const selected = value.slice(start, end)
    const after = value.slice(end)
    let next: string
    let selStart: number
    let selEnd: number
    if (before.endsWith('<u>') && after.startsWith('</u>')) {
      next = before.slice(0, -3) + selected + after.slice(4)
      selStart = start - 3
      selEnd = end - 3
    } else if (selected.startsWith('<u>') && selected.endsWith('</u>') && selected.length >= 7) {
      next = before + selected.slice(3, -4) + after
      selStart = start
      selEnd = end - 7
    } else {
      next = before + '<u>' + selected + '</u>' + after
      selStart = start + 3
      selEnd = end + 3
    }
    setText(next)
    requestAnimationFrame(() => { ta.setSelectionRange(selStart, selEnd); ta.focus() })
  }
  // Ctrl/Cmd+I：对选中内容加斜体（Markdown *…*，再按一次取消；注意与 **加粗** 区分）
  const toggleItalic = (ta: HTMLTextAreaElement) => {
    const value = ta.value
    const start = ta.selectionStart
    const end = ta.selectionEnd
    if (start === end) {
      // 空选区：插入 ** 并把光标放在中间（继续输入即为 *斜体*）
      const next = value.slice(0, start) + '**' + value.slice(end)
      setText(next)
      requestAnimationFrame(() => { ta.setSelectionRange(start + 1, start + 1); ta.focus() })
      return
    }
    const before = value.slice(0, start)
    const selected = value.slice(start, end)
    const after = value.slice(end)
    const trailingStars = /\*+$/.exec(before)?.[0].length ?? 0
    const leadingStars = /^\*+/.exec(after)?.[0].length ?? 0
    const selLead = /^\*+/.exec(selected)?.[0].length ?? 0
    const selTrail = /\*+$/.exec(selected)?.[0].length ?? 0
    // 奇数个 * 才含斜体（1=斜体，3=粗斜体；2=仅加粗）
    const wrappedOutside = trailingStars > 0 && leadingStars > 0 && trailingStars % 2 === 1 && leadingStars % 2 === 1
    const wrappedInside = selected.length >= 2 && selLead > 0 && selTrail > 0 && selLead % 2 === 1 && selTrail % 2 === 1
    let next: string
    let selStart: number
    let selEnd: number
    if (wrappedOutside) {
      next = before.slice(0, -1) + selected + after.slice(1)
      selStart = start - 1
      selEnd = end - 1
    } else if (wrappedInside) {
      next = before + selected.slice(1, -1) + after
      selStart = start
      selEnd = end - 2
    } else {
      next = before + '*' + selected + '*' + after
      selStart = start + 1
      selEnd = end + 1
    }
    setText(next)
    requestAnimationFrame(() => { ta.setSelectionRange(selStart, selEnd); ta.focus() })
  }
  return (
    <textarea
      className="card-edit"
      autoFocus
      style={{ height: '100%', minHeight: 0 }}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onPaste={(e) => {
        const file = clipboardImageFile(e.clipboardData)
        if (!file) return // 非图片（文本）粘贴保持原生
        e.preventDefault()
        pasteImage(e.currentTarget, file)
      }}
      onDoubleClick={(e) => { e.stopPropagation(); commit(); onDone() }} // 再次双击退出编辑
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return // 中文输入法选词回车
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
          e.preventDefault()
          toggleBold(e.currentTarget)
          return
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
          e.preventDefault()
          toggleItalic(e.currentTarget)
          return
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'u') {
          e.preventDefault()
          toggleUnderline(e.currentTarget)
          return
        }
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          commit()
          onDone()
        }
        if (e.key === 'Escape') {
          cancelledRef.current = true
          onDone()
        }
      }}
      onBlur={() => {
        if (!cancelledRef.current) commit()
        onDone()
      }}
    />
  )
}