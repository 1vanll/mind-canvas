// 检验结果候选：AI 审查+反证文本，采纳=被检卡片下加 ⚠ 注记行，不采纳=丢弃
import { useAppStore } from '../store'

export default function CheckDraftModal() {
  const { checkDraft, adoptCheck, rejectCheck, pr } = useAppStore()
  if (!checkDraft) return null
  const target = pr ? [...pr.blocks.values()].flatMap((b) => b.nodes).find((n) => n.text === checkDraft.targetText) : null

  return (
    <div className="modal-overlay">
      <div className="modal check-modal">
        <h4>🔍 AI 检验{target ? `：「${target.text.replace(/^❓\s*/, '').slice(0, 18)}」` : ''}</h4>
        <pre className="check-text">{checkDraft.text}</pre>
        <div className="modal-actions">
          <button onClick={rejectCheck}>✕ 不采纳</button>
          <button className="ok-btn" onClick={adoptCheck}>✓ 采纳（加 ⚠ 注记行）</button>
        </div>
      </div>
    </div>
  )
}
