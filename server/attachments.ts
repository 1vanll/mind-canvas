// 附件 API：截图等图片资产存 vault 的 attachments/（vault 约定：attachments 是资产不是笔记）
// 安全：只收 png/jpeg/gif/webp（同源 SVG 可执行脚本，不收）；按 magic bytes 校验；
// 只读 attachments/ 下的允许扩展名；读取带 nosniff 与长缓存（文件名含随机 hex）。
import express, { Router } from 'express'
import { randomBytes } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { extname, join, relative, resolve } from 'node:path'
import type { AppConfig } from './config'
import { withFileLocks, writeFileAtomic } from './fsSafe'
import { safePath, realPathInside } from './files'

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024

export const ATTACHMENT_EXTS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
} as const

export type AllowedMime = keyof typeof ATTACHMENT_EXTS
const MIME_BY_EXT: Record<string, AllowedMime> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

/** 按文件头判定真实图片类型（不信任请求里的 MIME） */
export function sniffImageMime(buf: Buffer): AllowedMime | null {
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) return 'image/png'
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.length >= 6 && /^GIF8[79]a$/.test(buf.subarray(0, 6).toString('latin1'))) return 'image/gif'
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  ) return 'image/webp'
  return null
}

function pad(n: number): string { return String(n).padStart(2, '0') }

/** 图片-YYYYMMDD-HHmmss-<6位hex>.<ext>（本地时间；hex 防同名覆盖） */
function attachmentName(ext: string): string {
  const d = new Date()
  const ts = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  return `图片-${ts}-${randomBytes(3).toString('hex')}.${ext}`
}

export function createAttachmentsRouter(config: AppConfig): Router {
  const router = Router()

  router.post('/api/attachment', express.json({ limit: '16mb' }), async (req, res, next) => {
    try {
      const { dataBase64, mime } = (req.body ?? {}) as { dataBase64?: unknown; mime?: unknown }
      if (typeof mime !== 'string' || !Object.prototype.hasOwnProperty.call(ATTACHMENT_EXTS, mime)) {
        res.status(415).json({ ok: false, error: 'unsupported-mime' })
        return
      }
      if (typeof dataBase64 !== 'string' || !dataBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64)) {
        res.status(400).json({ ok: false, error: 'bad-base64' })
        return
      }
      const buf = Buffer.from(dataBase64, 'base64')
      if (buf.length === 0) {
        res.status(400).json({ ok: false, error: 'bad-base64' })
        return
      }
      if (buf.length > ATTACHMENT_MAX_BYTES) {
        res.status(413).json({ ok: false, error: 'too-large' })
        return
      }
      if (sniffImageMime(buf) !== mime) {
        res.status(415).json({ ok: false, error: 'mime-mismatch' })
        return
      }
      const rel = `attachments/${attachmentName(ATTACHMENT_EXTS[mime as AllowedMime])}`
      const abs = safePath(config.vaultRoot, rel)
      if (!abs) {
        res.status(400).json({ ok: false, error: 'bad-path' })
        return
      }
      await mkdir(join(config.vaultRoot, 'attachments'), { recursive: true })
      // 目录可能是 junction/symlink：解析后必须仍在 vault 内
      if (!(await realPathInside(config.vaultRoot, abs))) {
        res.status(400).json({ ok: false, error: 'bad-path' })
        return
      }
      await withFileLocks([abs], () => writeFileAtomic(abs, buf))
      res.json({ ok: true, path: rel })
    } catch (e) {
      next(e)
    }
  })

  router.get('/api/attachment', async (req, res, next) => {
    try {
      const rel = typeof req.query.path === 'string' ? req.query.path : ''
      const mime = MIME_BY_EXT[extname(rel).slice(1).toLowerCase()]
      // 只认正斜杠路径：Windows 上反斜杠也是分隔符，混用可绕过前缀检查
      if (!rel.startsWith('attachments/') || rel.includes('\\') || !mime) {
        res.status(404).json({ error: 'not-found' })
        return
      }
      const abs = safePath(config.vaultRoot, rel)
      if (!abs || !(await realPathInside(config.vaultRoot, abs))) {
        res.status(404).json({ error: 'not-found' })
        return
      }
      // 解析后必须仍在 <vault>/attachments 下（相对路径按平台语义比较）
      const inAttachments = relative(resolve(config.vaultRoot, 'attachments'), abs)
      if (!inAttachments || inAttachments.startsWith('..') || resolve(inAttachments) === inAttachments) {
        res.status(404).json({ error: 'not-found' })
        return
      }
      let buf: Buffer
      try {
        buf = await readFile(abs)
      } catch {
        res.status(404).json({ error: 'not-found' })
        return
      }
      res.setHeader('Content-Type', mime)
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cache-Control', 'private, max-age=31536000, immutable')
      res.send(buf)
    } catch (e) {
      next(e)
    }
  })

  return router
}
