import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

// AI 思考菜单：进一步推理 / 检验此卡片
export default function PlusMenu({
  onReason,
  onCheck,
  onClose,
  aiBusy,
  anchor,
}: {
  onReason: () => void
  onCheck: () => void
  onClose: () => void
  aiBusy?: boolean
  anchor?: { x: number; y: number }
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [onClose])

  const left = anchor ? Math.max(8, Math.min(anchor.x, window.innerWidth - 300)) : 40
  const top = anchor ? Math.max(8, Math.min(anchor.y, window.innerHeight - 220)) : 40

  return createPortal(
    <div className="popover-card" role="menu" ref={ref} style={{ left, top }}>
      <div className="p-title">✦ AI 思考</div>
      <button className="p-item" disabled={aiBusy} onClick={onReason}>
        <b>✚ 进一步推理</b>
        <span>{aiBusy ? 'AI 思考中…' : '从此卡片往下推演，产出候选'}</span>
      </button>
      <button className="p-item" disabled={aiBusy} onClick={onCheck}>
        <b>🔍 检验此卡片</b>
        <span>Step4 审查 + 反证法，结果作为附注</span>
      </button>
    </div>,
    document.body,
  )
}
