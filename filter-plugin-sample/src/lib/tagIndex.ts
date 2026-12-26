/*
 * v0.7.49：内存倒排位图索引 —— 替代「逐条 × 逐标签」的筛选扫描
 *
 * 为什么：全库 3 万+ 条、标签 160+ 时，旧的 applyFilters 是「每条图 × 每个条件组 × 组内标签」
 * 逐条比对；数据继续长或条件多时成本线性上涨。改成「位图」：
 *   · 每个标签一张 0/1 长表（第 i 位 = 第 i 条图带不带这个标签），用 Uint32Array 存；
 *   · 筛选 = 按组做按位或（任意匹配）/ 按位与（全部匹配）/ 按位与非（排除匹配），
 *     组间再做按位与；最后按位扫一遍得到命中的 id（顺序 = 全局数据顺序，与旧实现一致）。
 *   · 内存：163 标签 × 3 万条 ≈ 163 × 4KB ≈ 0.65MB；10 万条也只是每标签 12.5KB。
 *
 * ★ 数据生命周期：
 *   · `buildTagIndex(fullData)` 在 fullData 引用变化时重建（启动/扫描/标签写回都会产新数组）；
 *     3 万条 × 平均标签数是一次性 O(条目×标签) 的建表，远小于每次筛选的逐条比对。
 *   · 「范围」子集用一张位图表示（App 里按 scoped 列表置位），筛选时与标签位图求交。
 *   · 不依赖宿主新权限（SQLite 跨会话句柄限制见改造说明），纯内存。
 */

import type { GroupFilter } from './filterLogic'

export interface TagBitIndex {
  /** 下标 → 条目 id（与 fullData 顺序一致） */
  ids: string[]
  /** 下标 → parentId（null = 无） */
  parentIds: (string | null)[]
  /** id → 下标 */
  posById: Map<string, number>
  /** 标签 id → 位图（words 个 32 位字） */
  byTag: Map<string, Uint32Array>
  /** 位图字数 = ceil(条目数 / 32)，至少 1 */
  words: number
  /** 有效位掩码（末字多余位为 0） */
  mask: Uint32Array
}

export interface TagIndexEntry {
  id: string
  tagIds: string[]
  parentId?: string | null
}

/** 建表：一次遍历把每个标签的位图置好（O(条目 × 标签数)） */
export function buildTagIndex(entries: TagIndexEntry[]): TagBitIndex {
  const n = entries.length
  const words = Math.max(1, (n + 31) >>> 5)
  const ids = new Array<string>(n)
  const parentIds = new Array<string | null>(n)
  const posById = new Map<string, number>()
  const byTag = new Map<string, Uint32Array>()
  for (let i = 0; i < n; i++) {
    const e = entries[i]
    ids[i] = e.id
    parentIds[i] = e.parentId ?? null
    posById.set(e.id, i)
    const w = i >>> 5
    const bit = 1 << (i & 31)
    for (const t of e.tagIds) {
      let arr = byTag.get(t)
      if (!arr) {
        arr = new Uint32Array(words)
        byTag.set(t, arr)
      }
      arr[w] |= bit
    }
  }
  const mask = new Uint32Array(words)
  mask.fill(0xffffffff)
  const rem = n & 31
  if (rem) mask[words - 1] = 0xffffffff >>> (32 - rem)
  if (n === 0) mask[0] = 0
  return { ids, parentIds, posById, byTag, words, mask }
}

/** 把一组 id 置成作用域位图（不存在的 id 忽略） */
export function bitsFromIds(index: TagBitIndex, ids: Iterable<string>): Uint32Array {
  const b = new Uint32Array(index.words)
  for (const id of ids) {
    const p = index.posById.get(id)
    if (p !== undefined) b[p >>> 5] |= 1 << (p & 31)
  }
  return b
}

/**
 * 按标签组条件筛选：返回命中的 id（顺序 = 索引顺序 = 全库数据顺序）。
 * 语义与旧 `applyFilters` 完全一致：
 *   组间一律「且」；任意匹配=组内任一标签命中；全部匹配=组内标签全部命中；排除匹配=命中任一即淘汰。
 */
export function applyFiltersBitset(index: TagBitIndex, filters: GroupFilter[], scopeBits: Uint32Array | null): string[] {
  const active = filters.filter((f) => f.tagIds.length > 0)
  const out = new Uint32Array(index.words)
  if (scopeBits) out.set(scopeBits)
  else out.set(index.mask)

  const scratch = new Uint32Array(index.words)
  for (const f of active) {
    if (f.mode === 'exclude') {
      scratch.fill(0)
      for (const t of f.tagIds) {
        const b = index.byTag.get(t)
        if (!b) continue
        for (let w = 0; w < index.words; w++) scratch[w] |= b[w]
      }
      for (let w = 0; w < index.words; w++) out[w] &= ~scratch[w]
    } else if (f.mode === 'all') {
      scratch.fill(0xffffffff)
      for (const t of f.tagIds) {
        const b = index.byTag.get(t)
        if (!b) {
          scratch.fill(0)
          break
        }
        for (let w = 0; w < index.words; w++) scratch[w] &= b[w]
      }
      for (let w = 0; w < index.words; w++) out[w] &= scratch[w]
    } else {
      scratch.fill(0)
      for (const t of f.tagIds) {
        const b = index.byTag.get(t)
        if (!b) continue
        for (let w = 0; w < index.words; w++) scratch[w] |= b[w]
      }
      for (let w = 0; w < index.words; w++) out[w] &= scratch[w]
    }
    // 提前退：已经全空就不必再算后面的组
    let any = 0
    for (let w = 0; w < index.words; w++) any |= out[w] & index.mask[w]
    if (any === 0) return []
  }

  const res: string[] = []
  for (let w = 0; w < index.words; w++) {
    let x = out[w] & index.mask[w]
    while (x) {
      const lsb = x & -x
      res.push(index.ids[(w << 5) + (31 - Math.clz32(lsb))])
      x ^= lsb
    }
  }
  return res
}
