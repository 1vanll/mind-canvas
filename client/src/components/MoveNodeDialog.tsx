// 调整结点位置：同层排序 / 移到上一层 / 移动到任意结点（左侧展开/右侧展开/下方/同级前/同级后） / 增加一层（吸收原兄弟）
// 目标结点显示编号（L0、L1-a…）；同层/上一层可选左右（同级前后），「移动到…」可选横向展开、子结点或同级前后。
import { useState } from 'react'
import { useAppStore } from '../store'
import { getNode, type TreeNode } from '../lib/tree'
import { nodeLabels, isDescendantOf, type MoveSide, type MovePlacement } from '../lib/lineOps'
import DialogShell from './DialogShell'

type Mode = 'same' | 'up' | 'any' | 'absorb'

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
  // 移动到任意结点：当前树内除自己与自己的后代外的全部结点（父结点也可选：左/右=升为同级）
  const any = block.nodes.filter((n) => n.id !== node.id && !isDescendantOf(pr, node.id, n.id))
  const absorbable = !!node.parent && same.length > 0

  const initial: Mode = same.length > 0 ? 'same' : up.length > 0 ? 'up' : any.length > 0 ? 'any' : 'absorb'
  const [mode, setMode] = useState<Mode>(initial)
  const [target, setTarget] = useState<string | null>(null)
  const [placement, setPlacement] = useState<MovePlacement>('left')

  const list: TreeNode[] = mode === 'same' ? same : mode === 'up' ? up : mode === 'any' ? any : []
  const canMove = mode === 'absorb' ? absorbable : target !== null

  return (
    <DialogShell anchor={anchor} onClose={onClose} className="move-modal" width={520}>
        <h4>调整位置</h4>
        <p className="move-current">
          <b>{labels.get(node.id)}</b> {node.text.replace(/^❓\s*/, '').slice(0, 40)}
        </p>

        <div className="move-tabs">
          <button className={mode === 'same' ? 'on' : ''} disabled={same.length === 0} onClick={() => { setMode('same'); setTarget(null); setPlacement('left') }}>
            同层排序
          </button>
          <button className={mode === 'up' ? 'on' : ''} disabled={node.depth < 0} onClick={() => { setMode('up'); setTarget(null); setPlacement('left') }}>
            移到上一层
          </button>
          <button className={mode === 'any' ? 'on' : ''} disabled={any.length === 0} onClick={() => { setMode('any'); setTarget(null); setPlacement('left') }}>
            移动到…
          </button>
          <button className={mode === 'absorb' ? 'on' : ''} disabled={!absorbable} onClick={() => { setMode('absorb'); setTarget(null); setPlacement('left') }}>
            增加一层
          </button>
        </div>

        <div className="move-hint">
          {mode === 'same' && '选择同层的某个结点，移到它左边或右边。'}
          {mode === 'up' && '选择上一层的结点，移到它左边或右边；或作为新的根追加到末尾。'}
          {mode === 'any' && '选择任意结点（自己的子树除外）：横向展开到它的左侧/右侧（与它同行），作为它的下方子结点，或放到它的同级前面/后面。'}
          {mode === 'absorb' && `「${node.text.replace(/^❓\s*/, '').slice(0, 18)}」留在父结点下，把 ${same.length} 个原兄弟收为它的子结点（原有子结点保留在前）。`}
        </div>

        {mode !== 'absorb' && (
          <>
            {mode === 'any' ? (
              <>
                <div className="side-toggle">
                  <span>挂在目标</span>
                  <button className={placement === 'side-left' ? 'on' : ''} onClick={() => setPlacement('side-left')}>左侧展开</button>
                  <button className={placement === 'side-right' ? 'on' : ''} onClick={() => setPlacement('side-right')}>右侧展开</button>
                  <button className={placement === 'child' ? 'on' : ''} onClick={() => setPlacement('child')}>下面</button>
                </div>
                <div className="side-toggle">
                  <span>或放同级</span>
                  <button className={placement === 'left' ? 'on' : ''} onClick={() => setPlacement('left')}>目标左边</button>
                  <button className={placement === 'right' ? 'on' : ''} onClick={() => setPlacement('right')}>目标右边</button>
                </div>
              </>
            ) : (
              <div className="side-toggle">
                <span>挂在目标</span>
                <button className={placement === 'left' ? 'on' : ''} onClick={() => setPlacement('left')}>左边</button>
                <button className={placement === 'right' ? 'on' : ''} onClick={() => setPlacement('right')}>右边</button>
              </div>
            )}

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
                  style={{ paddingLeft: 10 + n.depth * 16 }}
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
                moveNodeTo(node.id, target === 'ROOT_END' ? null : target, mode === 'up' ? (placement as MoveSide) : placement)
              }
              onClose()
            }}
          >
            {mode === 'absorb' ? '增加一层' : '移动'}
          </button>
        </div>
    </DialogShell>
  )
}
