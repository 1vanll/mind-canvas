// 行内输入：分叉类型选择（决定 ↓ 标注行与边徽章）+ 体例输入，回车提交 / Esc 取消
import { useEffect, useRef, useState } from 'react'
import { FORK_LABELS, type ForkType } from '../lib/lineOps'
import DialogShell from './DialogShell'

const FORKS: (ForkType | null)[] = [null, ...FORK_LABELS]

export default function InlineAdd({
  onSubmit,
  onCancel,
  anchor,
}: {
  onSubmit: (text: string, fork?: ForkType) => void
  onCancel: () => void
  anchor?: { x: number; y: number }
}) {
  const [fork, setFork] = useState<ForkType | null>(null)
  const [text, setText] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  // 点外部关闭：误触也能退出
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onCancel()
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [onCancel])

  return (
    <DialogShell anchor={anchor} onClose={onCancel} className="inline-add-modal" width={320}>
      <div className="inline-add" ref={ref}>
        <div className="ia-row">
          <span className="ia-label">分叉类型</span>
          {FORKS.map((f) => (
            <button
              key={f ?? '无'}
              className={`fork-btn${(f ?? null) === fork ? ' on' : ''}`}
              onClick={() => setFork(f)}
            >
              {f ?? '无'}
            </button>
          ))}
        </div>
        <textarea
          autoFocus
          rows={2}
          value={text}
          placeholder="按你的体例写一行（Enter 添加，Shift+Enter 换行，Esc 取消）"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              if (text.trim()) onSubmit(text.replace(/\s+$/, ''), fork ?? undefined)
            }
            if (e.key === 'Escape') onCancel()
          }}
        />
        <div className="ia-actions">
          <button onClick={onCancel}>取消</button>
          <button
            className="primary"
            onClick={() => { if (text.trim()) onSubmit(text.replace(/\s+$/, ''), fork ?? undefined) }}
          >
            添加
          </button>
        </div>
      </div>
    </DialogShell>
  )
}
