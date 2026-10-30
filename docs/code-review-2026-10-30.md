# MindCanvas 全量代码审查报告

- 日期：2026-10-30
- 范围：当前 `main` 全部 tracked 代码（client / server / scripts / 配置 / 测试 / 文档）
- 方式：三路只读审查（数据核心、客户端、服务端/AI），关键项做代码复核或临时目录复现
- 基线验证：全量测试 225/225 通过，`tsc --noEmit` 通过（测试绿不代表以下问题已覆盖）

## 总体结论

**当前版本不建议作为不可丢失数据的日常工具直接使用。**

架构方向正确：Markdown 是唯一结构事实、AI 候选制、哈希冲突保护、四层 prompt、候选/附注机制都真实存在。问题集中在四类：

1. 编辑器/文件切换的草稿与保存状态管理（静默丢改动）
2. 树操作对“非结点行”和边标签的处理不完整（静默删行/标签错挂）
3. 本机 HTTP 服务与 AI 子进程的信任边界（可被网页/笔记内容利用）
4. 异步操作缺少身份/取消/原子性（竞态、重叠请求、非原子写）

建议先修 P0（下列 Critical），再修 P1 的 Important，最后处理 Minor。

---

## P0 — Critical（必须先修）

### 1. Markdown 视图会静默丢失/覆盖草稿
- 位置：`client/src/components/MarkdownView.tsx:8-16,33-36`
- 现象：textarea 只由本地 state 控制，失焦才写回 store；输入过程中 `dirty` 仍为 false。刷新/关闭页面不会提示，草稿丢失。
- 更严重：AI 在后台插入候选后，textarea 仍是旧快照；下一次失焦会用旧文本覆盖新 store 内容并 autosave，静默删掉 AI 候选。
- 修复：输入即镜像到 store（防抖 `setMarkdownAll` 或独立 draft action + dirty），记录快照 base `docVersion`，提交时发现 store 已变化则合并/提示冲突；`visibilitychange`/unmount 也提交。

### 2. 切换文件不保护未保存/保存中状态
- 位置：`client/src/store.ts:286-312`（openFile）、`340-365`（save）
- 现象：`openFile` 无条件替换 `lines/pr` 并清空 `dirty/error/saving`。保存失败（冲突/网络）后点击任意文件，内存改动直接消失，连错误提示也清掉。
- 另外：当前文件正在保存时重开同一文件，GET 可能先拿到旧内容；旧 PUT 完成后又会把旧内容排队保存，覆盖刚写入的编辑。
- 修复：打开文件前若 `dirty` 或存在保存错误，要求「保存 / 丢弃 / 取消」；引入文件加载 generation token，加载会使 in-flight save 失效；不要把 load 产生的版本变化当成“新编辑”排队保存。

### 3. 树操作静默删除注释、空行、裸 `│`
- 位置：`client/src/lib/lineOps.ts:517-518,555-557`（move）、`:628-631`（split）、`:656-673`（merge）、`:605-615`（absorb）
- 现象：移动/分离/合并/吸收按连续行区间删除，但 re-render 模型 `extractSubtree/renderSubtree` 只表示主行、续行、附注、边标签。区间内的 `# 注释`、真正空行、裸 `│` 被删除且不再输出。
- 影响：操作后自动保存，注释/分隔结构永久丢失；违反“未修改行字节一致”的硬约束。
- 修复：让 subtree 模型表示这些行并重新输出；或直接移动原始连续行，仅重排结构行前缀。为 move/split/merge/absorb 各加含注释/空行/裸 `│` 的回归测试。

### 4. 删除子树不删除后代的边标签，标签会挂到下一个结点
- 位置：`client/src/lib/lineOps.ts:36-40`（subtreeLineIndexes 不含 edgeLabelLine）、`:282-290`（deleteSubtree）、`:689-702`（deleteNodes）
- 现象：删除 A 子树后，A 后代专属的 `↓ 标签` 行仍留在文件里，重新解析时被下一个结点继承。删除确认里的行数也少算标签。
- 复现：`A → A1 → A11`，每层带 `↓ 标签`；删除 A 后 `B.edgeLabel` 变成原 A11 的标签。
- 修复：统一 `collectSubtreeLines` 递归包含 `edgeLabelLine`，delete/deleteNodes 共用；增加多层标签测试。

