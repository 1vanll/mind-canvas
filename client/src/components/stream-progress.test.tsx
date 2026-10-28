// @vitest-environment jsdom
// AI 思考框：收起为右上角按钮且不阻挡点击；可再次展开
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import StreamProgress from './StreamProgress'
import { useAppStore } from '../store'

beforeEach(() => {
  useAppStore.setState({ streamText: 'token内容', streamAction: 'reason' })
})
afterEach(cleanup)

describe('StreamProgress 收起/展开', () => {
  it('默认收起为右上角按钮，且无遮罩层；点击展开后可再收起', () => {
    render(<StreamProgress />)
    expect(document.querySelector('.modal-overlay')).toBeNull() // 默认不阻挡仪表盘点击
    const mini = document.querySelector('.stream-mini') as HTMLElement
    expect(mini).toBeTruthy()
    expect(mini.textContent).toContain('AI 思考中')

    fireEvent.click(mini)
    expect(screen.getByText('AI 正在进一步推理…')).toBeTruthy()
    expect(document.querySelector('.modal-overlay')).toBeTruthy()

    fireEvent.click(screen.getByText('收起'))
    expect(document.querySelector('.modal-overlay')).toBeNull()
    expect(document.querySelector('.stream-mini')).toBeTruthy()
  })

  it('流结束（streamText=null）时不显示收起按钮或弹窗', () => {
    useAppStore.setState({ streamText: null })
    render(<StreamProgress />)
    expect(document.querySelector('.stream-mini')).toBeNull()
    expect(document.querySelector('.modal-overlay')).toBeNull()
  })
})
