// 分叉线颜色：结点行尾标记，作用于「该结点 → 子结点」的出边（子结点自己的分叉仍默认色）
export type ForkColor = 'red' | 'orange' | 'green' | 'blue' | 'purple'

export const FORK_COLOR_ORDER: ForkColor[] = ['red', 'orange', 'green', 'blue', 'purple']

export const FORK_COLOR_LABELS: Record<ForkColor, string> = {
  red: '红', orange: '橙', green: '绿', blue: '蓝', purple: '紫',
}

export const FORK_COLOR_MARKERS: Record<ForkColor, string> = {
  red: '〔分叉红〕',
  orange: '〔分叉橙〕',
  green: '〔分叉绿〕',
  blue: '〔分叉蓝〕',
  purple: '〔分叉紫〕',
}

export const FORK_COLOR_HEX: Record<ForkColor, string> = {
  red: '#e74c3c',
  orange: '#ff9f1c',
  green: '#2ec471',
  blue: '#3498db',
  purple: '#9b59b6',
}

/** 行内所有分叉颜色标记的正则（剥离/替换用） */
export const FORK_COLOR_MARKER_RE = /\s*〔分叉[红橙绿蓝紫]〕/g
