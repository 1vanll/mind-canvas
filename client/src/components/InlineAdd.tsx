// 行内输入：分叉类型选择（决定 ↓ 标注行与边徽章）+ 体例输入，回车提交 / Esc 取消
import { useState } from 'react'
import { FORK_LABELS, type ForkType } from '../lib/lineOps'

const FORKS: (ForkType | null)[] = [null, ...FORK_LABELS]

export default function InlineAdd({
  onSubmit,
  onCancel,
}: {
  onSubmit: (text: string, fork?: ForkType) => void
  onCancel: () => void
}) {
  const [fork, setFork] = useState<ForkType | null>(null)
  const [text, setText] = useState('')

  return (
    <div className="inline-add">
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
      <input
        autoFocus
        value={text}
        placeholder="按你的体例写一行（↓/→/【】），回车提交，Esc 取消"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && text.trim()) onSubmit(text.trim(), fork ?? undefined)
          if (e.key === 'Escape') onCancel()
        }}
      />
    </div>
  )
}
