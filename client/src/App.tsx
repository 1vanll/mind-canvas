// 应用壳：侧栏 + 顶栏 + 内容（画布 Task 7 填充 / Markdown 视图）
import { useAppStore } from './store'
import FileSidebar from './components/FileSidebar'
import TopBar from './components/TopBar'
import MarkdownView from './components/MarkdownView'
import Canvas from './components/Canvas'

const ERROR_TEXT: Record<string, string> = {
  conflict: '⚠ 文件已被外部修改（同步盘/其他编辑器/另一台机）——已阻止写入。请复制你的修改，点「重开文件」加载最新版后合并。',
  'save-failed': '⚠ 保存失败（网络/服务器）——改动仍在前端，可重试。',
  'load-files-failed': '⚠ 文件列表加载失败。',
}

export default function App() {
  const { view, filePath, pr, error, clearError, openFile } = useAppStore()

  return (
    <div className="layout">
      <FileSidebar />
      <div className="main">
        {error && (
          <div className="error-banner">
            <span>{ERROR_TEXT[error.replace('ai:', '')] ?? `⚠ ${error}`}</span>
            {error === 'conflict' && filePath && (
              <button onClick={() => void openFile(filePath)}>重开文件</button>
            )}
            <button onClick={clearError}>关闭</button>
          </div>
        )}
        <TopBar />
        <div className="content">
          {!pr ? (
            <div className="empty-hint">从左侧选择一个含树块的 .md 开始思考</div>
          ) : view === 'markdown' ? (
            <MarkdownView />
          ) : (
            <Canvas />
          )}
        </div>
      </div>
    </div>
  )
}
