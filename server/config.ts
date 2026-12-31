import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 配置：项目根 config.json（gitignored；模板见 config.example.json）
// vaultRoot 必填（多设备各配各的）；workspaceDir 可缺省（默认 MindCanvas/workspace）；
// aiTimeoutSec / claudeModel / aiContextFiles / aiCasesFile 可缺省
export interface AppConfig {
  vaultRoot: string
  workspaceDir: string
  aiTimeoutSec: number
  claudeModel: string
  /** 解释类 AI 动作（explain-*）是否放行 WebSearch；默认 false */
  explainSearch: boolean
  /** AI 四层 context 的 4 个 vault 相对路径（前 2 个为方法论、后 2 个为表达体例）；缺省见 DEFAULT_AI_CONTEXT_FILES */
  aiContextFiles?: string[]
  /** AI 归档写入/样例读取的案例库 vault 相对路径；缺省见 DEFAULT_AI_CASES_FILE */
  aiCasesFile?: string
}

/** workspace 缺省值：侧栏显示范围 + 新建文件默认目录（相对 vault 根） */
export const DEFAULT_WORKSPACE_DIR = 'MindCanvas/workspace'

/** AI 四层 context 文件的默认路径（前 2 个为方法论、后 2 个为表达体例） */
export const DEFAULT_AI_CONTEXT_FILES = [
  'context/methodology-1.md',
  'context/methodology-2.md',
  'context/style-1.md',
  'context/style-2.md',
] as const
/** AI 案例库默认路径（归档追加目标 + 归档样例来源） */
export const DEFAULT_AI_CASES_FILE = 'context/cases.md'

const projectRoot = resolve(fileURLToPath(import.meta.url), '../..')

/** 归一化并校验 workspaceDir：vault 内非根子目录（非空、非绝对路径、不含 ..） */
function normalizeWorkspaceDir(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) throw new Error('config.json 的 workspaceDir 不能为空；想用默认目录请删除该字段（默认 MindCanvas/workspace）')
  if (trimmed.startsWith('/') || /^[A-Za-z]:/.test(trimmed) || trimmed.startsWith('\\\\')) {
    throw new Error(`config.json 的 workspaceDir 非法：${raw}（须为 vault 内相对子目录，不能是绝对路径/UNC）`)
  }
  const dir = trimmed.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  const segments = dir.split('/')
  if (!dir || dir === '.' || segments.some((s) => !s || s === '.' || s === '..')) {
    throw new Error(`config.json 的 workspaceDir 非法：${raw}（须为 vault 内非根相对子目录，不能包含 . / ..）`)
  }
  return dir
}

/** 归一化并校验 vault 内相对文件路径（非空、非绝对路径、不含 . / ..；允许根目录下文件） */
function normalizeVaultRelFile(raw: string, field: string): string {
  const trimmed = raw.trim()
  if (!trimmed) throw new Error(`config.json 的 ${field} 不能为空`)
  if (trimmed.startsWith('/') || /^[A-Za-z]:/.test(trimmed) || trimmed.startsWith('\\\\')) {
    throw new Error(`config.json 的 ${field} 非法：${raw}（须为 vault 内相对路径，不能是绝对路径/UNC）`)
  }
  const rel = trimmed.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  const segments = rel.split('/')
  if (!rel || segments.some((s) => !s || s === '.' || s === '..')) {
    throw new Error(`config.json 的 ${field} 非法：${raw}（不能包含 . / ..）`)
  }
  return rel
}

/**
 * JSON 字符串内的单反斜杠修复：Windows 路径直接粘贴进 config.json 时常写成 `"C:\path\to\vault"`，
 * 其中的 `\` 在 JSON 里要么非法（\p、\U），要么被当成转义（\t、\n）。
 * 这里把「不是 \\ 或 \"」的反斜杠按字面反斜杠补成 `\\`，让单反斜杠路径可直接使用。
 */
function repairLooseBackslashes(raw: string): string {
  let out = ''
  let inString = false
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (!inString) {
      out += ch
      if (ch === '"') inString = true
      continue
    }
    if (ch === '"') {
      inString = false
      out += ch
      continue
    }
    if (ch === '\\') {
      const next = raw[i + 1]
      if (next === '\\') {
        out += '\\\\'
        i++
        continue
      }
      if (next === '"') {
        out += '\\"'
        i++
        continue
      }
      out += '\\\\'
      continue
    }
    out += ch
  }
  return out
}

