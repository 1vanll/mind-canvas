// AI解释（理解分叉）的提问弹框：
// down = 向下分叉（这张卡里面是什么）；up = 向上分叉（在这条边上补一个中间结点）
import { useState } from 'react'
import { useAppStore } from '../store'
import { getNode } from '../lib/tree'
import DialogShell from './DialogShell'

const clean = (t: string | undefined) => (t ?? '').replace(/^❓\s*/, '').replace(/\s*✦\s*/g, ' ').trim()

export default function ExplainDialog({
  mode,
  nodeId,
  parentId,
  childId,
  anchor,
  onClose,
}: {
  mode: 'down' | 'up'
  nodeId?: string
  parentId?: string
  childId?: string
  anchor?: { x: number; y: number }
  onClose: () => void
}) {
  const { pr, aiExplainDown, aiExplainUp } = useAppStore()
  const [prompt, setPrompt] = useState('')
  const node = pr && nodeId ? getNode(pr, nodeId) : undefined
  const parent = pr && parentId ? getNode(pr, parentId) : undefined
  const child = pr && childId ? getNode(pr, childId) : undefined
  if (mode === 'down' ? !node : !parent || !child) return null

  const start = () => {
    const p = prompt.trim() || undefined
    if (mode === 'down') void aiExplainDown(node!.id, p)
    else void aiExplainUp(parent!.id, child!.id, p)
    onClose()
  }

  return (
    <DialogShell anchor={anchor} onClose={onClose} className="explain-modal" width={520}>
      <h4>{mode === 'down' ? 'AI 解释：向下分叉' : 'AI 解释：向上分叉'}</h4>
      <p className="move-current">
        {mode === 'down' ? (
          <>卡片：<b>{clean(node!.text).slice(0, 40)}</b> —— 按知识本来的结构，铺开这一层的主要内容分支</>
        ) : (
          <>断档处：<b>{clean(parent!.text).slice(0, 24)}</b> → <b>{clean(child!.text).slice(0, 24)}</b> —— 在两者之间补一个中间结点</>
        )}
      </p>
      <textarea
        className="reason-prompt"
        autoFocus
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder={
          mode === 'down'
            ? '可选：想让 AI 沿哪个方向铺开？（留空则按知识本身的结构）'
            : '可选：你卡在哪一点？（留空让 AI 自己找断档）'
        }
      />
      <div className="modal-actions">
        <button onClick={onClose}>取消</button>
        <button className="primary" onClick={start}>{mode === 'down' ? '生成分支' : '补中间层'}</button>
      </div>
    </DialogShell>
  )
}
