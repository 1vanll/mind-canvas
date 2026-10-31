import { Router, type Request, type Response, type NextFunction } from 'express'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile, mkdir, rename, realpath } from 'node:fs/promises'
import { resolve, relative, join, dirname, basename, isAbsolute } from 'node:path'
import type { AppConfig } from './config'
import { withFileLocks, writeFileAtomic } from './fsSafe'

// 文件 API：限定 vaultRoot 内的 .md；写入前哈希校验（防 同步盘/其他编辑器/另一台机并发覆盖）
// 路径统一用 / 分隔的相对路径（URL 友好，双平台一致）

const SKIP_DIRS = new Set(['.git', 'node_modules', '.superpowers', '.venv', 'dist', '.claude', '.idea', '.vscode', '__pycache__', '.pytest_cache'])

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** 严格 UTF-8 读取：非法编码直接失败，避免 U+FFFD 替换字符被写回 */
async function readUtf8(abs: string): Promise<string> {
  const buf = await readFile(abs)
  return new TextDecoder('utf-8', { fatal: true }).decode(buf)
}

/** 相对路径 → 绝对路径；越界/Windows 非法名返回 null（守卫：resolve 后必须仍在 vaultRoot 内） */
export function safePath(vaultRoot: string, rel: string): string | null {
  const abs = resolve(vaultRoot, rel)
  const relChecked = relative(vaultRoot, abs)
  if (!relChecked || relChecked.startsWith('..') || resolve(relChecked) === relChecked) return null
  const bad = rel.split('/').some((s) =>
    !s || s.includes(':') || /[. ]$/.test(s) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(s))
  if (bad) return null
  return abs
}

/** 解析 symlink/junction 后再确认仍在 vaultRoot 内（不存在的尾部按最近存在祖先解析） */
export async function realPathInside(vaultRoot: string, abs: string): Promise<boolean> {
  try {
    const rootReal = await realpath(vaultRoot)
    let probe = abs
    const tail: string[] = []
    for (;;) {
      try {
        const real = await realpath(probe)
        const full = tail.length ? join(real, ...tail.reverse()) : real
        const checked = relative(rootReal, full)
        return !!checked && !checked.startsWith('..') && !isAbsolute(checked)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return false
        const parent = dirname(probe)
        if (parent === probe) return false
        tail.push(basename(probe))
        probe = parent
      }
    }
  } catch {
    return false
  }
}

async function listMdFiles(root: string, base = ''): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true })
  const out: string[] = []
  for (const e of entries) {
    const rel = base ? `${base}/${e.name}` : e.name
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue
      out.push(...(await listMdFiles(join(root, e.name), rel)))
    } else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) {
      out.push(rel)
    }
  }
  return out.sort()
}

function newFileTemplate(title: string): string {
  // 本地日期（UTC 会在凌晨写成前一天）
  const d = new Date()
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  // 标题里的换行会注入额外 Markdown 结构（如新树块），压成单行
  const safeTitle = title.replace(/[\r\n]+/g, ' ').trim()
  return [
    '---',
    'type: Note',
    '---',
    '',
    `# ${safeTitle}`,
    '',
    `> MindCanvas · 新建于 ${date}`,
    '',
  ].join('\n')
}

