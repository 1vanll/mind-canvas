// 图片结点：结点主行就是一张图的 Markdown 引用 `![](attachments/xxx.png)`
// 卡片渲染与后续用途共用这里的解析/URL 拼接（不复制正则）

export interface ImageRef {
  alt: string
  path: string
}

const IMAGE_ONLY = /^\s*!\[([^\]]*)\]\(([^)]+)\)\s*$/

/** 主行是否「就是一张图」；图片若与文字混排（`文字 ![](x)`）不算图片结点 */
export function parseImageRef(text: string): ImageRef | null {
  const m = IMAGE_ONLY.exec(text)
  if (!m) return null
  const path = m[2].trim()
  if (!path) return null
  return { alt: m[1], path }
}

/** 附件相对路径 → 同源读取 URL（服务端只允许 attachments/ 下的图片） */
export function attachmentUrl(path: string): string {
  if (typeof path !== 'string' || !path.trim()) return ''
  return `/api/attachment?path=${encodeURIComponent(path.trim())}`
}
