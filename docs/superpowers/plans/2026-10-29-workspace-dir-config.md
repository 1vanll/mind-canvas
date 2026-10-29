# workspace 路径可配置 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** workspace（侧栏显示范围 + 新建文件默认目录）从硬编码 `MindCanvas/workspace` 改为 config.json 的 `workspaceDir` 字段（相对 vault 根，缺省不变），server 随 `GET /api/tree` 透给前端。

**Architecture:** 配置在 `server/config.ts` 加载并校验（启动早失败）→ `server/files.ts` 消费（兜底目录 + tree 响应）→ `client/src/store.ts` 捕获 → `FileSidebar`/`NewFileDialog` 从 store 派生。设计文档：`docs/superpowers/specs/2026-10-29-workspace-dir-config-design.md`。

**Tech Stack:** TypeScript strict、Express 5、React 18 + zustand、vitest（server=node 环境，client 组件测试文件头声明 `// @vitest-environment jsdom`）。

## Global Constraints

- 注释、UI 文案、测试描述、commit message 全程中文。
- `npm run typecheck`（tsc --noEmit）零错误；`npm test` 全绿。
- 不引入新依赖；不改动 markdown 数据约定。
- 仓库约定：直接提交 main 分支，中文 conventional commit（如 `feat(config): ...`）。
- 缺省值必须保持 `MindCanvas/workspace`（老 config.json 零迁移，现有测试桩无感通过）。
- 本仓库当前未安装依赖：第一个任务先 `npm install`。

---

### Task 1: 配置层——AppConfig.workspaceDir + 加载校验

**Files:**
- Create: `server/tests/config.test.ts`
- Modify: `server/config.ts`（整文件重写，见 Step 3）
- Modify: `config.example.json`
- Modify: `server/tests/ai.test.ts:7,30,170,184,201`、`server/tests/files.test.ts:6,24`（AppConfig 补字段）

**Interfaces:**
- Produces: `AppConfig.workspaceDir: string`（必填，loadConfig 保证非空）；`DEFAULT_WORKSPACE_DIR = 'MindCanvas/workspace'`（named export，后续任务与测试引用）；`loadConfig(path?: string): AppConfig`（path 参数供测试注入，缺省仍是项目根 config.json）。

- [ ] **Step 0: 安装依赖**

Run: `npm install`
Expected: 正常结束，生成 node_modules/。

- [ ] **Step 1: 写失败测试**

创建 `server/tests/config.test.ts`：

```ts
import { describe, it, expect, afterAll } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadConfig, DEFAULT_WORKSPACE_DIR } from '../config'

// loadConfig(path?) 注入临时 config.json：覆盖 workspaceDir 缺省/归一化/非法值早失败
const dir = mkdtempSync(join(tmpdir(), 'td-cfg-'))
const cfgPath = (name: string, obj: unknown) => {
  const p = join(dir, name)
  writeFileSync(p, JSON.stringify(obj), 'utf8')
  return p
}
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('loadConfig workspaceDir', () => {
  it('缺省 → 默认 MindCanvas/workspace（老配置零迁移）', () => {
    const c = loadConfig(cfgPath('a.json', { vaultRoot: '/tmp/v' }))
    expect(c.workspaceDir).toBe('MindCanvas/workspace')
    expect(c.workspaceDir).toBe(DEFAULT_WORKSPACE_DIR)
  })

  it('自定义子目录原样保留', () => {
    const c = loadConfig(cfgPath('b.json', { vaultRoot: '/tmp/v', workspaceDir: 'notes/想法' }))
    expect(c.workspaceDir).toBe('notes/想法')
  })

  it('归一化：反斜杠→斜杠；去首尾空白与首尾斜杠', () => {
    const c = loadConfig(cfgPath('c.json', { vaultRoot: '/tmp/v', workspaceDir: ' notes\\想法/ ' }))
    expect(c.workspaceDir).toBe('notes/想法')
  })

  it('绝对路径 → 启动报错', () => {
    expect(() => loadConfig(cfgPath('d.json', { vaultRoot: '/tmp/v', workspaceDir: '/abs/path' }))).toThrow()
  })

  it('含 .. → 启动报错', () => {
    expect(() => loadConfig(cfgPath('e.json', { vaultRoot: '/tmp/v', workspaceDir: 'a/../b' }))).toThrow()
  })

  it('空白字符串 → 启动报错（想用默认请删除该字段）', () => {
    expect(() => loadConfig(cfgPath('f.json', { vaultRoot: '/tmp/v', workspaceDir: '  ' }))).toThrow()
  })

  it('非字符串 → 启动报错', () => {
    expect(() => loadConfig(cfgPath('g.json', { vaultRoot: '/tmp/v', workspaceDir: 123 }))).toThrow()
  })

  it('缺 vaultRoot → 启动报错（既有行为钉住）', () => {
    expect(() => loadConfig(cfgPath('h.json', { workspaceDir: 'x' }))).toThrow()
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run server/tests/config.test.ts`
Expected: FAIL——`DEFAULT_WORKSPACE_DIR` 不存在 / `workspaceDir` 为 undefined。

