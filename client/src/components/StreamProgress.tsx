// AI 流式进度：显示 claude 实时 token，完成后由 TreeDraftDialog 接管
import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../store'

export default function StreamProgress() {
  const { streamText, streamAction, cancelAi } = useAppStore()
  const preRef = useRef<HTMLPreElement>(null)
  const [sec, setSec] = useState(0)
  const [collapsed, setCollapsed] = useState(true) // 默认收起，避免挡住画布
  const active = streamText !== null
  const title =
    streamAction === 'reason' ? 'AI 正在进一步推理…' :
    streamAction === 'check' ? 'AI 正在检验此卡片…' :
    streamAction === 'explain-down' ? 'AI 正在向下铺开这一层…' :
    streamAction === 'explain-up' ? 'AI 正在补中间层…' :
    'AI 正在提炼树结构…'

  useEffect(() => {
    if (!active) { setSec(0); setCollapsed(true); return }
    setCollapsed(true) // 每次新请求默认收起
    const timer = setInterval(() => setSec((s) => s + 1), 1000)
    return () => clearInterval(timer)
  }, [active])

  useEffect(() => {
    if (preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight
  }, [streamText])

  if (!active) return null

  // 收起态：右上角状态按钮，不阻挡仪表盘其他点击
  if (collapsed) {
    return (
      <div className="stream-mini-wrap">
        <button
          className="stream-mini"
          onClick={() => setCollapsed(false)}
          title="展开 AI 思考框"
        >
          <span className="stream-mini-dot" />
          AI 思考中 · {sec}s · {streamText.length} 字
        </button>
        <button className="stream-cancel" onClick={cancelAi} title="取消这次 AI 请求">✕</button>
      </div>
    )
  }

  return (
    <div className="modal-overlay">
      <div className="modal stream-modal">
        <div className="stream-head">
          <h4>{title}</h4>
          <button onClick={cancelAi} title="取消这次 AI 请求">取消</button>
          <button onClick={() => setCollapsed(true)} title="收起后不阻挡画布操作">收起</button>
        </div>
        <p>
          已等待 {sec}s · 已接收 {streamText.length} 字符
          {streamText.length === 0 ? ' · 模型思考中，首个 token 到达后会实时显示' : ' · token 实时输出'}
        </p>
        <pre className="stream-pre" ref={preRef}>{streamText || '等待首个 token…'}</pre>
      </div>
    </div>
  )
}
