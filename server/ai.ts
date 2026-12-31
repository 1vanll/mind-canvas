// AI 代理：四层 context 组装 → 本地 claude CLI 子进程 → 标记段解析。
// 约定：AI 只产出候选文本，标记段 <CANDIDATES>/<CHECK>/<CASE>；解析失败=bad-output（降级，不写任何文件）。

import { Router } from 'express'
import { spawn, execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { DEFAULT_AI_CASES_FILE, DEFAULT_AI_CONTEXT_FILES, type AppConfig } from './config'
import { withFileLocks, writeFileAtomic } from './fsSafe'

export type AiAction = 'reason' | 'check' | 'archive' | 'structure'

// 四层 context 文件（方法论×2 + 体例×2）与案例库路径：缺省见 server/config.ts，
// 可在 config.json 用 aiContextFiles / aiCasesFile 覆盖。

// 隔离 AI 子进程：禁用工具/MCP/slash/会话；只加载用户级设置（保留登录/鉴权），
// cwd 放到临时目录，避免读入本仓库的项目 CLAUDE.md/settings/hooks。
const CLI_ISOLATION_ARGS = [
  '--tools=',
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--no-session-persistence',
  '--setting-sources', 'user',
]
const cliSpawnOptions = { shell: process.platform === 'win32', cwd: tmpdir() }

/**
 * 工具放行：仅解释类动作在 config.explainSearch=true 时放行 WebSearch。
 * 只换 `--tools=` 不够——它只决定"工具可用"，不授予权限；实测缺 `--allowedTools`
 * 时调用被拒（TOOL_DENIED）。两者都用等号形式，避免可变参数吞掉后续旗标。
 */
function isolationArgs(allowWebSearch?: boolean): string[] {
  if (!allowWebSearch) return CLI_ISOLATION_ARGS
  return [...CLI_ISOLATION_ARGS.map((a) => (a === '--tools=' ? '--tools=WebSearch' : a)), '--allowedTools=WebSearch']
}

const INSTRUCTIONS: Record<AiAction, string> = {
  reason: `你的任务：从「目标卡片」往下继续推演，产出 2-5 条候选推理，每条候选推理代表不同方向。
格式：每条一行，裸文本（可用 →/↓ 前缀表达推导），不要树符、不要编号、不要解释。
只输出如下标记段，段外不要有任何内容：
<CANDIDATES>
候选行1
候选行2
</CANDIDATES>`,
  check: `你的任务：审查「目标卡片」这一步推理。
要求：①按方法论 Step4「审查论证」检查：该步的推导/分类/前提是否成立（只结合当前这棵树，不要引用其他树）；②反证法：假设这一步是错的，推导应该能观察到什么证据，逐条列出；③若发现该步隐含未声明的假设（如分类维度选择），指出并给出证伪条件。
格式：控制篇幅不要太长，保持言简意赅。
只输出如下标记段：
<CHECK>
审查内容
</CHECK>`,
  archive: `你的任务：把给定的树片段转写为案例库格式的一个完整案例。
要求：风格与「案例样例」完全一致：### #案例N：标题（演示：一句核心方法）作为标题 + 一个 \`\`\`shell 代码块，块内首行为 #案例N：标题（演示：…） 注释，正文用 ↓/→ 推导链体例（不是 ├─ 树符）；保留原文的关键内容与标记（✓可控等），删除 ❓。
只输出如下标记段：
<CASE>
### #案例N：…（完整案例 markdown）
</CASE>`,
  structure: `你的任务：把用户选中的一段文本（可能格式不标准：散文、列表、会议记录、零散句子）整理成一棵问题树。
要求：
1）找出这段话真正要回答的「根问题/主题」作为 root；
2）按文本里的论证、分类、因果、并列关系拆父子；每个结点一句话，尽量保留原文措辞；
3）不编造原文没有的信息；不确定的归到父结点下作为并列子结点，不要硬造层级；
4）深度一般不超过 4 层，宽度不超过 8。
只输出如下标记段（TREE 内必须是合法 JSON，不要 markdown 代码块）：
<TREE>
{"root":"根问题/主题","children":[{"root":"子结点","children":[]}]}
</TREE>`,
}

export interface PromptCtx {
  blockMarkdown: string
  targetText: string
  annotations?: string[]
  userPrompt?: string
  caseSample?: string
}

/** 表达要求：所有动作共用的一句（构建 prompt 的层，与 vault 文件无关） */
const EXPRESSION_RULE = '【表达要求】用容易理解的中文；不要乱用或堆砌词汇，不造术语；能用日常说法就不用抽象名词；减少不必要的数学符号、公式和变量名（必须使用时要先用大白话解释它是什么意思）。\n'

export function buildPrompt(layers: { methodology: string; style: string }, action: AiAction, ctx: PromptCtx): string {
  const parts = [
    '你正在协助用户使用「MindCanvas」。以下是用户的思维体系与要求，严格遵守。\n',
    EXPRESSION_RULE,
    '【第一层：方法论】\n' + layers.methodology,
    '\n【第二层：表达体例】\n' + layers.style,
    '\n【第三层：当前问题树（仅这一棵，不要引用其他树）】\n' + ctx.blockMarkdown,
    '\n【目标卡片】\n' + ctx.targetText,
  ]
  if (action === 'reason' && ctx.annotations && ctx.annotations.length > 0) {
    parts.push('\n【目标卡片的附注（请针对这些意见重新推理）】\n' + ctx.annotations.map((a) => `- ${a}`).join('\n'))
  }
  if (action === 'reason' && ctx.userPrompt?.trim()) {
    parts.push('\n【用户的针对性提问（优先沿这个方向推理；若与卡片无关，先指出再回到卡片）】\n' + ctx.userPrompt.trim())
  }
  if (action === 'archive' && ctx.caseSample) parts.push('\n【案例样例（风格对齐它）】\n' + ctx.caseSample)
  parts.push('\n【第四层：任务指令】\n' + INSTRUCTIONS[action])
  return parts.join('\n')
}

function extract(text: string, tag: string): string {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(text)
  if (!m) throw new Error('bad-output')
  return m[1].trim()
}

// ── AI解释（理解分叉）：向下铺结构 / 向上补断档 ────────────────────────────
// 与四层 context 的 reason/check 不同：这里不读 vault 文件（方法论/体例全文对单行卡片是噪声），
// 只保留「表达要求 + 方法要点 + 当前树 + 目标 + 指令」五段。

export type ExplainAction = 'explain-down' | 'explain-up'

export interface ExplainCtx {
  blockMarkdown: string
  /** 向下分叉：要解释的卡片 */
  targetText?: string
  /** 向上分叉：断档边的两端 */
  parentText?: string
  childText?: string
  userPrompt?: string
  /** 向上分叉重新生成：上一版中间结点 */
  prevText?: string
  /** 向上分叉重新生成：用户附注（上一版哪里不对） */
  note?: string
}

const EXPLAIN_METHOD = `【方法要点】理解一门知识 = 树上每一步都能从上一层推导出来：答得出「为什么是这几条」「为什么从这步到那步」。答不出就补中间层（溯因），不要硬记。`

const EXPLAIN_INSTRUCTIONS: Record<ExplainAction, string> = {
  'explain-down': `你的任务：解释「目标卡片」这个知识点里面是什么——按知识本来的结构，分解出这一层的主要内容分支。
方法：像分类讨论一样切分——每条分支是同一层的一个主要部分；分支之间不重叠，合起来覆盖这一层主体；不引入当前树里已有的内容。
数量与格式：2-6 条；每条一行裸文本（可用 → 前缀），不要树符、编号、解释。
自查（每条都要过）：
- 说清一个部分，不空泛（❌「网络很重要，要加强学习」）
- 属于这一层，不跳级（❌只丢一个「分层模型」而不给这一层的实际部分）
- 正例：「相邻两站之间怎么传不出错 → 链路层」
只输出如下标记段，段外不要有任何内容：
<BRANCHES>
分支1
分支2
</BRANCHES>`,
  'explain-up': `你的任务：用户在「父结点 → 子结点」这一步断档了。补一个中间结点 M，使 父 → M → 子 每一步都走得通。
方法：把这一步的理解间距对半切开——M 是从父推出子所缺的那一环（隐含前提、未展开的中间概念，或拆小的一步），不是两端信息的复述。
自查：
- 补上后链路显然通：看完 M 就明白「为什么从父能到子」
- ❌「网络由多个结点组成」（复述两端，没打通推导）
- 正例（父=计算机网络，子=相邻两站怎么传不出错）：「没有直通线：网络由无数段短链路串成，端到端靠接力」
格式：恰一行裸文本，不造术语，长度与普通卡片一行相当。
只输出如下标记段，段外不要有任何内容：
<PREMISE>
（这一行就是中间结点）
</PREMISE>`,
}

export function buildExplainPrompt(action: ExplainAction, ctx: ExplainCtx): string {
  const parts = [
    '你正在协助用户使用「MindCanvas」，帮用户把一个知识点真正理解透。\n',
    EXPRESSION_RULE,
    EXPLAIN_METHOD,
    '\n【当前问题树（仅这一棵，不要引用其他树）】\n' + ctx.blockMarkdown,
  ]
  if (action === 'explain-down') {
    parts.push('\n【目标卡片】\n' + (ctx.targetText ?? ''))
  } else {
    parts.push('\n【父结点（出发点）】\n' + (ctx.parentText ?? ''))
    parts.push('\n【子结点（断档处）】\n' + (ctx.childText ?? ''))
  }
  if (ctx.userPrompt?.trim()) {
    parts.push('\n【用户的针对性提问（优先沿这个方向）】\n' + ctx.userPrompt.trim())
  }
  if (action === 'explain-up' && ctx.prevText?.trim()) {
    parts.push('\n【上一版中间结点（用户不满意）】\n' + ctx.prevText.trim())
  }
  if (action === 'explain-up' && ctx.note?.trim()) {
    parts.push('\n【用户附注（上一版的问题，生成时修正）】\n' + ctx.note.trim())
  }
  parts.push('\n【任务指令】\n' + EXPLAIN_INSTRUCTIONS[action])
  return parts.join('\n')
}

export function parseBranches(text: string): string[] {
  const inner = extract(text, 'BRANCHES')
  const lines = inner.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0)
  if (lines.length === 0) throw new Error('bad-output')
  return lines
}