- [ ] **Step 3: 最小实现——重写 `server/config.ts`**

```ts
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 配置：项目根 config.json（gitignored；模板见 config.example.json）
// vaultRoot 必填（多设备各配各的）；workspaceDir 可缺省（默认 MindCanvas/workspace）；
// aiTimeoutSec / claudeModel 可缺省
export interface AppConfig {
  vaultRoot: string
  workspaceDir: string
  aiTimeoutSec: number
  claudeModel: string
}

/** workspace 缺省值：侧栏显示范围 + 新建文件默认目录（相对 vault 根） */
export const DEFAULT_WORKSPACE_DIR = 'MindCanvas/workspace'

const projectRoot = resolve(fileURLToPath(import.meta.url), '../..')

/** 归一化并校验 workspaceDir：vault 内非根子目录（非空、非绝对路径、不含 ..） */
function normalizeWorkspaceDir(raw: string): string {
  const dir = raw.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  if (!dir) throw new Error('config.json 的 workspaceDir 不能为空；想用默认目录请删除该字段（默认 MindCanvas/workspace）')
  if (dir.startsWith('/') || dir.split('/').includes('..')) {
    throw new Error(`config.json 的 workspaceDir 非法：${raw}（须为 vault 内相对子目录，不能是绝对路径或包含 ..）`)
  }
  return dir
}

export function loadConfig(path = resolve(projectRoot, 'config.json')): AppConfig {
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch {
    throw new Error('未找到 config.json：请复制 config.example.json 为 config.json 并配置 vaultRoot')
  }
  const parsed = JSON.parse(raw) as Partial<AppConfig>
  if (!parsed.vaultRoot) throw new Error('config.json 缺少 vaultRoot（vault 根目录绝对路径）')
  if (parsed.workspaceDir !== undefined && typeof parsed.workspaceDir !== 'string') {
    throw new Error('config.json 的 workspaceDir 须为字符串（vault 内相对子目录）')
  }
  return {
    vaultRoot: resolve(parsed.vaultRoot),
    workspaceDir: parsed.workspaceDir === undefined ? DEFAULT_WORKSPACE_DIR : normalizeWorkspaceDir(parsed.workspaceDir),
    aiTimeoutSec: parsed.aiTimeoutSec ?? 600,
    claudeModel: parsed.claudeModel ?? '',
  }
}
```

- [ ] **Step 4: 修既有测试的 AppConfig 构造（类型必填化）**

`server/tests/ai.test.ts` 第 7 行改为：

```ts
import { DEFAULT_WORKSPACE_DIR, type AppConfig } from '../config'
```

第 30、170、184、201 行共四处 `const config/cfg: AppConfig = { vaultRoot: vault, aiTimeoutSec: 1, claudeModel: '' }` 均补上 `workspaceDir: DEFAULT_WORKSPACE_DIR,`，形如：

```ts
const config: AppConfig = { vaultRoot: vault, workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 1, claudeModel: '' }
```

`server/tests/files.test.ts` 第 6 行同样改 import，第 24 行改为：

```ts
const config: AppConfig = { vaultRoot: vault, workspaceDir: DEFAULT_WORKSPACE_DIR, aiTimeoutSec: 5, claudeModel: '' }
```

- [ ] **Step 5: 更新 `config.example.json`**

```json
{
  "vaultRoot": "C:\\path\\to\\your\\vault",
  "workspaceDir": "MindCanvas/workspace",
  "aiTimeoutSec": 600,
  "claudeModel": ""
}
```

- [ ] **Step 6: 跑测试确认通过**

Run: `npx vitest run server/tests/config.test.ts server/tests/ai.test.ts server/tests/files.test.ts && npm run typecheck`
Expected: 全部 PASS，typecheck 零错误。

- [ ] **Step 7: 提交**

