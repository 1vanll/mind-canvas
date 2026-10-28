// 文件列表 → 目录树（侧栏分级渲染用）
export interface FileEntry { path: string; name: string }
export interface DirNode {
  name: string
  path: string
  dirs: DirNode[]
  files: FileEntry[]
}

export function buildFileTree(files: string[]): DirNode {
  const root: DirNode = { name: '', path: '', dirs: [], files: [] }
  for (const path of files) {
    const parts = path.split('/')
    let cur = root
    for (let i = 0; i < parts.length - 1; i++) {
      const name = parts[i]
      let dir = cur.dirs.find((d) => d.name === name)
      if (!dir) {
        dir = { name, path: parts.slice(0, i + 1).join('/'), dirs: [], files: [] }
        cur.dirs.push(dir)
      }
      cur = dir
    }
    cur.files.push({ path, name: parts[parts.length - 1] })
  }
  const sort = (d: DirNode) => {
    d.dirs.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    d.files.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    d.dirs.forEach(sort)
  }
  sort(root)
  return root
}
