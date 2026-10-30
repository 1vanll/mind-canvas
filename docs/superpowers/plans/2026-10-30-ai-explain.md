# AI解释（理解分叉）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在画布上新增「AI解释」：向下分叉（卡片→主要内容分支候选）与向上分叉（边上→唯一中间结点直插），把知识点「走到懂」。

**Architecture:** server 复用 SSE 流式管线，新增两个 action（`explain-down`/`explain-up`）与独立 prompt 组装（不读 vault 四层文件）；client 新增 `lineOps.insertBetween` 树操作与 store 两个 AI 动作（向下走现有候选机制，向上单结点直插带 ✦ + ↻ 重新生成）。

**Tech Stack:** TypeScript, Express, React, zustand, vitest（组件测试文件头 `// @vitest-environment jsdom`）。

**Spec:** `docs/superpowers/specs/2026-10-30-ai-explain-design.md`（计划从 spec 立论，执行者须先读 spec）

## Global Constraints

- 全程中文：UI 文案、代码注释、commit message。
- `.md` 是唯一结构事实；无损往返硬约束：未修改的行写回字节一致。
- AI 产出进树只走候选机制（❓→✓/✕）；**唯一破例**：explain-up 单结点直插，行尾 ` ✦` 留痕。
- CLI 隔离：仅当 `config.explainSearch === true` 且 action 为 explain 时放行 WebSearch（替换 `--tools=`）；reason/check/archive/structure 永远全禁工具。
- 沿用现有上限：`activeAi >= 2 → 429`；`blockMarkdown ≤ 2MB`；`targetText/parentText/childText/userPrompt ≤ 20000`。
- git 提交禁止任何 AI 署名行（用户全局规则）。

## Review Focus

spec 未点名、但最可能咬人的五类输入/失败模式（每条已钉在所属任务的测试里）：

1. explain-up 的子结点带深层子树 + `↓` 边标签行 + `⚠` 附注行 + 续行时，整段搬运无损、树符归一 → Task 1 测试。
2. `<PREMISE>` 输出为空/多行时降级为 `bad-output`（SSE error 事件，非 500 崩溃）→ Task 4 测试。
3. `explainSearch: true` 时 reason/check 的 CLI 参数仍含 `--tools=`（放行只影响 explain）→ Task 4 测试。
4. 旧 localStorage 提问记录条目无 `kind` 字段 → 记录栏照常渲染不崩 → Task 5 测试。
5. ↻ 上下文在用户做了任何其他编辑后失效（不挂到语义已变的行上重新生成）→ Task 6 测试。

---

### Task 1: lineOps.insertBetween（中间层插入）

**Files:**
- Modify: `client/src/lib/lineOps.ts`（复用模块内 `subtreeLineIndexes`/`reindentSpan`/`fixPrevLastChild`/`normalizeGlyphs`）
- Test: `client/src/lib/lineOps.test.ts`（扩展）

**Interfaces:**
- Produces: `insertBetween(lines: string[], pr: ParseResult, parentId: string, childId: string, text: string): { lines: string[]; lineIndex: number }` —— 新结点顶替 child 的槽位成为 parent 的子结点；child 连同整个子树（含 ↓ 标签行、⚠ 附注行、续行）降一级挂到新结点下；`text` 原样写入（✦ 由调用方拼接）。child 不是 parent 的直接子结点时 throw。

- [ ] **Step 1: 写失败测试**（4 个用例，fixture 用现有测试的 shell 块构造方式）
  - `insertBetween：新结点顶替子结点槽位、原子树整体降一级`：父 A 有子 b1/b2/b5，对 b5 插入 M → A 的孩子为 b1/b2/M，M 的孩子为 b5；断言 `parseMd(serializeMd(...))` 结构 + 返回的 `lineIndex` 指向 M 主行。
  - `insertBetween：子树带 ↓ 边标签与 ⚠ 附注行时整段搬运无损`：b5 下挂孙结点（带 `↓ 分类讨论` 与 `⚠ 某附注`），操作后这些行仍在孙结点名下；未涉及区块的字节不变。
  - `insertBetween：树符归一（末子 └ 其余 ├）`：插入后 M 所在层与 b5 新层的树符正确。
  - `insertBetween：child 不是 parent 直接子结点 → throw`。

