// 调整结点位置：同层排序 / 移到上一层 / 移到下一层；选中目标结点（编号）后移到它左边
import { useState } from 'react'
import { useAppStore } from '../store'
import { getNode, type TreeNode } from '../lib/tree'
import { nodeLabels, isDescendantOf } from '../lib/lineOps'

type Mode = 'same' | 'up' | 'down'

export default function MoveNodeDialog({ nodeId, onClose }: { nodeId: string; onClose: () => void }) {
  const { pr, moveNodeTo } = useAppStore()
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

  const initial: Mode = same.length > 0 ? 'same' : up.length > 0 ? 'up' : 'down'
  const [mode, setMode] = useState<Mode>(initial)
  const [target, setTarget] = useState<string | null>(null)

  const list: TreeNode[] = mode === 'same' ? same : mode === 'up' ? up : down
  const canMove = target !== null

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal move-modal" onClick={(e) => e.stopPropagation()}>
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
        </div>

        <div className="move-hint">
          {mode === 'same' && '选择同层的某个结点，移到它左边。'}
          {mode === 'up' && '选择上一层的结点，移到它左边；或作为新的根追加到末尾。'}
          {mode === 'down' && '选择下一层的结点，移到它左边（不能移进自己的子树）。'}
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

        <div className="modal-actions">
          <button onClick={onClose}>取消</button>
          <button
            className="primary"
            disabled={!canMove}
            onClick={() => {
              if (target === null) return
              moveNodeTo(node.id, target === 'ROOT_END' ? null : target)
              onClose()
            }}
          >
            移动
          </button>
        </div>
      </div>
    </div>
  )
}
