/*
 * 文件夹树工具（纯函数，无 SDK 依赖）
 *
 * ★ 2026-10-22 修 Bug：以前「含子文件夹」拿条目表建父子关系，
 *   而条目表里没有文件夹 ⇒ BFS 只走一层，子文件夹全丢。
 *   现在父子关系一律来自宿主 folders.list（唯一真相）。
 */

import type { FolderInfo, MediaEntry } from './media'

export interface FolderTree {
  byId: Map<string, FolderInfo>
  /** parentId（'' = 顶层）→ 子文件夹（顺序由 buildFolderTree 的 sort 决定，v0.7.35 起可切） */
  children: Map<string, FolderInfo[]>
}

/* ══════════════ v0.7.35：范围面板文件夹排序 ══════════════
 *
 * 用户 2026-12-16 定：
 *   · 默认「主程序顺序」= 沿用宿主 folders.list 返回的先后，插件不重排（v0.7.34 以前固定按名称升序）
 *   · 可切「手动顺序」= 宿主 Folder.ranking（主程序手动拖动排序用的键）
 *   · 可切「名称」「数量（fileCount，宿主给的含子孙数）」并可切 升 / 降
 *   · v0.7.37 加「最近」；v0.7.38 起「最近」改用「最近操作印象」记录：看过 / 对比过 / 加入挑选单 / 加入看板 /
 *     打过标签的图片所在文件夹（连同整条上级路径）；最近操作过的在前；没操作过的按宿主顺序排后面；无方向
 *   · 不做「命中数」排序（会随筛选变，找夹时反而跳）
 * 排序**只影响同一层兄弟文件夹的先后**：父子层级、筛选结果、已选范围都不变。
 */

export type FolderSortKey = 'host' | 'manual' | 'recent' | 'name' | 'count'
export type FolderSortDir = 'asc' | 'desc'
export interface FolderSort {
  key: FolderSortKey
  dir: FolderSortDir
}

export const DEFAULT_FOLDER_SORT: FolderSort = { key: 'host', dir: 'asc' }

/** 从 storage 读出的脏值兜回默认：不认识的 key/dir 一律当「主程序顺序 · 升序」 */
export function normalizeFolderSort(v: unknown): FolderSort {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const key: FolderSortKey =
    o.key === 'manual' || o.key === 'recent' || o.key === 'name' || o.key === 'count' ? o.key : 'host'
  const dir: FolderSortDir = o.dir === 'desc' ? 'desc' : 'asc'
  return { key, dir }
}

/** 点排序按钮后的下一个状态：换一枚 → 用它的默认方向；点已选中的这枚 → 名称/数量切升↔降（主程序/手动/最近无方向） */
export function nextFolderSort(cur: FolderSort, key: FolderSortKey): FolderSort {
  if (cur.key === key) {
    if (key === 'host' || key === 'manual' || key === 'recent') return cur
    return { key, dir: cur.dir === 'asc' ? 'desc' : 'asc' }
  }
  // 首次点「数量」= 从多到少（找图多的夹）；其余首次 = 升序
  return { key, dir: key === 'count' ? 'desc' : 'asc' }
}

/** ranking 比较：数字串按数值比（'2' < '10'），没有 ranking 的一律排最后 */
function compareRanking(a: FolderInfo, b: FolderInfo, sign: number): number {
  const x = (a.ranking ?? '').trim()
  const y = (b.ranking ?? '').trim()
  if (!x && !y) return 0
  if (!x) return 1
  if (!y) return -1
  return sign * x.localeCompare(y, 'zh-CN', { numeric: true })
}

/** v0.7.38：图片所在文件夹 + 整条上级路径（直接夹在前、逐级往上；树里不存在的 id 截断） */
export function folderChain(tree: FolderTree, folderId: string): string[] {
  const out: string[] = []
  let cur = folderId
  let guard = 0
  while (cur && guard++ < 64) {
    const f = tree.byId.get(cur)
    if (!f) break
    out.push(f.id)
    cur = f.parentId
  }
  return out
}

/**
 * v0.7.38：把一批文件夹（按图片顺序、每条已展开整条路径）整体挪到「最近操作」记录最前：
 * 去重（保留首次出现）、上限 limit（超出丢最旧）。
 */
export function mergeRecentFolders(prev: string[], added: string[], limit: number): string[] {
  const front: string[] = []
  const seen = new Set<string>()
  for (const id of added) {
    if (!id || seen.has(id)) continue
    seen.add(id)
    front.push(id)
  }
  const rest = prev.filter((id) => !seen.has(id))
  return [...front, ...rest].slice(0, Math.max(1, limit))
}