- [ ] **Step 2: 跑测试确认失败**

  Run: `npx vitest run client/src/lib/lineOps.test.ts -t insertBetween`
  Expected: FAIL（insertBetween is not a function）

- [ ] **Step 3: 实现**：`subtreeLineIndexes(child)` 取整段 → 在 child 原起点写 M 主行（child 的树符与缩进）→ 用 `reindentSpan` 把子树段加深一级排在 M 下 → `fixPrevLastChild` 修正 M 的前一个兄弟 → `normalizeBranchUnits` 归一。

- [ ] **Step 4: 跑测试确认通过**

  Run: `npx vitest run client/src/lib/lineOps.test.ts`
  Expected: PASS（含既有全部用例）

- [ ] **Step 5: Commit**

  ```bash
  git add client/src/lib/lineOps.ts client/src/lib/lineOps.test.ts
  git commit -m "feat(ai解释): insertBetween 中间层插入——新结点顶替子结点槽位、子树整体降级"
  ```

### Task 2: config.explainSearch 开关

**Files:**
- Modify: `server/config.ts`
- Modify: `config.example.json`
- Test: `server/tests/config.test.ts`（扩展）

**Interfaces:**
- Produces: `AppConfig.explainSearch: boolean`（缺省 false）。

- [ ] **Step 1: 写失败测试**：缺省为 false；`"explainSearch": true` 通过；非布尔值 → loadConfig throw `config.json 的 explainSearch 须为布尔值`。

- [ ] **Step 2: 跑测试确认失败**

  Run: `npx vitest run server/tests/config.test.ts`
  Expected: FAIL

- [ ] **Step 3: 实现**：接口加字段；loadConfig 校验（`!== undefined && typeof !== 'boolean'` → throw）；返回对象补 `explainSearch: parsed.explainSearch ?? false`；`config.example.json` 加注释行 `"explainSearch": false`。

- [ ] **Step 4: 跑测试确认通过**

  Run: `npx vitest run server/tests/config.test.ts`
  Expected: PASS

- [ ] **Step 5: Commit**

  ```bash
  git add server/config.ts server/tests/config.test.ts config.example.json
  git commit -m "feat(ai解释): config 增加 explainSearch 开关（默认关，仅解释类调用放行 WebSearch）"
  ```

### Task 3: server 纯函数——explain prompt 组装与输出解析

**Files:**
- Modify: `server/ai.ts`
- Test: `server/tests/ai.test.ts`（扩展）

**Interfaces:**
- Produces:
  - `export type ExplainAction = 'explain-down' | 'explain-up'`
  - `export interface ExplainCtx { blockMarkdown: string; targetText?: string; parentText?: string; childText?: string; userPrompt?: string; prevText?: string; note?: string }`
  - `export function buildExplainPrompt(action: ExplainAction, ctx: ExplainCtx): string`
  - `export function parseBranches(text: string): string[]`（`<BRANCHES>` 段，非空行数组；空 → throw 'bad-output'；不设上限）
  - `export function parsePremise(text: string): string`（`<PREMISE>` 段去空行后**恰一行**；0 行或 ≥2 行 → throw 'bad-output'）

