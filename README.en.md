# MindCanvas

**English** | [简体中文](README.md)

[![CI][ci-badge]][ci]
[![License][license-badge]][license]
[![Node][node-badge]][node]

> **Turn tree-shaped Markdown notes into a draggable, collapsible card canvas — and think through problems with an optional AI copilot.**

MindCanvas is a **local-first** thinking workbench: tree-shaped `.md` notes in your vault are rendered as cards and edges. Your data always stays plain Markdown — no database, no proprietary format, no account, no cloud dependency. Optionally, it can invoke your local `claude` CLI so AI can participate as **candidates** that you accept or reject.

![MindCanvas screenshot](docs/assets/screenshot.png)

## Table of Contents

- [Why MindCanvas](#why-mindcanvas)
- [Features](#features)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [Usage Guide](#usage-guide)
- [Data Format (Markdown Conventions)](#data-format-markdown-conventions)
- [How AI Works (Advanced)](#how-ai-works-advanced)
- [Architecture and Repository Layout](#architecture-and-repository-layout)
- [FAQ](#faq)
- [Development and Testing](#development-and-testing)
- [License](#license)

## Why MindCanvas

- **Your data is plain `.md`**: one line of text is a card; a ```` ```shell ```` code block is a tree. Open it in any editor, diff it, version it, sync it with any drive.
- **See the whole picture, and interact with it**: long problem trees? Collapse, switch direction, grow lateral branches, collapse one side at a time, magnify (up to 5×), drag whole trees, drag-resize cards.
- **AI is a copilot, not the driver**: AI can only produce **candidates** prefixed with `❓`; you accept or reject them one by one. Everything AI produces is written back to `.md`.
- **Keep the good thinking**: select a subtree and let AI draft it as a case study appended to your case library.
- **Local only**: the server only listens on `127.0.0.1`; manual thinking works fully offline. Only AI features need the local `claude` CLI.

## Features

| Area | What it does |
|---|---|
| 🗂 **Plain Markdown storage** | Any shell tree block in vault `.md` files → a card tree; all edits are written directly back to `.md`; untouched lines stay byte-identical |
| 🎨 **Card tree canvas** | Automatic layout (parent-centered / leaf-first / lateral mind map), collapse and per-side collapse, drag-pan & zoom, reset layout |
| ✏️ **Card editing** | Double-click to edit, GFM Markdown (bold / italic / underline / links / inline code), continuation lines, arrow line breaks, alignment / colors / markers |
| 🌿 **Lateral branches & convergence** | Use the `＋` buttons on a card's left/right edges to grow lateral branches; merge sibling cards into a new card on the next level |
| 🔗 **Edges** | Fork labels, group fork labels, five fork colors, double-click an edge to edit, upward fork `^` (insert an explanatory node in the middle of an edge) |
| 🔍 **Magnifier** | Toggle it in the top bar, then hover the canvas for a circular 2×–5× local magnifier; stays inside the window at screen edges |
| 🖼 **Image nodes** | Paste screenshots on the canvas or in the editor → saved to `vault/attachments/`; images are never stretched beyond their native 1:1 pixels; captions can sit above or below |
| 🤖 **AI candidates (optional)** | Continue reasoning, critique (saved as card annotations), AI explain (downward/upward fork), turn long text into a tree, archive as a CASE |
| ⌨️ **Keyboard first** | Tab / Enter / Shift+Tab / ↑↓ / Esc / Ctrl+Z; while editing: Ctrl+B / I / U |

## Quick Start

### 1. Prerequisites

- [Node.js](https://nodejs.org/) ≥ 20
- Any directory of `.md` files to use as your **vault** (a normal folder, or a synced folder such as iCloud or Dropbox)
- Optional: AI features require the [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) installed and logged in (the `claude` command works in your terminal)

### 2. Clone and install

```bash
git clone https://github.com/1vanll/mind-canvas.git
cd mind-canvas
npm install
```

### 3. Configure

```bash
cp config.example.json config.json     # Windows: copy config.example.json config.json
```

Then edit `config.json` — at minimum, point `vaultRoot` at your vault:

```json
{
  "vaultRoot": "/path/to/your/vault",
  "workspaceDir": "MindCanvas/workspace"
}
```

> On Windows you can paste paths with single backslashes, e.g. `"C:\path\to\your\vault"` (standard JSON double backslashes also work). `config.json` is already in `.gitignore` and will not be committed.

### 4. Run

```bash
npm run dev
# opens http://localhost:5173 in your default browser automatically
```

Production mode (a single process serves both the frontend and API):

```bash
npm run build
npm start
# opens http://127.0.0.1:5170 in your default browser automatically
```

### 5. (Optional) Enable AI features

AI features rely on your local `claude` CLI plus 4 context files and 1 case library in the vault (**all paths are configurable in `config.json`**):

| Config key | Default | Description |
|---|---|---|
| `aiContextFiles` | `["context/methodology-1.md", "context/methodology-2.md", "context/style-1.md", "context/style-2.md"]` | 4 vault-relative paths; the first 2 form the "methodology" layer, the last 2 form the "style" layer of the prompt |
| `aiCasesFile` | `"context/cases.md"` | Case library: archive entries are appended here; the last entry is used as the style example |

- All 5 files are required for `reason` / `check` / `archive` (missing files produce an `internal` error). **AI explain (`explain-*`) does not use these files** and works out of the box.
- Put your files elsewhere? Override `aiContextFiles` in `config.json`, for example:

```json
{
  "vaultRoot": "/path/to/your/vault",
  "aiContextFiles": ["notes/method-a.md", "notes/method-b.md", "notes/style-a.md", "notes/style-b.md"],
  "aiCasesFile": "notes/cases.md"
}
```

- If the `claude` CLI is unavailable or not logged in, AI buttons show a degraded notice and **manual thinking is completely unaffected**.

## Configuration

`config.json` (project root, gitignored):

| Field | Required | Default | Description |
|---|---|---|---|
| `vaultRoot` | ✅ | — | Absolute path of the vault root; all file reads/writes are confined to this directory |
| `workspaceDir` | — | `MindCanvas/workspace` | Sidebar scope and default directory for "＋ New" (a **relative** subdirectory inside the vault; cannot start with `/`, a drive letter, or contain `..`) |
| `aiTimeoutSec` | — | `600` | Timeout for a single AI call (seconds) |
| `claudeModel` | — | `""` | Model name passed to the `claude` CLI (empty = default) |
| `explainSearch` | — | `false` | Whether AI explain (`explain-*`) may use WebSearch |
| `aiContextFiles` | — | see table above | 4 vault-relative paths: methodology, methodology, style, style |
| `aiCasesFile` | — | see table above | Vault-relative path of the case library |

Relative paths may use `/` or `\` (they are normalized to `/`).

## Usage Guide

### Canvas and views

- **Sidebar**: lists `.md` files under `workspaceDir`; supports directory collapse, filename search, and right-click rename. The last opened file and the last selected card are restored automatically.
- **Top bar**: direction (↓ top-down / → left-right), layout (parent-centered / leaf-first), canvas ⇄ Markdown view switch, magnifier and its zoom factor, candidates panel, prompt history, ★todo jump, archive, new file, undo (up to 5 steps), save.
- **Pan & zoom**: drag empty space to pan; mouse wheel pans vertically; `Ctrl/⌘ + wheel` zooms around the **center of the viewport** (10%–250%); dragging on a card moves only that card's tree; "Reset layout" (bottom-right) restores automatic layout and sizes.
- **Magnifier**: enable "🔍 Magnifier" in the top bar; hovering the canvas shows a circular lens following the pointer (choose 2× / 3× / 4× / 5×). The crosshair marks the exact sampled point; the lens hides when you leave the canvas or toggle it off.
- **Multi-select**: `Ctrl/⌘/Shift + click` cards to add/remove from selection → right-click any selected card → delete the selected nodes; click empty canvas to clear the selection.

### Editing cards

- **Double-click a card** to edit; **`Enter` saves**, `Shift+Enter` inserts a line break, `Esc` cancels; double-clicking again or clicking empty canvas also saves and exits.
- Card text supports **GFM Markdown**: `**bold**`, `*italic*`, `***bold italic***`, `<u>underline</u>`, `[links](url)`, `` `inline code` ``, etc. `Ctrl/⌘+B` bold, `Ctrl/⌘+I` italic, `Ctrl/⌘+U` underline on the selection (press again to remove).
- Extra lines become **continuation lines** of the card (first line = main card, the rest = continuation lines), rendered with the same style. Arrows are displayed with the same line-break convention: `→ B` starts a new display line, `↓ X` splits into `↓` and `X`; your manual line breaks are never merged.
- Hovering a card reveals tools: alignment (left/center/right), red/blue border, ★todo, ✓controllable, toggle lateral side, caption position (image cards only), delete subtree. Drag the bottom-right corner to resize; image cards resize proportionally and are capped at the image's native 1:1 pixels.
- **Image nodes**: paste a screenshot on the canvas (with a selected card it becomes a child node; otherwise a new tree) → uploaded to `vault/attachments/` and inserted as `![](attachments/xxx.png)`; you can also paste an image directly inside the editor (inserts the reference at the caret). Card height follows the image aspect ratio automatically; `⇅` switches the caption above/below the image.
- **Collapse**: cards with children show `▾` at bottom-left (collapse the whole subtree, showing `▸ N collapsed`). When lateral and downward branches coexist, the small buttons under the left/right `＋` collapse one side (showing a count when collapsed), and `▾˅` at the bottom collapses the downward branch separately.

### Restructuring the tree (right-click a card → "↕ Adjust position…")

- **Reorder siblings**: pick a sibling and place the card to its left or right.
- **Move up a level**: place it next to one of the upper-level nodes, or append it as a new root at the end of the block.
- **Move to…**: pick any node in the current tree (yourself and your subtree are excluded), then choose: expand left / expand right (become a lateral child of the target), below (become the target's last downward child), left of / right of the target (become a sibling).
- **Add a level**: collect all current siblings as children of this card.
- The context menu also offers **⤴ Split into a new tree**, **⇄ Merge into another tree…**, and **🗑 Delete entire subtree**.
- Moving carries the whole subtree and its continuation lines; tree glyphs (`├─` / `└─`) are normalized automatically. Node numbers `L0`, `L1-a`, `L2-a`… appear at the bottom of cards (single root `L0`, multiple roots `L0-a/b`).

### Lateral branches and convergence

- Every card has `＋` buttons on its left and right edges: clicking one adds a **lateral child** on that side — same row as the parent, hugging its left/right edge (writes ` 〔左侧〕` / ` 〔右侧〕` at the end of the line). Descendants of a lateral child grow downward (mind-map style). In LR layout, left = above, right = below.
- The `↔` toolbar button cycles an existing node's side: below → left → right.
- **Convergence node**: multiple sibling cards under the same parent can converge into one new card on the next level — click `汇` next to the bottom `+` button to enter selection mode, pick 2 or more sibling cards, and generate. Source cards get ` 〔#id〕`, the convergence card gets ` 〔汇聚 #id…〕`; it renders as multiple incoming edges and is centered between its sources.

### Edges, labels, and forks

- **Double-click an edge** (or its label / group label): set, edit, or delete that edge's fork label. The dialog can switch to a **group fork label** shared by all forks on that level of the parent (`〔下分叉名:…〕` / `〔左分叉名:…〕` / `〔右分叉名:…〕`; mutually exclusive with per-edge `↓` labels, drawn between the fork lines).
- The same dialog can set a **fork color** for all outgoing edges of the source node (default / red / orange / green / blue / purple → ` 〔分叉蓝〕` etc.).
- **AI explain · upward fork**: hovering a parent card shows a `^` badge on each outgoing edge; click it to insert an AI-generated intermediate node between parent and child (unique, marked `✦`; the `↻` badge regenerates it).
- **AI explain · downward fork**: the `⌄` button at the bottom of a card asks AI to expand the card into candidate children.

### New files and "continue thinking"

- **New file**: top bar "＋ New" → enter a filename → start by typing a root node. An empty document (no shell block) prompts for a root node and creates the tree block for you.
- **Continue thinking**: hover a card and click `★` to mark it `★待续`; the top bar "★待续 N" button cycles through marked cards.
- **Markdown view** ("画布 ⇄ Markdown"): edit the whole file; saves on blur. Select any text and right-click to let AI distill it into "another tree" appended at the end of the file (original text untouched; a draft dialog appears first).

### Keyboard shortcuts

| Key | Action |
|---|---|
| `Tab` | New child card under the selected card |
| `Enter` | New sibling card (or save while editing) |
| `Shift+Tab` | Select parent card |
| `↑` / `↓` | Move selection between siblings |
| `Esc` | Cancel adding a new card |
| `Ctrl/⌘ + Z` | Undo the last edit (up to 5 steps; ignored while editing text) |

## Data Format (Markdown Conventions)

At its heart, MindCanvas is just ```` ```shell ```` code blocks inside `.md` files:

````markdown
```shell
「如何用最短路径学会一项新技能？」
↓ 第一步
├─ 先定义「学会」
│  ├─ 能独立完成一个真实的小项目 ✓可控
│  └─ 能向别人讲清楚关键概念
↓ 第二步
└─ 边做边学
   ├─ 每天 30 分钟专注练习 ★待续
   │  └─ 记录卡住的地方，第二天先攻克它
   └─ 每周做一个小作品，拿真实反馈
```
````

- `├─` / `└─` glyph lines are nodes (one line = one card); hierarchy is determined by leading indentation. A bare text line not under any glyph is a new root (a block can contain a forest).
- An independent `↓ text` line is the fork label for the next edge.
- Indented plain lines, or lines starting with `→ ↩ ❓ * （ (` are **continuation lines** of the previous card. An indented `⚠ ` line is a card **annotation** (AI critique result) and does not enter the tree structure.
- A file may contain several `shell` blocks; each block is rendered as an independent tree. Ordinary Markdown outside the blocks is ignored.

**The only state written to `.md` (inline markers):**

| Marker | Meaning |
|---|---|
| Leading `❓ ` | AI candidate (pending); removed upon acceptance |
| Trailing ` ✦` | Line originated from AI (adoption trace) |
| Trailing ` ✓可控` | Controllable step (leaf) — green glow |
| Trailing ` ★待续` | Interruption marker: not finished thinking here; used by "continue thinking" |
| Trailing ` 🔴` / ` 🔵` | Red / blue card border (toggle in hover toolbar) |
| Trailing ` 〔居中〕` / ` 〔右对齐〕` | Card text alignment (default left, no marker) |
| Trailing ` 〔左侧〕` / ` 〔右侧〕` | Lateral child: same row as parent, hugging its left/right edge; no marker = child below |
| Trailing ` 〔分叉红/橙/绿/蓝/紫〕` | Color of this node's outgoing edges (this node only; children's forks keep the default color) |
| Trailing ` 〔文在上〕` | Image node: caption above the image (default below) |
| Trailing ` 〔#id〕` / ` 〔汇聚 #id…〕` | Convergence: source cards carry ` 〔#id〕`, convergence cards carry the source list ` 〔汇聚 #id…〕` |
| Indented `⚠ ` | Card annotation (AI critique result); view/edit/delete via the 💬 bubble, multiple allowed |
| Independent `↓ <text>` | Fork label (等价转换 / 分类讨论 / 剪枝 / 展开 / 进一步, or custom text) |
| Trailing on parent `〔下分叉名:text〕` / `〔左分叉名:text〕` / `〔右分叉名:text〕` | Group fork name shared by all downward / left / right forks of a node, drawn between fork lines |

**Lossless**: unmodified lines are written back byte-for-byte (blank lines, leading spaces, bare `│`, etc. are preserved). Saves verify the file's hash first: if the file was modified by another editor, sync drive, or another machine, the write is blocked and you are asked to reopen the file. Files mixing CRLF and LF are also refused to protect the original text — unify the line endings first.

**Security boundary**: the server listens on `127.0.0.1` only and validates that `Host`/`Origin` are local, so it is **designed for local use — do not expose it to the public internet**. The file API only reads/writes `.md` inside `vaultRoot`; the attachment API only accepts png / jpeg / gif / webp under `attachments/` (with magic-byte checks and a 10 MB limit).

## How AI Works (Advanced)

> AI is optional. Without the `claude` CLI or the context files, the canvas and all manual features work as usual.

### Candidate mechanism

- "Continue reasoning" only produces candidate lines prefixed with `❓`, shown in the tree for you to **✓ accept** (remove `❓`, append `✦`) or **✕ reject** (delete).
- "Check" results do not create cards; they become `⚠` **annotations** on the card (💬 bubble for view/edit/delete). Annotations are sent as a separate paragraph on the next "Continue reasoning"; they are **not** included on the next "Check" (so old opinions do not contaminate a fresh check).
- Output is streamed; the thinking process is collapsed into a status button in the top-right corner and never blocks the canvas.
- Trees are context-isolated: the AI sees only **the tree containing the target card** (the whole shell block), never other trees in the same file.

<details>
<summary><b>Click to expand: the four-layer prompt and the action instructions</b></summary>

**Four-layer prompt** (`buildPrompt` in `server/ai.ts`):

| Layer | Content |
|---|---|
| Expression rule | Clear Chinese, no jargon stacking, minimal math symbols (fixed opening) |
| 【Layer 1: Methodology】 | Full text of `aiContextFiles[0]` + `aiContextFiles[1]` (default `context/methodology-1.md` + `context/methodology-2.md`) |
| 【Layer 2: Style】 | Full text of `aiContextFiles[2]` + `aiContextFiles[3]` (default `context/style-1.md` + `context/style-2.md`) |
| 【Layer 3: Current tree】 | **All lines** of the target card's shell block (siblings and continuation lines included; excludes other trees, markdown outside blocks, and `⚠` annotation lines) |
| 【Target card】 | Main line text of the target card only (leading `❓ ` stripped) |
| 【Layer 4: Task instruction】 | Varies by action (reason / check / archive / structure) |

"Continue reasoning" additionally appends [Target card annotations] (this card's own `⚠` annotations only) and [User's targeted question] (if provided).

**The four actions** (`INSTRUCTIONS` in `server/ai.ts`; keep this section in sync when changing them):

- **reason**: continue reasoning downward from the target card, producing 2–5 candidates (each a different direction), one plain line per candidate; output only the `<CANDIDATES>` marker section.
- **check**: critique the step — methodology-based review of reasoning / classification / premises + counterexample thinking (what evidence would we observe if this step were wrong?) + hidden assumptions and falsification conditions; output only the `<CHECK>` marker section.
- **archive**: rewrite the given subtree as a case-library entry (`### #案例N：title` + `shell` block + `↓`/`→` reasoning chain); output only the `<CASE>` marker section. Numbering is auto-corrected by the program.
- **structure**: turn a chunk of non-standard text into a problem tree (depth ≤ 4, width ≤ 8, no invented facts); output only the `<TREE>` JSON marker section.

**AI explain (`explain-down` / `explain-up`)** does not read the 4 context files: it embeds the method notes and only sends the current tree and target. `explainSearch: true` enables WebSearch. If `aiCasesFile` is configured, archiving uses the last case entry as a style example.

</details>

## Architecture and Repository Layout

Stack: **React 18 + Vite + TypeScript + zustand + @dagrejs/dagre** (frontend), **Express 5** (server), **vitest** (tests).

```
client/     Frontend: canvas, cards, edges, parser, layout, Markdown rendering
  src/lib/      tree.ts (parser), layout.ts (auto layout), lineOps.ts (immutable line editing)
  src/components/ Canvas.tsx, Card.tsx, Edges.tsx, ...
server/     Server: file API (hash-based conflict protection), AI proxy (claude CLI), attachments API
docs/       Documentation: rendering logic, design specs, implementation plans, roadmap
scripts/    e2e.ts (acceptance script against a real server + real vault)
```

Core invariant: **`.md` lines are the single source of truth** — `lines[]` is parsed into a derived view by `parseMd()`; every edit is an immutable operation on lines; writes go through `serializeMd()` back to disk. More docs:

- [`docs/渲染逻辑.md`](docs/渲染逻辑.md): the full rendering pipeline from Markdown lines to canvas pixels (content node logic layer + style layer; must be updated with rendering changes)
- [`docs/superpowers/specs/`](docs/superpowers/specs/): design decisions and parser decision tables
- [`docs/superpowers/plans/`](docs/superpowers/plans/): implementation plans
- [`docs/roadmap-未实现功能.md`](docs/roadmap-未实现功能.md): roadmap and priorities

## FAQ

**Q: Startup fails with "config.json not found" or "vaultRoot does not exist"?**
Copy `config.example.json` to `config.json` and set `vaultRoot` to an existing directory (single backslashes work fine on Windows, e.g. `C:\path\to\your\vault`).

**Q: AI buttons do nothing / show "AI unavailable"?**
Make sure the `claude` CLI is installed, logged in, and runnable from a terminal. When AI fails, no files are modified and manual features keep working.

**Q: AI returns an `internal` error while the `claude` CLI works?**
Usually the 4 `aiContextFiles` or `aiCasesFile` are missing. Check the paths in `config.json` (or create the 5 files at the default paths). `explain-*` does not need them.

**Q: Save says "file modified externally"?**
The file hash no longer matches what was opened (changed by another editor, sync drive, or another machine). Copy your changes, click "Reopen file" to load the latest version, and merge.

**Q: Save says "file mixes CRLF and LF"?**
MindCanvas does not normalize line endings to keep bytes intact. Unify the file's line endings (CRLF or LF) first.

**Q: An image node shows "Image missing"?**
Check that the `.md` path points to an existing image under `vault/attachments/`; supported formats are png / jpeg / gif / webp.

**Q: I messed up card positions/sizes — how to reset?**
Card positions, manual sizes, collapse state, and zoom are view-only state kept in browser localStorage, never written to `.md`. Click "Reset layout" at the bottom-right to restore automatic layout.

**Q: How do I back up / migrate my data?**
All your data is the `.md` files and the `attachments/` directory in your vault — copy them.

**Q: Can I access it from my phone or the public internet?**
No, and not recommended: the server only listens on `127.0.0.1` and validates local `Host`/`Origin`.

## Development and Testing

```bash
npm run dev          # API (5170) + Vite frontend (5173, /api proxied to 5170)
npm test             # all vitest unit / component / server tests
npm run typecheck    # tsc --noEmit
npm run build        # type-check + build frontend into dist/
npm start            # production mode (127.0.0.1:5170 serves dist)
npx tsx scripts/e2e.ts   # real-environment acceptance (needs a running server; calls the real claude CLI)
```

- CI (GitHub Actions) runs `typecheck`, `test`, and `build` on Node 20 / 22.
- `scripts/e2e.ts` creates its temporary target file under the vault's `workspaceDir` from the repo fixture and deletes it afterwards — no personal notes required.
- Tests live next to source (`*.test.ts(x)`); server tests are in `server/tests/`.
- Issues and PRs are welcome; please make sure `npm test` and `npm run typecheck` pass, and update [`docs/渲染逻辑.md`](docs/渲染逻辑.md) when changing rendering behavior.

## License

[MIT](LICENSE) © 1vanll

[ci-badge]: https://github.com/1vanll/mind-canvas/actions/workflows/ci.yml/badge.svg
[ci]: https://github.com/1vanll/mind-canvas/actions/workflows/ci.yml
[license-badge]: https://img.shields.io/badge/license-MIT-blue.svg
[license]: LICENSE
[node-badge]: https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg
[node]: https://nodejs.org/
