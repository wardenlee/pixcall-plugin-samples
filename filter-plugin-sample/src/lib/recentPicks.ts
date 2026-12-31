/*
 * 最近用过的挑选单（v0.7.65 新增）
 *
 * 连按两次 Q 弹出的挑选单面板，左栏要列「最近」—— 跟看板面板左栏同一个用意（顺手点一下）。
 * 挑选单存在插件自己的 storage（picklists），没有「最近使用时间」字段，所以在「往某个单里加图」
 * 时顺手记一笔：只存 id + 时间，名字每次从实时 pickLists 反查（改名了也不会显示旧名）。
 *
 * 独立键 `recent-pick-lists`，不改 `picklists` 的结构 —— 免得动到老存档与既有断言。
 */

import pixcall from 'pixcall'

const RECENT_PICKS_KEY = 'recent-pick-lists'
/** 8 个：与看板面板左栏「最近」同量（一屏放得下，再多就成"又一个列表"） */
export const MAX_RECENT_PICK_LISTS = 8

export interface RecentPickHit {
  id: string
  at: number
}

export async function loadRecentPickLists(): Promise<RecentPickHit[]> {
  try {
    const raw = await pixcall.storage.get(RECENT_PICKS_KEY)
    if (!raw) return []
    const v = JSON.parse(raw) as unknown
    if (!Array.isArray(v)) return []
    const out: RecentPickHit[] = []
    for (const x of v) {
      if (!x || typeof x !== 'object') continue
      const id = String((x as { id?: unknown }).id ?? '')
      const at = Number((x as { at?: unknown }).at ?? 0)
      if (!id || !Number.isFinite(at)) continue
      if (out.some((y) => y.id === id)) continue
      out.push({ id, at })
      if (out.length >= MAX_RECENT_PICK_LISTS) break
    }
    return out
  } catch {
    return []
  }
}

/** 纯函数：把 id 提到最前（重复项去掉），超上限截断 —— 与 recentTags.bumpRecent 同口径 */
export function bumpRecentPickIn(prev: RecentPickHit[], id: string): RecentPickHit[] {
  if (!id) return prev
  const rest = prev.filter((x) => x.id !== id)
  return [{ id, at: Date.now() }, ...rest].slice(0, MAX_RECENT_PICK_LISTS)
}

export async function saveRecentPickLists(list: RecentPickHit[]): Promise<void> {
  await pixcall.storage.set(RECENT_PICKS_KEY, JSON.stringify(list.slice(0, MAX_RECENT_PICK_LISTS)))
}
