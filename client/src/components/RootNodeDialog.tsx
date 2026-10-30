// 空白画布右键：在指定位置新建一棵树的根结点
import { useState } from 'react'
import DialogShell from './DialogShell'

export default function RootNodeDialog({
  anchor,
  onSubmit,
  onClose,
}: {
  anchor?: { x: number; y: number }
  onSubmit: (text: string) => void
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const submit = () => {
    const t = text.trim()
    if (!t) return
    onSubmit(t)
  }

  return (
    <DialogShell anchor={anchor} onClose={onClose} className="root-modal" width={460}>
      <h4>新增根结点</h4>
      <p className="move-hint">在右键位置新建一棵树；创建后按 Tab 往下分叉。</p>
      <input
        className="rename-input"
        autoFocus
        value={text}
        placeholder="输入根结点（问题/现象）"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'Enter') {
            e.preventDefault()
            submit()
          }
          if (e.key === 'Escape') onClose()
        }}
      />
      <div className="modal-actions">
        <button onClick={onClose}>取消</button>
        <button className="primary" disabled={!text.trim()} onClick={submit}>创建根结点</button>
      </div>
    </DialogShell>
  )
}