- [ ] **Step 1: 写失败测试**（沿用现有 `buildPrompt` 测试风格）：
  - `buildExplainPrompt(down)：含表达要求/方法要点/树/目标卡片/指令与 <BRANCHES> 样式`；断言含正例「相邻两站之间怎么传不出错 → 链路层」与反例标记 ❌。
  - `buildExplainPrompt(up)：目标为父+子两段；含 <PREMISE> 指令与正例「没有直通线」`。
  - `explain prompt 不含 vault 层：无「第一层：方法论」「第二层：表达体例」字样`。
  - `userPrompt 进独立段落；up 重新生成时上一版+附注进段落`（prevText/note 存在时断言【上一版中间结点】【用户附注】）。
  - `parseBranches：取段去空行；空段 → bad-output`。
  - `parsePremise：一行通过；空段/两行 → bad-output`。

- [ ] **Step 2: 跑测试确认失败**

  Run: `npx vitest run server/tests/ai.test.ts -t explain`
  Expected: FAIL

- [ ] **Step 3: 实现**（文案即决策，按此落）：
  - 方法要点（两动作共用前缀，替代 vault 方法论层）：`【方法要点】理解一门知识 = 树上每次分叉都能从上一层推导出来：答得出「为什么是这几条」「为什么从这步到那步」。答不出，就补中间层（溯因），不要硬记。`
  - 组装顺序：开场句（同现有）→ 表达要求（与现有 `buildPrompt` 第 2 段同一句，提为共享常量）→ 方法要点 → `【当前问题树（仅这一棵，不要引用其他树）】` → down:`【目标卡片】` / up:`【父结点（出发点）】`+`【子结点（断档处）】` → userPrompt:`【用户的针对性提问（优先沿这个方向）】` → up 且有 prevText:`【上一版中间结点（用户不满意）】`+ note:`【用户附注（上一版的问题，生成时修正）】` → `【任务指令】`。
  - `EXPLAIN_INSTRUCTIONS['explain-down']`：
    ```
    你的任务：解释「目标卡片」这个知识点里面是什么——按知识本来的结构，分解出这一层的主要内容分支。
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
    </BRANCHES>
    ```
  - `EXPLAIN_INSTRUCTIONS['explain-up']`：
    ```
    你的任务：用户在「父结点 → 子结点」这一步断档了。补一个中间结点 M，使 父 → M → 子 每一步都走得通。
    方法：把这一步的理解间距对半切开——M 是从父推出子所缺的那一环（隐含前提、未展开的中间概念，或拆小的一步），不是两端信息的复述。
    自查：
    - 补上后链路显然通：看完 M 就明白「为什么从父能到子」
    - ❌「网络由多个结点组成」（复述两端，没打通推导）
    - 正例（父=计算机网络，子=相邻两站怎么传不出错）：「没有直通线：网络由无数段短链路串成，端到端靠接力」
    格式：恰一行裸文本，不造术语，长度与普通卡片一行相当。
    只输出如下标记段，段外不要有任何内容：
    <PREMISE>
    （这一行就是中间结点）
    </PREMISE>
    ```

- [ ] **Step 4: 跑测试确认通过**

  Run: `npx vitest run server/tests/ai.test.ts`
  Expected: PASS（含既有用例）

- [ ] **Step 5: Commit**

  ```bash
  git add server/ai.ts server/tests/ai.test.ts
  git commit -m "feat(ai解释): explain 两动作的 prompt 组装（内嵌方法要点+正反例）与 <BRANCHES>/<PREMISE> 解析"
  ```

### Task 4: server 路由放行 + WebSearch 旗标穿参

**Files:**
- Modify: `server/ai.ts`（`createAiRouter`、`runClaudeStreamJson`、`runClaude`、`AiDeps`）
- Test: `server/tests/ai.test.ts`（扩展）

**Interfaces:**
- Consumes: Task 3 的 `buildExplainPrompt`/`parseBranches`/`parsePremise`；Task 2 的 `config.explainSearch`。
- Produces: `AiDeps.runClaudeStream?: (prompt, config, onToken, opts?: { allowWebSearch?: boolean }) => Promise<string>`；`runClaudeStreamJson(prompt, config, onToken, spawn?, onSpawn?, opts?: { allowWebSearch?: boolean })`。

