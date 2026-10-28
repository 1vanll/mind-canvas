# MindCanvas 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 本地网页思考工作台——画布卡片树 + AI（进一步推理/检验，候选采纳制）+ 纯 Markdown 数据 + CASE 归档，为用户的方法论赋能。

**Architecture:** React+Vite 前端（画布渲染/交互），Express 后端（文件 API + claude CLI 代理），数据唯一来源是 vault 内 .md；解析器在前端、无损 round-trip（未编辑行字节不变）。

**Tech Stack:** React 18 + Vite + TypeScript + zustand + dagre（@dagrejs/dagre）+ SVG；Express 5；vitest（单元+组件）；claude CLI 子进程。

**Spec:** `docs/superpowers/specs/2026-10-28-think-dashboard-design.md`（本计划从 spec 出发，执行者须同时读 spec）

## Global Constraints

- 全中文：UI 文案、注释、文档；代码标识符英文。
- 双平台：Windows 11 + macOS；vault 根经 `config.json` 的 `vaultRoot` 配置（两机各自配置）。
- 体例保真：round-trip 无损——未被编辑的行写回时字节不变（含行尾、缩进、全角字符）。
- 行内数据约定（写进 .md 的唯一状态）：`❓ ` 行首=候选；行尾 ` ✦`=AI 溯源；行尾 ` ✓可控`=可控环节；`⚠ ` 行首=检验注记；`↓ <文本>` 独立行=边标签（用户既有体例）。
- AI 依赖本机 claude CLI；不可用/超时/输出异常 → 降级提示，不影响手动路径；AI 产出只能以候选进入。
- 文件读写限定 vaultRoot 内（防路径穿越）；写入前哈希校验，冲突返回 409 不落盘。
- 提交信息末尾加 `Co-Authored-By: Claude Code <noreply@anthropic.com>`。
- 项目根：`C:\path\to\your\vault\MindCanvas\`（独立 git 仓库）。

## Review Focus

1. **CRLF 行尾**（Windows 编辑过的文件）→ 解析/插入/写回必须保留 `\r\n`，不能静默转 `\n` → Task 2 测试 `round-trips CRLF file exactly`。
2. **中文路径 URL 编码** → `/api/file?path=notes/assets/示例计划.md` 必须可读 → Task 4 测试 `serves file with Chinese path`。
3. **外部并发修改** → PUT 哈希不符必须 409 且磁盘不动 → Task 4 测试 `PUT returns 409 and does not write when hash mismatch`。
4. **claude CLI 缺失/超时/输出无标记** → 降级错误返回，树不损坏 → Task 5 测试 `returns degraded error when CLI missing` / `parses empty or malformed AI output as error`；Task 9 前端降级提示。
5. **树符变体**：`└─`末位、全角空格缩进、裸`│`行、多根、`→`续行、`↩`引用 → 解析不崩、深度正确、续行归属正确 → Task 2 测试组 `parses 示例计划.md fixture`。

---

### Task 1: 项目脚手架与开发基座

**Files:**
- Create: `package.json`、`tsconfig.json`、`vite.config.ts`、`vitest.config.ts`、`.gitignore`、`config.example.json`、`README.md`（stub）
- Create: `server/index.ts`（Express app 工厂 + 静态托管 dist + /api/health）、`server/config.ts`（读 config.json）
- Create: `client/index.html`、`client/src/main.tsx`、`client/src/App.tsx`（占位）
- Test: `server/tests/health.test.ts`

**Interfaces:**
- Produces: `createApp(): Express`（server/index.ts，供测试与启动共用）；`loadConfig(): { vaultRoot: string; aiTimeoutSec: number; claudeModel: string }`（config 缺省 aiTimeoutSec=600、claudeModel=''；vaultRoot 缺失抛错并提示复制 config.example.json）。
- npm scripts: `dev`（同时起 server(5170) 与 vite(5173)，代理 /api→5170）、`build`、`test`（vitest run）、`start`（生产：server 托管 dist）。

- [ ] **Step 1: 写失败测试** `server/tests/health.test.ts`：`GET /api/health` 返回 `{ok:true}`（用 createApp() + supertest 风格 listen(0) + fetch）。
- [ ] **Step 2: 跑测试确认失败**（模块不存在）。
- [ ] **Step 3: 实现脚手架**：package.json（react/react-dom/express/zustand/@dagrejs/dagre + dev: vite/@vitejs/plugin-react/typescript/vitest/@types/*）、config.ts、index.ts（健康检查 + `express.static('dist')`）、vite/vitest 配置、.gitignore（node_modules/dist/config.json/.superpowers）、git init + 首次提交。
- [ ] **Step 4: 跑测试通过**；`npm run dev` 手测：浏览器打开 5173 见占位页，/api/health 通。
- [ ] **Step 5: Commit** `feat: 项目脚手架(Express+Vite+vitest)与健康检查`

### Task 2: 树解析器（无损 round-trip 核心）

**Files:**
- Create: `client/src/lib/tree.ts`
- Test: `client/src/lib/tree.test.ts`（fixture：`client/src/lib/fixtures/sample.md` = 从 `notes/assets/示例计划.md` 摘录两个 shell 块 + 边缘用例段）

**Interfaces:**
- Produces:
```ts
export interface ParseResult { eol: '\n'|'\r\n'; lines: string[]; blocks: TreeBlock[]; headings: {line:number;text:string}[] }
export interface TreeBlock { blockIndex:number; startLine:number; endLine:number; nodes:TreeNode[]; roots:string[] }
export interface TreeNode { id:string /*`${blockIndex}:${lineIndex}`*/; blockIndex:number; lineIndex:number;
  text:string; contLines:number[]; depth:number; parent:string|null; children:string[];
  edgeLabel?:string; flags:{pending?:boolean;controllable?:boolean;aiOrigin?:boolean;backref?:boolean;warn?:boolean} }
