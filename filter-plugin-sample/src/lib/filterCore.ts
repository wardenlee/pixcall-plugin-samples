/*
 * 标签数据层 —— 标签 → 组的归属
 *
 * ★ 2026-10-12 的旧结论（**已被 2026-11-27 实测推翻**，保留记录）：
 *   当时认为 SDK 的 tag.groupId「精度丢失」（真实 …982784 → 给 …982800），
 *   于是改为「用标签名查本地静态表」兜底。
 *
 * ★ 2026-11-27 真因（读库副本 D:\1-参考案例\.pixcall\database\main.db 核对）：
 *   · tag_groups.id 是 int64 大整数（如 504382793460982784，全部能被 64 整除）；
 *   · 64 整除 ⇒ 在 IEEE754 双精度下**精确可表示**，转成 number 不丢值；
 *   · 「…982800」只是 JS 打印 504382793460982784 这个 double 时的**最短十进制表示**，
 *     值本身没错。旧代码用 String(数字) 去和组的字符串 id 比，必然不等 → 全组失配；
 *   · 失配后退回 2026-10-12 生成的静态表，那张表没有后来新建的「19-画面元素」、
 *     没有重命名的「珠宝：翡翠」「中国大陆」「接待区」等 → 22 个标签掉进「未归类」。
 *   修法：**按数值比**（Number(组id) === Number(标签.groupId)），静态表只作最后兜底。
 *
 * ★ 2026-10-22 修 Bug：以前「未归类」组的标签 id 全写成 ''，
 *   于是所有未归类标签同时高亮、点任意一个命中 0。
 *   现在保留真实 tag id —— 组归属不可知，但筛选照常可用。
 */

import pixcall from 'pixcall'
import type { Tag, TagGroup } from 'pixcall'
import { parseCardinality, parseGroupLabel, parseGroupOrder, type Cardinality } from './filterLogic'
import { TAG_TO_GROUP } from './tagMap'

export type { IndexEntry, MatchMode, GroupFilter, Cardinality } from './filterLogic'
export { MATCH_MODE_LABEL, applyFilters, parseCardinality, parseGroupLabel, parseGroupOrder } from './filterLogic'

/** 归组后的标签项 */
export interface BucketTag {
  name: string
  id: string
  pinyin?: string
}

export interface GroupBucket {
  id: string
  rawName: string
  label: string
  order: number
  cardinality: Cardinality | null
  tags: BucketTag[]
}

export interface GroupDiag {
  /** 组 id 与标签 groupId 完全相等（同类型）的次数 */
  byId: number
  /** 转成数值后相等（2026-11-27 新增：主通道） */
  byNum: number
  /** 靠本地静态表兜底的次数 */
  byMap: number
  /** 仍归不进去的标签数 */
  unmapped: number
  /** 本次读到的组数 / 标签数 */
  groups: number
  tags: number
  /** 读取完成时间（ISO），用于「扫描后是否更新」的可见证据 */
  at: string
}

/** 取数组字段（多候选 + 兜底），避免取不到就静默变空 */
function pickArray<T>(...names: string[]): (page: unknown) => T[] {
  return (page: unknown): T[] => {
    if (!page || typeof page !== 'object') return []
    const obj = page as Record<string, unknown>
    for (const n of names) {
      if (Array.isArray(obj[n])) return obj[n] as T[]
    }
    for (const [k, v] of Object.entries(obj)) {
      if (Array.isArray(v) && !/cursor/i.test(k)) return v as T[]
    }
    for (const v of Object.values(obj)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const inner of Object.values(v as Record<string, unknown>)) {
          if (Array.isArray(inner)) return inner as T[]
        }
      }
    }
    return []
  }
}

async function fetchAll<T>(
  listFn: (opts: { limit?: number; cursor?: string }) => Promise<{ nextCursor?: string | null }>,
  pick: (page: unknown) => T[],
): Promise<T[]> {
  const out: T[] = []
  let cursor: string | undefined
  let guard = 0
  do {
    const page = await listFn({ limit: 200, cursor })
    out.push(...(pick(page) ?? []))
    cursor = page.nextCursor ?? undefined
    if (++guard > 300) break
  } while (cursor)
  return out
}

