import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { EventEmitter } from 'node:events'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../index'
import { DEFAULT_WORKSPACE_DIR, type AppConfig } from '../config'
import { buildPrompt, parseCandidates, parseCheck, parseCase, parseTreeSpec, runClaude, runClaudeStreamJson, buildExplainPrompt, parseBranches, parsePremise } from '../ai'

// 临时 vault：四层 context 文件 + 案例库
let vault = ''
let server: import('http').Server
let port = 0
const base = 'http://127.0.0.1'

beforeAll(async () => {
  vault = mkdtempSync(join(tmpdir(), 'td-ai-'))
  mkdirSync(join(vault, 'context'), { recursive: true })
  mkdirSync(join(vault, 'context'), { recursive: true })
  writeFileSync(join(vault, 'context/methodology-1.md'), '# 方法论\n问题树与分叉三式。\n', 'utf8')
  writeFileSync(join(vault, 'context/methodology-2.md'), '# 认知框架\n现象/规律/传导机制三层。\n', 'utf8')
  writeFileSync(join(vault, 'context/style-1.md'), '# 输出标准\n电报式高密度，删尽废话。\n', 'utf8')
  writeFileSync(join(vault, 'context/style-2.md'), '# 体例模板\n↓/<u>/【】 体例。\n', 'utf8')
  writeFileSync(
    join(vault, 'context/cases.md'),
    '### #案例7：旧例\n\n```shell\n#案例7：旧例（演示：结构）\nA\n↓\nB\n```\n\n### #案例8：旧例二\n\n```shell\n#案例8：旧例二（演示：结构）\nC\n```\n',
    'utf8',
  )

  const config: AppConfig = { vaultRoot: vault, workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: false }
  server = createApp(config, { runClaude: async () => '<CANDIDATES>\n候选甲\n候选乙\n</CANDIDATES>' }).listen(0)
  port = (server.address() as { port: number }).port
})

afterAll(() => new Promise<void>((r) => server?.close(() => r())))

describe('buildPrompt 四层 context', () => {
  it('含方法论两文件、体例两文件、树内容与动作指令标记', async () => {
    const p = buildPrompt(
      { methodology: '方法论内容-标记M', style: '输出标准内容-标记S' },
      'reason',
      { blockMarkdown: '树内容-标记T', targetText: '目标卡片X' },
    )
    expect(p).toContain('方法论内容-标记M')
    expect(p).toContain('输出标准内容-标记S')
    expect(p).toContain('树内容-标记T')
    expect(p).toContain('目标卡片X')
    expect(p).toContain('<CANDIDATES>')
    expect(p).toContain('仅这一棵')
    expect(p).not.toContain('全部卡片')
    expect(p).toContain('用容易理解的中文')
    expect(p).toContain('减少不必要的数学符号')
  })

  it('reason 指令精简：只保留推演任务+条数+方向多样，旧版方法论套话不再出现', () => {
    const p = buildPrompt({ methodology: 'M', style: 'S' }, 'reason', {
      blockMarkdown: 'T', targetText: 'X',
    })
    expect(p).toContain('从「目标卡片」往下继续推演，产出 2-5 条候选推理，每条候选推理代表不同方向')
    expect(p).not.toContain('找出目标卡片下尚未覆盖或有价值的分支方向')
    expect(p).not.toContain('必须针对附注中的意见重新推理') // 该 directive 由附注段落标题自带
  })

  it('检查动作：附注不进入 prompt；推理动作：附注作为独立段落', () => {
    const reason = buildPrompt({ methodology: 'M', style: 'S' }, 'reason', {
      blockMarkdown: 'T', targetText: 'X', annotations: ['附注A', '附注B'],
    })
    expect(reason).toContain('目标卡片的附注')
    expect(reason).toContain('- 附注A')
    expect(reason).toContain('- 附注B')

    const check = buildPrompt({ methodology: 'M', style: 'S' }, 'check', {
      blockMarkdown: 'T', targetText: 'X',
    })
    expect(check).not.toContain('目标卡片的附注')
    expect(check).not.toContain('附注A')
    expect(check).toContain('控制篇幅不要太长，保持言简意赅')
  })

  it('推理动作：用户主动提问进入独立段落；检验动作不进入', () => {
    const reason = buildPrompt({ methodology: 'M', style: 'S' }, 'reason', {
      blockMarkdown: 'T', targetText: 'X', userPrompt: '重点看成本端',
    })
    expect(reason).toContain('用户的针对性提问')
    expect(reason).toContain('重点看成本端')

    const check = buildPrompt({ methodology: 'M', style: 'S' }, 'check', {
      blockMarkdown: 'T', targetText: 'X', userPrompt: '重点看成本端',
    })
    expect(check).not.toContain('用户的针对性提问')
    expect(check).not.toContain('重点看成本端')
  })
})