```bash
git add server/config.ts server/tests/config.test.ts server/tests/ai.test.ts server/tests/files.test.ts config.example.json
git commit -m "feat(config): workspaceDir 可配置——加载/归一化/非法值早失败"
```

---

### Task 2: 服务端消费——files.ts 用配置目录，/api/tree 透出

**Files:**
- Modify: `server/files.ts:39,59,77,122-124`
- Modify: `server/tests/files.test.ts`（beforeAll 加第二个实例；tree 断言；新增 describe）

**Interfaces:**
- Consumes: `config.workspaceDir: string`（Task 1）。
- Produces: `GET /api/tree` 响应 `{ files: string[]; workspaceDir: string }`（Task 3 的客户端按此解析）。

- [ ] **Step 1: 写失败测试**

`server/tests/files.test.ts`：文件顶部变量区（第 9-12 行附近）加：

```ts
let customServer: import('http').Server
let customPort = 0
```

beforeAll 末尾（第 27 行 `})` 之前）加：

```ts
// 第二个实例：自定义 workspaceDir，验证可配置性
const customConfig: AppConfig = { vaultRoot: vault, workspaceDir: '我的思考', aiTimeoutSec: 5, claudeModel: '' }
customServer = createApp(customConfig).listen(0)
customPort = (customServer.address() as { port: number }).port
```

afterAll 改为同时关两个：

```ts
afterAll(() => new Promise<void>((r) => {
  server?.close(() => customServer?.close(() => r()))
}))
```

既有 `GET /api/tree` 用例（第 33-40 行）的断言后追加一行：

```ts
    expect((await fetch(`${base}:${port}/api/tree`).then((r) => r.json())).workspaceDir).toBe('MindCanvas/workspace')
```

文件末尾追加新 describe：

```ts
describe('workspaceDir 可配置（实例二：我的思考）', () => {
  it('/api/tree 带出配置的 workspaceDir', async () => {
    const res = await fetch(`${base}:${customPort}/api/tree`)
    expect((await res.json()).workspaceDir).toBe('我的思考')
  })

  it('裸文件名新建落到配置目录（目录按需创建）', async () => {
    const res = await fetch(`${base}:${customPort}/api/file/new`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: '配置目录测试' }),
    })
    expect(res.status).toBe(200)
    expect((await res.json()).path).toBe('我的思考/配置目录测试.md')
    expect(existsSync(join(vault, '我的思考/配置目录测试.md'))).toBe(true)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run server/tests/files.test.ts`
Expected: FAIL——workspaceDir 为 undefined；裸文件名仍落 `MindCanvas/workspace/`。

- [ ] **Step 3: 最小实现——改 `server/files.ts`**

删除第 39 行：

```ts
const DEFAULT_NEW_DIR = 'MindCanvas/workspace'
```

第 59 行 `const { vaultRoot } = config` 改为：

```ts
  const { vaultRoot, workspaceDir } = config
```

第 77 行改为：

```ts
      res.json({ files: await listMdFiles(vaultRoot), workspaceDir })
```

第 122-124 行改为：

```ts
      // 只给文件名：补 .md 并放到配置的 workspace 目录
      let rel = rawPath.trim().replace(/\\/g, '/')
      if (!rel.includes('/')) rel = `${workspaceDir}/${rel}`
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run server/tests/files.test.ts && npm run typecheck`
Expected: 全部 PASS（含既有「只给文件名」默认目录用例——实例一仍配默认值），typecheck 零错误。

- [ ] **Step 5: 提交**

```bash
git add server/files.ts server/tests/files.test.ts
git commit -m "feat(server): 文件路由改用配置的 workspaceDir；/api/tree 透出"
```

---

### Task 3: 客户端捕获——api.ts 类型 + store 状态

**Files:**
- Modify: `client/src/api.ts:22`
- Modify: `client/src/store.ts`（AppState 接口、初始 state、loadFiles）
- Modify: `client/src/store.test.ts`（新增 describe）

**Interfaces:**
- Consumes: `/api/tree` 响应新增的 `workspaceDir`（Task 2）。
- Produces: store 状态 `workspaceDir: string`（初值 = `WORKSPACE_DIR` 常量）；`api.tree()` 返回类型 `{ files: string[]; workspaceDir?: string }`。Task 4 的组件从 `useAppStore` 读 `s.workspaceDir`。

- [ ] **Step 1: 写失败测试**

`client/src/store.test.ts` 末尾追加（文件已有 `jsonRes`/`mockFetchOk` 与 beforeEach 桩）：

