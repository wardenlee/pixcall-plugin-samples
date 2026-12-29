/*
 * 复制 / 粘贴「图片全部标签」的文本格式（v0.7.51）
 *
 * 约定（用户确认）：
 *   · 复制 = 把这张图的全部标签名写成**纯文本、一行一个**；
 *   · 粘贴 = 读剪贴板纯文本，按行拆出标签名（去首尾空白、去空行、去重），
 *     已存在的标签直接用它的 id，库里没有的才新建；
 *   · 只追加、不覆盖：目标图原有标签保留。
 *
 * 为什么单独放一个纯函数文件：格式（换行/去重）最容易在界面层里写歪，
 * 单独拎出来 e2e/以后单测都能直接盯住；不依赖 SDK / React。
 */

/** 标签名数组 → 剪贴板文本（一行一个；名字里的换行压成空格；去重） */
export function formatTagClipboard(names: string[]): string {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of names) {
    const n = String(raw ?? '')
      .replace(/[\r\n]+/g, ' ')
      .trim()
    if (!n || seen.has(n)) continue
    seen.add(n)
    out.push(n)
  }
  return out.join('\n')
}

/** 剪贴板文本 → 标签名数组（兼容 \r\n / \n / \r；去首尾空白、空行、重复） */
export function parseTagClipboard(text: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of String(text ?? '')
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\n|\r/)) {
    const n = raw.trim()
    if (!n || seen.has(n)) continue
    seen.add(n)
    out.push(n)
  }
  return out
}