describe('输出解析', () => {
  it('parseCandidates：取标记段、去噪、逐行', () => {
    const out = parseCandidates('前置噪音\n<CANDIDATES>\n  候选1 \n\n候选2\n</CANDIDATES>\n后置')
    expect(out).toEqual(['候选1', '候选2'])
  })
  it('parseCandidates：无标记段 → bad-output', () => {
    expect(() => parseCandidates('AI 忘了标记')).toThrow('bad-output')
  })
  it('parseCheck / parseCase 同理', () => {
    expect(parseCheck('x\n<CHECK>\n审查内容\n</CHECK>')).toBe('审查内容')
    expect(parseCase('<CASE>\n### 案例正文\n</CASE>')).toContain('案例正文')
    expect(() => parseCheck('没有标记')).toThrow('bad-output')
  })
  it('parseTreeSpec：合法 JSON 树通过；缺 root/非法 JSON → bad-output', () => {
    const spec = parseTreeSpec('<TREE>{"root":"根","children":[{"root":"子"}]}</TREE>')
    expect(spec.root).toBe('根')
    expect(spec.children?.[0].root).toBe('子')
    expect(() => parseTreeSpec('<TREE>不是JSON</TREE>')).toThrow('bad-output')
    expect(() => parseTreeSpec('<TREE>{"children":[]}</TREE>')).toThrow('bad-output')
    expect(() => parseTreeSpec('无标记')).toThrow('bad-output')
  })
})

