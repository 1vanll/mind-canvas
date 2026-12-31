# MindCanvas

**English** | [简体中文](README.md)

[![CI][ci-badge]][ci]
[![License][license-badge]][license]
[![Node][node-badge]][node]

> **Visualize your thinking process, rendered directly from Markdown.**

MindCanvas is a **local-first** thinking-visualization workbench: your thinking process lives in Markdown — one line per card, indentation for hierarchy, fork labels like `↓ 分类讨论`, and markers such as `✓可控`, `★待续`, `❓候选` and `⚠` annotations — and it renders them into a collapsible, zoomable, draggable card tree.

**Not a diagramming tool — it renders the process of thinking itself.** Instead of drawing boxes and lines by hand as in draw.io, MindCanvas renders your thinking text: edit the `.md` and the diagram changes, layout reflows automatically, and every reasoning step carries its meaning. When you want a second opinion, your local `claude` CLI can join as a copilot that only proposes `❓` candidates or `⚠` annotations for you to accept or reject. Your data stays plain Markdown — no database, no proprietary format, no account, no cloud dependency.

**Core features**

- **Mind-map drawing rendered from Markdown**: your thinking lives in `.md` — one line per card, indentation for hierarchy, a `shell` code block is a tree — and renders as a collapsible, zoomable card tree; edit the text and the diagram follows, with automatic layout and lossless write-back — diffable and sync-friendly.
- **AI assistance at every step of thinking** (optional): continue reasoning into `❓` candidates, critique into `⚠` annotations, unfold a layer or fill in a missing link, distil selected text into a tree, archive a CASE — AI only proposes candidates and annotations; you decide.
- **Fluid diagramming, so you focus on thinking instead of drawing**: automatic layout and tree operations (collapse, lateral branches, convergence), keyboard shortcuts (`Tab` / `Enter` / `Shift+Tab` / `Ctrl+Z`), drag-pan, zoom and magnifier (2×–5×), pasted image nodes, `★待续` jump — no manual line drawing or aligning.

![MindCanvas demo: tree rendering, creating a child node, collapse/expand, Canvas ⇄ Markdown switch](docs/assets/hero-demo.gif)

*Plays once; click the image or [↻ replay](docs/assets/hero-demo.gif) to watch again.*

## Table of Contents

