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

/* ══════════════ v0.7.57：合并 chip（筛选页顶部 / 打标签面板共用同一套） ══════════════ */

/**
 * 合并族：同一「依据」的一堆预设合成一个 chip。
 *   name 族 → 一枚「名称↑ / 名称↓」
 *   count 族 → 一枚「数量↑ / 数量↓」
 * 其余预设（内置「默认」、手动排序、用户自己起的名）各自一枚 chip，按原顺序排。
 */
export type SortGroupKey = 'name' | 'count'

export interface SortChip {
  /** React key / DOM 标识 */
  id: string
  /** 按钮上的文字 */
  label: string
  /** 悬停说明 */
  title: string
  /** 是否当前生效 */
  active: boolean
  /** 合并族（普通预设 chip 为 undefined） */
  group?: SortGroupKey
  /** 合并族当前方向 */
  dir?: TagSortDir
  /** 该 chip 代表的预设 id */
  presetId: string
}

const GROUP_LABEL: Record<SortGroupKey, string> = { name: '名称', count: '数量' }

/**
 * v0.7.57：把预设列表变成「合并后」的 chip 列表。
 *
 * 为什么要有这个函数（而不是各写各的）：
 *   v0.7.54 之后，筛选页顶部已经合并了（名称一族、数量一族各一枚 chip），
 *   但**打标签面板**仍是平铺的五个 chip —— 两处口径不一致，用户在面板里点「名称倒序」，
 *   面板顶部却显示「名称↑」，看着像失灵。
 *   所以合并规则只写一份，两处都用它。
 */
export function buildSortChips(state: TagSortState): SortChip[] {
  const groups = new Map<SortGroupKey, TagSortPreset[]>()
  for (const p of state.presets) {
    if (!p.builtin && (p.key === 'name' || p.key === 'count')) {
      const arr = groups.get(p.key) ?? []
      arr.push(p)
      groups.set(p.key, arr)
    }
  }
  const chips: SortChip[] = []
  for (const p of state.presets) {
    if (!p.builtin && (p.key === 'name' || p.key === 'count')) {
      const g = p.key as SortGroupKey
      const members = groups.get(g)!
      // 一族只出一枚 chip，位置取族内第一个预设的位置（其余成员不再单独出 chip）
      if (members[0].id !== p.id) continue
      const activeMember = members.find((x) => x.id === state.activeId) ?? members[0]
      const dir = activeMember.dir
      const base = GROUP_LABEL[g]
      chips.push({
        id: `group:${g}`,
        label: `${base}${dir === 'asc' ? '↑' : '↓'}`,
        title: `标签排序：${base}（当前${dir === 'asc' ? '顺序 ↑' : '倒序 ↓'}；再点一下切换 顺序/倒序）`,
        active: members.some((x) => x.id === state.activeId),
        group: g,
        dir,
        presetId: activeMember.id,
      })
      continue
    }
    chips.push({
      id: `preset:${p.id}`,
      label: p.name,
      title: `标签排序：${p.name}（${sortLabel(p)}）`,
      active: p.id === state.activeId,
      presetId: p.id,
    })
  }
  return chips
}

/** 点一枚合并 chip 之后要做什么 */
export interface SortChipAction {
  /** 要激活（并可能改方向）的预设 id */
  presetId: string
  /** 该族没有现成的对应方向预设 → 把这个预设的方向就地翻转 */
  flipDir: boolean
}

/**
 * v0.7.57：合并 chip 的点击语义。
 *
 * ★ 这里修掉了「名称倒序失灵」的根因：
 *   v0.7.54 的实现是**就地改写当前预设的 dir**（asc ⇄ desc）。
 *   用户自己存的「名称顺序」「名称倒序」两个预设，于是被改成同一个方向 ——
 *   两个方案排序结果完全一样，「名称倒序」看上去就是失灵；而且「名称顺序」名不副实。
 *
 *   现在改成：**先找族里方向匹配的那个预设并激活它**（真的用上用户存的那一份）；
 *   族里确实没有对应方向的预设时，才就地翻转当前预设的方向（此时族里只有它一个，翻转不伤别人）。
 */
export function resolveSortChipAction(state: TagSortState, chip: SortChip): SortChipAction {
  if (!chip.group) return { presetId: chip.presetId, flipDir: false }
  const members = state.presets.filter((p) => !p.builtin && p.key === chip.group)
  if (members.length === 0) return { presetId: chip.presetId, flipDir: false }
  const activeMember = members.find((x) => x.id === state.activeId)
  /* 这一族当前没被选中（例如现在是「默认」）→ 先激活它代表的那个预设（「名称↑」这一份），不改方向 */
  if (!activeMember) return { presetId: chip.presetId, flipDir: false }
  /* 已经选中 → 再点一下是「换方向」：优先激活族里方向相反的那个预设（用户存的「名称倒序」真正被用上），
     找不到才就地翻转当前预设的方向 */
  const targetDir: TagSortDir = activeMember.dir === 'asc' ? 'desc' : 'asc'
  const sibling = members.find((x) => x.id !== activeMember.id && x.dir === targetDir)
  if (sibling) return { presetId: sibling.id, flipDir: false }
  return { presetId: activeMember.id, flipDir: true }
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
