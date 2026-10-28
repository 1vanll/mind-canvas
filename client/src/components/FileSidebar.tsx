// 文件侧栏：只显示 workspace 目录；workspace 为根（默认展开），子目录可展开 + 文件名搜索
import { useEffect, useState } from 'react'
import { useAppStore } from '../store'
import { buildFileTree, type DirNode } from '../lib/fileTree'
import { WORKSPACE_DIR } from '../lib/workspace'

const PREFIX = `${WORKSPACE_DIR}/`

export default function FileSidebar() {
  const { files, filePath, loadFiles, openFile, lastFile } = useAppStore()
  const [query, setQuery] = useState('')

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
            <button
              key={f.full}
              className={`file-item${f.full === filePath ? ' active' : ''}`}
              title={f.full}
              onClick={() => void openFile(f.full)}
            >
              {f.rel.replace(/\.md$/, '')}
              {f.full === lastFile && f.full !== filePath && <span className="last-tag">上次</span>}
            </button>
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
        />
      )}
      {!q && workspaceFiles.length === 0 && (
        <div className="search-hint">workspace 还是空的，点「＋ 新建」开始</div>
      )}
    </div>
  )
}

function DirNodeView({
  node,
  depth,
  filePath,
  lastFile,
  prefix,
  onOpen,
}: {
  node: DirNode
  depth: number
  filePath: string | null
  lastFile: string | null
  prefix: string
  onOpen: (full: string) => void
}) {
  return (
    <>
      {node.dirs.map((dir) => (
        <DirBranch key={dir.path} dir={dir} depth={depth} filePath={filePath} lastFile={lastFile} prefix={prefix} onOpen={onOpen} />
      ))}
      {node.files.map((f) => {
        const full = `${prefix}${f.path}`
        return (
          <button
            key={full}
            className={`file-item${full === filePath ? ' active' : ''}`}
            style={{ paddingLeft: 10 + depth * 14 }}
            title={full}
            onClick={() => onOpen(full)}
          >
            {f.name.replace(/\.md$/, '')}
            {full === lastFile && full !== filePath && <span className="last-tag">上次</span>}
          </button>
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
}: {
  dir: DirNode
  depth: number
  filePath: string | null
  lastFile: string | null
  prefix: string
  onOpen: (full: string) => void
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
        <DirNodeView node={dir} depth={depth + 1} filePath={filePath} lastFile={lastFile} prefix={prefix} onOpen={onOpen} />
      )}
    </>
  )
}

function countFiles(d: DirNode): number {
  return d.files.length + d.dirs.reduce((sum, c) => sum + countFiles(c), 0)
}
