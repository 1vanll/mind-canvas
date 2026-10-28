// 顶栏：文件名 / 视图切换 / 方向切换 / 候选面板 / 归档 / 新建 / 保存
import { useAppStore } from '../store'
import { subtreeMarkdown } from '../lib/lineOps'

export default function TopBar() {
  const { filePath, dirty, view, dir, align, saving, save, setView, setDir, setAlign, pr, lines, selectedId, startArchive, setDialog, showCandidates, setShowCandidates, nextTodo } = useAppStore()
  const pendingCount = pr ? pr.blocks.flatMap((b) => b.nodes.filter((n) => n.flags.pending)).length : 0
  const todoCount = pr ? pr.blocks.flatMap((b) => b.nodes.filter((n) => n.flags.todo)).length : 0
  const selectedHasPending = pr && lines.length && selectedId ? subtreeMarkdown(lines, pr, selectedId).includes('❓') : false

  return (
    <div className="topbar">
      <span className="logo">⚡ MindCanvas</span>
      {filePath && <span className="file-chip">📄 {filePath}</span>}
      {dirty && <span className="dirty-mark">● 未保存</span>}
      <span className="spacer" />
      <button onClick={() => setDir(dir === 'TB' ? 'LR' : 'TB')} disabled={!filePath}>
        {dir === 'TB' ? '↓ 自上而下' : '→ 自左向右'}
      </button>
      <button onClick={() => setAlign(align === 'leaf' ? 'level' : 'leaf')} disabled={!filePath} title="叶子优先：父居中于子；层次对齐：同层卡片顶部对齐">
        布局：{align === 'leaf' ? '叶子优先' : '层次对齐'}
      </button>
      <button onClick={() => setView(view === 'canvas' ? 'markdown' : 'canvas')} disabled={!filePath}>
        {view === 'canvas' ? '画布 ⇄ Markdown' : 'Markdown ⇄ 画布'}
      </button>
      <button onClick={() => setShowCandidates(!showCandidates)} disabled={!pr}>
        候选 {pendingCount > 0 ? `(${pendingCount})` : ''}
      </button>
      <button onClick={() => nextTodo()} disabled={todoCount === 0} title="跳到下一张 ★待续 卡片">
        ★待续 {todoCount > 0 ? todoCount : ''}
      </button>
      <button className="primary" disabled={!selectedId || selectedHasPending} onClick={() => selectedId && void startArchive(selectedId)} title={!selectedId ? '先在画布点选一张卡片' : selectedHasPending ? '选中范围内还有 ❓ 候选未处理' : '归档选中卡片子树'}>
        ⭐ 归档为CASE
      </button>
      <button onClick={() => setDialog('new')}>＋ 新建</button>
      <button onClick={() => void save()} disabled={!filePath || !dirty || saving}>
        {saving ? '保存中…' : '保存 💾'}
      </button>
    </div>
  )
}