### 5. 根结点输出不安全：`#`、`→`、`↓`、空文本等会让卡片消失/子结点重挂
- 位置：`client/src/lib/lineOps.ts:464-467`（renderSubtree 根分支原样输出）、`:583-585`、`:633-636`、`:682-684`、`:239-243`（编辑根）、`store.ts:593`（addRoot）
- 现象：结点作为树符行时 `#标签卡`、`→ 箭头卡` 是合法内容；一旦变成裸根行就会被 parser 重新分类为注释/续行/边标签，卡片消失，子结点被重挂。空白/NBSP 根同理。编辑根为 `# 新标题`、`↓ 标签`、`├─ 新根` 也会发生。
- 涉及入口：移到上一层作为根、分离为新树、合并到根、编辑根、addRoot、AI TREE 根。
- 修复：所有产生根行的地方共用一个“安全根输出”策略：对空/NBSP、`#`、`↓`、树符、`→/↩/⚠/❓/*/（/(` 前导字符做转义或拒绝并提示；补充矩阵测试。

### 6. 移到“深层末子右边”被误判为无操作（最近一次回归）
- 位置：`client/src/lib/lineOps.ts:537-541`
- 现象：`moveNodeWithInfo(B, A1, 'right')` 当 A1 是 A 的深层末子时，插入点等于 B 自身起点，触发 `insertAt === start` 的 no-op 提前返回。B 本应变成 A 的第二个子结点，实际文件完全不变；store 仍选中并居中 B、autosave。
- 修复：no-op 仅当 target 确实是同一父结点下的**紧邻前一个兄弟**；其他情况继续执行。补深层末子、带边标签、不同根的末子测试。

### 7. `labelLineOf` 与 parser 的 `edgeLabelLine` 不一致
- 位置：`client/src/lib/lineOps.ts:435-439`，用于 delete/move/split/merge/absorb；parser 规则在 `tree.ts:154-166`
- 现象一：裸 `↓` 现在是上一卡片的续行；若它紧邻下一个结点，`labelLineOf` 会当成下一结点的标签。删除/移动下一结点会删掉上一卡片的续行。
- 现象二：真实标签与结点之间隔着注释/空行/裸 `│` 时，parser 仍认作标签，`labelLineOf` 返回 -1；删除/移动结点会把标签留下，被下一个结点继承。
- 修复：所有子树行收集、删除、移动、split/merge/absorb 统一使用 `node.edgeLabelLine`，移除 `labelLineOf`；补两种复现测试。

### 8. 本地 HTTP 服务无 Host/Origin 校验，DNS rebinding 可读写整个 vault
- 位置：`server/index.ts:10-32`、`server/main.ts:5-8`
- 现象：服务只 bind `127.0.0.1`，没有 Host allowlist、Origin 校验或 token。恶意网页通过 DNS rebinding 变成同源后，可 `GET /api/tree`、读任意 `.md`、用 GET 得到的 hash 直接 `PUT` 覆盖文件，甚至调用 `/api/ai/stream` 消耗 CLI token。
- 影响：vault 根包含本仓库、`AGENTS.md`/`CLAUDE.md`、方法论案例等指令/上下文文件；可被静默改写。
- 修复：拒绝非 `127.0.0.1`/`localhost`/`[::1]`（及预期端口）的 Host；写请求校验 Origin；可选每次启动随机 token 注入页面并要求 `/api/*` 携带。注意 Vite dev proxy 的 Host 行为。

### 9. AI 子进程继承环境工具/设置/MCP，笔记内容可驱动工具执行
- 位置：`server/ai.ts:137-138,205-209`（spawn 参数）、`:244-258`（只解析文本，不处理 tool_use）、`:326-334`（笔记内容拼进 prompt）
- 现象：`claude -p` 未加 `--tools ""`、`--strict-mcp-config`、`--disable-slash-commands`、`--no-session-persistence`，也未隔离 cwd。默认会加载用户/项目 `CLAUDE.md`、settings 权限规则、hooks、MCP；本机 settings 允许 Read/Glob/Grep 和部分 Bash。笔记中的注入指令 + 一次“推理/检验”点击，可能读取其他树/任意文件、发网络请求或写文件。UI 只显示文本，ToolUse 事件被忽略。
- 影响：直接违反“AI context 只含当前这一棵树”和“AI 未经候选机制不得改树”的设计约束。
- 修复：加 `--tools ""`、`--strict-mcp-config`（不传 mcp-config）、`--disable-slash-commands`、`--no-session-persistence`，使用中性 cwd；不要用 `--bare`/`--restricted` 破坏用户现有 OAuth/token 认证。若未来需要工具，必须把 tool_use 事件展示给用户并要求确认。

---

## P1 — Important（建议紧接着修）

