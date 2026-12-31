# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概述

MindCanvas：本地网页思考工作台。vault（本地或同步目录）里的树形 .md 渲染成卡片树画布，AI（本地 claude CLI 子进程）以候选形式参与推理/检验，好推演一键归档为案例。全栈 TypeScript：Express + React + Vite + zustand + dagre。

## 常用命令

```bash
npm run dev          # 同时起 server(tsx watch, 127.0.0.1:5170) + client(vite, 5173, /api 代理到 5170)
npm test             # vitest 全部测试
npx vitest run client/src/lib/tree.test.ts   # 运行单个测试文件
npx vitest run -t "关键词"                    # 按测试名过滤
npm run typecheck    # tsc --noEmit（build 前自动执行）
npm run build        # 类型检查 + 构建前端到 dist/
npm start            # 生产模式：127.0.0.1:5170 托管 dist（需先 build）
npx tsx scripts/e2e.ts   # 真实环境验收：需先起 server；会调用真实 claude CLI 与真实 vault
```

前置条件：复制 `config.example.json` 为 `config.json` 并配置 `vaultRoot`（server 启动即校验，缺失早失败）。Node ≥ 20。AI 功能依赖本机已登录的 claude CLI；不可用时按钮降级提示，手动思考不受影响。

测试环境：vitest 默认 node 环境；组件测试须在文件头声明 `// @vitest-environment jsdom`（见 vitest.config.ts 与现有 `*.test.tsx`）。

## 架构

**数据流（核心不变量：.md 文件是唯一事实）**

```
vault .md ──GET /api/file──▶ lines[]（store 持有，唯一事实）
  ──parseMd()──▶ ParseResult（blocks/nodes，纯派生视图，任何行变更后整体重建）
  ──lineOps.*()──▶ 新 lines[]（不可变操作）
  ──serializeMd() + baseHash──▶ PUT /api/file（哈希冲突→409→前端提示重载）
```

