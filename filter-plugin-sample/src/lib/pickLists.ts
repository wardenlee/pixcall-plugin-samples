/*
 * 多个挑选单（v0.7.39，用户 2026-12-16 定：「1 后者；2 可以；3 按推荐」）
 *
 * 模型：
 *   PickStore = { activeId, lists: [{ id, name, ids }] }
 *     · 每个挑选单 = 独立 id + 可改名称 + 图片 id 集合（同一张图可同时在多个单里）
 *     · 同一时间只有一个「当前挑选单」：Q / 右键加入 / 挑选单视图/顶栏徽标都作用它
 *     · 至少保留 1 个、最多 20 个（MAX_PICK_LISTS）
 *     · 空名无效（trim 后为空 → 不改）；允许重名（靠 id 区分）
 * 迁移：旧版单一挑选单存在 storage 的 `picklist`（string[]）；新键 `picklists` 不存在时
 *   把旧列表变成第一个挑选单「挑选单」（名称可改），并写回新键。
 *
 * 这里全是纯函数（不碰 SDK / React），e2e 通过界面与 storage 验证。
 */

export interface PickListDef {
  id: string
  name: string
  ids: string[]
}

export interface PickStore {
  activeId: string
  lists: PickListDef[]
  /**
   * v0.7.45（用户确认：A 并排显示只显示勾选的 / 记住）：
   * 挑选单视图里「并排显示」的挑选单 id 列表（可多选；空数组 = 都不显示，视图给提示）。
   * 旧数据没有这个字段 → normalize 默认 [activeId]（只显示当前单，保持老观感）。
   */
  shown: string[]
}

export const MAX_PICK_LISTS = 20
export const DEFAULT_PICK_NAME = '挑选单'

export function defaultPickStore(): PickStore {
  return { activeId: 'pl1', lists: [{ id: 'pl1', name: DEFAULT_PICK_NAME, ids: [] }], shown: ['pl1'] }
}

/** 旧版单挑选单 → 新的多挑选单结构（旧数据不丢） */
export function migratePickStore(legacyIds: string[]): PickStore {
  return {
    activeId: 'pl1',
    lists: [{ id: 'pl1', name: DEFAULT_PICK_NAME, ids: Array.isArray(legacyIds) ? legacyIds.map(String) : [] }],
    shown: ['pl1'],
  }
}

/** 从 storage 读出来的脏值兜底：坏数据回默认；至少 1 个；最多 20 个；id/名称/ids 都修；activeId 不存在兜回第一个 */
export function normalizePickStore(v: unknown): PickStore {
  if (!v || typeof v !== 'object') return defaultPickStore()
  const o = v as Record<string, unknown>
  const rawLists = Array.isArray(o.lists) ? o.lists : []
  const seen = new Set<string>()
  const lists: PickListDef[] = []
  let n = 0
  for (const item of rawLists) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    n += 1
    let id = typeof r.id === 'string' && r.id ? r.id : `pl${n}`
    while (seen.has(id)) id = `${id}_${n}`
    seen.add(id)
    const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim() : DEFAULT_PICK_NAME
    const ids = Array.isArray(r.ids) ? r.ids.map(String) : []
    lists.push({ id, name, ids })
    if (lists.length >= MAX_PICK_LISTS) break
  }
  if (lists.length === 0) return defaultPickStore()
  const activeId = typeof o.activeId === 'string' && lists.some((l) => l.id === o.activeId) ? o.activeId : lists[0].id
  /* v0.7.45：shown 持久化。旧数据没有该字段 → 默认只显示当前单；数组存在时按原样清洗（允许空数组 = 一个都不显示） */
  let shown: string[]
  if (Array.isArray(o.shown)) {
    shown = []
    for (const x of o.shown) {
      if (typeof x === 'string' && lists.some((l) => l.id === x) && !shown.includes(x)) shown.push(x)
    }
  } else {
    shown = [activeId]
  }
  return { activeId, lists, shown }
}

export function activePickListOf(store: PickStore): PickListDef {
  return store.lists.find((l) => l.id === store.activeId) ?? store.lists[0]
}

/** 新建的默认名：按现有个数顺延「挑选单 2」「挑选单 3」…（第一个默认叫「挑选单」，改名后新建仍从 2 起，避开重名） */
export function nextPickListName(lists: PickListDef[]): string {
  const names = new Set(lists.map((l) => l.name))
  let n = lists.length + 1
  while (names.has(`挑选单 ${n}`)) n += 1
  return `挑选单 ${n}`
}

