// @vitest-environment jsdom
// AI 流（store 层）：reason→候选插入→采纳✦/拒绝；check→⚠注记采纳；归档门禁；降级错误
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { useAppStore, nodeTextKey } from './store'
import { parseMd } from './lib/tree'
import { subtreeMarkdown, updateNodeText } from './lib/lineOps'
import raw from './lib/fixtures/sample.md?raw'

function jsonRes(obj: unknown, status = 200) {
  return { status, ok: status < 400, json: async () => obj } as Response
}

const frame = (event: string, obj: unknown) => `event: ${event}\ndata: ${JSON.stringify(obj)}\n\n`
function sse(frames: string[]): Response {
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(c) { frames.forEach((f) => c.enqueue(enc.encode(f))); c.close() },
  })
  return { status: 200, ok: true, body } as Response
}

beforeEach(() => {
  localStorage.clear()
  const pr = parseMd(raw)
  useAppStore.setState({
    pr, lines: pr.lines, filePath: 'fixture.md', hash: 'h1', dirty: false,
    view: 'canvas', dir: 'TB', collapsed: new Set<string>(), error: null,
    aiBusy: false, selectedId: null, checkDraft: null, archiveDraft: null,
    streamText: null, streamAction: null, promptHistory: [], showPrompts: false, regenTarget: null,
  })
})

afterEach(() => vi.unstubAllGlobals())

function nodeOf(part: string) {
  const pr = useAppStore.getState().pr!
  for (const b of pr.blocks) {
    const n = b.nodes.find((x) => x.text.includes(part))
    if (n) return n
  }
  throw new Error('not found ' + part)
}

describe('aiReason 流', () => {
  it('返回候选→插入为 ❓ 子行→采纳一条(✦)→拒绝一条(消失)', async () => {
    const target = nodeOf('2）意识到，没有认识到要做的事')
    vi.stubGlobal('fetch', vi.fn(async () => sse([
      frame('token', { text: '<CANDIDATES>' }),
      frame('token', { text: '候选甲\n候选乙' }),
      frame('done', { ok: true, candidates: ['候选甲', '候选乙'] }),
    ])))

    await useAppStore.getState().aiReason(target.id)
    let s = useAppStore.getState()
    expect(s.lines.some((l) => l.includes('❓ 候选甲'))).toBe(true)
    expect(s.lines.some((l) => l.includes('❓ 候选乙'))).toBe(true)
    // 请求体含四层 context 的块内容与目标
    const body = JSON.parse((fetch as any).mock.calls[0][1].body)
    expect(body.action).toBe('reason')
    expect(body.targetText).toContain('2）意识到')

    const a = nodeOf('候选甲')
    useAppStore.getState().applyLines((l, pr) => adopt(l, pr, a.id))
    s = useAppStore.getState()
    expect(s.lines.some((l) => l.includes('候选甲') && l.includes('✦') && !l.includes('❓'))).toBe(true)

    useAppStore.getState().applyLines((l, pr) => reject(l, pr, nodeOf('候选乙').id))
    expect(useAppStore.getState().lines.some((l) => l.includes('候选乙'))).toBe(false)
  })

  it('cli-missing → error=ai:cli-missing，树不变', async () => {
    const before = useAppStore.getState().lines
    vi.stubGlobal('fetch', vi.fn(async () => sse([frame('error', { ok: false, error: 'cli-missing' })])))
    const target = nodeOf('「新功能上线计划」')
    await useAppStore.getState().aiReason(target.id)
    const s = useAppStore.getState()
    expect(s.error).toBe('ai:cli-missing')
    expect(s.lines).toEqual(before)
  })

  it('主动提问进入请求体 userPrompt，并记录对应结点', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sse([frame('done', { ok: true, candidates: ['候选'] })])))
    const target = nodeOf('检查清单')
    await useAppStore.getState().aiReason(target.id, '重点看成本端')
    const body = JSON.parse((fetch as any).mock.calls[0][1].body)
    expect(body.userPrompt).toBe('重点看成本端')

    const s = useAppStore.getState()
    expect(s.promptHistory).toHaveLength(1)
    expect(s.promptHistory[0].prompt).toBe('重点看成本端')
    expect(s.promptHistory[0].nodeText).toContain('检查清单')
    expect(s.promptHistory[0].nodeLabel).toMatch(/^L\d/)
    const saved = JSON.parse(localStorage.getItem('td:aiPrompts:fixture.md')!)
    expect(saved).toHaveLength(1)
  })

  it('未填写提问（默认推理）不写入提问记录', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sse([frame('done', { ok: true, candidates: ['候选'] })])))
    await useAppStore.getState().aiReason(nodeOf('检查清单').id)
    expect(useAppStore.getState().promptHistory).toHaveLength(0)
  })

  it('重新打开文件时读回该文件的提问记录', async () => {
    localStorage.setItem('td:aiPrompts:A.md', JSON.stringify([
      { id: 'x', prompt: '成本端怎么看', nodeText: '检查清单', nodeLabel: 'L3-b', at: 1 },
    ]))
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ content: raw, hash: 'hA' })))
    await useAppStore.getState().openFile('A.md')

    const s = useAppStore.getState()
    expect(s.promptHistory).toHaveLength(1)
    expect(s.promptHistory[0].prompt).toBe('成本端怎么看')
  })
})

