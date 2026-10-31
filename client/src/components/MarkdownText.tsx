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

export default function MarkdownText({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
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
