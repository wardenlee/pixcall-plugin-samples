/*
 * 最近使用过的标签（2026-12-03 v0.7.7 新增）
 *
 * 「筛选」页和「打标签」面板都在标签显示区第 1 行留了一行「最近使用」。
 * 用起来是同一个池子：在筛选页点了「珠宝」，进打标签面板第一个就能看到它 ——
 * 用户真正重复用的是那几个标签，让他每次都去 20 多个组里翻，才是真正的浪费时间。
 *
 * 只存 id（名字会变、id 不会），显示时再到当前 groups 里反查；
 * 反查不到的（标签在宿主里被删了/合并了）直接跳过，不显示幽灵 chip。
 */

import pixcall from 'pixcall'
import type { BucketTag, GroupBucket } from './filterCore'

const RECENT_TAGS_KEY = 'recent-tags'
/** 12 个：刚好一行放得下（超过一行就变成"又一个列表"，失去"顺手点一下"的意义） */
export const MAX_RECENT_TAGS = 12

export interface RecentTagHit {
  tag: BucketTag
  groupId: string
}

export async function loadRecentTags(): Promise<string[]> {
  try {
    const raw = await pixcall.storage.get(RECENT_TAGS_KEY)
    if (!raw) return []
    const v = JSON.parse(raw) as unknown
    if (!Array.isArray(v)) return []
    const out: string[] = []
    for (const x of v) {
      if (typeof x !== 'string' || !x) continue
      if (out.includes(x)) continue
      out.push(x)
      if (out.length >= MAX_RECENT_TAGS) break
    }
    return out
  } catch {
    return []
  }
}

export async function saveRecentTags(ids: string[]): Promise<void> {
  await pixcall.storage.set(RECENT_TAGS_KEY, JSON.stringify(ids.slice(0, MAX_RECENT_TAGS)))
}

export function bumpRecent(prev: string[], id: string): string[] {
  if (!id) return prev
  const rest = prev.filter((x) => x !== id)
  return [id, ...rest].slice(0, MAX_RECENT_TAGS)
}

/** id → {标签, 所属组}；同一个标签 id 只认第一个出现的组 */
export function resolveRecent(groups: GroupBucket[], ids: string[]): RecentTagHit[] {
  if (ids.length === 0) return []
  const idx = new Map<string, RecentTagHit>()
  for (const g of groups) {
    for (const t of g.tags) if (!idx.has(t.id)) idx.set(t.id, { tag: t, groupId: g.id })
  }
  const out: RecentTagHit[] = []
  for (const id of ids) {
    const hit = idx.get(id)
    if (hit) out.push(hit)
  }
  return out
}