describe('runClaude（注入 fakeSpawn）', () => {
  it('CLI 不存在 → cli-missing', async () => {
    const fakeSpawn = (() => {
      const ee = new EventEmitter() as any
      ee.stdout = new EventEmitter()
      ee.stderr = new EventEmitter()
      ee.stdin = { write() {}, end() {}, on() {} }
      setTimeout(() => ee.emit('error', Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' })), 1)
      return () => ee
    })() as unknown as () => any
    await expect(runClaude('p', { vaultRoot: '', workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: false }, fakeSpawn)).rejects.toThrow('cli-missing')
  })
  it('CLI 以隔离参数运行：禁工具/MCP/slash/会话，cwd 在临时目录', async () => {
    let captured: { cmd: string; args: string[]; opts: any } | undefined
    const fakeSpawn = ((cmd: string, args: string[], opts: any) => {
      captured = { cmd, args, opts }
      const ee = new EventEmitter() as any
      ee.stdout = new EventEmitter()
      ee.stderr = new EventEmitter()
      ee.stdin = { write() {}, end() {}, on() {} }
      setTimeout(() => { ee.stdout.emit('data', Buffer.from('ok')); ee.emit('close', 0) }, 1)
      return ee
    }) as any

    await runClaude('p', { vaultRoot: '', workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: false }, fakeSpawn)
    expect(captured?.cmd).toBe('claude')
    expect(captured?.args).toEqual(expect.arrayContaining([
      '--tools=', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--setting-sources', 'user',
    ]))
    expect(captured?.opts.cwd).toBe(tmpdir())
  })

  it('stdout 多字节 UTF-8 被分块读取时不产生替换字符', async () => {
    const payload = Buffer.from('你好世界', 'utf8')
    const fakeSpawn = (() => {
      const ee = new EventEmitter() as any
      ee.stdout = new EventEmitter()
      ee.stderr = new EventEmitter()
      ee.stdin = { write() {}, end() {}, on() {} }
      setTimeout(() => {
        ee.stdout.emit('data', payload.subarray(0, 4)) // 在“好”的字节中间切开
        ee.stdout.emit('data', payload.subarray(4))
        ee.emit('close', 0)
      }, 1)
      return () => ee
    })() as unknown as () => any
    const out = await runClaude('p', { vaultRoot: '', workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: false }, fakeSpawn)
    expect(out).toBe('你好世界')
    expect(out).not.toContain('�')
  })

  it('超时 → timeout', async () => {
    const fakeSpawn = (() => {
      const ee = new EventEmitter() as any
      ee.stdout = new EventEmitter()
      ee.stderr = new EventEmitter()
      ee.stdin = { write() {}, end() {}, on() {} }
      ee.kill = () => {}
      return () => ee
    }) as unknown as () => any
    await expect(runClaude('p', { vaultRoot: '', workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 0.05, claudeModel: '', explainSearch: false }, fakeSpawn)).rejects.toThrow('timeout')
  })
})

describe('runClaudeStreamJson（stream-json 增量）', () => {
  it('逐段回调 text_delta，忽略非 JSON 行，最终用 result 文本', async () => {
    const fakeSpawn = (() => {
      const ee = new EventEmitter() as any
      ee.stdout = new EventEmitter()
      ee.stderr = new EventEmitter()
      ee.stdin = { write() {}, end() {}, on() {} }
      setTimeout(() => {
        ee.stdout.emit('data', Buffer.from('[claude-code:unrecognized_model] x\n'))
        ee.stdout.emit('data', Buffer.from('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"你"}}}\n'))
        ee.stdout.emit('data', Buffer.from('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"好"}}}\n'))
        ee.stdout.emit('data', Buffer.from('{"type":"result","result":"你好"}\n'))
        ee.emit('close', 0)
      }, 1)
      return () => ee
    })() as unknown as () => any

    const tokens: string[] = []
    const out = await runClaudeStreamJson('p', { vaultRoot: '', workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: false }, (t) => tokens.push(t), fakeSpawn)
    expect(tokens.join('')).toBe('你好')
    expect(out).toBe('你好')
  })
})

describe('POST /api/ai（注入 fake runner）', () => {
  it('reason 动作返回候选数组', async () => {
    const res = await fetch(`${base}:${port}/api/ai`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'reason', blockMarkdown: '```shell\n「A」\n└─ B\n```', targetText: 'B' }),
    })
    const json = await res.json()
    expect(json.ok).toBe(true)
    expect(json.candidates).toEqual(['候选甲', '候选乙'])
  })

  it('aiContextFiles / aiCasesFile 可覆盖默认路径：读取自定义 context 与案例库', async () => {
    const customVault = mkdtempSync(join(tmpdir(), 'td-ai-custom-'))
    mkdirSync(join(customVault, 'ctx'), { recursive: true })
    mkdirSync(join(customVault, 'cases'), { recursive: true })
    writeFileSync(join(customVault, 'ctx/m1.md'), '方法论一内容-自定义M1', 'utf8')
    writeFileSync(join(customVault, 'ctx/m2.md'), '方法论二内容-自定义M2', 'utf8')
    writeFileSync(join(customVault, 'ctx/s1.md'), '体例一内容-自定义S1', 'utf8')
    writeFileSync(join(customVault, 'ctx/s2.md'), '体例二内容-自定义S2', 'utf8')
    const casesPath = join(customVault, 'cases/custom-cases.md')
    writeFileSync(casesPath, '### #案例1：自定义样例\n\n```shell\n#案例1：自定义样例（演示：结构）\nX\n↓\nY\n```\n', 'utf8')
    let captured = ''
    const cfg: AppConfig = {
      vaultRoot: customVault, workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: false,
      aiContextFiles: ['ctx/m1.md', 'ctx/m2.md', 'ctx/s1.md', 'ctx/s2.md'], aiCasesFile: 'cases/custom-cases.md',
    }
    const s3 = createApp(cfg, {
      runClaude: async (prompt) => { captured = prompt; return '<CANDIDATES>\n候选\n</CANDIDATES>' },
    }).listen(0)
    const p3 = (s3.address() as { port: number }).port
    const res = await fetch(`${base}:${p3}/api/ai`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'reason', blockMarkdown: '树', targetText: '卡' }),
    })
    expect((await res.json()).ok).toBe(true)
    expect(captured).toContain('方法论一内容-自定义M1')
    expect(captured).toContain('体例二内容-自定义S2')

    const before = readFileSync(casesPath, 'utf8')
    const arch = await fetch(`${base}:${p3}/api/archive`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ caseMd: '### #案例5：新案例\n\n```shell\n#案例5：新案例（演示：结构）\nA\n↓\nB\n```\n', baseHash: createHash('sha256').update(before).digest('hex') }),
    })
    expect(arch.status).toBe(200)
    expect(readFileSync(casesPath, 'utf8')).toContain('#案例5：新案例')
    await new Promise<void>((r) => s3.close(() => r()))
    rmSync(customVault, { recursive: true, force: true })
  })

  it('runner 抛 cli-missing → ok:false 降级（非 5xx）', async () => {
    const cfg: AppConfig = { vaultRoot: vault, workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: false }
    const s2 = createApp(cfg, { runClaude: async () => { throw new Error('cli-missing') } }).listen(0)
    const p2 = (s2.address() as { port: number }).port
    const res = await fetch(`${base}:${p2}/api/ai`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'check', blockMarkdown: 'x', targetText: 'x' }),
    })
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json).toEqual({ ok: false, error: 'cli-missing' })
    await new Promise<void>((r) => s2.close(() => r()))
  })

  it('structure 动作返回树 JSON（选区 → 树结构）', async () => {
    const cfg: AppConfig = { vaultRoot: vault, workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: false }
    const s2 = createApp(cfg, {
      runClaude: async () => '<TREE>{"root":"根问题","children":[{"root":"子1"},{"root":"子2"}]}</TREE>',
    }).listen(0)
    const p2 = (s2.address() as { port: number }).port
    const res = await fetch(`${base}:${p2}/api/ai`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'structure', blockMarkdown: '非标准笔记', targetText: '非标准笔记' }),
    })
    const json = await res.json()
    expect(json.ok).toBe(true)
    expect(json.tree.root).toBe('根问题')
    expect(json.tree.children.length).toBe(2)
    await new Promise<void>((r) => s2.close(() => r()))
  })

  it('POST /api/ai/stream：reason / check 也走流式并返回解析结果', async () => {
    const cfg: AppConfig = { vaultRoot: vault, workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: false }
    const s2 = createApp(cfg, {
      runClaudeStream: async (_p, _c, onToken) => {
        onToken('x')
        return '<CANDIDATES>\n甲\n乙\n</CANDIDATES>'
      },
    }).listen(0)
    const p2 = (s2.address() as { port: number }).port
    const res = await fetch(`${base}:${p2}/api/ai/stream`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'reason', blockMarkdown: '文本', targetText: '文本' }),
    })
    const text = await res.text()
    expect(text).toContain('event: done')
    expect(text).toContain('"candidates":["甲","乙"]')
    await new Promise<void>((r) => s2.close(() => r()))
  })

  it('POST /api/ai/stream：token 逐段推送，最后给 done 树 JSON', async () => {
    const cfg: AppConfig = { vaultRoot: vault, workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: false }
    const s2 = createApp(cfg, {
      runClaudeStream: async (_p, _c, onToken) => {
        onToken('<TREE>')
        onToken('{"root":"流式根","children":[]}')
        onToken('</TREE>')
        return '<TREE>{"root":"流式根","children":[]}</TREE>'
      },
    }).listen(0)
    const p2 = (s2.address() as { port: number }).port
    const res = await fetch(`${base}:${p2}/api/ai/stream`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'structure', blockMarkdown: '文本', targetText: '文本' }),
    })
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    const text = await res.text()
    expect(text).toContain('event: token')
    expect(text).toContain('流式根')
    expect(text).toContain('event: done')
    expect(text).toContain('"root":"流式根"')
    await new Promise<void>((r) => s2.close(() => r()))
  })
})

