// AI 流式进度：显示 claude 实时 token，完成后由 TreeDraftDialog 接管
import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../store'

export default function StreamProgress() {
  const { streamText } = useAppStore()
  const preRef = useRef<HTMLPreElement>(null)
  const [sec, setSec] = useState(0)
  const active = streamText !== null

  useEffect(() => {
    if (!active) { setSec(0); return }
    const timer = setInterval(() => setSec((s) => s + 1), 1000)
    return () => clearInterval(timer)
  }, [active])

  useEffect(() => {
    if (preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight
  }, [streamText])

  if (!active) return null
  return (
    <div className="modal-overlay">
      <div className="modal stream-modal">
        <h4>AI 正在提炼树结构…</h4>
        <p>
          已等待 {sec}s · 已接收 {streamText.length} 字符
          {streamText.length === 0 ? ' · 模型思考中，首个 token 到达后会实时显示' : ' · token 实时输出'}
        </p>
        <pre className="stream-pre" ref={preRef}>{streamText || '等待首个 token…'}</pre>
      </div>
    </div>
  )
}