describe('aiCheck 流', () => {
  it('返回审查→checkDraft 暂存→采纳为卡片附注（不新增子结点）', async () => {
    const target = nodeOf('检查清单')
    const nodesBefore = useAppStore.getState().pr!.blocks[0].nodes.length
    vi.stubGlobal('fetch', vi.fn(async () => sse([
      frame('done', { ok: true, check: '审查：分类维度是假设，建议附证伪条件。' }),
    ])))

    await useAppStore.getState().aiCheck(target.id)
    let s = useAppStore.getState()
    expect(s.checkDraft?.text).toContain('审查')
    expect(s.lines.some((l) => l.includes('分类维度是假设，建议附证伪条件'))).toBe(false) // 未采纳不落盘

    useAppStore.getState().adoptCheck()
    s = useAppStore.getState()
    const node = s.pr!.blocks[0].nodes.find((n) => n.text.includes('检查清单'))!
    expect(node.annotations.length).toBe(1)
    expect(node.annotations[0].text).toContain('审查')
    expect(s.pr!.blocks[0].nodes.length).toBe(nodesBefore) // 不新增卡片
    expect(s.checkDraft).toBeNull()
  })

  it('多行检验采纳：合并为一条附注，不产生子结点/伪根', async () => {
    const target = nodeOf('检查清单')
    const rootsBefore = useAppStore.getState().pr!.blocks[0].roots.length
    const nodesBefore = useAppStore.getState().pr!.blocks[0].nodes.length
    vi.stubGlobal('fetch', vi.fn(async () => sse([
      frame('done', { ok: true, check: '第一行结论\n第二行理由\n→ 第三行证据' }),
    ])))
    await useAppStore.getState().aiCheck(target.id)
    useAppStore.getState().adoptCheck()

    const s = useAppStore.getState()
    expect(s.pr!.blocks[0].roots.length).toBe(rootsBefore)
    expect(s.pr!.blocks[0].nodes.length).toBe(nodesBefore)
    const node = s.pr!.blocks[0].nodes.find((n) => n.text.includes('检查清单'))!
    expect(node.annotations.length).toBe(1)
    expect(node.annotations[0].text).toContain('第一行结论；第二行理由；→ 第三行证据')
  })

  it('AI 返回前切换文件：结果写回原文件，不污染当前文件', async () => {
    let resolveAi!: (v: Response) => void
    const aiPromise = new Promise<Response>((r) => { resolveAi = r })
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/api/file?')) {
        const p = decodeURIComponent(url.split('path=')[1])
        return jsonRes({ content: p === 'A.md' ? raw : '# B 文件\n', hash: p === 'A.md' ? 'hA' : 'hB' })
      }
      if (url.includes('/api/ai')) return aiPromise
      return jsonRes({ ok: true, hash: 'hA2' })
    })
    vi.stubGlobal('fetch', fetchMock)

    await useAppStore.getState().openFile('A.md')
    const target = nodeOf('检查清单')
    const pending = useAppStore.getState().aiReason(target.id)
    await useAppStore.getState().openFile('B.md') // 等待期间切文件

    resolveAi(sse([frame('done', { ok: true, candidates: ['跨文件候选'] })]))
    await pending

    const s = useAppStore.getState()
    expect(s.filePath).toBe('B.md')
    expect(s.lines.some((l) => l.includes('跨文件候选'))).toBe(false) // 当前文件不被污染
    expect(s.error).toBeNull()

    const put = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'PUT')!
    expect(put).toBeTruthy()
    const body = JSON.parse((put[1] as RequestInit).body as string)
    expect(body.path).toBe('A.md')
    expect(body.baseHash).toBe('hA')
    expect(body.content).toContain('❓ 跨文件候选')
  })

  it('拒绝=清空暂存，不落盘', async () => {
    const target = nodeOf('检查清单')
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ ok: true, check: 'X' })))
    await useAppStore.getState().aiCheck(target.id)
    useAppStore.getState().rejectCheck()
    expect(useAppStore.getState().checkDraft).toBeNull()
    expect(useAppStore.getState().lines.some((l) => l.includes('⚠ X'))).toBe(false)
  })
})

