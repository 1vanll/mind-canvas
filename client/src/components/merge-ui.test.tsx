// @vitest-environment jsdom
// 合并到「只有根结点」的树：自动锁定根、隐藏左右选择、直接作为子结点
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import Card from './Card'
import { useAppStore } from '../store'
import { parseMd } from '../lib/tree'

const md = '```shell\n「源树」\n├─ A\n└─ B\n```\n\n```shell\n「目标根」\n```\n'
const POS = { id: 'p', x: 0, y: 0, w: 230, h: 60 }

function jsonRes(obj: unknown) { return { status: 200, ok: true, json: async () => obj } as Response }

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ ok: true, hash: 'h2' })))
  const pr = parseMd(md)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'm.md', hash: 'h', dirty: false,
    view: 'canvas', dir: 'TB', align: 'leaf', collapsed: new Set<string>(),
    error: null, selectedId: null, addingTo: null, aiBusy: false,
    streamText: null, streamAction: null,
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('合并到只有根结点的树', () => {
  it('显示提示、无左右选择；确认后 A 成为目标根的子结点', () => {
    const pr = useAppStore.getState().pr!
    const a = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    render(<Card node={a} pos={POS} collapsed={false} descendantCount={0} onToggle={() => {}} />)

    fireEvent.contextMenu(document.querySelector(`[data-node-id="${a.id}"]`)!, { clientX: 60, clientY: 60 })
    fireEvent.click(screen.getByText('⇄ 合并到其他树…'))

    expect(document.querySelector('.move-popover')!.closest('.move-layer')!.parentElement).toBe(document.body) // 贴结点标准
    expect(screen.getByText(/将直接作为它的子结点/)).toBeTruthy()
    expect(screen.queryByText('挂在目标')).toBeNull()
    fireEvent.click(screen.getByText('合并'))

    const s = useAppStore.getState()
    const root = s.pr!.blocks[1].nodes.find((n) => n.id === s.pr!.blocks[1].roots[0])!
    const child = s.pr!.blocks[1].nodes.find((n) => n.text === 'A')!
    expect(root.children).toEqual([child.id])
    expect(child.depth).toBe(0)
    expect(s.pr!.blocks[0].nodes.some((n) => n.text === 'A')).toBe(false)
  })
})