/**
 * 同一层兄弟排序（纯函数；Array.prototype.sort 是稳定排序 → 同值保持传入顺序 = 宿主返回顺序）
 * v0.7.37：「最近」用 usedIds（v0.7.38 起 = 最近操作印象文件夹记录；index 越小 = 越近）；
 *          没在记录里的排在后面（保持宿主顺序）
 */
export function sortFolderList(list: FolderInfo[], sort: FolderSort, usedIds: string[] = []): FolderInfo[] {
  if (list.length < 2) return list
  if (sort.key === 'host') return list
  const out = list.slice()
  if (sort.key === 'recent') {
    const rank = new Map<string, number>()
    for (let i = 0; i < usedIds.length; i++) if (!rank.has(usedIds[i])) rank.set(usedIds[i], i)
    out.sort((a, b) => {
      const ra = rank.get(a.id)
      const rb = rank.get(b.id)
      if (ra == null && rb == null) return 0
      if (ra == null) return 1
      if (rb == null) return -1
      return ra - rb
    })
    return out
  }
  const sign = sort.dir === 'desc' ? -1 : 1
  if (sort.key === 'manual') out.sort((a, b) => compareRanking(a, b, sign))
  else if (sort.key === 'name') out.sort((a, b) => sign * a.name.localeCompare(b.name, 'zh-CN'))
  else out.sort((a, b) => sign * (a.fileCount - b.fileCount))
  return out
}

export function buildFolderTree(
  folders: FolderInfo[],
  sort: FolderSort = DEFAULT_FOLDER_SORT,
  usedIds: string[] = [],
): FolderTree {
  const byId = new Map<string, FolderInfo>()
  for (const f of folders) byId.set(f.id, f)

  const children = new Map<string, FolderInfo[]>()
  for (const f of folders) {
    // 父 id 指向一个不存在的文件夹（或自身）时，视为顶层，避免整棵树蒸发
    const parent = f.parentId && byId.has(f.parentId) && f.parentId !== f.id ? f.parentId : ''
    const list = children.get(parent)
    if (list) list.push(f)
    else children.set(parent, [f])
  }
  for (const [parent, list] of children) children.set(parent, sortFolderList(list, sort, usedIds))
  return { byId, children }
}

/* ══════════════ v0.7.67：文件夹拖拽移动 ══════════════ */

/** 拖拽文件夹专用的数据类型（与图片拖拽 ENTRY_DRAG_MIME 区分，dragover/drop 各走各的分支） */
export const FOLDER_DRAG_MIME = 'application/x-pixcall-folders'

export interface FolderMoveCheck {
  /** 真正要移动的文件夹 id（已去掉「本来就在目标里」的和被已选祖先带上的子夹） */
  ok: string[]
  /** 本来就在目标文件夹里、不用动的 */
  already: string[]
  /** 非空 = 整次拖拽不允许（直接当提示文案用） */
  blocked: string
}

/**
 * 判断「把 ids 这批文件夹移到 targetId」能不能做。
 *   · 库根文件夹不能移动
 *   · 不能移到它自己里面 / 它自己的子文件夹里（任一被拖夹是目标本身或目标的祖先 → 整次拒绝）
 *   · 本来就在目标夹里的跳过；一个都不用动 → blocked「已经在这个文件夹里了」
 * 同时被选中的「父夹 + 子夹」只算父夹（子夹跟着父夹一起搬走，见 topLevelIds）。
 */
export function checkFolderMove(
  tree: FolderTree,
  ids: string[],
  targetId: string,
  rootFolderId: string | null,
): FolderMoveCheck {
  const uniq = [...new Set(ids.filter(Boolean))]
  if (!targetId) return { ok: [], already: [], blocked: '没有落到文件夹上' }
  if (uniq.length === 0) return { ok: [], already: [], blocked: '没有可移动的文件夹' }
  if (rootFolderId && uniq.includes(rootFolderId)) {
    return { ok: [], already: [], blocked: '库根文件夹不能移动' }
  }
  const tops = topLevelIds(tree, uniq)
  const targetAncestors = ancestorsOf(tree, targetId)
  for (const id of tops) {
    if (id === targetId) return { ok: [], already: [], blocked: '不能把文件夹移到它自己里面' }
    if (targetAncestors.includes(id)) return { ok: [], already: [], blocked: '不能把文件夹移到它自己的子文件夹里' }
  }
  const already: string[] = []
  const ok: string[] = []
  for (const id of tops) {
    const f = tree.byId.get(id)
    if (!f) continue
    if ((f.parentId || '') === targetId) already.push(id)
    else ok.push(id)
  }
  if (ok.length === 0) {
    return { ok: [], already, blocked: already.length > 0 ? '已经在这个文件夹里了' : '没有可移动的文件夹' }
  }
  return { ok, already, blocked: '' }
}

