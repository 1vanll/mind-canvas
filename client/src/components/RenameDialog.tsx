// 重命名文件：只改同目录文件名，自动补 .md
import { useState } from 'react'
import { useAppStore } from '../store'
import DialogShell from './DialogShell'

export default function RenameDialog({
  path,
  anchor,
  onClose,
}: {
  path: string
  anchor?: { x: number; y: number }
  onClose: () => void
}) {
  const { renameFile } = useAppStore()
  const stem = path.split('/').pop()!.replace(/\.md$/i, '')
  const [name, setName] = useState(stem)
  const [err, setErr] = useState('')

  const submit = async () => {
    const clean = name.trim().replace(/\.md$/i, '')
    if (!clean) { setErr('文件名不能为空'); return }
    const error = await renameFile(path, clean)
    if (error) {
      setErr(error.includes('已存在') ? '同名文件已存在' : `重命名失败：${error}`)
      return
    }
    onClose()
  }

  return (
    <DialogShell anchor={anchor} onClose={onClose} className="rename-modal" width={420}>
      <h4>重命名文件</h4>
      <p className="move-hint">只改文件名，位置不变（{path.split('/').slice(0, -1).join('/') || '根目录'}）。</p>
      <input
        className="rename-input"
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'Enter') void submit()
        }}
      />
      {err && <div className="newf-err">{err}</div>}
      <div className="modal-actions">
        <button onClick={onClose}>取消</button>
        <button className="primary" onClick={() => void submit()}>重命名</button>
      </div>
    </DialogShell>
  )
}
