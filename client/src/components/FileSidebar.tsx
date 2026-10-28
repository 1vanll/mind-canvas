// 文件侧栏：只显示 workspace 目录；workspace 为根（默认展开），子目录可展开 + 文件名搜索
// 右键文件 → 重命名
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../store'
import { buildFileTree, type DirNode } from '../lib/fileTree'
import { WORKSPACE_DIR } from '../lib/workspace'
import RenameDialog from './RenameDialog'

const PREFIX = `${WORKSPACE_DIR}/`

export default function FileSidebar() {
  const { files, filePath, loadFiles, openFile, lastFile } = useAppStore(useShallow((s) => ({
    files: s.files, filePath: s.filePath, loadFiles: s.loadFiles, openFile: s.openFile, lastFile: s.lastFile,
  })))
  const [query, setQuery] = useState('')
  const [renamePath, setRenamePath] = useState<string | null>(null)

  useEffect(() => { void loadFiles() }, [loadFiles])

  // 只保留 workspace 下的文件，并去掉前缀（workspace 作为隐式根）
  const workspaceFiles = files
    .filter((f) => f.startsWith(PREFIX))
    .map((f) => ({ full: f, rel: f.slice(PREFIX.length) }))

  const tree = buildFileTree(workspaceFiles.map((f) => f.rel))
  const q = query.trim().toLowerCase()
  const matches = q
    ? workspaceFiles.filter((f) => f.rel.toLowerCase().includes(q)).slice(0, 300)
    : []

  return (
    <div className="sidebar">
      <h3>Workspace</h3>
      <input
        className="file-search"
        value={query}
        placeholder="搜索文件名…"
        onChange={(e) => setQuery(e.target.value)}
      />
      {q ? (
        <>
          <div className="search-hint">{matches.length >= 300 ? '前 300 条' : `${matches.length} 条`}</div>
          {matches.map((f) => (
            <FileItem
              key={f.full}
              full={f.full}
              label={f.rel.replace(/\.md$/, '')}
              active={f.full === filePath}
              last={f.full === lastFile && f.full !== filePath}
              indent={0}
              onOpen={(full) => void openFile(full)}
              onRename={setRenamePath}
            />
          ))}
        </>
      ) : (
        <DirNodeView
          node={tree}
          depth={0}
          filePath={filePath}
          lastFile={lastFile}
          prefix={PREFIX}
          onOpen={(full) => void openFile(full)}
          onRename={setRenamePath}
        />
      )}
      {!q && workspaceFiles.length === 0 && (
        <div className="search-hint">workspace 还是空的，点「＋ 新建」开始</div>
      )}
      {renamePath && <RenameDialog path={renamePath} onClose={() => setRenamePath(null)} />}
    </div>
  )
}

function FileItem({
  full,
  label,
  active,
  last,
  indent,
  onOpen,
  onRename,
}: {
  full: string
  label: string
  active: boolean
  last: boolean
  indent: number
  onOpen: (full: string) => void
  onRename: (full: string) => void
}) {
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!ctx) return
    const close = () => setCtx(null)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [ctx])

  return (
    <>
      <button
        className={`file-item${active ? ' active' : ''}`}
        style={{ paddingLeft: 10 + indent * 14 }}
        title={full}
        onClick={() => onOpen(full)}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setCtx({ x: e.clientX, y: e.clientY })
        }}
      >
        {label}
        {last && <span className="last-tag">上次</span>}
      </button>
      {ctx && createPortal(
        <div
          className="card-ctx-menu"
          style={{ left: Math.min(ctx.x, window.innerWidth - 220), top: Math.min(ctx.y, window.innerHeight - 100) }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button onClick={() => { onRename(full); setCtx(null) }}>✎ 重命名…</button>
        </div>,
        document.body,
      )}
    </>
  )
}

function DirNodeView({
  node,
  depth,
  filePath,
  lastFile,
  prefix,
  onOpen,
  onRename,
}: {
  node: DirNode
  depth: number
  filePath: string | null
  lastFile: string | null
  prefix: string
  onOpen: (full: string) => void
  onRename: (full: string) => void
}) {
  return (
    <>
      {node.dirs.map((dir) => (
        <DirBranch key={dir.path} dir={dir} depth={depth} filePath={filePath} lastFile={lastFile} prefix={prefix} onOpen={onOpen} onRename={onRename} />
      ))}
      {node.files.map((f) => {
        const full = `${prefix}${f.path}`
        return (
          <FileItem
            key={full}
            full={full}
            label={f.name.replace(/\.md$/, '')}
            active={full === filePath}
            last={full === lastFile && full !== filePath}
            indent={depth}
            onOpen={onOpen}
            onRename={onRename}
          />
        )
      })}
    </>
  )
}

function DirBranch({
  dir,
  depth,
  filePath,
  lastFile,
  prefix,
  onOpen,
  onRename,
}: {
  dir: DirNode
  depth: number
  filePath: string | null
  lastFile: string | null
  prefix: string
  onOpen: (full: string) => void
  onRename: (full: string) => void
}) {
  // workspace 根已隐式展开；其下子目录默认收起
  const [open, setOpen] = useState(false)
  const count = countFiles(dir)
  return (
    <>
      <button
        className="dir-row"
        style={{ paddingLeft: 6 + depth * 14 }}
        onClick={() => setOpen((v) => !v)}
        title={dir.path}
      >
        <span className="dir-caret">{open ? '▾' : '▸'}</span>
        <span className="dir-name">{dir.name}</span>
        <span className="dir-count">{count}</span>
      </button>
      {open && (
        <DirNodeView node={dir} depth={depth + 1} filePath={filePath} lastFile={lastFile} prefix={prefix} onOpen={onOpen} onRename={onRename} />
      )}
    </>
  )
}

function countFiles(d: DirNode): number {
  return d.files.length + d.dirs.reduce((sum, c) => sum + countFiles(c), 0)
}