/** 自身 + 所有子孙文件夹 id（includeSub=false 时只返回自身） */
export function scopeFolderIds(tree: FolderTree, folderId: string, includeSub: boolean): Set<string> {
  const ids = new Set<string>([folderId])
  if (!includeSub) return ids
  const queue: string[] = [folderId]
  while (queue.length) {
    const cur = queue.shift() as string
    for (const child of tree.children.get(cur) ?? []) {
      if (!ids.has(child.id)) {
        ids.add(child.id)
        queue.push(child.id)
      }
    }
  }
  return ids
}

/** 面包屑路径：A / B / C */
export function folderPath(tree: FolderTree, folderId: string): string {
  const names: string[] = []
  let cur = tree.byId.get(folderId)
  let guard = 0
  while (cur && guard++ < 64) {
    names.unshift(cur.name)
    cur = cur.parentId ? tree.byId.get(cur.parentId) : undefined
  }
  return names.join(' / ')
}

/** 祖先 id 列表（不含自身，由近到远） */
export function ancestorsOf(tree: FolderTree, folderId: string): string[] {
  const out: string[] = []
  let cur = tree.byId.get(folderId)
  let guard = 0
  while (cur && cur.parentId && guard++ < 64) {
    out.push(cur.parentId)
    cur = tree.byId.get(cur.parentId)
  }
  return out
}

/** 一组文件夹的显示名：1 个用名字，多个用「N 个文件夹」 */
export function scopeNames(tree: FolderTree, ids: string[]): string {
  const top = topLevelIds(tree, ids)
  if (top.length === 0) return '全库'
  if (top.length === 1) return tree.byId.get(top[0])?.name ?? '已选文件夹'
  return `${top.length} 个文件夹`
}

/**
 * 折叠掉"有已选祖先"的冗余 id，只留最外层（v0.7.29）
 *
 * 为什么要它：勾「含子文件夹」后勾一个父夹，会把整棵子树也放进已选集合（这是**真值**要的：
 * 筛选要逐夹 BFS，见 scopeFolderIds）。但**显示层**得按"用户实际勾了几个独立范围"来数 ——
 * 否则勾一个父夹，顶栏胶囊会写成「2 个文件夹」、面板写「已选 2 个」，
 * 用户看着像自己多勾了一个（2026-12-14 加这条的起因）。
 */
export function topLevelIds(tree: FolderTree, ids: string[]): string[] {
  if (ids.length <= 1) return ids
  const have = new Set(ids)
  const out = ids.filter((id) => {
    let cur = tree.byId.get(id)?.parentId ?? ''
    let guard = 0
    while (cur && guard++ < 64) {
      if (have.has(cur)) return false // 祖先已被选 → 它是冗余项
      cur = tree.byId.get(cur)?.parentId ?? ''
    }
    return true
  })
  return out.length > 0 ? out : ids
}

/* ══════════════ 按文件夹归组（v0.7.0 从 FolderView 挪到这里） ══════════════ */

/**
 * 一个「文件夹卡片」：该文件夹 + 它里面的命中条目。
 * id === '' 表示「不在任何文件夹里」（库根散图），卡片名固定为「（不在文件夹中）」。
 */
export interface FolderBucket {
  id: string
  name: string
  path: string
  entries: MediaEntry[]
}

/**
 * 把命中结果按 parentId 归组成文件夹卡片。
 * 排序：命中数降序（用户 2026-11-27 选定），同数量按名称 —— 先找「料最多」的夹。
 *
 * ★ 为什么放在 lib 而不是组件里（v0.7.0）：
 *   右键菜单要算「选中的 N 个夹里一共有多少张」，App 必须拿到同一份分组结果；
 *   如果两边各算一次，一旦排序或分组口径不一致，「选中 3 个夹共 420 张」就会对不上。
 */
export function groupByFolder(entries: MediaEntry[], tree: FolderTree): FolderBucket[] {
  const map = new Map<string, MediaEntry[]>()
  for (const e of entries) {
    const key = e.parentId || ''
    const list = map.get(key)
    if (list) list.push(e)
    else map.set(key, [e])
  }
  const out: FolderBucket[] = []
  for (const [id, list] of map) {
    const info = id ? tree.byId.get(id) : undefined
    out.push({
      id,
      name: info?.name ?? (id ? `未知文件夹（${id.slice(-6)}）` : '（不在文件夹中）'),
      path: id ? folderPath(tree, id) || info?.name || id : '库根',
      entries: list,
    })
  }
  out.sort((a, b) => b.entries.length - a.entries.length || a.name.localeCompare(b.name, 'zh-CN'))
  return out
}

