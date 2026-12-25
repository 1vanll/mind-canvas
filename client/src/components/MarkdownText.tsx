// 卡片正文的 Markdown 渲染：支持 GFM + 原始 HTML（<u> 等），并做 sanitize
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import { attachmentUrl } from '../lib/imageRef'

const schema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'u'],
  attributes: {
    ...(defaultSchema.attributes ?? {}),
    u: [],
  },
}

// 允许当 HTML 渲染的标签（与 sanitize 白名单一致，另加下划线 <u>）
const ALLOWED_HTML_TAGS = new Set((schema.tagNames ?? []).map((t) => t.toLowerCase()))

// Markdown 会把 `List<EventDto>` 的 <EventDto>、`List<T>` 的 <T> 当成原始 HTML，
// 随后未知标签被 sanitize 吞掉。这里把白名单以外的 HTML 节点还原为普通文本；
// 行内代码是 inlineCode 节点，不经过这里，不受影响。
function remarkUnescapeUnknownHtml() {
  return (tree: { type?: string; value?: string; children?: unknown[] }) => {
    const visit = (node: { type?: string; value?: string; children?: unknown[] }) => {
      if (!Array.isArray(node.children)) return
      node.children = node.children.map((child) => {
        const c = child as { type?: string; value?: string; children?: unknown[] }
        if (c.type === 'html' && typeof c.value === 'string') {
          const m = /^<\/?([A-Za-z][A-Za-z0-9-]*)/.exec(c.value.trim())
          if (m && !ALLOWED_HTML_TAGS.has(m[1].toLowerCase())) {
            return { type: 'text', value: c.value }
          }
        }
        visit(c)
        return c
      })
    }
    visit(tree)
  }
}

export default function MarkdownText({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkUnescapeUnknownHtml]}
      rehypePlugins={[rehypeRaw, [rehypeSanitize, schema]]}
      components={{
        // 卡片是单行语境：去掉 <p> 包裹，避免块级间距
        p: ({ children }) => <>{children}</>,
        a: ({ href, children }) => (
          <a href={href} target="_blank" rel="noreferrer">{children}</a>
        ),
        // 相对 attachments/ 路径走同源附件 API（页面 URL 直连会 404）
        img: ({ src, alt }) => {
          const raw = typeof src === 'string' ? src : ''
          const mapped = /^(?:https?:|data:|\/api\/)/.test(raw) ? raw : attachmentUrl(raw)
          return <img src={mapped} alt={alt ?? ''} style={{ maxWidth: '100%' }} />
        },
      }}
    >
      {text}
    </ReactMarkdown>
  )
}
