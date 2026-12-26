// 剪贴板图片上传：画布粘贴与卡片编辑框粘贴共用（上传到 vault attachments/，返回相对路径）
import { api, ApiError } from '../api'

export type PastedImageResult = { ok: true; path: string } | { ok: false; code: string }

type ClipboardLike = { items?: ArrayLike<{ type: string; getAsFile(): File | null }> } | null | undefined

/** 从剪贴板取第一张图片文件；没有则返回 null（文本粘贴走原生） */
export function clipboardImageFile(clipboardData: ClipboardLike): File | null {
  const items = clipboardData?.items
  if (!items) return null
  for (const it of Array.from(items)) {
    if (it.type.startsWith('image/')) {
      const f = it.getAsFile()
      if (f) return f
    }
  }
  return null
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('read-failed'))
    reader.readAsDataURL(file)
  })
}

/** 上传剪贴板图片；失败返回中文约定的错误码（调用方写 `attachment:<code>`） */
export async function uploadPastedImage(file: File): Promise<PastedImageResult> {
  let dataUrl: string
  try {
    dataUrl = await readAsDataUrl(file)
  } catch {
    return { ok: false, code: 'read-failed' }
  }
  const m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl)
  if (!m) return { ok: false, code: 'bad-file' }
  try {
    const res = await api.uploadAttachment(m[2], m[1])
    if (!res.ok || !res.path) return { ok: false, code: res.error ?? 'failed' }
    return { ok: true, path: res.path }
  } catch (err) {
    return { ok: false, code: err instanceof ApiError ? err.code : 'failed' }
  }
}
