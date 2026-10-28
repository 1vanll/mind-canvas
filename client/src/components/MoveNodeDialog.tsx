// 调整结点位置：同层排序 / 移到上一层 / 移到下一层 / 增加一层（吸收原兄弟）
// 目标结点显示编号（L0、L1-a…），可选择挂到它左边或右边；上一层还可作为根追加。
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useAppStore } from '../store'
import { getNode, type TreeNode } from '../lib/tree'
import { nodeLabels, isDescendantOf, type MoveSide } from '../lib/lineOps'

type Mode = 'same' | 'up' | 'down' | 'absorb'

export default function MoveNodeDialog({ nodeId, anchor, onClose }: { nodeId: string; anchor?: { x: number; y: number }; onClose: () => void }) {
  const { pr, moveNodeTo, absorbSiblingsOf } = useAppStore()
  const node = pr ? getNode(pr, nodeId) : undefined
  if (!pr || !node) return null

  const block = pr.blocks[node.blockIndex]
  const labels = nodeLabels(pr)
  const siblings = node.parent
    ? getNode(pr, node.parent)?.children.map((id) => getNode(pr, id)!).filter(Boolean) ?? []
    : block.roots.map((id) => getNode(pr, id)!).filter(Boolean)
  const same = siblings.filter((n) => n.id !== node.id)
  const up = node.depth >= 0 ? block.nodes.filter((n) => n.depth === node.depth - 1) : []
  const down = block.nodes.filter((n) => n.depth === node.depth + 1 && !isDescendantOf(pr, node.id, n.id))
  const absorbable = !!node.parent && same.length > 0

  const initial: Mode = same.length > 0 ? 'same' : up.length > 0 ? 'up' : 'down'
  const [mode, setMode] = useState<Mode>(initial)
  const [target, setTarget] = useState<string | null>(null)
  const [side, setSide] = useState<MoveSide>('left')

  const list: TreeNode[] = mode === 'same' ? same : mode === 'up' ? up : mode === 'down' ? down : []
  const canMove = mode === 'absorb' ? absorbable : target !== null

  return createPortal(
    <div className={anchor ? 'move-layer' : 'modal-overlay'} onClick={onClose}>
      <div
        className={`modal move-modal${anchor ? ' move-popover' : ''}`}
        style={anchor ? {
          position: 'fixed',
          left: Math.max(8, Math.min(anchor.x, window.innerWidth - 540)),
          top: Math.max(8, Math.min(anchor.y, window.innerHeight - 420)),
          maxHeight: 'calc(100vh - 24px)',
          overflowY: 'auto',
        } : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <h4>调整位置</h4>
        <p className="move-current">
          <b>{labels.get(node.id)}</b> {node.text.replace(/^❓\s*/, '').slice(0, 40)}
        </p>

        <div className="move-tabs">
          <button className={mode === 'same' ? 'on' : ''} disabled={same.length === 0} onClick={() => { setMode('same'); setTarget(null) }}>
            同层排序
          </button>
          <button className={mode === 'up' ? 'on' : ''} disabled={node.depth < 0} onClick={() => { setMode('up'); setTarget(null) }}>
            移到上一层
          </button>
          <button className={mode === 'down' ? 'on' : ''} disabled={down.length === 0} onClick={() => { setMode('down'); setTarget(null) }}>
            移到下一层
          </button>
          <button className={mode === 'absorb' ? 'on' : ''} disabled={!absorbable} onClick={() => { setMode('absorb'); setTarget(null) }}>
            增加一层
          </button>
        </div>

        <div className="move-hint">
          {mode === 'same' && '选择同层的某个结点，移到它左边或右边。'}
          {mode === 'up' && '选择上一层的结点，移到它左边或右边；或作为新的根追加到末尾。'}
          {mode === 'down' && '选择下一层的结点，移到它左边或右边（不能移进自己的子树）。'}
          {mode === 'absorb' && `「${node.text.replace(/^❓\s*/, '').slice(0, 18)}」留在父结点下，把 ${same.length} 个原兄弟收为它的子结点（原有子结点保留在前）。`}
        </div>

        {mode !== 'absorb' && (
          <>
            <div className="side-toggle">
              <span>挂在目标</span>
              <button className={side === 'left' ? 'on' : ''} onClick={() => setSide('left')}>左边</button>
              <button className={side === 'right' ? 'on' : ''} onClick={() => setSide('right')}>右边</button>
            </div>

            <div className="move-list">
              {mode === 'up' && (
                <button className={`move-item${target === 'ROOT_END' ? ' selected' : ''}`} onClick={() => setTarget('ROOT_END')}>
                  <b>根</b>
                  <span>作为根结点追加到本块末尾</span>
                </button>
              )}
              {list.map((n) => (
                <button
                  key={n.id}
                  className={`move-item${target === n.id ? ' selected' : ''}`}
                  onClick={() => setTarget(n.id)}
                >
                  <b>{labels.get(n.id)}</b>
                  <span>{n.text.replace(/^❓\s*/, '').slice(0, 44)}</span>
                </button>
              ))}
              {list.length === 0 && mode !== 'up' && <div className="move-empty">该层没有可选结点</div>}
            </div>
          </>
        )}

        <div className="modal-actions">
          <button onClick={onClose}>取消</button>
          <button
            className="primary"
            disabled={!canMove}
            onClick={() => {
              if (mode === 'absorb') {
                absorbSiblingsOf(node.id)
              } else {
                if (target === null) return
                moveNodeTo(node.id, target === 'ROOT_END' ? null : target, side)
              }
              onClose()
            }}
          >
            {mode === 'absorb' ? '增加一层' : '移动'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
