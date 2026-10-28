// 文件侧栏：vault 内全部 .md，点击打开
import { useEffect } from 'react'
import { useAppStore } from '../store'

export default function FileSidebar() {
  const { files, filePath, loadFiles, openFile, lastFile } = useAppStore()
  useEffect(() => { void loadFiles() }, [loadFiles])

  return (
    <div className="sidebar">
      <h3>Vault 笔记</h3>
      {files.map((f) => (
        <button
          key={f}
          className={`file-item${f === filePath ? ' active' : ''}`}
          title={f}
          onClick={() => void openFile(f)}
        >
          {f.replace(/\.md$/, '')}
          {f === lastFile && f !== filePath && <span className="last-tag">上次</span>}
        </button>
      ))}
    </div>
  )
}
