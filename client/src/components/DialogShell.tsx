// 结点旁浮层标准：有 anchor 时贴结点（portal 到 body，避开画布 transform），无 anchor 时居中
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface DialogAnchor { x: number; y: number }

export default function DialogShell({
  anchor,
  onClose,
  className = '',
  width = 520,
  children,
}: {
  anchor?: DialogAnchor
  onClose: () => void
  className?: string
  width?: number
  children: ReactNode
}) {
  if (!anchor) {
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className={`modal ${className}`} onClick={(e) => e.stopPropagation()}>
          {children}
        </div>
      </div>
    )
  }

  const left = Math.max(8, Math.min(anchor.x, window.innerWidth - width - 20))
  // 预留 480px 高度：靠近底部的结点会向上让位，避免弹窗只露一条
  const top = Math.max(8, Math.min(anchor.y, window.innerHeight - 480))
  const maxHeight = Math.max(200, window.innerHeight - top - 12)
  return createPortal(
    <div className="move-layer" onClick={onClose}>
      <div
        className={`modal move-popover ${className}`}
        style={{
          position: 'fixed',
          left,
          top,
          width,
          maxHeight,
          overflowY: 'auto',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}