- [ ] **Step 1: 写失败测试**（沿用 `createApp(cfg, { runClaudeStream })` + fetch SSE 的既有模式）：
  - `explain-down：返回 candidates（<BRANCHES> 解析）`；`explain-up：返回 premise`。
  - `explain-up 缺 parentText/childText → 400`。
  - `explain-up 输出多行 <PREMISE> → SSE error bad-output`（断言收到 `event: error`，进程不崩）。
  - `explain 走独立 prompt：注入 fake runClaudeStream 捕获 prompt，断言不含「第一层：方法论」且含「方法要点」`。
  - `allowWebSearch 穿参`：`deps.runClaudeStream` 收到 `opts.allowWebSearch === true`（explainSearch:true + explain action）；reason 时为 false。另用 fakeSpawn 直调 `runClaudeStreamJson`：allowWebSearch:true 的 args 含放行旗标且不含 `--tools=`；false 时含 `--tools=`。

- [ ] **Step 2: 跑测试确认失败**

  Run: `npx vitest run server/tests/ai.test.ts -t explain`
  Expected: FAIL

- [ ] **Step 3: 实现**：
  - stream 路由 `allowed` 增加 explain 两动作；explain-down 必填 `targetText`，explain-up 必填 `parentText`/`childText`（字符串、≤20000）；`userPrompt` 对 explain 也透传。
  - explain 动作**不读 CONTEXT_FILES**，直接 `buildExplainPrompt`；done 事件：down→`{ ok:true, candidates: parseBranches(raw) }`，up→`{ ok:true, premise: parsePremise(raw) }`。
  - 新常量 `EXPLAIN_SEARCH_ARGS`：先实测旗标（见 Step 4），初稿 `CLI_ISOLATION_ARGS.filter(a => a !== '--tools=').concat(['--allowedTools', 'WebSearch'])`；`runClaudeStreamJson`/`runClaude` 增加末位 `opts` 参数，args 组装处按 `opts?.allowWebSearch` 二选一。
  - 路由 default 闭包传 `opts = { allowWebSearch: isExplain && config.explainSearch === true }`。

- [ ] **Step 4: 实测真实 CLI 旗标**（fake spawn 测不了语义）：

  Run: `claude --help 2>&1 | grep -i -A2 "allowedTools\|--tools"`
  对照输出确认 `--allowedTools WebSearch` 与 `--tools=` 的组合语义（放行 WebSearch、其余工具仍禁）；若旗标名不符，修正 `EXPLAIN_SEARCH_ARGS` 并在常量旁注释实测结果。

- [ ] **Step 5: 跑测试确认通过 + Commit**

  Run: `npx vitest run server/tests/ai.test.ts`
  Expected: PASS

  ```bash
  git add server/ai.ts server/tests/ai.test.ts
  git commit -m "feat(ai解释): /api/ai/stream 放行 explain 两动作——独立 prompt、<BRANCHES>/<PREMISE> 解析、explainSearch 旗标穿参"
  ```

### Task 5: client——streamAi 类型扩展 + store.aiExplainDown + 提问记录标识

**Files:**
- Modify: `client/src/api.ts`、`client/src/store.ts`、`client/src/components/PromptHistoryPanel.tsx`
- Test: `client/src/store.ai.test.ts`（扩展）、`client/src/components/prompt-history.test.tsx`（扩展）

**Interfaces:**
- Consumes: Task 4 的路由行为（`action: 'explain-down'`，返回 `candidates`）。
- Produces:
  - `streamAi` body 联合类型加 `'explain-down' | 'explain-up'` 与可选 `parentText/childText/prevText/note`；返回类型加 `premise?: string`。
  - store：`aiExplainDown(nodeId: string, userPrompt?: string): Promise<void>`；`PromptEntry.kind?: 'reason' | 'explain-down' | 'explain-up'`；`streamAction` 联合加两动作。
  - 共享小函数 `recordPrompt(path, kind, nodeText, nodeLabel, prompt)`（模块级，aiReason 与 explain 三动作共用——复用规则：不准各复制一份）。