describe('归档流', () => {
  it('门禁：子树含 ❓ → 不发请求', async () => {
    const fetchMock = vi.fn(async () => jsonRes({ ok: true, caseMd: '### x' }))
    vi.stubGlobal('fetch', fetchMock)
    const target = nodeOf('2）意识到，没有认识到要做的事') // 子树里已有 ❓ 候选
    const ok = await useAppStore.getState().startArchive(target.id)
    expect(ok).toBe(false)
    expect(useAppStore.getState().archiveDraft).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('无 ❓ → AI 起草 → archiveDraft 可编辑 → 提交追加', async () => {
    const target = nodeOf('「目标状态」FAIL') // 第2块根，子树无候选
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/api/ai')) {
        const body = JSON.parse(init!.body as string)
        expect(body.action).toBe('archive')
        expect(body.blockMarkdown).toContain('目标状态')
        return jsonRes({ ok: true, caseMd: '### #案例9：力学（演示：转写）\n\n```shell\nA\n```\n' })
      }
      return jsonRes({ ok: true, hash: 'h9' }) // /api/archive
    }))

    const ok = await useAppStore.getState().startArchive(target.id)
    expect(ok).toBe(true)
    expect(useAppStore.getState().archiveDraft).toContain('#案例9')

    // 用户编辑草稿后提交
    useAppStore.setState({ archiveDraft: '### #案例9：改（演示：转写）\n' })
    const done = await useAppStore.getState().submitArchive()
    expect(done).toBe(true)
    const last = (fetch as any).mock.calls.at(-1)
    expect(last[0]).toContain('/api/archive')
  })
})

// lineOps 直引（避免测试文件顶部重复 import 语义混乱）
import { adoptCandidate as adopt, rejectCandidate as reject } from './lib/lineOps'

