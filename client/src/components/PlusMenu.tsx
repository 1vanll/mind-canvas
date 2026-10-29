import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

// 「+」菜单：✍自己写一行 / ✚AI进一步推理 / 🔍AI检验此卡片（三者同入口）
export default function PlusMenu({
  onManual,
  onReason,
  onCheck,
  onClose,
  aiBusy,
  anchor,
}: {
  onManual: () => void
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
      <div className="p-title">＋ 添加分叉</div>
      <button className="p-item manual" onClick={onManual}>
        <b>✍ 自己写一行</b>
        <span>按体例输入（↓/→/【】），回车提交</span>
      </button>
      <button className="p-item" disabled={aiBusy} onClick={onReason}>
        <b>✚ AI · 进一步推理</b>
        <span>{aiBusy ? 'AI 思考中…' : '分叉三式从此卡片往下推（context=全树+方法论）'}</span>
      </button>
      <button className="p-item" disabled={aiBusy} onClick={onCheck}>
        <b>🔍 AI · 检验此卡片</b>
        <span>Step4 审查 + 反证法</span>
      </button>
    </div>,
    document.body,
  )
}