```ts
describe('loadFiles 捕获 workspaceDir', () => {
  it('响应带 workspaceDir 时写入状态', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/api/tree')) return jsonRes({ files: ['a.md'], workspaceDir: '我的思考' })
      throw new Error('unexpected url ' + url)
    }))
    await useAppStore.getState().loadFiles()
    expect(useAppStore.getState().workspaceDir).toBe('我的思考')
    expect(useAppStore.getState().files).toEqual(['a.md'])
  })

  it('响应缺 workspaceDir 时保持现值（兼容旧 mock/旧 server）', async () => {
    useAppStore.setState({ workspaceDir: '我的思考' })
    await useAppStore.getState().loadFiles() // mockFetchOk 的 tree 响应无 workspaceDir 字段
    expect(useAppStore.getState().workspaceDir).toBe('我的思考')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run client/src/store.test.ts`
Expected: FAIL——`workspaceDir` 不在 state 上（undefined ≠ '我的思考'）。

- [ ] **Step 3: 最小实现**

`client/src/api.ts` 第 22 行改为：

```ts
  tree: () => req('/api/tree') as Promise<{ files: string[]; workspaceDir?: string }>,
```

`client/src/store.ts`：

(a) 顶部 import 区加（与 './lib/tree' 的 import 相邻）：

```ts
import { WORKSPACE_DIR } from './lib/workspace'
```

(b) `AppState` 接口 `files: string[]` 一行后加：

```ts
  workspaceDir: string
```

(c) 初始 state 的 `files: [],` 后加：

```ts
  workspaceDir: WORKSPACE_DIR,
```

(d) `loadFiles`（第 209-216 行）改为：

```ts
  async loadFiles() {
    try {
      const { files, workspaceDir } = await api.tree()
      // workspaceDir 缺字段（旧 server / 旧 mock）时保持现值
      set({ files, workspaceDir: workspaceDir ?? get().workspaceDir })
    } catch (e) {
      set({ error: 'load-files-failed' })
    }
  },
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run client/src/store.test.ts && npm run typecheck`
Expected: 全部 PASS，typecheck 零错误。

- [ ] **Step 5: 提交**

```bash
git add client/src/api.ts client/src/store.ts client/src/store.test.ts
git commit -m "feat(client): store 捕获 /api/tree 的 workspaceDir（缺字段保持现值）"
```

---

### Task 4: 组件接入——侧栏过滤前缀 + 新建默认目录

**Files:**
- Modify: `client/src/components/FileSidebar.tsx:8,11,14-16,22-25`
- Modify: `client/src/components/NewFileDialog.tsx:1,5,7,10,12,40-41`
- Modify: `client/src/components/sidebar.test.tsx`（beforeEach 重置 + 新用例）
- Modify: `client/src/components/new-file.test.tsx`（beforeEach 重置 + 新用例）

**Interfaces:**
- Consumes: store 状态 `workspaceDir`（Task 3）；`lib/workspace.ts` 的 `WORKSPACE_DIR` 降级为 store 初始兜底，组件不再直接引用。

- [ ] **Step 1: 写失败测试**

`client/src/components/sidebar.test.tsx`：

(a) 第 26 行 beforeEach 的 setState 改为（补 workspaceDir 重置，防用例间泄漏）：

```ts
  useAppStore.setState({ files, workspaceDir: 'MindCanvas/workspace', filePath: null, lastFile: null })
```

(b) `describe('FileSidebar 只显示 workspace', ...)` 内末尾追加用例：

```ts
  it('自定义 workspaceDir：只显示配置目录下的文件', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ files: ['我的思考/独立.md', 'Other/outside.md'] })))
    useAppStore.setState({ workspaceDir: '我的思考', files: ['我的思考/独立.md'] })
    render(<FileSidebar />)
    expect(await screen.findByText('独立')).toBeTruthy()
    expect(screen.queryByText('outside')).toBeNull() // 配置目录之外不显示
  })
```

`client/src/components/new-file.test.tsx`：

(a) 第 17 行 beforeEach 的 setState 补 `workspaceDir: 'MindCanvas/workspace',`：

```ts
  useAppStore.setState({ files: [], workspaceDir: 'MindCanvas/workspace', filePath: null, pr: null, lines: [], dialog: 'new' })
```

(b) describe 末尾追加用例：

