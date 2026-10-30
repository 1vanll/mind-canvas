// 渲染错误边界：单张卡片/画布异常时保住应用壳，而不是整页卸载
import { Component, type ReactNode } from 'react'

export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error('[ui] 渲染错误:', error)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="empty-hint">
          画布渲染出错：{this.state.error.message}
          <button onClick={() => this.setState({ error: null })}>重试</button>
        </div>
      )
    }
    return this.props.children
  }
}
