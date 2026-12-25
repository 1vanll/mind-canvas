import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseMd, serializeMd, detectEol, type ParseResult, type TreeNode } from './tree'

const raw = readFileSync(new URL('./fixtures/sample.md', import.meta.url), 'utf8')

// 测试辅助：按文本找结点
function byText(pr: ParseResult, block: number, part: string): TreeNode {
  const n = pr.blocks[block].nodes.find((n) => n.text.includes(part))
  if (!n) throw new Error(`fixture 中找不到结点：${part}`)
  return n
}

describe('parseMd 无损 round-trip', () => {
  it('LF 原文逐字节还原', () => {
    expect(detectEol(raw)).toBe('\n')
    expect(serializeMd(parseMd(raw))).toBe(raw)
  })

  it('CRLF 文件逐字节还原', () => {
    const crlf = raw.replace(/\n/g, '\r\n')
    const pr = parseMd(crlf)
    expect(pr.eol).toBe('\r\n')
    expect(serializeMd(pr)).toBe(crlf)
  })
})

describe('parseMd 块结构', () => {
  const pr = parseMd(raw)

  it('每个非空 shell 块成为 TreeBlock（单根的新建树也算）', () => {
    expect(pr.blocks.length).toBe(3)
    // 第三个块（原「落地」块）：首行成为根结点，→ 行为其续行
    const b2 = pr.blocks[2]
    expect(b2.nodes.length).toBe(1)
    expect(b2.nodes[0].contLines.length).toBe(1)
  })

  it('检测混合 CRLF/LF（保存前拒绝，避免统一换行）', () => {
    expect(parseMd('a\r\nb\nc\r\n').mixedEol).toBe(true)
    expect(parseMd('a\r\nb\r\n').mixedEol).toBe(false)
    expect(parseMd('a\nb\n').mixedEol).toBe(false)
  })

  it('全角空格缩进按 3 列单位计算多级深度', () => {
    const pr = parseMd('```shell\n「根」\n└─ A\n│　└─ B\n│　│　└─ C\n```\n')
    const nodes = pr.blocks[0].nodes
    expect(nodes.find((n) => n.text === 'B')!.depth).toBe(1)
    expect(nodes.find((n) => n.text === 'C')!.depth).toBe(2)
    expect(nodes.find((n) => n.text === 'C')!.parent).toBe(nodes.find((n) => n.text === 'B')!.id)
  })

  it('块以树符行开头（无根行）时，所有无父结点都进入 roots', () => {
    const p = parseMd('```shell\n├─ A\n└─ B\n```\n')
    expect(p.blocks.length).toBe(1)
    expect(p.blocks[0].roots.length).toBe(2)
    expect(p.blocks[0].nodes.length).toBe(2)
    expect(p.blocks[0].nodes.every((n) => n.parent === null)).toBe(true)
  })

  it('只有一行根结点的块也能解析（新建树场景）', () => {
    const single = '```shell\n「新树的根」\n```\n'
    const p = parseMd(single)
    expect(p.blocks.length).toBe(1)
    expect(p.blocks[0].nodes.length).toBe(1)
    expect(p.blocks[0].nodes[0].text).toBe('「新树的根」')
  })

  it('收集标题（含层级与行号）', () => {
    expect(pr.headings.map((h) => h.text)).toContain('示例计划（树图版）')
    expect(pr.headings.map((h) => h.text)).toContain('第 1 页：示例计划树')
    expect(pr.headings.map((h) => h.text)).toContain('落地（无树符块，不应成为树）')
  })
})

