import { describe, it, expect } from 'vitest'
import { parseMd, serializeMd } from './tree'
import { setCardColor } from './lineOps'

const md = '```shell\n「根」\n├─ A\n└─ B\n```\n'

describe('setCardColor', () => {
  it('设红：行尾加 🔴，解析 flags.red=true', () => {
    let pr = parseMd(md)
    const a = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    const lines = setCardColor(pr.lines, pr, a.id, 'red')
    pr = parseMd(serializeMd(pr, lines))
    const a2 = pr.blocks[0].nodes.find((n) => n.text.includes('A') && n.flags.red)!
    expect(a2).toBeTruthy()
    expect(a2.flags.blue).toBeFalsy()
    expect(lines[a2.lineIndex]).toContain('🔴')
  })

  it('设蓝：行尾加 🔵；切换时自动清除旧颜色', () => {
    let pr = parseMd(md)
    const a = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    let lines = setCardColor(pr.lines, pr, a.id, 'red')
    pr = parseMd(serializeMd(pr, lines))
    const a2 = pr.blocks[0].nodes.find((n) => n.flags.red)!
    lines = setCardColor(lines, pr, a2.id, 'blue')
    pr = parseMd(serializeMd(pr, lines))
    const a3 = pr.blocks[0].nodes.find((n) => n.flags.blue)!
    expect(a3.flags.red).toBeFalsy()
    expect(lines[a3.lineIndex]).not.toContain('🔴')
    expect(lines[a3.lineIndex]).toContain('🔵')
  })

  it('清除颜色：none 时移除所有颜色标记', () => {
    let pr = parseMd(md)
    const a = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    let lines = setCardColor(pr.lines, pr, a.id, 'red')
    pr = parseMd(serializeMd(pr, lines))
    const a2 = pr.blocks[0].nodes.find((n) => n.flags.red)!
    lines = setCardColor(lines, pr, a2.id, 'none')
    pr = parseMd(serializeMd(pr, lines))
    const a3 = pr.blocks[0].nodes.find((n) => n.text === 'A')!
    expect(a3.flags.red).toBeFalsy()
    expect(a3.flags.blue).toBeFalsy()
    expect(lines[a3.lineIndex]).not.toContain('🔴')
    expect(lines[a3.lineIndex]).not.toContain('🔵')
  })
})