function hasControlChars(v: unknown): boolean {
  if (typeof v === 'string') return /[\u0000-\u001f]/.test(v)
  if (Array.isArray(v)) return v.some(hasControlChars)
  if (v && typeof v === 'object') return Object.values(v as Record<string, unknown>).some(hasControlChars)
  return false
}

/** 容错解析 config.json：标准 JSON 优先；失败或解析出控制字符（如 C:\temp 的 \t）时用单反斜杠修复重试 */
function parseConfigJson(raw: string): Partial<AppConfig> {
  const tryParse = (s: string): Partial<AppConfig> | null => {
    try {
      return JSON.parse(s) as Partial<AppConfig>
    } catch {
      return null
    }
  }
  const strict = tryParse(raw)
  if (strict && !hasControlChars(strict)) return strict
  const loose = tryParse(repairLooseBackslashes(raw))
  if (loose) return loose
  if (strict) return strict
  throw new Error('config.json 不是合法 JSON')
}

export function loadConfig(path = resolve(projectRoot, 'config.json')): AppConfig {
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch {
    throw new Error('未找到 config.json：请复制 config.example.json 为 config.json 并配置 vaultRoot')
  }
  let parsed: Partial<AppConfig>
  try {
    parsed = parseConfigJson(raw)
  } catch {
    throw new Error('config.json 不是合法 JSON')
  }
  if (typeof parsed.vaultRoot !== 'string' || !parsed.vaultRoot.trim()) {
    throw new Error('config.json 缺少 vaultRoot（vault 根目录绝对路径）')
  }
  const vaultRoot = resolve(parsed.vaultRoot)
  try {
    if (!statSync(vaultRoot).isDirectory()) throw new Error()
  } catch {
    throw new Error(`config.json 的 vaultRoot 不存在或不是目录：${parsed.vaultRoot}`)
  }
  if (parsed.workspaceDir !== undefined && typeof parsed.workspaceDir !== 'string') {
    throw new Error('config.json 的 workspaceDir 须为字符串（vault 内相对子目录）')
  }
  if (parsed.aiTimeoutSec !== undefined && (typeof parsed.aiTimeoutSec !== 'number' || !Number.isFinite(parsed.aiTimeoutSec) || parsed.aiTimeoutSec <= 0)) {
    throw new Error('config.json 的 aiTimeoutSec 须为正数（秒）')
  }
  if (parsed.claudeModel !== undefined && typeof parsed.claudeModel !== 'string') {
    throw new Error('config.json 的 claudeModel 须为字符串')
  }
  if (typeof parsed.claudeModel === 'string' && parsed.claudeModel && !/^[A-Za-z0-9._:-]+$/.test(parsed.claudeModel)) {
    throw new Error('config.json 的 claudeModel 只能包含字母/数字/._:-')
  }
  if (parsed.explainSearch !== undefined && typeof parsed.explainSearch !== 'boolean') {
    throw new Error('config.json 的 explainSearch 须为布尔值')
  }
  if (parsed.aiContextFiles !== undefined) {
    if (!Array.isArray(parsed.aiContextFiles) || parsed.aiContextFiles.length !== 4 || parsed.aiContextFiles.some((f) => typeof f !== 'string')) {
      throw new Error('config.json 的 aiContextFiles 须为 4 个 vault 内相对路径字符串（前 2 个为方法论、后 2 个为表达体例）')
    }
  }
  if (parsed.aiCasesFile !== undefined && typeof parsed.aiCasesFile !== 'string') {
    throw new Error('config.json 的 aiCasesFile 须为字符串（vault 内相对路径）')
  }
  return {
    vaultRoot,
    workspaceDir: parsed.workspaceDir === undefined ? DEFAULT_WORKSPACE_DIR : normalizeWorkspaceDir(parsed.workspaceDir),
    aiTimeoutSec: parsed.aiTimeoutSec ?? 600,
    claudeModel: parsed.claudeModel ?? '',
    explainSearch: parsed.explainSearch ?? false,
    aiContextFiles: parsed.aiContextFiles === undefined
      ? [...DEFAULT_AI_CONTEXT_FILES]
      : parsed.aiContextFiles.map((f) => normalizeVaultRelFile(f, 'aiContextFiles')),
    aiCasesFile: parsed.aiCasesFile === undefined ? DEFAULT_AI_CASES_FILE : normalizeVaultRelFile(parsed.aiCasesFile, 'aiCasesFile'),
  }
}