describe('POST /api/archive', () => {
  const casesRel = 'context/cases.md'

  it('追加案例并纠偏编号（现有最大 #案例8 → 新案例 #案例9）', async () => {
    const diskBefore = readFileSync(join(vault, casesRel), 'utf8')
    const caseMd = '### #案例3：测试归档（演示：转写）\n\n```shell\n#案例3：测试归档（演示：转写）\nA\n↓\nB\n```\n'
    const res = await fetch(`${base}:${port}/api/archive`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ caseMd, baseHash: createHash('sha256').update(diskBefore).digest('hex') }),
    })
    expect(res.status).toBe(200)
    const disk = readFileSync(join(vault, casesRel), 'utf8')
    expect(disk.length).toBeGreaterThan(diskBefore.length)
    expect(disk).toContain('#案例9：测试归档')
    expect(disk).not.toContain('#案例3：测试归档')
  })

  it('baseHash 不符 → 409 不落盘', async () => {
    const diskBefore = readFileSync(join(vault, casesRel), 'utf8')
    const res = await fetch(`${base}:${port}/api/archive`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ caseMd: '### #案例1：冲突\n', baseHash: '0'.repeat(64) }),
    })
    expect(res.status).toBe(409)
    expect(readFileSync(join(vault, casesRel), 'utf8')).toBe(diskBefore)
  })
})