```ts
  it('自定义 workspaceDir 成为存放目录默认值', () => {
    useAppStore.setState({ workspaceDir: '我的思考' })
    render(<NewFileDialog />)
    expect(screen.getByDisplayValue('我的思考')).toBeTruthy()
  })
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run client/src/components/sidebar.test.tsx client/src/components/new-file.test.tsx`
Expected: 两个新用例 FAIL——侧栏仍按 `MindCanvas/workspace` 过滤（找不到「独立」）；新建弹窗目录默认值仍是 `MindCanvas/workspace`（getByDisplayValue 找不到）。

- [ ] **Step 3: 最小实现**

`client/src/components/FileSidebar.tsx`：

(a) 删除第 8 行 import 与第 11 行常量：

```ts
import { WORKSPACE_DIR } from '../lib/workspace'

const PREFIX = `${WORKSPACE_DIR}/`
```

(b) 组件内改为从 store 取（第 14-16 行）：

```ts
  const { files, workspaceDir, filePath, loadFiles, openFile, lastFile } = useAppStore(useShallow((s) => ({
    files: s.files, workspaceDir: s.workspaceDir, filePath: s.filePath, loadFiles: s.loadFiles, openFile: s.openFile, lastFile: s.lastFile,
  })))
  const PREFIX = `${workspaceDir}/`
```

（第 64 行 `prefix={PREFIX}` 与第 22-25 行过滤逻辑不动，引用的 PREFIX 现在是组件内变量。）

`client/src/components/NewFileDialog.tsx`：

(a) 删除第 5 行 `import { WORKSPACE_DIR } from '../lib/workspace'` 与第 7 行 `const DEFAULT_DIR = WORKSPACE_DIR`。

(b) 第 10-12 行改为：

```ts
  const { setDialog, openFile, loadFiles, workspaceDir } = useAppStore()
  const [name, setName] = useState('')
  const [dir, setDir] = useState(workspaceDir)
```

（弹窗每次打开重新挂载，useState 初值即当前配置。）

(c) 第 40-41 行改为：

```tsx
          <label>存放目录（默认 {workspaceDir}）</label>
          <input value={dir} onChange={(e) => setDir(e.target.value)} placeholder={workspaceDir} />
```

(d) 第 1 行文件头注释改为：

```ts
// 新建树文档：默认存到配置的 workspace 目录（store.workspaceDir）；只填文件名（自动 .md），不自动建根结点
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run client/src/components/sidebar.test.tsx client/src/components/new-file.test.tsx && npm run typecheck`
Expected: 全部 PASS，typecheck 零错误。

- [ ] **Step 5: 提交**

```bash
git add client/src/components/FileSidebar.tsx client/src/components/NewFileDialog.tsx client/src/components/sidebar.test.tsx client/src/components/new-file.test.tsx
git commit -m "feat(ui): 侧栏过滤与新建默认目录跟随配置的 workspaceDir"
```

---

### Task 5: 文档同步 + 全量验证

**Files:**
- Modify: `README.md`（启动一节）
- Modify: `CLAUDE.md`（约定小节）

**Interfaces:** 无代码接口；仅文档。

- [ ] **Step 1: 更新 README**

「启动」一节 `#   编辑 config.json 的 vaultRoot 指向你的 vault：` 代码块之后、`npm run dev` 之前，插入一行注释与说明：

```markdown
#   可选：workspaceDir 指定侧栏显示/新建默认目录（相对 vault 根，缺省 MindCanvas/workspace）
```

并在该代码块下方加一句正文：

```markdown
`workspaceDir` 可选：决定侧栏显示范围与「＋ 新建」的默认目录，须为 vault 内相对子目录（不能是绝对路径或含 `..`），留空报错、删除该字段则用默认值；多设备可各配各的。
```

- [ ] **Step 2: 更新 CLAUDE.md**

「约定」小节该行：

```markdown
- 新建文件的默认目录是 vault 内 `MindCanvas/workspace/`（仓库根的 `workspace/` 只是本地临时区，已 gitignore）。
```

改为：

```markdown
- 侧栏显示范围与新建文件默认目录 = config.json 的 `workspaceDir`（相对 vault 根的子目录，缺省 `MindCanvas/workspace/`；server 随 `/api/tree` 透出，store 捕获）。仓库根的 `workspace/` 只是本地临时区，已 gitignore。
```

- [ ] **Step 3: 全量验证**

Run: `npm test && npm run typecheck`
Expected: 全部测试 PASS（含既有全部套件），typecheck 零错误。

- [ ] **Step 4: 提交**

```bash
git add README.md CLAUDE.md
git commit -m "docs: 说明 workspaceDir 配置（README 启动、CLAUDE.md 约定）"
```