### 服务端 / 数据安全
- **非原子写入 + TOCTOU**：`server/files.ts:101-107,136-147,191-196`。两个相同 baseHash 的并发 PUT 都返回 200，最后写入赢；同步盘/其他编辑器 在 read→write 窗口保存会被覆盖；崩溃可能留下截断文件。rename 的 existence check 也有竞态（Windows 上 rename 会覆盖目标）。改为 temp+fsync+rename、`wx` 创建、link+unlink 或 reservation、按路径互斥锁；archive 也要求 baseHash 并原子追加。
- **路径守卫不解析 symlink/junction，且 Windows ADS/设备名可绕过 `.md`**：`server/files.ts:17-22,24-37`。vault 内 junction 可读写外部文件；`foo.txt:x.md` 通过后缀检查；`CON.md`/结尾点空格未处理。用 realpath containment，拒绝 `:`、设备名、结尾点/空格，统一扩展名检查。
- **Claude stdout 逐 chunk 解码 UTF-8**：`server/ai.ts:174-178,261-269`。多字节中文被 pipe 切断会产生 U+FFFD，候选/归档案例静默损坏。用 `TextDecoder({stream:true})` 或 StringDecoder，并在 close 时 flush。
- **AI 流无断开取消、无并发上限**：`server/ai.ts:306-343,160-169`。关闭页面后子进程最多跑 600s；无限并发可 spawn 无限 CLI；POSIX 只 SIGTERM 顶层进程。加 `res.on('close')` kill、并发信号量、POSIX 进程组 kill、退出清理。
- **HTTP 状态码/参数校验/日志**：`server/files.ts:207-215`。malformed JSON、EISDIR、重复 query、空 body 都返回 500 并可能记录 body。按 err.status/type 映射；校验 body/query 形状；不要记录请求体。
- **扩展名大小写不一致**：`server/files.ts:61,32` 严格 `.md`，但 new/rename 接受 `.MD`；会创建应用打不开的文件。统一 `toLowerCase()`。
- **配置校验缺口**：`server/config.ts:34-52`。JSON 错误、非字符串 vaultRoot、timeout 类型/范围、`.`/UNC、PORT 非数字等未处理。补类型/存在性/范围校验。
- **非 UTF-8 文件会被静默改写**：`server/files.ts:85,101-107`。读取用 utf8 替换字符，hash 也基于解码后字符串；保存会把替换字符写回。改为 Buffer + fatal TextDecoder，无法解码则 415。
- **静态/错误中间件顺序**：`server/index.ts:23-29`。errorMiddleware 在 express.static 之前，静态错误会落到 Express 默认堆栈 HTML；建议调整并禁用 X-Powered-By。
- **归档接口信任输入**：`server/ai.ts:383-396,287-293`。caseMd 任意、baseHash 缺失跳过冲突检查、renumber 会改正文里所有 `#案例N`。要求 baseHash、只改标题行、校验结构、原子追加。
- **AI 输入无长度/深度上限**：`server/ai.ts:107-122,345-351`。超深 TREE 可 RangeError/冻结客户端；原型键 action 可命中；annotations/userPrompt 非字符串会 500；prompt 字段无长度上限。做 Object.hasOwn、类型/上限校验、depth/node cap。
- **CLI 缺失分类与 shell:true**：`server/ai.ts:138,183-188`。中文 Windows 下 cmd 错误是 GBK，按 UTF-8 解码后匹配不到 cli-missing；`shell:true` 有参数拼接风险。改为解析可执行文件并 shell:false（或严格引用），按 exit code + 多编码 stderr 分类。