describe('buildExplainPrompt（AI解释：两个动作，不注入 vault 层）', () => {
  it('explain-down：含表达要求/方法要点/树/目标卡片/正反例与 <BRANCHES> 指令', () => {
    const p = buildExplainPrompt('explain-down', { blockMarkdown: 'TREE-X', targetText: '计算机网络' })
    expect(p).toContain('【表达要求】')
    expect(p).toContain('【方法要点】')
    expect(p).toContain('TREE-X')
    expect(p).toContain('【目标卡片】')
    expect(p).toContain('计算机网络')
    expect(p).toContain('相邻两站之间怎么传不出错 → 链路层')
    expect(p).toContain('❌')
    expect(p).toContain('<BRANCHES>')
  })

  it('explain-up：目标为父+子两段，含正例与 <PREMISE> 恰一行指令', () => {
    const p = buildExplainPrompt('explain-up', {
      blockMarkdown: 'TREE-Y', parentText: '计算机网络', childText: '相邻两站怎么传不出错',
    })
    expect(p).toContain('【父结点（出发点）】')
    expect(p).toContain('【子结点（断档处）】')
    expect(p).toContain('没有直通线')
    expect(p).toContain('<PREMISE>')
    expect(p).toContain('恰一行')
  })

  it('不注入 vault 层：方法论/体例段标题不出现', () => {
    for (const act of ['explain-down', 'explain-up'] as const) {
      const p = buildExplainPrompt(act, { blockMarkdown: 'T', targetText: 'a', parentText: 'a', childText: 'b' })
      expect(p).not.toContain('第一层：方法论')
      expect(p).not.toContain('第二层：表达体例')
    }
  })

  it('userPrompt 进独立段落；up 重新生成时上一版+附注进段落', () => {
    const d = buildExplainPrompt('explain-down', { blockMarkdown: 'T', targetText: 'a', userPrompt: '先讲物理层' })
    expect(d).toContain('【用户的针对性提问（优先沿这个方向）】')
    expect(d).toContain('先讲物理层')

    const u = buildExplainPrompt('explain-up', {
      blockMarkdown: 'T', parentText: 'a', childText: 'b', prevText: '旧版中间结点', note: '太抽象',
    })
    expect(u).toContain('【上一版中间结点（用户不满意）】')
    expect(u).toContain('旧版中间结点')
    expect(u).toContain('【用户附注（上一版的问题，生成时修正）】')
    expect(u).toContain('太抽象')
  })
})

describe('parseBranches / parsePremise', () => {
  it('parseBranches：取标记段、去空行、逐行（宽松：不设上限）', () => {
    expect(parseBranches('<BRANCHES>\nA\n\nB\n</BRANCHES>')).toEqual(['A', 'B'])
    const many = `<BRANCHES>\n${Array.from({ length: 9 }, (_, i) => `b${i}`).join('\n')}\n</BRANCHES>`
    expect(parseBranches(many)).toHaveLength(9)
  })

  it('parseBranches：空段/无标记段 → bad-output', () => {
    expect(() => parseBranches('<BRANCHES>\n\n</BRANCHES>')).toThrow('bad-output')
    expect(() => parseBranches('没有标记段')).toThrow('bad-output')
  })

  it('parsePremise：恰一行通过；空段/两行 → bad-output', () => {
    expect(parsePremise('<PREMISE>\n没有直通线：网络由无数段短链路串成\n</PREMISE>')).toBe('没有直通线：网络由无数段短链路串成')
    expect(() => parsePremise('<PREMISE>\n\n</PREMISE>')).toThrow('bad-output')
    expect(() => parsePremise('<PREMISE>\n甲\n乙\n</PREMISE>')).toThrow('bad-output')
  })
})

