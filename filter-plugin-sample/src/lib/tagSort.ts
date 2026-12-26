/*
 * 标签排序（2026-12-03 v0.7.7 新增）
 *
 * 为什么单独抽一个模块：
 *   「筛选」页和「打标签」弹窗是两套组件，但**必须同一口径** —— 用户在筛选页把
 *   「品类」排到第一组、把常用的几个标签排到前面，进打标签面板时却看到另一套顺序，
 *   那种"两边不一样"的错乱比没有排序更烦。所以排序只写一份，两处都调它。
 *
 * 模型（对应 v0.7.6 第 2 条需求）：
 *   · key = 依据：order（宿主的原始组序/标签序，也就是"默认"）/ name（名称）/
 *     count（组=组内标签个数，标签=被多少张图用过）/ manual（手动）
 *   · dir = 方向：asc 顺序 / desc 倒序（order、manual 两档不用它）
 *   · 手动顺序落在 groupOrder（组 id 数组）与 tagOrder（组 id → 标签 id 数组）上，
 *     **按方案分别保存** —— 切回方案 A 时它自己的手动顺序还在。
 *   · 方案 = { 名称, key, dir, groupOrder, tagOrder }，内置一个「默认」（key=order），
 *     内置那个也可以被改成别的规则（用户点「恢复默认」就能一键还原，见 resetSort）。
 *
 * 容错：storage 里的东西一律当成"可能是脏的"来解析（normalizeTagSort），
 *   少一个字段、多了个不认识的 key、id 对不上组，都不能让整页崩掉或排成乱序。
 */

import type { BucketTag, GroupBucket } from './filterCore'

export type TagSortKey = 'order' | 'name' | 'count' | 'manual'
export type TagSortDir = 'asc' | 'desc'

export interface TagSortPreset {
  id: string
  name: string
  key: TagSortKey
  dir: TagSortDir
  /** 手动模式：组 id 的先后（没列到的按原序接在后面） */
  groupOrder: string[]
  /** 手动模式：组 id → 该组内标签 id 的先后 */
  tagOrder: Record<string, string[]>
  /** 内置「默认」：不给删，留着当退路 */
  builtin?: boolean
}

export interface TagSortState {
  activeId: string
  presets: TagSortPreset[]
}

export const DEFAULT_PRESET_ID = 'default'
/** 自定义方案上限。第一行（工具栏）要放得下，5 个 chip 是上限体感 */
export const MAX_USER_PRESETS = 4

export const DEFAULT_PRESET: TagSortPreset = {
  id: DEFAULT_PRESET_ID,
  name: '默认',
  key: 'order',
  dir: 'asc',
  groupOrder: [],
  tagOrder: {},
  builtin: true,
}

export function defaultTagSort(): TagSortState {
  return { activeId: DEFAULT_PRESET_ID, presets: [{ ...DEFAULT_PRESET, groupOrder: [], tagOrder: {} }] }
}

export function activePreset(s: TagSortState): TagSortPreset {
  return s.presets.find((p) => p.id === s.activeId) ?? s.presets[0] ?? DEFAULT_PRESET
}

export function sortLabel(p: TagSortPreset): string {
  if (p.key === 'manual') return '手动'
  if (p.key === 'order') return '默认顺序'
  const base = p.key === 'count' ? '数量' : '名称'
  return `${base}${p.dir === 'asc' ? '↑' : '↓'}`
}

const cmpName = (a: string, b: string) => a.localeCompare(b, 'zh-CN', { numeric: true })

/**
 * 手动顺序 → 完整顺序。
 * 存下来的数组可能过期（组被改名/新增/删除），所以只把它当"优先级提示"：
 * 认识的按给的先后排，不认识的（以及新出现的）按原序接在后面。
 */