export function parseMd(text:string):ParseResult
export function detectEol(text:string):'\n'|'\r\n'
```
- 解析规则（spec 决策表）：shell 块（``` 围栏）内含 `├─`/`└─` 才成 TreeBlock；树符行深度=前缀中 `│` 计数；首条非注释非↓行=根（支持多根）；`↓` 开头=下一边的 edgeLabel；`→`/`*`/`（` 开头的无树符行=上一结点续行；裸 `│`/空行=保留不建结点；行首 `❓`=pending；行尾 `✦`=aiOrigin、`✓可控`=controllable；文本含 `↩`=backref；行首 `⚠`=warn；`#` 开头=块注释。

- [ ] **Step 1: 写失败测试组**：① `round-trips fixture byte-exactly`（parse→lines.join(eol)===原文）② CRLF 版同测 ③ `parses depths/parents/children`（断言 fixture 中指定结点的 parent/children id）④ 续行归属（`→ 1）信息源…` 挂对主行）⑤ flags 四种 ⑥ edgeLabel（`↓ 分类`）⑦ 多根/裸│/全角空格不崩且深度正确。
- [ ] **Step 2: 跑测试确认失败。**
- [ ] **Step 3: 实现 parseMd/detectEol**（纯函数，无 IO；保留每行原文于 lines）。
- [ ] **Step 4: 全部通过（含 fixture 与 spec 验收#1 所指真实文件的摘录）。**
- [ ] **Step 5: Commit** `feat(parser): 树块解析与无损round-trip`

### Task 3: 行操作（编辑语义）

**Files:**
- Create: `client/src/lib/lineOps.ts`
- Test: `client/src/lib/lineOps.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `ParseResult/TreeNode`。
- Produces:
```ts
export type ForkType = '等价转换'|'分类讨论'|'剪枝'
export function insertChild(lines:string[], pr:ParseResult, nodeId:string, text:string, fork?:ForkType):string[]
  // 插入位置=目标行(含续行)之后；深度=depth+1；生成树符前缀(│×depth + ├─/└─)；
  // fork 给定时在子行前插入一行 `↓ <fork>`（edgeLabel 行，用户既有体例）
  // 若新行成为末子：修正原末子的 ├─→└─