export interface FlatFolder {
  folder: FolderInfo
  depth: number
}

/** 按树展开成可渲染的一维列表 */
export function flattenFolders(tree: FolderTree): FlatFolder[] {
  const out: FlatFolder[] = []
  const walk = (parentId: string, depth: number, guard: number) => {
    if (guard > 64) return
    for (const f of tree.children.get(parentId) ?? []) {
      out.push({ folder: f, depth })
      walk(f.id, depth + 1, guard + 1)
    }
  }
  walk('', 0, 0)
  return out
}

/**
 * v0.7.43（用户确认「1 乙；2 乙；3 甲；4 可以」）：
 * 文件夹树的显示顺序（深度优先：父夹在前、紧跟子夹）→ 每个文件夹的序号。
 * 文件排序叠加用的是这个序号：序号小的文件夹里的图片排在前面；
 * 面板里切「名称/数量/最近/手动」或方向箭头，树顺序变 → 这里跟着变。
 */
export function folderOrderMap(tree: FolderTree): Map<string, number> {
  const rank = new Map<string, number>()
  flattenFolders(tree).forEach((x, i) => rank.set(x.folder.id, i))
  return rank
}

/**
 * 按文件夹显示顺序**稳定排序**条目（同夹内保持原顺序；找不到所属夹的——含库根散图——排最后）。
 * 只在文件夹排序不是「主程序」时用（主程序保持原有文件顺序不变）。
 */
export function sortEntriesByFolderOrder<T extends { parentId?: string | null }>(
  entries: T[],
  rank: Map<string, number>,
): T[] {
  return entries
    .map((e, i) => {
      const r = rank.get(e.parentId || '')
      return { e, i, r: r === undefined ? Number.MAX_SAFE_INTEGER : r }
    })
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.e)
}

/** 搜索过滤：命中项 + 它的所有祖先都保留，避免树被切断 */
export function filterFlatFolders(flat: FlatFolder[], query: string): FlatFolder[] {
  const q = query.trim().toLowerCase()
  if (!q) return flat
  const keep = new Set<number>()
  flat.forEach((item, i) => {
    if (!item.folder.name.toLowerCase().includes(q)) return
    keep.add(i)
    // 沿 depth 回找祖先
    let depth = item.depth - 1
    for (let j = i - 1; j >= 0 && depth >= 0; j--) {
      if (flat[j].depth === depth) {
        keep.add(j)
        depth -= 1
      }
    }
  })
  return flat.filter((_, i) => keep.has(i))
}

/* ══════════════ v0.7.64：文件夹改名（名字校验） ══════════════
 *
 * 2026-12-31 真机探针（宿主内部 RPC update_entry {id,name}）查实：
 *   · 宿主对非法名字**不报错**，而是悄悄改成别的 —— 空名/纯空格 → 「Untitled Entry」；
 *     `a/b`、`a:b` → `a_b`（非法字符换成下划线）；首尾空格被裁掉；同级重名 → 硬盘上自动加 `-(1)`。
 *   · 改名后硬盘上的文件夹目录 200~500ms 内跟着改名（真文件夹，不是虚拟分类）。
 * 所以插件这边必须**先自己拦**：不然用户打了带 `/` 的名字，界面显示成功、看到的却是 `a_b`，
 * 会以为插件没改成。
 */

/** 文件夹名的绝对规则（不含「与原名相同」与重名判断）：返回 '' = 可以；否则给用户看的原因 */
export function folderNameIssue(raw: string, siblings: string[] = []): string {
  const nm = raw.trim()
  if (!nm) return '名字不能为空'
  if (/[\\/:*?"<>|]/.test(nm)) return '文件夹名不能包含 \\ / : * ? " < > | 这些字符（宿主会悄悄换成下划线）'
  // 控制字符（含换行、制表符）
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(nm)) return '文件夹名不能包含换行或控制字符'
  if (nm === '.' || nm === '..') return '这个名字不能用'
  // Windows 文件名不区分大小写：同级已有「abc」时再改「ABC」硬盘上会撞名
  const dup = siblings.find((s) => s.toLowerCase() === nm.toLowerCase())
  if (dup) return `同级已有同名文件夹「${dup}」—— 换一个名字`
  return ''
}
