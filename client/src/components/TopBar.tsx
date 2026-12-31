// 顶栏：文件名 / 视图切换 / 方向切换 / 候选面板 / 归档 / 新建 / 保存
import { useShallow } from 'zustand/react/shallow'
import { useAppStore, MAGNIFIER_SCALES } from '../store'
import { subtreeMarkdown } from '../lib/lineOps'
import { getNode } from '../lib/tree'

export default function TopBar() {
  const { filePath, dirty, view, dir, align, magnifier, magnifierScale, saving, save, setView, setDir, setAlign, setMagnifier, setMagnifierScale, pr, lines, selectedId, selectedIds, clearSelectedIds, startArchive, setDialog, showCandidates, setShowCandidates, nextTodo, promptHistory, showPrompts, setShowPrompts, undoStack, undo } = useAppStore(useShallow((s) => ({
    filePath: s.filePath, dirty: s.dirty, view: s.view, dir: s.dir, align: s.align, magnifier: s.magnifier, magnifierScale: s.magnifierScale,
    saving: s.saving, save: s.save, setView: s.setView, setDir: s.setDir, setAlign: s.setAlign, setMagnifier: s.setMagnifier, setMagnifierScale: s.setMagnifierScale,
    pr: s.pr, lines: s.lines, selectedId: s.selectedId, selectedIds: s.selectedIds,
    clearSelectedIds: s.clearSelectedIds, startArchive: s.startArchive, setDialog: s.setDialog,
    showCandidates: s.showCandidates, setShowCandidates: s.setShowCandidates, nextTodo: s.nextTodo,
    promptHistory: s.promptHistory, showPrompts: s.showPrompts, setShowPrompts: s.setShowPrompts,
    undoStack: s.undoStack, undo: s.undo,
  })))
  const pendingCount = pr ? pr.blocks.flatMap((b) => b.nodes.filter((n) => n.flags.pending)).length : 0
  const todoCount = pr ? pr.blocks.flatMap((b) => b.nodes.filter((n) => n.flags.todo)).length : 0
  // 防御：selectedId 可能因外部文件变化/删除而失效
  const selectedExists = !!(pr && selectedId && getNode(pr, selectedId))
  const selectedHasPending = selectedExists && lines.length
    ? subtreeMarkdown(lines, pr!, selectedId!).includes('❓')
    : false

  return (
    <div className="topbar">
      <span className="logo">⚡ MindCanvas</span>
      {filePath && <span className="file-chip">📄 {filePath}</span>}
      {dirty && <span className="dirty-mark">● 未保存</span>}
      {selectedIds.length > 1 && (
        <button onClick={clearSelectedIds}>已选 {selectedIds.length} · 清除</button>
      )}
      <span className="spacer" />
      <button onClick={() => setDir(dir === 'TB' ? 'LR' : 'TB')} disabled={!filePath}>
        {dir === 'TB' ? '↓ 自上而下' : '→ 自左向右'}
      </button>
      <button
        onClick={() => setAlign(align === 'center' ? 'leaf' : 'center')}
        disabled={!filePath}
        title="父居中（默认）：同层同行、父卡居中于其子树；叶子优先：所有叶子拉到同一深度（dagre）"
      >
        布局：{align === 'center' ? '父居中' : '叶子优先'}
      </button>
      <button onClick={() => setView(view === 'canvas' ? 'markdown' : 'canvas')} disabled={!filePath}>
        {view === 'canvas' ? '画布 ⇄ Markdown' : 'Markdown ⇄ 画布'}
      </button>
      <button
        className={magnifier ? 'primary' : ''}
        aria-pressed={magnifier}
        onClick={() => setMagnifier(!magnifier)}
        disabled={!filePath}
        title="放大镜：开启后鼠标悬停画布，指针位置局部放大；再点关闭"
      >
        🔍 放大镜{magnifier ? '（开）' : ''}
      </button>
      {magnifier && (
        <select
          className="mag-scale"
          aria-label="放大倍数"
          title="放大倍数（相对当前画布显示，最高 5 倍）"
          value={magnifierScale}
          onChange={(e) => setMagnifierScale(Number(e.target.value))}
        >
          {MAGNIFIER_SCALES.map((s) => (
            <option key={s} value={s}>{s}×</option>
          ))}
        </select>
      )}
      <button onClick={() => setShowCandidates(!showCandidates)} disabled={!pr}>
        候选 {pendingCount > 0 ? `(${pendingCount})` : ''}
      </button>
      <button onClick={() => setShowPrompts(!showPrompts)} disabled={!pr} title="查看当前文件所有 AI 推理主动提问">
        提问记录 {promptHistory.length > 0 ? `(${promptHistory.length})` : ''}
      </button>
      <button onClick={() => nextTodo()} disabled={todoCount === 0} title="跳到下一张 ★待续 卡片">
        ★待续 {todoCount > 0 ? todoCount : ''}
      </button>
      <button className="primary" disabled={!selectedExists || selectedHasPending} onClick={() => selectedId && selectedExists && void startArchive(selectedId)} title={!selectedExists ? '先在画布点选一张卡片' : selectedHasPending ? '选中范围内还有 ❓ 候选未处理' : '归档选中卡片子树'}>
        ⭐ 归档为CASE
      </button>
      <button onClick={() => setDialog('new')}>＋ 新建</button>
      <button onClick={() => void undo()} disabled={undoStack.length === 0} title={`撤销最近一次修改（Cmd/Ctrl+Z，可撤 ${undoStack.length} 步）`}>
        ↩ 撤销
      </button>
      <button onClick={() => void save()} disabled={!filePath || !dirty || saving}>
        {saving ? '保存中…' : '保存 💾'}
      </button>
    </div>
  )
}