export function parsePremise(text: string): string {
  const inner = extract(text, 'PREMISE')
  const lines = inner.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0)
  if (lines.length !== 1) throw new Error('bad-output')
  return lines[0]
}

export function parseCandidates(text: string): string[] {
  const inner = extract(text, 'CANDIDATES')
  const lines = inner.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0)
  if (lines.length === 0) throw new Error('bad-output')
  return lines
}
export function parseCheck(text: string): string {
  return extract(text, 'CHECK')
}
export function parseCase(text: string): string {
  return extract(text, 'CASE')
}

export interface TreeSpec {
  root: string
  children?: TreeSpec[]
}

export function parseTreeSpec(text: string): TreeSpec {
  const raw = extract(text, 'TREE')
  let obj: unknown
  try {
    obj = JSON.parse(raw)
  } catch {
    throw new Error('bad-output')
  }
  let count = 0
  const validate = (n: any, depth: number): n is TreeSpec => {
    if (!n || typeof n.root !== 'string' || n.root.trim() === '') return false
    if (n.root.length > 10_000 || depth > 40 || ++count > 5_000) return false
    if (n.children !== undefined && (!Array.isArray(n.children) || n.children.length > 200 || !n.children.every((c: unknown) => validate(c, depth + 1)))) return false
    return true
  }
  if (!validate(obj, 0)) throw new Error('bad-output')
  return obj
}

