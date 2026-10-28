// Markdown 视图：整文编辑（画布外的等效路径），失焦不自动保存——由顶栏保存
import { useEffect, useState } from 'react'
import { useAppStore } from '../store'
import { serializeMd } from '../lib/tree'

export default function MarkdownView() {
  const { pr, lines, setMarkdownAll } = useAppStore()
  const [text, setText] = useState('')

  // 打开/外部变更时同步进编辑器；用户编辑不回写 store（失焦时回写）
  useEffect(() => {
    if (pr) setText(serializeMd(pr, lines))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pr])

  return (
    <textarea
      className="md-editor"
      value={text}
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => setMarkdownAll(text)}
    />
  )
}