describe('aiExplainDown 流（AI解释·向下分叉）', () => {
  it('返回分支 → 插入为 ❓ 子行，请求体为 explain-down', async () => {
    const target = nodeOf('2）意识到，没有认识到要做的事')
    vi.stubGlobal('fetch', vi.fn(async () => sse([
      frame('done', { ok: true, candidates: ['物理层：信号怎么表示', '链路层：相邻站怎么不出错'] }),
    ])))
    await useAppStore.getState().aiExplainDown(target.id)
    const s = useAppStore.getState()
    expect(s.lines.some((l) => l.includes('❓ 物理层：信号怎么表示'))).toBe(true)
    expect(s.lines.some((l) => l.includes('❓ 链路层：相邻站怎么不出错'))).toBe(true)
    const body = JSON.parse((fetch as any).mock.calls[0][1].body)
    expect(body.action).toBe('explain-down')
    expect(body.targetText).toContain('2）意识到')
    expect(body.annotations).toBeUndefined()
  })

  it('带提问 → 进提问记录且 kind=explain-down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sse([frame('done', { ok: true, candidates: ['候选'] })])))
    await useAppStore.getState().aiExplainDown(nodeOf('检查清单').id, '先讲物理层')
    const body = JSON.parse((fetch as any).mock.calls[0][1].body)
    expect(body.userPrompt).toBe('先讲物理层')
    const s = useAppStore.getState()
    expect(s.promptHistory).toHaveLength(1)
    expect(s.promptHistory[0].kind).toBe('explain-down')
  })

  it('bad-output → error=ai:bad-output，树不变', async () => {
    const before = useAppStore.getState().lines
    vi.stubGlobal('fetch', vi.fn(async () => sse([frame('error', { ok: false, error: 'bad-output' })])))
    await useAppStore.getState().aiExplainDown(nodeOf('「新功能上线计划」').id)
    const s = useAppStore.getState()
    expect(s.error).toBe('ai:bad-output')
    expect(s.lines).toEqual(before)
  })
})

describe('aiExplainUp 流（AI解释·向上分叉）', () => {
  it('premise 直插父与子之间：子结点降一级、新行带 ✦、regenTarget 已设', async () => {
    const parent = nodeOf('「新功能上线计划」')
    const child = nodeOf('「方案 B」，已采用')
    vi.stubGlobal('fetch', vi.fn(async () => sse([frame('done', { ok: true, premise: '没有直通线：网络由短链路接力' })])))
    await useAppStore.getState().aiExplainUp(parent.id, child.id)

    const s = useAppStore.getState()
    const nodes = s.pr!.blocks.flatMap((b) => b.nodes)
    const mid = nodes.find((n) => n.text.includes('没有直通线'))!
    const c = nodes.find((n) => n.text.includes('「方案 B」'))!
    const p = nodes.find((n) => n.text.includes('「新功能上线计划」'))!
    expect(mid.parent).toBe(p.id)
    expect(c.parent).toBe(mid.id)
    expect(s.lines[s.lines.findIndex((l) => l.includes('没有直通线'))]).toContain('✦')
    expect(s.regenTarget).not.toBeNull()
    expect(s.regenTarget!.key).toContain('没有直通线')
    expect(s.regenTarget!.filePath).toBe('fixture.md')

    const body = JSON.parse((fetch as any).mock.calls[0][1].body)
    expect(body.action).toBe('explain-up')
    expect(body.parentText).toContain('「新功能上线计划」')
    expect(body.childText).toContain('「方案 B」')
  })

  it('流式期间子结点被编辑 → ai:stale，中间层不写入', async () => {
    const parent = nodeOf('「新功能上线计划」')
    const child = nodeOf('「方案 B」，已采用')
    vi.stubGlobal('fetch', vi.fn(async () => {
      const st = useAppStore.getState()
      const c = st.pr!.blocks.flatMap((b) => b.nodes).find((n) => n.text.includes('「方案 B」'))!
      st.applyLines((l, p) => updateNodeText(l, p, c.id, '「方案 B」改名'))
      return sse([frame('done', { ok: true, premise: '中间层Y' })])
    }))
    await useAppStore.getState().aiExplainUp(parent.id, child.id)
    const s = useAppStore.getState()
    expect(s.error).toBe('ai:stale')
    expect(s.lines.some((l) => l.includes('中间层Y'))).toBe(false)
  })

  it('流式期间切到别的文件 → 写回发起时的文件，当前文件不动', async () => {
    const pr0 = parseMd(raw)
    const parent = pr0.blocks[0].nodes.find((n) => n.text.includes('「新功能上线计划」'))!
    const child = pr0.blocks[0].nodes.find((n) => n.text.includes('「方案 B」'))!
    const puts: any[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => {
      const u = String(url)
      if (u.includes('/api/ai/stream')) {
        useAppStore.setState({ filePath: 'other.md' }) // 模拟切走
        return sse([frame('done', { ok: true, premise: '跨文件中间层' })])
      }
      if (u.includes('/api/file?')) return jsonRes({ content: raw, hash: 'h2' })
      if (u.includes('/api/file') && init?.method === 'PUT') {
        puts.push(JSON.parse(init.body))
        return jsonRes({ ok: true, hash: 'h3' })
      }
      return jsonRes({})
    }))
    await useAppStore.getState().aiExplainUp(parent.id, child.id)

    expect(puts).toHaveLength(1)
    expect(puts[0].path).toBe('fixture.md')
    expect(puts[0].content).toContain('跨文件中间层')
    const s = useAppStore.getState()
    expect(s.filePath).toBe('other.md')
    expect(s.lines.some((l) => l.includes('跨文件中间层'))).toBe(false)
  })
})