export function updateNodeText(lines:string[], pr:ParseResult, nodeId:string, text:string):string[] // 只改主行，保留原树符前缀与行尾标记
export function deleteSubtree(lines:string[], pr:ParseResult, nodeId:string):{lines:string[];removed:number} // 整子树+续行；removed=删除行数（供确认框）
export function insertCandidates(lines:string[], pr:ParseResult, nodeId:string, texts:string[]):string[] // 每条一行，`❓ `+树符前缀，作为子行
export function adoptCandidate(lines:string[], pr:ParseResult, nodeId:string):string[] // 去 `❓ `，行尾追加 ` ✦`
export function rejectCandidate(lines:string[], pr:ParseResult, nodeId:string):string[] // 删该行
export function toggleControllable(lines:string[], pr:ParseResult, nodeId:string):string[] // 行尾 ` ✓可控` 加/去
export function subtreeMarkdown(lines:string[], pr:ParseResult, nodeId:string):string // 归档用：子树片段（含❓供门禁检查）
```

- [ ] **Step 1: 失败测试**：insertChild 深度/前缀/末子修正/fork 注释行；updateNodeText 保留行尾标记；deleteSubtree 含续行与嵌套子树、removed 计数；insertCandidates→adopt（去❓加✦）→reject；toggleControllable 往返；subtreeMarkdown 输出。
- [ ] **Step 2: 确认失败 → Step 3: 实现 → Step 4: 通过。**
- [ ] **Step 5: Commit** `feat(lineOps): 插入/删除/候选采纳/标记的行级编辑语义`

### Task 4: 服务端文件 API（含并发保护）

**Files:**
- Create: `server/files.ts`
- Modify: `server/index.ts`（挂路由）
- Test: `server/tests/files.test.ts`（用临时目录 fixture 仿 vault）

**Interfaces:**
- Consumes: `loadConfig()`。
- Produces（挂到 createApp）：
  - `GET /api/tree` → `{files:string[]}`（vaultRoot 下递归 .md 相对路径；跳过 .git/node_modules/.superpowers/.venv/dist/.claude/.idea/.vscode）
  - `GET /api/file?path=` → `{content,hash}`（sha256 hex；utf8）
  - `PUT /api/file {path,content,baseHash}` → `{ok:true}`；baseHash 与磁盘不符→`409 {error:'conflict',hash}` 且不写
  - `POST /api/file/new {path,title}` → `{ok:true}`（模板：frontmatter(type: Note)+H1+日期引言+空 ```shell 块占位根行；已存在→409）
  - 路径守卫：resolve 后必须以 vaultRoot 开头，否则 400。

- [ ] **Step 1: 失败测试**：中文路径读取；PUT 正常写与 409 不写（改盘后断言内容未变）；`../` 穿越→400；tree 跳过隐藏目录且含 `notes/assets/示例计划.md` 式相对路径；new 模板含空 shell 块。
- [ ] **Step 2→3→4: 失败→实现（express 路由 + node:crypto/fs/promises，统一 async 错误中间件）→通过。**
- [ ] **Step 5: Commit** `feat(server): 文件API+哈希冲突保护+路径守卫`

### Task 5: AI 代理（四层 context + claude CLI）

**Files:**
- Create: `server/ai.ts`
- Modify: `server/index.ts`（挂 /api/ai、/api/archive）
- Test: `server/tests/ai.test.ts`

**Interfaces:**
- Consumes: `loadConfig()`；vault 内四个文件路径常量：`context/methodology-1.md`、`context/methodology-2.md`、`context/style-1.md`、`context/style-2.md`；案例库 `context/cases.md`。
- Produces:
  - `POST /api/ai {action:'reason'|'check'|'archive', blockMarkdown:string, targetText:string}` → `{ok:true,candidates?:string[],check?:string,caseMd?:string}`；失败 `{ok:false,error}`（error ∈ 'cli-missing'|'timeout'|'bad-output'|'internal'）
  - `buildPrompt(action, ctx):string`（导出供测试）——四层：方法论两文件+体例两文件+blockMarkdown+动作指令；指令要求 AI 只输出标记段：`<CANDIDATES>每行一条</CANDIDATES>` / `<CHECK>审查+反证</CHECK>` / `<CASE>### #案例N…（风格对齐所给样例）</CASE>`（archive 附 cases.md 末尾一个案例作样例）
  - `runClaude(prompt):Promise<string>`——spawn `claude -p`（win 下 shell:true），超时 kill（aiTimeoutSec）；CLI 不存在→reject 'cli-missing'
  - `parseCandidates/parseCheck/parseCase(text)`（导出供测试；无标记段→'bad-output'）
  - `POST /api/archive {caseMd, baseHash}` → 追加到 cases.md（含哈希冲突 409；追加格式：空行+caseMd+空行；**编号纠偏**：解析现有最大 `#案例N`，caseMd 标题号≤N 时改写为 N+1，保证单调自增）。
- 注：调用 `claude -p` 时对齐用户其他项目模式，不加 `--dangerously-skip-permissions`（本场景 AI 只需推理输出，无需工具）。

