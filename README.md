# MindCanvas

**简体中文** | [English](README.en.md)

[![CI][ci-badge]][ci]
[![License][license-badge]][license]
[![Node][node-badge]][node]

> **以 Markdown 的渲染效果，把思考过程可视化。**

MindCanvas 是一个**本地运行**的思考可视化工作台：你的思考过程就写在 Markdown 里——一行一张卡、缩进即层级，`↓ 分类讨论` 等分叉标签，`✓可控`、`★待续`、`❓候选`、`⚠` 附注——它把这些渲染成一棵可折叠、可缩放、可拖动的卡片树。

**不是画图工具，而是把「思考」的过程渲染出来。**数据始终是普通 Markdown 文件——没有数据库、没有私有格式、没有账号、没有云端依赖。

**核心特性**

- **基于 Markdown 渲染效果的思维导图绘制**：思考过程写在 `.md` 里——一行一张卡、缩进即层级、`shell` 代码块即一棵树——渲染成可折叠、可缩放的卡片树；改文本就是改图，自动排版、无损写回，可 diff、可同步。
- **支持 AI 辅助每个环节的思考**（可选）：进一步推理出 `❓` 候选、检验为 `⚠` 附注、向下铺开 / 向上补中间层、选区转树、归档 CASE——AI 只提候选与附注，采纳与否由你决定。
- **流畅的绘图体验，专注于思考而不被绘图操作影响**：自动布局与树操作（折叠、横向分支、汇聚）、快捷键（`Tab` / `Enter` / `Shift+Tab` / `Ctrl+Z`）、拖拽平移缩放与放大镜（2×–5×）、粘贴图片结点、`★待续` 跳转——无需手动画线、对齐。

![MindCanvas 界面演示：树渲染、生成子结点、折叠/展开、画布 ⇄ Markdown 切换](docs/assets/hero-demo.gif)

*播放一次结束；点图片或 [↻ 再播一次](docs/assets/hero-demo.gif) 重新播放。*

## 目录

