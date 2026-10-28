// 文件侧栏：按目录分级（可展开/折叠）+ 文件名搜索；点击打开
import { useEffect, useState } from 'react'
import { useAppStore } from '../store'
import { buildFileTree, type DirNode } from '../lib/fileTree'

export default function FileSidebar() {
  const { files, filePath, loadFiles, openFile, lastFile } = useAppStore()
  const [query, setQuery] = useState('')

  useEffect(() => { void loadFiles() }, [loadFiles])

  const tree = buildFileTree(files)
  const q = query.trim().toLowerCase()
  const matches = q ? files.filter((f) => f.toLowerCase().includes(q)).slice(0, 300) : []

  return (
    <div className="sidebar">
      <h3>Vault 笔记</h3>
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
              key={f}
              className={`file-item${f === filePath ? ' active' : ''}`}
              title={f}
              onClick={() => void openFile(f)}
            >
              {f.replace(/\.md$/, '')}
              {f === lastFile && f !== filePath && <span className="last-tag">上次</span>}
            </button>
          ))}
        </>
      ) : (
        <DirNodeView node={tree} depth={0} filePath={filePath} lastFile={lastFile} onOpen={(f) => void openFile(f)} />
      )}
    </div>
  )
}

function DirNodeView({
  node,
  depth,
  filePath,
  lastFile,
  onOpen,
}: {
  node: DirNode
  depth: number
  filePath: string | null
  lastFile: string | null
  onOpen: (path: string) => void
}) {
  return (
    <>
      {node.dirs.map((dir) => (
        <DirBranch key={dir.path} dir={dir} depth={depth} filePath={filePath} lastFile={lastFile} onOpen={onOpen} />
      ))}
      {node.files.map((f) => (
        <button
          key={f.path}
          className={`file-item${f.path === filePath ? ' active' : ''}`}
          style={{ paddingLeft: 10 + depth * 14 }}
          title={f.path}
          onClick={() => onOpen(f.path)}
        >
          {f.name.replace(/\.md$/, '')}
          {f.path === lastFile && f.path !== filePath && <span className="last-tag">上次</span>}
        </button>
      ))}
    </>
  )
}

function DirBranch({
  dir,
  depth,
  filePath,
  lastFile,
  onOpen,
}: {
  dir: DirNode
  depth: number
  filePath: string | null
  lastFile: string | null
  onOpen: (path: string) => void
}) {
  // 一级目录默认展开，其余折叠；目录越大越值得默认收起
  const [open, setOpen] = useState(depth === 0)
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
        <DirNodeView node={dir} depth={depth + 1} filePath={filePath} lastFile={lastFile} onOpen={onOpen} />
      )}
    </>
  )
}

function countFiles(d: DirNode): number {
  return d.files.length + d.dirs.reduce((sum, c) => sum + countFiles(c), 0)
}
