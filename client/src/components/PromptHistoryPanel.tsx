// AI 提问记录：当前文件里所有主动填写的推理提问，及提问时对应的结点
import { useAppStore } from '../store'

/** 动作标识：向下分叉 ⌄ / 向上分叉 ↑；推理提问无前缀 */
function kindMark(kind: 'reason' | 'explain-down' | 'explain-up' | undefined): string {
  if (kind === 'explain-down') return '⌄'
  if (kind === 'explain-up') return '↑'
  return ''
}

function formatTime(at: number): string {
  try {
    return new Date(at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

export default function PromptHistoryPanel() {
  const { promptHistory, setShowPrompts } = useAppStore()
  const entries = [...promptHistory].reverse() // 最新的在上

  return (
    <div className="prompt-panel">
      <div className="prompt-head">
        <b>AI 推理提问（{promptHistory.length}）</b>
        <button onClick={() => setShowPrompts(false)}>收起</button>
      </div>
      {entries.length === 0 && <div className="prompt-empty">还没有主动提问。</div>}
      {entries.map((e) => (
        <div key={e.id} className="prompt-item">
          <div className="prompt-meta">
            <span className="prompt-node">
              {e.nodeLabel && <b>{e.nodeLabel}</b>}
              {e.nodeLabel ? ' · ' : ''}
              {e.nodeText.replace(/^❓\s*/, '').slice(0, 44)}
            </span>
            <time>{formatTime(e.at)}</time>
          </div>
          <div className="prompt-text">
            {kindMark(e.kind) && <span className="prompt-kind" title={e.kind === 'explain-down' ? '向下分叉' : '向上分叉'}>{kindMark(e.kind)} </span>}
            {e.prompt}
          </div>
        </div>
      ))}
    </div>
  )
}