- [使用场景](#使用场景)
- [快速开始](#快速开始)
- [配置说明](#配置说明)
- [使用指南](#使用指南)
- [架构与目录](#架构与目录)
- [常见问题](#常见问题)
- [开发与测试](#开发与测试)
- [许可证](#许可证)

## 使用场景

### 1）复杂思考：开展与推进

从核心问题出发，用 `Tab` 铺开分支、选好分叉类型；卡住时让 AI 进一步推理出候选，逐条采纳或拒绝。

![复杂思考：开展与推进](docs/assets/scene-complex.gif)

*播放一次结束；点图片或 [↻ 再播一次](docs/assets/scene-complex.gif) 重新播放。*

### 2）学习某个知识概念

把「为什么」拆成树上的每一步；哪里跳步，就悬停父卡点边上的 `^`，让 AI 补上中间层，直到每一步都能从上一层推出来。

![学习某个知识概念](docs/assets/scene-learn.gif)

*播放一次结束；点图片或 [↻ 再播一次](docs/assets/scene-learn.gif) 重新播放。*

## 快速开始

### 1. 准备环境

- [Node.js](https://nodejs.org/) ≥ 20
- 任意一个放 `.md` 文件的目录作为**工作目录**（可以是普通文件夹，也可以是 iCloud、Dropbox 等同步目录）
- 可选：AI 功能需要本机安装并登录 [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code)（命令行里有 `claude` 且可正常运行）

### 2. 下载并安装

```bash
git clone https://github.com/1vanll/mind-canvas.git
cd mind-canvas
npm install
```

### 3. 配置

```bash
cp config.example.json config.json     # Windows: copy config.example.json config.json
```

然后编辑 `config.json`，至少把 `vaultRoot` 指到你的工作目录：

```json
{
  "vaultRoot": "/path/to/your/notes",
  "workspaceDir": "MindCanvas/workspace"
}
```

> Windows 路径可直接写单个反斜杠，例如 `"C:\path\to\your\notes"`（从资源管理器复制路径即可；JSON 标准的双反斜杠写法也兼容）。`config.json` 已被 `.gitignore` 忽略，不会提交到仓库。

### 4. 启动

```bash
npm run dev
# 启动后自动在默认浏览器打开 http://localhost:5173（未自动打开时手动访问即可）
```

生产模式（单进程托管前端与 API）：

```bash
npm run build
npm start
# 启动后自动在默认浏览器打开 http://127.0.0.1:5170（未自动打开时手动访问即可）
```

### 5. （可选）启用 AI 功能

AI 功能依赖本机的 `claude` CLI，以及工作目录里的 4 个 context 文件和 1 个案例库（**都可以在 `config.json` 里自定义路径**）：

| 配置项 | 默认值 | 说明 |
|---|---|---|
| `aiContextFiles` | `["context/methodology-1.md", "context/methodology-2.md", "context/style-1.md", "context/style-2.md"]` | 4 个相对工作目录的路径；前 2 个作为「方法论」、后 2 个作为「表达体例」进入 prompt |
| `aiCasesFile` | `"context/cases.md"` | 案例库：归档时追加到这里，同时取最后一条作风格样例 |

- 这 5 个文件缺一不可（`reason` / `check` / `archive` 会读它们，缺失时返回 `internal` 错误）；**AI 解释（explain）不使用这些文件**，开箱即用。
- 文件放在别处？在 `config.json` 里用数组覆盖 `aiContextFiles` 即可，例如：

```json
{
  "vaultRoot": "/path/to/your/notes",
  "aiContextFiles": ["notes/method-a.md", "notes/method-b.md", "notes/style-a.md", "notes/style-b.md"],
  "aiCasesFile": "notes/cases.md"
}
```

- `claude` CLI 不可用 / 未登录时，AI 按钮会给出降级提示，**手动思考完全不受影响**。

## 配置说明

`config.json`（位于项目根目录，已 gitignore）：

| 字段 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `vaultRoot` | ✅ | — | 工作目录的绝对路径；所有文件读写都被限制在这个目录内 |
| `workspaceDir` | — | `MindCanvas/workspace` | 侧栏显示范围与「＋ 新建」默认目录（工作目录内**相对**子目录，不能以 `/`、盘符开头或包含 `..`） |
| `aiTimeoutSec` | — | `600` | 单次 AI 调用超时（秒） |
| `claudeModel` | — | `""` | 传给 `claude` CLI 的模型名（留空用默认） |
| `explainSearch` | — | `false` | AI 解释（explain-*）是否允许 WebSearch |
| `aiContextFiles` | — | 见上表 | 4 个相对工作目录的路径，依次为：方法论、方法论、表达体例、表达体例 |
| `aiCasesFile` | — | 见上表 | 案例库相对工作目录的路径 |

所有相对路径使用 `/` 或 `\` 均可（会自动归一化为 `/`）。

## 使用指南

### 画布与视图

- **侧栏**：只列出 `workspaceDir` 下的 `.md`；支持目录折叠、文件名搜索、右键重命名。上次打开的文件和上次选中的卡片会自动恢复。
- **顶栏**：方向（↓ 自上而下 / → 自左向右）、布局（父居中 / 叶子优先）、画布 ⇄ Markdown 视图切换、放大镜与倍率、候选面板、提问记录、★待续 循环跳转、归档、新建文件、撤销（最多 5 步）、保存。
- **平移与缩放**：空白处拖动平移；滚轮上下平移；`Ctrl/⌘ + 滚轮` 以视野中心为锚点缩放（10%–250%）；卡片上拖动 = 只移动这张卡所在的那棵树；右下角「重置布局」恢复自动布局与自动尺寸。
- **放大镜**：顶栏「🔍 放大镜」开启后，鼠标悬停画布会出现跟随指针的圆形放大镜（可选 2× / 3× / 4× / 5×），镜片中心十字标出取景位置；移出画布或再次点击即隐藏。
- **多选**：`Ctrl/⌘/Shift + 点击` 卡片加入多选 → 在任意选中卡片上右键 → 删除选中的多个结点；点击空白画布取消选中。

### 编辑卡片

- **双击卡片**进入编辑，**`Enter` 保存**、`Shift+Enter` 换行、`Esc` 取消；再次双击或点击空白画布也会保存退出。
- 正文支持 **GFM Markdown**：`**粗体**`、`*斜体*`、`***粗斜体***`、`<u>下划线</u>`、`[链接](url)`、`` `行内代码` `` 等；支持 `Ctrl/⌘+B` 加粗、`Ctrl/⌘+I` 斜体、`Ctrl/⌘+U` 下划线（对选中内容生效，再按一次取消）。
- 输入多行时，第一行进主卡，其余自动写成**续行**；续行与正文同样式渲染。箭头会按体例换行显示：`→ B` 另起一行、`↓ X` 拆成 `↓` 与 `X`；你手写的换行不会被合并。
- 鼠标悬停卡片时出现的工具：对齐（左/中/右）、红/蓝边框、★待续、✓可控、横向展开切换、说明位置（仅图片卡）、删除子树；卡片右下角可拖动调整宽高（图片卡按比例等比缩放并限制在原图 1:1 内）。
- **图片结点**：在画布空白处或选中卡片时粘贴截图 → 上传到工作目录的 `attachments/` 并插入 `![](attachments/xxx.png)`；也可以在编辑框里直接粘贴图片（仅光标处插入引用）。卡片高度自动跟随图片比例，`⇅` 可切换说明文字在图上方/下方。
- **折叠**：有子结点时卡片左下出现 `▾`（整体收起，显示 `▸ N张已折叠`）；横向分支与下方分支并存时，左右 `＋` 下方的小按钮可**单侧收起**左侧/右侧（收起态显示计数），底部 `▾˅` 可单独收起**下方**分支。

### 调整树结构（右键卡片 → 「↕ 调整位置…」）

- **同层排序**：选一个兄弟结点，放到它左边或右边。
- **移到上一层**：放到某个上层结点的左边/右边，或作为根结点追加到本块末尾。
- **移动到…**：选当前树内任意结点（自动排除自己与自己的子树），再选：左侧展开 / 右侧展开（成为目标的横向子结点）、下面（成为目标的下方子结点）、目标左边 / 目标右边（成为同级兄弟）。
- **增加一层**：把当前结点的所有兄弟收为它的子结点。
- 右键菜单还提供：**⤴ 分离为新树**、**⇄ 合并到其他树…**、**🗑 删除整棵子树**。
- 移动会带着整棵子树与续行一起走，树形符号（`├─` / `└─`）自动归一化。结点编号 `L0`、`L1-a`、`L2-a`… 显示在卡片底部（单根 `L0`，多根 `L0-a/b`）。

### 横向分支与汇聚

- 卡片左右缘各有一个 `＋`：点击就在那一侧新增一个**横向子结点**——与父卡同行、紧贴父卡左右缘（写入行尾 ` 〔左侧〕` / ` 〔右侧〕`）。横向子结点自己的后代继续向下生长（mind map 形态）。LR 布局下左横 = 上方、右横 = 下方。
- 工具栏的 `↔` 按钮可在「下方 → 左侧 → 右侧」之间循环已有子结点的展开侧。
- **汇聚结点**：同一父结点下的多张同级卡片汇聚到下一层的一张新卡——卡片下方 `汇` 按钮进入选择态，勾选 2 张以上同级卡片后生成；来源卡会带 ` 〔#id〕`，汇聚卡带 ` 〔汇聚 #id…〕`，渲染为「来源 → 汇聚卡」的多条入边并居中排布。

### 连线、标签与分叉

- **双击连线**（或标签/统一分叉名）：设置/修改/删除该边的分叉标签；弹层里可切换为「该结点这一层级所有分叉」的**统一分叉名**（`〔下分叉名:…〕` / `〔左分叉名:…〕` / `〔右分叉名:…〕`，与单独 `↓` 标签互斥，显示在分叉线之间）。
- 同一弹层还可为**源结点的所有出边**统一设置分叉颜色（默认 / 红 / 橙 / 绿 / 蓝 / 紫，写入 ` 〔分叉蓝〕` 等标记）。
- **AI 解释·向上分叉**：鼠标悬停父卡片时，它的每条出边会出现 `^` 徽标，点击可在父与子之间插入一个中间结点（AI 生成，唯一，带 `✦`；右下角 `↻` 可重新生成）。
- **AI 解释·向下分叉**：卡片底部的 `⌄` 按钮让 AI 把这张卡「铺开」成候选子卡。

### 新建与续思

- **新建文件**：顶栏「＋ 新建」→ 填文件名 → 创建后输入根结点即可开始；空白文档（没有 shell 块）会自动提示输入根结点并生成树块。
- **续思**：悬停卡片点 `★` 标记 `★待续`；顶栏「★待续 N」在带标记的卡片间循环跳转。
- **Markdown 视图**（顶栏「画布 ⇄ Markdown」）：整文编辑，失焦保存；选中一段任意文字右键可用 AI 把它提炼成「另一棵树」追加到文末（原文不动，先出草稿可编辑）。

### 快捷键

| 按键 | 作用 |
|---|---|
| `Tab` | 在当前卡片下新建子卡片 |
| `Enter` | 新建兄弟卡片（在编辑框里则是保存） |
| `Shift+Tab` | 跳到父卡片 |
| `↑` / `↓` | 在同层兄弟间移动选中 |
| `Esc` | 取消正在输入的新卡 |
| `Ctrl/⌘ + Z` | 撤销最近一次修改（最多 5 步；不在编辑框内时生效） |

### AI功能

> AI 是可选的。不启动 `claude` CLI 或不配置这些文件，画布与所有手动功能照常可用。

#### 界面一览

**AI 进一步推理（动态演示，约 17 秒，播放一次）**：悬停卡片点 `✦` → 进一步推理（可填针对性提问）→ 流式思考 → 生成 `❓` 候选卡 → `✓ 采纳`（卡片带 `✦` 留痕）。

![AI 进一步推理动态演示](docs/assets/ai-demo.gif)

*播放结束后停在最后一帧；点图片或 [↻ 再播一次](docs/assets/ai-demo.gif) 重新播放。*

**AI 菜单**：悬停卡片点右侧 `✦`，可选择「✚ 进一步推理」或「🔍 检验此卡片」。

![AI 菜单](docs/assets/ai-menu.png)

**AI 候选**：AI 的推演只生成带 `❓` 的候选卡（紫色虚线），逐张点 `✓ 采纳` / `✕ 不采纳`；右侧「候选（N）」面板可集中处理全树的待定候选。

![AI 候选](docs/assets/ai-candidates.png)

![AI 候选面板](docs/assets/ai-candidate-panel.png)

**检验 → 卡片附注**：检验结果不生成卡片，而是作为该卡片的附注（💬 气泡），可查看、编辑、删除，支持多条。

![卡片附注](docs/assets/ai-annotation.png)

**AI 解释**：卡片底部 `⌄` 让 AI 按知识本身的结构铺开这一层；悬停卡片时点边上的 `^` 可在父子之间补一个中间结点（向上分叉）。

![AI 解释](docs/assets/ai-explain.png)

#### 候选制

- AI 的「进一步推理」只产出带行首 `❓` 的候选行，出现在树里供你逐条 **✓ 采纳**（去掉 `❓`、行尾加 `✦`）或 **✕ 不采纳**（删除）。
- 「检验」的结果不生成卡片，而是成为该卡片的 `⚠` **附注**（💬 气泡可查看/编辑/删除）。再次「进一步推理」时附注会作为独立段落传给 AI；再次「检验」时附注不进 context（避免旧意见污染）。
- 流式输出；思考过程默认收起为右上角状态按钮，不阻挡画布操作。
- 树与树之间无 context 关联：AI 的输入是**目标卡片所在的那一棵树**（整个 shell 块），不会看到同文件的其他树。

<details>
<summary><b>点开查看：发给 AI 的 prompt 四层结构与四类动作指令</b></summary>

**Prompt 四层**（`server/ai.ts` 的 `buildPrompt`）：

| 层 | 内容 |
|---|---|
| 表达要求 | 易懂中文、不堆砌术语、少数学符号（固定开头） |
| 【第一层：方法论】 | `aiContextFiles[0]` + `aiContextFiles[1]` 全文（默认 `context/methodology-1.md` + `context/methodology-2.md`） |
| 【第二层：表达体例】 | `aiContextFiles[2]` + `aiContextFiles[3]` 全文（默认 `context/style-1.md` + `context/style-2.md`） |
| 【第三层：当前问题树】 | 目标卡片所在 shell 块的**全部行**（含兄弟分支与续行；不含同文件其他树、块外正文、`⚠` 附注行） |
| 【目标卡片】 | 只取目标卡片主行文本（去行首 `❓ `） |
| 【第四层：任务指令】 | 按动作区分（reason / check / archive / structure） |

「进一步推理」还会追加【目标卡片的附注】（仅目标卡片自己的 `⚠` 附注）和【用户的针对性提问】（填写了才有）。

**四类动作**（`server/ai.ts` 的 `INSTRUCTIONS`，改代码时同步改文档）：

- **reason（进一步推理）**：从「目标卡片」往下继续推演，产出 2–5 条候选（每条代表不同方向），一行一条裸文本，只输出 `<CANDIDATES>` 标记段。
- **check（检验）**：按方法论审查这一步推导/分类/前提是否成立 + 反证法（假设错了会观察到什么证据）+ 隐含未声明假设与证伪条件；只输出 `<CHECK>` 标记段。
- **archive（归档）**：把给定树片段转写成案例库格式（`### #案例N：标题` + `shell` 块 + `↓`/`→` 推导链），只输出 `<CASE>` 标记段；编号由程序纠偏递增。
- **structure（选区转树）**：把一段非标准格式的文字整理成一棵问题树（深度一般 ≤4、宽度 ≤8，不编造原文没有的信息），只输出 `<TREE>` JSON 标记段。

**AI 解释（explain-down / explain-up）** 不读工作目录里的 4 个 context 文件：它内嵌方法要点，只带当前树与目标；`explainSearch: true` 时才放行 WebSearch。若配置了 `aiCasesFile`，归档时会取案例库最后一条作为风格样例。

</details>

## 架构与目录

技术栈：**React 18 + Vite + TypeScript + zustand + @dagrejs/dagre**（前端），**Express 5**（服务端），**vitest**（测试）。

```
client/     前端：画布、卡片、连线、解析器、布局、Markdown 渲染
  src/lib/      tree.ts（解析器）、layout.ts（自动布局）、lineOps.ts（行级不可变编辑）
  src/components/ Canvas.tsx、Card.tsx、Edges.tsx 等
server/     服务端：文件 API（哈希防并发覆盖）、AI 代理（claude CLI）、附件 API
docs/       文档：渲染逻辑、设计规格、实施计划、路线图
scripts/    e2e.ts（真实 server + 真实工作目录的验收脚本）
```

核心不变量：**`.md` 行是唯一事实**——`lines[]` 经 `parseMd()` 得到派生视图，所有编辑都是对行的不可变操作，再经 `serializeMd()` 写回磁盘。更多文档：

- [`docs/渲染逻辑.md`](docs/渲染逻辑.md)：从 Markdown 行到画布像素的完整渲染链路（内容结点逻辑层 + 样式层，每次渲染改动须同步更新）
- [`docs/superpowers/specs/`](docs/superpowers/specs/)：设计决策与解析决策表
- [`docs/superpowers/plans/`](docs/superpowers/plans/)：实施计划
- [`docs/roadmap-未实现功能.md`](docs/roadmap-未实现功能.md)：后续方向与优先级

## 常见问题

**Q：启动报错「未找到 config.json」或「vaultRoot 不存在」？**
把 `config.example.json` 复制为 `config.json`，并把 `vaultRoot` 改成实际存在的目录路径（Windows 路径可直接写单反斜杠，如 `C:\path\to\your\notes`）。

**Q：AI 按钮没反应 / 提示「AI 不可用」？**
确认本机已安装并登录 `claude` CLI、在终端能运行 `claude`。AI 失败时不会改动任何文件，手动功能不受影响。

**Q：AI 报 `internal` 错误，但 `claude` CLI 正常？**
多半是缺少 `aiContextFiles`（4 个）或 `aiCasesFile` 对应的工作目录文件。检查 `config.json` 里的路径，或确认默认路径下的 5 个文件存在。`explain-*` 不依赖它们。

**Q：保存时提示「文件已被外部修改」？**
文件内容哈希与打开时不一致（被其他编辑器、同步盘或另一台机器改了）。先复制你的修改，点「重开文件」加载最新版再合并。

**Q：保存时提示「文件混用了 CRLF 与 LF」？**
MindCanvas 为保字节原样不做统一替换。请先把文件换行符统一（CRLF 或 LF 均可）。

**Q：图片结点显示「图片缺失」？**
检查 `.md` 里的路径是否指向工作目录 `attachments/` 下真实存在的图片；附件只支持 png / jpeg / gif / webp。

**Q：卡片位置/尺寸改乱了怎么办？**
卡片位置、手动尺寸、折叠、缩放都只是视图态，存在浏览器 localStorage，不写进 `.md`。点右下角「重置布局」即可恢复自动布局。

**Q：怎么备份/迁移数据？**
你的全部数据就是工作目录里的 `.md` 文件和 `attachments/` 目录；拷走它们即可。

**Q：能在手机或公网访问吗？**
不能也不建议：服务只监听 `127.0.0.1` 并校验本地 `Host`/`Origin`。

## 开发与测试

```bash
npm run dev          # 同时启动 API（5170）+ 前端 Vite（5173，/api 代理到 5170）
npm test             # vitest 全部单元/组件/服务端测试
npm run typecheck    # tsc --noEmit
npm run build        # 类型检查 + 构建前端到 dist/
npm start            # 生产模式（127.0.0.1:5170 托管 dist）
npx tsx scripts/e2e.ts   # 真实环境验收（需先起 server；会调用真实 claude CLI）
```

- CI（GitHub Actions）在 Node 20 / 22 上运行 `typecheck`、`test`、`build`。
- `scripts/e2e.ts` 会用仓库内的测试 fixture 在工作目录的 `workspaceDir` 下临时创建目标文件，测完删除，不依赖任何个人笔记内容。
- 测试与源码同目录（`*.test.ts(x)`），服务端测试在 `server/tests/`。
- 欢迎 Issue / PR；提交前请保证 `npm test`、`npm run typecheck` 通过，渲染相关改动请同步更新 [`docs/渲染逻辑.md`](docs/渲染逻辑.md)。

## 许可证

[MIT](LICENSE) © 1vanll

[ci-badge]: https://github.com/1vanll/mind-canvas/actions/workflows/ci.yml/badge.svg
[ci]: https://github.com/1vanll/mind-canvas/actions/workflows/ci.yml
[license-badge]: https://img.shields.io/badge/license-MIT-blue.svg
[license]: LICENSE
[node-badge]: https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg
[node]: https://nodejs.org/
