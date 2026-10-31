# 图片结点（截图粘贴 + 说明文字）设计

- 日期：2026-10-31
- 状态：草案，待确认
- 关联：`docs/superpowers/specs/2026-10-30-ai-explain-design.md`（同项目的第二个正式功能）

## 意图与为什么

截图是思考过程里的一等材料（报错、流程图、界面状态、书里的图）。当前只能以文字描述，图丢了，事后回看只剩转述。本功能让截图直接成为画布上的一张卡：粘贴即插入，能挂子结点、能被 AI 上下文引用、能配说明文字。

## 目标（v1）

1. 画布焦点（非输入框）按 Ctrl+V 粘贴剪贴板截图 → 图片存进 vault 的 `attachments/`，并插入一个引用它的结点
2. 结点卡片渲染为「图片 + 可选说明文字」，说明可在图片下方（默认）或上方
3. 卡片可拖右下角调整长宽（复用现有 resize，尺寸仍只存视图态，不写 .md）
4. 图片结点与普通结点等价参与：折叠、移动、挂子结点、AI 解释/推理、提问记录

## 非目标（v1 不做）

- 拖拽图片文件进画布（只做粘贴）
- 点击放大/预览层、图片裁剪、旋转、标注
- 删除结点时清理 `attachments/` 里的孤儿文件
- 手机相册/相机导入、多图粘贴（一次一张，多张时只取第一张）
- 把图片 base64 内嵌进 .md（违反「.md 是唯一结构事实、保持可 diff」的精神）

## 反目标（继承）

- 不引入第二份结构状态：图片引用是 .md 里的一行文本；显示尺寸是视图态（localStorage）
- 不把二进制写进 .md
- 不引入数据库

## 约束

- 架构硬约束沿用：`.md` 唯一事实、无损往返、原子写、路径只能落在 vault 内
- 安全：附件只允许 `image/png|jpeg|gif|webp`（**不收 SVG**——同源 SVG 可执行脚本）、按 magic bytes 校验而非只信 MIME、单张 ≤ 20 MB、GET 带 `X-Content-Type-Options: nosniff`
- 中文 UI/注释/commit

## 数据表示（我的决定，待批准）

结点主行就是 Markdown 图片引用：

```
├─ ![](attachments/图片-20261031-142530-a1b2c3.png)
│  → 这是登录失败时的报错，注意第三行
```

- 说明文字：本结点的续行（现有续行机制，编辑器自动加结构前缀）
- 文字位置：主行行尾标记 `〔文在上〕` 表示说明放图片上方；无标记 = 下方（默认）。沿用现有行尾标记一族（`〔居中〕`/`〔右对齐〕` 的同类）
- 纯图卡：只有主行，无续行
- 图 + 说明 + 子结点：三者并存，互不干扰

理由：图片引用是结点本体，放主行 → 解析、选中、移动、AI target 全部走现成机制；说明走续行 → 多行、可编辑、可带标记。位置用行尾标记而不是靠「图片行在前还是在后」来隐式表达，避免同一形状两种写法、也避免换位置时要重排行。

## 交互设计

### 粘贴

- 监听 `paste`：仅当焦点在画布（`.canvas-viewport` 或其子元素）且目标不是 `input/textarea/[contenteditable]` 时处理；剪贴板无图片则放行默认行为
- 有选中卡 → 新结点作为它的**子结点**（追加到末子）；无选中 → 作为**新根**追加到当前块末尾（复用 `addRoot` 的落地方式）
- 上传成功后才插入（失败提示 `attachment:xxx`，不插入半成品）
- 粘贴后新结点自动选中并居中（复用现有 `focusRequest`/`moveNodeWithInfo` 的居中机制）

### 卡片渲染

- 主行匹配 `/!\[([^\]]*)\]\(([^)]+)\)/` → 渲染 `<img>` 填满卡片（`object-fit: contain`，卡片背景即留白）
- 说明文字按位置标记渲染在图上或图下；说明里的行内 Markdown 照常渲染
- 图片加载失败 → 显示「图片缺失」占位（路径文本可见）
- 无手动尺寸时，`estimateSize` 对图片结点按 320×240 起估；用户拖过尺寸后以视图态为准，最小 120×90

### 编辑

- 双击进入现有行编辑器，内容就是原始行（图片 markdown + 说明），可直接改说明、换图路径；这是唯一编辑入口，不新增 UI
- 图片结点上的工具按钮（对齐/颜色等）保持可用

## Server 设计

### POST /api/attachment

