// Markdown 视图：整文编辑（画布外的等效路径），失焦即保存；切文件时重置本地文本
import { useEffect, useState } from 'react'
import { useAppStore } from '../store'
import { serializeMd } from '../lib/tree'

export default function MarkdownView() {
  const { pr, lines, filePath, setMarkdownAll, save } = useAppStore()
  const [text, setText] = useState('')

  // 只在切换文件时同步，避免 AI 插入/自动保存覆盖用户正在输入的内容
  useEffect(() => {
    if (pr) setText(serializeMd(pr, lines))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath])

  return (
    <textarea
      className="md-editor"
      value={text}
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        setMarkdownAll(text)
        void save()
      }}
    />
  )
}
