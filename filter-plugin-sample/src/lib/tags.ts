/*
 * 标签名规范化 + 标签库整理（2026-12-01 v0.7.1 新增）
 *
 * 起因（用户 2026-12-01 报的真实问题）：
 *   ① 从标签库点选一个已有标签打标，结果库里多出一个**同名标签**；
 *   ② 标签名里的冒号「：」希望统一改成短横线「-」。
 *
 * ① 的根因不在宿主，在打标签链路：面板点选时明明拿到了 tag.id，提交时却只把「名字」递出去，
 *    App 再拿名字回头问宿主要 id，问不到就退化成「按名字写、让宿主顺手新建」→ 于是复制。
 *    修法见 `caps.addTags`：认 id，不认名字。
 *
 * ② 的硬约束：SDK 的 `pixcall.tags` 只有 list / listSelected / getAll / getById / getByName / create，
 *    **没有 update、没有 delete**。所以「给已有标签改名」做不到，只能：
 *    新建规范名 → 把图逐条改挂过去 → 旧标签变成 0 张的空壳（由用户在主程序里删）。
 *    这套「搬家」逻辑与「同名合并」完全同构，所以两者合成一个「标签整理」入口。
 */

/** 全角「：」/半角「:」及其两侧空格 → 短横线；连续短横线、连续空格各压成一个；去掉首尾的短横线与空格 */
export function normalizeTagName(raw: string): string {
  return String(raw ?? '')
    .replace(/\s*[:：]\s*/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .replace(/^[-\s]+|[-\s]+$/g, '')
}

/** 名字里是否带冒号（全角或半角） */
export function hasColon(name: string): boolean {
  return /[:：]/.test(String(name ?? ''))
}

/**
 * 认出宿主自动加的后缀编号（2026-12-03 v0.7.10 新增）。
 *
 * 起因：宿主在**同一个标签组**里建同名标签时，不会拒绝，而是把后建的那个改名成
 * 「原名-（1）原名」「原名-（2）原名」……（用户实测：只见过这种形态，编号递增）。
 * 而在不同组 / 未分组时它不加后缀，两个标签就同名。
 *
 * 后果很反直觉：**同组重复反而识别不出来** —— 因为两个名字已经不一样了，
 * 老逻辑按"名字相等"判重，于是它们被当成两个正常标签，永远不会进待整理清单。
 *
 * 识别规则故意收紧（宁可不认，也不误伤真名）：
 *   · 必须是「A-（n）A」形，前后两段**完全相同**，中间是括号包着的纯数字；
 *   · 所以「店铺-1号店」「展柜-（2层）」这类真名不会被误认（后段不相等 / 不是纯数字）。
 *   · 「精致（1）」这种只有编号没有重复名字的，也不会被认（后段为空）。
 */
export function stripHostSuffix(raw: string): { base: string; n: string } | null {
  const s = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  const m = /^(.+?)[-\s]*[（(]\s*(\d+)\s*[）)]\s*(.+)$/.exec(s)
  if (!m) return null
  const base = m[1].trim()
  const tail = m[3].trim()
  if (!base || base !== tail) return null
  return { base, n: m[2] }
}

/** 名字是否"干净"：没有宿主后缀、没有冒号、首尾无空格 */
export function isCleanTagName(raw: string): boolean {
  const s = String(raw ?? '').trim()
  if (!s) return false
  if (stripHostSuffix(s)) return false
  return normalizeTagName(s) === s
}

/** 判重用的"主体名"：先剥宿主后缀，再做标点/空格规范化 */
export function tagBaseName(raw: string): string {
  const s = String(raw ?? '').trim()
  const st = stripHostSuffix(s)
  const base = st ? st.base : s
  return normalizeTagName(base) || base
}

/** 拍平后的一个标签（带上所属组名，纯粹为了在对话框里给人看） */
export interface TagRow {
  id: string
  name: string
  groupId: string | null
  groupName: string
}

export interface HygieneAction {
  /** dup = 同名重复（含宿主加的「原名-（1）原名」）；colon = 名字带冒号 */
  kind: 'dup' | 'colon'
  /** 整理后的统一名字（干净名，不带宿主后缀/冒号） */
  target: string
  /** 复用库里已有的目标标签时它的 id；为空表示要新建 */
  targetId: string | null
  /** 目标标签所在（或新建时将要挂到）的组；null = 未分组 */
  groupId: string | null
  /** 目标组的显示名，给对话框做副标题 */
  groupName: string
  /** 要被搬空的标签（id / 原名 / 本地统计到的张数）。复用目标本身不在里面 */
  movers: { id: string; name: string; count: number }[]
  /** 要搬的条目张数合计（本地统计，可能偏小 —— 见 countsKnown） */
  totalCount: number
  /** 复用的那个目标标签原名（等于 target 时说明名字本来就干净） */
  keepName: string | null
}

/**
 * 给「设置面板」用的精简清单（2026-12-03 v0.7.10）：
 * 那里只报数字的话，用户根本看不出是哪几个标签被判成重复 —— 直接逐条列出来。
 */
export interface HygieneItem {
  /** 旧名（可能多个） */
  from: string[]
  /** 整理后统一成这个名字 */
  to: string
  /** 要搬的张数 */
  count: number
  /** 目标组显示名（'未归类' 表示未分组） */
  group: string
  /** true = 库里还没有这个干净名，要新建 */
  isNew: boolean
}

export function hygieneItemsOf(plan: HygieneAction[]): HygieneItem[] {
  return plan.map((a) => ({
    from: a.movers.map((m) => m.name),
    to: a.target,
    count: a.totalCount,
    group: a.groupName,
    isNew: !a.targetId,
  }))
}

/**
 * 算出「需要整理的动作」。
 *
 * 分组键 = **主体名**（`tagBaseName`：剥掉宿主后缀 + 规范化冒号/空格）。
 * 这一步是 v0.7.10 的核心修复：
 *   「精致」「精致-（1）精致」「精致-（2）精致」现在会被归成同一组，
 *   而在修复前，后两个因为名字不相等被当成两个正常标签，永远不出现。
 *
 * ★ 保留谁（用户 2026-12-03 拍板）：
 *   1. **已分组的优先**（未分组的图要合并到已分组里去，不能反过来丢归类）；
 *   2. 都已分组但组不同 → **张数多的那个组**；
 *   3. 同组并列 → 名字干净的优先，再按标签库顺序。
 *   4. 若"名字干净"的那个只在未分组、而另有已分组的脏名标签 →
 *      **不回退到未分组**，而是新建干净名到已分组那组（用户要求"顺带改成干净名"）。
 *
 * @param rows        当前标签表（拍平）
 * @param countByTag  每个标签在本地数据里命中多少张（拿不到就给 0）
 * @param countsKnown 本地是否有数据（没扫描过 = false）
 *
 * 关于 countsKnown：标签删不掉，合并完旧标签会变成 0 张的空壳**仍然留在库里**。
 * 如果不管张数，"有同名标签"这个条件永远成立 → 提示条永远消不掉、点整理又没图可搬。
 * 所以有数据时把「0 张」的动作直接剔除（它们只剩空壳，该由用户去主程序删）；
 * 没数据时不剔除（否则用户连合并入口都看不到）。
 */
export function planHygiene(
  rows: TagRow[],
  countByTag: Map<string, number>,
  countsKnown = false,
): HygieneAction[] {
  const buckets = new Map<string, TagRow[]>()
  const order = new Map<string, number>()
  rows.forEach((r, i) => {
    if (!order.has(r.id)) order.set(r.id, i)
  })

  for (const r of rows) {
    const name = String(r.name ?? '').trim()
    if (!name) continue
    const key = tagBaseName(name) || name
    const list = buckets.get(key)
    if (list) list.push(r)
    else buckets.set(key, [r])
  }

  const cnt = (id: string) => countByTag.get(id) ?? 0
  /** 越小越该保留：已分组 > 张数多 > 名字干净 > 标签库里靠前 */
  const rank = (r: TagRow, target: string): number[] => [
    r.groupId ? 0 : 1,
    -cnt(r.id),
    isCleanTagName(r.name) && r.name.trim() === target ? 0 : 1,
    order.get(r.id) ?? 1e9,
  ]
  const best = (list: TagRow[], target: string): TagRow =>
    list.reduce((a, b) => {
      const ra = rank(a, target)
      const rb = rank(b, target)
      for (let i = 0; i < ra.length; i += 1) if (ra[i] !== rb[i]) return ra[i] < rb[i] ? a : b
      return a
    })

  const out: HygieneAction[] = []
  for (const [target, list] of buckets) {
    // 可以直接复用的：名字已经等于干净名，且本身不带后缀/冒号
    const reusable = list.filter((r) => isCleanTagName(r.name) && r.name.trim() === target)
    const grouped = list.filter((r) => Boolean(r.groupId))

    let keeper: TagRow | null = null
    const groupedReusable = reusable.filter((r) => r.groupId)
    if (groupedReusable.length > 0) {
      keeper = best(groupedReusable, target)
    } else if (reusable.length > 0 && grouped.length === 0) {
      // 大家都未分组 → 没有"合并到已分组"可言，就地复用干净名那个
      keeper = best(reusable, target)
    }
    // 其余情况（干净名只在未分组、但另有已分组的重复标签）→ keeper 留空 = 新建到已分组那组

    // 目标组：有 keeper 跟 keeper；否则跟"最该保留的那个已分组标签"
    const anchor = keeper ?? (grouped.length > 0 ? best(grouped, target) : best(list, target))

    const moverRows = list.filter((r) => r.id !== keeper?.id)
    if (moverRows.length === 0) continue
    const movers = moverRows.map((r) => ({ id: r.id, name: r.name, count: cnt(r.id) }))
    const totalCount = movers.reduce((n, m) => n + m.count, 0)
    // 有本地数据时，0 张 = 已经是空壳，没有可搬的东西
    if (countsKnown && totalCount === 0) continue
    out.push({
      kind: list.some((r) => hasColon(r.name)) || hasColon(target) ? 'colon' : 'dup',
      target,
      targetId: keeper ? keeper.id : null,
      groupId: anchor.groupId,
      groupName: anchor.groupName,
      movers,
      totalCount,
      keepName: keeper ? keeper.name : null,
    })
  }
  // 张数多的先做：万一中途中断，影响面最大的先解决
  out.sort((a, b) => b.totalCount - a.totalCount || a.target.localeCompare(b.target, 'zh-CN'))
  return out
}
