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

export const api = {  tree: () => req('/api/tree') as Promise<{ files: string[]; workspaceDir?: string }>,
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
    }) as Promise<{ ok: boolean; path?: string; hash?: string }>,
  renameFile: (path: string, newName: string) =>
    req('/api/file/rename', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path, newName }),
    }) as Promise<{ ok: boolean; path: string }>,
  uploadAttachment: (dataBase64: string, mime: string) =>
    req('/api/attachment', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dataBase64, mime }),
    }) as Promise<{ ok: boolean; path?: string; error?: string }>,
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

/** 流式 AI：token 实时回调，结束时返回解析结果（SSE over fetch） */
export type StreamAiBody = {
  action: 'structure' | 'reason' | 'check' | 'explain-down' | 'explain-up'
  blockMarkdown: string
  targetText: string
  annotations?: string[]
  userPrompt?: string
  parentText?: string
  childText?: string
  prevText?: string
  note?: string
}
export type StreamAiResult = { ok: boolean; tree?: TreeSpec; candidates?: string[]; check?: string; premise?: string; error?: string }

export async function streamAi(
  body: StreamAiBody,
  onToken: (chunk: string) => void,
  signal?: AbortSignal,
): Promise<StreamAiResult> {
  const res = await fetch('/api/ai/stream', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!res.ok || !res.body) return { ok: false, error: `http-${res.status}` }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let result: StreamAiResult = { ok: false, error: 'bad-output' }

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let idx: number
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const frame = buf.slice(0, idx)
      buf = buf.slice(idx + 2)
      let event = ''
      let data = ''
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) data += line.slice(5).trim()
      }
      if (!data) continue
      try {
        const obj = JSON.parse(data)
        if (event === 'token' && typeof obj.text === 'string') onToken(obj.text)
        else if (event === 'done') result = { ok: true, tree: obj.tree, candidates: obj.candidates, check: obj.check, premise: obj.premise }
        else if (event === 'error') result = { ok: false, error: obj.error }
      } catch {
        // 半帧/坏帧：忽略，等待下一帧
      }
    }
  }
  return result
}

/** 兼容旧调用：只提炼树结构 */
export async function streamAiStructure(
  text: string,
  onToken: (chunk: string) => void,
  signal?: AbortSignal,
): Promise<{ ok: boolean; tree?: TreeSpec; error?: string }> {
  return streamAi({ action: 'structure', blockMarkdown: text, targetText: text }, onToken, signal)
}