/** 子进程注入点：默认 node:child_process.spawn，测试注入 fake */
type SpawnFn = (cmd: string, args: string[], opts: { shell: boolean; cwd?: string }) => any
const defaultSpawn: SpawnFn = (cmd, args, opts) => spawn(cmd, args, opts)

function claudeAvailable(): boolean {
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

export async function runClaude(
  prompt: string,
  config: AppConfig,
  spawnImpl: SpawnFn = defaultSpawn,
  onToken?: (chunk: string) => void,
  onSpawn?: (kill: () => void) => void,
  opts?: { allowWebSearch?: boolean },
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    if (spawnImpl === defaultSpawn && !claudeAvailable()) {
      reject(new Error('cli-missing'))
      return
    }
    let child: any
    try {
      const args = ['-p', '--output-format', 'text', ...isolationArgs(opts?.allowWebSearch), ...(config.claudeModel ? ['--model', config.claudeModel] : [])]
      child = spawnImpl('claude', args, cliSpawnOptions)
    } catch (e) {
      reject(new Error('cli-missing'))
      return
    }

    let out = ''
    let errOut = ''
    const outDecoder = new TextDecoder('utf-8')
    const errDecoder = new TextDecoder('utf-8')
    let settled = false
    const fail = (code: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new Error(code))
    }
    const done = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(out)
    }

    const killTree = () => {
      try {
        if (process.platform === 'win32' && child?.pid) {
          // Windows 下 kill 只杀 shell，需杀整棵树
          spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { shell: false })
        } else {
          child?.kill()
        }
      } catch { /* 忽略 */ }
    }

    const timer = setTimeout(() => { killTree(); fail('timeout') }, config.aiTimeoutSec * 1000)
    onSpawn?.(killTree)

    child.on?.('error', (err: NodeJS.ErrnoException) => fail(err?.code === 'ENOENT' ? 'cli-missing' : 'cli-missing'))
    child.stdout?.on('data', (d: Buffer) => {
      const s = outDecoder.decode(d, { stream: true })
      out += s
      onToken?.(s)
    })
    child.stderr?.on('data', (d: Buffer) => { errOut += errDecoder.decode(d, { stream: true }) })
    // stdin 的 error 必须监听：CLI 提前退出时写大 prompt 会触发未捕获异常，拖垮整个服务
    child.stdin?.on?.('error', () => { /* 忽略，由 close/error 分支归类 */ })
    child.on?.('close', (code?: number) => {
      out += outDecoder.decode()
      errOut += errDecoder.decode()
      if (!out.trim() && code !== 0 && /not found|不是内部或外部命令|no such file|command not found/i.test(errOut)) {
        fail('cli-missing')
        return
      }
      done()
    })

    child.stdin?.write(prompt, 'utf8')
    child.stdin?.end()
  })
}

