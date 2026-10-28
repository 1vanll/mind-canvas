// AI 流式进度：显示 claude 实时 token，完成后由 TreeDraftDialog 接管
import { useEffect, useRef } from 'react'
import { useAppStore } from '../store'

export default function StreamProgress() {
  const { streamText } = useAppStore()
  const preRef = useRef<HTMLPreElement>(null)

  useEffect(() => {
    if (preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight
  }, [streamText])

  if (streamText === null) return null
  return (
    <div className="modal-overlay">
      <div className="modal stream-modal">
        <h4>AI 正在提炼树结构…</h4>
        <p>token 实时输出 · 已接收 {streamText.length} 字符；完成后弹出可编辑草稿。</p>
        <pre className="stream-pre" ref={preRef}>{streamText || '等待首个 token…'}</pre>
      </div>
    </div>
  )
}