export function nextPickListId(lists: PickListDef[]): string {
  let max = 0
  for (const l of lists) {
    const m = /^pl(\d+)$/.exec(l.id)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `pl${max + 1}`
}

/** 新建一个空挑选单并设为当前；已满 20 个时原样返回（调用方比较引用判断成功） */
export function addPickList(store: PickStore): PickStore {
  if (store.lists.length >= MAX_PICK_LISTS) return store
  const item: PickListDef = { id: nextPickListId(store.lists), name: nextPickListName(store.lists), ids: [] }
  /* v0.7.45：新建即当前 → 并排显示也跟着只显示这个新单（与「当前单唯一」口径一致） */
  return { activeId: item.id, lists: [...store.lists, item], shown: [item.id] }
}

/**
 * v0.7.65：按用户输入的名字新建一个挑选单并设为当前（挑选单面板「＋ 新建挑选单…」用）。
 * 与 addPickList 的区别只有名字：这里用调用方给的名字（trim 后为空 / 已满 20 个 → 原样返回）。
 */
export function addPickListNamed(store: PickStore, rawName: string): PickStore {
  if (store.lists.length >= MAX_PICK_LISTS) return store
  const name = rawName.trim()
  if (!name) return store
  const item: PickListDef = { id: nextPickListId(store.lists), name, ids: [] }
  return { activeId: item.id, lists: [...store.lists, item], shown: [item.id] }
}

/** 改名：trim 后为空 → 不改（原样返回） */
export function renamePickList(store: PickStore, id: string, raw: string): PickStore {
  const name = raw.trim()
  if (!name) return store
  const cur = store.lists.find((l) => l.id === id)
  if (!cur || cur.name === name) return store
  return { ...store, lists: store.lists.map((l) => (l.id === id ? { ...l, name } : l)) }
}

/** 删除：只剩 1 个时不许删（原样返回）；删的是当前 → 当前改为剩下的第一个 */
export function deletePickList(store: PickStore, id: string): PickStore {
  if (store.lists.length <= 1) return store
  if (!store.lists.some((l) => l.id === id)) return store
  const lists = store.lists.filter((l) => l.id !== id)
  const activeId = store.activeId === id ? lists[0].id : store.activeId
  const wasShown = store.shown.includes(id)
  let shown = store.shown.filter((x) => x !== id && lists.some((l) => l.id === x))
  if (wasShown && shown.length === 0) shown = [activeId]
  return { activeId, lists, shown }
}

export function setActivePickList(store: PickStore, id: string): PickStore {
  if (!store.lists.some((l) => l.id === id)) return store
  const shown = store.shown.includes(id) ? store.shown : [...store.shown, id]
  if (store.activeId === id && shown === store.shown) return store
  return { ...store, activeId: id, shown }
}

/** v0.7.45：顶部按钮「点名称」= 只看这一单并设为当前挑选单（同样重置并排显示为只显示它） */
export function focusPickList(store: PickStore, id: string): PickStore {
  if (!store.lists.some((l) => l.id === id)) return store
  if (store.activeId === id && store.shown.length === 1 && store.shown[0] === id) return store
  return { ...store, activeId: id, shown: [id] }
}

/** v0.7.45：顶部按钮前小方框 = 只改「是否并排显示」（勾/取消），不改当前挑选单 */
export function toggleShownPickList(store: PickStore, id: string): PickStore {
  if (!store.lists.some((l) => l.id === id)) return store
  const has = store.shown.includes(id)
  return { ...store, shown: has ? store.shown.filter((x) => x !== id) : [...store.shown, id] }
}

/** 改当前挑选单的图片集合 */
export function setActivePickIds(store: PickStore, updater: (ids: string[]) => string[]): PickStore {
  const cur = activePickListOf(store)
  return { ...store, lists: store.lists.map((l) => (l.id === cur.id ? { ...l, ids: updater(l.ids) } : l)) }
}

/** v0.7.45：改「指定挑选单」的图片集合（不一定是当前单；并排/右键子菜单按单操作时用） */
export function setPickIds(store: PickStore, id: string, updater: (ids: string[]) => string[]): PickStore {
  const cur = store.lists.find((l) => l.id === id)
  if (!cur) return store
  const nextIds = updater(cur.ids)
  if (nextIds === cur.ids) return store
  return { ...store, lists: store.lists.map((l) => (l.id === id ? { ...l, ids: nextIds } : l)) }
}

export function addIdsToPickList(store: PickStore, id: string, ids: string[]): PickStore {
  return setPickIds(store, id, (prev) => {
    const add = ids.filter((x) => !prev.includes(x))
    return add.length === 0 ? prev : [...prev, ...add]
  })
}

export function removeIdsFromPickList(store: PickStore, id: string, ids: string[]): PickStore {
  return setPickIds(store, id, (prev) => {
    const next = prev.filter((x) => !ids.includes(x))
    return next.length === prev.length ? prev : next
  })
}

export function clearPickList(store: PickStore, id: string): PickStore {
  return setPickIds(store, id, (prev) => (prev.length === 0 ? prev : []))
}
