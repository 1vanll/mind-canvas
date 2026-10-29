// 卡片附注：AI 检验结果作为附注展示，可编辑、删除、多条
import { useState } from 'react'
import { useAppStore } from '../store'
import { getNode } from '../lib/tree'
import DialogShell from './DialogShell'
import MarkdownText from './MarkdownText'

export default function AnnotationPanel({
  nodeId,
  anchor,
  onClose,
}: {
  nodeId: string
  anchor?: { x: number; y: number }
  onClose: () => void
}) {
  const { pr, editAnnotation, removeAnnotation } = useAppStore()
  const [editing, setEditing] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const node = pr ? getNode(pr, nodeId) : undefined
  if (!node) return null
  const list = node.annotations

  return (
    <DialogShell anchor={anchor} onClose={onClose} className="annotation-modal" width={440}>
      <h4>卡片附注（{list.length}）</h4>
      {list.length === 0 && <p className="move-hint">还没有附注。执行「AI 检验」并采纳后会出现在这里。</p>}
      {list.map((a) => (
        <div className="annotation-item" key={a.lineIndex}>
          {editing === a.lineIndex ? (
            <>
              <textarea
                className="annotation-edit"
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <div className="annotation-actions">
                <button onClick={() => setEditing(null)}>取消</button>
                <button
                  className="primary"
                  onClick={() => {
                    if (draft.trim()) editAnnotation(node.id, a.lineIndex, draft.trim())
                    setEditing(null)
                  }}
                >
                  保存
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="annotation-text">
                {a.text.split(/；+/).map((s) => s.trim()).filter(Boolean).map((s, i) => (
                  <div className="annotation-para" key={i}><MarkdownText text={s} /></div>
                ))}
              </div>
              <div className="annotation-actions">
                <button onClick={() => { setEditing(a.lineIndex); setDraft(a.text) }}>编辑</button>
                <button className="danger" onClick={() => removeAnnotation(node.id, a.lineIndex)}>删除</button>
              </div>
            </>
          )}
        </div>
      ))}
      <div className="modal-actions">
        <button onClick={onClose}>关闭</button>
      </div>
    </DialogShell>
  )
}