/** 流式调用：解析 claude --output-format stream-json 的 text_delta，实现真正的 token 流 */
export function runClaudeStreamJson(
  prompt: string,
  config: AppConfig,
  onToken: (chunk: string) => void,
  spawnImpl: SpawnFn = defaultSpawn,
  onSpawn?: (kill: () => void) => void,
  opts?: { allowWebSearch?: boolean },
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    if (spawnImpl === defaultSpawn && !claudeAvailable()) {
      reject(new Error('cli-missing'))
      return
    }
    let child: any
    try {
      const args = [
        '-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
        ...isolationArgs(opts?.allowWebSearch),
        ...(config.claudeModel ? ['--model', config.claudeModel] : []),
      ]
      child = spawnImpl('claude', args, cliSpawnOptions)
    } catch {
      reject(new Error('cli-missing'))
      return
    }

    let lineBuf = ''
    let deltaText = ''
    let finalText = ''
    let errOut = ''
    const outDecoder = new TextDecoder('utf-8')
    const errDecoder = new TextDecoder('utf-8')
    let settled = false

    const fail = (code: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new Error(code))
    }
    const done = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(finalText || deltaText)
    }
    const killTree = () => {
      try {
        if (process.platform === 'win32' && child?.pid) {
          spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { shell: false })
        } else {
          child?.kill()
        }
      } catch { /* 忽略 */ }
    }
    const timer = setTimeout(() => { killTree(); fail('timeout') }, config.aiTimeoutSec * 1000)
    onSpawn?.(killTree)

    const handleLine = (line: string) => {
      const t = line.trim()
      if (!t.startsWith('{')) return // 忽略 [claude-code:...] 等非 JSON 行
      let obj: any
      try { obj = JSON.parse(t) } catch { return }
      if (obj.type === 'stream_event' && obj.event?.type === 'content_block_delta') {
        const d = obj.event.delta
        if (d?.type === 'text_delta' && typeof d.text === 'string') {
          deltaText += d.text
          onToken(d.text)
        }
      } else if (obj.type === 'result' && typeof obj.result === 'string') {
        finalText = obj.result
      }
    }

    child.on?.('error', () => fail('cli-missing'))
    child.stdout?.on('data', (d: Buffer) => {
      lineBuf += outDecoder.decode(d, { stream: true })
      let idx: number
      while ((idx = lineBuf.indexOf('\n')) >= 0) {
        const line = lineBuf.slice(0, idx)
        lineBuf = lineBuf.slice(idx + 1)
        handleLine(line)
      }
    })
    child.stderr?.on('data', (d: Buffer) => { errOut += errDecoder.decode(d, { stream: true }) })
    child.stdin?.on?.('error', () => { /* 忽略 */ })
    child.on?.('close', (code?: number) => {
      lineBuf += outDecoder.decode()
      errOut += errDecoder.decode()
      if (lineBuf.trim()) handleLine(lineBuf)
      if (!deltaText && !finalText && code !== 0 && /not found|不是内部或外部命令|no such file|command not found/i.test(errOut)) {
        fail('cli-missing')
        return
      }
      done()
    })

    child.stdin?.write(prompt, 'utf8')
    child.stdin?.end()
  })
}

