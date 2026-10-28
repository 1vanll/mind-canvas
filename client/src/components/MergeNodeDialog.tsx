// 合并到其他树：先选目标树（根结点），再选树内结点，挂到它左边/右边
import { useState } from 'react'
import { useAppStore } from '../store'
import { getNode } from '../lib/tree'
import { nodeLabels, type MergeMode } from '../lib/lineOps'

export default function MergeNodeDialog({ nodeId, onClose }: { nodeId: string; onClose: () => void }) {
  const { pr, mergeNodeTo } = useAppStore()
  const node = pr ? getNode(pr, nodeId) : undefined
  if (!pr || !node) return null

  const otherBlocks = pr.blocks.filter((b) => b.blockIndex !== node.blockIndex)
  const firstBlock = otherBlocks[0]
  const firstOnlyRoot = !!firstBlock && firstBlock.nodes.length === 1
  const firstRootId = firstBlock ? firstBlock.roots[0] : null

  const [blockIdx, setBlockIdx] = useState<number>(firstBlock?.blockIndex ?? -1)
  const [targetId, setTargetId] = useState<string | null>(firstOnlyRoot ? firstRootId : null)
  const [side, setSide] = useState<MergeMode>(firstOnlyRoot ? 'child' : 'left')

  const labels = nodeLabels(pr)
  const block = pr.blocks.find((b) => b.blockIndex === blockIdx)
  const root = block ? block.nodes.find((n) => n.id === block.roots[0]) : undefined
  const onlyRoot = !!block && block.nodes.length === 1

  const selectBlock = (b: (typeof otherBlocks)[number]) => {
    const only = b.nodes.length === 1
    setBlockIdx(b.blockIndex)
    setTargetId(only ? b.roots[0] : null)
    setSide(only ? 'child' : 'left')
  }

  if (otherBlocks.length === 0) {
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal move-modal" onClick={(e) => e.stopPropagation()}>
          <h4>合并到其他树</h4>
          <p className="move-hint">当前文件只有这一棵树，没有可合并的目标。</p>
          <div className="modal-actions"><button onClick={onClose}>关闭</button></div>
        </div>
      </div>
    )
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal move-modal" onClick={(e) => e.stopPropagation()}>
        <h4>合并到其他树</h4>
        <p className="move-current">
          当前：<b>{labels.get(node.id)}</b> {node.text.replace(/^❓\s*/, '').slice(0, 36)}
        </p>

        <div className="move-hint">选择目标树（根结点）：</div>
        <div className="move-list tree-list">
          {otherBlocks.map((b, i) => {
            const r = b.nodes.find((n) => n.id === b.roots[0])
            return (
              <button
                key={b.blockIndex}
                className={`move-item${blockIdx === b.blockIndex ? ' selected' : ''}`}
                onClick={() => selectBlock(b)}
              >
                <b>树{i + 1}</b>
                <span>{r?.text.replace(/^❓\s*/, '').slice(0, 40) ?? '（空）'}</span>
              </button>
            )
          })}
        </div>

        {block && onlyRoot && (
          <div className="move-hint">
            目标树只有根结点「{root?.text.replace(/^❓\s*/, '').slice(0, 24)}」，将直接作为它的子结点（无左右选择）。
          </div>
        )}

        {block && !onlyRoot && (
          <>
            <div className="move-hint">选择挂载点（{root ? root.text.slice(0, 24) : ''}）：</div>
            <div className="side-toggle">
              <span>挂在目标</span>
              <button className={side === 'left' ? 'on' : ''} onClick={() => setSide('left')}>左边</button>
              <button className={side === 'right' ? 'on' : ''} onClick={() => setSide('right')}>右边</button>
            </div>
            <div className="move-list">
              {block.nodes.map((n) => (
                <button
                  key={n.id}
                  className={`move-item${targetId === n.id ? ' selected' : ''}`}
                  onClick={() => setTargetId(n.id)}
                >
                  <b>{labels.get(n.id)}</b>
                  <span>{n.text.replace(/^❓\s*/, '').slice(0, 44)}</span>
                </button>
              ))}
            </div>
          </>
        )}

        <div className="modal-actions">
          <button onClick={onClose}>取消</button>
          <button
            className="primary"
            disabled={!targetId}
            onClick={() => {
              if (!targetId) return
              mergeNodeTo(node.id, targetId, onlyRoot ? 'child' : side)
              onClose()
            }}
          >
            合并
          </button>
        </div>
      </div>
    </div>
  )
}
