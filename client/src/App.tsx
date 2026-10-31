// 应用壳：侧栏 + 顶栏 + 内容（画布 Task 7 填充 / Markdown 视图）
import { useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from './store'
import FileSidebar from './components/FileSidebar'
import TopBar from './components/TopBar'
import MarkdownView from './components/MarkdownView'
import Canvas from './components/Canvas'
import NewRootPrompt from './components/NewRootPrompt'
import CandidatePanel from './components/CandidatePanel'
import PromptHistoryPanel from './components/PromptHistoryPanel'
import CheckDraftModal from './components/CheckDraftModal'
import ArchiveDialog from './components/ArchiveDialog'
import NewFileDialog from './components/NewFileDialog'
import TreeDraftDialog from './components/TreeDraftDialog'
import StreamProgress from './components/StreamProgress'
import ErrorBoundary from './components/ErrorBoundary'

const ERROR_TEXT: Record<string, string> = {
  conflict: '⚠ 文件已被外部修改（同步盘/其他编辑器/另一台机）——已阻止写入。请复制你的修改，点「重开文件」加载最新版后合并。',
  'save-failed': '⚠ 保存失败（网络/服务器）——改动仍在前端，可重试。',
  'save-pending': '⚠ 当前文件仍在保存——请等保存完成后再切换文件。',
  'mixed-eol': '⚠ 文件混用了 CRLF 与 LF 换行——为避免破坏原文，已拒绝保存。请先统一换行后再编辑。',
  'load-files-failed': '⚠ 文件列表加载失败。',
  'archive-gate': '⚠ 归档门禁：选中范围内还有 ❓ 候选未处理——先在「候选」面板逐条采纳/不采纳，再归档。',
  'ai:cli-missing': '⚠ AI 不可用（claude CLI 未安装/未登录）——手动路径不受影响。',
  'ai:timeout': '⚠ AI 超时——可重试；手动路径不受影响。',
  'ai:bad-output': '⚠ AI 输出格式异常——可重试；树未被修改。',
  'ai:internal': '⚠ AI 调用失败——可重试；手动路径不受影响。',
  'ai:file-changed': '⚠ 等待 AI 期间已切换到其他文件——结果已丢弃，未写入任何文件。',
  'ai:stale': '⚠ AI 返回时原卡片已不存在（可能被编辑/删除）——结果已丢弃。',
  'attachment:too-large': '⚠ 图片超过 10MB，未插入。可压缩后重试。',
  'attachment:unsupported-mime': '⚠ 只支持 png / jpeg / gif / webp 图片，未插入。',
  'attachment:mime-mismatch': '⚠ 图片内容与类型不符（文件可能损坏），未插入。',
  'attachment:file-switched': '⚠ 上传期间已切换到其他文件——图片已丢弃，未插入。',
  'attachment:bad-file': '⚠ 读不到剪贴板里的图片数据。',
  'attachment:failed': '⚠ 图片上传失败（网络/服务器）——未插入，可重试。',
  'ai:write-failed': '⚠ AI 已完成，但写回原文件失败（文件被外部修改或网络异常）——请回到该文件重新触发。',
  'open-failed': '⚠ 打开文件失败（文件可能已删除或路径不可读）。',
}

export default function App() {
  const { view, filePath, pr, error, clearError, openFile, showCandidates, showPrompts, checkDraft, dialog, dirty } = useAppStore(useShallow((s) => ({
    view: s.view, filePath: s.filePath, pr: s.pr, error: s.error, clearError: s.clearError,
    openFile: s.openFile, showCandidates: s.showCandidates, showPrompts: s.showPrompts,
    checkDraft: s.checkDraft,
    dialog: s.dialog, dirty: s.dirty,
  })))

  // 未保存时离开页面给出浏览器提示
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!dirty) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  // 浏览器后台挂起/丢弃标签页后回来：自动恢复上次文件
  const restoredRef = useRef(false)
  useEffect(() => {
    if (restoredRef.current) return
    restoredRef.current = true
    const s = useAppStore.getState()
    if (!s.filePath && s.lastFile) void s.openFile(s.lastFile)
  }, [])

  useEffect(() => {
    const restore = () => {
      if (document.visibilityState !== 'visible') return
      const s = useAppStore.getState()
      if (!s.filePath && s.lastFile) void s.openFile(s.lastFile)
    }
    document.addEventListener('visibilitychange', restore)
    return () => document.removeEventListener('visibilitychange', restore)
  }, [])

  return (
    <div className="layout">
      <FileSidebar />
      <div className="main">
        {error && (
          <div className="error-banner">
            <span>{ERROR_TEXT[error] ?? `⚠ ${error}`}</span>
            {error === 'conflict' && filePath && (
              <button onClick={() => void openFile(filePath)}>重开文件</button>
            )}
            <button onClick={clearError}>关闭</button>
          </div>
        )}
        <TopBar />
        <div className="content">
          <ErrorBoundary>
            {!pr ? (
              <div className="empty-hint">从左侧选择一个含树块的 .md 开始思考</div>
            ) : view === 'markdown' ? (
              <MarkdownView />
            ) : pr.blocks.length === 0 ? (
              <NewRootPrompt />
            ) : (
              <Canvas />
            )}
          </ErrorBoundary>
        </div>
        {showCandidates && <CandidatePanel />}
        {showPrompts && <PromptHistoryPanel />}
        <StreamProgress />
        {checkDraft && <CheckDraftModal />}
        {dialog === 'archive' && <ArchiveDialog />}
        {dialog === 'new' && <NewFileDialog />}
        {dialog === 'tree' && <TreeDraftDialog />}
      </div>
    </div>
  )
}
