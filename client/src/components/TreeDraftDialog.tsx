// AI 提炼的树草稿：可编辑后确认追加（原文保留）
import { useAppStore } from '../store'

export default function TreeDraftDialog() {
  const { treeDraft, setTreeDraft, submitTreeDraft, setDialog } = useAppStore()
  if (!treeDraft) return null
  return (
    <div className="modal-overlay">
      <div className="modal tree-modal">
        <h4>AI 提炼结果（可编辑后追加）</h4>
        <p>结构由 AI 判断，必要时直接改；确认后作为新树追加到文末，原文不动。</p>
        <textarea
          className="tree-edit"
          value={treeDraft}
          onChange={(e) => setTreeDraft(e.target.value)}
          spellCheck={false}
        />
        <div className="modal-actions">
          <button onClick={() => { setDialog(null) }}>取消</button>
          <button className="primary" onClick={() => void submitTreeDraft()}>采纳并追加</button>
        </div>
      </div>
    </div>
  )
}
