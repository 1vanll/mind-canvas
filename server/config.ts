import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 配置：项目根 config.json（gitignored；模板见 config.example.json）
// vaultRoot 必填（多设备各配各的）；workspaceDir 可缺省（默认 MindCanvas/workspace）；
// aiTimeoutSec / claudeModel 可缺省
export interface AppConfig {
  vaultRoot: string
  workspaceDir: string
  aiTimeoutSec: number
  claudeModel: string
}

/** workspace 缺省值：侧栏显示范围 + 新建文件默认目录（相对 vault 根） */
export const DEFAULT_WORKSPACE_DIR = 'MindCanvas/workspace'

const projectRoot = resolve(fileURLToPath(import.meta.url), '../..')

/** 归一化并校验 workspaceDir：vault 内非根子目录（非空、非绝对路径、不含 ..） */
function normalizeWorkspaceDir(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) throw new Error('config.json 的 workspaceDir 不能为空；想用默认目录请删除该字段（默认 MindCanvas/workspace）')
  if (trimmed.startsWith('/') || /^[A-Za-z]:/.test(trimmed)) {
    throw new Error(`config.json 的 workspaceDir 非法：${raw}（须为 vault 内相对子目录，不能是绝对路径）`)
  }
  const dir = trimmed.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  if (!dir || dir.split('/').includes('..')) {
    throw new Error(`config.json 的 workspaceDir 非法：${raw}（须为 vault 内相对子目录，不能包含 ..）`)
  }
  return dir
}

export function loadConfig(path = resolve(projectRoot, 'config.json')): AppConfig {
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch {
    throw new Error('未找到 config.json：请复制 config.example.json 为 config.json 并配置 vaultRoot')
  }
  const parsed = JSON.parse(raw) as Partial<AppConfig>
  if (!parsed.vaultRoot) throw new Error('config.json 缺少 vaultRoot（vault 根目录绝对路径）')
  if (parsed.workspaceDir !== undefined && typeof parsed.workspaceDir !== 'string') {
    throw new Error('config.json 的 workspaceDir 须为字符串（vault 内相对子目录）')
  }
  return {
    vaultRoot: resolve(parsed.vaultRoot),
    workspaceDir: parsed.workspaceDir === undefined ? DEFAULT_WORKSPACE_DIR : normalizeWorkspaceDir(parsed.workspaceDir),
    aiTimeoutSec: parsed.aiTimeoutSec ?? 600,
    claudeModel: parsed.claudeModel ?? '',
  }
}