- [ ] **Step 1: 写失败测试**：
  - store：`aiExplainDown 流：返回候选 → 插入 ❓ 子行`（fixture 沿用 `sample.md`，SSE frames 伪造同既有 `aiReason` 测试）；`带提问时进 promptHistory 且 kind='explain-down'`。
  - `readPromptHistory 兼容旧条目`：手工塞入无 `kind` 的条目 → `promptHistory` 照常含它（filter 不要求 kind）。
  - 组件：PromptHistoryPanel 渲染 `⌄`/`↑` 前缀（kind 映射），无 kind 不加前缀。

- [ ] **Step 2: 跑测试确认失败**

  Run: `npx vitest run client/src/store.ai.test.ts client/src/components/prompt-history.test.tsx`
  Expected: FAIL

- [ ] **Step 3: 实现**：`aiExplainDown` 镜像 `aiReason` 的骨架（ctx 捕获、recordPrompt(kind:'explain-down')、streamAction:'explain-down'、token 回调身份检查、跨文件 `writeCandidatesToFile`、同文件 `sameBlockNode`+`insertCandidates`），但请求体为 `{ action:'explain-down', blockMarkdown, targetText, userPrompt }`——**不传 annotations**（spec：explain 的 context 无附注段）；aiReason 的 entry 构造改调 `recordPrompt`；`readPromptHistory` 的 filter 放行无 kind 条目；Panel 按 kind 加前缀。

- [ ] **Step 4: 跑测试确认通过**

  Run: `npx vitest run client/src/store.ai.test.ts client/src/components/prompt-history.test.tsx`
  Expected: PASS

- [ ] **Step 5: Commit**

  ```bash
  git add client/src/api.ts client/src/store.ts client/src/components/PromptHistoryPanel.tsx client/src/store.ai.test.ts client/src/components/prompt-history.test.tsx
  git commit -m "feat(ai解释): store.aiExplainDown（候选流）与提问记录动作标识 ⌄/↑"
  ```

### Task 6: store.aiExplainUp——直插、跨文件写回与 ↻ 重新生成

**Files:**
- Modify: `client/src/store.ts`
- Test: `client/src/store.ai.test.ts`（扩展）

**Interfaces:**
- Consumes: Task 1 的 `insertBetween`；Task 5 的 `streamAi` 扩展、`recordPrompt`。
- Produces:
  - `aiExplainUp(parentId: string, childId: string, userPrompt?: string): Promise<void>`
  - `aiExplainRegen(note?: string): Promise<void>`
  - AppState 新字段 `regenTarget: { filePath: string; key: string; parentText: string; childText: string; hintLine: number } | null`（UI 订阅它渲染 ↻）
  - 模块级 helper `insertBetweenToFile(filePath, blockIndex, rootText, parentText, childText, premise, parentHint, childHint): Promise<'ok' | 'stale' | 'conflict'>`（镜像 `writeCandidatesToFile`：重读→findSameBlock→双结点 nodeTextKey+hint 定位且校验 child.parent === parent.id→insertBetween→PUT，conflict 重试一次）
  - `applyLines(mut, opts?: { autosave?: boolean; keepRegen?: boolean })`：非 explain 流的变更清空 `regenTarget`。

- [ ] **Step 1: 写失败测试**：
  - `aiExplainUp：premise 直插父与子之间`——SSE 返回 `premise:'没有直通线：…'` → 断言子结点降一级、新行带 ` ✦`、`regenTarget` 已设。
  - `aiExplainUp：流式期间子结点文本被编辑 → ai:stale 不写树`（同一棵树内定位失败路径）。
  - `跨文件写回`：发起后把 store 切到另一文件（setState filePath），SSE 完成 → 断言对原文件发起过 `api.file`+`api.putFile`（fetch stub 计数），当前文件 lines 未动。
  - `aiExplainRegen：替换该行文本并更新 regenTarget`；`其他编辑后 regenTarget 清空 → aiExplainRegen 直接 return`。

