// 候选面板：全树 ❓ 候选列表，逐条 采纳（去❓+✦）/ 不采纳（删行）
import { useAppStore } from '../store'

export default function CandidatePanel() {
  const { pr, adoptCandidateNode, rejectCandidateNode, setShowCandidates } = useAppStore()
  if (!pr) return null
  const pending = pr.blocks.flatMap((b) => b.nodes.filter((n) => n.flags.pending))

  return (
    <div className="cand-panel">
      <div className="cand-head">
        <b>AI 候选（{pending.length}）</b>
        <button onClick={() => setShowCandidates(false)}>收起</button>
      </div>
      {pending.length === 0 && <div className="cand-empty">暂无待定候选</div>}
      {pending.map((n) => (
        <div key={n.id} className="cand-item">
          <div className="cand-text">{n.text.replace(/^❓\s*/, '')}</div>
          <div className="cand-actions">
            <button className="ok" onClick={() => adoptCandidateNode(n.id)}>✓ 采纳</button>
            <button className="no" onClick={() => rejectCandidateNode(n.id)}>✕ 不采纳</button>
          </div>
        </div>
      ))}
    </div>
  )
}