- [ ] **Step 1: 失败测试**：buildPrompt 含四文件内容与动作指令；parseCandidates 多行/含杂讯；parse 无标记→bad-output；runClaude 用注入 fakeSpawn 测 cli-missing 与 timeout；/api/ai reason 走通（mock runClaude）；/api/archive 追加与 409。
- [ ] **Step 2→3→4: 失败→实现（spawn 注入点 `spawnImpl` 参数便于测试）→通过。**
- [ ] **Step 5: Commit** `feat(server): AI代理(四层context/claude CLI/标记解析)与案例归档追加`

### Task 6: 前端基座（打开文件/双视图/状态）

**Files:**
- Create: `client/src/api.ts`、`client/src/store.ts`（zustand）、`client/src/components/TopBar.tsx`、`FileSidebar.tsx`、`MarkdownView.tsx`
- Modify: `client/src/App.tsx`
- Test: `client/src/store.test.ts`

**Interfaces:**
- Consumes: Task 4 API。
- Produces: store 状态 `{vaultRoot, filePath, pr, lines, hash, dirty, view:'canvas'|'markdown', dir:'TB'|'LR', collapsed:Set<string>, error?}` 与动作 `openFile(path)`、`save()`（PUT，409→error='conflict' 横幅）、`applyLines(mutator:(lines,pr)=>lines, autosave)`、`setView/setDir/toggleCollapse`；`api.ts` 封装全部端点（fetch，中文路径 encodeURIComponent）。
- MarkdownView：等宽字体只读+可编辑切换（编辑=textarea 直接改全文→重新 parse，是画布外的等效路径，spec 决策）。

- [ ] **Step 1: 失败测试（store）**：openFile 装载 pr/lines/hash；applyLines 更新 lines 且 dirty=true；save 成功清 dirty；save 409→error='conflict' 且 lines 不回滚。
- [ ] **Step 2→3→4: 失败→实现→通过。**
- [ ] **Step 5: 手测**：侧栏列表可见 vault 全部 .md，打开示例计划.md，切 Markdown 视图可读。
- [ ] **Step 6: Commit** `feat(web): 文件侧栏/双视图/状态store与保存冲突提示`

### Task 7: 画布渲染（自动布局/折叠/缩放/方向）

**Files:**
- Create: `client/src/lib/layout.ts`（dagre 封装）、`client/src/components/Canvas.tsx`、`Card.tsx`、`Edges.tsx`
- Modify: `Canvas` 挂入 App
- Test: `client/src/lib/layout.test.ts`

**Interfaces:**
- Consumes: store（pr/dir/collapsed）。
- Produces: `layoutBlock(nodes, dir:'TB'|'LR'):{id:{x,y,w,h}}[]`（dagre：nodesep=48 ranksep=70，节点尺寸 w=230、h=按行数估算 `44+20*ceil(textLen/14)+contLines*18`）；Canvas：按 block 分组纵向堆叠+块前渲染 headings 标签；SVG 层画边（贝塞尔）+edgeLabel 徽章+分叉三式色（等价=blue/分类=amber/剪枝=purple）；Card：flags 渲染（❓虚线紫光/✓可控绿光边/✦徽标/⚠前缀琥珀/↩注记徽标）、折叠钮（▸/▾，折叠卡显示「N张已折叠」）、卡片旁「+」占位；滚轮缩放（0.4–2.5）、空白拖拽平移、方向切换按钮；空块→占位根卡片「根结点（点击编辑）」。

- [ ] **Step 1: 失败测试（layout）**：TB 下父 y<子 y；LR 下父 x<子 x；折叠子树后不参与布局。
- [ ] **Step 2→3→4: 失败→实现→通过。**
- [ ] **Step 5: 手测（spec 验收#1）**：示例计划.md 两个 shell 块各成一树、方向切换/折叠/缩放平移可用、视觉对齐示范图（暗夜流光：#12141A 底、四色 #FF9F1C/#2EC471/#3498DB/#9B59B6、发光边）。
- [ ] **Step 6: Commit** `feat(canvas): dagre自动布局+SVG连线+折叠缩放方向`

### Task 8: 卡片交互（手写路径）

**Files:**
- Create: `client/src/components/PlusMenu.tsx`、`InlineAdd.tsx`、`ConfirmDialog.tsx`
- Modify: `Card.tsx`（点击编辑/删除/可控开关）、`Canvas.tsx`（挂 PlusMenu）
- Test: `client/src/components/interactions.test.tsx`（RTL）

