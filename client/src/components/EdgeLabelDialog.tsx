// 双击箭头：编辑/添加/删除这条入边的分叉标签（单选）；并可为该边所属结点（源结点）下所有分叉线统一设颜色
import { useState } from 'react'
import { useAppStore } from '../store'
import { getNode } from '../lib/tree'
import { FORK_LABELS } from '../lib/lineOps'
import { FORK_COLOR_LABELS, FORK_COLOR_ORDER, FORK_COLOR_HEX, type ForkColor } from '../lib/forkColors'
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
  const { pr, setRelationLabel, setForkColor } = useAppStore()
  const node = pr ? getNode(pr, nodeId) : undefined
  const parent = pr && node?.parent ? getNode(pr, node.parent) : undefined
  const [label, setLabel] = useState(node?.edgeLabel ?? '')
  const [color, setColor] = useState<ForkColor | null>(parent?.flags.forkColor ?? null)
  if (!node) return null

  return (
    <DialogShell anchor={anchor} onClose={onClose} className="edge-label-modal" width={380}>
      <h4>分叉标签</h4>
      <p className="move-hint">「{node.text.replace(/^❓\s*/, '').slice(0, 28)}」的入边标签，只能有一个。</p>
      <input
        className="edge-label-input"
        value={label}
        placeholder="或输入自定义文字…"
        onChange={(e) => setLabel(e.target.value)}
      />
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
      {parent && (
        <>
          <p className="move-hint">「{parent.text.replace(/^❓\s*/, '').slice(0, 28)}」下所有分叉线的颜色（只影响该结点的出边，子结点自己的分叉仍默认）。</p>
          <div className="edge-color-options">
            <button className={color === null ? 'on' : ''} onClick={() => setColor(null)}>默认</button>
            {FORK_COLOR_ORDER.map((c) => (
              <button
                key={c}
                className={color === c ? 'on' : ''}
                style={{ color: FORK_COLOR_HEX[c] }}
                onClick={() => setColor(c)}
              >
                {FORK_COLOR_LABELS[c]}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="modal-actions">
        <button onClick={onClose}>取消</button>
        <button
          className="primary"
          onClick={() => {
            setRelationLabel(node.id, label || null)
            if (parent) setForkColor(parent.id, color)
            onClose()
          }}
        >
          保存
        </button>
      </div>
    </DialogShell>
  )
}
