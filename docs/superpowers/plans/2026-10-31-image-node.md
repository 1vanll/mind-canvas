# 图片结点（截图粘贴）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 画布粘贴截图 → 图片存入 vault `attachments/` → 插入图片结点卡片，支持说明文字（图上/图下）与拖拽改尺寸。

**Architecture:** server 新增 `/api/attachment`（POST 存图、GET 取图，magic-bytes 校验 + 原子写）；数据仍是 .md 一行 `![](attachments/…)`；Card 识别行内图片引用渲染 `<img>`；Canvas 处理 paste 事件并调用 `store.addImageNode`。

**Tech Stack:** TypeScript, Express, React, zustand, vitest（组件测试文件头 `// @vitest-environment jsdom`）。

**Spec:** `docs/superpowers/specs/2026-10-31-image-node-design.md`（执行者先读）

## Global Constraints

- 全程中文（UI 文案、注释、commit）。
- `.md` 唯一结构事实；无损往返；显示尺寸只存视图态（localStorage）。
- 附件只允许 `image/png|jpeg|gif|webp`（**不收 SVG**）；按 magic bytes 校验；**解码后 ≤ 10 MB**；GET 带 `X-Content-Type-Options: nosniff`；GET 只允许 `attachments/` 下的允许扩展名。
- 上传使用 `withFileLocks` + `writeFileAtomic`（`server/fsSafe.ts`）；路径必须经 `safePath` + `realPathInside` 校验。
- `express.json` 全局上限 10mb 不变；`/api/attachment` 路由单独 `express.json({ limit: '16mb' })`（10 MB 图 ≈ 13.4 MB base64）。
- git 提交禁止任何 AI 署名行。

## Review Focus

1. mime 与 magic bytes 不一致（声明 png 实为 jpeg）→ 415，且**不得落盘** → Task 1。
2. 说明放在图片上方（`〔文在上〕`）时，AI 结果定位/改名不受影响（nodeTextKey 剥掉标记）→ Task 2。
3. 纯图卡（无说明）与图+说明+子结点并存时渲染正确 → Task 3。
4. 无选中卡时粘贴 → 新根；有选中 → 子结点 → Task 4/5。
5. 粘贴时焦点在输入框（编辑器/提问框）→ 不拦截，走默认粘贴 → Task 5。

---

### Task 1: server 附件 API

**Files:**
- Create: `server/attachments.ts`
- Modify: `server/index.ts`（挂载路由）
- Test: `server/tests/attachments.test.ts`

**Interfaces:**
- Produces:
  - `export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024`
  - `export const ATTACHMENT_EXTS: Record<'image/png'|'image/jpeg'|'image/gif'|'image/webp', string>`（`png/jpg/gif/webp`）
  - `export function sniffImageMime(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | null`
  - `export function createAttachmentsRouter(config: AppConfig): Router`
  - POST `/api/attachment`：body `{ dataBase64: string; mime: string }` → `200 { ok: true, path: 'attachments/<name>' }`；坏 base64/超限/类型不符 → 400/413/415 `{ ok: false, error }`；文件名 `图片-YYYYMMDD-HHmmss-<6 位随机 hex>.<ext>`
  - GET `/api/attachment?path=attachments/<name>` → 二进制 + `Content-Type` + nosniff；越界/非 attachments/扩展名不符/不存在 → 404

- [ ] **Step 1: 写失败测试**（复用 `createApp(config)` + `fetch` 的真实端口模式；临时 vault）
  - `POST：png 正常入库` —— 1×1 PNG 字节 base64 → 200、`path` 匹配 `/^attachments\/图片-\d{8}-\d{6}-[0-9a-f]{6}\.png$/`、文件字节与原文一致。
  - `POST：声明 png 实为 jpeg 字节 → 415 且目录无新文件`。
  - `POST：image/svg+xml → 415`。
  - `POST：超过 10MB → 413`（`Buffer.alloc(ATTACHMENT_MAX_BYTES + 1)` 的 base64）。
  - `POST：坏 base64 → 400`。
  - `GET：取回 png —— content-type=image/png、x-content-type-options=nosniff、字节一致`。
  - `GET：path 指向 attachments 之外或不存在 → 404`。

