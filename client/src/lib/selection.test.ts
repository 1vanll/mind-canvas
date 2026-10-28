import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseMd, serializeMd } from './tree'
import { treeSpecToLines, appendTreeSpecBlock } from './lineOps'

const raw = readFileSync(new URL('./fixtures/sample.md', import.meta.url), 'utf8')

describe('treeSpecToLines（AI 树结构 → 体例树行）', () => {
  it('根在列 0，子结点 ├/└，孙结点带 │ 缩进', () => {
    const lines = treeSpecToLines({
      root: '根',
      children: [
        { root: '子1', children: [{ root: '孙1' }, { root: '孙2' }] },
        { root: '子2' },
      ],
    })
    expect(lines).toEqual([
      '根',
      '├─ 子1',
      '│  ├─ 孙1',
      '│  └─ 孙2',
      '└─ 子2',
    ])
  })

  it('只有根时输出单行；空文本子结点被忽略', () => {
    expect(treeSpecToLines({ root: '只有根' })).toEqual(['只有根'])
    expect(treeSpecToLines({ root: '根', children: [{ root: '   ' }] })).toEqual(['根'])
  })
})

describe('appendTreeSpecBlock（追加为文末新树，保留原文）', () => {
  it('追加 shell 块并解析出正确结构；原行不变', () => {
    const pr = parseMd(raw)
    const body = treeSpecToLines({ root: '第一行结论', children: [{ root: '第二行理由' }] })
    const lines = appendTreeSpecBlock(pr.lines, body)
    const pr2 = parseMd(serializeMd(pr, lines))

    expect(pr2.blocks.length).toBe(pr.blocks.length + 1)
    const block = pr2.blocks[pr2.blocks.length - 1]
    expect(block.roots.length).toBe(1)
    const root = block.nodes.find((n) => n.id === block.roots[0])!
    expect(root.text).toBe('第一行结论')
    expect(root.children.length).toBe(1)
    expect(lines.slice(0, pr.lines.length)).toEqual(pr.lines)
  })

  it('空 body 不产生新块', () => {
    const pr = parseMd(raw)
    expect(appendTreeSpecBlock(pr.lines, ['  ', ''])).toEqual(pr.lines)
  })
})
