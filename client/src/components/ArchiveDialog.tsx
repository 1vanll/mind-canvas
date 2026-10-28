// 归档：AI 起草的案例草稿（可编辑）→ 提交追加进案例库
import { useAppStore } from '../store'

export default function ArchiveDialog() {
  const { archiveDraft, setDialog, submitArchive } = useAppStore()
  if (!archiveDraft) return null
  return (
    <div className="modal-overlay">
      <div className="modal archive-modal">
        <h4>⭐ 归档为 CASE（可编辑后提交）</h4>
        <textarea
          className="archive-edit"
          value={archiveDraft}
          onChange={(e) => useAppStore.setState({ archiveDraft: e.target.value })}
        />
        <div className="modal-actions">
          <button onClick={() => setDialog(null)}>取消</button>
          <button className="primary" onClick={() => void submitArchive()}>提交到案例库</button>
        </div>
      </div>
    </div>
  )
}