describe('aiExplainRegen（↻ 重新生成）', () => {
  it('携带上一版+附注重发，替换该行文本并更新 regenTarget', async () => {
    const parent = nodeOf('「新功能上线计划」')
    const child = nodeOf('「方案 B」，已采用')
    let n = 0
    vi.stubGlobal('fetch', vi.fn(async () => {
      n++
      return sse([frame('done', { ok: true, premise: n === 1 ? '旧版中间层' : '新版中间层' })])
    }))
    await useAppStore.getState().aiExplainUp(parent.id, child.id)
    expect(useAppStore.getState().lines.some((l) => l.includes('旧版中间层'))).toBe(true)

    await useAppStore.getState().aiExplainRegen('太抽象，从物理距离讲起')
    const s = useAppStore.getState()
    expect(s.lines.some((l) => l.includes('新版中间层'))).toBe(true)
    expect(s.lines.some((l) => l.includes('旧版中间层'))).toBe(false)
    expect(s.regenTarget!.key).toContain('新版中间层')

    // 只取 /api/ai/stream 的第 2 次调用（autosave 的 PUT 也走 fetch，会混进 calls）
    const streamCalls = (fetch as any).mock.calls.filter((c: any[]) => String(c[0]).includes('/api/ai/stream'))
    const body = JSON.parse(streamCalls[1][1].body)
    expect(body.action).toBe('explain-up')
    expect(body.prevText).toContain('旧版中间层')
    expect(body.note).toBe('太抽象，从物理距离讲起')
    // 附注进提问记录
    expect(s.promptHistory.some((e) => e.prompt === '太抽象，从物理距离讲起' && e.kind === 'explain-up')).toBe(true)
  })

  it('其他编辑后 regenTarget 清空 → aiExplainRegen 直接 return（不发请求）', async () => {
    const parent = nodeOf('「新功能上线计划」')
    const child = nodeOf('「方案 B」，已采用')
    vi.stubGlobal('fetch', vi.fn(async () => sse([frame('done', { ok: true, premise: '中间层Z' })])))
    await useAppStore.getState().aiExplainUp(parent.id, child.id)
    expect(useAppStore.getState().regenTarget).not.toBeNull()

    const other = nodeOf('检查清单')
    useAppStore.getState().applyLines((l, p) => updateNodeText(l, p, other.id, '检查清单：评审 & 排期（改）'))
    expect(useAppStore.getState().regenTarget).toBeNull()

    const streamCalls = () => (fetch as any).mock.calls.filter((c: any[]) => String(c[0]).includes('/api/ai/stream')).length
    const before = streamCalls()
    await useAppStore.getState().aiExplainRegen()
    expect(streamCalls()).toBe(before)
  })
})

