// 卡片：一个推理步骤。
// 交互：hover 显示「+」（加分叉）与「✕」（删除整子树，需确认）；点文本就地编辑（保留行尾标记）；
// 角标 ✓ 切换可控环节；折叠钮收起/展开子树。
import { useState, useEffect, useRef, memo } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import type { TreeNode } from '../lib/tree'
import type { PositionedNode } from '../lib/layout'
import { useAppStore, focusCanvas } from '../store'
import { getNode } from '../lib/tree'
import { updateNodeContent, deleteSubtree, deleteNodes, toggleControllable, FORK_LABELS, unprotectContentLine } from '../lib/lineOps'
import type { CardColor, CardAlign } from '../lib/lineOps'
import PlusMenu from './PlusMenu'
import InlineAdd from './InlineAdd'
import ConfirmDialog from './ConfirmDialog'
import MoveNodeDialog from './MoveNodeDialog'
import MergeNodeDialog from './MergeNodeDialog'
import MarkdownText from './MarkdownText'
import AnnotationPanel from './AnnotationPanel'
import ReasonPromptDialog from './ReasonPromptDialog'

// 性能：拖动/平移时只有位置变化的卡片重渲染；node 不变则跳过
const MemoCard = memo(Card, (a, b) =>
  a.node === b.node &&
  a.label === b.label &&
  a.collapsed === b.collapsed &&
  a.descendantCount === b.descendantCount &&
  a.pos.x === b.pos.x && a.pos.y === b.pos.y &&
  a.pos.w === b.pos.w && a.pos.h === b.pos.h,
)
export default MemoCard