describe('POST /api/ai/stream：explain 两动作', () => {
  const mk = (deps: Parameters<typeof createApp>[1]) => {
    const cfg: AppConfig = { vaultRoot: vault, workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: false }
    const s = createApp(cfg, deps).listen(0)
    return { s, p: (s.address() as { port: number }).port }
  }

  it('explain-down：返回 candidates，prompt 不注入 vault 层', async () => {
    let captured = ''
    const { s, p } = mk({
      runClaudeStream: async (prompt, _c, onToken) => {
        captured = prompt
        onToken('x')
        return '<BRANCHES>\n物理层\n链路层\n</BRANCHES>'
      },
    })
    const res = await fetch(`${base}:${p}/api/ai/stream`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'explain-down', blockMarkdown: '文本', targetText: '计算机网络' }),
    })
    const text = await res.text()
    expect(text).toContain('event: done')
    expect(text).toContain('"candidates":["物理层","链路层"]')
    expect(captured).toContain('【方法要点】')
    expect(captured).not.toContain('第一层：方法论')
    await new Promise<void>((r) => s.close(() => r()))
  })

  it('explain-up：返回 premise', async () => {
    const { s, p } = mk({
      runClaudeStream: async () => '<PREMISE>\n没有直通线：网络由短链路接力\n</PREMISE>',
    })
    const res = await fetch(`${base}:${p}/api/ai/stream`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'explain-up', blockMarkdown: '文本', parentText: '计算机网络', childText: '相邻两站不出错' }),
    })
    const text = await res.text()
    expect(text).toContain('"premise":"没有直通线：网络由短链路接力"')
    await new Promise<void>((r) => s.close(() => r()))
  })

  it('explain-up 缺 parentText/childText → 400', async () => {
    const { s, p } = mk({ runClaudeStream: async () => '<PREMISE>\nx\n</PREMISE>' })
    const res = await fetch(`${base}:${p}/api/ai/stream`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'explain-up', blockMarkdown: '文本' }),
    })
    expect(res.status).toBe(400)
    await new Promise<void>((r) => s.close(() => r()))
  })

  it('explain-up 输出多行 <PREMISE> → SSE error bad-output（不崩）', async () => {
    const { s, p } = mk({ runClaudeStream: async () => '<PREMISE>\n甲\n乙\n</PREMISE>' })
    const res = await fetch(`${base}:${p}/api/ai/stream`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'explain-up', blockMarkdown: '文本', parentText: 'a', childText: 'b' }),
    })
    const text = await res.text()
    expect(text).toContain('event: error')
    expect(text).toContain('bad-output')
    await new Promise<void>((r) => s.close(() => r()))
  })

  it('explainSearch=true 时仅 explain 调用放行（opts.allowWebSearch），reason 仍 false', async () => {
    const cfg: AppConfig = { vaultRoot: vault, workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: true }
    const seen: (boolean | undefined)[] = []
    const s = createApp(cfg, {
      runClaudeStream: async (_p, _c, _on, opts) => {
        seen.push(opts?.allowWebSearch)
        return '<CANDIDATES>\nA\n</CANDIDATES>'
      },
    }).listen(0)
    const p = (s.address() as { port: number }).port
    for (const action of ['explain-down', 'reason']) {
      await fetch(`${base}:${p}/api/ai/stream`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, blockMarkdown: '文本', targetText: 'A' }),
      }).then((r) => r.text())
    }
    expect(seen).toEqual([true, false])
    await new Promise<void>((r) => s.close(() => r()))
  })

  it('runClaudeStreamJson：allowWebSearch 换工具旗标（其余隔离参数不变）', async () => {
    const captured: string[][] = []
    const fakeSpawn = ((_cmd: string, args: string[]) => {
      captured.push(args)
      const ee = new EventEmitter() as any
      ee.stdout = new EventEmitter()
      ee.stderr = new EventEmitter()
      ee.stdin = { write() {}, end() {}, on() {} }
      setTimeout(() => { ee.stdout.emit('data', Buffer.from('{"type":"result","result":"ok"}\n')); ee.emit('close', 0) }, 1)
      return ee
    }) as any
    const cfg: AppConfig = { vaultRoot: '', workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '', explainSearch: false }
    await runClaudeStreamJson('p', cfg, () => {}, fakeSpawn, undefined, { allowWebSearch: true })
    await runClaudeStreamJson('p', cfg, () => {}, fakeSpawn)
    expect(captured[0]).toContain('--tools=WebSearch')
    expect(captured[0]).not.toContain('--tools=')
    // 只换 --tools 不授予权限（实测会 TOOL_DENIED），必须同时 --allowedTools
    expect(captured[0]).toContain('--allowedTools=WebSearch')
    expect(captured[0]).toContain('--strict-mcp-config')
    expect(captured[1]).toContain('--tools=')
    expect(captured[1]).not.toContain('--tools=WebSearch')
  })
})
