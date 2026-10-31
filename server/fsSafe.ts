// 文件写入的进程内串行化与原子替换：同一路径的读改写不再互相覆盖。
import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'

const tails = new Map<string, Promise<void>>()

/** 按路径排序后串行执行，避免重命名两个文件时互相等待 */
export async function withFileLocks<T>(paths: string[], fn: () => Promise<T>): Promise<T> {
  const unique = [...new Set(paths)].sort()
  const run = async (index: number): Promise<T> => {
    if (index >= unique.length) return fn()
    const path = unique[index]
    const prev = tails.get(path) ?? Promise.resolve()
    const current = prev.then(async () => run(index + 1), async () => run(index + 1))
    const tail = current.then(() => undefined, () => undefined)
    tails.set(path, tail)
    try {
      return await current
    } finally {
      if (tails.get(path) === tail) tails.delete(path)
    }
  }
  return run(0)
}

/** 同目录临时文件 + rename；避免 writeFile 截断留下的半截文件 */
export async function writeFileAtomic(abs: string, content: string | Buffer): Promise<void> {
  const tmp = join(dirname(abs), `.${randomUUID()}.tmp`)
  await fs.writeFile(tmp, content, typeof content === 'string' ? { encoding: 'utf8', flag: 'wx' } : { flag: 'wx' })
  try {
    await fs.rename(tmp, abs)
  } catch (e) {
    await fs.unlink(tmp).catch(() => { /* 忽略 */ })
    throw e
  }
}
