// AI 进一步推理前：可选的针对性提问，让 AI 沿指定方向推理
import { useState } from 'react'
import { useAppStore } from '../store'
import { getNode } from '../lib/tree'
import DialogShell from './DialogShell'

export default function ReasonPromptDialog({
  nodeId,
  anchor,
  onClose,
}: {
  nodeId: string
  anchor?: { x: number; y: number }
  onClose: () => void
}) {
  const { pr, aiReason } = useAppStore()
  const [prompt, setPrompt] = useState('')
  const node = pr ? getNode(pr, nodeId) : undefined
  if (!node) return null

  const start = () => {
    void aiReason(node.id, prompt.trim() || undefined)
    onClose()
  }

  return (
    <DialogShell anchor={anchor} onClose={onClose} className="reason-modal" width={520}>
      <h4>AI 进一步推理</h4>
      <p className="move-current">
        卡片：<b>{node.text.replace(/^❓\s*/, '').slice(0, 40)}</b>
      </p>
      <textarea
        className="reason-prompt"
        autoFocus
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder="可选：针对这张卡片，你想让 AI 往哪个方向推理？（留空则按默认分叉三式推理）"
      />
      <div className="modal-actions">
        <button onClick={onClose}>取消</button>
        <button className="primary" onClick={start}>开始推理</button>
      </div>
    </DialogShell>
  )
}
