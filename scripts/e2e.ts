// E2E 验收脚本：真实 server + 真实 vault（只读操作 + 临时文件，结束后清理）
// 用法：先 npm run dev:server（或 npm start），再 npx tsx scripts/e2e.ts
// 环境变量：TD_BASE（默认 http://127.0.0.1:5170）、TD_VAULT（默认读 config.json 的 vaultRoot）
// 目标文件不依赖个人 vault：把仓库内 fixture（client/src/lib/fixtures/sample.md）复制到 workspace 下的临时路径，测完删除
import { readFileSync, unlinkSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseMd } from '../client/src/lib/tree'

const BASE = process.env.TD_BASE ?? 'http://127.0.0.1:5170'
const CFG = JSON.parse(readFileSync(resolve('config.json'), 'utf8')) as { vaultRoot: string; workspaceDir?: string }
const VAULT = process.env.TD_VAULT ?? CFG.vaultRoot
const WORKSPACE = CFG.workspaceDir ?? 'MindCanvas/workspace'
const TARGET = `${WORKSPACE}/.e2e-临时验收-目标.md`
const TMP_NEW = `${WORKSPACE}/.e2e-临时验收.md`
const results: string[] = []
function record(item: string, pass: boolean, detail = '') {
  results.push(`${pass ? '✓' : '✗'} ${item}${detail ? ' — ' + detail : ''}`)
}

async function main() {
  // 0) 用仓库内 fixture 造一个临时目标文件（不依赖个人 vault 内容）
  const fixture = readFileSync(resolve('client/src/lib/fixtures/sample.md'), 'utf8')
  mkdirSync(dirname(join(VAULT, TARGET)), { recursive: true })
  writeFileSync(join(VAULT, TARGET), fixture, 'utf8')

  // 1) /api/tree 含真实文件
  const tree = await (await fetch(`${BASE}/api/tree`)).json()
  const hasTarget = tree.files.includes(TARGET)
  record('#1 /api/tree 列出临时目标文件', hasTarget, `共 ${tree.files.length} 个 .md`)

  // 2) 读真实文件 + 哈希
  const f = await (await fetch(`${BASE}/api/file?path=${encodeURIComponent(TARGET)}`)).json()
  record('#1 读文件（含树块）', f.content.includes('「新功能上线计划」') && /^[a-f0-9]{64}$/.test(f.hash))

  // 2b) 结构断言：两块主树各只有 1 个根（续行不能被误判成新根）
  const parsed = parseMd(f.content)
  const mainTrees = [parsed.blocks[0], parsed.blocks[2]]
  record('#1 结构：两块主树 roots=1',
    mainTrees.every((b) => b && b.roots.length === 1),
    `roots=${mainTrees.map((b) => b?.roots.length ?? '-').join(',')} blocks=${parsed.blocks.length}`)

  // 3) 同内容写回（round-trip 无变化：PUT 成功且磁盘内容不变）
  const putRes = await fetch(`${BASE}/api/file`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: TARGET, content: f.content, baseHash: f.hash }),
  })
  const after = readFileSync(join(VAULT, TARGET), 'utf8')
  record('#2/#5 PUT 写回（内容字节一致）', putRes.status === 200 && after === f.content)

  // 4) 过期哈希 → 409 且磁盘不动
  const conflict = await fetch(`${BASE}/api/file`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: TARGET, content: '# 篡改', baseHash: '0'.repeat(64) }),
  })
  const after2 = readFileSync(join(VAULT, TARGET), 'utf8')
  record('#10 冲突保护（409 不落盘）', conflict.status === 409 && after2 === f.content)

  // 5) 新建模板（临时路径，测完删除）
  const tmpRel = TMP_NEW
  const nf = await fetch(`${BASE}/api/file/new`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: tmpRel, title: '临时验收' }),
  })
  const nfJson = await nf.json()
  const tmpContent = readFileSync(`${VAULT}/${tmpRel}`, 'utf8')
  const dup = await fetch(`${BASE}/api/file/new`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: tmpRel, title: '临时验收' }),
  })
  record('#7 新建模板（frontmatter+H1，无自动根结点）+ 重复409',
    nf.status === 200 && tmpContent.includes('# 临时验收') && !tmpContent.includes('```shell') && !tmpContent.includes('「临时验收」') && dup.status === 409)

  // 6) 编辑临时文件再写回（行级编辑语义模拟：追加一棵树）
  const edited = tmpContent + '\n```shell\n「临时验收」\n└─ 新增子结点（E2E）\n```\n'
  const put2 = await fetch(`${BASE}/api/file`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: tmpRel, content: edited, baseHash: nfJson.hash }),
  })
  record('#2 行级编辑写回（追加子结点行）', put2.status === 200 && readFileSync(`${VAULT}/${tmpRel}`, 'utf8').includes('新增子结点'))

  // 7) AI 真实链路（真实 claude CLI，只读不落盘）
  const block = f.content.split('```shell')[1]?.split('```')[0] ?? ''
  const t0 = Date.now()
  const ai = await fetch(`${BASE}/api/ai`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'reason', blockMarkdown: block.slice(0, 1200), targetText: '检查清单：评审 & 排期' }),
  })
  const aiJson = await ai.json()
  record('#3 AI链路（真实claude CLI）', aiJson.ok === true && Array.isArray(aiJson.candidates) && aiJson.candidates.length > 0,
    `${Math.round((Date.now() - t0) / 1000)}s，候选数=${aiJson.candidates?.length ?? 0}`)

  // 7b) 选区 → AI 提炼树结构（流式 + 真实 CLI；非标准文本）
  const sample = '今天和同事聊了下，结论是先把核心功能做深，因为用户已经有需求；' +
    '另外新方向也要跟，但人手不够；招聘的事可以放到下季度再说。'
  const st0 = Date.now()
  const stRes = await fetch(`${BASE}/api/ai/stream`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'structure', blockMarkdown: sample, targetText: sample }),
  })
  let stTree: any = null
  let gotToken = false
  let firstTokenMs = 0
  if (stRes.body) {
    const reader = stRes.body.getReader()
    const dec = new TextDecoder()
    let buf = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let idx: number
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const frame = buf.slice(0, idx)
        buf = buf.slice(idx + 2)
        let event = ''
        let data = ''
        for (const line of frame.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim()
          else if (line.startsWith('data:')) data += line.slice(5).trim()
        }
        if (!data) continue
        try {
          const obj = JSON.parse(data)
          if (event === 'token' && !gotToken) { gotToken = true; firstTokenMs = Date.now() - st0 }
          if (event === 'done') stTree = obj.tree
        } catch { /* 坏帧忽略 */ }
      }
    }
  }
  record('#AI结构-流式 选区提炼树（真实claude CLI）',
    stRes.ok && gotToken && stTree && typeof stTree.root === 'string',
    `${Math.round((Date.now() - st0) / 1000)}s，首个token=${Math.round(firstTokenMs / 100) / 10}s，root=${stTree?.root?.slice(0, 20) ?? '-'}`)

  // 清理
  unlinkSync(`${VAULT}/${tmpRel}`)
  unlinkSync(join(VAULT, TARGET))
  record('清理临时文件', !existsSync(`${VAULT}/${tmpRel}`) && !existsSync(join(VAULT, TARGET)))

  console.log(results.join('\n'))
  const failed = results.filter((r) => r.startsWith('✗'))
  console.log(`\n${failed.length === 0 ? 'ALL PASS' : failed.length + ' FAILED'}`)
  if (failed.length) process.exit(1)
}

main().catch((e) => { console.error('E2E ERROR:', e); process.exit(1) })