- [ ] **Step 2: 跑测试确认失败**

  Run: `npx vitest run server/tests/attachments.test.ts`
  Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现** `server/attachments.ts`：
  - `sniffImageMime`：PNG `89 50 4E 47 0D 0A 1A 0A`；JPEG `FF D8 FF`；GIF `GIF87a`/`GIF89a`；WEBP `RIFF....WEBP`
  - POST：校验 mime ∈ 允许集 → `Buffer.from(base64, 'base64')` 且非空 → 长度 ≤ ATTACHMENT_MAX_BYTES → `sniffImageMime(buf) === mime` → `mkdir(attachments, { recursive: true })` → 名字用 `crypto.randomBytes(3).toString('hex')` → `withFileLocks([abs], () => writeFileAtomic(abs, buf))`
  - GET：`safePath` + `realPathInside` + 必须以 `attachments/` 开头 + 扩展名 ∈ 允许集 → `readFile` → 按扩展名给 Content-Type + nosniff + `Cache-Control: private, max-age=31536000, immutable`
  - `index.ts`：`app.use('/api', createAttachmentsRouter(config))`；该路由内部先 `router.post('/attachment', express.json({ limit: '16mb' }), ...)`（全局 json 中间件已先执行不会报错：请求体 <16mb 时会先被全局 10mb 限制拦——**因此把全局 `express.json` 改为按路由挂载，或把全局上限提到 16mb**；取后者，一个常量，最小改动）

- [ ] **Step 4: 跑测试确认通过 + 全量**

  Run: `npx vitest run server/tests/attachments.test.ts && npx vitest run server/`
  Expected: PASS

- [ ] **Step 5: Commit**

  ```bash
  git add server/attachments.ts server/index.ts server/tests/attachments.test.ts
  git commit -m "feat(图片结点): 附件 API——magic-bytes 校验、原子写、nosniff 读取"
  ```

### Task 2: `〔文在上〕` 标记与文本工具

**Files:**
- Modify: `client/src/lib/tree.ts`、`client/src/store.ts`（nodeTextKey）、`client/src/components/Card.tsx`（文本清洗）、`client/src/lib/lineOps.ts`（`updateNodeContent` 的标记保留如涉及）
- Test: `client/src/lib/tree.test.ts`（扩展）、`client/src/store.test.ts`（nodeTextKey 间接验证）

**Interfaces:**
- Produces: `TreeNodeFlags.imageTextAbove?: boolean`（`text.includes('〔文在上〕')`）；`nodeTextKey` 剥除该标记；Card 清洗剥除该标记。

- [ ] **Step 1: 写失败测试**：含 `〔文在上〕` 的行解析出 `flags.imageTextAbove === true` 且 `text` 保留原文；不含时 undefined；序列化往返字节一致；`updateNodeContent` 改名后标记仍在（若现有实现会丢，一并修）。
- [ ] **Step 2: 跑测试确认失败** `npx vitest run client/src/lib/tree.test.ts -t 文在上` → FAIL
- [ ] **Step 3: 实现**：tree.ts `parseFlags` 加一行；store.ts `nodeTextKey` 的 replace 链加 `.replace(/\s*〔文在上〕/g, ' ')`；Card.tsx display 清洗同样加。
- [ ] **Step 4: 跑测试确认通过 + 全量** `npx vitest run client/src/lib/tree.test.ts && npx vitest run`
- [ ] **Step 5: Commit** `feat(图片结点): 〔文在上〕行尾标记（解析/清洗/定位剥离）`

### Task 3: 图片引用工具 + Card 渲染 + 尺寸估算

**Files:**
- Create: `client/src/lib/imageRef.ts`
- Modify: `client/src/components/Card.tsx`、`client/src/lib/layout.ts`（estimateSize）、`client/src/styles.css`
- Test: `client/src/lib/imageRef.test.ts`、`client/src/components/image-card.test.tsx`（jsdom）、`client/src/lib/layout.test.ts`（扩展）

**Interfaces:**
- Produces:
  - `export interface ImageRef { alt: string; path: string }`
  - `export function parseImageRef(text: string): ImageRef | null`（主行匹配 `/^\s*!\[([^\]]*)\]\(([^)]+)\)\s*$/`）
  - `export function attachmentUrl(path: string): string`（`/api/attachment?path=` + encodeURIComponent；空/非字符串返回 `''`）
  - Card：主行是图片引用时渲染 `<img className="card-image" src={attachmentUrl(path)} alt={alt}>`，说明区按 `flags.imageTextAbove` 排在图上/图下；加载失败挂 `data-missing` 并显示占位文案「图片缺失」
  - `estimateSize`：主行是图片引用且无续行 → `{ w: 320, h: 240 }`

- [ ] **Step 1: 写失败测试**：
  - `parseImageRef`：`![](attachments/a.png)` → `{alt:'',path:'attachments/a.png'}`；`![示意图](x.png)` → alt 正确；普通文本/含额外文字 → null。
  - `attachmentUrl('attachments/a b.png')` 含 `%20` 且前缀 `/api/attachment?path=`。
  - 组件：图片结点渲染 `img.card-image` 且 `src` 为 API URL；有续行说明时文字在 img **之后**（文在下）；带 `〔文在上〕` 时文字在 img **之前**；纯图卡不渲染 `.card-cont`；`img` 触发 error 后显示「图片缺失」。
  - `estimateSize({ text: '![](attachments/a.png)', contLines: [] })` → 320×240。