### 客户端状态 / 编辑器
- **openFile 无请求 token**：`store.ts:286-306`。快速点 A 再点 B，A 的慢响应最后到达会覆盖 B；启动/visibility 恢复也可能抢用户点击。加 module-level load id，旧响应不落 state，最好 abort。
- **Canvas mousedown 全局 preventDefault**：`Canvas.tsx:266-290`。点击画布/卡片不聚焦 viewport，侧栏/顶栏操作后 Tab/Enter 失效；编辑 A 时点 B 不会 blur A，随后编辑 B 会让 A 的未提交文本随卸载丢失。显式 focus viewport、pointer down 时提交失焦编辑器、创建根后 focusCanvas。
- **编辑器 Esc 实际会提交，Enter/双击提交两次**：`Card.tsx:483-502`。Esc 调 onDone → focusCanvas 触发 blur → onBlur commit；需 cancelledRef/didCommitRef，或先卸载 textarea 再聚焦。
- **编辑卡片后选中丢失/跳到同名卡**：`store.ts:167-198,378-388`。relocateSelection 只按文本匹配，改文本后找不到当前结点；文本重复时跳到另一张。若旧 selectedId 在新 parse 中仍存在（同块同位置），优先保留。
- **line-index id 作为 React key / collapse key**：`Canvas.tsx:131,353`、`store.ts:409-413`。插入/删除行会让 collapse 错位、卡片 remount；编辑中的卡片因 remount 不触发 blur，草稿丢失。relocate collapsed/addingTo，使用稳定身份或保存编辑草稿。
- **重复文本选择仍不可靠**：`store.ts:490,536,571`。submitAdd 用 startsWith，absorb/merge 用第一处同文本；同名卡会选错并居中错误位置。让 insert/absorb/merge 返回实际行号（像 moveNodeWithInfo）。
- **AI 目标只按原始文本匹配**：`store.ts:162-165,200-204,223-228`。同块重复文本会挂到第一张；标记变化（🔴/✓可控/居中）会让结果 stale；`findSameBlock` 在块索引失配时回退到任意同根块，可能跨树写入。用“根+规范化文本+出现序号/最近行”捕获目标；写路径禁止跨块回退。
- **AI 请求无身份/取消**：`store.ts:606-626,672-740`。check/structure 的 token 回调不校验 filePath；旧请求完成会清掉新请求的 streamText/aiBusy/error。加 request id + AbortController，提供取消按钮。
- **文件切换时视图态加载顺序错误**：`Canvas.tsx:72-87,211-222`。focus effect 先于 filePath effect 执行，新文件用旧文件的 offsets/sizes 居中；pan/zoom 也不随文件重置。同步加载视图态、切文件重置 pan/zoom、等测量后再居中。
- **拖树忽略 zoom**：`Canvas.tsx:291-307`。屏幕 dx/dy 直接加到世界坐标 offsets；50% 缩放时只移动一半，250% 时过冲。除以 zoom。
- **addRoot 不走 docVersion**：`store.ts:586-603`。保存进行中新建根时，旧 save 完成后把 dirty 清掉且新根未保存；`pendingRootRef` 在根解析失败时不会清，后续 split 可能被旧坐标挪走。复用 applyLines/autosave，校验根文本，切文件/无新块时清 pending。
- **IME 回车未防护**：`InlineAdd.tsx:51-57`、`Card.tsx:484-498`、`RootNodeDialog.tsx:31-37`、`RenameDialog.tsx:40`、`NewRootPrompt.tsx:28`。中文输入法选词回车会提前提交/关闭。检查 `isComposing || keyCode===229`。
- **Markdown 选区读取方式错误**：`MarkdownView.tsx:37-42`。Chromium 下 textarea 的 `window.getSelection()` 通常为空，右键“AI 转树”不会出现；测试 mock 掩盖了。用 textarea.selectionStart/End。
- **手动尺寸/视图状态键不稳定**：`Canvas.tsx:15-25,136-144,351-368`。尺寸按 rootText||nodeText 存，编辑文本即丢；重复文本共享；rename 不迁移 cardSizes/blockOffsets。迁移所有 td:* 键，考虑稳定身份。
- **Archive 错误被弹窗遮住**：`ArchiveDialog.tsx:14-18`、`App.tsx:75-83`、`styles.css:42-45 vs 330-337`。提交失败时 error banner 在 modal overlay 下，用户看不到；成功也不清错误；autosave 成功会清无关错误。错误放进弹窗或提高 banner 层级，分离错误通道。
- **编辑器内容与结构语法冲突**：`Card.tsx:431-434`、`lineOps.ts:239-249`、`tree.ts`。续行以 `#`/`↓`/`⚠`/`├─`/``` 开头会被重新分类为注释/标签/附注/结点/围栏；根首行空/特殊字符即使卡片消失。需要统一的内容行转义/校验策略。
- **auto-fit 卡片编辑时 textarea 可能缩成几行**：`Card.tsx:171-177,217-224`、`styles.css:144-147,279-286`。auto height + `height:100%` 解析为 auto；编辑长卡会塌缩，提交后再长回。编辑时保留测量高度或 auto-grow。
- **焦点/侧栏/对话框细节**：addRoot focus:false 后未 focusCanvas，提示“创建后按 Tab”不成立；PlusMenu 用 ✦ 按钮无法关（外点 mousedown 关闭后 click 又开）；右键空白会清选中；编辑中卡片右键屏蔽原生复制粘贴；删除确认文案 `.replace('N', count)` 会改卡片文本里的 N。

### 数据核心
- **rejectCandidate 只删主行**：候选卡通过 `+` 可长出子卡/续行/附注；拒绝后这些行留下并重挂。改用 deleteSubtree。
- **insertChild/insertCandidates 就地修改输入数组**：`fixPrevLastChild` 对无子结点返回原引用，后续 splice 改原 lines，违反不可变契约。始终 slice。
- **NBSP 前导缩进在移动时被 strip**：`stripTreePrefix` 用 `\s`，包含 NBSP。只 strip `[ \t│　]`。
- **用户内容行原样输出会被重新分类**：`#`、`⚠`、`├─`、`↓` 开头（根首行同）会被当成结构；需要统一转义/校验。
- **围栏关闭规则过宽**：tree.ts 用 trim 后判断 ```/~~~，忽略 fence char/length/info string/缩进；卡片内 Markdown 代码块会截断树。实现真正的 fence 状态机。
- **分支缩进只在 move 修正**：insert/delete/reject/split/merge 后 `│`/空格单位会过期（解析层级不受影响，但源文件可读性错）。复用 setBranchLastUnit。
- **subtreeMarkdown 不含边标签/注释**：归档上下文丢失分叉语义；归档门禁用字符串 includes('❓')，正文里的 ❓ 会误堵。用 flags/行首候选判断，slice 包含 edgeLabelLine。
- **headerless 块 roots 不覆盖所有无父结点**：`│ A`/`└─ B` 只提升 A 为 root，B parent=null 但不在 roots。解析后保证所有 parent=null 结点都进 roots。
- **全角缩进多级深度错误**：`round(prefix.length/3)` 对 `│　` 每级 4 个 UTF-16 code unit，两级会算成同一层；tabs/2空格同理。先按显示宽度展开或结构化计单位。
- **块注释清空 lastNode**：注释后的缩进续行会变成新根卡；深缩进树符也失去 depth clamp。注释不应重置 lastNode。
- **混合 EOL 不是字节级 round-trip**：整个文件用单一 eol join，混合换行会被静默统一。保存 per-line EOL 或检测混合并警告。
- **布局 level 模式对环会无限递归**：`layout.ts:51-52,59-89`。parser 不产生环，但加 visited/校验更稳。

---

## P2 — Minor（择机）

- `PlusMenu` 无法用自身按钮关闭；空白右键会清选中；编辑卡片右键屏蔽复制粘贴；删除确认 `replace('N', count)` 会改卡片文本里的 N。
- 视图态 JSON 无形状校验；autoSizes 不清理；重置布局不重置 pan/zoom。
- 折叠卡片下新增子卡会创建“看不见但已选中”的结点。
- 候选拒绝只删主行（已在 Important 列，若按子树处理则提升）。
- 标记子串在任意位置解析（✦/✓可控/★待续/🔴/🔵/居中），正文包含这些字符串会被改写；建议限制行尾。
- 提问记录无上限/无清空；字段校验偏松；时间可能显示 Invalid Date。
- 无错误边界；条件 hook（Move/Merge dialog 在 node 消失时先 return 再 useState）；Edges 每个块重复 SVG id `arr`；可访问性（dialog role/focus trap、hover-only 按钮、Tab 被画布拦截）。
- 性能：Card 订阅 lines 导致所有卡重渲染；countDescendants O(n²)；每次 auto-size 可能全量 dagre 重排。
- 文档漂移：README 仍说 + 打开 AI；E2E/验收文档计数与行为陈旧；tsconfig 未覆盖 scripts/vite/vitest 配置。
- 布局算法 O(E·V)/O(D·V)，大树可优化。

---

## 建议修复顺序

1. **P0-1 ~ P0-7（数据丢失与树操作）**：先修编辑器/文件切换/树操作；这些是用户日常最可能触发且会写进磁盘的问题。
2. **P0-8 ~ P0-9（安全边界）**：Host/Origin + AI 子进程隔离；两处改动都不大，但影响信任边界。
3. **P1 服务端原子写 / realpath / 流解码 / 取消**。
4. **P1 客户端异步身份、焦点/编辑器、视图状态键**。
5. **P2 清理与文档**。

## 测试缺口

当前 225 个测试全部通过，但没有覆盖本次多数 Critical/Important 复现：

- Markdown 草稿刷新/后台 AI 覆盖；dirty 文件切换；同文件保存竞态；addRoot 保存竞态。
- move/split/merge/absorb 内含注释/空行/裸 `│`；删除带后代标签；根输出 `#`/`→`/空；深层末子右移；裸 `↓`/非相邻标签。
- 并发 PUT、junction/ADS、UTF-8 分块、SSE 断开、AI 并发。
- 重复文本的 submitAdd/absorb/merge/AI 目标；collapse 重定位；拖拽缩放；IME；Arcade 错误可见性。
- 真实浏览器下的 Markdown textarea 选区与 auto-fit 编辑高度。

建议每修一项先补失败测试，再修复；压力测试增加 line-content multiset / label-preservation 断言。
