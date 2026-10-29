# workspace 路径可配置 设计文档

> 状态：用户已批准（授权自主推进到结束）
> 日期：2026-10-29
> 语言：全程中文（UI、注释、文档）

## 一、意图与背景

workspace（侧栏显示范围 + 新建文件默认目录）目前硬编码为 vault 内的 `MindCanvas/workspace`，分散在两处常量：

- `client/src/lib/workspace.ts:2` — `WORKSPACE_DIR`（侧栏过滤前缀 + 新建弹窗默认目录）
- `server/files.ts:39` — `DEFAULT_NEW_DIR`（裸文件名新建时的兜底目录）

目标：改为 **config.json 可配置**（`workspaceDir`，相对 vault 根），server 启动读取、随 `GET /api/tree` 透给前端。缺省值不变，老配置零迁移。

## 二、已定决策（与用户逐条确认）

| 决策点 | 结论 |
|---|---|
| 配置方式 | config.json 字段，重启生效；config.json 本就多设备各一份，两台机可指向同一 vault 内不同 workspace |
| 透出方式 | 随 `GET /api/tree` 下发 `{files, workspaceDir}`——零新增端点、零新增请求（侧栏本来就要同时用这两个值） |
| 缺省值 | `MindCanvas/workspace`（与现值一致，向后兼容） |
| 合法值 | vault 内**非根子目录**：归一化后非空、不以 `/` 开头、不含 `..` |
| 校验时机 | server 启动早失败（与 vaultRoot 缺失同款处理） |

## 三、改动面

### server

- `config.ts`：`AppConfig` 增加 `workspaceDir`；加载时归一化（`\`→`/`、去首尾空白、去首尾 `/`）并校验；默认值常量 `DEFAULT_WORKSPACE_DIR` 放这里（唯一出处）。
- `files.ts`：删除 `DEFAULT_NEW_DIR`，改用 `config.workspaceDir`；`GET /api/tree` 返回 `{files, workspaceDir}`；裸文件名新建的兜底目录随之生效；目录仍按需 `mkdir -p` 递归创建，不必预先存在。
- `config.example.json`：加 `workspaceDir` 示例。

### client

- `store.ts`：新增状态 `workspaceDir`（初值 = 默认常量）；`loadFiles()` 把响应中的 `workspaceDir` 写入。**响应缺字段时保持默认**——现有测试的 mock 无感通过。
- `FileSidebar.tsx`：过滤前缀 `PREFIX` 改从 `store.workspaceDir` 派生，不再 import 常量。
- `NewFileDialog.tsx`：默认目录改从 store 读。
- `lib/workspace.ts`：常量保留，降级为「server 未返回时」的兜底默认值。

### 兼容性

- localStorage 无需迁移：`lastFile` 存完整路径，workspace 更换后侧栏只是不再标「上次」，不崩；卡片尺寸/树偏移按完整路径键控，天然隔离。
- e2e 脚本只读 `tree.files`，响应加字段不破坏。

## 四、测试

- server：配置加载（缺省默认 / 非法值早失败 / 反斜杠与首尾斜杠归一化）；`/api/tree` 带出 workspaceDir；裸文件名新建落到配置目录。
- client：`loadFiles` 写入 workspaceDir（含缺字段兜底）；侧栏按配置前缀过滤。
- 全量：`npm test` + `npm run typecheck`。

## 五、非目标

- UI 运行时切换 / 多 workspace 管理。
- workspace 指向 vault 根（侧栏「隐式根 + 去前缀」逻辑假定子目录前缀，且会混入 `context/`、`context/` 等非树文档）。
- 存量文件迁移（换 workspace 后旧目录文件仍在 vault 中，只是不再显示于侧栏）。
