import { describe, it, expect } from 'vitest'
import { buildFileTree } from './fileTree'

describe('buildFileTree', () => {
  it('按目录分级，保留完整相对路径', () => {
    const tree = buildFileTree(['a.md', 'Invest/b.md', 'Invest/量化价投/c.md', 'Invest/量化价投/d.md'])
    expect(tree.files.map((f) => f.path)).toEqual(['a.md'])
    expect(tree.dirs.map((d) => d.name)).toEqual(['Invest'])
    const invest = tree.dirs[0]
    expect(invest.files.map((f) => f.path)).toEqual(['Invest/b.md'])
    expect(invest.dirs[0].name).toBe('量化价投')
    expect(invest.dirs[0].files.map((f) => f.path)).toEqual(['Invest/量化价投/c.md', 'Invest/量化价投/d.md'])
  })

  it('目录与文件按名称排序；空输入返回空树', () => {
    const tree = buildFileTree(['b/z.md', 'a/y.md', 'b/a.md'])
    expect(tree.dirs.map((d) => d.name)).toEqual(['a', 'b'])
    expect(tree.dirs[1].files.map((f) => f.name)).toEqual(['a.md', 'z.md'])
    expect(buildFileTree([]).dirs).toEqual([])
  })
})
