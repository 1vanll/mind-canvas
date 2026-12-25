// 双击箭头：编辑/添加/删除分叉标签；可切换为「该结点某一分叉层级的统一名称」（与单独标签互斥）
// 并可为该边所属结点（源结点）下所有分叉线统一设颜色
import { useState } from 'react'
import { useAppStore } from '../store'
import { getNode, type ForkScope } from '../lib/tree'
import { FORK_LABELS, forkScopeOf, forkLabelOf } from '../lib/lineOps'
import { FORK_COLOR_LABELS, FORK_COLOR_ORDER, FORK_COLOR_HEX, type ForkColor } from '../lib/forkColors'
import DialogShell from './DialogShell'

type LabelScope = 'edge' | ForkScope

const SCOPE_NAMES: Record<ForkScope, string> = {
  down: '该结点所有垂直分叉',
  left: '该结点所有左侧横向分叉',
  right: '该结点所有右侧横向分叉',
}

export default function EdgeLabelDialog({
  nodeId,
  scope,
  anchor,
  onClose,
}: {
  nodeId: string
  /** 从统一分叉名双击进入时指定初始范围 */
  scope?: ForkScope
  anchor?: { x: number; y: number }
  onClose: () => void
}) {
  const { pr, setRelationLabel, setForkLabel, setForkColor } = useAppStore()
  const node = pr ? getNode(pr, nodeId) : undefined
  const parent = pr && node?.parent ? getNode(pr, node.parent) : undefined
  const childScope: ForkScope = node ? forkScopeOf(node) : 'down'
  const initialScope: LabelScope = scope ?? (parent && forkLabelOf(parent, childScope) ? childScope : 'edge')
  const storedLabel = (s: LabelScope): string => {
    if (!node) return ''
    if (s === 'edge') return node.edgeLabel ?? ''
    return parent ? forkLabelOf(parent, s) ?? '' : ''
  }
  const [labelScope, setLabelScope] = useState<LabelScope>(initialScope)
  const [label, setLabel] = useState(storedLabel(initialScope))
  const [color, setColor] = useState<ForkColor | null>(parent?.flags.forkColor ?? null)
  if (!node) return null

  const counts: Record<ForkScope, number> = { down: 0, left: 0, right: 0 }
  if (parent && pr) {
    for (const cid of parent.children) {
      const c = getNode(pr, cid)
      // 汇聚结点在画布上不属于该父卡的普通分叉线，不计入范围条数
      if (!c || c.flags.convergeFrom?.length) continue
      counts[forkScopeOf(c)]++
    }
  }
  const scopeOptions: { v: LabelScope; text: string }[] = [
    { v: 'edge', text: '仅这条边' },
    ...(['down', 'left', 'right'] as ForkScope[])
      .filter((s) => parent && (counts[s] >= 2 || !!forkLabelOf(parent, s)))
      .map((s) => ({ v: s as LabelScope, text: `${SCOPE_NAMES[s]}（${counts[s]} 条）` })),
  ]

  return (
    <DialogShell anchor={anchor} onClose={onClose} className="edge-label-modal" width={380}>
      <h4>分叉标签</h4>
      {labelScope === 'edge' ? (
        <p className="move-hint">「{node.text.replace(/^❓\s*/, '').slice(0, 28)}」的入边标签，只能有一个。</p>
      ) : (
        <p className="move-hint">「{parent?.text.replace(/^❓\s*/, '').slice(0, 28) ?? ''}」这一分叉层级的统一名称，多个分叉共用一个。</p>
      )}
      {scopeOptions.length > 1 && (
        <>
          <p className="move-hint">也可以给同一层级的多个分叉设一个统一名称（显示在分叉线之间；与单独分叉名互斥）。</p>
          <div className="edge-scope-options">
            {scopeOptions.map((opt) => (
              <button
                key={opt.v}
                className={labelScope === opt.v ? 'on' : ''}
                onClick={() => {
                  setLabelScope(opt.v)
                  setLabel(storedLabel(opt.v))
                }}
              >
                {opt.text}
              </button>
            ))}
          </div>
        </>
      )}
      {labelScope !== 'edge' && (
        <p className="move-hint">保存后会清除该组内已有的单独分叉名称，二者不共存。</p>
      )}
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
            if (labelScope === 'edge') setRelationLabel(node.id, label || null)
            else if (parent) setForkLabel(parent.id, labelScope, label || null)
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