describe('parseMd 树结构', () => {
  const pr = parseMd(raw)

  it('根结点、深度、父子、edgeLabel（↓ 注释行）', () => {
    const root = byText(pr, 0, '「新功能上线计划」')
    expect(pr.blocks[0].roots).toEqual([root.id])
    expect(root.parent).toBeNull()

    const a = byText(pr, 0, '「方案 A」')
    expect(a.depth).toBe(0)
    expect(a.parent).toBe(root.id)
    expect(a.edgeLabel).toBe('分类')
    expect(a.children.length).toBe(2)

    const b = byText(pr, 0, '「方案 B」')
    expect(b.depth).toBe(0)
    expect(b.parent).toBe(root.id)
    expect(b.edgeLabel).toBeUndefined() // ↓ 分类 只归属下一个结点

    const d2 = byText(pr, 0, '2）意识到，没有认识到要做的事')
    expect(d2.depth).toBe(2)
  })

  it('续行归属：→/↩/⚠ 无树符行挂到上一个结点', () => {
    const n = byText(pr, 0, '1）没有意识到的事')
    expect(n.contLines.length).toBe(3) // 2 个 → 续行 + 1 个缩进换行正文

    const m = byText(pr, 0, '2）认识到了，没控制住')
    expect(m.contLines.length).toBe(1) // → 建立机制 ✦

    const w = byText(pr, 0, '「能做的事情，没做好」')
    expect(w.contLines.length).toBe(2) // → 【命中 Fail】 + → ⚠ 审查
  })

  it('缩进换行正文（无 → 前缀）是续行，不是新根', () => {
    expect(pr.blocks[0].roots.length).toBe(1)
    const n = byText(pr, 0, '1）没有意识到的事')
    expect(n.contLines.some((i) => pr.lines[i].includes('②补充'))).toBe(true)
  })

  it('行内标记 → flags（❓/✓可控/✦/↩/⚠）', () => {
    expect(byText(pr, 0, '❓ 候选').flags.pending).toBe(true)
    expect(byText(pr, 0, '检查清单').flags.controllable).toBe(true)
    expect(byText(pr, 0, '2）认识到了').flags.aiOrigin).toBe(true)
    expect(byText(pr, 0, '1）没有「完全认识到」').flags.backref).toBe(true)
    expect(byText(pr, 0, '「能做的事情，没做好」').flags.warn).toBe(true)
  })

  it('多根、裸│行、全角空格缩进、块内 # 注释', () => {
    const b1 = pr.blocks[1]
    expect(b1.roots.length).toBe(2) // 「目标状态」FAIL + 「另一棵根」
    // 2根 + 6子 = 8；#注释行不产生结点
    expect(b1.nodes.length).toBe(8)
    expect(b1.nodes.some((n) => n.text.includes('演示'))).toBe(false)
    const fw = byText(pr, 1, '全角空格缩进')
    expect(fw.depth).toBe(1)
    expect(fw.parent).toBe(byText(pr, 1, '独立子结点').id)
  })

  it('卡片内的代码围栏不会提前关闭外层 shell 块', () => {
    const md = '```shell\n「根」\n└─ A\n   └─ B\n      ```js\n      const x = 1\n      ```\n      ~~~\n```\n'
    const pr = parseMd(md)
    expect(pr.blocks).toHaveLength(1)
    const b = pr.blocks[0].nodes.find((n) => n.text === 'B')!
    expect(b.contLines.length).toBeGreaterThanOrEqual(4)
  })

  it('块内注释不打断上一卡片的续行归属', () => {
    const pr = parseMd('```shell\n「根」\n└─ A\n   → cont1\n# 注释\n   → cont2\n```\n')
    const block = pr.blocks[0]
    const a = block.nodes.find((n) => n.text === 'A')!
    expect(a.contLines).toHaveLength(2)
    expect(block.nodes.filter((n) => n.depth < 0)).toHaveLength(1)
  })

  it('独立 ⚠ 行解析为卡片附注，不进入续行/子结点', () => {
    const md = '```shell\n「根」\n└─ 卡片\n   ⚠ 附注一\n   ⚠ 附注二\n```\n'
    const p = parseMd(md)
    const card = p.blocks[0].nodes.find((n) => n.text === '卡片')!
    expect(card.annotations.map((a) => a.text)).toEqual(['附注一', '附注二'])
    expect(card.contLines.length).toBe(0)
    expect(card.children.length).toBe(0)
    expect(serializeMd(p)).toBe(md)
  })
})

describe('〔左侧〕标记', () => {
  it('解析为 flags.sideLeft；无标记则为 false；round-trip 字节一致', () => {
    const md = '```shell\n「根」\n├─ 右侧分支\n└─ 左侧分支 〔左侧〕\n```\n'
    const p = parseMd(md)
    expect(p.blocks[0].nodes.find((n) => n.text === '左侧分支 〔左侧〕')!.flags.sideLeft).toBe(true)
    expect(p.blocks[0].nodes.find((n) => n.text === '右侧分支')!.flags.sideLeft).toBeFalsy()
    expect(serializeMd(p)).toBe(md)
  })
})

describe('〔右侧〕标记', () => {
  it('解析为 flags.sideRight；与 〔左侧〕 互斥独立；round-trip 字节一致', () => {
    const md = '```shell\n「根」\n├─ 右横 〔右侧〕\n└─ 左横 〔左侧〕\n```\n'
    const p = parseMd(md)
    expect(p.blocks[0].nodes.find((n) => n.text === '右横 〔右侧〕')!.flags.sideRight).toBe(true)
    expect(p.blocks[0].nodes.find((n) => n.text === '右横 〔右侧〕')!.flags.sideLeft).toBeFalsy()
    expect(serializeMd(p)).toBe(md)
  })
})