- 入参：`{ dataBase64: string, mime: string }`
- 校验：mime 在允许集；base64 可解码；解码后大小 ≤ 20 MB；magic bytes 与 mime 一致（PNG `89 50 4E 47`、JPEG `FF D8 FF`、GIF `GIF8`、WEBP `RIFF....WEBP`）
- 落盘：`<vaultRoot>/attachments/图片-YYYYMMDD-HHmmss-<6位hex>.<ext>`；`withFileLocks` + `writeFileAtomic`；目录不存在则创建
- 返回：`{ ok: true, path: 'attachments/…' }`（相对 vault 根，写进 .md 的就是它）
- 错误：415（mime/magic 不符）、413（超限）、400（坏 base64）

### GET /api/attachment?path=

- `safePath` 校验 + 必须位于 `attachments/` 下 + 扩展名在允许集
- `Content-Type` 按扩展名；`X-Content-Type-Options: nosniff`；`Cache-Control: private, max-age=31536000, immutable`（文件名含随机 hex，内容不变）
- 文件不存在 → 404

## Client 设计

- `api.ts`：`uploadAttachment(base64, mime)`、`attachmentUrl(path)`（`/api/attachment?path=` + encodeURIComponent）
- 新组件 `ImageCard`（或在 `MarkdownText` 旁新增 `NodeImage`）：只负责 `<img>` + 加载失败占位，不持有状态
- `Card.tsx`：识别主行图片引用；有图则渲染 `NodeImage` + 说明区（按 `〔文在上〕` 排前后）
- `Canvas.tsx`：`paste` 监听（挂在 viewport 上，用 React `onPaste`），读 `ClipboardEvent.clipboardData.items` 中第一个 `image/*` → FileReader/base64 → 上传 → 插入
- 新增 store 动作：`addImageNode(parentId: string | null, path: string): void`（内部复用 `insertChildWithInfo` / `addRoot`，选中并把视图移到新结点）

## 解析与工具函数

- `tree.ts`：`〔文在上〕` 加入行尾标记解析（flags.imageTextAbove），不影响深度/续行判定
- `store.ts` `nodeTextKey`：剥掉 `〔文在上〕`（保证同一张卡改名后仍能被 AI 结果定位）
- `Card.tsx` 的文本清洗与 `lineOps` 的行文本规整：同样剥掉该标记
- 新工具函数 `parseImageRef(text): { alt: string; path: string } | null`（放 `client/src/lib/imageRef.ts`，卡片渲染与未来用途共用）

## 测试

- server：四类 mime 通过 + magic 不符 415 + 超限 413 + 坏 base64 400 + 路径越界拒绝；GET 的 Content-Type/nosniff/attachments 外 404
- tree：`〔文在上〕` 往返无损、flags 正确、续行/子结点不受影响
- lineOps/store：`addImageNode` 有选中→子结点、无选中→新根；选中与居中
- 组件：图片结点渲染 `<img>`（正确 src）、说明在图下/图上两种排布、图片缺失占位、纯图卡
- 粘贴：jsdom 构造 `ClipboardEvent`（带 image item）→ 断言上传请求体 + 插入的结点文本；无图片时不影响默认粘贴

## 留给实现者的

- jsdom 对 `ClipboardEvent`/`DataTransfer` 的构造差异（可能需要手搭对象）
- `estimateSize` 对图片结点的具体估值与卡片最小尺寸
- 上传失败的错误提示文案

## 实现裁定（builder check 后，2026-10-31）

| 议题 | 裁定 | 理由 |
|---|---|---|
| AI 能否「看到」图片像素 | **看不到**（v1 明确不做）：AI context 只含 `![](attachments/…)` 与说明文字 | CLI 是纯文本管线；引入像素输入是一次独立的、明显更大的改造 |
| `〔文在上〕` 怎么置位 | 图片卡工具按钮 `⇅`（仅图片卡出现）；编辑器仍不显示标记 | 编辑器会剥掉行尾标记，没有按钮则该功能不可达 |
| 无选中时新根落在哪 | 复用 `addRoot`：**文件末尾新增一块** | 与现有「多根森林」一致，无需新行操作 |
| 空文件（还没有任何树块）时粘贴 | v1 不支持——该状态显示的是 `NewRootPrompt` 而非画布 | 避免把粘贴逻辑拆到两处 |
| 主行含图但不「整行就是图」 | 按普通文本卡渲染；其中的图片经 `MarkdownText` 的 img 映射走附件 API | 不隐藏用户文字 |
| 未手动调尺寸时的形态 | 高度随图片比例（autoFit）；320×240 只是测量前估值；拖过之后固定框 + contain 留白 | 截图多为纵向长图，固定框会把内容压小 |
| 卡片最小尺寸 | 沿用现有拖拽下限 180×60（原稿写的 120×90 不单独为图片卡开例外） | 拖拽最小尺寸对所有卡片一致，避免两套规则 |
| 粘贴期间切文件 | **丢弃**（上报 `attachment:file-switched`），不跨文件写回 | 图片是即时动作，不值得为它做写回管线；与 AI 检查动作的语义一致 |
