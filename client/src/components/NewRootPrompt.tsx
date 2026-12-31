// 空白文档空态：创建第一棵树的根结点
import { useState } from 'react'
import { useAppStore } from '../store'

export default function NewRootPrompt() {
  const { addRoot, filePath } = useAppStore()
  const [text, setText] = useState('')

  const submit = () => {
    if (!text.trim()) return
    addRoot(text.trim())
    setText('')
  }

  return (
    <div className="empty-hint">
      <div className="new-root-box">
        <div className="new-root-title">这个文档还没有树</div>
        <div className="new-root-desc">
          {filePath ? `在「${filePath}」中` : ''}输入根结点（你想研究的那个问题/现象），创建后按 Tab 往下分叉。
        </div>
        <div className="new-root-form">
          <input
            autoFocus
            value={text}
            placeholder="如：「如何用最短路径学会一项新技能？」/「TCP 为什么可靠？」"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Enter') submit()
            }}
          />
          <button className="primary" onClick={submit}>创建根结点</button>
        </div>
      </div>
    </div>
  )
}