export function createFilesRouter(config: AppConfig): Router {
  const router = Router()
  const { vaultRoot, workspaceDir } = config

  const guard = (req: Request, res: Response): string | null => {
    const rel = (req.query.path as string) ?? (req.body?.path as string) ?? ''
    if (!rel.toLowerCase().endsWith('.md')) {
      res.status(400).json({ error: '仅支持 .md 文件' })
      return null
    }
    const abs = safePath(vaultRoot, rel)
    if (!abs) {
      res.status(400).json({ error: '路径越界' })
      return null
    }
    return abs
  }

  router.get('/api/tree', async (_req, res, next) => {
    try {
      res.json({ files: await listMdFiles(vaultRoot), workspaceDir })
    } catch (e) {
      next(e)
    }
  })

  router.get('/api/file', async (req, res, next) => {
    try {
      const abs = guard(req, res)
      if (!abs) return
      if (!(await realPathInside(vaultRoot, abs))) {
        res.status(400).json({ error: '路径越界' })
        return
      }
      const content = await readUtf8(abs)
      res.json({ content, hash: sha256(content) })
    } catch (e) {
      next(e)
    }
  })

  router.put('/api/file', async (req, res, next) => {
    try {
      const abs = guard(req, res)
      if (!abs) return
      if (!(await realPathInside(vaultRoot, abs))) {
        res.status(400).json({ error: '路径越界' })
        return
      }
      const { content, baseHash } = req.body as { content?: string; baseHash?: string }
      if (typeof content !== 'string' || typeof baseHash !== 'string') {
        res.status(400).json({ error: '缺少 content/baseHash' })
        return
      }
      const disk = await withFileLocks([abs], async () => {
        const current = await readUtf8(abs)
        if (sha256(current) !== baseHash) return { conflict: true as const, hash: sha256(current) }
        await writeFileAtomic(abs, content)
        return { conflict: false as const }
      })
      if (disk.conflict) {
        res.status(409).json({ error: 'conflict', hash: disk.hash })
        return
      }
      res.json({ ok: true, hash: sha256(content) })
    } catch (e) {
      next(e)
    }
  })

  router.post('/api/file/new', async (req, res, next) => {
    try {
      const { path: rawPath, title: rawTitle } = req.body as { path?: string; title?: string }
      if (!rawPath || !rawPath.trim()) {
        res.status(400).json({ error: '需要文件名' })
        return
      }
      // 只给文件名：补 .md 并放到配置的 workspace 目录
      let rel = rawPath.trim().replace(/\\/g, '/')
      if (!rel.includes('/')) rel = `${workspaceDir}/${rel}`
      if (/\.[a-zA-Z0-9]+$/.test(rel)) {
        if (!rel.toLowerCase().endsWith('.md')) {
          res.status(400).json({ error: '仅支持 .md 文件' })
          return
        }
      } else {
        rel += '.md'
      }
      const abs = safePath(vaultRoot, rel)
      if (!abs) {
        res.status(400).json({ error: '路径越界' })
        return
      }
      if (!(await realPathInside(vaultRoot, abs))) {
        res.status(400).json({ error: '路径越界' })
        return
      }
      const stem = rel.split('/').pop()!.replace(/\.md$/, '')
      const content = newFileTemplate((rawTitle ?? '').trim() || stem)
      const created = await withFileLocks([abs], async () => {
        const exists = await readFile(abs, 'utf8').then(
          () => true,
          () => false,
        )
        if (exists) return false
        await mkdir(dirname(abs), { recursive: true })
        try {
          await writeFile(abs, content, { encoding: 'utf8', flag: 'wx' })
          return true
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false
          throw e
        }
      })
      if (!created) {
        res.status(409).json({ error: '文件已存在' })
        return
      }
      res.json({ ok: true, path: rel, hash: sha256(content) })
    } catch (e) {
      next(e)
    }
  })

  router.post('/api/file/rename', async (req, res, next) => {
    try {
      const { path: rawRel, newName } = req.body as { path?: string; newName?: string }
      const rel = rawRel?.trim().replace(/\\/g, '/')
      if (!rel || !newName || !rel.toLowerCase().endsWith('.md')) {
        res.status(400).json({ error: '需要原文件路径与新文件名' })
        return
      }
      const abs = safePath(vaultRoot, rel)
      if (!abs) {
        res.status(400).json({ error: '路径越界' })
        return
      }
      if (!(await realPathInside(vaultRoot, abs))) {
        res.status(400).json({ error: '路径越界' })
        return
      }
      const name = newName.trim()
      if (!name || name.includes('/') || name.includes('\\')) {
        res.status(400).json({ error: '新文件名不能包含路径分隔符' })
        return
      }
      let finalName = name
      if (/\.[a-zA-Z0-9]+$/.test(finalName)) {
        if (!finalName.toLowerCase().endsWith('.md')) {
          res.status(400).json({ error: '仅支持 .md 文件' })
          return
        }
      } else {
        finalName += '.md'
      }
      const dirRel = rel.split('/').slice(0, -1).join('/')
      const targetRel = dirRel ? `${dirRel}/${finalName}` : finalName
      if (targetRel === rel) {
        const exists = await readFile(abs, 'utf8').then(() => true, () => false)
        if (!exists) {
          res.status(404).json({ error: '文件不存在' })
          return
        }
        res.json({ ok: true, path: targetRel })
        return
      }
      const targetAbs = safePath(vaultRoot, targetRel)
      if (!targetAbs || !(await realPathInside(vaultRoot, targetAbs))) {
        res.status(400).json({ error: '路径越界' })
        return
      }
      const moved = await withFileLocks([abs, targetAbs], async () => {
        const sourceOk = await readFile(abs, 'utf8').then(() => true, () => false)
        if (!sourceOk) return 'missing'
        // Windows 大小写不敏感：仅改大小写时目标“已存在”其实是同一个文件
        if (targetAbs.toLowerCase() === abs.toLowerCase()) {
          const tmp = `${abs}.rename-${Date.now()}`
          await rename(abs, tmp)
          await rename(tmp, targetAbs)
          return 'ok'
        }
        const exists = await readFile(targetAbs, 'utf8').then(() => true, () => false)
        if (exists) return 'exists'
        await rename(abs, targetAbs)
        return 'ok'
      })
      if (moved === 'missing') {
        res.status(404).json({ error: '文件不存在' })
        return
      }
      if (moved === 'exists') {
        res.status(409).json({ error: '同名文件已存在' })
        return
      }
      res.json({ ok: true, path: targetRel })
    } catch (e) {
      next(e)
    }
  })

  return router
}

// 统一错误处理（挂载顺序在路由之后）
export function errorMiddleware(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const e = err as NodeJS.ErrnoException & { status?: number; statusCode?: number; type?: string }
  const code = e?.code
  if (code === 'ENOENT') {
    res.status(404).json({ error: '文件不存在' })
    return
  }
  if (code === 'EISDIR' || code === 'ENOTDIR') {
    res.status(400).json({ error: '不是可读文件' })
    return
  }
  if (code === 'EACCES' || code === 'EPERM') {
    res.status(403).json({ error: '无权限' })
    return
  }
  if (code === 'ERR_ENCODING_INVALID_ENCODED_DATA' || /encoded data/i.test(e?.message ?? '')) {
    res.status(415).json({ error: '文件不是合法 UTF-8' })
    return
  }
  const status = e?.status ?? e?.statusCode
  if (status && status >= 400 && status < 500) {
    res.status(status).json({ error: e?.type ?? 'bad-request' })
    return
  }
  console.error('[files] 内部错误:', code ?? e?.message ?? err)
  res.status(500).json({ error: 'internal' })
}