- [ ] **Step 2: 跑测试确认失败**

  Run: `npx vitest run client/src/store.ai.test.ts -t explainUp`
  Expected: FAIL

- [ ] **Step 3: 实现**：`aiExplainUp` 镜像 aiReason 的身份/取消骨架；完成回调里：同文件→`sameBlockNode` 定位父与子（校验父子关系）→`applyLines((l,p)=>insertBetween(l,p,parent.id,child.id,premise+' ✦'),{autosave:true,keepRegen:true})`→设 `regenTarget`；跨文件→`insertBetweenToFile`。`aiExplainRegen`：从 `regenTarget` 取上下文，当前行文本作 prevText（定位失败则 return），携 note 重发，成功后 `applyLines(updateNodeText(…新文本+' ✦'),{autosave:true,keepRegen:true})` 并更新 `regenTarget.key/hintLine`。`applyLines` 默认 `set({regenTarget:null})`。

- [ ] **Step 4: 跑测试确认通过**

  Run: `npx vitest run client/src/store.ai.test.ts`
  Expected: PASS

- [ ] **Step 5: Commit**

  ```bash
  git add client/src/store.ts client/src/store.ai.test.ts
  git commit -m "feat(ai解释): store.aiExplainUp 唯一中间结点直插（✦留痕）、跨文件写回与 ↻ 重新生成"
  ```

### Task 7: UI——卡片 ⌄ 向下分叉入口 + 提问弹框

**Files:**
- Modify: `client/src/components/Card.tsx`、`client/src/styles.css`
- Create: `client/src/components/ExplainDialog.tsx`
- Test: `client/src/components/explain-dialog.test.tsx`（新建，jsdom）

**Interfaces:**
- Consumes: Task 5 的 `aiExplainDown(nodeId, userPrompt?)`；Task 6 的 `aiExplainUp(parentId, childId, userPrompt?)`（本组件只用 down 分支，up 分支由 Task 8 的边入口使用，同一组件复用 `mode: 'down' | 'up'`）。
- Produces: `ExplainDialog({ mode, nodeId?, parentId?, childId?, anchor, onClose })`（DialogShell 弹框：一句场景说明 + 可空 textarea + 主按钮「生成分支」/「补中间层」）。

- [ ] **Step 1: 写失败测试**：Card hover 区域渲染 `⌄` 按钮（`title` 含「向下分叉」），点击弹 ExplainDialog；提交空问题 → 调 `aiExplainDown(nodeId, undefined)`；输入文字 → 调 `aiExplainDown(nodeId, 文字)`（store spy）。

- [ ] **Step 2: 跑测试确认失败**

  Run: `npx vitest run client/src/components/explain-dialog.test.tsx`
  Expected: FAIL

- [ ] **Step 3: 实现**：Card 在 `plus-btn`（底部边框居中的 +）左侧加 `⌄` 按钮（class `explain-down-btn`，同样 hover 显形，`onMouseDown` stopPropagation）；点击 `setExplainOpen(true)` 渲染 ExplainDialog（anchor 用 `popupAnchor` 同源）。ExplainDialog 按 mode 出文案与提交调用。

- [ ] **Step 4: 跑测试确认通过**

  Run: `npx vitest run client/src/components/explain-dialog.test.tsx client/src/components/interactions.test.tsx`
  Expected: PASS（interactions 既有用例不回归）

- [ ] **Step 5: Commit**

  ```bash
  git add client/src/components/Card.tsx client/src/components/ExplainDialog.tsx client/src/styles.css client/src/components/explain-dialog.test.tsx
  git commit -m "feat(ai解释): 卡片底边 ⌄ 向下分叉入口与提问弹框"
  ```

