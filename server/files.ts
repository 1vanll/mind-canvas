import { Router, type Request, type Response, type NextFunction } from 'express'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { resolve, relative, join, dirname } from 'node:path'
import type { AppConfig } from './config'

// 文件 API：限定 vaultRoot 内的 .md；写入前哈希校验（防 同步盘/其他编辑器/另一台机并发覆盖）
// 路径统一用 / 分隔的相对路径（URL 友好，双平台一致）

const SKIP_DIRS = new Set(['.git', 'node_modules', '.superpowers', '.venv', 'dist', '.claude', '.idea', '.vscode', '__pycache__', '.pytest_cache'])

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** 相对路径 → 绝对路径；越界返回 null（守卫：resolve 后必须仍在 vaultRoot 内） */
function safePath(vaultRoot: string, rel: string): string | null {
  const abs = resolve(vaultRoot, rel)
  const relChecked = relative(vaultRoot, abs)
  if (!relChecked || relChecked.startsWith('..') || resolve(relChecked) === relChecked) return null
  return abs
}

async function listMdFiles(root: string, base = ''): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true })
  const out: string[] = []
  for (const e of entries) {
    const rel = base ? `${base}/${e.name}` : e.name
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue
      out.push(...(await listMdFiles(join(root, e.name), rel)))
    } else if (e.isFile() && e.name.endsWith('.md')) {
      out.push(rel)
    }
  }
  return out.sort()
}

const DEFAULT_NEW_DIR = 'MindCanvas/workspace'

function newFileTemplate(title: string): string {
  // 本地日期（UTC 会在凌晨写成前一天）
  const d = new Date()
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return [
    '---',
    'type: Note',
    '---',
    '',
    `# ${title}`,
    '',
    `> MindCanvas · 新建于 ${date}`,
    '',
  ].join('\n')
}

export function createFilesRouter(config: AppConfig): Router {
  const router = Router()
  const { vaultRoot } = config

  const guard = (req: Request, res: Response): string | null => {
    const rel = (req.query.path as string) ?? (req.body?.path as string) ?? ''
    if (!rel.endsWith('.md')) {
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
      res.json({ files: await listMdFiles(vaultRoot) })
    } catch (e) {
      next(e)
    }
  })

  router.get('/api/file', async (req, res, next) => {
    try {
      const abs = guard(req, res)
      if (!abs) return
      const content = await readFile(abs, 'utf8')
      res.json({ content, hash: sha256(content) })
    } catch (e) {
      next(e)
    }
  })

  router.put('/api/file', async (req, res, next) => {
    try {
      const abs = guard(req, res)
      if (!abs) return
      const { content, baseHash } = req.body as { content?: string; baseHash?: string }
      if (typeof content !== 'string' || typeof baseHash !== 'string') {
        res.status(400).json({ error: '缺少 content/baseHash' })
        return
      }
      const disk = await readFile(abs, 'utf8')
      if (sha256(disk) !== baseHash) {
        res.status(409).json({ error: 'conflict', hash: sha256(disk) })
        return
      }
      await writeFile(abs, content, 'utf8')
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
      // 只给文件名：补 .md 并放到默认 workspace 目录
      let rel = rawPath.trim().replace(/\\/g, '/')
      if (!rel.includes('/')) rel = `${DEFAULT_NEW_DIR}/${rel}`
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
      const exists = await readFile(abs, 'utf8').then(
        () => true,
        () => false,
      )
      if (exists) {
        res.status(409).json({ error: '文件已存在' })
        return
      }
      await mkdir(dirname(abs), { recursive: true })
      const stem = rel.split('/').pop()!.replace(/\.md$/, '')
      const content = newFileTemplate((rawTitle ?? '').trim() || stem)
      await writeFile(abs, content, 'utf8')
      res.json({ ok: true, path: rel, hash: sha256(content) })
    } catch (e) {
      next(e)
    }
  })

  router.post('/api/file/rename', async (req, res, next) => {
    try {
      const { path: rel, newName } = req.body as { path?: string; newName?: string }
      if (!rel || !newName || !rel.toLowerCase().endsWith('.md')) {
        res.status(400).json({ error: '需要原文件路径与新文件名' })
        return
      }
      const abs = safePath(vaultRoot, rel)
      if (!abs) {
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
        res.json({ ok: true, path: targetRel })
        return
      }
      const targetAbs = safePath(vaultRoot, targetRel)
      if (!targetAbs) {
        res.status(400).json({ error: '路径越界' })
        return
      }
      const exists = await readFile(targetAbs, 'utf8').then(() => true, () => false)
      if (exists) {
        res.status(409).json({ error: '同名文件已存在' })
        return
      }
      await rename(abs, targetAbs)
      res.json({ ok: true, path: targetRel })
    } catch (e) {
      next(e)
    }
  })

  return router
}

// 统一错误处理（挂载顺序在路由之后）
export function errorMiddleware(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const code = (err as NodeJS.ErrnoException)?.code
  if (code === 'ENOENT') {
    res.status(404).json({ error: '文件不存在' })
    return
  }
  console.error('[files] 内部错误:', err)
  res.status(500).json({ error: 'internal' })
}
