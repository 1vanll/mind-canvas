// @vitest-environment jsdom
// AI 提问记录栏：展示当前文件所有主动提问及对应结点
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import PromptHistoryPanel from './PromptHistoryPanel'
import { useAppStore } from '../store'

beforeEach(() => {
  useAppStore.setState({
    showPrompts: true,
    promptHistory: [
      { id: 'p1', prompt: '重点看成本端', nodeText: '检查清单：评审 & 排期', nodeLabel: 'L3-b', at: 1 },
      { id: 'p2', prompt: '如果反过来呢', nodeText: '「新功能上线计划」', nodeLabel: 'L0', at: 2 },
    ],
  })
})
afterEach(cleanup)

describe('AI 提问记录栏', () => {
  it('列出提问及对应结点，并可收起', () => {
    render(<PromptHistoryPanel />)

    expect(screen.getByText('AI 推理提问（2）')).toBeTruthy()
    expect(screen.getByText('重点看成本端')).toBeTruthy()
    expect(screen.getByText(/L3-b/)).toBeTruthy()
    expect(screen.getByText(/检查清单/)).toBeTruthy()
    expect(screen.getByText('如果反过来呢')).toBeTruthy()

    fireEvent.click(screen.getByText('收起'))
    expect(useAppStore.getState().showPrompts).toBe(false)
  })

  it('没有提问时显示空状态', () => {
    useAppStore.setState({ promptHistory: [] })
    render(<PromptHistoryPanel />)
    expect(screen.getByText('还没有主动提问。')).toBeTruthy()
  })
})
