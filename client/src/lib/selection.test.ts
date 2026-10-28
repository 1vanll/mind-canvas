import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseMd, serializeMd } from './tree'
import { appendTreeBlock } from './lineOps'

const raw = readFileSync(new URL('./fixtures/sample.md', import.meta.url), 'utf8')

describe('appendTreeBlock（选区 → 另一棵树，保留原文）', () => {
  it('追加新 shell 块：首行成根、其余成为续行；原文不变', () => {
    const pr = parseMd(raw)
    const lines = appendTreeBlock(pr.lines, pr.eol, '第一行结论\n第二行理由\n\n第三行证据')
    const pr2 = parseMd(serializeMd(pr, lines))

    expect(pr2.blocks.length).toBe(pr.blocks.length + 1)
    const block = pr2.blocks[pr2.blocks.length - 1]
    expect(block.roots.length).toBe(1)
    const root = block.nodes.find((n) => n.id === block.roots[0])!
    expect(root.text).toBe('第一行结论')
    expect(root.contLines.length).toBe(2)
    expect(lines.some((l) => l.includes('第三行证据'))).toBe(true)
    // 原文行原样保留（前缀部分逐字节一致）
    expect(lines.slice(0, pr.lines.length).join('\n')).toBe(pr.lines.join('\n'))
  })

  it('空选区/纯空白：不产生新块', () => {
    const pr = parseMd(raw)
    expect(appendTreeBlock(pr.lines, pr.eol, '   \n\n')).toEqual(pr.lines)
  })

  it('多行中已有 → 前缀时不重复叠加', () => {
    const pr = parseMd(raw)
    const lines = appendTreeBlock(pr.lines, pr.eol, '根\n→ 已有箭头')
    const pr2 = parseMd(serializeMd(pr, lines))
    const block = pr2.blocks[pr2.blocks.length - 1]
    const root = block.nodes.find((n) => n.id === block.roots[0])!
    expect(pr2.lines[root.contLines[0]]).toContain('→ 已有箭头')
    expect(pr2.lines[root.contLines[0]]).not.toContain('→ →')
  })
})