- [Use Cases](#use-cases)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [Usage Guide](#usage-guide)
- [Architecture and Repository Layout](#architecture-and-repository-layout)
- [FAQ](#faq)
- [Development and Testing](#development-and-testing)
- [License](#license)

## Use Cases

### 1) Complex thinking: kick-off and carry-through

Start from the core question, press `Tab` to grow a branch and pick its fork type; when stuck, let AI continue reasoning into `❓` candidates and accept or reject each one.

![Complex thinking: kick-off and carry-through](docs/assets/scene-complex.gif)

*Plays once; click the image or [↻ replay](docs/assets/scene-complex.gif) to watch again.*

### 2) Learning a knowledge concept

Break "why" into steps on the tree; wherever a step skips ahead, hover the parent and click `^` on the edge so AI fills in the missing link, until every step can be derived from the layer above.

![Learning a knowledge concept](docs/assets/scene-learn.gif)

*Plays once; click the image or [↻ replay](docs/assets/scene-learn.gif) to watch again.*

## Quick Start

### 1. Prerequisites

- [Node.js](https://nodejs.org/) ≥ 20
- Any directory of `.md` files to use as your **working directory** (a normal folder, or a synced folder such as iCloud or Dropbox)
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

Then edit `config.json` — at minimum, point `vaultRoot` at your working directory:

```json
{
  "vaultRoot": "/path/to/your/notes",
  "workspaceDir": "MindCanvas/workspace"
}
```

> On Windows you can paste paths with single backslashes, e.g. `"C:\path\to\your\notes"` (standard JSON double backslashes also work). `config.json` is already in `.gitignore` and will not be committed.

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

AI features rely on your local `claude` CLI plus 4 context files and 1 case library in the working directory (**all paths are configurable in `config.json`**):

| Config key | Default | Description |
|---|---|---|
| `aiContextFiles` | `["context/methodology-1.md", "context/methodology-2.md", "context/style-1.md", "context/style-2.md"]` | 4 paths relative to the working directory; the first 2 form the "methodology" layer, the last 2 form the "style" layer of the prompt |
| `aiCasesFile` | `"context/cases.md"` | Case library: archive entries are appended here; the last entry is used as the style example |

- All 5 files are required for `reason` / `check` / `archive` (missing files produce an `internal` error). **AI explain (`explain-*`) does not use these files** and works out of the box.
- Put your files elsewhere? Override `aiContextFiles` in `config.json`, for example:

```json
{
  "vaultRoot": "/path/to/your/notes",
  "aiContextFiles": ["notes/method-a.md", "notes/method-b.md", "notes/style-a.md", "notes/style-b.md"],
  "aiCasesFile": "notes/cases.md"
}
```

- If the `claude` CLI is unavailable or not logged in, AI buttons show a degraded notice and **manual thinking is completely unaffected**.

## Configuration

`config.json` (project root, gitignored):

| Field | Required | Default | Description |
|---|---|---|---|
| `vaultRoot` | ✅ | — | Absolute path of the working directory; all file reads/writes are confined to this directory |
| `workspaceDir` | — | `MindCanvas/workspace` | Sidebar scope and default directory for "＋ New" (a **relative** subdirectory inside the working directory; cannot start with `/`, a drive letter, or contain `..`) |
| `aiTimeoutSec` | — | `600` | Timeout for a single AI call (seconds) |
| `claudeModel` | — | `""` | Model name passed to the `claude` CLI (empty = default) |
| `explainSearch` | — | `false` | Whether AI explain (`explain-*`) may use WebSearch |
| `aiContextFiles` | — | see table above | 4 paths relative to the working directory: methodology, methodology, style, style |
| `aiCasesFile` | — | see table above | Path of the case library relative to the working directory |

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
- **Image nodes**: paste a screenshot on the canvas (with a selected card it becomes a child node; otherwise a new tree) → uploaded to `attachments/` in the working directory and inserted as `![](attachments/xxx.png)`; you can also paste an image directly inside the editor (inserts the reference at the caret). Card height follows the image aspect ratio automatically; `⇅` switches the caption above/below the image.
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

### AI Features

> AI is optional. Without the `claude` CLI or the context files, the canvas and all manual features work as usual.

#### UI at a Glance

**Continue reasoning with AI (animated demo, ~17s, plays once)**: hover a card and click `✦` → "进一步推理" (optionally add a targeted prompt) → streamed thinking → `❓` candidate cards → `✓ 采纳` (the accepted card keeps the `✦` mark).

![AI continue-reasoning demo](docs/assets/ai-demo.gif)

*Stops on the last frame when finished; click the image or [↻ replay](docs/assets/ai-demo.gif) to watch it again.*

**AI menu**: hover a card and click `✦` on its right edge to choose "进一步推理" (continue reasoning) or "检验此卡片" (critique this card).

![AI menu](docs/assets/ai-menu.png)

**AI candidates**: AI reasoning only produces candidate cards marked with `❓` (purple dashed border). Accept or reject each one with `✓ 采纳` / `✕ 不采纳`; the "候选（N）" panel on the right lets you handle all pending candidates in the tree.

![AI candidates](docs/assets/ai-candidates.png)

![AI candidate panel](docs/assets/ai-candidate-panel.png)

**Critique → card annotations**: critique results do not become cards; they are attached to the card as annotations (💬 bubble), which can be viewed, edited, deleted, and multiple are allowed.

![Card annotations](docs/assets/ai-annotation.png)

**AI explain**: the `⌄` button at the bottom of a card asks AI to unfold the layer according to the knowledge's own structure; hover a card and click `^` on an edge to insert an intermediate node between parent and child (upward fork).

![AI explain](docs/assets/ai-explain.png)

#### Candidate mechanism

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
scripts/    e2e.ts (acceptance script against a real server + real working directory)
```

Core invariant: **`.md` lines are the single source of truth** — `lines[]` is parsed into a derived view by `parseMd()`; every edit is an immutable operation on lines; writes go through `serializeMd()` back to disk. More docs:

- [`docs/渲染逻辑.md`](docs/渲染逻辑.md): the full rendering pipeline from Markdown lines to canvas pixels (content node logic layer + style layer; must be updated with rendering changes)
- [`docs/superpowers/specs/`](docs/superpowers/specs/): design decisions and parser decision tables
- [`docs/superpowers/plans/`](docs/superpowers/plans/): implementation plans
- [`docs/roadmap-未实现功能.md`](docs/roadmap-未实现功能.md): roadmap and priorities

## FAQ

**Q: Startup fails with "config.json not found" or "vaultRoot does not exist"?**
Copy `config.example.json` to `config.json` and set `vaultRoot` to an existing directory (single backslashes work fine on Windows, e.g. `C:\path\to\your\notes`).

**Q: AI buttons do nothing / show "AI unavailable"?**
Make sure the `claude` CLI is installed, logged in, and runnable from a terminal. When AI fails, no files are modified and manual features keep working.

**Q: AI returns an `internal` error while the `claude` CLI works?**
Usually the 4 `aiContextFiles` or `aiCasesFile` are missing. Check the paths in `config.json` (or create the 5 files at the default paths). `explain-*` does not need them.

**Q: Save says "file modified externally"?**
The file hash no longer matches what was opened (changed by another editor, sync drive, or another machine). Copy your changes, click "Reopen file" to load the latest version, and merge.

**Q: Save says "file mixes CRLF and LF"?**
MindCanvas does not normalize line endings to keep bytes intact. Unify the file's line endings (CRLF or LF) first.

**Q: An image node shows "Image missing"?**
Check that the `.md` path points to an existing image under `attachments/` in the working directory; supported formats are png / jpeg / gif / webp.

**Q: I messed up card positions/sizes — how to reset?**
Card positions, manual sizes, collapse state, and zoom are view-only state kept in browser localStorage, never written to `.md`. Click "Reset layout" at the bottom-right to restore automatic layout.

**Q: How do I back up / migrate my data?**
All your data is the `.md` files and the `attachments/` directory in your working directory — copy them.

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
- `scripts/e2e.ts` creates its temporary target file under the working directory's `workspaceDir` from the repo fixture and deletes it afterwards — no personal notes required.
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