export function resolvedGroupOrder(p: TagSortPreset, groups: GroupBucket[]): string[] {
  const known = new Set(groups.map((g) => g.id))
  const seen = new Set<string>()
  const out: string[] = []
  for (const id of p.groupOrder) {
    if (!known.has(id) || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  for (const g of groups) if (!seen.has(g.id)) out.push(g.id)
  return out
}

export function resolvedTagOrder(p: TagSortPreset, groupId: string, tags: BucketTag[]): string[] {
  const known = new Set(tags.map((t) => t.id))
  const seen = new Set<string>()
  const out: string[] = []
  for (const id of p.tagOrder[groupId] ?? []) {
    if (!known.has(id) || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  for (const t of tags) if (!seen.has(t.id)) out.push(t.id)
  return out
}

/** 把 id 数组里的第 i 项往 delta 方向挪一格（手动排序的上移/下移） */
export function moveInArray(ids: string[], i: number, delta: number): string[] {
  const j = i + delta
  if (i < 0 || j < 0 || j >= ids.length) return ids
  const next = [...ids]
  const tmp = next[i]
  next[i] = next[j]
  next[j] = tmp
  return next
}

/** 组内标签排序（token 过滤之后再调，手动顺序的相对先后才不会被过滤打乱） */
export function sortBucketTags(
  tags: BucketTag[],
  groupId: string,
  p: TagSortPreset,
  counts?: Map<string, number>,
): BucketTag[] {
  const arr = [...tags]
  if (p.key === 'order') return arr
  if (p.key === 'manual') {
    const ord = resolvedTagOrder(p, groupId, arr)
    const idx = new Map(ord.map((id, i) => [id, i]))
    return arr.sort((a, b) => (idx.get(a.id) ?? 1e9) - (idx.get(b.id) ?? 1e9))
  }
  if (p.key === 'count') {
    const c = (t: BucketTag) => counts?.get(t.id) ?? 0
    const s = p.dir === 'asc' ? 1 : -1
    // 张数相同的按名称升序兜底 —— 否则同分项的顺序会随每次渲染抖动
    return arr.sort((a, b) => (c(a) - c(b)) * s || cmpName(a.name, b.name))
  }
  const s = p.dir === 'asc' ? 1 : -1
  return arr.sort((a, b) => cmpName(a.name, b.name) * s)
}

/** 组排序 */
export function sortBuckets(groups: GroupBucket[], p: TagSortPreset): GroupBucket[] {
  const arr = [...groups]
  if (p.key === 'order') return arr
  if (p.key === 'manual') {
    const ord = resolvedGroupOrder(p, arr)
    const idx = new Map(ord.map((id, i) => [id, i]))
    return arr.sort((a, b) => (idx.get(a.id) ?? 1e9) - (idx.get(b.id) ?? 1e9))
  }
  if (p.key === 'count') {
    const s = p.dir === 'asc' ? 1 : -1
    return arr.sort((a, b) => (a.tags.length - b.tags.length) * s || cmpName(a.rawName, b.rawName))
  }
  const s = p.dir === 'asc' ? 1 : -1
  return arr.sort((a, b) => cmpName(a.rawName, b.rawName) * s)
}

/** 「恢复默认」：当前方案的规则回到宿主原序，并清掉手动顺序 */
export function resetPreset(p: TagSortPreset): TagSortPreset {
  return { ...p, key: 'order', dir: 'asc', groupOrder: [], tagOrder: {} }
}

/** storage 里的脏数据 → 能用的状态。解析失败不抛错，退回内置默认 */
export function normalizeTagSort(raw: unknown): TagSortState {
  if (!raw || typeof raw !== 'object') return defaultTagSort()
  const o = raw as Record<string, unknown>
  const list = Array.isArray(o.presets) ? o.presets : []

  const presets: TagSortPreset[] = []
  let userCount = 0
  for (const it of list) {
    if (!it || typeof it !== 'object') continue
    const p = it as Record<string, unknown>
    const id = typeof p.id === 'string' && p.id.trim() ? p.id.trim() : ''
    if (!id || presets.some((x) => x.id === id)) continue
    const isDefault = id === DEFAULT_PRESET_ID
    if (!isDefault) {
      if (userCount >= MAX_USER_PRESETS) continue
      userCount += 1
    }
    const key: TagSortKey =
      p.key === 'name' || p.key === 'count' || p.key === 'manual' ? p.key : 'order'
    const preset: TagSortPreset = {
      id,
      name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 12) : '方案',
      key,
      dir: p.dir === 'desc' ? 'desc' : 'asc',
      groupOrder: Array.isArray(p.groupOrder)
        ? p.groupOrder.filter((x): x is string => typeof x === 'string')
        : [],
      tagOrder: {},
      builtin: isDefault,
    }
    if (p.tagOrder && typeof p.tagOrder === 'object') {
      for (const [gid, v] of Object.entries(p.tagOrder as Record<string, unknown>)) {
        if (Array.isArray(v)) preset.tagOrder[gid] = v.filter((x): x is string => typeof x === 'string')
      }
    }
    presets.push(preset)
  }

  // 内置「默认」永远排第一：它是退路，不该被用户方案挤到后面看不见
  const di = presets.findIndex((p) => p.id === DEFAULT_PRESET_ID)
  if (di < 0) presets.unshift({ ...DEFAULT_PRESET, groupOrder: [], tagOrder: {} })
  else if (di > 0) presets.unshift(...presets.splice(di, 1))

  const activeId =
    typeof o.activeId === 'string' && presets.some((p) => p.id === o.activeId)
      ? o.activeId
      : DEFAULT_PRESET_ID

  return { activeId, presets }
}
