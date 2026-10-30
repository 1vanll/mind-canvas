// 检验结果候选：AI 审查+反证文本，采纳=被检卡片下加 ⚠ 注记行，不采纳=丢弃
import { useAppStore } from '../store'

export default function CheckDraftModal() {
  const { checkDraft, adoptCheck, rejectCheck, pr } = useAppStore()
  if (!checkDraft) return null
  const block = pr?.blocks.find((b) => b.blockIndex === checkDraft.blockIndex)
  const target = block
    ? [...block.nodes]
        .filter((n) => n.text === checkDraft.targetText)
        .sort((a, b) => Math.abs(a.lineIndex - checkDraft.targetLine) - Math.abs(b.lineIndex - checkDraft.targetLine))[0]
    : undefined

  return (
    <div className="modal-overlay">
      <div className="modal check-modal">
        <h4>🔍 AI 检验{target ? `：「${target.text.replace(/^❓\s*/, '').slice(0, 18)}」` : ''}</h4>
        <pre className="check-text">{checkDraft.text}</pre>
        <div className="modal-actions">
          <button onClick={rejectCheck}>✕ 不采纳</button>
          <button className="ok-btn" onClick={adoptCheck}>✓ 采纳为卡片附注</button>
        </div>
      </div>
    </div>
  )
}