- [ ] **Step 2: 跑测试确认失败** `npx vitest run client/src/components/image-card.test.tsx client/src/lib/imageRef.test.ts` → FAIL
- [ ] **Step 3: 实现**（Card 内提取 `const img = parseImageRef(display)`；有图时文本块换成 `<img>` + 说明区；样式 `.card-image { width:100%; height:100%; object-fit:contain; display:block }`）
- [ ] **Step 4: 跑测试确认通过 + 全量** `npx vitest run`
- [ ] **Step 5: Commit** `feat(图片结点): 卡片渲染图片 + 说明上图/下图 + 尺寸估算`

### Task 4: api + store.addImageNode

**Files:**
- Modify: `client/src/api.ts`、`client/src/store.ts`
- Test: `client/src/store.image.test.ts`（jsdom）

**Interfaces:**
- Consumes: Task 1 的 POST 契约；`insertChildWithInfo`、`addRoot`。
- Produces:
  - `api.uploadAttachment(dataBase64: string, mime: string): Promise<{ ok: boolean; path?: string; error?: string }>`
  - `addImageNode(path: string, parentId: string | null): void` —— parentId 非空：`insertChildWithInfo` 插入 `![](path)` 子结点并按行号选中；null：`addRoot('![](path)')`；成功后 `focusRequest++`（居中）

- [ ] **Step 1: 写失败测试**：有父 → 新结点文本 `![](attachments/a.png)`、parent 正确、`selectedId` 指向新结点；无父 → 新增一个 shell 块的根、选中；两者 `focusRequest` 递增。
- [ ] **Step 2: 跑测试确认失败** `npx vitest run client/src/store.image.test.ts` → FAIL
- [ ] **Step 3: 实现**（`addImageNode` 参考 `addBlankChild` + `addRoot`；插入后 `getNode(pr, `${blockIndex}:${lineIndex}`)` 选中）
- [ ] **Step 4: 跑测试确认通过 + 全量** `npx vitest run`
- [ ] **Step 5: Commit** `feat(图片结点): uploadAttachment + store.addImageNode（有选中→子结点，无选中→新根）`

### Task 5: Canvas 粘贴

**Files:**
- Modify: `client/src/components/Canvas.tsx`
- Test: `client/src/components/canvas-paste.test.tsx`（jsdom）

**Interfaces:**
- Consumes: Task 4 的 `api.uploadAttachment` / `addImageNode`。

- [ ] **Step 1: 写失败测试**（`fireEvent.paste(viewport, { clipboardData })`，clipboardData 手搭：`items` 含 `{ type: 'image/png', getAsFile: () => new File([bytes], 'shot.png', { type: 'image/png' }) }`；FileReader 用 jsdom 原生）
  - 选中一张卡时粘贴图片 → 发出 `POST /api/attachment`（body.mime==='image/png'）→ 卡片下出现子结点 `![](attachments/…)`。
  - 无选中粘贴 → 文件末尾新增根结点块。
  - 焦点在 textarea（编辑器）时粘贴 → **不**发上传请求。
  - 剪贴板无图片项 → 不拦截（无请求、无插入）。
- [ ] **Step 2: 跑测试确认失败** `npx vitest run client/src/components/canvas-paste.test.tsx` → FAIL
- [ ] **Step 3: 实现**：viewport 上 `onPaste`；`if (target.closest('input, textarea, [contenteditable="true"]')) return`；找第一个 `type.startsWith('image/')` item → `getAsFile()` → FileReader → dataURL 去前缀 → `api.uploadAttachment` → 成功 `addImageNode(path, selectedId)`；失败 `set({ error: 'attachment:' + (err ?? 'failed') })`。
- [ ] **Step 4: 跑测试确认通过 + 全量** `npx vitest run`
- [ ] **Step 5: Commit** `feat(图片结点): 画布粘贴截图 → 上传 → 插入结点`

### Task 6: 文档与全量验证

**Files:**
- Modify: `CLAUDE.md`（行内标记表加 `〔文在上〕`；架构段补 `/api/attachment` 一句）、`docs/roadmap-未实现功能.md`（已实现条目）

- [ ] **Step 1:** 更新文档（标记表新增一行；roadmap 加图片结点条目，注明非目标：拖拽导入/放大预览/孤儿清理）。
- [ ] **Step 2: 全量验证**

  Run: `npm test && npm run typecheck && npm run build`
  Expected: 全绿；tsc 干净；build 成功

- [ ] **Step 3: Commit** `docs(图片结点): CLAUDE.md 标记表与 roadmap`

## 手动验收（自测清单）

- 起 `npm run dev` → 截图 → 画布 Ctrl+V → 卡片出现图片；拖动右下角改尺寸并刷新后保持
- 双击图片卡输入说明 → 说明显示在图下；加 `〔文在上〕` 后显示在图上
- 选中图片卡 → 粘贴第二张图 → 成为子结点
- 图片卡上跑一次 AI 解释（向下分叉），确认候选正常插入
