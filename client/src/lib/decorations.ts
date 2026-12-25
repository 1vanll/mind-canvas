// 行内装饰标记的统一剥离（显示、定位键、尺寸键、编辑框、尺寸估算共用一份）
// 新加通用行尾标记时先改这里，再检查各调用点是否确实都要剥。

/** 剥掉结点文本里的装饰标记，保留正文与行内 Markdown */
export function stripNodeDecorations(text: string): string {
  return text
    .replace(/^❓\s*/, '')
    .replace(/\s*✦\s*/g, ' ')
    .replace(/\s*✓可控\s*/g, ' ')
    .replace(/\s*★待续\s*/g, ' ')
    .replace(/\s*(?:🔴|🔵)/g, '')
    .replace(/\s*〔居中〕/g, '')
    .replace(/\s*〔右对齐〕/g, '')
    .replace(/\s*〔左侧〕/g, '')
    .replace(/\s*〔右侧〕/g, '')
    .replace(/\s*〔分叉[红橙绿蓝紫]〕/g, '')
    .replace(/\s*〔文在上〕/g, '')
    .replace(/\s*〔#[^〕]*〕/g, '')
    .replace(/\s*〔汇聚[^〕]*〕/g, '')
    .replace(/\s*〔[下左右]分叉名:[^〕]*〕/g, '')
}
