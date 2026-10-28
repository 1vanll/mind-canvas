// 顶栏：文件名 / 视图切换 / 方向切换 / 保存（Task 9 会追加 归档/新建 按钮）
import { useAppStore } from '../store'

export default function TopBar() {
  const { filePath, dirty, view, dir, saving, save, setView, setDir } = useAppStore()
  return (
    <div className="topbar">
      <span className="logo">⚡ MindCanvas</span>
      {filePath && <span className="file-chip">📄 {filePath}</span>}
      {dirty && <span className="dirty-mark">● 未保存</span>}
      <span className="spacer" />
      <button onClick={() => setDir(dir === 'TB' ? 'LR' : 'TB')} disabled={!filePath}>
        {dir === 'TB' ? '↓ 自上而下' : '→ 自左向右'}
      </button>
      <button onClick={() => setView(view === 'canvas' ? 'markdown' : 'canvas')} disabled={!filePath}>
        {view === 'canvas' ? '画布 ⇄ Markdown' : 'Markdown ⇄ 画布'}
      </button>
      <button className="primary" onClick={() => void save()} disabled={!filePath || !dirty || saving}>
        {saving ? '保存中…' : '保存 💾'}
      </button>
    </div>
  )
}