- `client/src/lib/tree.ts`：解析器。\`\`\`shell 围栏块内 `├─/└─/│` 树符=层级、一行=一卡片；`→/↩/⚠/❓/*/（` 开头的无树符行=续行；`↓` 行=边标签；裸文本行=新根（多根森林）。文件头注释有完整决策表，改解析前先读。
- `client/src/lib/lineOps.ts`：所有编辑（插入/删除/移动/合并/候选采纳/附注/标记切换）都是对 lines 数组的不可变操作；树符归一化（末子 `└`、其余 `├`）在此完成。
- `client/src/store.ts`：zustand 全局状态。卡片尺寸/树偏移/折叠等**视图态**按文件存 localStorage，绝不写进 .md。`undoStack`（快照上限 5，`applyLines` 压栈、openFile 清栈）支持 Cmd/Ctrl+Z 撤销并自动写盘。
- `client/src/lib/layout.ts`：自动布局，两种模式：center（默认，同层同行、父居中于子树跨度、兄弟按子树宽度紧凑排列）/ leaf（dagre longest-path，叶子同深）；存在横向分支（`〔左侧〕`/`〔右侧〕`）时整块走 `layoutMindMap`（三组：左横/右横/下方，align 不参与）。不存在手动坐标。

**无损往返是硬约束**：未修改的行写回必须字节一致。行首空格用 NBSP 保护（`protectContentLine`）；不要“规范化”/重排原文。

**服务端（server/）**

- `index.ts` 的 `createApp(config?, aiDeps?)` 是应用工厂——测试注入临时 vault 与 fake spawn；改路由时保持这个注入模式。
- `files.ts`：文件 API，仅限 vaultRoot 内 .md（`safePath` 防路径越界）；PUT 前校验 sha256，防同步盘/其他编辑器/另一台设备并发覆盖。
- `attachments.ts`：图片附件 API（`POST /api/attachment` 存图：仅 png/jpeg/gif/webp + magic-bytes 校验 + ≤10MB + 原子写；`GET /api/attachment?path=` 只读 `attachments/` 下图片，带 nosniff）。图片结点在 .md 里就是一行 `![](attachments/…)`，说明走续行。
- `ai.ts`：四层 context 组装（方法论×2 + 体例×2 + 案例库，默认读 vault 内 `context/` 下的 4 个文件与 `context/cases.md`，路径可用 `config.json` 的 `aiContextFiles` / `aiCasesFile` 覆盖，见 `server/config.ts`）→ spawn 本地 `claude` CLI → 解析标记段 `<CANDIDATES>/<CHECK>/<CASE>/<TREE>`。解析失败=bad-output，降级不落盘。

**AI 候选机制**：AI 产出只能以 `❓` 行首标记的候选进入；人逐条采纳（去 ❓ + 行尾 `✦` 留痕）或拒绝（删行）。AI context 只含发起时的那一棵树，树与树之间无关联；附注（检验结果）在再次推理时进 context，再次检验时不进。

**唯一例外**：AI解释·向上分叉（边中点 `^`）的单结点直插——中间层本就该唯一（不是多选一），生成即入树并带 ` ✦`，纠错 = 新结点右下角 `↻` 重新生成（附注可空）或手动删除。向下分叉（卡片底边 `⌄`）仍走候选机制。

## 行内标记（写进 .md 的唯一状态，勿破坏）

| 标记 | 含义 |
|---|---|
| 行首 `❓ ` | AI 候选（待定） |
| 行尾 ` ✦` | 该行源自 AI（采纳留痕） |
| 行尾 ` ✓可控` | 可控环节（叶子），画布绿光 |
| 行尾 ` ★待续` | 续思中断标记 |
| 行尾 ` 🔴` / ` 🔵` | 卡片边框红/蓝标记 |
| 行尾 ` 〔居中〕` / ` 〔右对齐〕` | 卡片正文对齐（默认居左无标记） |
| 行尾 ` 〔左侧〕` / ` 〔右侧〕` | 横向子结点：与父卡同行、紧贴父卡左/右缘（无标记=下方）。存在横向边时整块走 `layoutMindMap`（三组：左横/右横/下方；横向子后代往下长） |
| 行尾 ` 〔分叉红/橙/绿/蓝/紫〕` | 该结点出边（到子结点）统一颜色；仅限该结点，子结点分叉仍默认。`setForkColor` 写入、`Canvas` 传给边的 `color`、`Edges` 按色渲染（含箭头 marker） |
| 行尾 ` 〔文在上〕` | 图片结点：说明文字放图片上方（默认下方；卡片 ⇅ 切换） |
| 行尾 ` 〔#id〕` / ` 〔汇聚 #id…〕` | 汇聚结点：同一父结点下的多个同级结点汇聚到一张下层新卡。来源卡带稳定引用 id（`〔#a1〕`），汇聚卡带来源列表（`〔汇聚 #a1 #b2〕`）。渲染时隐藏结构父→汇聚直连，改为「来源→汇聚」多入边；布局用保序汇聚算法（`layoutConvergeTree`：先把汇聚改写为普通树——偶插零宽虚拟结点、奇挂中间来源下——再交给 `layoutTree`；含 `〔左侧〕`/`〔右侧〕` 横向边时改交 `layoutMindMap` 保持横向展开），**不改变同层兄弟的左右顺序**，汇聚卡落在来源下一层、居中于来源之间（中间来源已有子结点时用不可见平衡占位保持居中）。汇聚结点不可再作为来源。卡片加号右侧「汇」按钮进入选择态 |
| 缩进行 `⚠ ` | 卡片附注（AI 检验结果），不进树结构，可多条 |
| 独立行 `↓ <文本>` | 分叉（边）标签，每张卡只有一个 |
| 父结点行尾 `〔下分叉名:文本〕` / `〔左分叉名:文本〕` / `〔右分叉名:文本〕` | 统一分叉名：该结点同一分叉层级（下方/左侧/右侧，三者各自独立）的所有子结点共享一个名称，画在分叉线之间。与同组子结点的单独 `↓` 标签互斥（设统一名会清该组单独标签；设单独标签会清对应统一名标记）。双击连线弹窗可切换命名范围；无统一名时保持旧的每叉单独命名 |

## 反目标（改代码前先读，做了即失败）

1. **数据永不脱离 markdown**——不引入数据库/私有格式/前端状态为唯一事实。
2. **AI 未经候选机制不得改树**。
3. **不引入第二份结构状态**（手动画线、手动坐标）。
4. **不做通用笔记管理**（其他笔记软件的职责）。

## 约定

- 全程中文：UI 文案、代码注释、文档、commit message（如 `fix(ui): 卡片尺寸键忽略装饰标记`）。
- **GitHub 仓库的提交作者统一为 `1vanll <97155384+1vanll@users.noreply.github.com>`**（已写入本仓库 `.git/config`；仅限 GitHub 上的提交，其他项目沿用各自 git 配置；勿用全局 `git config` 覆盖）。
- **commit message 不添加任何 AI 署名**（不要写 `Co-Authored-By: Claude Code`、`Generated with ...` 等 AI 名称/署名行），只写改动本身。
- 测试与源码同目录（`*.test.ts(x)`）；服务端测试在 `server/tests/`。
- 设计决策与解析决策表在 `docs/superpowers/specs/`；实施计划在 `docs/superpowers/plans/`；未实现功能与优先级在 `docs/roadmap-未实现功能.md`；问题排查记录在 `doc/问题排查记录.md`。
- **渲染逻辑文档在 `docs/渲染逻辑.md`**（分「内容结点逻辑层」与「样式层」两部分，末尾附维护清单）。**任何影响画布渲染的改动（行内标记、解析、布局、卡片状态/内容、连线与标签、画布交互与视图态、相关 CSS）必须同步更新该文档。**
- 侧栏显示范围与新建文件默认目录 = config.json 的 `workspaceDir`（相对 vault 根的子目录，缺省 `MindCanvas/workspace/`；server 随 `/api/tree` 透出，store 捕获）。仓库根的 `workspace/` 只是本地临时区，已 gitignore。