**Interfaces:**
- Consumes: lineOps（Task 3）、store.applyLines。
- Produces: PlusMenu 三项（✍自己写一行/✚AI进一步推理/🔍AI检验此卡片——AI 两项 Task 9 接线，本任务禁用态）；InlineAdd（分叉选择：无/等价转换/分类讨论/剪枝→fork 参数；输入框体例文本；Enter 提交/Esc 取消）；Card 点击=就地编辑（保存=updateNodeText）；删除=ConfirmDialog（显示「将删除 N 张卡片」，N=deleteSubtree().removed）；卡片角标开关=toggleControllable。

- [ ] **Step 1: 失败测试（RTL）**：InlineAdd 选「分类讨论」输入回车 → lines 新增 `↓ 分类讨论` 行+子行，dirty=true；删除带子树卡片弹确认且取消不改动；编辑卡片文字只改主行。
- [ ] **Step 2→3→4: 失败→实现→通过。**
- [ ] **Step 5: 手测（spec 验收#2/#5/#8/#9）**：加行/删子树/标记可控 → 磁盘 .md 与预期一致；重启页面树一致。
- [ ] **Step 6: Commit** `feat(interactions): 手写加叉/编辑/删子树确认/可控标记`

### Task 9: AI 交互 + 归档 + 新建

**Files:**
- Create: `client/src/components/CandidatePanel.tsx`、`ArchiveDialog.tsx`、`NewFileDialog.tsx`
- Modify: `PlusMenu.tsx`（启用 AI 两项）、`TopBar.tsx`（⭐归档/新建按钮）
- Test: `client/src/components/ai-flow.test.tsx`

**Interfaces:**
- Consumes: /api/ai、/api/archive、/api/file/new；lineOps.insertCandidates/adopt/reject/subtreeMarkdown。
- Produces: reason 流程：点击→aiBusy→返回 candidates→`insertCandidates` 全量插入→CandidatePanel 列出该批 ❓ 结点（复用候选卡视觉：虚线紫光/采纳✓/不采纳✕）；check 流程：返回 check 文本→以单张候选卡呈现→采纳=在被检卡片下 insertChild(`⚠ `+文本)；归档：选中卡片→subtreeMarkdown 含 `❓` 则按钮禁用并提示→否则 /api/ai archive→ArchiveDialog 展示 caseMd 可编辑→采纳→/api/archive 追加→提示成功；新建：NewFileDialog（标题+相对路径）→/api/file/new→自动打开；aiBusy 期间 AI 入口禁用；/api/ai 返回 ok:false →error 横幅（'cli-missing'→「AI 不可用（claude CLI 未登录/未安装），手动路径不受影响」）。

- [ ] **Step 1: 失败测试（RTL，mock fetch）**：reason 两候选→插入两 ❓ 行→采纳一条→行变 `✦`、拒绝一条→行消失；check 采纳→目标下出现 `⚠` 行；归档门禁（subtreeMarkdown 含❓→按钮 disabled）；cli-missing→横幅文案。
- [ ] **Step 2→3→4: 失败→实现→通过。**
- [ ] **Step 5: 手测（spec 验收#3/#4/#6/#7/#10/#11，真实 claude CLI）**。
- [ ] **Step 6: Commit** `feat(ai): 候选采纳流/检验注记/归档门禁与AI起草/新建树文档`

### Task 10: 收尾与验收走查

**Files:**
- Modify: `README.md`（完整版）
- Create: `docs/verification.md`（12 条验收记录）

**Interfaces:** Consumes: 全部。

- [ ] **Step 1: README**：多设备启动（npm i / 复制 config.example.json→config.json 改 vaultRoot / npm run dev）、claude CLI 依赖与降级说明、数据约定表（❓/✦/✓可控/⚠/↓）、反目标提醒（别把数据搬离 md）。
- [ ] **Step 2: 12 条验收逐条执行并记录**（真文件、真 CLI；每条记 通过/不通过+截图说明文字）。
- [ ] **Step 3: 修验收发现的问题，回归全部测试。**
- [ ] **Step 4: 最终独立审查**：派 fresh subagent 对整分支做 code review（覆盖/安全/规范三原则，见 Invest/CLAUDE.md），修复其高置信问题。
- [ ] **Step 5: Commit** `docs: README与12条验收记录` + 最终提交。