/** 纠偏案例编号：现有最大 #案例N，caseMd 标题号 ≤ N 时改写为 N+1 */
function renumberCase(caseMd: string, existing: string): string {
  const nums = [...existing.matchAll(/^[ \t]*(?:#{1,6}[ \t]+)?#案例(\d+)/gm)].map((m) => Number(m[1]))
  const max = nums.length > 0 ? Math.max(...nums) : 0
  // 只改行首的案例标题（含代码块内标题），不改正文明细里的“见 #案例N”引用
  return caseMd.split(/\r?\n/).map((line) => {
    const m = /^([ \t]*(?:#{1,6}[ \t]+)?#案例)(\d+)/.exec(line)
    if (!m) return line
    const n = Number(m[2])
    return n <= max ? `${m[1]}${max + 1}${line.slice(m[0].length)}` : line
  }).join('\n')
}

export interface AiDeps {
  runClaude?: (prompt: string, config: AppConfig) => Promise<string>
  runClaudeStream?: (prompt: string, config: AppConfig, onToken: (chunk: string) => void, opts?: { allowWebSearch?: boolean }) => Promise<string>
}

export function createAiRouter(config: AppConfig, deps: AiDeps = {}): Router {
  const router = Router()
  const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex')
  const contextFiles = config.aiContextFiles ?? [...DEFAULT_AI_CONTEXT_FILES]
  const casesRel = config.aiCasesFile ?? DEFAULT_AI_CASES_FILE
  let activeAi = 0

  router.post('/api/ai/stream', async (req, res) => {
    const { action, blockMarkdown, targetText, annotations, userPrompt, parentText, childText, prevText, note } = req.body as {
      action?: string; blockMarkdown?: string; targetText?: string; annotations?: string[]
      userPrompt?: string; parentText?: string; childText?: string; prevText?: string; note?: string
    }
    const allowed = action === 'structure' || action === 'reason' || action === 'check' || action === 'explain-down' || action === 'explain-up'
    const isExplain = action === 'explain-down' || action === 'explain-up'
    const badAnnotations = annotations !== undefined && (!Array.isArray(annotations) || annotations.length > 50 || annotations.some((a) => typeof a !== 'string' || a.length > 10_000))
    const badPrompt = [userPrompt, prevText, note].some((v) => v !== undefined && (typeof v !== 'string' || v.length > 20_000))
    const badText = (v: string | undefined) => v !== undefined && (typeof v !== 'string' || v.length > 20_000)
    // 解释动作的目标：down 要卡片文本；up 要断档边的两端
    const badExplainTarget = isExplain && (
      action === 'explain-down'
        ? typeof targetText !== 'string' || targetText.trim() === ''
        : typeof parentText !== 'string' || parentText.trim() === '' || typeof childText !== 'string' || childText.trim() === ''
    )
    if (
      !allowed ||
      typeof blockMarkdown !== 'string' || blockMarkdown.trim() === '' || blockMarkdown.length > 2_000_000 ||
      badText(targetText) || badText(parentText) || badText(childText) ||
      badAnnotations || badPrompt || badExplainTarget
    ) {
      res.status(400).json({ ok: false, error: '参数不完整或超限' })
      return
    }
    const act = action as AiAction | ExplainAction
    if (activeAi >= 2) {
      res.status(429).json({ ok: false, error: 'too-many-ai-requests' })
      return
    }
    activeAi++
    res.once('close', () => { activeAi = Math.max(0, activeAi - 1) })
    const runStream = deps.runClaudeStream ?? ((p: string, c: AppConfig, onToken: (t: string) => void, o?: { allowWebSearch?: boolean }) =>
      runClaudeStreamJson(p, c, onToken, defaultSpawn, (kill) => {
        res.once('close', () => { if (!res.writableEnded) kill() })
      }, o))
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.flushHeaders?.()

    const send = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    }

    try {
      let prompt: string
      if (act === 'explain-down' || act === 'explain-up') {
        // 解释动作不读 vault 四层文件：内嵌方法要点 + 当前树 + 目标
        prompt = buildExplainPrompt(act, { blockMarkdown, targetText, parentText, childText, userPrompt, prevText, note })
      } else {
        const [method, meta, std, tpl] = await Promise.all(
          contextFiles.map((f) => readFile(join(config.vaultRoot, f), 'utf8')),
        )
        prompt = buildPrompt(
          { methodology: method + '\n' + meta, style: std + '\n' + tpl },
          act,
          { blockMarkdown, targetText: targetText ?? blockMarkdown, annotations: act === 'reason' ? annotations : undefined, userPrompt: act === 'reason' ? userPrompt : undefined },
        )
      }
      const allowWebSearch = (act === 'explain-down' || act === 'explain-up') && config.explainSearch === true
      const raw = await runStream(prompt, config, (text) => send('token', { text }), { allowWebSearch })
      if (act === 'structure') send('done', { ok: true, tree: parseTreeSpec(raw) })
      else if (act === 'reason') send('done', { ok: true, candidates: parseCandidates(raw) })
      else if (act === 'explain-down') send('done', { ok: true, candidates: parseBranches(raw) })
      else if (act === 'explain-up') send('done', { ok: true, premise: parsePremise(raw) })
      else send('done', { ok: true, check: parseCheck(raw) })
    } catch (e) {
      const msg = (e as Error).message
      send('error', { ok: false, error: msg === 'timeout' || msg === 'cli-missing' || msg === 'bad-output' ? msg : 'internal' })
    }
    res.end()
  })

  router.post('/api/ai', async (req, res) => {
    let counted = false
    try {
      const { action, blockMarkdown, targetText } = req.body as { action?: AiAction; blockMarkdown?: string; targetText?: string }
      if (
        !action || !Object.prototype.hasOwnProperty.call(INSTRUCTIONS, action) ||
        typeof blockMarkdown !== 'string' || blockMarkdown.length > 2_000_000 ||
        typeof targetText !== 'string' || targetText.length > 20_000
      ) {
        res.status(400).json({ ok: false, error: '参数不完整或超限' })
        return
      }
      if (activeAi >= 2) {
        res.status(429).json({ ok: false, error: 'too-many-ai-requests' })
        return
      }
      activeAi++
      counted = true
      const run = deps.runClaude ?? ((p: string, c: AppConfig) =>
        runClaude(p, c, defaultSpawn, undefined, (kill) => {
          res.once('close', () => { if (!res.writableEnded) kill() })
        }))
      // 四层 context：读 vault 文件（路径见 config.aiContextFiles，缺省默认 4 个）
      const [method, meta, std, tpl] = await Promise.all(
        contextFiles.map((f) => readFile(join(config.vaultRoot, f), 'utf8')),
      )
      const ctx: PromptCtx = { blockMarkdown, targetText }
      if (action === 'archive') {
        const cases = await readFile(join(config.vaultRoot, casesRel), 'utf8')
        const blocks = cases.split(/\n(?=### #案例)/)
        ctx.caseSample = blocks.filter((b) => b.includes('### #案例')).slice(-1)[0] ?? cases.slice(-2000)
      }
      const prompt = buildPrompt({ methodology: method + '\n' + meta, style: std + '\n' + tpl }, action, ctx)
      const raw = await run(prompt, config)

      if (action === 'reason') res.json({ ok: true, candidates: parseCandidates(raw) })
      else if (action === 'check') res.json({ ok: true, check: parseCheck(raw) })
      else if (action === 'structure') res.json({ ok: true, tree: parseTreeSpec(raw) })
      else res.json({ ok: true, caseMd: parseCase(raw) })
    } catch (e) {
      const msg = (e as Error).message
      // 预期降级：cli-missing / timeout / bad-output —— 200 + ok:false，前端统一提示
      if (msg === 'cli-missing' || msg === 'timeout' || msg === 'bad-output') {
        res.json({ ok: false, error: msg })
        return
      }
      console.error('[ai] 内部错误:', e)
      res.status(500).json({ ok: false, error: 'internal' })
    } finally {
      if (counted) activeAi = Math.max(0, activeAi - 1)
    }
  })

  router.post('/api/archive', async (req, res) => {
    try {
      const { caseMd, baseHash } = req.body as { caseMd?: string; baseHash?: string }
      if (typeof caseMd !== 'string' || caseMd.trim().length === 0) {
        res.status(400).json({ ok: false, error: 'caseMd 为空' })
        return
      }
      if (!/^[ \t]*#{1,6}[ \t]+#案例\d+/.test(caseMd.trim())) {
        res.status(400).json({ ok: false, error: 'caseMd 缺少 #案例 标题' })
        return
      }
      if (typeof baseHash !== 'string') {
        res.status(400).json({ ok: false, error: '缺少 baseHash' })
        return
      }
      const abs = join(config.vaultRoot, casesRel)
      const result = await withFileLocks([abs], async () => {
        const disk = await readFile(abs, 'utf8')
        if (sha(disk) !== baseHash) return { conflict: true as const }
        const fixed = renumberCase(caseMd.trim(), disk)
        const next = (disk.endsWith('\n') ? disk : disk + '\n') + '\n' + fixed + '\n'
        await writeFileAtomic(abs, next)
        return { conflict: false as const, hash: sha(next) }
      })
      if (result.conflict) {
        res.status(409).json({ ok: false, error: 'conflict' })
        return
      }
      res.json({ ok: true, hash: result.hash })
    } catch (e) {
      console.error('[archive] 内部错误:', e)
      res.status(500).json({ ok: false, error: 'internal' })
    }
  })

  return router
}
