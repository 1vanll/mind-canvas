// 卡片：一个推理步骤。flags → 视觉（❓虚线紫光 / ✓可控绿光 / ✦徽标 / ↩徽标 / ⚠琥珀）；折叠钮。
import type { TreeNode } from '../lib/tree'
import type { PositionedNode } from '../lib/layout'

export default function Card({
  node,
  pos,
  collapsed,
  descendantCount,
  onToggle,
}: {
  node: TreeNode
  pos: PositionedNode
  collapsed: boolean
  descendantCount: number
  onToggle: () => void
}) {
  const f = node.flags
  const cls = [
    'card',
    node.depth < 0 ? 'card-root' : '',
    f.pending ? 'card-pending' : '',
    f.controllable ? 'card-controllable' : '',
    f.warn ? 'card-warn' : '',
  ].filter(Boolean).join(' ')

  const display = node.text.replace(/^❓\s*/, '')
  const cont = f.pending ? '候选' : ''

  return (
    <div className={cls} style={{ left: pos.x, top: pos.y, width: pos.w, minHeight: pos.h }} data-node-id={node.id}>
      <div className="card-text">
        {cont && <span className="chip chip-ai">AI候选</span>}
        {f.aiOrigin && <span className="chip chip-origin">✦</span>}
        {f.backref && <span className="chip chip-backref">↩</span>}
        {display}
      </div>
      {node.children.length > 0 && (
        <button className="collapse-btn" onClick={onToggle} title={collapsed ? '展开' : '折叠'}>
          {collapsed ? `▸ ${descendantCount}张已折叠` : '▾'}
        </button>
      )}
      {f.controllable && <div className="controllable-tag">✓ 可控环节</div>}
    </div>
  )
}
