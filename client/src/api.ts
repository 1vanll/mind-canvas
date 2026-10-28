// API 封装：中文路径 encodeURIComponent；统一错误为 {status, code}
import type { TreeSpec } from './lib/lineOps'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string) {
    super(code)
    this.status = status
    this.code = code
  }
}

async function req(path: string, init?: RequestInit): Promise<any> {
  const res = await fetch(path, init)
  let json: any = {}
  try { json = await res.json() } catch { /* 空响应 */ }
  if (!res.ok) throw new ApiError(res.status, json?.error ?? `http-${res.status}`)
  return json
}

export const api = {
  tree: () => req('/api/tree') as Promise<{ files: string[] }>,
  file: (path: string) => req(`/api/file?path=${encodeURIComponent(path)}`) as Promise<{ content: string; hash: string }>,
  putFile: (path: string, content: string, baseHash: string) =>
    req('/api/file', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path, content, baseHash }),
    }) as Promise<{ ok: boolean; hash: string }>,
  newFile: (path: string, title: string) =>
    req('/api/file/new', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path, title }),
    }),
  ai: (body: { action: 'reason' | 'check' | 'archive' | 'structure'; blockMarkdown: string; targetText: string }) =>
    req('/api/ai', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }) as Promise<{ ok: boolean; candidates?: string[]; check?: string; caseMd?: string; tree?: TreeSpec; error?: string }>,
  archive: (caseMd: string, baseHash?: string) =>
    req('/api/archive', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ caseMd, baseHash }),
    }),
}
