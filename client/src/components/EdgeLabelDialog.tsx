// 双击箭头：编辑/添加/删除这条入边的分叉标签（单选）
import { useState } from 'react'
import { useAppStore } from '../store'
import { getNode } from '../lib/tree'
import { FORK_LABELS } from '../lib/lineOps'
import DialogShell from './DialogShell'

export default function EdgeLabelDialog({
  nodeId,
  anchor,
  onClose,
}: {
  nodeId: string
  anchor?: { x: number; y: number }
  onClose: () => void
}) {
  const { pr, setRelationLabel } = useAppStore()
  const node = pr ? getNode(pr, nodeId) : undefined
  const [label, setLabel] = useState(node?.edgeLabel ?? '')
  if (!node) return null

  return (
    <DialogShell anchor={anchor} onClose={onClose} className="edge-label-modal" width={380}>
      <h4>分叉标签</h4>
      <p className="move-hint">「{node.text.replace(/^❓\s*/, '').slice(0, 28)}」的入边标签，只能有一个。</p>
      <div className="edge-label-options">
        {['', ...FORK_LABELS].map((v) => (
          <button
            key={v || 'none'}
            className={label === v ? 'on' : ''}
            onClick={() => setLabel(v)}
          >
            {v || '无'}
          </button>
        ))}
      </div>
      <div className="modal-actions">
        <button onClick={onClose}>取消</button>
        <button
          className="primary"
          onClick={() => {
            setRelationLabel(node.id, label || null)
            onClose()
          }}
        >
          保存
        </button>
      </div>
    </DialogShell>
  )
}
