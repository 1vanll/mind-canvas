# MindCanvas

方法论的思考工作台：画布卡片树 + AI 候选参与 + 纯 Markdown 数据 + CASE 归档。

## 它是什么

- **思考容器**：vault 里的树形 .md（```shell 块内的 ├─/└─ 树）渲染成卡片画布；一行=一张卡片，连线自动布局，可折叠/换向/缩放。
- **AI 参与**：卡片旁「+」→ ✚进一步推理 / 🔍检验（Step4 审查+反证法）。AI 的 context 固定四层：方法论+认知框架（方法论）、用户 输出标准+体例模板（体例）、全树、动作指令。AI 产出只能以**候选**（❓）进入，逐条采纳/不采纳——人持最终决定权。
- **沉淀**：⭐ 选中子树 → AI 起草案例（可改）→ 追加进 `context/cases.md`，编号自动纠偏递增。

## 启动（Windows / macOS 相同）

```bash
cd MindCanvas
npm install
copy config.example.json config.json   # macOS: cp
#   编辑 config.json 的 vaultRoot 指向你的 vault：
#   Windows: "C:\\path\\to\\your\\vault"
#   macOS:   "/path/to/your/vault"
npm run dev
# 浏览器打开 http://localhost:5173
```

依赖：Node ≥ 20；AI 功能需本机已安装并登录 **claude CLI**（未登录时 AI 按钮降级提示，手动思考不受影响）。

## 数据约定（写进 .md 的唯一状态，勿手工破坏）

| 标记 | 含义 |
|---|---|
| 行首 `❓ ` | AI 候选（待定）；采纳后消除 |
| 行尾 ` ✦` | 该行源自 AI（采纳留痕） |
| 行尾 ` ✓可控` | 可控环节（叶子），画布绿光 |
| 行首 `⚠ ` | 检验注记（AI 审查被采纳后插入） |
| 独立行 `↓ <文本>` | 边标签（分叉类型：等价转换/分类讨论/剪枝） |

## 反目标（改代码前先读）

1. **数据永不脱离 markdown**——不引入数据库/私有格式/前端状态为唯一事实。
2. **AI 未经候选机制不得改树**。
3. **不引入第二份结构状态**（手动画线、手动坐标）。
4. **不做通用笔记管理**（其他编辑器 的职责）。

写入保护：保存前校验文件哈希，外部已改（同步盘/其他编辑器/另一台机）→ 阻止写入并提示重载。

## 开发

```bash
npm test        # vitest 全部单元/组件测试
npm run build   # 构建前端到 dist/（server 可直接托管）
npm start       # 生产模式（5170 端口托管 dist）
```

架构与决策见 `docs/superpowers/specs/`；实施计划见 `docs/superpowers/plans/`。

## 二期候选（明确不做进 v1）

对账回路（预测台账）、卡片拖动微调（.layout.json sidecar）、移动端。
