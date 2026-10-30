# 审查修复进度

对应报告：`docs/code-review-2026-10-30.md`

## 已完成

### P0 Critical
- Markdown 视图改为实时写入 store，输入即 dirty；选区改用 textarea.selectionStart/End。
- 打开/切换文件前自动保存 dirty；保存失败或正在保存时阻止切换；openFile 增加 load token。
- 移动/分离/合并/吸收改为原样搬运子树行，保留注释、空行、裸 `│`、NBSP。
- 子树行集合递归包含 edgeLabelLine；删除子树会删后代边标签；移除 labelLineOf 邻接猜测。
- 根结点输出校验：空、缩进、`#`、`↓`、树符、箭头、列表符、代码围栏一律拒绝。
- `insertAt === start` 只在“紧邻前一个兄弟的右边”时 no-op；深层末子右移已修复。
- 本机 Host/Origin 校验；claude CLI 加 `--tools=`、`--strict-mcp-config`、`--disable-slash-commands`、`--no-session-persistence`、`--setting-sources user`，cwd 到临时目录。

### P1 已部分完成
- 拒绝候选删除整棵候选子树；insertChild 保持输入 lines 不可变。
- 归档门禁改看 node.flags.pending；subtreeMarkdown 含边标签。
- 块注释不再重置 lastNode（注释后的续行仍属上一卡）。
- 服务端：原子写入（临时文件+rename）、按路径互斥、new 用 wx、rename 双路径锁、archive 原子追加并要求 baseHash。
- 服务端：realpath 校验 junction/symlink；拒绝 `:`/设备名/结尾点空格；扩展名大小写统一。
- 服务端：stdout 用流式 TextDecoder；配置类型/存在性/超时/workspace/UNC 校验；错误状态映射；新文件标题换行防注入；归档只改行首标题并校验标题。
- 客户端：Esc 真正取消、提交幂等；IME 回车防护；点击画布/卡片显式 focus 并 blur 编辑器；addRoot 后 focusCanvas。
- 客户端：拖树除以 zoom；折叠节点在 applyLines 时按文本重定位；addRoot 递增 docVersion；切文件清 pendingRoot；归档错误 banner 提到 modal 之上，成功清错误。
- 服务端 Host/Origin 与 CLI 隔离已有测试。

### P1 第二批完成
- 服务端：原子写、按路径锁、realpath、扩展名大小写、状态码、配置校验、归档标题校验、标题防注入、输入上限/深度上限、CLI 缺失预检、流式 UTF-8、AI 并发上限与断连 kill、case-only rename。
- 客户端：编辑器 Esc/IME、焦点恢复、拖拽缩放、折叠重定位、归档错误可见、AI 请求 id、重复文本定位、插入行号选中、编辑后保留选中、切文件视图态就绪后再居中、重命名迁移 cardSizes/blockOffsets、错误边界、SVG marker 唯一 id、右键空白不再清选中、编辑框保留原生右键。
- 数据：围栏状态机、全角缩进深度、headerless roots、分支单位全局归一、续行 `#`/`↓`/`⚠`/树符/围栏/裸│ NBSP 转义、混合 EOL 检测并拒绝保存。
- AI 目标：同块文本按去装饰 key + 最近行匹配；跨块不再 fallback。

## 仍剩余

### Important
- [ ] 卡片手动尺寸仍按可变文本键存储：编辑卡片/根文本后尺寸丢失（重命名迁移已修）。
- [ ] line-index id 作为 React key：AI/编辑导致行号变化时卡片 remount，编辑中的草稿仍可能丢；需要稳定 id 或卸载前提交。
- [ ] check/structure 跨文件结果直接丢弃（reason 已写回原文件）；可按 checkDraft 队列支持。
- [ ] addRoot 根文本解析失败(pendingRoot)无专门测试；切文件已清 pending。
- [ ] autoSizes 不清理陈旧 id。
- [ ] 条件 hook：Move/Merge 弹窗 node 消失时先 return 再 useState。
- [ ] 服务端测试缺口：symlink/ADS、SSE disconnect、AI 并发 429、malformed body/EISDIR、rename case-only。
- [ ] E2E 仍写真实 vault、依赖真实 CLI、失败不清理。
- [ ] 布局 level 模式对环无限递归；O(E·V) 可优化。

### Minor
- [ ] 标记子串在任意位置解析；正文包含 ✦/✓可控/★待续/🔴/🔵/居中 会被改写。
- [ ] 可访问性：dialog role/focus trap、hover-only 按钮、Tab 被画布拦截。
- [ ] 性能：Card 订阅 lines 导致全卡重渲染、countDescendants O(n²)、auto-size 全量重排。
- [ ] 文档漂移：验收文档计数/E2E 行为陈旧；tsconfig 未覆盖 scripts/vite/vitest 配置。
- [ ] 服务端测试临时 vault 未清理；config 的 vaultRoot 端口环境变量等文档未同步。
