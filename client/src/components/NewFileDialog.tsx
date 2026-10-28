// 新建树文档：标题 + vault 内相对路径 → 模板 → 打开
import { useState } from 'react'
import { useAppStore } from '../store'
import { api } from '../api'

export default function NewFileDialog() {
  const { setDialog, openFile, loadFiles } = useAppStore()
  const [title, setTitle] = useState('')
  const [path, setPath] = useState('')
  const [err, setErr] = useState('')

  const submit = async () => {
    if (!title.trim() || !path.trim().endsWith('.md')) {
      setErr('需要标题与 .md 结尾的相对路径')
      return
    }
    try {
      await api.newFile(path.trim(), title.trim())
      await loadFiles()
      await openFile(path.trim())
      setDialog(null)
    } catch (e: any) {
      setErr(e?.status === 409 ? '文件已存在' : `创建失败：${e?.code ?? e?.message}`)
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal">
        <h4>🌱 新建树文档</h4>
        <div className="newf-form">
          <label>标题（H1 与根结点）</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="如：要不要跳槽" />
          <label>相对路径（vault 内，.md 结尾）</label>
          <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="如：notes/要不要跳槽.md" />
          {err && <div className="newf-err">{err}</div>}
        </div>
        <div className="modal-actions">
          <button onClick={() => setDialog(null)}>取消</button>
          <button className="primary" onClick={() => void submit()}>创建并打开</button>
        </div>
      </div>
    </div>
  )
}
