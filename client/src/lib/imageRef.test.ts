import { describe, it, expect } from 'vitest'
import { parseImageRef, attachmentUrl } from './imageRef'

describe('parseImageRef', () => {
  it('纯图片引用：空 alt 与有 alt 都正确', () => {
    expect(parseImageRef('![](attachments/a.png)')).toEqual({ alt: '', path: 'attachments/a.png' })
    expect(parseImageRef('![示意图](attachments/b.jpg)')).toEqual({ alt: '示意图', path: 'attachments/b.jpg' })
  })

  it('带首尾空白仍识别（行尾标记已由调用方剥掉）', () => {
    expect(parseImageRef('  ![](attachments/a.png)  ')).toEqual({ alt: '', path: 'attachments/a.png' })
  })

  it('普通文本 / 图文混排 / 空路径 → null', () => {
    expect(parseImageRef('这只是一句话')).toBeNull()
    expect(parseImageRef('图示 ![](attachments/a.png)')).toBeNull()
    expect(parseImageRef('![]()')).toBeNull()
  })
})

describe('attachmentUrl', () => {
  it('拼成同源 API URL 并转义', () => {
    expect(attachmentUrl('attachments/a.png')).toBe('/api/attachment?path=attachments%2Fa.png')
    expect(attachmentUrl('attachments/a b.png')).toContain('a%20b.png')
  })

  it('空/非法 → 空串（卡片据此显示缺失占位）', () => {
    expect(attachmentUrl('')).toBe('')
    expect(attachmentUrl(undefined as unknown as string)).toBe('')
  })
})