describe('〔分叉色〕标记', () => {
  it('〔分叉蓝〕/〔分叉紫〕/〔分叉红〕 解析为 flags.forkColor；round-trip 字节一致', () => {
    const md = '```shell\n「根」\n├─ 蓝 〔分叉蓝〕\n├─ 紫 〔分叉紫〕\n└─ 红 〔分叉红〕\n```\n'
    const p = parseMd(md)
    const by = (t: string) => p.blocks[0].nodes.find((n) => n.text.startsWith(t))!
    expect(by('蓝').flags.forkColor).toBe('blue')
    expect(by('紫').flags.forkColor).toBe('purple')
    expect(by('红').flags.forkColor).toBe('red')
    expect(by('蓝').flags.sideLeft).toBeFalsy()
    expect(serializeMd(p)).toBe(md)
  })
})

describe('〔文在上〕图片说明位置标记', () => {
  it('解析出 flags.imageTextAbove，文本保留原文，序列化往返字节一致', () => {
    const md = '```shell\n「根」\n└─ ![](attachments/a.png) 〔文在上〕\n```\n'
    const pr = parseMd(md)
    const n = pr.blocks[0].nodes.find((x) => x.text.includes('attachments/a.png'))!
    expect(n.flags.imageTextAbove).toBe(true)
    expect(n.text).toContain('〔文在上〕')
    expect(serializeMd(pr, pr.lines)).toBe(md)
  })

  it('无标记时 undefined；子结点/续行判定不受影响', () => {
    const md = '```shell\n「根」\n└─ ![](attachments/a.png)\n   → 说明行\n```\n'
    const pr = parseMd(md)
    const n = pr.blocks[0].nodes.find((x) => x.text.includes('attachments/a.png'))!
    expect(n.flags.imageTextAbove).toBeUndefined()
    expect(n.contLines.length).toBe(1)
  })
})

describe('汇聚标记（〔#id〕 / 〔汇聚 #id…〕）', () => {
  it('解析结点引用 id 与汇聚来源；round-trip 字节一致', () => {
    const md = '```shell\n「根」\n├─ A 〔#a1〕\n├─ B 〔#b2〕\n└─ 〔汇聚 #a1 #b2〕\n```\n'
    const p = parseMd(md)
    const nodes = p.blocks[0].nodes
    expect(nodes.find((n) => n.text === 'A 〔#a1〕')!.flags.nodeId).toBe('a1')
    expect(nodes.find((n) => n.text === 'B 〔#b2〕')!.flags.nodeId).toBe('b2')
    const target = nodes.find((n) => n.text.includes('〔汇聚'))!
    expect(target.flags.convergeFrom).toEqual(['a1', 'b2'])
    expect(target.flags.nodeId).toBeUndefined()
    expect(serializeMd(p)).toBe(md)
  })

  it('汇聚卡可以有正文，也可以同时有自己的 id', () => {
    const md = '```shell\n「根」\n├─ A 〔#a1〕\n├─ B 〔#b2〕\n└─ 汇总结论 〔#c3〕 〔汇聚 #a1 #b2〕\n```\n'
    const n = parseMd(md).blocks[0].nodes.find((x) => x.text.startsWith('汇总结论'))!
    expect(n.flags.convergeFrom).toEqual(['a1', 'b2'])
    expect(n.flags.nodeId).toBe('c3')
  })
})

describe('统一分叉名标记（〔下/左/右分叉名:文本〕）', () => {
  it('解析到父结点 flags；三个范围互不影响；round-trip 字节一致', () => {
    const md = '```shell\n「根」 〔下分叉名:归因〕 〔左分叉名:左因〕 〔右分叉名:右因〕\n├─ A\n└─ B\n```\n'
    const p = parseMd(md)
    const root = p.blocks[0].nodes.find((n) => n.text.startsWith('「根」'))!
    expect(root.flags.forkLabelDown).toBe('归因')
    expect(root.flags.forkLabelLeft).toBe('左因')
    expect(root.flags.forkLabelRight).toBe('右因')
    expect(serializeMd(p)).toBe(md)
  })

  it('没有标记时 undefined；正文中的普通文字不误判', () => {
    const p = parseMd('```shell\n「根」\n└─ 下分叉名不是标记\n```\n')
    const root = p.blocks[0].nodes.find((n) => n.text.startsWith('「根」'))!
    expect(root.flags.forkLabelDown).toBeUndefined()
  })
})
