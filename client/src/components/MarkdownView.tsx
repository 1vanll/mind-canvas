// Markdown 视图：整文编辑（画布外的等效路径），失焦即保存；切文件时重置本地文本
// 右键选中文本 → 转化为「另一棵树」（追加到文末，保留原文）
import { useEffect, useState } from 'react'
import { useAppStore } from '../store'
import { serializeMd } from '../lib/tree'

export default function MarkdownView() {
  const { pr, lines, filePath, setMarkdownAll, save, aiStructureSelection, aiBusy } = useAppStore()
  const [text, setText] = useState('')
  const [menu, setMenu] = useState<{ x: number; y: number; text: string } | null>(null)

  // 只在切换文件时同步，避免 AI 插入/自动保存覆盖用户正在输入的内容
  useEffect(() => {
    if (pr) setText(serializeMd(pr, lines))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath])

  // 点击任意处关闭右键菜单
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [menu])

  return (
    <>
      <textarea
        className="md-editor"
        value={text}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          setMarkdownAll(text)
          void save()
        }}
        onContextMenu={(e) => {
          const selected = window.getSelection()?.toString() ?? ''
          if (!selected.trim()) return // 无选区：保留浏览器默认菜单
          e.preventDefault()
          setMenu({ x: e.clientX, y: e.clientY, text: selected })
        }}
      />
      {menu && (
        <div
          className="sel-menu"
          style={{ left: menu.x, top: menu.y }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="sel-menu-title">选中内容</div>
          <button
            disabled={aiBusy}
            onClick={() => {
              void aiStructureSelection(menu.text)
              setMenu(null)
            }}
          >
            {aiBusy ? 'AI 提炼中…' : 'AI 转化为树（作为另一棵树，保留原文）'}
          </button>
        </div>
      )}
    </>
  )
}