/**
 * 用数值找组：宿主给的大整数 id 在双精度下精确，转成数字比就对了。
 * 若宿主哪天又做了二次取整（末几位变 0），退一步用 ≤128 的容差，但**必须唯一命中**
 * 才认，避免把标签塞进隔壁组。
 */
function matchByNumber(groups: TagGroup[], gid: unknown): string | null {
  if (gid == null) return null
  const n = typeof gid === 'number' ? gid : Number(gid)
  if (!Number.isFinite(n)) return null

  const exact = groups.filter((g) => Number(g.id) === n)
  if (exact.length === 1) return String(exact[0].id)

  const near = groups.filter((g) => Math.abs(Number(g.id) - n) <= 128)
  if (near.length === 1) return String(near[0].id)
  return null
}

/**
 * 拉取标签组与标签并归组。
 * 归组策略（按可靠性依次尝试）：
 *   1. groupId 与组 id 完全相等（同类型）
 *   2. groupId 转数值后相等 —— 主通道（大整数在 double 下精确）
 *   3. 标签名 → 本地静态表 TAG_TO_GROUP（2026-10-12 快照，仅兜底）
 *   4. 都不中 → 进「未归类」（保留真实 id，仍可筛选）
 */
export async function loadGroupsAndTags(): Promise<{ buckets: GroupBucket[]; diag: GroupDiag }> {
  const groups = await fetchAll<TagGroup>(
    (opts) => pixcall.tagGroups.list<TagGroup>(opts),
    pickArray<TagGroup>('tagGroups', 'groups'),
  )
  const tags = await fetchAll<Tag>((opts) => pixcall.tags.list<Tag>(opts), pickArray<Tag>('tags'))

  const byName = new Map<string, TagGroup>()
  for (const g of groups) byName.set(g.name, g)

  const assigned = new Map<string, BucketTag[]>()
  let byId = 0
  let byNum = 0
  let byMap = 0
  const unmapped: BucketTag[] = []

  const put = (gid: string, tag: BucketTag) => {
    const list = assigned.get(gid)
    if (list) list.push(tag)
    else assigned.set(gid, [tag])
  }

  for (const t of tags) {
    const raw = t as unknown as Record<string, unknown>
    const bucket: BucketTag = { name: t.name, id: String(t.id), pinyin: raw.pinyin as string | undefined }

    let hit: string | null = null
    const gidAny = raw.groupId

    if (gidAny != null) {
      const same = groups.find((g) => (g.id as unknown) === gidAny)
      if (same) {
        hit = String(same.id)
        byId += 1
      } else {
        const numHit = matchByNumber(groups, gidAny)
        if (numHit) {
          hit = numHit
          byNum += 1
        }
      }
    }

    if (!hit) {
      const gname = TAG_TO_GROUP[t.name]
      if (gname) {
        const g = byName.get(gname)
        if (g) {
          hit = String(g.id)
          byMap += 1
        }
      }
    }

    if (hit) put(hit, bucket)
    else unmapped.push(bucket)
  }

  const buckets: GroupBucket[] = groups.map((g) => ({
    id: String(g.id),
    rawName: g.name,
    label: parseGroupLabel(g.name),
    order: parseGroupOrder(g.name),
    cardinality: parseCardinality(g.name),
    tags: (assigned.get(String(g.id)) ?? []).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')),
  }))

  if (unmapped.length > 0) {
    buckets.push({
      id: '__unmapped__',
      rawName: '未归类',
      label: '未归类',
      order: Number.MAX_SAFE_INTEGER,
      cardinality: null,
      tags: unmapped.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')),
    })
  }

  return {
    buckets: buckets.sort((a, b) => a.order - b.order),
    diag: {
      byId,
      byNum,
      byMap,
      unmapped: unmapped.length,
      groups: groups.length,
      tags: tags.length,
      at: new Date().toISOString(),
    },
  }
}