### Task 8: UI——边上 ^ 向上分叉徽标 + ↻ 徽标

**Files:**
- Modify: `client/src/components/Edges.tsx`、`client/src/components/Canvas.tsx`、`client/src/components/Card.tsx`、`client/src/styles.css`
- Test: `client/src/components/edges-label.test.tsx`（扩展）、`client/src/components/explain-dialog.test.tsx`（扩展）

**Interfaces:**
- Consumes: Task 6 的 `aiExplainUp`/`aiExplainRegen`/`regenTarget`；Task 7 的 `ExplainDialog`。
- Produces: `Edges` 新 props `upForkFrom?: string | null` 与 `onUpFork?: (fromId: string, toId: string, anchor: { x: number; y: number }) => void`（^ 徽标只在 `e.from === upForkFrom` 的边上渲染于 `showBadge` 中点，**单击**触发；与既有双击改标签互不干扰）。

- [ ] **Step 1: 写失败测试**：
  - `upForkFrom 命中的边渲染 ^ 徽标，单击回调 (from,to,anchor)；未命中的边不渲染`（fake positions/edges 直渲染 Edges）。
  - `双击 ^ 徽标不触发改标签`（stopPropagation）。
  - Canvas 集成：hover 卡片后其出边出现 ^，点击弹 ExplainDialog(mode:'up')，提交调 `aiExplainUp`（store spy）。
  - `regenTarget 匹配的卡片渲染 ↻，点击后弹附注框，提交调 aiExplainRegen(note)`。

- [ ] **Step 2: 跑测试确认失败**

  Run: `npx vitest run client/src/components/edges-label.test.tsx client/src/components/explain-dialog.test.tsx`
  Expected: FAIL

- [ ] **Step 3: 实现**：Canvas 加 `hoverNodeId` 状态（Card 增 `onHover?: (id: string | null) => void` prop，根元素 onMouseEnter/Leave 上报）传给 Edges；Canvas 持 `explainUpTarget` 状态渲染 ExplainDialog。Card 右下角按 `regenTarget` 匹配（`filePath` 相同且 `nodeTextKey(node.text) === regenTarget.key`）渲染 `↻` 徽标（class `regen-badge`），点击弹小附注框（复用 ExplainDialog 风格或轻量内联）调 `aiExplainRegen`。

- [ ] **Step 4: 跑测试确认通过**

  Run: `npx vitest run client/src/components/edges-label.test.tsx client/src/components/explain-dialog.test.tsx`
  Expected: PASS

- [ ] **Step 5: Commit**

  ```bash
  git add client/src/components/Edges.tsx client/src/components/Canvas.tsx client/src/components/Card.tsx client/src/styles.css client/src/components/edges-label.test.tsx client/src/components/explain-dialog.test.tsx
  git commit -m "feat(ai解释): 边上 ^ 向上分叉入口（hover 父卡显形）与新结点 ↻ 重新生成"
  ```

### Task 9: 文档收尾与全量验证

**Files:**
- Modify: `CLAUDE.md`（「AI 候选机制」段补一句破例边界）、`docs/roadmap-未实现功能.md`（新增「AI 主动扫路径标断档」条目）

**Interfaces:** 无代码。

- [ ] **Step 1: CLAUDE.md 补破例说明**：AI 候选机制段落后追加「唯一例外：AI解释·向上分叉的单结点直插（行尾 ✦ 留痕，↻/删除可纠错）」；roadmap 追加断档扫描条目（优先级低）。

- [ ] **Step 2: 全量验证**

  Run: `npm test && npm run typecheck && npm run build`
  Expected: vitest 全绿（250+ 新增用例）；tsc 无错；build 成功

- [ ] **Step 3: Commit**

  ```bash
  git add CLAUDE.md docs/roadmap-未实现功能.md
  git commit -m "docs(ai解释): CLAUDE.md 候选机制破例边界 + roadmap 断档扫描条目"
  ```
