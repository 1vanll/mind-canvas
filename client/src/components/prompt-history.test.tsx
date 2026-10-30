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

describe('提问记录的动作标识', () => {
  it('explain 记录带 ⌄/↑ 前缀；无 kind 的旧记录不加前缀', () => {
    useAppStore.setState({
      showPrompts: true,
      promptHistory: [
        { id: 'q1', prompt: '先讲物理层', nodeText: '计算机网络', nodeLabel: 'L0', at: 3, kind: 'explain-down' },
        { id: 'q2', prompt: '为什么相邻站', nodeText: '链路层', nodeLabel: 'L1-a', at: 4, kind: 'explain-up' },
        { id: 'q3', prompt: '旧条目', nodeText: '旧卡片', nodeLabel: 'L0', at: 5 },
      ],
    })
    render(<PromptHistoryPanel />)
    expect(screen.getByText('⌄')).toBeTruthy()
    expect(screen.getByText('↑')).toBeTruthy()
    // 旧条目照常渲染（kind 缺失不崩）
    expect(screen.getByText('旧条目')).toBeTruthy()
  })
})
