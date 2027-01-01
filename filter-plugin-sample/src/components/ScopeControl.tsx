/*
 * 范围控件（2026-10-23 需求①）
 *
 * 分裂按钮：
 *   · 主区：一键切换「已选文件夹 ⇄ 全库」
 *   · ▾：下拉面板 = 可折叠文件夹树 + **多选复选框（并集）** + 搜索 + 含子文件夹 + 最近使用
 *
 * 说明：宿主不提供「主界面当前文件夹」接口（只有勾选项），所以面板是范围的唯一自由入口；
 * 从左侧文件夹右键打开插件时会自动把该文件夹带进来。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { IconChevronDown, IconExpandDeep, IconFolder, IconLibrary, IconMenu } from './Icons'
import { ancestorsOf, flattenFolders, folderPath, FOLDER_DRAG_MIME, nextFolderSort, scopeFolderIds, scopeNames, topLevelIds, type FolderSort, type FolderSortKey, type FolderTree } from '../lib/folders'
import type { Scope } from '../lib/media'

export function ScopeControl({
  scope,
  tree,
  foldersLoaded,
  hostFolder,
  scopeCount,
  recentFolders,
  hasFullData,
  onToggle,
  onSelectAll,
  onToggleFolder,
  onSelectFolders,
  onReplaceFolders,
  onInvertFolders,
  onSetExclude,
  onRefreshFolders,
  onClearRecent,
  pinned = false,
  pinWidth = 360,
  pinSide = 'left',
  onPinWidth,
  folderSort,
  onChangeFolderSort,
  hitByFolder,
  scopeOnlyHit,
  onChangeScopeOnlyHit,
  pinnedFolders,
  onTogglePinnedFolder,
  expandedFolders,
  onSaveExpandedFolders,
  scopeSingle,
  onChangeScopeSingle,
  historyRows,
  arrowNavEnabled = false,
  dropTargetFolderId = null,
  onRowMenu,
  locateFolderId = null,
  locateEntryId = null,
  onRowDragStart,
  currentRowId = null,
}: {
  scope: Scope
  tree: FolderTree
  foldersLoaded: boolean
  /** 打开插件时宿主给的文件夹（从左侧文件夹右键唤起时） */
  hostFolder: { id: string; name: string } | null
  scopeCount: number
  recentFolders: string[]
  hasFullData: boolean
  onToggle: () => void
  onSelectAll: () => void
  onToggleFolder: (id: string) => void
  /** 批量勾选/取消（全选当前搜索结果用，追加语义） */
  onSelectFolders: (ids: string[], selected: boolean) => void
  /** 用给定 id 集合整体替换已选范围（全选当前搜索结果用，替换语义） */
  onReplaceFolders: (ids: string[]) => void
  /** 批量反选（只作用于传入的 id 集合） */
  onInvertFolders: (ids: string[]) => void
  /** v0.7.48：排除模式（全库 − ids）—— 反选的结果；传空数组 = 回到普通全库 */
  onSetExclude: (ids: string[]) => void
  onRefreshFolders: () => void
  onClearRecent: () => void
  /** v0.7.27：当前视图是否「常驻左侧」—— 由 App 按 settings 的 scopePin × scopePinViews[view] 算出 */
  pinned?: boolean
  /** v0.7.27：常驻宽度（px） */
  pinWidth?: number
  /** v0.7.27：拖完右边缘松手时提交新宽度（App 负责写进 settings） */
  onPinWidth?: (w: number) => void
  /** v0.7.35：文件夹排序（默认主程序顺序；点当前这枚切升/降） */
  folderSort: FolderSort
  onChangeFolderSort: (s: FolderSort) => void
  /** v0.7.49：每个文件夹「当前筛选命中数（含子树）」（位图结果派生） */
  hitByFolder: Map<string, number>
  /** v0.7.49：「只看有命中」开关（默认关、记住） */
  scopeOnlyHit: boolean
  onChangeScopeOnlyHit: (on: boolean) => void
  /** v0.7.49：置顶/收藏的文件夹 id（列表最上方单独一块；原位置保留） */
  pinnedFolders: string[]
  onTogglePinnedFolder: (id: string) => void
  /** v0.7.49：上次手动展开过的文件夹 id（跨重启记住） */
  expandedFolders: string[]
  onSaveExpandedFolders: (ids: string[]) => void
  /** v0.7.52：常驻位置（左 / 右） */
  pinSide?: 'left' | 'right'
  /** v0.7.52：「单选」开关（点文件夹只选它一个） */
  scopeSingle: boolean
  onChangeScopeSingle: (on: boolean) => void
  /** v0.7.52：历史区展开时显示的行数（2–30，来自设置） */
  historyRows: number
  /** v0.7.53：单选模式下 ↑/↓ 键盘切换文件夹是否可用（App 按「没有弹窗/看图/收起」算出来） */
  arrowNavEnabled?: boolean
  /** v0.7.63：拖拽图片悬停命中的目标夹 id → 该行高亮（根行/置顶行也按 id 命中） */
  dropTargetFolderId?: string | null
  /** v0.7.63：右键文件夹行（App 用来弹「粘贴到此文件夹」） */
  onRowMenu?: (e: ReactMouseEvent, id: string, name: string) => void
  /**
   * v0.7.66：看图视图当前选中/正在看的那张图片所在的文件夹 id → 自动展开祖先、滚到可见、加「定位」高亮。
   * 只做视觉定位：不改勾选/范围；被搜索/仅已选过滤掉时不动。null = 不定位。
   */
  locateFolderId?: string | null
  /** v0.7.72：当前选中/正在看的那张图的 entry id（定位触发信号 —— 同一夹里换一张图也要重新展开 + 滚动） */
  locateEntryId?: string | null
  /** v0.7.67：开始拖拽树里的某个文件夹行（一次拖一个；库根行不可拖） */
  onRowDragStart?: (id: string) => void
  /** v0.7.69：左侧树行「当前行」id（最近右键过的行，Delete 键删它里面的命中图）→ 行上加细紫虚线框提示 */
  currentRowId?: string | null
}) {
  /** v0.7.67：这一下 mousedown 是否落在复选框/展开按钮/星标上（落上了就不起拖，免得点控件手一抖变成拖文件夹） */
  const rowDownCtrlRef = useRef(false)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  /** 全选语义：替换（默认，把已选换成当前搜索结果）/ 追加（并入已选） —— v0.3.5 用户要求 */
  const [bulkMode, setBulkMode] = useState<'replace' | 'append'>('replace')
  /** 「只看已选」：列表只列已选中的文件夹（含不在当前搜索结果里的） */
  const [onlySelected, setOnlySelected] = useState(false)
  /** v0.7.52：「历史」展开（2 行 ↔ N 行）；不落盘，每次打开默认折叠 */
  const [historyOpen, setHistoryOpen] = useState(false)
  /* v0.7.49：展开状态初始 = 设置里记住的（上次手动点开过的）；打开面板时仍会补顶层 + 已选祖先 */
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(expandedFolders))
  const savedExpandedRef = useRef(expandedFolders)
  useEffect(() => {
    if (savedExpandedRef.current === expandedFolders) return
    savedExpandedRef.current = expandedFolders
    if (expandedFolders.length === 0) return
    setExpanded((prev) => {
      const next = new Set(prev)
      let added = false
      for (const id of expandedFolders) {
        if (!next.has(id)) {
          next.add(id)
          added = true
        }
      }
      return added ? next : prev
    })
  }, [expandedFolders])
  const wrapRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const bulkRef = useRef<HTMLInputElement>(null)

  /* ══ v0.7.27：常驻左侧 ══
     「常驻」和「下拉」是**同一个组件、同一份状态**，只换外形 ——
     刻意不渲染两个实例：否则 expanded（哪个夹展开了）会各记一份，两边看着不一样。 */
  const showPanel = open || pinned

  /* 拖宽：和右侧「文件信息」面板同一套做法 ——
     拖动过程中只改本地 dragW（纯渲染），**松手才 onPinWidth 上去**。
     原因：宽度最终落在 settings，而 settings 由一个 effect 全量写 storage，
     每 move 一次都提升到 App 会写几十次盘。 */
  const [dragW, setDragW] = useState<number | null>(null)
  const dragRef = useRef<{ x: number; w: number } | null>(null)
  const lastW = useRef(0)
  const PIN_MIN = 280
  const PIN_MAX = 640

  const onGripDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    lastW.current = 0
    dragRef.current = { x: e.clientX, w: dragW ?? pinWidth }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onGripMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const st = dragRef.current
    if (!st) return
    // v0.7.52：面板在左边 → 往右拖变宽；固定在右边 → 往左拖（dx 为负）变宽
    const dx = e.clientX - st.x
    const w = Math.max(PIN_MIN, Math.min(PIN_MAX, Math.round(st.w + (pinSide === 'right' ? -dx : dx))))
    lastW.current = w
    setDragW(w)
  }
  const onGripUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    dragRef.current = null
    if (lastW.current && onPinWidth) onPinWidth(lastW.current)
    setDragW(null)
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* 指针已经不在这个元素上了，忽略 */
    }
  }

  const flatAll = useMemo(() => flattenFolders(tree), [tree])
  const selected = useMemo(() => (scope.kind === 'folders' ? scope.ids : []), [scope])
  /**
   * v0.7.48（用户选 B）：「排除模式」= 全库 减去 若干最外层文件夹（含子树，看设置的含子文件夹）。
   * 由「反选」产生：{ kind:'all', exclude:[...], includeSub }
   */
  const excludeRaw = useMemo(() => (scope.kind === 'all' && scope.exclude ? scope.exclude : []), [scope])
  const isExclude = excludeRaw.length > 0
  const excludeInc = scope.kind === 'all' ? scope.includeSub !== false : true
  const excludeRawSet = useMemo(() => new Set(excludeRaw), [excludeRaw])
  /** 被排除覆盖的全部文件夹 id（排除夹自身 + 子树） */
  const excludeSet = useMemo(() => {
    if (!isExclude) return new Set<string>()
    const s = new Set<string>()
    for (const id of excludeRaw) for (const x of scopeFolderIds(tree, id, excludeInc)) s.add(x)
    return s
  }, [isExclude, excludeRaw, tree, excludeInc])
  /** 自己没被排除、但子树里有被排除的 → 显示半选（部分在范围里） */
  const excludeAncestors = useMemo(() => {
    const s = new Set<string>()
    if (!isExclude) return s
    for (const id of excludeRaw) for (const a of ancestorsOf(tree, id)) if (!excludeSet.has(a)) s.add(a)
    return s
  }, [isExclude, excludeRaw, excludeSet, tree])
  const excludeTop = useMemo(() => topLevelIds(tree, excludeRaw), [tree, excludeRaw])
  const selectedSet = useMemo(() => {
    if (scope.kind === 'folders') return new Set(selected)
    if (isExclude) {
      const s = new Set<string>()
      for (const f of flatAll) if (!excludeSet.has(f.folder.id)) s.add(f.folder.id)
      return s
    }
    return new Set<string>()
  }, [scope, selected, isExclude, flatAll, excludeSet])
  /**
   * v0.7.44（用户确认：1 甲 / 2 系统横杠 / 3 甲）：
   * 「半选（部分勾选）」= 自己没勾、但下面子孙里有已勾的文件夹（把每个已选夹的整条祖先链标出来）。
   * 自己已勾着的一律按「实勾」显示（甲口径：父夹自己勾着＝已勾，不显示半选）。
   */
  const partialSet = useMemo(() => {
    const s = new Set<string>()
    for (const id of selected) for (const a of ancestorsOf(tree, id)) s.add(a)
    for (const id of selected) s.delete(id)
    return s
  }, [tree, selected])
  /* v0.7.29：`selected` 里可能同时有父夹和被带上的子夹（真值需要），
     但「已选 N 个」「是否只选了一个」「结果内/结果外」都要按**最外层**数 ——
     否则勾一个父夹会显示成「已选 2 个」（2026-12-14）。 */
  const selectedTop = useMemo(() => topLevelIds(tree, selected), [tree, selected])
  const label =
    scope.kind === 'folders'
      ? scopeNames(tree, selected)
      : isExclude
        ? `全库 − ${scopeNames(tree, excludeRaw)}`
        : '全库'
  const path =
    scope.kind === 'folders'
      ? selectedTop.length === 1
        ? folderPath(tree, selectedTop[0]) || label
        : `${label}（并集）`
      : isExclude
        ? `整库 − 排除 ${scopeNames(tree, excludeRaw)}`
        : '整库'

  /** 当前「全选/反选」的作用集合：有搜索词 = 命中的文件夹；无搜索词 = 全部文件夹 */
  const bulkIds = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return flatAll.map((x) => x.folder.id)
    return flatAll.filter((x) => x.folder.name.toLowerCase().includes(q)).map((x) => x.folder.id)
  }, [flatAll, query])
  const allChecked = bulkIds.length > 0 && bulkIds.every((id) => selectedSet.has(id))
  const someChecked = bulkIds.some((id) => selectedSet.has(id))

  /** 已选拆成「结果内 / 结果外」：解决「全选结果 3 个、已选却有 5 个」看不见来源的问题 */
  const bulkSet = useMemo(() => new Set(bulkIds), [bulkIds])
  const inResults = useMemo(() => selectedTop.filter((id) => bulkSet.has(id)).length, [selectedTop, bulkSet])
  const outsideCount = selectedTop.length - inResults
  /** 「已选 1 个」而树里有 3 个框亮着 —— 差的就是被父夹带上的子夹，写出来才不会看着矛盾 */
  const carriedSub = selected.length - selectedTop.length
  /** 排除模式：被连带排除的子夹数（excludeSet 去掉最外层被排除的那些） */
  const carriedEx = excludeSet.size - excludeTop.length
  /** 行勾选态：排除模式下「在范围内=勾、被排除=未勾、有子孙被排除=半选」 */
  const rowState = (id: string): { on: boolean; partial: boolean } => {
    if (isExclude) {
      if (excludeSet.has(id)) return { on: false, partial: false }
      if (excludeAncestors.has(id)) return { on: false, partial: true }
      return { on: true, partial: false }
    }
    const on = selectedSet.has(id)
    return { on, partial: !on && partialSet.has(id) }
  }
  /** 行点击：单选模式=切换成只选它（再点唯一已选夹=取消）；普通模式走 onToggleFolder；排除模式就地改排除清单 */
  const clickRow = (id: string) => {
    if (scopeSingle) {
      const isOnlyThis = scope.kind === 'folders' && selectedTop.length === 1 && selectedTop[0] === id
      if (isOnlyThis) onSelectAll()
      else onReplaceFolders([id])
      return
    }
    if (!isExclude) {
      onToggleFolder(id)
      return
    }
    const exSet = new Set(excludeRaw)
    const sub = (fid: string) => scopeFolderIds(tree, fid, excludeInc)
    const st = rowState(id)
    if (st.partial) {
      /* 半选（有子孙被排除）→ 点击 = 全部包含：移除落在它子树里的排除项 */
      const inside = scopeFolderIds(tree, id, true)
      for (const e of [...exSet]) if (e === id || inside.has(e)) exSet.delete(e)
    } else if (!st.on) {
      /* 已排除：直接排除的 → 取消；被祖先排除的 → 取消那层祖先（整组恢复，子树排除表达不了"只留一个子夹"） */
      if (exSet.has(id)) exSet.delete(id)
      else {
        for (const e of excludeRaw) {
          if (sub(e).has(id)) {
            exSet.delete(e)
            break
          }
        }
      }
    } else {
      /* 当前在范围里 → 排除它（吞掉它下面已有的排除项，保持只存最外层） */
      const inside = sub(id)
      for (const e of [...exSet]) if (e !== id && inside.has(e)) exSet.delete(e)
      exSet.add(id)
    }
    onSetExclude([...exSet])
  }

  useEffect(() => {
    const el = bulkRef.current
    if (el) el.indeterminate = !allChecked && someChecked
  }, [allChecked, someChecked])

  /* v0.7.25：把「已选」抄进 ref。
     下面那个"打开面板就展开"的 effect 原来把 `selected` 写进了依赖数组 ——
     结果你每勾一个夹，它就重跑一次、把刚勾的夹自己塞进展开集合 → **一勾选，子目录就自动摊开**。 */
  const selectedRef = useRef(selected)
  useEffect(() => {
    selectedRef.current = selected
  }, [selected])

  // 打开面板：展开顶层 + 已选项的祖先
  //
  // ★ v0.7.25 修正：依赖从 `selected` 改成读 ref —— **只有"打开面板"（和文件夹列表刷新）时才做这一次**。
  //   勾选 / 取消勾选 / 全选 / 反选 / 只看已选 都不再改变展开状态；
  //   子目录从此只由左侧三角控制（用户要求："勾选某个目录时不要自动展开子目录，除非点击左侧三角图标"）。
  //   顺带修掉一个连带毛病：以前手动收起某个顶层夹后，只要再勾任何一个夹，它会被重新顶开。
  useEffect(() => {
    if (!showPanel) return
    const sel = selectedRef.current
    setExpanded((prev) => {
      const next = new Set(prev)
      for (const f of tree.children.get('') ?? []) next.add(f.id)
      for (const id of sel) {
        next.add(id)
        for (const a of ancestorsOf(tree, id)) next.add(a)
      }
      return next
    })
    // v0.7.27：常驻时**不自动聚焦搜索框** —— 否则一进看图焦点就落在输入框里，
    // 方向键/空格这些查看器快捷键全被吃掉，还容易误打成搜索词。
    if (pinned) return
    const t = window.setTimeout(() => searchRef.current?.focus(), 30)
    return () => window.clearTimeout(t)
  }, [showPanel, pinned, tree])

  useEffect(() => {
    // v0.7.27：常驻时不装"点外面就关 / Esc 就关" —— 常驻就是不该被关掉
    if (!showPanel || pinned) return
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [showPanel, pinned])

  /* v0.7.42（用户确认：甲单根 / 固定重置 / 搜索时三横线仍显示）：
     库根目录 = 树里**唯一的顶层文件夹**（宿主只返回一个根层夹时）；
     它左侧的三角换成三条横线，点一下固定「只看一级」：展开根 + 收拢所有更深子目录，再点也不收起根。
     多个顶层文件夹时没有唯一库根，全部仍用原来的三角。 */
  const topLevelFolders = tree.children.get('') ?? []
  const rootFolderId = topLevelFolders.length === 1 ? topLevelFolders[0].id : null

  const searching = query.trim().length > 0
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const out: { id: string; name: string; depth: number; fileCount: number; hasChildren: boolean }[] = []
    const walk = (parentId: string, depth: number, guard: number) => {
      if (guard > 64) return
      for (const f of tree.children.get(parentId) ?? []) {
        /* v0.7.49：「只看有命中」时，命中数为 0 的夹整枝跳过（子树命中是累加值 → 子孙必然也是 0） */
        if (scopeOnlyHit && (hitByFolder.get(f.id) ?? 0) <= 0) continue
        const kids = tree.children.get(f.id) ?? []
        const hit = !q || f.name.toLowerCase().includes(q)
        /* 搜索时库根行始终保留（即使用户搜的词不在根名里）—— 三横线按钮仍显示、可点，
           但点击只清后台展开状态；搜索结果的显示本来就不受 expanded 控制，不会被打乱 */
        const keepRoot = searching && rootFolderId !== null && depth === 0 && f.id === rootFolderId
        if (!searching || hit || keepRoot) {
          out.push({ id: f.id, name: f.name, depth, fileCount: f.fileCount, hasChildren: kids.length > 0 })
        }
        // 搜索时也展开命中项的祖先；普通模式按展开状态
        if (searching || expanded.has(f.id)) walk(f.id, depth + 1, guard + 1)
      }
    }
    walk('', 0, 0)
    return out.slice(0, 600)
  }, [tree, expanded, query, searching, rootFolderId, scopeOnlyHit, hitByFolder])

  /* v0.7.49：置顶/收藏的文件夹 —— 列表最上方单独一块（仅非搜索时显示；仍受「只看有命中」过滤） */
  const pinnedRows = useMemo(() => {
    if (searching) return [] as { id: string; name: string; depth: number; fileCount: number; hasChildren: boolean }[]
    const out: { id: string; name: string; depth: number; fileCount: number; hasChildren: boolean }[] = []
    for (const id of pinnedFolders) {
      if (id === rootFolderId) continue /* v0.7.50：库根固定在最上，不进置顶块（避免重复一行） */
      const f = tree.byId.get(id)
      if (!f) continue
      if (scopeOnlyHit && (hitByFolder.get(id) ?? 0) <= 0) continue
      out.push({ id: f.id, name: f.name, depth: 0, fileCount: f.fileCount, hasChildren: (tree.children.get(id) ?? []).length > 0 })
    }
    return out
  }, [searching, pinnedFolders, tree, scopeOnlyHit, hitByFolder, rootFolderId])

  /** v0.7.49：用户点展开/收起时提交并记进设置（打开面板自动补的展开不写盘） */
  const commitExpanded = (next: Set<string>) => {
    setExpanded(next)
    onSaveExpandedFolders([...next])
  }
  const toggleExpand = (id: string) => {
    const next = new Set(expanded)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    commitExpanded(next)
  }

  const resetToTopLevel = () => {
    commitExpanded(new Set(topLevelFolders.map((f) => f.id)))
  }
  /** A 态判定：当前展开状态是否「只展开了一级」——除顶层库根外，没有展开任何带子夹的深层文件夹（叶子 id 在不在展开集不影响显示） */
  const onlyFirstLevel = useMemo(() => {
    if (rootFolderId === null) return false
    const top = new Set(topLevelFolders.map((f) => f.id))
    for (const id of expanded) {
      if (top.has(id)) continue
      if ((tree.children.get(id) ?? []).length > 0) return false
    }
    return true
  }, [expanded, tree, topLevelFolders, rootFolderId])
  /** B 态：展开全部已勾选文件夹（以及它们的上级路径 + 顶层库根；与打开面板时的展开同一套口径） */
  const expandCheckedFolders = () => {
    const next = new Set<string>(topLevelFolders.map((f) => f.id))
    for (const id of selected) {
      next.add(id)
      for (const a of ancestorsOf(tree, id)) next.add(a)
    }
    commitExpanded(next)
  }
  /** v0.7.44（用户确认：4 是 / 5 可以 / 6 只换提示）：三横线在「只展开一级（A）」与「展开全部已勾选（B）」间切换 */
  const toggleRootExpand = () => {
    if (onlyFirstLevel) expandCheckedFolders()
    else resetToTopLevel()
  }

  /* ══════════════ v0.7.71：含孙文件夹的「展开到最底层」图标 ══════════════
     用户 2027-01-01：
       · 含孙文件夹（它的某个子文件夹自己还有子文件夹）的行，在原三角图标左侧的空位里加一个叠/嵌套双三角图标；
       · 点一下 = 把该夹子树（自身 + 子 + 孙 + 更深）全部展开到最底层；再点一次 = 折回展开前的状态（两态互切）；
       · 不占布局流（绝对定位）：现有三角、勾选框、文件夹名的位置与宽度都不变；
       · 库根行（三横线那行）不显示（用户 Q1 选 B）；置顶行有孙也显示、可点（Q2 甲）；搜索中隐藏（Q4 甲）；
       · 只改「展开/收起」显示，不改勾选/范围/筛选条件。 */
  /** 夹 id → 该夹子树里「有子夹」的节点（含自身）——只有这些节点的展开状态影响显示。
      只收录「含孙」的夹（自身有子夹，且某个子夹自己还有子夹）。 */
  const deepMap = useMemo(() => {
    const m = new Map<string, string[]>()
    const parents: string[] = []
    for (const f of tree.byId.values()) {
      let grand = false
      for (const c of tree.children.get(f.id) ?? []) {
        if ((tree.children.get(c.id) ?? []).length > 0) {
          grand = true
          break
        }
      }
      if (grand) parents.push(f.id)
    }
    for (const id of parents) {
      const out: string[] = []
      const stack: string[] = [id]
      let guard = 0
      while (stack.length > 0 && guard++ < 5000) {
        const cur = stack.pop() as string
        const kids = tree.children.get(cur) ?? []
        if (kids.length > 0) out.push(cur)
        for (const k of kids) stack.push(k.id)
      }
      m.set(id, out)
    }
    return m
  }, [tree])
  /** 展开到最底层那一刻的快照（prev = 点击前 / after = 展开后）——再点图标时精确还原 prev（两态互切） */
  const deepSnapRef = useRef<{ id: string; prev: Set<string>; after: Set<string> } | null>(null)
  const sameIdSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x))
  /** 点「展开到最底层」图标：未全展开 → 全展开并记快照；已全展开 → 折回快照（快照对不上就退回把这一支从展开集合里拿掉） */
  const toggleDeep = (id: string) => {
    const internal = deepMap.get(id) ?? [id]
    const allIn = internal.every((x) => expanded.has(x))
    if (allIn) {
      const snap = deepSnapRef.current
      let next: Set<string>
      if (snap && snap.id === id && sameIdSet(snap.after, expanded)) {
        next = new Set(snap.prev)
      } else {
        next = new Set(expanded)
        for (const x of internal) next.delete(x)
      }
      deepSnapRef.current = null
      commitExpanded(next)
      return
    }
    const prev = new Set(expanded)
    const next = new Set(expanded)
    for (const x of internal) next.add(x)
    deepSnapRef.current = { id, prev, after: next }
    commitExpanded(next)
  }

  /** v0.7.49：行尾星标按钮（收藏/置顶）；pinned=true 时金色 */
  const renderPinBtn = (id: string) => {
    const pinned = pinnedFolders.includes(id)
    return (
      <button
        type="button"
        className={`folder-pin${pinned ? ' on' : ''}`}
        data-pin={pinned ? '1' : '0'}
        aria-pressed={pinned}
        aria-label={pinned ? '取消置顶' : '置顶到列表上方'}
        title={pinned ? '取消置顶（收藏）' : '置顶到列表上方（收藏）'}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          onTogglePinnedFolder(id)
        }}
      >
        ★
      </button>
    )
  }

  /** 目录行本体（普通树行与置顶块共用）；保留原选择器（.folder-row-wrap / .folder-row / input / .folder-name / .folder-count） */
  const renderFolderRow = (
    r: { id: string; name: string; depth: number; fileCount: number; hasChildren: boolean },
    pinnedRow: boolean,
  ) => {
    const { on, partial } = rowState(r.id)
    const isExclRow = isExclude && excludeSet.has(r.id)
    const isOpen = expanded.has(r.id) || searching
    const hitN = hitByFolder.get(r.id) ?? 0
    /* v0.7.50：库根目录行固定在文件夹列表顶部（sticky，不随列表滚动滑走），且不再有星标（根已在最上，无需置顶） */
    const isRootRow = !pinnedRow && rootFolderId !== null && r.depth === 0 && r.id === rootFolderId
    /* v0.7.66：看图定位到的图片所在夹（只标普通行，置顶块里的重复项不重复高亮） */
    const isLoc = !pinnedRow && locateFolderId !== null && locateFolderId === r.id
    /* v0.7.69：左侧树行「当前行」= 最近右键过的那一行（Delete 键的作用对象；细紫虚线框提示，与定位橙色/勾选紫色填充区分） */
    const isCurRow = !pinnedRow && currentRowId != null && currentRowId === r.id
    /* v0.7.71：含孙文件夹的「展开到最底层」图标 —— 库根行不显示（Q1 B）；搜索中隐藏（搜索本身已全展开，Q4 A）；
       子树「有子夹的节点」全在展开集里 → 已全展开态（图标变紫，title 变「折叠这一支」） */
    const deepInternal = deepMap.get(r.id)
    /* v0.7.73：图标放大到 22×16（宽 ≥20，点击更容易）。一级子夹（depth=1）靠左侧 8px 列表内边距放（left=-8），
       更深的层级在层级缩进里放；depth=0 的非库根行（多顶层夹时）没有这个空位，不显示以免叠到三角上。 */
    const canDeep = !isRootRow && (pinnedRow || r.depth > 0) && deepInternal != null && !searching
    const deepOpen = canDeep ? (deepInternal as string[]).every((x) => expanded.has(x)) : false
    return (
      <div
        key={pinnedRow ? `pin-${r.id}` : r.id}
        className={`folder-row-wrap${on ? ' on' : ''}${partial ? ' is-partial' : ''}${isExclRow ? ' is-excl' : ''}${pinnedRow ? ' is-pinned-row' : ''}${isRootRow ? ' is-root-fixed' : ''}${dropTargetFolderId === r.id ? ' is-drop-target' : ''}${isLoc ? ' is-located' : ''}${isCurRow ? ' is-current' : ''}`}
        data-located={isLoc ? '1' : undefined}
        data-current-row={isCurRow ? '1' : undefined}
        data-partial={partial ? '1' : undefined}
        data-folder-id={pinnedRow ? undefined : r.id}
        data-drop-folder={r.id}
        draggable={Boolean(onRowDragStart) && !isRootRow}
        onMouseDown={(ev) => {
          rowDownCtrlRef.current = Boolean((ev.target as HTMLElement).closest('input,button'))
        }}
        onDragStart={(ev) => {
          // v0.7.67：树行拖拽移动（库根行不可拖；从控件上按下的不拖）
          if (!onRowDragStart || isRootRow || rowDownCtrlRef.current) {
            ev.preventDefault()
            return
          }
          ev.dataTransfer.effectAllowed = 'move'
          ev.dataTransfer.setData(FOLDER_DRAG_MIME, '1')
          ev.dataTransfer.setData('text/plain', '1')
          onRowDragStart(r.id)
        }}
        onContextMenu={(ev) => {
          if (!onRowMenu) return
          ev.preventDefault()
          ev.stopPropagation()
          onRowMenu(ev, r.id, r.name)
        }}
        data-excluded={isExclRow ? '1' : undefined}
        data-pinned-row={pinnedRow ? '1' : undefined}
        data-root-row={isRootRow ? '1' : undefined}
        style={{ paddingLeft: pinnedRow ? 0 : r.depth * 14 }}
      >
        {/* v0.7.71：含孙文件夹的「展开到最底层」双三角图标 —— 绝对定位在原三角左侧的空位里（不占布局流）。
            v0.7.73：图标放大到 22×16（宽 ≥20、高不缩），右缘贴住本行三角左缘 → left = depth*14 - 22：
            一级子夹 = -8（落在 .folder-list 左侧 8px 内边距里，由 CSS 外扩 margin/padding 保证不被裁）；
            更深层级落在缩进空位里；置顶行仍贴行首 0（落在原 24px 空三角占位里）。 */}
        {canDeep && (
          <button
            type="button"
            className={`folder-deep${deepOpen ? ' is-open' : ''}`}
            data-expand-deep="1"
            data-deep-state={deepOpen ? 'open' : 'closed'}
            style={{ left: pinnedRow ? 0 : r.depth * 14 - 22 }}
            onClick={(ev) => {
              ev.preventDefault()
              ev.stopPropagation()
              toggleDeep(r.id)
            }}
            title={deepOpen ? '折叠这一支（回到展开前的状态）' : '展开到最底层（含所有下级文件夹）'}
            aria-label={deepOpen ? '折叠这一支（回到展开前的状态）' : '展开到最底层（含所有下级文件夹）'}
            aria-pressed={deepOpen}
          >
            <IconExpandDeep />
          </button>
        )}
        {pinnedRow ? (
          <span className="folder-carets is-empty" />
        ) : r.hasChildren ? (
          rootFolderId !== null && r.depth === 0 && r.id === rootFolderId ? (
            <button
              type="button"
              className="folder-carets root-reset"
              data-root-reset="1"
              data-root-mode={onlyFirstLevel ? 'level1' : 'selected'}
              onClick={toggleRootExpand}
              title={onlyFirstLevel ? '展开全部已勾选文件夹' : '只看一级子目录（收起多级目录）'}
              aria-label={onlyFirstLevel ? '展开全部已勾选文件夹' : '只看一级子目录（收起多级目录）'}
            >
              <IconMenu size={14} />
            </button>
          ) : (
            <button
              type="button"
              className="folder-carets"
              onClick={() => toggleExpand(r.id)}
              title={isOpen ? '收起' : '展开'}
              aria-label={isOpen ? '收起' : '展开'}
            >
              {isOpen ? '▾' : '▸'}
            </button>
          )
        ) : (
          <span className="folder-carets is-empty" />
        )}
        <label className="folder-row" style={{ paddingLeft: 2 }} title={pinnedRow ? folderPath(tree, r.id) : folderPath(tree, r.id)}>
          <input
            type="checkbox"
            checked={on}
            ref={(el) => {
              /* 系统自带「半选横杠」：只设 DOM 的 indeterminate，不改 checked 语义 */
              if (el) el.indeterminate = partial
            }}
            onChange={() => clickRow(r.id)}
          />
          <IconFolder size={12} />
          {isLoc && (
            <span className="folder-loc" data-loc-dot="1" title="当前图片所在的文件夹">
              ◎
            </span>
          )}
          <span className="folder-name">{r.name}</span>
          {isExclude && excludeRawSet.has(r.id) && <span className="folder-excl-tag">已排除</span>}
          <span
            className="folder-stat"
            title={`当前命中 ${hitN.toLocaleString()} 张 / 该文件夹总数 ${r.fileCount.toLocaleString()} 张（都含子文件夹）`}
          >
            <span className={`folder-hit${hitN === 0 ? ' is-zero' : ''}`} data-hit={hitN}>
              {hitN.toLocaleString()}
            </span>
            <span className="folder-sep"> / </span>
            <span className="folder-count">{r.fileCount.toLocaleString()}</span>
          </span>
        </label>
        {!isRootRow && renderPinBtn(r.id)}
      </div>
    )
  }

  /** 「只看已选」时列表只剩已选项；已选中但不在当前结果里的项单独列在下面并打标 */
  const rowsShown = useMemo(
    () => (onlySelected ? rows.filter((r) => selectedSet.has(r.id)) : rows),
    [rows, onlySelected, selectedSet],
  )
  /* v0.7.50：库根行从普通树行里抽出来，固定在 .folder-list 最上方（列表滚动时它不动）；其余行照旧顺序 */
  const rootRowShown = useMemo(
    () => (rootFolderId === null ? null : (rowsShown.find((r) => r.id === rootFolderId && r.depth === 0) ?? null)),
    [rowsShown, rootFolderId],
  )
  const treeRowsShown = useMemo(
    () => (rootRowShown ? rowsShown.filter((r) => r !== rootRowShown) : rowsShown),
    [rowsShown, rootRowShown],
  )
  const shownIdSet = useMemo(() => new Set(rowsShown.map((r) => r.id)), [rowsShown])

  /* v0.7.53：勾选「单选」后，键盘 ↑/↓ 在当前显示出来的文件夹列表里切换（上一夹/下一夹，循环）。
     v0.7.54：鼠标在文件夹显示区（.folder-list）上滚动也前后切换（同一套步进函数）。
     顺序 = 树行视觉顺序（treeRowsShown，不含固定在最上面的库根行；置顶块是重复项不参与）。
     当前已是单选某夹 → 从它往上下走；当前不是单选（全库 / 多选 / 排除）→ ↓/向下 选第一个、↑/向上 选最后一个。
     输入框里不抢（搜索框除外：单行输入框里 ↑/↓ 本来也不移动光标）；弹窗/看图/收起由 App 用 arrowNavEnabled 挡住。 */
  /** 把某一行滚进 .folder-list 可见区（上边给 sticky 库根行让位 +2、下边留 2 —— v0.7.56 算法；键盘切换与 v0.7.66 定位共用） */
  const scrollRowIntoView = useCallback((list: HTMLElement, node: HTMLElement) => {
    /* v0.7.72：库根行固定在列表顶部（sticky），永远可见；对它硬算滚动会把列表顶上去一截 */
    if (node.classList.contains('is-root-fixed')) return
    const lr = list.getBoundingClientRect()
    const nr = node.getBoundingClientRect()
    const root = list.querySelector<HTMLElement>('.folder-row-wrap.is-root-fixed')
    /* 库根行实际盖到哪：取它当前矩形底边（含列表 padding-top 的偏移），不能只加 height */
    const coverBottom = root ? Math.max(lr.top, root.getBoundingClientRect().bottom) : lr.top
    const topEdge = coverBottom + 2
    const bottomEdge = lr.bottom - 2
    if (nr.top < topEdge) list.scrollTop -= topEdge - nr.top
    else if (nr.bottom > bottomEdge) list.scrollTop += nr.bottom - bottomEdge
  }, [])

  const wheelNavRef = useRef({ acc: 0, lockUntil: 0 })
  const stepFolderNav = useCallback(
    (dir: 1 | -1) => {
      if (!scopeSingle) return false
      const ids = treeRowsShown.map((r) => r.id)
      if (ids.length === 0) return false
      /* ★ v0.7.55 修正：含子文件夹开着时，选一个父夹 scope.ids 里会有「父夹 + 整棵子树」——
         不能再用 scope.ids.length === 1 判断「当前单选的是哪个夹」（那样一切到有子夹的夹就变成空，
         ↓ 永远落在列表第一个、↑ 直接跳到列表最后一个＝显示范围之外）。按最外层已选 selectedTop 判断。 */
      const cur = scope.kind === 'folders' && selectedTop.length === 1 ? selectedTop[0] : null
      const at = cur ? ids.indexOf(cur) : -1
      /* v0.7.55：到头停住（不环绕）—— 只在当前显示出来的列表里前后走，不会一下跳到范围之外 */
      let next: string | null
      if (at < 0) next = dir > 0 ? ids[0] : ids[ids.length - 1]
      else {
        const to = at + dir
        next = to < 0 || to >= ids.length ? cur : ids[to]
      }
      if (!next || next === cur) return false
      onReplaceFolders([next])
      // 面板开着/常驻时让新选中的夹立刻出现在可见区（只滚 .folder-list 自己；找不到就忽略）
      window.requestAnimationFrame(() => {
        const list = listRef.current
        if (!list) return
        let node: HTMLElement | null = null
        for (const n of list.querySelectorAll<HTMLElement>('.folder-row-wrap')) {
          if (n.dataset.folderId === next) {
            node = n
            break
          }
        }
        if (!node) return
        scrollRowIntoView(list, node)
      })
      return true
    },
    [scopeSingle, treeRowsShown, selectedTop, scope, onReplaceFolders, scrollRowIntoView],
  )
  useEffect(() => {
    if (!scopeSingle || !arrowNavEnabled) return
    const onArrow = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing) return
      const el = e.target as HTMLElement | null
      const tag = el?.tagName
      const inScopeSearch = Boolean(el && el.classList.contains('scope-search'))
      /* ★ v0.7.65 修：以前把所有 INPUT 都当「正在打字」→ 点「单选」勾选框后焦点正停在这个 checkbox 上，
         ↑/↓ 被这里吞掉，要先点三横线图标把焦点挪到按钮上才灵。只让路给真正的文本输入框；
         checkbox / radio / 按钮类 input 不算（焦点在它们上面时方向键本来就无意义）。 */
      const inputType = tag === 'INPUT' ? String((el as HTMLInputElement).type || 'text').toLowerCase() : ''
      const isTextEntry =
        tag === 'TEXTAREA' ||
        Boolean(el?.isContentEditable) ||
        (tag === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file', 'color', 'image'].includes(inputType))
      if (!inScopeSearch && isTextEntry) return
      if (treeRowsShown.length === 0) return
      e.preventDefault()
      stepFolderNav(e.key === 'ArrowDown' ? 1 : -1)
    }
    window.addEventListener('keydown', onArrow)
    return () => window.removeEventListener('keydown', onArrow)
  }, [scopeSingle, arrowNavEnabled, treeRowsShown, stepFolderNav])

  /* v0.7.54：鼠标在文件夹显示区（.folder-list）上滚动 → 前后切换文件夹（与 ↑/↓ 同一套；140ms 冷却 + deltaY 阈值 30，触控板不连跳）。
     只挂在列表元素上（悬停在列表里才生效）；向下 = 下一个、向上 = 上一个；preventDefault 阻止列表自己滚（选中行会用 nearest 滚进来）。 */
  useEffect(() => {
    const el = listRef.current
    if (!el || !scopeSingle || !showPanel) return
    const st = wheelNavRef.current
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.deltaY === 0) return
      e.preventDefault()
      const now = Date.now()
      if (now < st.lockUntil) return
      if (st.acc !== 0 && Math.sign(st.acc) !== Math.sign(e.deltaY)) st.acc = 0
      st.acc += e.deltaY
      if (Math.abs(st.acc) < 30) return
      const dir: 1 | -1 = st.acc > 0 ? 1 : -1
      st.acc = 0
      st.lockUntil = now + 140
      stepFolderNav(dir)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [scopeSingle, showPanel, stepFolderNav])

  /* ══════════════ v0.7.66：看图时自动「定位」图片所在文件夹 ══════════════
     App 传 locateFolderId = 当前选中/正在看的那张图所在夹（只在范围=全库/多选/排除时给值）。
     这里做三件事：补展开它的祖先（只内存，不写进设置）→ 滚进可见区 → 行上挂 is-located 高亮。
     与「已勾选」区分：勾选是浅紫底（.on），定位是 2px 紫框 + 浅紫底 + ◎（.is-located），两者可同时出现也分得清。
     v0.7.68：去掉「仅已选」的早退 —— 多选文件夹后常开「仅已选」看这批夹，图所在夹本来就在列表里，照样定位
     （祖先补展开只内存；目标夹没被过滤掉时自然会出现在列表里，找不到行就什么也不动）。
     不满足条件（面板没开 / 正在搜索 / 夹不在树里 / 被「只看有命中」滤掉）一律不动。

     v0.7.72（用户 2027-01-01 反馈：深层夹「有时能定位、有时不能；点三横线收起后有时又能」）：
       ① 触发信号从「所在夹 id」改为「当前那张图的 entry id」（locateEntryId）—— 同一个深层夹里换一张图
          （夹 id 没变）也会重新补展开 + 滚动。以前只盯夹 id：收起后点同夹另一张图完全不触发 → 定位不回来。
       ② 面板刚打开（showPanel 变 true）、搜索清空（searching 变 false）也算一次新触发 → 这两种情况都能补上定位。
       ③ 去掉「已滚过」的一次性记号（原来单次 rAF 抢在「补展开还没渲染完 / 面板刚开高度未稳」时命中一次、
          把记号置上后再也不滚）。改成「待滚」标记 pending：逐帧重试直到行真的出现在 DOM 且列表有高度，
          滚成功才清；中途依赖变化（祖先展开完成）会重排下一轮。
       ④ Q4 甲（尊重手动收起）：只有「换了图 / 面板打开 / 搜索清空」才补展开；用户点三横线或手动三角收起后
          不自动弹开（这些操作不改变触发串）。 */
  const locateSig = `${locateEntryId ?? ''}|${locateFolderId ?? ''}|${showPanel ? 1 : 0}|${searching ? 1 : 0}`
  const locatePendingRef = useRef(false)
  const locateSigRef = useRef('')
  const [locateTick, setLocateTick] = useState(0)

  useEffect(() => {
    if (!showPanel || !locateFolderId || searching) {
      locatePendingRef.current = false
      locateSigRef.current = ''
      return
    }
    if (!tree.byId.has(locateFolderId)) return
    if (scopeOnlyHit && (hitByFolder.get(locateFolderId) ?? 0) <= 0) return
    if (locateSigRef.current === locateSig) return
    locateSigRef.current = locateSig
    const need = ancestorsOf(tree, locateFolderId)
    setExpanded((prev) => {
      if (need.every((id) => prev.has(id))) return prev
      const next = new Set(prev)
      for (const id of need) next.add(id)
      return next
    })
    locatePendingRef.current = true
    setLocateTick((t) => t + 1)
  }, [locateSig, showPanel, locateFolderId, locateEntryId, searching, tree, scopeOnlyHit, hitByFolder])

  useEffect(() => {
    if (!showPanel || !locateFolderId || searching) return
    if (!locatePendingRef.current) return
    let stopped = false
    let raf = 0
    let tries = 0
    const tick = () => {
      if (stopped) return
      const list = listRef.current
      if (list) {
        const lr = list.getBoundingClientRect()
        if (lr.height > 0) {
          let node: HTMLElement | null = null
          for (const n of list.querySelectorAll<HTMLElement>('.folder-row-wrap')) {
            if (n.dataset.folderId === locateFolderId) {
              node = n
              break
            }
          }
          if (node) {
            scrollRowIntoView(list, node)
            locatePendingRef.current = false
            return
          }
        }
      }
      // 行还没渲染出来（祖先刚补展开）/ 列表高度还没稳（面板刚打开）→ 下一帧再试；~60 帧仍找不到就停（被过滤掉等）
      if (tries++ < 60) raf = window.requestAnimationFrame(tick)
    }
    raf = window.requestAnimationFrame(tick)
    return () => {
      stopped = true
      window.cancelAnimationFrame(raf)
    }
  }, [locateTick, locateSig, showPanel, locateFolderId, searching, tree, expanded, rows, scrollRowIntoView])
  const outsideRows = useMemo(() => {
    const out: { id: string; name: string; fileCount: number }[] = []
    if (!onlySelected || isExclude) return out
    for (const id of selected) {
      if (shownIdSet.has(id)) continue
      const f = tree.byId.get(id)
      if (f) out.push({ id: f.id, name: f.name, fileCount: f.fileCount })
    }
    return out
  }, [onlySelected, isExclude, selected, shownIdSet, tree])

  /** 全选复选框：替换模式=换成搜索结果；追加模式=并入（单选模式下禁用） */
  const onBulkCheck = () => {
    if (scopeSingle) return
    if (bulkMode === 'replace') {
      if (allChecked) onSelectFolders(bulkIds, false)
      else onReplaceFolders(bulkIds)
    } else {
      onSelectFolders(bulkIds, !allChecked)
    }
  }
  /**
   * v0.7.48（用户选 B）反选：
   *   · 无搜索词：把范围变成「全库 − 当前已选（最外层夹，含子树）」= 排除模式；已在排除模式则反过来只选被排除的那些。
   *     当前已是全库（没选任何夹、也没排除）时没有可反选的内容 → 按钮置灰。
   *   · 有搜索词：仍按旧口径只对「搜索命中的文件夹」那一批翻转（替换 / 追加）。
   */
  const invertDisabled = bulkIds.length === 0 || (!searching && scope.kind === 'all' && !isExclude)
  const invertTitle = !searching
    ? isExclude
      ? '反选：范围改成只选「当前被排除的文件夹」（全库 − 排除 → 只选它们）'
      : '反选：范围变成「全库 − 当前已选文件夹（含子树）」—— 把当前选的排除掉，其余全选'
    : bulkMode === 'replace'
      ? '把结果里已勾的取消、未勾的勾上，并丢弃结果外的已选'
      : '把当前搜索结果里已勾的取消、未勾的勾上（结果外不动）'
  const onInvertClick = () => {
    if (!searching) {
      if (isExclude) onReplaceFolders(excludeTop)
      else if (selectedTop.length > 0) onSetExclude(selectedTop)
      return
    }
    if (bulkMode === 'replace') onReplaceFolders(bulkIds.filter((id) => !selectedSet.has(id)))
    else onInvertFolders(bulkIds)
  }

  /* v0.7.35：排序按钮定义（一排快捷 chip；名称/数量可点同枚切升↔降） */
  const SORT_BTNS: { key: FolderSortKey; label: string; title: string; hasDir?: boolean }[] = [
    { key: 'host', label: '主程序', title: '主程序顺序：沿用主程序文件夹列表的先后顺序（默认）' },
    { key: 'manual', label: '手动', title: '手动顺序：按主程序里手动拖动排列的顺序（ranking）' },
    // v0.7.38：「最近」= 最近操作过的图片所在文件夹（看图/对比/加入挑选单/加入看板/打标签），连同整条上级路径；没有过的按宿主顺序排后面
    { key: 'recent', label: '最近', title: '最近操作：按看过 / 对比过 / 加入挑选单 / 加入看板 / 打过标签的图片所在文件夹排序（含整条上级路径；最近操作的在最前，没操作过的排后面）' },
    { key: 'name', label: '名称', title: '按名称排序（中文拼音）；再点一次切换 升序 / 降序', hasDir: true },
    { key: 'count', label: '数量', title: '按文件夹的图片数量排序（宿主给的含子文件夹数量）；再点一次切换 降序 / 升序', hasDir: true },
  ]

  const toggleTitle =
    scope.kind === 'folders'
      ? '一键切到全库'
      : recentFolders.length > 0
        ? '一键切回上次选的文件夹'
        : hostFolder
          ? `一键切回「${hostFolder.name}」`
          : '还没有选过文件夹 —— 点 ▾ 勾选'

  return (
    <div className={`scope${pinned ? ' is-pinned' : ''}`} ref={wrapRef}>
      {/* v0.7.27：常驻时顶栏这两枚按钮整个收起来（用户定的：只留左侧一个入口，
          免得两个入口显示不一致）。面板本体仍然挂在 .scope 里，只是用 fixed 定位挪到窗口左侧。 */}
      {!pinned && (
        <>
          <button
            type="button"
            className={`scope-main${scope.kind === 'folders' ? '' : ' is-all'}`}
            onClick={onToggle}
            title={toggleTitle}
          >
            {scope.kind === 'folders' ? <IconFolder size={13} /> : <IconLibrary size={13} />}
            <span className="scope-name">{label}</span>
            <span className="scope-count">{scopeCount.toLocaleString()}</span>
          </button>
          <button
            type="button"
            className={`scope-caret${open ? ' is-open' : ''}`}
            onClick={() => setOpen((v) => !v)}
            title="选择文件夹范围（可多选文件夹）"
            aria-label="选择文件夹范围"
            aria-expanded={open}
          >
            <IconChevronDown />
          </button>
        </>
      )}

      {showPanel && (
        <div
          className={`scope-panel${pinned ? ' is-pinned' : ''}${pinned && pinSide === 'right' ? ' is-right' : ''}`}
          role={pinned ? 'complementary' : 'dialog'}
          aria-label="文件夹范围"
          style={pinned ? { width: dragW ?? pinWidth } : undefined}
        >
          {pinned && (
            <div
              className="scope-grip"
              onPointerDown={onGripDown}
              onPointerMove={onGripMove}
              onPointerUp={onGripUp}
              onPointerCancel={onGripUp}
              title="拖动调整宽度"
              aria-label="拖动调整范围面板宽度"
            />
          )}
          {/*
            v0.7.47 行的重排（用户要求）：
              第1行 = 标题 │ 5 个排序按钮（主程序/手动/最近/名称/数量；去掉「排序」二字）
               （原第1行的「全库」挪去第4行；「含子文件夹」挪进设置；「当前夹」快捷按钮移除）
              最近…（原样）
              搜索行 = 搜索框(变窄) │ ☑全选全部/全选结果 │ 替换|追加
              第4行 = 全库 · 反选 · 仅已选 · 已选数据（一行）
          */}
          <div className="scope-head-row">
            <div className="scope-panel-head" title={path}>
              <span>文件夹范围</span>
            </div>
            {/* v0.7.47：文件夹排序按钮从第 2 行并进第 1 行（同一层兄弟的先后；点当前这枚在 升/降 间切换） */}
            <div className="scope-sort-row scope-sort-inline" role="group" aria-label="文件夹排序">
              {SORT_BTNS.map((b) => {
                const on = folderSort.key === b.key
                const arrow = b.hasDir && on ? (folderSort.dir === 'asc' ? ' ↑' : ' ↓') : ''
                return (
                  <button
                    type="button"
                    key={b.key}
                    className={`scope-sort-btn${on ? ' on' : ''}`}
                    data-sort={b.key}
                    data-dir={b.hasDir && on ? folderSort.dir : undefined}
                    aria-pressed={on}
                    title={b.title}
                    onClick={() => onChangeFolderSort(nextFolderSort(folderSort, b.key))}
                  >
                    {b.label}
                    {arrow}
                  </button>
                )
              })}
            </div>
          </div>

          {!hasFullData && (
            <div className="scope-note">还没有全库数据：先点「扫描」一次，才能按文件夹筛选（结果会缓存，之后各文件夹通用）。</div>
          )}

          {/* v0.7.52：历史记录 + 「历史|清空」包进浅蓝圆角框（同右侧「最近使用」框）；去掉开头「最近」字样 */}
          {recentFolders.length > 0 && (
            <div className="scope-recent scope-history" data-history-box="1">
              <div
                className="scope-history-list"
                data-history-open={historyOpen ? '1' : '0'}
                style={{ ['--hist-rows' as string]: String(historyOpen ? historyRows : 2) }}
              >
                {recentFolders.map((id) => {
                  const f = tree.byId.get(id)
                  if (!f) return null
                  return (
                    <button
                      type="button"
                      key={id}
                      className={`scope-recent-btn${selectedSet.has(id) ? ' on' : ''}`}
                      onClick={() => onToggleFolder(id)}
                      title={folderPath(tree, id)}
                    >
                      {f.name}
                    </button>
                  )
                })}
              </div>
              <div className="scope-hist-mode" role="group" aria-label="历史记录">
                <button
                  type="button"
                  className={historyOpen ? 'on' : ''}
                  aria-pressed={historyOpen}
                  data-history-toggle="1"
                  onClick={() => setHistoryOpen((v) => !v)}
                  title={historyOpen ? `收起历史（回到 2 行）` : `展开历史（最多 ${historyRows} 行，文件夹区相应变矮）`}
                >
                  历史
                </button>
                <button
                  type="button"
                  data-history-clear="1"
                  onClick={() => {
                    setHistoryOpen(false)
                    onClearRecent()
                  }}
                  title="清空历史记录"
                >
                  清空
                </button>
              </div>
            </div>
          )}

          {/* v0.7.20：搜索框与「替换 / 追加」同一行（替换/追加是"全选"的语义开关，贴着全选更近没用，
              贴着搜索框反而能一眼看出"它影响的是搜索结果"） */}
          <div className="scope-search-row">
            <div className="scope-search-wrap">
              <input
                ref={searchRef}
                className="input scope-search"
                placeholder={foldersLoaded ? '搜索文件夹…' : '文件夹列表加载中…'}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {/* v0.7.52：搜索框清除图标（有内容才显示） */}
              {query.length > 0 && (
                <button
                  type="button"
                  className="scope-search-clear"
                  data-search-clear="1"
                  aria-label="清除搜索内容"
                  title="清除搜索内容"
                  onClick={() => {
                    setQuery('')
                    searchRef.current?.focus()
                  }}
                >
                  ×
                </button>
              )}
            </div>
            {/* v0.7.47：「全选全部/全选结果」复选框从第 4 行挪到搜索框后面（搜索框相应变窄）
                v0.7.52：不搜索时文案改「全部（N）」；单选模式下禁用批量 */}
            <label
              className="check scope-all-check"
              title={
                scopeSingle
                  ? '单选模式中不可用（先取消「单选」）'
                  : bulkMode === 'replace'
                    ? '勾选 = 把已选范围换成当前搜索结果；取消 = 只去掉结果内的勾选'
                    : '勾选/取消当前搜索结果里的全部文件夹（不动结果外的已选）'
              }
            >
              <input
                ref={bulkRef}
                type="checkbox"
                checked={allChecked}
                onChange={onBulkCheck}
                disabled={bulkIds.length === 0 || scopeSingle}
              />
              {searching ? `全选结果（${bulkIds.length}）` : `全部（${bulkIds.length}）`}
            </label>
            <div className="scope-mode" role="group" aria-label="全选方式">
              <button
                type="button"
                className={bulkMode === 'replace' ? 'on' : ''}
                aria-pressed={bulkMode === 'replace'}
                disabled={scopeSingle}
                onClick={() => setBulkMode('replace')}
                title={scopeSingle ? '单选模式中不可用（先取消「单选」）' : '全选 = 用当前搜索结果替换已选范围（默认）'}
              >
                替换
              </button>
              <button
                type="button"
                className={bulkMode === 'append' ? 'on' : ''}
                aria-pressed={bulkMode === 'append'}
                disabled={scopeSingle}
                onClick={() => setBulkMode('append')}
                title={scopeSingle ? '单选模式中不可用（先取消「单选」）' : '全选 = 把当前搜索结果加入已选范围（保留结果外的已选）'}
              >
                追加
              </button>
            </div>
          </div>

          {/* v0.7.52：第 4 行 = 4 合 1 分段按钮（全库 | 反选 | 仅已选 | 仅命中）+ 单选 + 已选数据 */}
          <div className="scope-bulk">
            <div className="scope-bulk-row">
              <div className="scope-bulk-mode" role="group" aria-label="范围与文件夹列表">
                <button
                  type="button"
                  className={`scope-quick-btn${scope.kind === 'all' && !isExclude ? ' on' : ''}`}
                  data-scope-all="1"
                  onClick={onSelectAll}
                  title="整库（不限制文件夹）"
                >
                  {/* v0.7.35：全库不带数量（顶部已有「总 N」）；v0.7.53：去掉图标，与其它分段按钮统一为纯文字 */}
                  <span>全库</span>
                </button>
                <button
                  type="button"
                  data-invert="1"
                  onClick={onInvertClick}
                  disabled={invertDisabled || scopeSingle}
                  title={scopeSingle ? '单选模式中不可用（先取消「单选」）' : invertTitle}
                >
                  反选
                </button>
                <button
                  type="button"
                  className={`scope-only${onlySelected ? ' on' : ''}`}
                  data-only-selected="1"
                  aria-pressed={onlySelected}
                  onClick={() => setOnlySelected((v) => !v)}
                  title="仅已选：只列出已选中的文件夹（含不在当前搜索结果里的；点一下开/关）"
                >
                  仅已选
                </button>
                <button
                  type="button"
                  className={`scope-hit-only${scopeOnlyHit ? ' on' : ''}`}
                  data-hit-only="1"
                  aria-pressed={scopeOnlyHit}
                  onClick={() => onChangeScopeOnlyHit(!scopeOnlyHit)}
                  title="仅命中：只显示当前筛选下有命中的文件夹（隐藏 0 命中的；上级路径自动保留；点一下开/关）"
                >
                  仅命中
                </button>
              </div>
              {/* v0.7.52：「单选」勾选框：点文件夹只切换选它一个，不复选多个（记住） */}
              <label
                className="check scope-single"
                title="单选：点文件夹时只选它一个（再点当前唯一已选的夹 = 取消回全库）；单选开着时批量按钮（全部/替换/追加/反选）不可用"
              >
                <input
                  type="checkbox"
                  checked={scopeSingle}
                  onChange={(e) => onChangeScopeSingle(e.target.checked)}
                  data-single="1"
                />
                单选
              </label>
              <span className="hint scope-selcount" title="当前文件夹范围 = 已选文件夹 / 全库 − 排除">
                {isExclude
                  ? `全库 − 排除 ${excludeTop.length} 个${carriedEx > 0 ? `（含子夹 ${carriedEx} 个）` : ''}`
                  : searching
                    ? `已选 ${selectedTop.length}${carriedSub > 0 ? `（含子夹 ${carriedSub}）` : ''}（结果内 ${inResults} / 结果外 ${outsideCount}）`
                    : `已选 ${selectedTop.length} 个${carriedSub > 0 ? `（含子夹 ${carriedSub} 个）` : ''}`}
              </span>
            </div>
          </div>

          <div className="folder-list" ref={listRef}>
            {!foldersLoaded && <div className="hint" style={{ padding: '10px 8px' }}>正在读取文件夹列表…</div>}
            {/* v0.7.50：库根目录行固定在最上方（sticky），不随文件夹列表滚动 */}
            {foldersLoaded && rootRowShown && renderFolderRow(rootRowShown, false)}
            {foldersLoaded && pinnedRows.length > 0 && (
              <div className="folder-pins" data-pins="1">
                {pinnedRows.map((r) => renderFolderRow(r, true))}
                <div className="folder-pins-sep" />
              </div>
            )}
            {foldersLoaded && rowsShown.length === 0 && outsideRows.length === 0 && (
              <div className="hint" style={{ padding: '10px 8px' }}>
                {onlySelected
                  ? '还没有已选的文件夹'
                  : scopeOnlyHit
                    ? searching
                      ? '没有匹配且命中的文件夹'
                      : '当前筛选下没有命中的文件夹'
                    : searching
                      ? '没有匹配的文件夹'
                      : '宿主没有返回文件夹'}
              </div>
            )}
            {treeRowsShown.map((r) => renderFolderRow(r, false))}
            {/* 已选中、但不在当前搜索结果里 → 单独列出并打标，便于发现和逐个取消 */}
            {outsideRows.map((r) => (
              <div key={`out-${r.id}`} className="folder-row-wrap on is-outside">
                <span className="folder-carets is-empty" />
                <label className="folder-row" title={folderPath(tree, r.id)}>
                  <input type="checkbox" checked onChange={() => onToggleFolder(r.id)} />
                  <IconFolder size={12} />
                  <span className="folder-name">{r.name}</span>
                  <span className="folder-out-tag">不在当前结果</span>
                  <span className="folder-count">{r.fileCount.toLocaleString()}</span>
                </label>
              </div>
            ))}
          </div>

          <div className="scope-foot">
            <span className="hint">
              {isExclude
                ? `全库 − 排除 ${excludeTop.length} 个文件夹（${excludeInc ? `含子文件夹${carriedEx > 0 ? `，共排除 ${carriedEx} 个子夹` : ''}` : '仅本层'}）`
                : `已选 ${selectedTop.length} 个文件夹${scope.kind === 'folders' && selectedTop.length > 0 ? `（并集，${scope.includeSub ? `含子文件夹${carriedSub > 0 ? `，带上 ${carriedSub} 个子夹` : ''}` : '仅本层'}）` : ''}`}
            </span>
            <button type="button" className="btn-ghost" onClick={onRefreshFolders} disabled={!foldersLoaded}>
              刷新文件夹列表
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
