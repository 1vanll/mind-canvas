import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 配置：项目根 config.json（gitignored；模板见 config.example.json）
// vaultRoot 必填（多设备各配各的）；aiTimeoutSec / claudeModel 可缺省
export interface AppConfig {
  vaultRoot: string
  aiTimeoutSec: number
  claudeModel: string
}

const projectRoot = resolve(fileURLToPath(import.meta.url), '../..')

export function loadConfig(): AppConfig {
  let raw: string
  try {
    raw = readFileSync(resolve(projectRoot, 'config.json'), 'utf8')
  } catch {
    throw new Error('未找到 config.json：请复制 config.example.json 为 config.json 并配置 vaultRoot')
  }
  const parsed = JSON.parse(raw) as Partial<AppConfig>
  if (!parsed.vaultRoot) throw new Error('config.json 缺少 vaultRoot（vault 根目录绝对路径）')
  return {
    vaultRoot: resolve(parsed.vaultRoot),
    aiTimeoutSec: parsed.aiTimeoutSec ?? 600,
    claudeModel: parsed.claudeModel ?? '',
  }
}
