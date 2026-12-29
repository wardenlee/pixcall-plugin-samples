/*
 * 对比层「滚轮 / 缩略图栏切换」的来源解析（v0.7.51）
 *
 * 用户确认的规则（都按推荐）：
 *   ① 点一下对比里某一格 → 该格成为「当前格」；滚轮只换这一格的图；
 *   ② 切换来源：优先「当前挑选单」→ 其它包含这张图的挑选单（按挑选单列表顺序）；
 *      都不行（不在任何挑选单）或挑选单里没有别的图 → 所在文件夹（本层，主程序顺序）；
 *      文件夹也没有别的图 → 不动；
 *   ③ 跳过其它格正在显示的图（避免对比里出现两张一样的）；到两头首尾循环；
 *   ④ 对比只切图片：视频 / 音频不作为候选（由调用方传入的 isValidId 把关）。
 *
 * 纯函数，不碰 SDK / React，方便单测与 e2e 推理。
 */

import type { PickListDef } from './pickLists'

export interface CompareSource {
  kind: 'pick' | 'folder'
  /** 给底栏显示的来源名：挑选单《xxx》 / 文件夹「xxx」 */
  label: string
  /** kind='pick' 时的挑选单 id */
  listId?: string
  /** 可切换的全部候选 id（按来源自身顺序，含当前这张；已去重） */
  ids: string[]
  /** 当前这张在 ids 里的下标（找不到为 -1） */
  index: number
}

export interface ResolveCompareSourceInput {
  currentId: string
  pickLists: PickListDef[]
  activePickId: string
  /** 能不能作为对比/切换候选（图片、未进回收站、在本地数据里） */
  isValidId: (id: string) => boolean
  /** 当前图所在文件夹的候选（已按主程序顺序排好）；没有文件夹传 null/undefined */
  folderIds?: string[] | null
  folderName?: string
}

function uniqueValid(ids: string[], currentId: string, isValid: (id: string) => boolean): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const id of ids) {
    if (id !== currentId && !isValid(id)) continue
    if (seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  if (!out.includes(currentId)) out.unshift(currentId)
  return out
}

/**
 * 解析当前格这张图的切换来源。
 * 口径：挑选单优先。优先顺序 = 当前挑选单 → 其它挑选单（按列表顺序）。
 * 若某个包含当前图的挑选单只有这一张（没法切），继续看下一个包含它的单；
 * 都不行再看文件夹；文件夹也不行就退回那个单（或文件夹）只显示自身。
 */
export function resolveCompareSource(input: ResolveCompareSourceInput): CompareSource | null {
  const { currentId, pickLists, activePickId, isValidId, folderIds, folderName } = input
  const valid = (id: string) => id === currentId || isValidId(id)

  const ordered: PickListDef[] = []
  const active = pickLists.find((l) => l.id === activePickId)
  if (active) ordered.push(active)
  for (const l of pickLists) if (!active || l.id !== active.id) ordered.push(l)

  let fallbackPick: CompareSource | null = null
  for (const l of ordered) {
    if (!l.ids.includes(currentId)) continue
    const ids = uniqueValid(l.ids, currentId, valid)
    const src: CompareSource = {
      kind: 'pick',
      label: `挑选单《${l.name}》`,
      listId: l.id,
      ids,
      index: ids.indexOf(currentId),
    }
    if (ids.length >= 2) return src
    if (!fallbackPick) fallbackPick = src
  }

  let folderSrc: CompareSource | null = null
  if (folderIds && folderIds.length > 0) {
    const ids = uniqueValid(folderIds, currentId, valid)
    folderSrc = {
      kind: 'folder',
      label: `文件夹「${folderName || '未命名'}」`,
      ids,
      index: ids.indexOf(currentId),
    }
    if (ids.length >= 2) return folderSrc
  }

  return fallbackPick || folderSrc
}

/**
 * 从当前这张往 dir（+1 下一张 / -1 上一张）走一步：
 *   · 跳过其它格正在显示的图（blocked）；
 *   · 到末尾绕回开头（首尾循环）；
 *   · 走一圈都找不到可用的 → 返回 null（调用方不动）。
 */
export function stepCompareId(
  source: CompareSource | null,
  currentId: string,
  dir: number,
  blocked: Iterable<string>,
): string | null {
  if (!source) return null
  const n = source.ids.length
  if (n <= 1) return null
  const blockedSet = blocked instanceof Set ? (blocked as Set<string>) : new Set(blocked)
  const start = Math.max(0, source.ids.indexOf(currentId))
  const d = dir >= 0 ? 1 : -1
  for (let k = 1; k <= n; k += 1) {
    const idx = (((start + d * k) % n) + n) % n
    const id = source.ids[idx]
    if (id === currentId) continue
    if (blockedSet.has(id)) continue
    return id
  }
  return null
}