function Card({
  node,
  pos,
  label,
  collapsed,
  descendantCount,
  onToggle,
  onResize,
}: {
  node: TreeNode
  pos: PositionedNode
  label?: string
  collapsed: boolean
  descendantCount: number
  onToggle: () => void
  onResize?: (size: { w: number; h: number }) => void
}) {
  const { applyLines, aiReason, aiCheck, aiBusy, selectedId, selectedIds, setSelectedId, toggleSelected, editingId, startEditing, stopEditing, addingTo, beginAdd, cancelAdd, submitAdd, toggleTodoNode, lines, splitNodeToNewTree, setColor } = useAppStore(useShallow((s) => ({
    applyLines: s.applyLines, aiReason: s.aiReason, aiCheck: s.aiCheck, aiBusy: s.aiBusy,
    selectedId: s.selectedId, selectedIds: s.selectedIds, setSelectedId: s.setSelectedId,
    toggleSelected: s.toggleSelected, editingId: s.editingId, startEditing: s.startEditing,
    stopEditing: s.stopEditing, addingTo: s.addingTo, beginAdd: s.beginAdd,
    cancelAdd: s.cancelAdd, submitAdd: s.submitAdd, toggleTodoNode: s.toggleTodoNode,
    lines: s.lines, splitNodeToNewTree: s.splitNodeToNewTree, setColor: s.setColor,
  })))
  const [menuOpen, setMenuOpen] = useState(false)
  const editing = editingId === node.id
  const [confirmDel, setConfirmDel] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [splitConfirm, setSplitConfirm] = useState(false)
  const [annotationsOpen, setAnnotationsOpen] = useState(false)
  const [reasonOpen, setReasonOpen] = useState(false)
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null)
  const [liveSize, setLiveSize] = useState<{ w: number; h: number } | null>(null)
  const liveRef = useRef<{ w: number; h: number } | null>(null)
  const isAdding = addingTo?.anchorId === node.id

  const startResize = (e: React.MouseEvent) => {
    if (!onResize) return
    e.preventDefault()
    e.stopPropagation()
    const start = { x: e.clientX, y: e.clientY, w: pos.w, h: pos.h }
    const move = (ev: MouseEvent) => {
      const size = {
        w: Math.max(180, Math.round(start.w + ev.clientX - start.x)),
        h: Math.max(60, Math.round(start.h + ev.clientY - start.y)),
      }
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
  const cls = [
    'card',
    node.depth < 0 ? 'card-root' : '',
    f.pending ? 'card-pending' : '',
    f.controllable ? 'card-controllable' : '',
    f.warn ? 'card-warn' : '',
    f.red ? 'card-red' : '',
    f.blue ? 'card-blue' : '',
    selectedId === node.id || selectedIds.includes(node.id) ? 'card-selected' : '',
  ].filter(Boolean).join(' ')
  // 展示文本：去掉行内标记；箭头开启下一行（手动换行不合并、不改写）
  const display = breakArrows(node.text
    .replace(/^❓\s*/, '')
    .replace(/\s*(?:🔴|🔵)/g, '')
    .replace(/\s*✦\s*/g, ' ')
    .replace(/\s*✓可控\s*/g, ' ')
    .replace(/\s*★待续\s*/g, ' ')
    .replace(/\s*〔居中〕/g, '')
    .replace(/\s*〔右对齐〕/g, '')
    .trim())
  const textAlign: 'left' | 'center' | 'right' = f.alignCenter ? 'center' : f.alignRight ? 'right' : 'left'

  return (
    <div
      ref={cardRef}
      className={cls}
      style={{
        left: pos.x,
        top: pos.y,
        width: liveSize?.w ?? pos.w,
        height: liveSize?.h ?? pos.h,
      }}
      data-node-id={node.id}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        // 右键的结点不在多选集合里 → 切回单选；已在集合里 → 保留多选
        if (!selectedIds.includes(node.id)) setSelectedId(node.id)
        setCtx({ x: e.clientX, y: e.clientY })
        // 所有节点级弹窗统一贴结点：标准锚点（右侧优先，空间不足放左侧）
        const r = cardRef.current?.getBoundingClientRect()
        const x = r ? (r.right + 14 + 540 < window.innerWidth ? r.right + 14 : Math.max(8, r.left - 540)) : 40
        setAnchor({ x, y: r ? Math.max(8, r.top) : 40 })
      }}
    >
      <div className="card-tools">
        <button className={`tool-btn color-red${f.red ? ' active' : ''}`} title="红色边框" onClick={() => setColor(node.id, f.red ? 'none' : 'red')}>🔴</button>
        <button className={`tool-btn color-blue${f.blue ? ' active' : ''}`} title="蓝色边框" onClick={() => setColor(node.id, f.blue ? 'none' : 'blue')}>🔵</button>
        <button className="tool-btn todo" title="标记/取消 待续" onClick={() => toggleTodoNode(node.id)}>★</button>
        <button className="tool-btn toggle-ctrl" title="标记/取消 可控环节" onClick={() => applyLines((l, pr) => toggleControllable(l, pr, node.id), { autosave: true })}>✓</button>
        <button className="tool-btn del" title="删除整棵子树" onClick={() => setConfirmDel(true)}>✕</button>
      </div>

      <div className="card-text" style={{ textAlign }} onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) {
            toggleSelected(node.id)
            return
          }
          setSelectedId(node.id) // 单击只选中，不进入编辑
        }}
        onDoubleClick={() => startEditing(node.id)} // 双击才进入编辑
      >
        {f.pending && <span className="chip chip-ai">AI候选</span>}
        {f.backref && <span className="chip chip-backref">↩</span>}
        {f.todo && <span className="chip chip-todo">★待续</span>}
        {editing ? (
          <CardEditor
            node={node}
            minHeight={Math.max(54, pos.h - (node.depth >= 0 ? 110 : 76))}
            onDone={() => { stopEditing(); focusCanvas() }}
          />
        ) : (
          <MarkdownText text={display} />
        )}
        {!editing && node.contLines.map((i) => (
          <div className="card-cont" key={i}>
            <MarkdownText text={breakArrows((lines[i]?.replace(/^[ \t│　]+/, '') ?? '').replace(/\s*✦\s*/g, ' '))} />
          </div>
        ))}
      </div>

      {node.children.length > 0 && (
        <button className="collapse-btn" onClick={onToggle} title={collapsed ? '展开' : '折叠'}>
          {collapsed ? `▸ ${descendantCount}张已折叠` : '▾'}
        </button>
      )}
      {f.controllable && !editing && <div className="controllable-tag">✓ 可控环节</div>}
      {label && (
        <div className="card-label">
          {f.aiOrigin && <span className="label-ai">✦</span>}
          {label}
        </div>
      )}
      {!editing && onResize && (
        <div className="card-resize" title="拖动调整卡片宽高" onMouseDown={startResize} />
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

      <button className="plus-btn" aria-label="+" onClick={() => setMenuOpen((v) => !v)}>+</button>
      {menuOpen && !isAdding && (
        <PlusMenu
          onManual={() => { setMenuOpen(false); beginAdd('child', node.id) }}
          onReason={() => { setMenuOpen(false); setReasonOpen(true) }}
          onCheck={() => { setMenuOpen(false); void aiCheck(node.id) }}
          onClose={() => setMenuOpen(false)}
          aiBusy={aiBusy}
        />
      )}
      {isAdding && (
        <InlineAdd
          onSubmit={(text, fork) => submitAdd(text, fork)}
          onCancel={() => cancelAdd()}
        />
      )}

      {confirmDel && (
        <ConfirmDialog
          title={selectedIds.length > 1 && selectedIds.includes(node.id) ? '删除选中的结点' : '删除整棵子树'}
          message={
            selectedIds.length > 1 && selectedIds.includes(node.id)
              ? `将删除选中的 ${selectedIds.length} 个结点及其子树，共 N 行，确认？`.replace('N', String(previewMultiRemovalCount(selectedIds)))
              : `将删除「${display.slice(0, 24)}」及其全部后代，共 N 行（含续行/标签），确认？`.replace('N', String(previewRemovalCount(node.id)))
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
  if (!trimmed) return ['']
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

function CardEditor({ node, minHeight, onDone }: { node: TreeNode; minHeight: number; onDone: () => void }) {
  const { applyLines, lines } = useAppStore(useShallow((s) => ({ applyLines: s.applyLines, lines: s.lines })))
  const main = unprotectContentLine(node.text
    .replace(/^❓\s*/, '')
    .replace(/\s*(?:🔴|🔵)/g, '')
    .replace(/\s*✦\s*/g, ' ')
    .replace(/\s*✓可控\s*/g, ' ')
    .replace(/\s*★待续\s*/g, ' ')
    .replace(/\s*〔居中〕/g, '')
    .replace(/\s*〔右对齐〕/g, '')
    .replace(/\s+$/, ''))
  const cont = node.contLines.map((i) =>
    unprotectContentLine((lines[i]?.replace(/^[ \t│　]+/, '') ?? '').replace(/\s+$/, '')),
  )
  const initial = [main, ...cont].join('\n')
  const initialLabel = node.edgeLabel ?? ''
  const initialAlign: CardAlign = node.flags.alignCenter ? 'center' : node.flags.alignRight ? 'right' : 'left'
  const [text, setText] = useState(initial)
  const [label, setLabel] = useState(initialLabel)
  const [align, setAlign] = useState<CardAlign>(initialAlign)
  const labelOptions = Array.from(new Set([...FORK_LABELS, ...(initialLabel ? [initialLabel] : [])]))

  const commit = () => {
    const labelArg = label !== initialLabel ? (label || null) : undefined
    const alignArg = align !== initialAlign ? align : undefined
    if ((text.trim() && text !== initial) || labelArg !== undefined || alignArg !== undefined) {
      applyLines((l, pr) => updateNodeContent(l, pr, node.id, text, labelArg, alignArg), { autosave: true })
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
  return (
    <>
      <textarea
        className="card-edit"
        autoFocus
        style={{ minHeight }}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onDoubleClick={(e) => { e.stopPropagation(); commit(); onDone() }} // 再次双击退出编辑
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
            e.preventDefault()
            toggleBold(e.currentTarget)
            return
          }
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            commit()
            onDone()
          }
          if (e.key === 'Escape') {
            onDone()
          }
        }}
        onBlur={(e) => {
          // 焦点移到同一编辑区的分叉标签下拉框：不退出
          if ((e.relatedTarget as HTMLElement | null)?.closest('.edge-label-row')) return
          commit()
          onDone()
        }}
      />
      {node.depth >= 0 && (
        <div className="edge-label-row">
          <span>分叉标签</span>
          <select
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={() => commit()}
          >
            <option value="">无</option>
            {labelOptions.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </div>
      )}
      <div className="edge-label-row">
        <span>对齐</span>
        <select
          value={align}
          onChange={(e) => setAlign(e.target.value as CardAlign)}
          onBlur={() => commit()}
        >
          <option value="left">居左</option>
          <option value="center">居中</option>
          <option value="right">居右</option>
        </select>
      </div>
    </>
  )
}