describe('CR 修复回归', () => {
  it('↻ 重新生成后该行恰有一个 ✦（不出现 ✦ ✦）', async () => {
    const parent = nodeOf('「新功能上线计划」')
    const child = nodeOf('「方案 B」，已采用')
    let n = 0
    vi.stubGlobal('fetch', vi.fn(async () => {
      n++
      return sse([frame('done', { ok: true, premise: n === 1 ? '旧版' : '新版' })])
    }))
    await useAppStore.getState().aiExplainUp(parent.id, child.id)
    await useAppStore.getState().aiExplainRegen('改一下')
    const line = useAppStore.getState().lines.find((l) => l.includes('新版'))!
    expect(line.match(/✦/g)?.length).toBe(1)
  })

  it('跨文件写回成功后记录 ↻ 上下文（切回原文件可用）', async () => {
    const pr0 = parseMd(raw)
    const parent = pr0.blocks[0].nodes.find((n) => n.text.includes('「新功能上线计划」'))!
    const child = pr0.blocks[0].nodes.find((n) => n.text.includes('「方案 B」'))!
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => {
      const u = String(url)
      if (u.includes('/api/ai/stream')) {
        useAppStore.setState({ filePath: 'other.md' })
        return sse([frame('done', { ok: true, premise: '跨文件中间层' })])
      }
      if (u.includes('/api/file?')) return jsonRes({ content: raw, hash: 'h2' })
      if (u.includes('/api/file') && init?.method === 'PUT') return jsonRes({ ok: true, hash: 'h3' })
      return jsonRes({})
    }))
    await useAppStore.getState().aiExplainUp(parent.id, child.id)
    const rt = useAppStore.getState().regenTarget
    expect(rt).not.toBeNull()
    expect(rt!.filePath).toBe('fixture.md')
    expect(rt!.key).toContain('跨文件中间层')
  })

  it('↻ 定位限定在发起时的那棵树：另一棵树同文本结点即使行号更近也不误改', async () => {
    const parent = nodeOf('「新功能上线计划」')
    const child = nodeOf('「方案 B」，已采用')
    let n = 0
    vi.stubGlobal('fetch', vi.fn(async () => {
      n++
      return sse([frame('done', { ok: true, premise: n === 1 ? '中间层Q' : '新版Q' })])
    }))
    await useAppStore.getState().aiExplainUp(parent.id, child.id)
    const rt = useAppStore.getState().regenTarget!
    expect(rt.blockIndex).toBe(0)

    // 追加另一棵树，含同文本结点；并把 hintLine 人为指向它（模拟"距离更近"）
    const st = useAppStore.getState()
    const lines2 = [...st.lines, '', '```shell', '另一棵树', '└─ 中间层Q ✦', '```']
    const pr2 = parseMd(lines2.join('\n'))
    const dupLine = lines2.findIndex((l, i) => i > st.lines.length && l.includes('中间层Q'))
    useAppStore.setState({ lines: lines2, pr: pr2, regenTarget: { ...rt, hintLine: dupLine } })

    await useAppStore.getState().aiExplainRegen()
    const s2 = useAppStore.getState()
    expect(s2.lines.some((l) => l.includes('新版Q'))).toBe(true)
    // 另一棵树的同名结点保持原样
    expect(s2.lines[dupLine]).toContain('中间层Q')
    expect(s2.lines[dupLine]).not.toContain('新版Q')
  })
})

describe('nodeTextKey 图片标记', () => {
  it('剥掉〔文在上〕，图片引用本体保留', () => {
    expect(nodeTextKey('![](attachments/a.png) 〔文在上〕')).toBe(nodeTextKey('![](attachments/a.png)'))
  })
})
