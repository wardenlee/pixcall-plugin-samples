/*
 * Pixcall 增强筛选 —— 主组件（2026-10-23 v0.3）
 *
 * 本轮用户反馈对应的改动：
 *   ① 范围：文件夹面板改成「可折叠树 + 多选复选框（并集）+ 搜索 + 最近使用」，范围可自由多选；
 *      「跟随主界面」按实测降级为「诊断」——宿主只提供勾选项、没有当前文件夹接口（按钮不再假装能跟）。
 *   ② 放大：manifest 加 fullscreenable:true（宿主源码里这就是全屏开关）+ 顶栏拖拽区 + resizeTo 兜底。
 *   ③ 批量标签输入：多标签自动分解/最长匹配/候选确认/应用后可撤销。
 *   ④ 第 1 行改为分段动态数据：范围 │ 总 │ 命中 │ 数据来源。
 *
 * 数据：打开时只读上次缓存（零扫描）；「扫描」始终手动。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import pixcall from 'pixcall'
import type { PluginContext, PluginInvocationContext } from 'pixcall'
import {
  loadGroupsAndTags,
  type GroupBucket,
  type GroupDiag,
  type GroupFilter,
  type MatchMode,
} from './lib/filterCore'
import { loadScan, peekScanManifest, saveScan } from './lib/scanCache'
import { filterByScope, listFolders, scanAllEntries } from './lib/scanner'
import { applyFiltersBitset, bitsFromIds, buildTagIndex } from './lib/tagIndex'
import {
  buildFolderTree,
  DEFAULT_FOLDER_SORT,
  flattenFolders,
  folderChain,
  folderOrderMap,
  folderPath,
  FOLDER_DRAG_MIME,
  checkFolderMove,
  ancestorsOf,
  groupByFolder,
  mergeRecentFolders,
  sortEntriesByFolderOrder,
  scopeFolderIds,
  scopeNames,
  topLevelIds,
  type FolderBucket,
  type FolderSort,
} from './lib/folders'
import {
  activePickListOf,
  addIdsToPickList,
  addPickList,
  addPickListNamed,
  clearPickList,
  defaultPickStore,
  deletePickList,
  focusPickList,
  MAX_PICK_LISTS,
  migratePickStore,
  nextPickListId,
  nextPickListName,
  normalizePickStore,
  removeIdsFromPickList,
  renamePickList,
  setActivePickList,
  setActivePickIds,
  toggleShownPickList,
  type PickListDef,
  type PickStore,
} from './lib/pickLists'
import { ImageGrid, ImageViewer, ENTRY_DRAG_MIME, type GridSize, type SelectMode } from './components/ImageViews'
import { ComparePicker, CompareView } from './components/CompareView'
import { resolveCompareSource, stepCompareId } from './lib/compareNav'
import { formatTagClipboard, parseTagClipboard } from './lib/tagClipboard'
import { FilterList } from './components/FilterList'
import { FolderView, type FolderSelectHandler } from './components/FolderView'
import { PickList } from './components/PickList'
import {
  BoardDialog,
  FolderRenameDialog,
  PickPanelDialog,
  TagDialog,
  TagHygieneDialog,
  type HygieneResult,
  type PickPanelRow,
} from './components/Dialogs'
import { CapProbe } from './components/CapProbe'
import { ScopeControl } from './components/ScopeControl'
import { SettingsPanel } from './components/SettingsPanel'
import { TagPicker, splitTagTokens } from './components/TagPicker'
import { Diagnostics } from './components/Diagnostics'
import { WindowControls } from './components/WindowControls'
import { IconFilter, IconRefresh, IconWinClose } from './components/Icons'
import { useWindowStage } from './hooks/useWindowStage'
import {
  DEFAULT_EXTERNAL_APP,
  DEFAULT_RAIL_PLATE,
  DEFAULT_SCOPE_PIN_WIDTH,
  DEFAULT_VIEWER_INFO_WIDTH,
  HISTORY_ROWS_MAX,
  HISTORY_ROWS_MIN,
  loadSettings,
  RAIL_PLATE_OPTIONS,
  saveSettings,
  START_VIEW_OPTIONS,
  type ClickMode,
  type RailPlate,
  type ScopePinViews,
  type StartView,
} from './lib/settings'
import {
  readEntryDetail,
  renameEntry,
  renameFolder,
  saveDescription,
  setEntryTags,
  type EntryDetail,
} from './lib/entryDetail'
import { ViewerInfo, type ViewerInfoTag } from './components/ViewerInfo'
import {
  activePreset,
  buildSortChips,
  defaultTagSort,
  resetPreset,
  resolveSortChipAction,
  MAX_USER_PRESETS,
  type SortChip,
  type TagSortPreset,
  type TagSortState,
} from './lib/tagSort'
import { bumpRecent, loadRecentTags, resolveRecent, saveRecentTags } from './lib/recentTags'
import {
  bumpRecentPickIn,
  loadRecentPickLists,
  saveRecentPickLists,
  type RecentPickHit,
} from './lib/recentPicks'
import { buildEntryMenu, buildFolderMenu, buildViewerMenu, showMenu, type PickTargetInfo } from './lib/entryMenu'
import {
  addEntriesToBoard,
  bumpRecentBoard,
  readTrashState,
  copyImageToClipboard,
  copyEntryFilesToClipboard,
  copyText,
  createBoard,
  entryPath,
  moveEntriesToFolder,
  openEntryWithDefault,
  listBoards,
  loadProbeResults,
  loadRecentBoards,
  mergeTagsInto,
  revealEntry,
  revealFolder,
  runProbes,
  setTags,
  trashEntries,
  zipDownload,
  type BoardOption,
  type ProbeResult,
  type TagPlan,
} from './lib/caps'
import { hygieneItemsOf, planHygiene, type HygieneAction, type TagRow } from './lib/tags'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { isAudio, isVideo } from './lib/media'
import type { FolderInfo, MediaEntry, Scope } from './lib/media'

type Phase = 'loading' | 'ready' | 'error'
/** v0.5.0：四视图 —— 筛选 / 看图（全量结果）/ 文件夹（按结果所在文件夹）/ 挑选单（手动挑的） */
type View = 'filter' | 'grid' | 'folders' | 'picks'

/** v0.7.65：连按两次 Q 的判定窗口（毫秒）。窗口内再按一次 Q = 连按（撤销第一次并弹挑选单面板） */
const DOUBLE_Q_MS = 450

/** 两个 id 列表是否同一批（不看顺序） */
function sameIdBatch(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  const set = new Set(a)
  return b.every((x) => set.has(x))
}

const SAVED_FILTER_KEY = 'saved-filter'
const SAVED_SCOPE_KEY = 'saved-scope'
const RECENT_FOLDERS_KEY = 'recent-folders'
/** v0.7.37：最近使用记录保留 30 个（顶部「最近」那排仍只显示 5 个；面板「最近」排序用全部） */
/* v0.7.52：历史区展开行数可到 30 行 → 历史保存上限 30 → 100 条 */
const RECENT_FOLDERS_LIMIT = 100
/**
 * v0.7.38：「最近」排序用的「最近操作印象」记录（与顶部「最近」那排的 range 记录分开两份）：
 *   看图 / 对比 / 加入挑选单 / 加入看板 / 打标签成功 → 把图片所在文件夹「连同整条上级路径」挪到最前；
 *   上限 50；只用它排面板文件夹，顶部那排保持原样（勾过的范围）。
 */
const IMPRESSION_FOLDERS_KEY = 'folder-impressions'
const IMPRESSION_FOLDERS_LIMIT = 50
const PICKS_KEY = 'picklist'
/** v0.7.39：多挑选单存储键（{activeId,lists}）；旧 picklist 只在首次迁移时读一次 */
const PICKLISTS_KEY = 'picklists'

interface SavedScope {
  kind: 'all' | 'folders'
  ids?: string[]
  includeSub?: boolean
  /** v0.7.48：排除模式（kind='all' 且 exclude 非空）= 全库减去这些文件夹 */
  exclude?: string[]
}

/** 两个范围是不是同一件事（专注退出时用来判断"用户中途有没有手动改过范围"） */
function sameScope(a: Scope, b: Scope): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'all') {
    if (b.kind !== 'all') return false
    const ea = a.exclude ?? []
    const eb = b.exclude ?? []
    if (ea.length !== eb.length || ea.some((x, i) => x !== eb[i])) return false
    if (ea.length > 0 && a.includeSub !== b.includeSub) return false
    return true
  }
  if (b.kind !== 'folders') return false
  return a.includeSub === b.includeSub && a.ids.length === b.ids.length && a.ids.every((id, i) => id === b.ids[i])
}

/**
 * v0.7.48：把任意范围换算成「当前在范围内的文件夹 id 集合」（给追加/反选的批量运算用）。
 *   folders → ids 本身；全库 → 空；排除模式 → 全部文件夹 减去 被排除子树。
 */
function effectiveFolderIds(scope: Scope, tree: Parameters<typeof topLevelIds>[0]): Set<string> {
  if (scope.kind === 'folders') return new Set(scope.ids)
  if (scope.kind === 'all' && scope.exclude && scope.exclude.length > 0) {
    const ex = new Set<string>()
    const inc = scope.includeSub !== false
    for (const e of scope.exclude) for (const x of scopeFolderIds(tree, e, inc)) ex.add(x)
    const out = new Set<string>()
    for (const x of flattenFolders(tree)) if (!ex.has(x.folder.id)) out.add(x.folder.id)
    return out
  }
  return new Set<string>()
}

export default function App() {
  const [phase, setPhase] = useState<Phase>('loading')
  const [errorMsg, setErrorMsg] = useState('')
  const [progress, setProgress] = useState('')
  const [libPath, setLibPath] = useState('')
  const [fileServer, setFileServer] = useState('')
  const [invocation, setInvocation] = useState<PluginInvocationContext | null>(null)

  const [folders, setFolders] = useState<FolderInfo[]>([])
  const [foldersLoaded, setFoldersLoaded] = useState(false)
  const [hostFolder, setHostFolder] = useState<{ id: string; name: string } | null>(null)
  const [recentFolders, setRecentFolders] = useState<string[]>([])
  /** v0.7.38：最近操作印象文件夹（看图/对比/挑选单/看板/打标签） */
  const [impressionFolders, setImpressionFolders] = useState<string[]>([])
  const [scope, setScope] = useState<Scope>({ kind: 'all' })
  /**
   * 「仅筛选 / 专注此文件夹」的状态（v0.7.6 起，v0.7.17 分两种模式）。
   * before  = 进专注之前的范围（退出时还原）；applied = 进专注时设的那个范围。
   * `applied` 的用处：退出时要先比对"当前范围还是不是当初那个"——如果用户中途手动改过范围，
   * 就说明他自己要的是新范围，不能再拿旧快照把它覆盖掉。
   * mode    = 'filter' 仅筛选（条件照旧）/ 'all' 专注（条件暂时不用，看这个夹全部）。
   * **筛选条件本身从不改动**（filters state 一个字都不动）—— 「看全部」是在计算命中时
   * 临时绕过条件，所以退出后条件原样还在，忘了退出也不会丢。
   */
  const [focus, setFocus] = useState<{
    folderId: string
    mode: 'filter' | 'all'
    before: Scope
    applied: Scope
  } | null>(null)

  const [fullData, setFullData] = useState<MediaEntry[]>([])
  const [fullSource, setFullSource] = useState<'none' | 'cache' | 'scan'>('none')
  const [fullAt, setFullAt] = useState('')
  const [scanning, setScanning] = useState(false)

  const [groups, setGroups] = useState<GroupBucket[]>([])
  const [diag, setDiag] = useState<GroupDiag | null>(null)
  const [filters, setFilters] = useState<Record<string, GroupFilter>>({})
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [tagQuery, setTagQuery] = useState('')
  const [onlyActive, setOnlyActive] = useState(false)

  const [view, setView] = useState<View>('filter')
  /** 文件夹视图里「已进入的文件夹」；null = 文件夹主视图 */
  const [folderId, setFolderId] = useState<string | null>(null)
  /** v0.7.0：文件夹主视图里被选中的卡片（存夹 id，'' = 库根散图那一张） */
  const [folderSel, setFolderSel] = useState<string[]>([])
  const [gridSize, setGridSize] = useState<GridSize>('m')
  /** v0.7.13：倒序开关（跟缩略图大小同一个按钮区，存在设置里，关窗再开还记得） */
  const [descOrder, setDescOrder] = useState(false)
  /** 切换方式（双击默认 / 单击），设置面板可改，存在宿主 storage */
  const [clickMode, setClickMode] = useState<ClickMode>('double')
  /** v0.7.7：标签排序方案（筛选页与打标签面板共用同一份） */
  const [tagSort, setTagSort] = useState<TagSortState>(() => defaultTagSort())
  /** v0.7.7：最近使用过的标签 id（跨会话，筛选页与打标签面板共用） */
  const [recentTagIds, setRecentTagIds] = useState<string[]>([])
  /* ── v0.7.8：单图查看器右侧「文件信息」 ── */
  /** 设置里的开关（用户明确要求"设置有 1 个开关"） */
  const [viewerInfo, setViewerInfo] = useState(true)
  const [viewerInfoWidth, setViewerInfoWidth] = useState(DEFAULT_VIEWER_INFO_WIDTH)
  /* ── v0.7.27：范围面板固定到窗口左侧 ── */
  /** 总开关（设置里那个） */
  const [scopePin, setScopePin] = useState(false)
  /** 五个形态分别开关（v0.7.28：看图 / 全屏看图 拆成两项） */
  const [scopePinViews, setScopePinViews] = useState<ScopePinViews>({
    filter: false,
    grid: false,
    viewer: false,
    folders: false,
    picks: false,
  })
  /** 常驻宽度（拖右边缘后记住） */
  const [scopePinWidth, setScopePinWidth] = useState(DEFAULT_SCOPE_PIN_WIDTH)
  /** v0.7.35：范围面板文件夹排序（默认主程序顺序；存在设置里，关窗再开还记得） */
  const [folderSort, setFolderSort] = useState<FolderSort>(() => DEFAULT_FOLDER_SORT)
  /** v0.7.47：含子文件夹（勾文件夹时连子树一起选）—— 从范围面板挪进设置，默认开 */
  const [includeSub, setIncludeSub] = useState(true)
  /* ── v0.7.49：范围面板三个记忆项（存设置里） ── */
  /** 「只看有命中」：隐藏当前筛选下命中为 0 的文件夹（默认关） */
  const [scopeOnlyHit, setScopeOnlyHit] = useState(false)
  /** 收藏/置顶的文件夹 id（列表最上方单独一块；原位置保留） */
  const [pinnedFolders, setPinnedFolders] = useState<string[]>([])
  /** 手动展开过的文件夹 id（关面板/重启后仍记得展开） */
  const [expandedFolders, setExpandedFolders] = useState<string[]>([])
  /* ── v0.7.52：单选 / 历史展开行数 / 常驻位置 ── */
  /** 单选：点文件夹只切换选它一个（默认关、记住） */
  const [scopeSingle, setScopeSingle] = useState(false)
  /** 历史区展开时显示几行（2–30，默认 10；折叠固定 2 行） */
  const [historyRows, setHistoryRows] = useState(10)
  /** 常驻面板固定在哪一侧（默认左 = 老行为） */
  const [scopePinSide, setScopePinSide] = useState<'left' | 'right'>('left')
  /** v0.7.54：启动时右侧主视图默认打开哪个视图（设置里选，默认筛选；启动时应用到 view） */
  const [startView, setStartView] = useState<StartView>('filter')
  /** v0.7.61：外部程序路径（右键「用外部程序打开」用）；默认 FastStone Image Viewer，设置面板里可改 */
  const [externalApp, setExternalApp] = useState(DEFAULT_EXTERNAL_APP)
  /** v0.7.62：收起小条后是否允许「一拿到 focus 就自动展开」（默认关，避免主程序最小化/无操作时误弹出最大化） */
  const [taskbarAutoExpand, setTaskbarAutoExpand] = useState(false)
  /** v0.7.76：右侧刻度导航「白色胶囊底板」透明度档位（0/40/60/80，默认 80；0 = 不显示底板只留圆点） */
  const [railPlate, setRailPlate] = useState<RailPlate>(DEFAULT_RAIL_PLATE)
  /** 当前这张图的宿主详情（description / size / 时间等只有宿主有，扫描缓存里没有） */
  const [viewerDetail, setViewerDetail] = useState<EntryDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  /** 写失败时 +1，让面板把输入框回滚成库里的真值 */
  const [detailResetTick, setDetailResetTick] = useState(0)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [tagsRefreshing, setTagsRefreshing] = useState(false)
  const [viewerIdx, setViewerIdx] = useState<number | null>(null)
  /** 当前选中的条目（v0.5.0 起不限张数；对比只取前 4 张） */
  const [selection, setSelection] = useState<string[]>([])
  /** v0.7.63：内部剪贴板 = 按 Ctrl+X 剪切的条目（待 Ctrl+V / 右键「粘贴」时库内移动到目标文件夹） */
  const [cutIds, setCutIds] = useState<string[]>([])
  /** v0.7.63：正在拖拽的条目 id（拖拽期间非 null）；拖动提示与落点高亮用 */
  const [dragIds, setDragIds] = useState<string[] | null>(null)
  /** v0.7.63：拖拽悬停命中的目标文件夹 id（null = 不在落点上 / 正按着 Ctrl 走剪贴板模式） */
  const [dragTarget, setDragTarget] = useState<string | null>(null)
  /** v0.7.63：拖拽时是否按着 Ctrl（= 松开写系统剪贴板，不移动） */
  const [dragCopy, setDragCopy] = useState(false)
  /** v0.7.67：正在拖拽的文件夹 id（拖文件夹期间非 null；与 dragIds（图片）互斥） */
  const [folderDragIds, setFolderDragIds] = useState<string[] | null>(null)
  /** v0.7.67：文件夹拖到不允许的落点（自身/子夹/现父夹）时的原因 —— 不给高亮，提示条红底显示 */
  const [dragBlock, setDragBlock] = useState('')
  /** v0.7.69：左侧树行「当前行」= 最近右键过的那一行（面板上细紫虚线框提示；没选中图/卡片时按 Delete 就删它里面当前命中的直接图） */
  const [scopeRowCur, setScopeRowCur] = useState<string | null>(null)
  const [compareOpen, setCompareOpen] = useState<string[] | null>(null)
  /** v0.7.51：对比里「当前格」下标（null = 未点选；点某格后可滚轮/缩略图切换它的图） */
  const [compareActive, setCompareActive] = useState<number | null>(null)
  const [pickerOpen, setPickerOpen] = useState<string[] | null>(null)
  const [toast, setToast] = useState('')
  const [diagOpen, setDiagOpen] = useState(false)
  /* v0.7.64：文件夹重命名弹框（null = 没开）。name = 打开时的原名（也是「没改动就关」的比对基准） */
  const [folderRename, setFolderRename] = useState<{ id: string; name: string } | null>(null)
  const [folderRenameErr, setFolderRenameErr] = useState('')
  const [folderRenameBusy, setFolderRenameBusy] = useState(false)

  /* ── v0.5.0：挑选单 / 打标签 / 看板 / 能力探针 ── */
  /* v0.7.39：一个挑选单 → 多个挑选单 + 自定义名称（见 lib/pickLists.ts）；picks 恒等于「当前挑选单」的 ids */
  const [pickStore, setPickStore] = useState<PickStore>(() => defaultPickStore())
  const pickLists = pickStore.lists
  const activePickId = pickStore.activeId
  const activePick = activePickListOf(pickStore)
  const picks = activePick.ids
  /* v0.7.45：并排显示哪些单（勾选的；持久化在 picklists.shown），显示顺序跟顶部按钮顺序 */
  const shownPickIds = pickStore.shown
  const shownPickLists = useMemo(
    () => pickLists.filter((l) => shownPickIds.includes(l.id)),
    [pickLists, shownPickIds],
  )
  const [tagTarget, setTagTarget] = useState<string[] | null>(null)
  /** v0.7.1：标签整理（同名合并 / 冒号改名）对话框 */
  /** v0.7.3：已移入回收站、但还没点「刷新」的条目 —— 视图里变灰，刷新后真消失 */
  const [trashedIds, setTrashedIds] = useState<string[]>([])
  const [hygieneOpen, setHygieneOpen] = useState(false)
  const [hygieneProgress, setHygieneProgress] = useState('')
  /** v0.7.2：跑完的结算单（待删旧标签清单）。有值 = 对话框切到结算页，关掉才清空 */
  const [hygieneResult, setHygieneResult] = useState<HygieneResult | null>(null)
  /**
   * v0.7.22：从"新建 / 追加"两态对话框改成**一个命令面板**（照主程序那个截图）。
   * `mode` 只决定面板里显示"列表"还是"新建表单"，两者在同一个面板里就地切换，
   * 不再需要从右键菜单先选一个（这样"新建看板"的能力没丢，又不多一条菜单）。
   */
  const [boardTarget, setBoardTarget] = useState<{ mode: 'pick' | 'new'; ids: string[] } | null>(null)
  /** 面板顶部搜索框的内容：**宿主端过滤**（boards.list 的 query 参数），不是本地筛全量 */
  const [boardQuery, setBoardQuery] = useState('')
  const [boardLoading, setBoardLoading] = useState(false)
  const [boardList, setBoardList] = useState<BoardOption[]>([])
  /** 未过滤的全量（只用于两件事：给「最近」反查名字、算"一共有多少个"） */
  const [allBoards, setAllBoards] = useState<BoardOption[]>([])
  /** 插件自己记的「最近用过」（SDK 没有这个字段，只能自己记 id + 时间） */
  const [recentBoards, setRecentBoards] = useState<{ id: string; at: number }[]>([])
  /* v0.7.65：连按两次 Q 弹出的挑选单面板（与 boardTarget 同形态；ids = 这批图） */
  const [pickPanel, setPickPanel] = useState<{ mode: 'pick' | 'new'; ids: string[] } | null>(null)
  const [pickQuery, setPickQuery] = useState('')
  /** 最近往里面加过图的挑选单（面板左栏「最近」；只存 id + 时间，名字从实时列表反查） */
  const [recentPickHits, setRecentPickHits] = useState<RecentPickHit[]>([])
  /** 第一次 Q 之前的快照：连按两次 Q 时用它把第一次 toggle 精确撤销（恢复到按 Q 之前） */
  const lastQRef = useRef<{ at: number; ids: string[]; listId: string; before: string[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [transfer, setTransfer] = useState('')
  const [probe, setProbe] = useState<ProbeResult[] | null>(null)
  const [probeOpen, setProbeOpen] = useState(false)
  const [probeRunning, setProbeRunning] = useState(false)
  const [probeWriteRunning, setProbeWriteRunning] = useState(false)
  /** Shift 范围选的锚点 */
  const anchorRef = useRef<string | null>(null)
  /** v0.7.0：文件夹卡片的 Shift 范围选锚点（与图片选中分开，互不干扰） */
  const folderAnchorRef = useRef<string | null>(null)

  const notify = useCallback((msg: string) => setToast(msg), [])
  const win = useWindowStage(notify, taskbarAutoExpand)

  const scanAbortRef = useRef(false)
  const lastFoldersRef = useRef<{ ids: string[]; includeSub: boolean } | null>(null)

  /* ══════════════ toast ══════════════ */

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(''), 3800)
    return () => window.clearTimeout(t)
  }, [toast])

  /* ══════════════ 启动：零扫描 ══════════════ */

  /**
   * 重新读取标签与分组（2026-11-27：修「标签归类不跟随主界面、扫描后也不更新」）
   * 触发点：扫描完成后自动、设置面板手动。
   * 合并策略：新组补空过滤器；旧组消失则丢弃；组内已不存在的标签 id 一起剔除
   * —— 避免残留 id 参与筛选导致「命中 0 但看不出为什么」。
   */
  const refreshTagData = useCallback(async (): Promise<GroupDiag | null> => {
    setTagsRefreshing(true)
    try {
      const res = await loadGroupsAndTags()
      setGroups(res.buckets)
      setDiag(res.diag)
      setFilters((prev) => {
        const next: Record<string, GroupFilter> = {}
        for (const b of res.buckets) {
          const valid = new Set(b.tags.map((t) => t.id))
          const cur = prev[b.id]
          next[b.id] = cur
            ? { ...cur, tagIds: cur.tagIds.filter((id) => valid.has(id)) }
            : { groupId: b.id, mode: 'any' as MatchMode, tagIds: [] }
        }
        return next
      })
      return res.diag
    } catch {
      return null
    } finally {
      setTagsRefreshing(false)
    }
  }, [])

  const boot = useCallback(async () => {
    setPhase('loading')
    setErrorMsg('')
    setProgress('正在读取宿主上下文…')
    try {
      const ctx = await pixcall.getContext<PluginContext>()
      const path = ctx?.library?.path ?? ''
      const server = ctx?.library?.fileServer ?? ''
      setLibPath(path)
      setFileServer(server)
      setInvocation(ctx?.invocation ?? null)

      const inv = ctx?.invocation
      let host: { id: string; name: string } | null = null
      if (inv?.location === 'folder_tree' && inv.selection?.entryIds?.[0]) {
        host = { id: String(inv.selection.entryIds[0]), name: '当前文件夹' }
      }

      setProgress('正在读取标签与文件夹…')
      const [folderList, groupResult, savedScope, recent, prefs, recentTags, impressionList] = await Promise.all([
        listFolders().catch(() => [] as FolderInfo[]),
        loadGroupsAndTags().catch(() => ({
          buckets: [] as GroupBucket[],
          diag: {
            byId: 0,
            byNum: 0,
            byMap: 0,
            unmapped: 0,
            groups: 0,
            tags: 0,
            at: '',
          } as GroupDiag,
        })),
        readSavedScope(),
        readRecentFolders(),
        loadSettings().catch(() => ({
          clickMode: 'double' as ClickMode,
          tagSort: defaultTagSort(),
          viewerInfo: true,
          viewerInfoWidth: DEFAULT_VIEWER_INFO_WIDTH,
          descOrder: false,
          scopePin: false,
          scopePinViews: { filter: false, grid: false, viewer: false, folders: false, picks: false },
          scopePinWidth: DEFAULT_SCOPE_PIN_WIDTH,
          folderSort: DEFAULT_FOLDER_SORT,
          includeSub: true,
          scopeOnlyHit: false,
          scopePinnedFolders: [] as string[],
          scopeExpandedFolders: [] as string[],
          scopeSingle: false,
          historyRows: 10,
          scopePinSide: 'left' as const,
          startView: 'filter' as const,
          externalApp: DEFAULT_EXTERNAL_APP,
          taskbarAutoExpand: false,
          railPlate: DEFAULT_RAIL_PLATE,
        })),
        loadRecentTags().catch(() => [] as string[]),
        readImpressionFolders().catch(() => [] as string[]),
      ])
      setClickMode(prefs.clickMode)
      setViewerInfo(prefs.viewerInfo)
      setViewerInfoWidth(prefs.viewerInfoWidth)
      setDescOrder(prefs.descOrder)
      setScopePin(prefs.scopePin)
      setScopePinViews(prefs.scopePinViews)
      setScopePinWidth(prefs.scopePinWidth)
      setFolderSort(prefs.folderSort)
      setIncludeSub(prefs.includeSub)
      setScopeOnlyHit(prefs.scopeOnlyHit)
      setPinnedFolders(prefs.scopePinnedFolders)
      setExpandedFolders(prefs.scopeExpandedFolders)
      setScopeSingle(prefs.scopeSingle)
      setHistoryRows(prefs.historyRows)
      setScopePinSide(prefs.scopePinSide)
      setStartView(prefs.startView)
      setExternalApp(prefs.externalApp)
      setTaskbarAutoExpand(prefs.taskbarAutoExpand)
      setRailPlate(prefs.railPlate)
      // v0.7.54：启动时按设置打开默认视图（筛选 / 看图 / 文件夹 / 挑选单）
      setView(prefs.startView)
      setTagSort(prefs.tagSort)
      setRecentTagIds(recentTags)
      setImpressionFolders(impressionList)
      setFolders(folderList)
      setFoldersLoaded(true)
      setGroups(groupResult.buckets)
      setDiag(groupResult.diag)
      setRecentFolders(recent)

      if (host) {
        const hit = folderList.find((f) => f.id === host?.id)
        if (hit) host = { id: host.id, name: hit.name }
      }
      setHostFolder(host)

      // 范围：右键指定的文件夹优先；否则恢复上次范围；否则全库
      const validIds = (ids: string[] | undefined) =>
        (ids ?? []).filter((id) => folderList.some((f) => f.id === id))
      /* v0.7.29：含子文件夹时，已选集合要**连子树一起**填进来 ——
         面板里子夹的方框才是勾着的（与筛选真值一致）。
         以前这里只放夹本身，于是「含子文件夹」勾着、子夹方框却空着。 */
      const tree0 = buildFolderTree(folderList)
      const withSub = (ids: string[]) => {
        const set = new Set<string>()
        for (const id of ids) for (const x of scopeFolderIds(tree0, id, true)) set.add(x)
        return [...set]
      }
      const restore = (ids: string[], inc: boolean) => (inc ? withSub(ids) : ids)
      /* v0.7.47：含子文件夹改由设置统一管（默认开）—— 不再读 savedScope 里的旧 includeSub */
      const inc = prefs.includeSub
      if (host) {
        setScope({ kind: 'folders', ids: restore([host.id], inc), includeSub: inc })
      } else if (savedScope && savedScope.kind === 'folders') {
        const ids = validIds(savedScope.ids)
        setScope(ids.length > 0 ? { kind: 'folders', ids: restore(ids, inc), includeSub: inc } : { kind: 'all' })
      } else if (savedScope && savedScope.kind === 'all' && savedScope.exclude && savedScope.exclude.length > 0) {
        /* v0.7.48：排除模式（全库 − 排除夹）也要恢复 */
        const ex = validIds(savedScope.exclude)
        setScope(ex.length > 0 ? { kind: 'all', exclude: topLevelIds(tree0, ex), includeSub: inc } : { kind: 'all' })
      } else {
        setScope({ kind: 'all' })
      }

      const init: Record<string, GroupFilter> = {}
      for (const g of groupResult.buckets) init[g.id] = { groupId: g.id, mode: 'any', tagIds: [] }
      const saved = await loadSavedFilter()
      if (saved) {
        for (const f of saved) if (init[f.groupId]) init[f.groupId] = f
      }
      setFilters(init)

      // 挑选单与上次的探针结论（都在插件 storage 里，跟库无关）
      const [savedPickStore, probeRes, recentPickHits0] = await Promise.all([
        loadPickStore(),
        loadProbeResults(),
        loadRecentPickLists(),
      ])
      setPickStore(savedPickStore)
      setProbe(probeRes)
      setRecentPickHits(recentPickHits0)

      // 数据：只读上次缓存
      const cached = await loadScan(path)
      if (cached && cached.length > 0) {
        setFullData(cached)
        setFullSource('cache')
        setFullAt((await peekScanManifest())?.savedAt ?? '')
      }
      setProgress('')
      setPhase('ready')
    } catch (e) {
      setPhase('error')
      setErrorMsg(String(e))
    }
  }, [])

  useEffect(() => {
    void boot()
  }, [boot])

  /* 范围变化：持久化 + 记录最近使用 */
  useEffect(() => {
    if (phase !== 'ready') return
    if (scope.kind === 'folders') {
      lastFoldersRef.current = { ids: scope.ids, includeSub: scope.includeSub }
      if (scope.ids.length > 0) {
        setRecentFolders((prev) => {
          const next = [...scope.ids, ...prev.filter((id) => !scope.ids.includes(id))].slice(0, RECENT_FOLDERS_LIMIT)
          void writeRecentFolders(next).catch(() => {})
          return next
        })
      }
    }
    const saved: SavedScope =
      scope.kind === 'folders'
        ? { kind: 'folders', ids: scope.ids, includeSub: scope.includeSub }
        : scope.exclude && scope.exclude.length > 0
          ? { kind: 'all', exclude: scope.exclude, includeSub: scope.includeSub !== false }
          : { kind: 'all' }
    void pixcall.storage.set(SAVED_SCOPE_KEY, JSON.stringify(saved)).catch(() => {})
  }, [scope, phase])

  /* 条件变化 → 存回 storage */
  useEffect(() => {
    if (phase !== 'ready') return
    const active = Object.values(filters).filter((f) => f.tagIds.length > 0)
    void writeSavedFilter(active).catch(() => {})
  }, [filters, phase])

  /* ══════════════ 派生数据 ══════════════ */

  /* v0.7.35：树每层的兄弟顺序跟随 folderSort（host/manual/name/count）；BFS/并集这些与顺序无关，跟着树走不变
     v0.7.38：「最近」用最近操作印象记录（impressionFolders）当同层排序依据 */
  const tree = useMemo(() => buildFolderTree(folders, folderSort, impressionFolders), [folders, folderSort, impressionFolders])
  /* v0.7.43：文件排序叠加（用户确认：1 乙 网格+文件夹卡片；2 乙 仅非「主程序」；3 甲 整体倒序；4 根散图最后）
     —— 只在选了 手动/最近/名称/数量 时生效；「主程序」返回 null = 原有文件顺序不变 */
  const folderRank = useMemo(() => (folderSort.key === 'host' ? null : folderOrderMap(tree)), [folderSort.key, tree])

  /* v0.7.63：库根文件夹 id（唯一顶层文件夹 —— 与范围面板「库根行」同一口径）。
     用于把「拖到空白 / 库根行 / 库根散图卡」的落点换算成真实文件夹 id（移动时 parentId 要用）。 */
  const rootFolderId = useMemo(() => {
    const top = tree.children.get('') ?? []
    return top.length === 1 ? top[0].id : null
  }, [tree])
  /** 文件夹 id → 展示名（库根固定叫「库根」；查不到退回 id） */
  const folderDisplayName = useCallback(
    (id: string): string => {
      if (rootFolderId && id === rootFolderId) return '库根'
      return folders.find((f) => f.id === id)?.name ?? id
    },
    [folders, rootFolderId],
  )
  /** v0.7.49：记住展开状态（最多 200 个 id）。v0.7.67 挪到前面：moveFoldersTo 移动成功后要自动展开目标夹 */
  const saveExpandedFolders = useCallback((ids: string[]) => {
    const uniq: string[] = []
    const seen = new Set<string>()
    for (const id of ids) {
      if (!id || seen.has(id)) continue
      seen.add(id)
      uniq.push(id)
      if (uniq.length >= 200) break
    }
    setExpandedFolders(uniq)
  }, [])
  /** v0.7.63：cutIds 的同步镜像（document 级 drop/keydown 回调里读它，避免闭包过期） */
  const cutIdsRef = useRef<string[]>([])
  useEffect(() => {
    cutIdsRef.current = cutIds
  }, [cutIds])
  /** v0.7.63：正在拖的条目 id 镜像（document 级 dragover/drop 回调里读它，避免闭包过期） */
  const dragIdsRef = useRef<string[] | null>(null)
  /** v0.7.67：正在拖的文件夹 id 镜像（同上） */
  const folderDragIdsRef = useRef<string[] | null>(null)
  /** v0.7.69：左侧树行「当前行」镜像（keydown 回调里读它，避免闭包过期） */
  const scopeRowCurRef = useRef<string | null>(null)
  useEffect(() => {
    scopeRowCurRef.current = scopeRowCur
  }, [scopeRowCur])
  /* v0.7.69：切视图 / 进夹 / 改范围 / 选中了图片或打开了查看器 → 清掉左侧「当前行」
     （Delete 以图片选中、文件夹卡片选中优先；范围一变，之前右键的那一行多半已不在视野/语境里） */
  useEffect(() => {
    setScopeRowCur(null)
  }, [view, folderId, scope])
  useEffect(() => {
    if (selection.length > 0 || viewerIdx !== null) setScopeRowCur(null)
  }, [selection, viewerIdx])

  const scoped = useMemo(() => filterByScope(fullData, scope, tree), [fullData, scope, tree])

  const activeFilters = useMemo(() => Object.values(filters).filter((f) => f.tagIds.length > 0), [filters])

  /**
   * v0.7.17：当前生效的专注状态。
   * 只有「范围仍是当初设的那个」才算还在专注 —— 中途手动改过范围，就当他退出了专注，
   * 菜单勾选态跟着灭（否则会显示"专注中"，实际范围早换了）。
   */
  const focusActive = useMemo(
    () => (focus && sameScope(scope, focus.applied) ? focus : null),
    [focus, scope],
  )
  /** 'filter' 仅筛选（条件照旧）/ 'all' 专注（看全部）/ null 没在专注 */
  const focusMode = focusActive?.mode ?? null
  /** 页脚胶囊要显示的文件夹名（找不到就退回 id，不编名字） */
  const focusFolderName = useMemo(() => {
    if (!focusActive) return ''
    return folders.find((x) => x.id === focusActive.folderId)?.name ?? `#${focusActive.folderId}`
  }, [focusActive, folders])

  /* ── v0.7.49：内存倒排位图索引（替代逐条 × 逐标签比对） ──
     fullData 变了（启动 / 扫描 / 标签写回产新数组）才重建索引；筛选 = 位图按位与/或/非。 */
  const tagIndex = useMemo(() => buildTagIndex(fullData), [fullData])
  /** 当前范围（scoped）对应的位图（按 scoped 列表置位；O(范围条数) 一次，范围不变不重算） */
  const scopedBits = useMemo(() => bitsFromIds(tagIndex, scoped.map((e) => e.id)), [tagIndex, scoped])
  const scopedById = useMemo(() => new Map(scoped.map((m) => [m.id, m])), [scoped])

  const matchedIds = useMemo(() => {
    /* v0.7.17：「专注·看全部」时**临时绕过标签条件**。
       注意是"绕过"，不是"清空" —— filters state 一个字都不改，退出后条件原样还在。
       这里直接返回范围内的全部 id，下游（matchedEntries / 命中数 / 全选 / 导出 / 右键批量）
       全都跟着走，不会出现"网格是全的、命中数还是筛后的"这两套数。 */
    if (focusMode === 'all') return scoped.map((e) => e.id)
    return applyFiltersBitset(tagIndex, Object.values(filters), scopedBits)
  }, [scoped, filters, focusMode, tagIndex, scopedBits])

  const matchedEntries = useMemo(() => {
    const out: MediaEntry[] = []
    for (const id of matchedIds) {
      const e = scopedById.get(id)
      if (e) out.push(e)
    }
    return out
  }, [matchedIds, scopedById])

  /**
   * v0.7.41（用户口径甲）/ v0.7.49（位图结果派生）：
   * 命中结果分布在多少个文件夹里 —— 按条目 parentId 去重（= 直接命中数 >0 的夹数；
   * 库根散图 parentId 为空不计）；同时得到每个文件夹的「子树命中数」给范围面板每行显示。
   */
  const hitStats = useMemo(() => {
    const direct = new Map<string, number>()
    for (const e of matchedEntries) {
      if (!e.parentId) continue
      direct.set(e.parentId, (direct.get(e.parentId) ?? 0) + 1)
    }
    const hitByFolder = new Map<string, number>()
    const walk = (id: string, guard: number): number => {
      if (guard > 64) return 0
      let n = direct.get(id) ?? 0
      for (const c of tree.children.get(id) ?? []) n += walk(c.id, guard + 1)
      hitByFolder.set(id, n)
      return n
    }
    for (const f of tree.children.get('') ?? []) walk(f.id, 0)
    return { hitByFolder, folderCount: direct.size }
  }, [matchedEntries, tree])
  const matchedFolderCount = hitStats.folderCount
  const hitByFolder = hitStats.hitByFolder

  const tagTokens = useMemo(() => splitTagTokens(tagQuery), [tagQuery])

  /**
   * 当前视图真正展示的条目：
   *   看图视图 / 筛选视图 → 全部命中
   *   文件夹视图（已进入某个夹）→ 只留该夹的命中
   */
  const viewEntries = useMemo(() => {
    const base0 =
      view !== 'folders' || folderId === null
        ? matchedEntries
        : matchedEntries.filter((e) => (e.parentId || '') === folderId)
    // v0.7.43：非「主程序」文件夹排序 → 先把图按文件夹显示顺序分组（同夹内稳定保持原顺序，找不到夹的排最后）
    const base = folderRank ? sortEntriesByFolderOrder(base0, folderRank) : base0
    // v0.7.13 倒序：只反转"要显示的这份"，不动 matchedEntries —— 命中数是同一个数，
    // 反转的是顺序。查看器翻页 / 胶片条 / Shift 范围选 / 删完跳下一张都吃 activeList，
    // 所以它们会自动跟着倒，这是有意的（用户已确认"一起倒"）。
    // v0.7.43（用户选 3 甲）：有文件夹排序叠加时，倒序 = 整体倒过来（文件夹组先后也倒、每组里图片也倒）。
    return descOrder ? [...base].reverse() : base
  }, [view, folderId, matchedEntries, descOrder, folderRank])

  /**
   * v0.7.0：文件夹主视图的卡片分组。
   * 只在该视图下算（其它视图用不到）—— 2.4 万条分一次组不算贵，但没必要每次切视图都算。
   * 与 FolderView 内部用的是同一个 groupByFolder，所以分组口径完全一致。
   * ⚠ v0.7.13：**倒序不在这里做** —— 卡片真正渲染在 FolderView 里，它自己按 descOrder 反转
   * （含夹内图片顺序，必须与 App 的 viewEntries 同口径，否则 onOpen(index) 会打开错的那张）。
   * 这里只给右键批量操作按 id 查找用，顺序无关。
   */
  const folderBuckets = useMemo<FolderBucket[]>(() => {
    if (!(view === 'folders' && folderId === null)) return []
    const bs = groupByFolder(matchedEntries, tree)
    if (!folderRank) return bs
    // v0.7.43：文件夹卡片（以及右键/Q/T/B 批量作用的选中夹遍历）也按当前文件夹排序；找不到夹的排最后
    return bs
      .map((b, i) => ({ b, i, r: folderRank.get(b.id) ?? Number.MAX_SAFE_INTEGER }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map((x) => x.b)
  }, [view, folderId, matchedEntries, tree, folderRank])

  /* ── v0.5.0：全库索引（挑选单可能引用当前范围外的条目）+ 挑选单条目 ── */
  const allById = useMemo(() => new Map(fullData.map((e) => [e.id, e])), [fullData])

  /* ══ v0.7.38：最近操作印象 → 把图片所在文件夹（含整条上级路径）挪到「最近」排序记录最前 ══ */
  const markImpressionFolders = useCallback((folderIds: string[]) => {
    if (folderIds.length === 0) return
    setImpressionFolders((prev) => {
      const next = mergeRecentFolders(prev, folderIds, IMPRESSION_FOLDERS_LIMIT)
      if (next.length === prev.length && next.every((x, i) => x === prev[i])) return prev
      void writeImpressionFolders(next).catch(() => {})
      return next
    })
  }, [])

  /** 一批条目 id → 每张图所在文件夹 + 整条上级路径（按条目顺序去重）；未知/库根图跳过 */
  const markFoldersFromEntryIds = useCallback(
    (ids: string[]) => {
      const add: string[] = []
      for (const id of ids) {
        const parent = allById.get(id)?.parentId || ''
        if (!parent) continue
        for (const fid of folderChain(tree, parent)) add.push(fid)
      }
      markImpressionFolders(add)
    },
    [allById, tree, markImpressionFolders],
  )

  /* ══════════════ v0.7.51：复制图片全部标签 / 粘贴全部标签 ══════════════ */

  /** 标签 id → 名字 / 顺序（按筛选页分组顺序）；名字 → id 用于粘贴时先认本地已有标签 */
  const tagLookup = useMemo(() => {
    const nameById = new Map<string, string>()
    const order = new Map<string, number>()
    const idByName = new Map<string, string>()
    let i = 0
    for (const g of groups) {
      for (const t of g.tags) {
        const nm = String(t.name ?? '').trim()
        if (!nameById.has(t.id)) {
          nameById.set(t.id, t.name)
          order.set(t.id, i)
          i += 1
        }
        if (nm && !idByName.has(nm)) idByName.set(nm, t.id)
      }
    }
    return { nameById, order, idByName }
  }, [groups])

  /** 复制这张图的全部标签名到剪贴板（一行一个，顺序跟筛选页分组一致） */
  const copyAllTags = useCallback(
    async (entryId: string) => {
      const e = allById.get(entryId)
      if (!e) {
        notify('找不到这张图')
        return
      }
      const ids = [...new Set(e.tagIds)].sort(
        (a, b) => (tagLookup.order.get(a) ?? 1e9) - (tagLookup.order.get(b) ?? 1e9),
      )
      const names = ids.map((id) => tagLookup.nameById.get(id)).filter((n): n is string => Boolean(n))
      if (names.length === 0) {
        notify('这张图没有标签，没有可复制的')
        return
      }
      const text = formatTagClipboard(names)
      try {
        await copyText(text)
      } catch (err) {
        notify(`复制到剪贴板失败：${String((err as Error)?.message ?? err).slice(0, 100)}`)
        return
      }
      notify(`已复制 ${names.length} 个标签：${names.slice(0, 3).join('、')}${names.length > 3 ? ' 等' : ''}`)
    },
    [allById, notify, tagLookup],
  )

  /**
   * 粘贴全部标签到这张图：追加并集（原有标签保留），剪贴板里一行一个标签名；
   * 已有标签直接用 id，库里没有的自动新建（与打标签同一套 setTags 写回/刷新逻辑）。
   */
  const pasteAllTags = useCallback(
    async (entryId: string) => {
      if (busy) return
      const e = allById.get(entryId)
      if (!e) {
        notify('找不到这张图')
        return
      }
      let raw = ''
      try {
        if (!navigator.clipboard?.readText) throw new Error('当前环境没有剪贴板读取接口')
        raw = await navigator.clipboard.readText()
      } catch (err) {
        notify(`读不到剪贴板：${String((err as Error)?.message ?? err).slice(0, 100)}`)
        return
      }
      const names = parseTagClipboard(raw)
      if (names.length === 0) {
        notify('剪贴板里没有标签文本（「复制图片全部标签」复制出来是一行一个标签名）')
        return
      }
      const onIds: string[] = []
      const newNames: string[] = []
      for (const n of names) {
        const id = tagLookup.idByName.get(n)
        if (id) onIds.push(id)
        else newNames.push(n)
      }
      setBusy(true)
      setTransfer('正在粘贴标签…')
      try {
        const r = await setTags([entryId], { onTagIds: onIds, offTagIds: [], names: newNames }, null)
        if (r.problems.length > 0) console.warn('[粘贴标签] 明细：', r.problems)
        if (r.finalTagIds.size > 0) {
          setFullData((prev) =>
            prev.map((x) => {
              const next = r.finalTagIds.get(x.id)
              return next ? { ...x, tagIds: next } : x
            }),
          )
          setViewerDetail((prev) =>
            prev && r.finalTagIds.has(prev.id) ? { ...prev, tagIds: r.finalTagIds.get(prev.id) ?? [] } : prev,
          )
        }
        void refreshTagData()
        const finalTags = r.finalTagIds.get(entryId) ?? []
        const pTail = r.problems.length > 0 ? `；${r.problems.length} 个标签没建成，已跳过（详情见控制台）` : ''
        if (r.changed === 0 && r.failed === 0) {
          notify(`这些标签本来就在这张图上（${finalTags.length || e.tagIds.length} 个），没有变化${pTail}`)
        } else {
          const failTail = r.failed > 0 ? `，${r.failed} 张没写成` : ''
          notify(`已粘贴标签：这张图现在共 ${finalTags.length} 个标签${failTail}${pTail}`)
        }
      } catch (err) {
        notify(`粘贴标签失败：${String((err as Error)?.message ?? err).slice(0, 120)}`)
      } finally {
        setBusy(false)
        setTransfer('')
      }
    },
    [allById, busy, notify, refreshTagData, setFullData, setViewerDetail, tagLookup],
  )

  const pickEntries = useMemo(() => {
    const out: MediaEntry[] = []
    for (const id of picks) {
      const e = allById.get(id)
      if (e) out.push(e)
    }
    // v0.7.13 倒序：挑选单也跟随（用户选"3 跟随"）—— 倒过来 = 最近加的在最前
    return descOrder ? out.reverse() : out
  }, [picks, allById, descOrder])

  /** 挑选单里在当前数据中找不到的条目数（没扫描 / 已被删） */
  const pickMissing = picks.length - pickEntries.length

  /* v0.7.45：并排显示的每个单各自的条目（排序规则与当前单一致：倒序跟着反） */
  const pickPanes = useMemo(
    () =>
      shownPickLists.map((list) => {
        const out: MediaEntry[] = []
        for (const id of list.ids) {
          const e = allById.get(id)
          if (e) out.push(e)
        }
        const entries = descOrder ? out.reverse() : out
        return { list, entries, missing: list.ids.length - entries.length }
      }),
    [shownPickLists, allById, descOrder],
  )

  /** 当前视图真正在看的这一批（挑图 / 全选 / 反选的作用对象） */
  const activeList = view === 'picks' ? pickEntries : viewEntries

  /* ── v0.7.27：范围面板是否常驻左侧 ──
     v0.7.28：**全屏看图与网格分开**（用户要求"网格看图和全屏看图分开"）——
     开着查看器时看 `viewer` 那一项，否则看当前 View 那一项。
     注意 `viewerIdx !== null` 时 `view` 可能仍是 grid / folders（查看器是叠在上面的层），
     所以不能用 `scopePinViews[view]` 判全屏。 */
  const scopePinned = scopePin && (viewerIdx !== null ? scopePinViews.viewer : scopePinViews[view])

  /**
   * v0.7.66：看图视图里「当前指着的那张图」所在的文件夹 → 左侧范围面板自动展开并定位到那一行。
   * 只在「范围不是恰好 1 个文件夹」（全库 / 多选 / 排除）时定位 —— 单选一个夹时面板的滚动本来就跟着范围走。
   * 取图：单图查看器 = 当前那张；网格 = 恰好选中 1 张；多选 / 没选 = 不定位。
   * 图在库根散图（parentId 为空或是库根夹）→ 定位库根行；夹不在树里（已删）→ 不定位。
   * 只做视觉定位（展开 + 滚动 + 高亮），不改勾选、不改范围。
   */
  /* v0.7.72：定位的「触发对象」= 当前选中的那张图本身（entry id），不再只看它所在的夹 id。
     用户 2027-01-01 反馈：同一深层夹里换一张图（夹没变）时原来不重新定位 —— 手动收起/折叠过就再也回不来。
     面板关着时不定位（Q3 甲）；打开面板那一刻也要能补上定位（ScopeControl 的触发串含 showPanel）。 */
  const locateTargetId = useMemo<string | null>(() => {
    if (view !== 'grid') return null
    /* v0.7.68：只有「真的只勾了一个文件夹」（scope.ids 恰好 1 个）才不跟图 —— 面板滚动跟着范围走。
       勾了多个文件夹、勾一个父夹连带子夹（含子文件夹开着时面板会勾上父夹+整棵子树）、勾了库根行（全树都勾上）
       都算多选 → 照常定位。以前用 topLevelIds(...).length === 1 判「单夹」，把「父夹带子夹」「库根行」也当成单夹
       而不定位，导致多选文件夹时多数时候不跟图（用户 2026-12-31 反馈）。 */
    if (scope.kind === 'folders' && scope.ids.length === 1) return null
    return viewerIdx !== null ? (activeList[viewerIdx]?.id ?? null) : selection.length === 1 ? selection[0] : null
  }, [view, scope, viewerIdx, activeList, selection])
  const locateImageFolderId = useMemo<string | null>(() => {
    if (!locateTargetId) return null
    const pid = allById.get(locateTargetId)?.parentId || ''
    if (!pid) return rootFolderId
    if (rootFolderId && pid === rootFolderId) return rootFolderId
    return tree.byId.has(pid) ? pid : null
  }, [locateTargetId, allById, tree, rootFolderId])


  /* ── v0.7.27：范围/条件变了、结果换了一批 → 看图尽量停在"同一张图"上 ──
     改之前的行为：只是"变短就把 index 收回来"，结果范围一改，index 没动、画面却换成了另一张，
     看着像"随便跳了一张"。这里按 id 重定位。
     ★ 判据是 **activeList 的引用变没变**（它和 viewEntries/pickEntries 都是 useMemo，引用稳定）：
       用户按 → / ← 换图时引用不变，不会误跳回上一张；
       范围/条件/删除导致列表重算时引用才变，这时才去找旧 id。 */
  const viewerAnchorRef = useRef<{ id: string; list: MediaEntry[] } | null>(null)
  useEffect(() => {
    if (viewerIdx === null) {
      viewerAnchorRef.current = null
      return
    }
    const cur = activeList[viewerIdx]
    if (!cur) return
    const prev = viewerAnchorRef.current
    if (prev && prev.list !== activeList && prev.id !== cur.id) {
      const at = activeList.findIndex((x) => x.id === prev.id)
      if (at >= 0 && at !== viewerIdx) {
        viewerAnchorRef.current = { id: prev.id, list: activeList }
        setViewerIdx(at)
        return
      }
    }
    viewerAnchorRef.current = { id: cur.id, list: activeList }
  }, [activeList, viewerIdx])

  /* ══════════════ v0.7.8：单图查看器右侧「文件信息」 ══════════════ */

  /** 当前正在看的这一张（null = 没在看图） */
  const curViewer = viewerIdx !== null ? (activeList[viewerIdx] ?? null) : null
  const curViewerId = curViewer?.id ?? null

  /* v0.7.38：单图查看器「看过」—— 打开或翻到某张图就把它所在文件夹（整条路径）记进最近操作印象 */
  const lastViewedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!curViewerId) {
      lastViewedRef.current = null
      return
    }
    if (lastViewedRef.current === curViewerId) return
    lastViewedRef.current = curViewerId
    markFoldersFromEntryIds([curViewerId])
  }, [curViewerId, markFoldersFromEntryIds])

  /** tagId → 名字：标签列表显示、"移除成功"的提示都要用 */
  const tagNameById = useMemo(() => {
    const m = new Map<string, string>()
    for (const g of groups) for (const t of g.tags) if (!m.has(t.id)) m.set(t.id, t.name)
    return m
  }, [groups])

  /**
   * 没写完的草稿。为什么不用组件内的 setTimeout：
   * 切图 / 关查看器会让面板卸载，卸载后再 setState 既无意义也保不住数据。
   * 所以草稿放在 App，靠 curViewerId 变化的 cleanup 统一 flush —— 用户"打完字直接切下一张"也不会丢。
   */
  const draftRef = useRef<{ id: string; kind: 'name' | 'description'; value: string } | null>(null)
  const draftTimer = useRef<number | null>(null)
  const viewerIdRef = useRef<string | null>(null)
  viewerIdRef.current = curViewerId

  const flushViewerDraft = useCallback(async () => {
    if (draftTimer.current !== null) {
      window.clearTimeout(draftTimer.current)
      draftTimer.current = null
    }
    const d = draftRef.current
    if (!d) return
    draftRef.current = null
    const res = d.kind === 'name' ? await renameEntry(d.id, d.value) : await saveDescription(d.id, d.value)
    if (!res.ok) {
      // 失败必须让输入框滚回库里的值：不然用户看着"名字已经是新的"，库里其实没变
      notify(`${d.kind === 'name' ? '改名' : '保存描述'}失败：${res.reason}`)
      setDetailResetTick((n) => n + 1)
      return
    }
    if (d.kind === 'name') {
      const nm = d.value.trim()
      // 本地数据一起改：网格、胶片条、查看器标题立刻跟着变（这就是"互通"里我能保证的那半边）
      setFullData((prev) => prev.map((e) => (e.id === d.id ? { ...e, name: nm } : e)))
      setViewerDetail((prev) => (prev && prev.id === d.id ? { ...prev, name: nm } : prev))
    } else {
      setViewerDetail((prev) => (prev && prev.id === d.id ? { ...prev, description: d.value } : prev))
    }
  }, [notify])

  /** 面板每次按键都上报（800ms 防抖），失焦/回车走 flushViewerDraft 立即写 */
  const onViewerDraft = useCallback(
    (kind: 'name' | 'description', value: string) => {
      const id = viewerIdRef.current
      if (!id) return
      draftRef.current = { id, kind, value }
      if (draftTimer.current !== null) window.clearTimeout(draftTimer.current)
      draftTimer.current = window.setTimeout(() => {
        void flushViewerDraft()
      }, 800)
    },
    [flushViewerDraft],
  )

  const commitViewerDraft = useCallback(() => {
    void flushViewerDraft()
  }, [flushViewerDraft])

  /**
   * v0.7.18：面板上按 Esc 要"真撤销"。
   *
   * 原来只有 setState 退回旧值 + blur()，但 blur 会触发 onBlur → commitViewerDraft，
   * 而 draftRef 里还躺着刚敲的那份 → 撤销完立刻又被写回去，界面上看起来"Esc 没用"
   * （实测：长名字按 Esc，框还是 84px 高、库里也真被改了）。
   * 所以撤销时必须先把这份没落盘的草稿丢掉，之后 flush 自然就成了空操作。
   */
  const cancelViewerDraft = useCallback((kind: 'name' | 'description') => {
    const d = draftRef.current
    if (!d || d.kind !== kind) return
    draftRef.current = null
    if (draftTimer.current !== null) {
      window.clearTimeout(draftTimer.current)
      draftTimer.current = null
    }
  }, [])

  /** 换图 / 关查看器 → 先把上一张的草稿落盘（cleanup 在依赖变化前执行，正好） */
  useEffect(() => {
    return () => {
      void flushViewerDraft()
    }
  }, [curViewerId, flushViewerDraft])

  /**
   * 现读这一张的宿主详情。
   * 依赖只放 id：改名/改标签会让 fullData 变，但 id 没变 → 不重读，
   * 否则每次写回都重读一次，正在输入的框会被回读值打断。
   */
  useEffect(() => {
    if (!curViewerId) {
      setViewerDetail(null)
      setDetailLoading(false)
      return
    }
    let alive = true
    setDetailLoading(true)
    setViewerDetail(null)
    void readEntryDetail(curViewerId).then((d) => {
      if (!alive) return
      setViewerDetail(d)
      setDetailLoading(false)
    })
    return () => {
      alive = false
    }
  }, [curViewerId])

  /** 标签 × 一步移除 */
  const removeViewerTag = useCallback(
    async (tagId: string) => {
      const id = viewerIdRef.current
      if (!id) return
      await flushViewerDraft()
      // ★ tags 是**整份替换**（SDK 没有 removeTag）。必须现读最新 tagIds，
      //   拿本地缓存写回会把这期间别处新加的标签一起抹掉。
      const latest = await readEntryDetail(id)
      if (!latest) {
        notify('读不到这张图的标签，稍后再试')
        return
      }
      if (!latest.tagIds.includes(tagId)) {
        notify('这张图上已经没有这个标签了')
        setViewerDetail(latest)
        return
      }
      const next = latest.tagIds.filter((t) => t !== tagId)
      const res = await setEntryTags(id, next)
      if (!res.ok) {
        notify(`移除标签失败：${res.reason}`)
        return
      }
      setFullData((prev) => prev.map((e) => (e.id === id ? { ...e, tagIds: next } : e)))
      setViewerDetail((prev) => (prev && prev.id === id ? { ...prev, tagIds: next } : prev))
      notify(`已移除标签「${tagNameById.get(tagId) ?? tagId}」`)
    },
    [flushViewerDraft, notify, tagNameById],
  )

  /** 进入这张图所在的文件夹（跳到插件自己的文件夹视图 —— 主界面跳转做不到，SDK 没有导航接口） */
  const jumpToViewerFolder = useCallback(
    (folderId: string) => {
      if (!folderId) {
        notify('这张图在库根，没有可进入的文件夹')
        return
      }
      if (!folders.some((f) => f.id === folderId)) {
        notify('这个文件夹不在当前文件夹列表里，无法跳转')
        return
      }
      setViewerIdx(null)
      setFolderId(folderId)
      setView('folders')
    },
    [folders, notify],
  )

  const viewerTagList = useMemo<ViewerInfoTag[]>(() => {
    const ids = viewerDetail?.tagIds ?? curViewer?.tagIds ?? []
    return ids.map((id) => ({ id, name: tagNameById.get(id) ?? `#${id}` }))
  }, [viewerDetail, curViewer, tagNameById])

  const viewerFolder = useMemo(() => {
    const pid = viewerDetail?.parentId ?? curViewer?.parentId ?? ''
    if (!pid) return { id: '', name: null as string | null, jumpable: false }
    const f = folders.find((x) => x.id === pid)
    return { id: pid, name: f?.name ?? `#${pid}`, jumpable: Boolean(f) }
  }, [viewerDetail, curViewer, folders])

  /** v0.7.45：按给定列表顺序做选中（并排挑选单时各块用自己那一单的顺序，Shift 连选不乱） */
  const applySelectOn = useCallback((listIds: string[], id: string, mode: SelectMode) => {
    if (mode === 'toggle') {
      // Ctrl 加选不挪锚点：Shift 范围选要从「最后一次普通点击」那格量起
      if (!anchorRef.current) anchorRef.current = id
      setSelection((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
      return
    }
    if (mode === 'range') {
      const a = anchorRef.current ? listIds.indexOf(anchorRef.current) : -1
      const b = listIds.indexOf(id)
      if (a < 0 || b < 0) {
        anchorRef.current = id
        setSelection([id])
        return
      }
      const [lo, hi] = a <= b ? [a, b] : [b, a]
      setSelection(listIds.slice(lo, hi + 1))
      return
    }
    anchorRef.current = id
    setSelection([id])
  }, [])

  const applySelect = useCallback(
    (id: string, mode: SelectMode) => {
      applySelectOn(
        activeList.map((e) => e.id),
        id,
        mode,
      )
    },
    [activeList, applySelectOn],
  )

  const selectAllInView = useCallback(() => {
    setSelection(activeList.map((e) => e.id))
    if (activeList.length > 0) anchorRef.current = activeList[0].id
  }, [activeList])

  const invertSelection = useCallback(() => {
    setSelection((prev) => {
      const set = new Set(prev)
      return activeList.map((e) => e.id).filter((id) => !set.has(id))
    })
  }, [activeList])

  /* ══════════════ v0.7.61：文件夹主视图的工具条按钮以「含命中文件的文件夹」为单位 ══════════════
     用户 2026-12-29：「看图视图页面顶部的『全选』『加入』『挑选单』『取消选择』与数据，在文件夹视图页面
     也能相应地以包含文件的文件夹生效」。folderBuckets 与 FolderView 内部同一套分组（groupByFolder），
     所以这里选中的 id 和卡片上的选中状态完全一致。 */
  const folderMainView = view === 'folders' && folderId === null
  /** 选中文件夹里的全部命中文件（按文件夹顺序拼接；给工具条计数与「加入挑选单」用） */
  const selectedFolderFiles = useMemo(() => {
    if (!folderMainView) return [] as MediaEntry[]
    const set = new Set(folderSel)
    const out: MediaEntry[] = []
    for (const b of folderBuckets) if (set.has(b.id)) out.push(...b.entries)
    return out
  }, [folderMainView, folderBuckets, folderSel])
  /** 全选当前视图里的文件夹卡片（等价于右键菜单里的 folder.selectAll） */
  const selectAllFolders = useCallback(() => {
    const ids = folderBuckets.map((b) => b.id)
    setFolderSel(ids)
    folderAnchorRef.current = ids[0] ?? null
  }, [folderBuckets])

  /* ══════════════ v0.7.63：拖拽 / 复制 / 剪切 / 粘贴（库内整理） ══════════════
     用户 2026-12-31 确认的范围：
       · 拖拽源 = 图片卡（看图网格 / 进入文件夹后的网格 / 挑选单）；文件夹卡与左侧树行只当落点
       · 拖拽默认 = 库内移动（宿主 entries.update parentId）；按住 Ctrl 拖 = 把这批文件写进系统剪贴板
       · Ctrl+C = 写系统剪贴板（文件列表）；Ctrl+X = 标记剪切；Ctrl+V = 移动到目标文件夹
       · 落点 = 文件夹卡 / 左侧树行（含库根行）/ 网格或文件夹视图空白（= 库根）
       · 粘贴目标 = 文件夹视图选中的单个夹 / 已进入的夹 / 右键指定的夹或树行 */

  /** 移动后同步本地数据（视图立刻反映）；顺手刷新文件夹总数 + 把扫描缓存写回 */
  const applyMovedLocal = useCallback(
    (ids: string[], targetId: string) => {
      const set = new Set(ids)
      const next = fullData.map((e) => (set.has(e.id) ? { ...e, parentId: targetId } : e))
      setFullData(next)
      setSelection((prev) => prev.filter((x) => !set.has(x)))
      setCutIds((prev) => prev.filter((x) => !set.has(x)))
      void listFolders().then((list) => setFolders(list)).catch(() => {})
      void saveScan(next, libPath).catch(() => {})
    },
    [fullData, libPath],
  )

  /** 把一批条目移动到 targetId（库根用 rootFolderId）；>50 张先确认；逐条容错；进度写到全局 progress */
  const moveEntriesTo = useCallback(
    async (ids: string[], targetId: string) => {
      if (ids.length === 0 || !targetId) return
      const targetName = folderDisplayName(targetId)
      if (ids.length > 50) {
        try {
          const res = await pixcall.window.showMessageBox({
            type: 'question',
            title: '移动到文件夹',
            message: `把 ${ids.length} 张图移动到「${targetName}」？`,
            detail: '移动只改库里文件所属的文件夹，不改文件内容与文件名。',
            buttons: ['移动', '取消'],
            defaultId: 0,
            cancelId: 1,
            noLink: true,
          })
          if (!res || res.response !== 0) return
        } catch {
          /* 弹不出确认框就照常执行（不拦功能） */
        }
      }
      setBusy(true)
      setProgress(`正在移动 ${ids.length} 张 → 「${targetName}」…`)
      try {
        const out = await moveEntriesToFolder(ids, targetId, (done, total) => {
          setProgress(`正在移动… ${done}/${total} → 「${targetName}」`)
        })
        setProgress('')
        if (out.ok.length > 0) applyMovedLocal(out.ok, targetId)
        if (out.failed.length > 0) {
          notify(
            out.ok.length > 0
              ? `已移动 ${out.ok.length} 张到「${targetName}」，${out.failed.length} 张失败（${out.failed[0].reason}）`
              : `移动失败：${out.failed[0].reason}`,
          )
        } else {
          notify(`已移动 ${out.ok.length} 张 → 「${targetName}」`)
        }
      } catch (e) {
        setProgress('')
        notify(`移动失败：${String((e as Error)?.message ?? e).slice(0, 140)}`)
      } finally {
        setBusy(false)
      }
    },
    [applyMovedLocal, folderDisplayName, notify],
  )

  /* ══════════════ v0.7.67：文件夹拖拽移动 ══════════════
     真机探针（2026-12-31）查实：宿主里文件夹也是条目，同一个 entries.update({ id, parentId }) 就能移；
     子夹和文件随目录整体搬走；移回库根 = parentId 传库根夹 id；同级重名宿主自动改名「名-(1)」；
     移到自身被宿主静默忽略（这里先在本地拦下并提示）；不弹确认框、不做撤销。 */
  /** 把一批文件夹移动到 targetId（库根用 rootFolderId）；alreadyCount = 本来就在目标里被跳过的个数 */
  const moveFoldersTo = useCallback(
    async (ids: string[], targetId: string, alreadyCount = 0) => {
      if (ids.length === 0 || !targetId) return
      const targetName = folderDisplayName(targetId)
      const oldNames = new Map(ids.map((id) => [id, tree.byId.get(id)?.name ?? '']))
      const single = ids.length === 1
      setBusy(true)
      setProgress(
        single
          ? `正在移动文件夹「${oldNames.get(ids[0]) || ''}」→ 「${targetName}」…`
          : `正在移动 ${ids.length} 个文件夹 → 「${targetName}」…`,
      )
      try {
        const out = await moveEntriesToFolder(ids, targetId, (done, total) => {
          setProgress(`正在移动文件夹… ${done}/${total} → 「${targetName}」`)
        })
        setProgress('')
        if (out.ok.length === 0) {
          notify(`移动失败：${out.failed[0]?.reason ?? '宿主没有接受'}`)
          return
        }
        // 重读文件夹列表：宿主会重算总数；同级重名时还会把夹名改成「名-(1)」—— 以重读后的为准
        const list = await listFolders().catch(() => null)
        if (list) setFolders(list)
        // Q2：移动成功后自动展开目标夹（连同它的祖先），让被移入的夹在树里看得见
        saveExpandedFolders([...expandedFolders, targetId, ...ancestorsOf(tree, targetId)])
        const renamed = list
          ? out.ok
              .map((id) => ({ id, was: oldNames.get(id) ?? '', now: list.find((f) => f.id === id)?.name ?? '' }))
              .filter((x) => x.was && x.now && x.now !== x.was)
          : []
        if (single) {
          const id = out.ok[0]
          const was = oldNames.get(id) || ''
          const hit = renamed.find((x) => x.id === id)
          notify(
            hit
              ? `已把文件夹「${was}」移到「${targetName}」—— 目标里已有同名夹，宿主把它改名成了「${hit.now}」`
              : `已把文件夹「${was}」移到「${targetName}」`,
          )
        } else {
          const skipNote = alreadyCount > 0 ? `（另有 ${alreadyCount} 个本来就在「${targetName}」里）` : ''
          const failNote = out.failed.length > 0 ? `；${out.failed.length} 个失败（${out.failed[0].reason}）` : ''
          notify(`已把 ${out.ok.length} 个文件夹移到「${targetName}」${skipNote}${failNote}`)
        }
      } catch (e) {
        setProgress('')
        notify(`移动文件夹失败：${String((e as Error)?.message ?? e).slice(0, 140)}`)
      } finally {
        setBusy(false)
      }
    },
    [tree, expandedFolders, saveExpandedFolders, folderDisplayName, notify],
  )

  /** 把选中的文件以 Windows「文件列表」写进系统剪贴板（可粘到资源管理器 / 其他软件） */
  const copyEntriesToClipboard = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return
      try {
        const n = await copyEntryFilesToClipboard(ids)
        notify(`已复制 ${n} 个文件到剪贴板 —— 可粘贴到资源管理器或其他软件`)
      } catch (e) {
        notify(`复制文件失败：${String((e as Error)?.message ?? e).slice(0, 140)}`)
      }
    },
    [notify],
  )

  /** 剪切（记为内部剪贴板，等 Ctrl+V / 右键「粘贴」时移动） */
  const cutEntries = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return
      setCutIds(ids)
      notify(`已剪切 ${ids.length} 张 —— 到目标文件夹按 Ctrl+V 粘贴移动（Esc 取消）`)
    },
    [notify],
  )

  /** Ctrl+V 的「当前目标文件夹」：文件夹视图里进入的夹 > 文件夹主视图选中的唯一卡片 */
  const resolvePasteTarget = useCallback((): { id: string; name: string } | null => {
    if (view === 'folders' && folderId !== null) {
      const id = folderId || rootFolderId || ''
      return id ? { id, name: folderDisplayName(id) } : null
    }
    if (folderMainView && folderSel.length === 1) {
      const id = folderSel[0] || rootFolderId || ''
      return id ? { id, name: folderDisplayName(id) } : null
    }
    return null
  }, [view, folderId, rootFolderId, folderMainView, folderSel, folderDisplayName])

  const pasteCutTo = useCallback(
    async (targetId: string) => {
      const ids = cutIdsRef.current
      if (ids.length === 0) {
        notify('剪贴板里没有剪切的文件 —— 先选中图片按 Ctrl+X')
        return
      }
      if (!targetId) {
        notify('没有可用的目标文件夹')
        return
      }
      await moveEntriesTo(ids, targetId)
    },
    [moveEntriesTo, notify],
  )

  const pasteCutAuto = useCallback(async () => {
    const t = resolvePasteTarget()
    if (!t) {
      notify('先在文件夹视图选中一个目标文件夹（或右键文件夹卡片 / 左侧文件夹行 → 粘贴），再按 Ctrl+V')
      return
    }
    await pasteCutTo(t.id)
  }, [resolvePasteTarget, pasteCutTo, notify])

  /* ══════════════ v0.7.64：重命名文件夹 ══════════════ */

  /** 打开改名弹框（卡片右键 / 树行右键 / F2 共用）。库根不允许改，找不到的夹提示一句 */
  const openFolderRename = useCallback(
    (id: string) => {
      if (!id) return
      if (rootFolderId && id === rootFolderId) {
        notify('「库根」是库的根文件夹，不能改名')
        return
      }
      const f = folders.find((x) => x.id === id)
      if (!f) {
        notify('找不到这个文件夹（可能刚被删掉了）')
        return
      }
      setFolderRenameErr('')
      setFolderRenameBusy(false)
      setFolderRename({ id: f.id, name: f.name })
    },
    [folders, rootFolderId, notify],
  )

  /** 改名弹框里点的「重命名」：写库 → 成功先改本地、再向宿主重读文件夹列表；失败留在弹框里给原因 */
  const submitFolderRename = useCallback(
    async (name: string) => {
      const target = folderRename
      if (!target) return
      setFolderRenameBusy(true)
      setFolderRenameErr('')
      const res = await renameFolder(target.id, name)
      if (!res.ok) {
        setFolderRenameBusy(false)
        setFolderRenameErr(`宿主没改成：${res.reason}`)
        return
      }
      // 先改本地（左树 / 卡片 / 范围胶囊立刻跟着变），再向宿主重读一次拿真值（含 fileCount）
      setFolders((prev) => prev.map((x) => (x.id === target.id ? { ...x, name } : x)))
      try {
        const list = await listFolders()
        if (list.length > 0) setFolders(list)
      } catch {
        /* 重读失败没关系：本地已经改好，下次扫描/重开会拿到真值 */
      }
      setFolderRenameBusy(false)
      setFolderRename(null)
      notify(`已重命名为「${name}」`)
    },
    [folderRename, notify],
  )

  /** 弹框里「同级已有同名」校验用的兄弟名字（不含自己） */
  const folderRenameSiblings = useMemo(() => {
    if (!folderRename) return []
    const cur = folders.find((x) => x.id === folderRename.id)
    const pid = cur?.parentId ?? ''
    return folders.filter((x) => x.id !== folderRename.id && x.parentId === pid).map((x) => x.name)
  }, [folderRename, folders])

  /**
   * v0.7.66：在资源管理器中定位一个「文件夹」（文件夹卡片 / 左侧树行共用）。
   * 走「取文件夹绝对路径 → 系统壳 showItemInFolder」= 资源管理器打开父目录并选中这个文件夹；
   * 不再走 entries.reveal（那是按条目定位，对文件夹会指到文件）。
   */
  const revealFolderSafe = useCallback(
    async (id: string) => {
      if (!id) {
        notify('这个文件夹没有可显示的位置')
        return
      }
      const r = await revealFolder(id)
      if (!r.ok) notify(`在资源管理器中显示失败：${r.reason}`)
    },
    [notify],
  )

  /* （v0.7.69：`onScopeRowMenu` 挪到 trashTargets 之后定义 —— 见下面「左侧范围面板的文件夹行右键」） */

  /** 图片卡开始拖拽（ImageGrid 的 onDragStart 回调）：记下这次要拖的条目 id */
  const onEntryDragStart = useCallback((ids: string[]) => {
    if (ids.length === 0) return
    dragIdsRef.current = ids
    setDragIds(ids)
    setDragTarget(null)
    setDragCopy(false)
  }, [])
  /** v0.7.67：文件夹（左侧树行 / 文件夹卡片）开始拖拽：记下这次要拖的文件夹 id */
  const onFolderDragStart = useCallback((ids: string[]) => {
    if (ids.length === 0) return
    folderDragIdsRef.current = ids
    setFolderDragIds(ids)
    setDragTarget(null)
    setDragBlock('')
    setDragCopy(false)
  }, [])
  const onScopeRowDragStart = useCallback((id: string) => onFolderDragStart([id]), [onFolderDragStart])
  const clearDrag = useCallback(() => {
    dragIdsRef.current = null
    folderDragIdsRef.current = null
    setDragIds(null)
    setFolderDragIds(null)
    setDragTarget(null)
    setDragBlock('')
    setDragCopy(false)
  }, [])

  /* v0.7.63：document 级 dragover / drop —— 用 elementFromPoint 统一算落点：
     ① 最近的有 [data-drop-folder] 的祖先（文件夹卡片 / 左侧树行 / 库根行）
     ② 否则若在网格 / 文件夹视图的滚动容器里（且不在图片格 / 文件夹卡上）→ 库根
     ③ 其余 → 无落点（提示）
     监听器**常驻挂载**（用 dragIdsRef 判「有没有在拖」）—— 等 setState 后再 useEffect 挂就晚了半拍，
     第一批 dragover 没被 preventDefault 时浏览器可能不让 drop。 */
  useEffect(() => {
    const resolveDrop = (x: number, y: number): string | null => {
      const el = document.elementFromPoint(x, y) as HTMLElement | null
      if (!el) return null
      const holder = el.closest('[data-drop-folder]') as HTMLElement | null
      if (holder) {
        const id = holder.getAttribute('data-drop-folder') || ''
        return id || null
      }
      if (el.closest('.grid-cell') || el.closest('.folder-card')) return null
      // 进入某文件夹后的网格：空白处 = 当前文件夹本身，不当作「移到库根」（避免误把文件移出去）
      if (view === 'folders' && folderId !== null) return null
      if (el.closest('.grid-scroll') || el.closest('.fv-scroll')) return rootFolderId
      return null
    }
    const onOver = (e: DragEvent) => {
      const types = e.dataTransfer ? Array.from(e.dataTransfer.types) : []
      // v0.7.67：文件夹拖拽（只做移动；Ctrl 对文件夹无特殊行为）—— 落点不合法时不给高亮，只提示原因
      const fids = folderDragIdsRef.current
      if (fids) {
        if (!types.includes(FOLDER_DRAG_MIME)) return
        e.preventDefault()
        try {
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
        } catch {
          /* ignore */
        }
        const t = resolveDrop(e.clientX, e.clientY)
        if (!t) {
          setDragTarget(null)
          setDragBlock('')
          return
        }
        const chk = checkFolderMove(tree, fids, t, rootFolderId)
        if (chk.blocked) {
          setDragTarget(null)
          setDragBlock(chk.blocked)
        } else {
          setDragTarget(t)
          setDragBlock('')
        }
        return
      }
      if (!dragIdsRef.current) return
      if (!types.includes(ENTRY_DRAG_MIME)) return
      e.preventDefault()
      const copy = e.ctrlKey || e.metaKey
      try {
        if (e.dataTransfer) e.dataTransfer.dropEffect = copy ? 'copy' : 'move'
      } catch {
        /* ignore */
      }
      setDragCopy(copy)
      setDragTarget(copy ? null : resolveDrop(e.clientX, e.clientY))
    }
    const onDrop = (e: DragEvent) => {
      const types = e.dataTransfer ? Array.from(e.dataTransfer.types) : []
      // v0.7.67：文件夹拖拽落点
      const fids = folderDragIdsRef.current
      if (fids) {
        if (!types.includes(FOLDER_DRAG_MIME)) return
        e.preventDefault()
        const targetId = resolveDrop(e.clientX, e.clientY)
        clearDrag()
        if (!targetId) {
          notify('没有落到文件夹上 —— 拖到左侧文件夹行 / 文件夹卡片 / 空白处（库根）再松手')
          return
        }
        const chk = checkFolderMove(tree, fids, targetId, rootFolderId)
        if (chk.blocked) {
          notify(chk.blocked)
          return
        }
        void moveFoldersTo(chk.ok, targetId, chk.already.length)
        return
      }
      const ids = dragIdsRef.current
      if (!ids) return
      if (!types.includes(ENTRY_DRAG_MIME)) return
      e.preventDefault()
      const copy = e.ctrlKey || e.metaKey
      const targetId = copy ? null : resolveDrop(e.clientX, e.clientY)
      clearDrag()
      if (copy) {
        void copyEntriesToClipboard(ids)
        return
      }
      if (!targetId) {
        notify('没有落到文件夹上 —— 拖到文件夹卡片 / 左侧文件夹行 / 空白处（库根）再松手')
        return
      }
      void moveEntriesTo(ids, targetId)
    }
    const onEnd = () => {
      if (dragIdsRef.current || folderDragIdsRef.current) clearDrag()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (dragIdsRef.current || folderDragIdsRef.current)) clearDrag()
    }
    document.addEventListener('dragover', onOver, true)
    document.addEventListener('drop', onDrop, true)
    document.addEventListener('dragend', onEnd, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('dragover', onOver, true)
      document.removeEventListener('drop', onDrop, true)
      document.removeEventListener('dragend', onEnd, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [rootFolderId, copyEntriesToClipboard, moveEntriesTo, moveFoldersTo, notify, clearDrag, view, folderId, tree])

  /* ══════════════ v0.7.0：文件夹卡片多选 ══════════════ */

  /**
   * 返回 false 表示没选中任何东西（调用方 UI 可以把选择清掉）。
   */
  const applyFolderSelect: FolderSelectHandler = useCallback((id, mode, order) => {
    if (mode === 'toggle') {
      // 注意锚点可能是空串（库根那张卡），所以必须用 === null 判空，不能用 !ref.current
      if (folderAnchorRef.current === null) folderAnchorRef.current = id
      setFolderSel((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
      return
    }
    if (mode === 'range') {
      const a = folderAnchorRef.current === null ? -1 : order.indexOf(folderAnchorRef.current)
      const b = order.indexOf(id)
      if (a < 0 || b < 0) {
        folderAnchorRef.current = id
        setFolderSel([id])
        return
      }
      const [lo, hi] = a <= b ? [a, b] : [b, a]
      setFolderSel(order.slice(lo, hi + 1))
      return
    }
    folderAnchorRef.current = id
    setFolderSel([id])
  }, [])

  const clearFolderSelect = useCallback(() => {
    setFolderSel([])
    folderAnchorRef.current = null
  }, [])

  /* ══════════════ v0.7.69：框选（调用方 useMarquee 已按 替换/加选/减选 合并好最终集合） ══════════════ */
  /** 看图视图 / 进入文件夹后的网格框选 → 整体替换图片选择；锚点放在第一个（之后 Shift+单击 从它量起） */
  const applyBoxSelect = useCallback((ids: string[]) => {
    setSelection(ids)
    anchorRef.current = ids[0] ?? null
  }, [])
  /** 文件夹主视图框选卡片 → 整体替换文件夹选中；锚点放在第一个 */
  const applyFolderBoxSelect = useCallback((ids: string[]) => {
    setFolderSel(ids)
    folderAnchorRef.current = ids[0] ?? null
  }, [])

  /* v0.7.48：排除模式（全库 − exclude）的显示：全库 − 名字 / 全库 − N 个文件夹 */
  const scopeExcludeTop = scope.kind === 'all' && scope.exclude && scope.exclude.length > 0 ? topLevelIds(tree, scope.exclude) : []
  const scopeIsExclude = scopeExcludeTop.length > 0
  const scopeLabel =
    scope.kind === 'folders'
      ? scopeNames(tree, scope.ids)
      : scopeIsExclude && scope.kind === 'all' && scope.exclude
        ? `全库 − ${scopeNames(tree, scope.exclude)}`
        : '全库'
  /* v0.7.29：`ids` 里含"父夹 + 被带上的子夹"，显示要按最外层数（否则显示成并集路径） */
  const scopeTopIds = scope.kind === 'folders' ? topLevelIds(tree, scope.ids) : []
  const scopePath =
    scope.kind === 'all'
      ? scopeIsExclude && scope.kind === 'all' && scope.exclude
        ? `整库 − 排除 ${scopeNames(tree, scope.exclude)}`
        : '整库'
      : scopeTopIds.length === 1
        ? folderPath(tree, scopeTopIds[0]) || scopeLabel
        : scopeIdsPath(tree, scopeTopIds)
  const sourceShort =
    fullSource === 'cache'
      ? `缓存 ${formatTime(fullAt)}`
      : fullSource === 'scan'
        ? `已扫描 ${formatTime(fullAt)}`
        : '未载入'

  const resetKey = useMemo(
    () =>
      [
        scope.kind,
        scope.kind === 'folders'
          ? scope.ids.slice().sort().join(',')
          : (scope.exclude ?? []).slice().sort().join(','),
        scope.kind === 'folders'
          ? scope.includeSub
            ? '1'
            : '0'
          : scope.exclude && scope.exclude.length > 0
            ? scope.includeSub !== false
              ? '1'
              : '0'
            : '',
        activeFilters
          .map((f) => `${f.groupId}:${f.mode}:${f.tagIds.slice().sort().join('.')}`)
          .sort()
          .join('|'),
        fullAt,
        String(fullData.length),
        String(scoped.length),
        scoped[0]?.id ?? '',
        view,
        folderId ?? '',
      ].join('#'),
    [scope, activeFilters, fullAt, fullData.length, scoped, view, folderId],
  )

  /* 卡片集合一变（筛选条件 / 视图 / 进出文件夹 / 重新扫描）→ 清空文件夹选择，
     免得留下「已选 3 个文件夹」但其中两个已经不存在的幽灵状态 */
  useEffect(() => {
    setFolderSel([])
    folderAnchorRef.current = null
  }, [resetKey])

  /* 结果变短时把查看器 index 收回来 */
  useEffect(() => {
    if (viewerIdx === null) return
    if (activeList.length === 0) {
      setViewerIdx(null)
      return
    }
    if (viewerIdx >= activeList.length) setViewerIdx(activeList.length - 1)
  }, [viewerIdx, activeList.length])

  /* ══════════════ 操作 ══════════════ */

  const doScan = useCallback(async () => {
    if (scanning) return
    setScanning(true)
    scanAbortRef.current = false
    setProgress('正在扫描…')
    try {
      const list = await scanAllEntries(
        (loaded, page) => setProgress(`正在扫描… 已读取 ${loaded.toLocaleString()} 条（第 ${page} 页）`),
        () => scanAbortRef.current,
      )
      setFullData(list)
      setFullSource('scan')
      setFullAt(new Date().toISOString())
      setProgress('正在保存缓存…')
      const rep = await saveScan(list, libPath)
      // 2026-11-27：扫描完顺手把标签/分组重读一次（主界面可能刚改过归类）
      setProgress('正在重新读取标签与分组…')
      const freshDiag = await refreshTagData()
      await writeSavedFilter(activeFilters).catch(() => {})
      setProgress('')
      setScanning(false)
      const tagNote = freshDiag ? `；标签 ${freshDiag.tags} 个 / ${freshDiag.groups} 组已同步` : '；标签同步失败（可到设置里手动重读）'
      if (rep.ok) {
        const note = rep.mode === 'noname' ? '（存储紧张：未存文件名）' : rep.mode === 'short' ? '（文件名已截短）' : ''
        setFullAt(new Date().toISOString())
        notify(`扫描完成 ${list.length.toLocaleString()} 条，缓存已保存 ${(rep.bytes / 1048576).toFixed(2)}MB${note}${tagNote}`)
      } else {
        notify(`扫描完成，但缓存保存失败：${rep.error ?? '未知原因'}（本次仍可使用，下次可能需重扫）${tagNote}`)
      }
    } catch (e) {
      setScanning(false)
      setProgress('')
      notify(`扫描失败：${String(e).slice(0, 140)}`)
    }
  }, [scanning, libPath, activeFilters, notify, refreshTagData])

  const refreshFolders = useCallback(async () => {
    setProgress('正在刷新文件夹列表…')
    try {
      const list = await listFolders()
      setFolders(list)
      setFoldersLoaded(true)
      setProgress('')
      notify(`文件夹列表已刷新：${list.length} 个`)
    } catch (e) {
      setProgress('')
      notify(`刷新失败：${String(e).slice(0, 120)}`)
    }
  }, [notify])

  /** 一键切换：已选文件夹 ⇄ 全库 */
  const toggleScope = useCallback(() => {
    if (scope.kind === 'folders') {
      setScope({ kind: 'all' })
      return
    }
    /* v0.7.47：含子文件夹开着时，恢复的 ids 也要连子树一起补齐（否则面板里子夹没勾，和筛选真值对不上） */
    const expand = (ids: string[]) => {
      if (!includeSub) return ids
      const set = new Set<string>()
      for (const id of ids) for (const x of scopeFolderIds(tree, id, true)) set.add(x)
      return [...set]
    }
    const last = lastFoldersRef.current
    if (last && last.ids.length > 0) {
      setScope({ kind: 'folders', ids: expand(last.ids), includeSub })
      return
    }
    if (hostFolder) {
      setScope({ kind: 'folders', ids: expand([hostFolder.id]), includeSub })
      return
    }
    notify('还没有选过文件夹 —— 点范围右侧的 ▾ 勾选（可多选）')
  }, [scope.kind, hostFolder, includeSub, tree, notify])

  const selectAll = useCallback(() => setScope({ kind: 'all' }), [])

  /* v0.7.29（用户要求）：勾「含子文件夹」后，勾一个夹要**连它整棵子树一起勾上** ——
     以前筛选早就算进去了，只是面板里的方框是空的，看着像没生效。
     ★ 取消的方向对称：取消父夹＝连子树一起取消。
       但单独取消某个子夹时**只删它自己**（用户 2026-12-14 拍板「就取消它自己」）：
       父夹还勾着、含子文件夹照样把它算进来，所以**命中数不会变** —— 这是这条口径的已知代价。 */
  const toggleFolder = useCallback(
    (id: string) => {
      setScope((prev) => {
        /* v0.7.48：排除模式下勾/取消由 ScopeControl 走 onSetExclude（这里兜底不动） */
        if (prev.kind === 'all' && prev.exclude && prev.exclude.length > 0) return prev
        const ids = prev.kind === 'folders' ? prev.ids : []
        const group = includeSub ? [...scopeFolderIds(tree, id, true)] : [id]
        const set = new Set(ids)
        if (ids.includes(id)) for (const x of group) set.delete(x)
        else for (const x of group) set.add(x)
        const next = [...set]
        if (next.length === 0) return { kind: 'all' }
        return { kind: 'folders', ids: next, includeSub }
      })
    },
    [tree, includeSub],
  )

  /** 批量勾选/取消（面板的「全选搜索结果」） */
  const selectFolders = useCallback(
    (ids: string[], selected: boolean) => {
      setScope((prev) => {
        /* v0.7.29：全选/取消也跟着「含子文件夹」走 —— 不然批量勾上的父夹里，
           子夹的框还是空的，和单个勾选的行为不一致 */
        const set = effectiveFolderIds(prev, tree)
        for (const id of ids) {
          const group = includeSub ? scopeFolderIds(tree, id, true) : new Set([id])
          if (selected) for (const x of group) set.add(x)
          else for (const x of group) set.delete(x)
        }
        const next = [...set]
        if (next.length === 0) return { kind: 'all' }
        return { kind: 'folders', ids: next, includeSub }
      })
    },
    [tree, includeSub],
  )

  /** 用给定集合整体替换已选范围（面板「全选结果」的默认替换语义） */
  const replaceFolders = useCallback(
    (ids: string[]) => {
      setScope(() => {
        if (ids.length === 0) return { kind: 'all' }
        /* v0.7.29：替换也展开子树（「含子文件夹」开着时，被替换进来的夹同样连子夹一起勾） */
        const set = new Set<string>()
        for (const id of ids) for (const x of includeSub ? scopeFolderIds(tree, id, true) : [id]) set.add(x)
        return { kind: 'folders', ids: [...set], includeSub }
      })
    },
    [tree, includeSub],
  )

  /** 批量反选（面板的「反选」，只作用于搜索结果集合） */
  const invertFolders = useCallback(
    (ids: string[]) => {
      setScope((prev) => {
        const set = effectiveFolderIds(prev, tree)
        /* v0.7.29：反选后"新勾上"的夹也连子树一起勾（只反转传入集合里的每一行，作用面不变） */
        for (const id of ids) {
          const group = includeSub ? scopeFolderIds(tree, id, true) : new Set([id])
          if (set.has(id)) for (const x of group) set.delete(x)
          else for (const x of group) set.add(x)
        }
        const next = [...set]
        if (next.length === 0) return { kind: 'all' }
        return { kind: 'folders', ids: next, includeSub }
      })
    },
    [tree, includeSub],
  )

  /**
   * v0.7.47：含子文件夹从范围面板挪进设置（默认开）。
   * 改设置时同步把当前文件夹范围的勾选收敛/补齐 —— 沿用 v0.7.29 的双向一致口径：
   *   打开：已选夹的整棵子树立刻也勾上；关闭：把"因为有已选祖先才勾上"的那些收敛掉。
   */
  const changeIncludeSub = useCallback(
    (next: boolean) => {
      setIncludeSub(next)
      setScope((s) => {
        if (s.kind === 'all') {
          /* v0.7.48：排除模式里的「是否连子树排除」也跟设置走 */
          return s.exclude && s.exclude.length > 0 ? { ...s, includeSub: next } : s
        }
        if (next) {
          const set = new Set<string>()
          for (const id of s.ids) for (const x of scopeFolderIds(tree, id, true)) set.add(x)
          return { ...s, includeSub: true, ids: [...set] }
        }
        const have = new Set(s.ids)
        const keep = s.ids.filter((id) => {
          let cur = tree.byId.get(id)
          let guard = 0
          while (cur && cur.parentId && guard++ < 64) {
            if (have.has(cur.parentId)) return false
            cur = tree.byId.get(cur.parentId)
          }
          return true
        })
        return { ...s, includeSub: false, ids: keep.length > 0 ? keep : s.ids }
      })
      notify(next ? '含子文件夹：已开启（勾文件夹会连子文件夹一起选入）' : '含子文件夹：已关闭（勾文件夹只选它自己）')
    },
    [tree, notify],
  )

  /**
   * v0.7.48（用户选 B）：排除模式 —— 范围 = 全库 减去 ids（只存最外层夹；是否连子树排由设置的「含子文件夹」决定）。
   * 传空 = 回到普通全库。
   */
  const setExcludeFolders = useCallback(
    (ids: string[]) => {
      const top = topLevelIds(tree, ids)
      if (top.length === 0) {
        setScope({ kind: 'all' })
        return
      }
      setScope({ kind: 'all', exclude: top, includeSub })
    },
    [tree, includeSub],
  )

  /** v0.7.49：范围面板「仅命中」（原「只看有命中」，v0.7.52 改名）开关（记住） */
  const changeScopeOnlyHit = useCallback((on: boolean) => {
    setScopeOnlyHit(on)
    notify(on ? '仅命中：开（隐藏当前筛选下 0 命中的文件夹）' : '仅命中：关（显示全部文件夹）')
  }, [notify])

  /** v0.7.52：「单选」开关（记住） */
  const changeScopeSingle = useCallback((on: boolean) => {
    setScopeSingle(on)
    notify(on ? '单选：开（点文件夹只选它一个，再点一次取消回全库）' : '单选：关（可勾选多个文件夹）')
  }, [notify])

  /** v0.7.52：历史区展开行数（2–30；数字框清空/越界时兜回区间） */
  const changeHistoryRows = useCallback((raw: number) => {
    const n = Number.isFinite(raw) ? Math.round(raw) : 10
    const next = Math.max(HISTORY_ROWS_MIN, Math.min(HISTORY_ROWS_MAX, n))
    setHistoryRows(next)
  }, [])

  /** v0.7.52：常驻面板固定到左侧 / 右侧 */
  const changeScopePinSide = useCallback((side: 'left' | 'right') => {
    setScopePinSide(side)
    notify(side === 'right' ? '范围面板常驻位置：右侧' : '范围面板常驻位置：左侧')
  }, [notify])

  /** v0.7.76：刻度导航底板透明度（四档，立即生效；写进根 CSS 变量 --rail-plate-a 供 .grid-rail 使用） */
  const changeRailPlate = useCallback(
    (v: RailPlate) => {
      setRailPlate(v)
      const label = RAIL_PLATE_OPTIONS.find((o) => o.value === v)?.label ?? String(v)
      notify(v === 0 ? '刻度导航底板：不显示（只留圆点）' : `刻度导航底板透明度：${label}`)
    },
    [notify],
  )

  /** v0.7.54：启动时默认视图（筛选 / 看图 / 文件夹 / 挑选单）；下次启动生效，当前视图不跳 */
  const changeStartView = useCallback((v: StartView) => {
    setStartView(v)
    const label = START_VIEW_OPTIONS.find((o) => o.key === v)?.label ?? v
    notify(`启动时默认视图：${label}（下次启动生效）`)
  }, [notify])

  /**
   * v0.7.61：外部程序路径（右键「用外部程序打开」用）。空串 = 用系统默认程序。
   * 只改状态不弹提示 —— 输入框是逐字输入的，每次敲键都 toast 会刷屏；提示交给设置面板里的说明文字。
   */
  const changeExternalApp = useCallback((v: string) => {
    setExternalApp(v)
  }, [])

  const changeTaskbarAutoExpand = useCallback((v: boolean) => {
    setTaskbarAutoExpand(v)
  }, [])

  /** v0.7.49：置顶/取消置顶文件夹（最多 50 个；顺序 = 加入顺序，新加的排最后） */
  const togglePinnedFolder = useCallback((id: string) => {
    setPinnedFolders((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      return [...prev, id].slice(-50)
    })
  }, [])

  const clearRecent = useCallback(() => {
    setRecentFolders([])
    void writeRecentFolders([]).catch(() => {})
  }, [])

  const setMode = useCallback(
    (groupId: string, mode: MatchMode) => {
      setFilters((prev) => {
        const cur = prev[groupId]
        if (!cur) return prev
        const g = groups.find((x) => x.id === groupId)
        if (g?.cardinality?.single && mode !== 'any' && cur.tagIds.length > 1) {
          return { ...prev, [groupId]: { ...cur, mode, tagIds: cur.tagIds.slice(0, 1) } }
        }
        return { ...prev, [groupId]: { ...cur, mode } }
      })
    },
    [groups],
  )

  const bumpTag = useCallback((id: string) => {
    setRecentTagIds((prev) => (prev[0] === id ? prev : bumpRecent(prev, id)))
  }, [])

  const toggleTag = useCallback(
    (groupId: string, tagId: string) => {
      // 「最近使用」只记"刚点上的"，取消勾选不算用过
      if (!(filters[groupId]?.tagIds.includes(tagId) ?? false)) bumpTag(tagId)
      setFilters((prev) => {
        const cur = prev[groupId] ?? { groupId, mode: 'any' as MatchMode, tagIds: [] }
        const has = cur.tagIds.includes(tagId)
        let tagIds = has ? cur.tagIds.filter((t) => t !== tagId) : [...cur.tagIds, tagId]
        const g = groups.find((x) => x.id === groupId)
        if (!has && g?.cardinality?.single && cur.mode !== 'any') tagIds = [tagId]
        return { ...prev, [groupId]: { ...cur, tagIds } }
      })
    },
    [groups, filters, bumpTag],
  )

  const applyTags = useCallback((picks: { groupId: string; tagId: string }[]) => {
    setFilters((prev) => {
      const next = { ...prev }
      for (const p of picks) {
        const cur = next[p.groupId] ?? { groupId: p.groupId, mode: 'any' as MatchMode, tagIds: [] }
        if (!cur.tagIds.includes(p.tagId)) next[p.groupId] = { ...cur, tagIds: [...cur.tagIds, p.tagId] }
      }
      return next
    })
    notify(`已应用 ${picks.length} 个标签`)
  }, [notify])

  /* v0.7.15：原来还有一个 removeTag() 给第 2 行胶囊的 × 用。
     胶囊整块撤掉（并入第 3 行「最近使用」），撤销单个条件改走 toggleTag —— 所以它没调用方了，删掉。 */

  const resetAll = useCallback(() => {
    setFilters((prev) => {
      const next: Record<string, GroupFilter> = {}
      for (const [k, v] of Object.entries(prev)) next[k] = { ...v, tagIds: [] }
      return next
    })
    setTagQuery('')
  }, [])

  const toggleCollapse = useCallback((groupId: string) => {
    setCollapsed((p) => ({ ...p, [groupId]: !p[groupId] }))
  }, [])

  const openViewer = useCallback((i: number) => setViewerIdx(i), [])

  /* ══════════════ 设置 / 文件夹视图（2026-11-27 v0.4.0） ══════════════ */

  const changeClickMode = useCallback(
    (m: ClickMode) => {
      // 落盘交给下面那个统一 effect（和 tagSort 一起写）——
      // 分开写会出现"读旧值再合并"的竞争：两边同时读、各写一半，后写的把先写的抹掉。
      setClickMode(m)
      notify(m === 'double' ? '已改为「双击」切换' : '已改为「单击」切换')
    },
    [notify],
  )

  /* ══════════════ v0.7.7：标签排序方案 / 最近使用标签 ══════════════ */

  /** 当前生效的方案（activeId 找不到就退回第一个 —— 不能因为脏数据把整页排成空） */
  const activeSort = useMemo(() => activePreset(tagSort), [tagSort])
  /** 最近使用：id → 标签 + 所属组，反查不到的（已删/已合并）自动跳过 */
  const recentTags = useMemo(() => resolveRecent(groups, recentTagIds), [groups, recentTagIds])

  /* v0.7.76：刻度导航底板透明度 → 根元素 CSS 变量（--rail-plate-a 0–0.8；0 时底板与投影一起隐藏，只留圆点） */
  useEffect(() => {
    document.documentElement.style.setProperty('--rail-plate-a', String(railPlate / 100))
  }, [railPlate])

  // 设置落盘：所有字段一起写；只在 ready 之后写，避免启动阶段拿默认值覆盖已存的设置
  useEffect(() => {
    if (phase !== 'ready') return
    void saveSettings({ clickMode, tagSort, viewerInfo, viewerInfoWidth, descOrder, scopePin, scopePinViews, scopePinWidth, folderSort, includeSub, scopeOnlyHit, scopePinnedFolders: pinnedFolders, scopeExpandedFolders: expandedFolders, scopeSingle, historyRows, scopePinSide, startView, externalApp, taskbarAutoExpand, railPlate }).catch(() => {})
  }, [clickMode, tagSort, viewerInfo, viewerInfoWidth, descOrder, scopePin, scopePinViews, scopePinWidth, folderSort, includeSub, scopeOnlyHit, pinnedFolders, expandedFolders, scopeSingle, historyRows, scopePinSide, startView, externalApp, taskbarAutoExpand, railPlate, phase])

  useEffect(() => {
    if (phase !== 'ready') return
    void saveRecentTags(recentTagIds).catch(() => {})
  }, [recentTagIds, phase])

  useEffect(() => {
    if (phase !== 'ready') return
    void saveRecentTags(recentTagIds).catch(() => {})
  }, [recentTagIds, phase])

  const setActivePreset = useCallback((id: string) => {
    setTagSort((s) => (s.presets.some((p) => p.id === id) ? { ...s, activeId: id } : s))
  }, [])

  /** 改当前方案的规则 / 手动顺序 */
  const patchSort = useCallback((patch: Partial<TagSortPreset>) => {
    setTagSort((s) => ({
      ...s,
      presets: s.presets.map((p) => (p.id === s.activeId ? { ...p, ...patch } : p)),
    }))
  }, [])

  /* v0.7.16：**回滚** v0.7.14 那个「一个按钮在正/反之间切」。
     用户原话：「倒数是我自定义的按钮，现在合并了反而难用，请回滚这里的修改」——
     他的方案是**按用途命名的多个 chip**（「默认」「倒数」…），点名字就直接换方案；
     收成一个翻面按钮之后，换方案必须开设置面板，反而多了一步。所以恢复平铺 chip。 */

  const resetSort = useCallback(
    () => {
      setTagSort((s) => ({
        ...s,
        presets: s.presets.map((p) => (p.id === s.activeId ? resetPreset(p) : p)),
      }))
      notify('排序已恢复默认（宿主原序）')
    },
    [notify],
  )

  /** 把当前方案另存成一个命名方案（最多 4 个自定义） */
  const savePreset = useCallback(
    (name: string) => {
      const nm = name.trim().slice(0, 12)
      if (!nm) {
        notify('先给方案起个名字')
        return
      }
      if (tagSort.presets.filter((p) => !p.builtin).length >= MAX_USER_PRESETS) {
        notify(`最多存 ${MAX_USER_PRESETS} 个方案，先删一个再存`)
        return
      }
      const cur = activePreset(tagSort)
      const id = `p${Date.now().toString(36)}`
      // 深拷贝手动顺序，否则两个方案会共享同一个数组，改一个另一个跟着变
      const next: TagSortPreset = {
        ...cur,
        id,
        name: nm,
        builtin: false,
        groupOrder: [...cur.groupOrder],
        tagOrder: Object.fromEntries(Object.entries(cur.tagOrder).map(([k, v]) => [k, [...v]])),
      }
      setTagSort({ activeId: id, presets: [...tagSort.presets, next] })
      notify(`已保存排序方案「${nm}」`)
    },
    [tagSort, notify],
  )

  const renamePreset = useCallback((id: string, name: string) => {
    setTagSort((s) => ({
      ...s,
      presets: s.presets.map((p) => (p.id === id && !p.builtin ? { ...p, name: name.slice(0, 12) } : p)),
    }))
  }, [])

  const deletePreset = useCallback(
    (id: string) => {
      setTagSort((s) => {
        const target = s.presets.find((p) => p.id === id)
        if (!target || target.builtin) return s
        const rest = s.presets.filter((p) => p.id !== id)
        return { activeId: s.activeId === id ? (rest[0]?.id ?? 'default') : s.activeId, presets: rest }
      })
      notify('方案已删除')
    },
    [notify],
  )


  /* v0.7.57：chip 的合并规则只有一份（lib/tagSort.ts 的 buildSortChips / resolveSortChipAction），
     筛选页顶部和打标签面板都用它 —— 两处口径必须一致，否则用户在面板里点「名称倒序」、
     顶部却显示「名称↑」，看着就像失灵。

     ★ v0.7.57 修掉「名称倒序失灵」的根因：
       旧实现点合并 chip 时**就地改写当前预设的 dir**。用户自己存的「名称顺序」「名称倒序」
       两个预设会被改成同一个方向 → 两个方案排序结果一模一样，「名称倒序」名存实亡，
       而且「名称顺序」名不副实（名字说正序、实际倒序）。
       现在改成：优先**激活族里方向正好相反的那个预设**（真的用上用户存的那一份）；
       族里确实没有对应方向的预设时，才就地翻转当前预设的方向。 */
  const sortChips = useMemo(() => buildSortChips(tagSort), [tagSort])

  const onSortChipClick = useCallback(
    (chip: SortChip) => {
      const act = resolveSortChipAction(tagSort, chip)
      setTagSort((st) => ({
        ...st,
        activeId: act.presetId,
        presets: act.flipDir
          ? st.presets.map((x) => (x.id === act.presetId ? { ...x, dir: x.dir === 'asc' ? 'desc' : 'asc' } : x))
          : st.presets,
      }))
    },
    [tagSort],
  )

  const enterFolder = useCallback((id: string) => {
    setFolderId(id)
    setViewerIdx(null)
  }, [])

  const leaveFolder = useCallback(() => setFolderId(null), [])

  /** 三视图切换：点「文件夹」总是回文件夹主视图（离开具体文件夹） */
  const switchView = useCallback((next: View, opts?: { keepFolder?: boolean }) => {
    setView(next)
    if (next === 'folders' && !opts?.keepFolder) setFolderId(null)
    setViewerIdx(null)
  }, [])

  /** v0.7.27：设置里按视图勾「范围面板常驻」—— 只改那一项，其余保持 */
  const toggleScopePinView = useCallback((v: keyof ScopePinViews, on: boolean) => {
    setScopePinViews((prev) => ({ ...prev, [v]: on }))
  }, [])

  /* ══════════════ 对比查看（2026-10-31，v0.5.0 改为「从选中里取前 4 张」） ══════════════ */

  const entryById = allById

  const openPicker = useCallback((preselect: string[]) => setPickerOpen(preselect), [])

  const confirmPicker = useCallback((ids: string[]) => {
    setPickerOpen(null)
    setSelection(ids)
    setCompareActive(null)
    setCompareOpen(ids)
  }, [])

  /** 对比：选中 ≥2 张直接开，只取前 4 张（对比布局最多 4 格） */
  const startCompare = useCallback(() => {
    if (selection.length < 2) {
      openPicker(selection)
      return
    }
    setCompareActive(null)
    setCompareOpen(selection.slice(0, 4))
  }, [selection, openPicker])

  const compareEntries = useMemo(
    () => (compareOpen ?? []).map((id) => entryById.get(id)).filter((e): e is MediaEntry => Boolean(e)),
    [compareOpen, entryById],
  )

  const compareOverlayOpen = pickerOpen !== null || compareEntries.length >= 2

  /* v0.7.38：「对比过」—— 对比层真的打开（≥2 张）时，把参与对比的图所在文件夹（整条路径）记进最近操作印象 */
  const lastCompareRef = useRef('')
  useEffect(() => {
    if (!compareOverlayOpen || compareEntries.length < 2) {
      lastCompareRef.current = ''
      return
    }
    const key = compareEntries.map((e) => e.id).join(',')
    if (lastCompareRef.current === key) return
    lastCompareRef.current = key
    markFoldersFromEntryIds(compareEntries.map((e) => e.id))
  }, [compareOverlayOpen, compareEntries, markFoldersFromEntryIds])

  /* ── v0.7.51：对比里点一格 → 滚轮/缩略图栏只切这一格的图（优先挑选单，其次所在文件夹） ── */

  /** 对比层换图后/关闭时校正「当前格」下标（关闭清空；换图不重置） */
  useEffect(() => {
    if (!compareOpen) {
      setCompareActive((prev) => (prev === null ? prev : null))
      return
    }
    setCompareActive((prev) => (prev !== null && prev >= compareOpen.length ? null : prev))
  }, [compareOpen])

  const compareNav = useMemo(() => {
    const empty = {
      slot: null as number | null,
      activeId: null as string | null,
      sourceLabel: '',
      candidates: [] as MediaEntry[],
      usedIds: [] as string[],
      index: -1,
      kind: null as 'pick' | 'folder' | null,
      source: null as ReturnType<typeof resolveCompareSource>,
    }
    if (!compareOpen || compareOpen.length < 2) return empty
    if (compareActive == null) return empty
    const curId = compareOpen[compareActive]
    const cur = curId ? allById.get(curId) : undefined
    if (!cur) return empty
    let folderIds: string[] | null = null
    let folderName: string | undefined
    if (cur.parentId) {
      const pid = cur.parentId
      const ids: string[] = []
      for (const e of fullData) {
        if (e.parentId !== pid) continue
        if (isVideo(e) || isAudio(e)) continue
        if (trashedIds.includes(e.id)) continue
        ids.push(e.id)
      }
      if (!ids.includes(cur.id)) ids.unshift(cur.id)
      folderIds = ids
      folderName = folders.find((f) => f.id === pid)?.name
    }
    const isValid = (id: string) => {
      if (trashedIds.includes(id)) return false
      const e = allById.get(id)
      return Boolean(e && !isVideo(e) && !isAudio(e))
    }
    const source = resolveCompareSource({ currentId: cur.id, pickLists, activePickId, isValidId: isValid, folderIds, folderName })
    const candidates = source
      ? source.ids.map((id) => allById.get(id)).filter((e): e is MediaEntry => Boolean(e))
      : []
    const usedIds = compareOpen.filter((_, i) => i !== compareActive)
    return {
      slot: compareActive,
      activeId: cur.id,
      sourceLabel: source?.label ?? '',
      candidates,
      usedIds,
      index: source?.index ?? -1,
      kind: source?.kind ?? null,
      source,
    }
  }, [compareOpen, compareActive, allById, fullData, folders, pickLists, activePickId, trashedIds])

  /** 把当前格换成指定图（不重复换到其它格已在显示的图；同一张不重复设 state） */
  const switchCompareTo = useCallback(
    (toId: string) => {
      if (compareActive == null) return
      setCompareOpen((prev) => {
        if (!prev) return prev
        if (prev[compareActive] === toId) return prev
        if (prev.some((id, i) => i !== compareActive && id === toId)) return prev
        return prev.map((id, i) => (i === compareActive ? toId : id))
      })
    },
    [compareActive],
  )

  /** 滚轮走一步（dir=+1 下一张 / -1 上一张；跳过其它格已显示的图，首尾循环） */
  const stepCompareSlot = useCallback(
    (dir: 1 | -1) => {
      if (!compareOpen || compareActive == null) return
      const curId = compareOpen[compareActive]
      if (!curId) return
      const blocked = compareOpen.filter((_, i) => i !== compareActive)
      const next = stepCompareId(compareNav.source, curId, dir, blocked)
      if (next) switchCompareTo(next)
    },
    [compareOpen, compareActive, compareNav, switchCompareTo],
  )

  /** 对比层里 Ctrl+Shift+C / Ctrl+Shift+V：作用于当前格那张图 */
  const copyCompareActiveTags = useCallback(() => {
    const id = compareOpen && compareActive != null ? (compareOpen[compareActive] ?? null) : null
    if (!id) {
      notify('先点一下要复制标签的那一格，再按 Ctrl+Shift+C')
      return
    }
    void copyAllTags(id)
  }, [compareActive, compareOpen, copyAllTags, notify])

  const pasteCompareActiveTags = useCallback(() => {
    const id = compareOpen && compareActive != null ? (compareOpen[compareActive] ?? null) : null
    if (!id) {
      notify('先点一下要粘贴标签的那一格，再按 Ctrl+Shift+V')
      return
    }
    void pasteAllTags(id)
  }, [compareActive, compareOpen, pasteAllTags, notify])

  // 调试钩子：e2e 里要读「当前选中到底有哪些」（不影响功能）
  if (typeof window !== 'undefined') {
    ;(window as unknown as { __sel?: string[]; __view?: string }).__sel = selection
    ;(window as unknown as { __view?: string }).__view = view
  }

  /* ══════════════ 挑选单（2026-11-27 v0.5.0；v0.7.39 多挑选单 + 改名） ══════════════ */

  const persistPickStore = useCallback((next: PickStore) => {
    void pixcall.storage.set(PICKLISTS_KEY, JSON.stringify(next)).catch(() => {})
  }, [])

  /** 改挑选单 store 的唯一写入口（更新 state + 落盘） */
  const changePickStore = useCallback(
    (fn: (prev: PickStore) => PickStore) => {
      setPickStore((prev) => {
        const next = fn(prev)
        if (next === prev) return prev
        persistPickStore(next)
        return next
      })
    },
    [persistPickStore],
  )

  /** v0.7.65：记一笔「刚往这个挑选单加过图」→ 挑选单面板左栏「最近」用（独立 storage 键，不动 picklists 结构） */
  const bumpPickUsed = useCallback((id: string) => {
    if (!id) return
    setRecentPickHits((prev) => {
      const next = bumpRecentPickIn(prev, id)
      void saveRecentPickLists(next).catch(() => {})
      return next
    })
  }, [])

  /** v0.7.45：并排挑选单里双击某一块的图 —— 先把那一单设为当前，再按它的顺序打开查看器（翻页/胶片条跟这一单走） */
  const openPickPaneViewer = useCallback(
    (listId: string, index: number) => {
      changePickStore((prev) => setActivePickList(prev, listId))
      setViewerIdx(index)
    },
    [changePickStore],
  )

  const addPicks = useCallback(
    (ids: string[]) => {
      // v0.7.38：加入挑选单 → 记最近操作印象（移出/清空不算）
      markFoldersFromEntryIds(ids)
      changePickStore((prev) => setActivePickIds(prev, (idsPrev) => [...new Set([...idsPrev, ...ids])]))
      bumpPickUsed(activePickId)
      notify(`已加入挑选单：${ids.length} 张`)
    },
    [changePickStore, notify, markFoldersFromEntryIds, bumpPickUsed, activePickId],
  )

  const removePicks = useCallback(
    (ids: string[]) => {
      changePickStore((prev) => setActivePickIds(prev, (idsPrev) => idsPrev.filter((id) => !ids.includes(id))))
      notify(`已从挑选单移除：${ids.length} 张`)
    },
    [changePickStore, notify],
  )

  /** v0.7.45：并排/按单清空——清空指定挑选单（不动其它单、不动库里的文件） */
  const clearPickListById = useCallback(
    (listId: string) => {
      const target = pickLists.find((l) => l.id === listId)
      changePickStore((prev) => clearPickList(prev, listId))
      notify(`已清空挑选单「${target?.name ?? ''}」（库里的文件没动）`)
    },
    [pickLists, changePickStore, notify],
  )

  /* ── v0.7.39：多挑选单管理（设置面板 / 挑选单视图 chip） ── */
  const switchPickList = useCallback(
    (id: string) => {
      changePickStore((prev) => setActivePickList(prev, id))
    },
    [changePickStore],
  )
  /** v0.7.45：顶部按钮点名称 = 只看这一单并设为当前单（并排勾选重置为只勾它） */
  const focusPickListCb = useCallback(
    (id: string) => {
      changePickStore((prev) => focusPickList(prev, id))
    },
    [changePickStore],
  )
  /** v0.7.45：顶部按钮前小方框 = 只勾/取消「并排显示」，不改当前单 */
  const toggleShownPickListCb = useCallback(
    (id: string) => {
      changePickStore((prev) => toggleShownPickList(prev, id))
    },
    [changePickStore],
  )
  const addNewPickList = useCallback(() => {
    if (pickLists.length >= MAX_PICK_LISTS) {
      notify(`最多 ${MAX_PICK_LISTS} 个挑选单`)
      return
    }
    const name = nextPickListName(pickLists)
    changePickStore((prev) => addPickList(prev))
    notify(`已新建挑选单「${name}」`)
  }, [pickLists, changePickStore, notify])
  const renamePickListCb = useCallback(
    (id: string, raw: string) => {
      const name = raw.trim()
      if (!name) {
        notify('挑选单名称不能为空')
        return
      }
      changePickStore((prev) => renamePickList(prev, id, name))
      notify(`挑选单已改名为「${name}」`)
    },
    [changePickStore, notify],
  )
  const deletePickListCb = useCallback(
    (id: string) => {
      if (pickLists.length <= 1) {
        notify('至少保留 1 个挑选单')
        return
      }
      const target = pickLists.find((l) => l.id === id)
      changePickStore((prev) => deletePickList(prev, id))
      notify(`已删除挑选单「${target?.name ?? ''}」`)
    },
    [pickLists, changePickStore, notify],
  )

  /**
   * Q 键：把「这一批」在挑选单里翻转 —— 全都在里面就整体移出，否则整体加入。
   * 与右键菜单同一语义（菜单项本来就是按状态切文案），所以一个键就够。
   */
  const togglePicks = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) {
        notify('先选几张图（单击选中，Ctrl 加选）')
        return
      }
      const allIn = ids.every((id) => picks.includes(id))
      if (allIn) removePicks(ids)
      else addPicks(ids)
    },
    [picks, addPicks, removePicks, notify],
  )

  /**
   * v0.7.45（用户确认：①②④）：把一批图在「指定挑选单」里翻转 ——
   * 全在该单里 → 整体移出；部分在/都没有 → 全部加入（与 Q 当前单同口径）。
   * 用于：右键子菜单逐单点选、数字键 1–9 直达。不动当前挑选单、不丢选中。
   */
  const togglePickInList = useCallback(
    (listId: string, ids: string[]) => {
      if (ids.length === 0) {
        notify('先选几张图（单击选中，Ctrl 加选）')
        return
      }
      const list = pickLists.find((l) => l.id === listId)
      if (!list) return
      const allIn = ids.every((id) => list.ids.includes(id))
      if (allIn) {
        changePickStore((prev) => removeIdsFromPickList(prev, listId, ids))
        notify(`已从「${list.name}」移除：${ids.length} 张`)
      } else {
        // 加入挑选单 → 记最近操作印象（与 addPicks 同口径）
        markFoldersFromEntryIds(ids)
        changePickStore((prev) => addIdsToPickList(prev, listId, ids))
        bumpPickUsed(listId)
        notify(`已加入「${list.name}」：${ids.length} 张`)
      }
    },
    [pickLists, changePickStore, notify, markFoldersFromEntryIds, bumpPickUsed],
  )

  /* ══════════════ v0.7.65：挑选单面板（连按两次 Q） ══════════════ */

  /**
   * 把「第一次 Q 的 toggle」精确撤销：
   *   togglePicks = 全在→整批移出 / 否则→把缺的补进去。
   *   before = 第一次 Q 之前这批里「本来就在这个单里」的 id；
   *   撤销 = 原来在、现在不在的补回去；原来不在、现在在的再拿走 —— 净效果与没按过完全一致。
   */
  const undoFirstQ = useCallback(
    (p: { ids: string[]; listId: string; before: string[] }) => {
      changePickStore((prev) => {
        const list = prev.lists.find((l) => l.id === p.listId)
        if (!list) return prev
        const beforeSet = new Set(p.before)
        const nowSet = new Set(list.ids)
        const add = p.ids.filter((id) => beforeSet.has(id) && !nowSet.has(id))
        const rem = p.ids.filter((id) => !beforeSet.has(id) && nowSet.has(id))
        let st = prev
        if (add.length > 0) st = addIdsToPickList(st, p.listId, add)
        if (rem.length > 0) st = removeIdsFromPickList(st, p.listId, rem)
        return st
      })
    },
    [changePickStore],
  )

  const openPickPanel = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) {
        notify('先选几张图（单击选中，Ctrl 加选）')
        return
      }
      setPickQuery('')
      setPickPanel({ mode: 'pick', ids })
    },
    [notify],
  )

  /**
   * Q 键的统一入口（图片选中 / 查看器当前这张 / 文件夹主视图选中夹里的命中图 都走它）：
   *   · 450ms 内第二次 Q 且是同一批图 → 撤销第一次 toggle、清掉它的 toast、弹挑选单面板；
   *   · 其余 → 照旧 toggle 当前挑选单（并在按之前先记下快照，供撤销用）。
   */
  const handleQKey = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) {
        togglePicks(ids) // 只提示「先选几张图…」，不记快照、不开面板
        return
      }
      const now = Date.now()
      const prev = lastQRef.current
      if (prev && now - prev.at <= DOUBLE_Q_MS && sameIdBatch(prev.ids, ids)) {
        lastQRef.current = null
        undoFirstQ(prev)
        setToast('') // 把第一次 Q 的「已加入挑选单…」提示收掉（不然和面板同时挂在屏幕上会误导）
        openPickPanel(ids)
        return
      }
      const cur = pickLists.find((l) => l.id === activePickId) ?? pickLists[0]
      lastQRef.current = {
        at: now,
        ids: ids.slice(),
        listId: cur ? cur.id : '',
        before: cur ? ids.filter((id) => cur.ids.includes(id)) : [],
      }
      togglePicks(ids)
    },
    [pickLists, activePickId, undoFirstQ, openPickPanel, togglePicks],
  )

  /** 面板数据：每单「共 N 张 / 这批已在内 M 张」（id → 行） */
  const pickPanelRowById = useMemo(() => {
    const target = pickPanel?.ids ?? []
    const m = new Map<string, PickPanelRow>()
    for (const l of pickLists) {
      const set = new Set(l.ids)
      const inCount = target.reduce((n, id) => n + (set.has(id) ? 1 : 0), 0)
      m.set(l.id, { id: l.id, name: l.name, total: l.ids.length, inCount })
    }
    return m
  }, [pickLists, pickPanel])

  const pickPanelRows = useMemo<PickPanelRow[]>(() => {
    const all = pickLists.map((l) => pickPanelRowById.get(l.id)).filter((x): x is PickPanelRow => Boolean(x))
    const q = pickQuery.trim().toLowerCase()
    return q ? all.filter((r) => r.name.toLowerCase().includes(q)) : all
  }, [pickLists, pickPanelRowById, pickQuery])

  const pickPanelRecent = useMemo<PickPanelRow[]>(() => {
    const out: PickPanelRow[] = []
    for (const h of recentPickHits) {
      const r = pickPanelRowById.get(h.id)
      if (r && !out.some((x) => x.id === r.id)) out.push(r)
    }
    return out
  }, [recentPickHits, pickPanelRowById])

  /** 面板里点了某单：翻转（全在→移出 / 否则加入），然后关面板；不改「当前挑选单」 */
  const onPickPanelPick = useCallback(
    (listId: string) => {
      const ids = pickPanel?.ids ?? []
      if (ids.length === 0 || !listId) return
      togglePickInList(listId, ids)
      setPickPanel(null)
      setPickQuery('')
    },
    [pickPanel, togglePickInList],
  )

  /** 面板里「＋ 新建挑选单…」：建新单（成为当前单）+ 把这批图加进去；满 20 个时拒绝 */
  const onPickPanelNew = useCallback(
    (name: string) => {
      const ids = pickPanel?.ids ?? []
      const nm = name.trim()
      if (!nm || ids.length === 0) return
      if (pickLists.length >= MAX_PICK_LISTS) {
        notify(`最多 ${MAX_PICK_LISTS} 个挑选单（先删一个再建）`)
        return
      }
      const newId = nextPickListId(pickLists)
      markFoldersFromEntryIds(ids)
      changePickStore((prev) => addIdsToPickList(addPickListNamed(prev, nm), newId, ids))
      bumpPickUsed(newId)
      notify(`已新建挑选单「${nm}」并加入 ${ids.length} 张`)
      setPickPanel(null)
      setPickQuery('')
    },
    [pickPanel, pickLists, notify, markFoldersFromEntryIds, changePickStore, bumpPickUsed],
  )

  /** v0.7.45：右键菜单子项数据（每单对这批图是全在/部分/没有 + 数字键位） */
  const pickTargetsFor = useCallback(
    (targets: string[]): PickTargetInfo[] =>
      pickLists.map((l, i) => ({
        id: l.id,
        name: l.name,
        count: l.ids.length,
        allIn: targets.length > 0 && targets.every((t) => l.ids.includes(t)),
        someIn: targets.some((t) => l.ids.includes(t)),
        key: i < 9 ? i + 1 : null,
      })),
    [pickLists],
  )

  /** T 键 / 菜单：打开打标签面板（先重读标签，保证与主程序最新归类一致） */
  const openTagDialog = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) {
        notify('先选几张图（单击选中，Ctrl 加选）')
        return
      }
      setTagTarget(ids)
      void refreshTagData()
    },
    [notify, refreshTagData],
  )

  /* ══════════════ v0.7.22：看板面板（照主程序那个命令面板） ══════════════ */

  /**
   * 打开看板面板。
   * 搜索结果由 boardQuery 的 effect 去拉（见下面那个 useEffect），这里只把面板打开 + 清空搜索。
   */
  const openBoardPanel = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) {
        notify('先选几张图（单击选中，Ctrl 加选）')
        return
      }
      setBoardQuery('')
      setBoardTarget({ mode: 'pick', ids })
      void loadRecentBoards().then(setRecentBoards).catch(() => {})
    },
    [notify],
  )

  /**
   * 面板打开时按搜索词拉列表。
   * ★ 防抖 180ms：面板的搜索框是"边打边搜"，每敲一个字母就发一次 IPC 太吵；
   * ★ `alive` 旗子防乱序：打字快的时候先发的请求可能后回来，把新结果盖掉（看着像"越搜越不对"）。
   */
  useEffect(() => {
    if (boardTarget === null) return
    let alive = true
    setBoardLoading(true)
    const t = setTimeout(() => {
      void listBoards(boardQuery)
        .then((rows) => {
          if (!alive) return
          setBoardList(rows)
          if (!boardQuery.trim()) setAllBoards(rows)
          setBoardLoading(false)
        })
        .catch(() => {
          if (!alive) return
          setBoardList([])
          setBoardLoading(false)
        })
    }, boardQuery.trim() ? 180 : 0)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [boardTarget, boardQuery])

  /**
   * 「最近」这一栏的显示数据：只存了 id + 时间，名字每次从**面板当前这批**里反查。
   * 反查不到的（看板被删了 / 被搜索词筛掉了）先留着 id 但不显示 —— 用全量列表补一次查，
   * 否则"搜索一次之后最近栏就空了"会很像 bug。
   */
  const recentBoardRows = useMemo(() => {
    const out: { id: string; name: string; at: number }[] = []
    for (const r of recentBoards) {
      const hit = allBoards.find((b) => b.id === r.id) ?? boardList.find((b) => b.id === r.id)
      if (!hit) continue
      out.push({ id: r.id, name: hit.name, at: r.at })
    }
    return out
  }, [recentBoards, allBoards, boardList])

  /* ══════════════ 导出 / 复制到文件夹 ══════════════ */

  const runTransfer = useCallback(
    async (entries: MediaEntry[]) => {
      if (busy) return
      if (entries.length === 0) {
        notify('没有可导出的条目')
        return
      }
      setBusy(true)
      setTransfer('准备中…')
      const onp = (done: number, total: number, note: string) => setTransfer(`${done}/${total} · ${note}`)
      try {
        const name = `Pixcall导出-${new Date().toLocaleString('zh-CN', { hour12: false }).replace(/[\/:\s]/g, '-')}.zip`
        const r = await zipDownload(entries, fileServer, name, onp)
        notify(`已导出 ${r.count} 张（${(r.bytes / 1048576).toFixed(1)}MB）：打包文件已下载到下载文件夹，解压即用`)
      } catch (e) {
        const msg = String((e as Error)?.message ?? e)
        if (msg !== 'CANCELED') notify(`失败：${msg.slice(0, 170)}`)
      } finally {
        setBusy(false)
        setTransfer('')
      }
    },
    [busy, fileServer, notify],
  )

  /* ══════════════ 右键菜单 ══════════════ */

  /**
   * 菜单处理器要读一堆最新状态（选中 / 挑选单 / 探针结论 / 看板列表…）。
   * 用 ref 把它们「随时可取」，回调就能保持稳定（不然每次渲染都新建函数，
   * 会让 memo 过的网格整体重渲染）。
   */
  const menuCtxRef = useRef({
    view: 'grid' as View,
    selection: [] as string[],
    picks: [] as string[],
    pickLists: [] as PickListDef[],
    activePickId: '',
    probe: null as ProbeResult[] | null,
    boardList: [] as BoardOption[],
    fileServer: '',
    activeList: [] as MediaEntry[],
    allById: new Map<string, MediaEntry>(),
    groupsCount: 0,
    trashed: [] as string[],
    focusedFolderId: null as string | null,
    focusMode: null as 'filter' | 'all' | null,
  })
  menuCtxRef.current = {
    view,
    selection,
    picks,
    pickLists,
    activePickId,
    probe,
    boardList,
    fileServer,
    activeList,
    allById,
    groupsCount: groups.length,
    trashed: trashedIds,
    // 只有范围仍是「专注时设的那个」才算专注中：用户中途手动改了范围，勾就应当消失
    focusedFolderId: focusActive?.folderId ?? null,
    focusMode: focusActive?.mode ?? null,
  }

  // 菜单是异步回调（宿主弹窗 → 用户点选 → 回来），闭包里直接读 state 会拿到旧值，用 ref 兜住
  const scopeRef = useRef(scope)
  scopeRef.current = scope
  const focusRef = useRef(focus)
  focusRef.current = focus

  /**
   * 退出专注（范围与条件一起回到进入之前）。三个入口共用：再点同一菜单项 / 双击图片 / 页脚胶囊。
   *
   * 还原前先比对"当前范围还是不是进入专注时设的那个"：如果你中途手动改过范围，
   * 说明你要的是新范围，这时**只取消专注标记、不拿旧快照覆盖**你刚做的选择。
   * 注意 filters 从来没被改过，所以"条件还原"是自动的 —— 不需要额外存快照。
   */
  const exitFocus = useCallback(() => {
    const prev = focusRef.current
    if (!prev) return
    if (sameScope(scopeRef.current, prev.applied)) setScope(prev.before)
    setFocus(null)
  }, [])

  /**
   * 「仅筛选 / 专注此文件夹」开关（v0.7.6 建，v0.7.17 拆成两种模式）。
   *
   * 以前这个动作是单向的：点菜单 → 范围收到这个夹，然后**没有任何入口能回去**
   * （用户原话："无法退出当前文件夹，无法返回之前的筛选状态"）。v0.7.6 改成开关；
   * v0.7.17 按用途拆成两项：
   *   mode='filter' → 只收范围，**条件照旧**（老行为，名字改准成「仅筛选」）
   *   mode='all'    → 只收范围，**条件暂时不用**（看这个夹全部；filters 一个字不改）
   */
  const toggleFocus = useCallback(
    (mode: 'filter' | 'all', folderId: string, folderName?: string) => {
      const prev = focusRef.current
      const stillFocused = Boolean(prev && sameScope(scopeRef.current, prev.applied))
      const sameTarget = Boolean(prev && stillFocused && prev.folderId === folderId)
      // 同一项再点一次 = 退出（另一种模式不退出，而是"换模式"，见下）
      if (sameTarget && prev!.mode === mode) {
        exitFocus()
        notify(
          mode === 'all'
            ? '已退出「专注此文件夹」，筛选条件与范围都回到进入之前'
            : '已退出「仅筛选此文件夹」，范围回到进入之前',
        )
        return
      }
      /* v0.7.47：专注此文件夹也跟设置的「含子文件夹」走（不再写死仅本层） */
      const applied: Scope = {
        kind: 'folders',
        ids: includeSub ? [...scopeFolderIds(tree, folderId, true)] : [folderId],
        includeSub,
      }
      // 从一种模式切到另一种：**沿用最初那个 before**，否则退出只会退回"这个夹"，回不到最原先的范围
      const before = sameTarget ? prev!.before : scopeRef.current
      setFocus({ folderId, mode, before, applied })
      setScope(applied)
      setView('grid')
      notify(
        mode === 'all'
          ? `已专注「${folderName ?? folderId}」看全部（筛选条件暂时不用）—— 再点同一项，或双击图片退出`
          : `已仅筛选「${folderName ?? folderId}」（按当前条件）—— 再点同一项可退出`,
      )
    },
    [exitFocus, notify, includeSub, tree],
  )

  /**
   * 移入回收站（v0.7.3 抽出来，右键菜单 / Delete 键 / 查看器 / 文件夹批量共用）。
   *
   * **不再弹二次确认**（v0.7.5，用户决定）：与主界面一致 —— 按 Delete 或点菜单就直接进
   * Pixcall 的废纸篓，由废纸篓兜底（那里能恢复）。理由：确认框每删一次都要多按一下，
   * 而删除本身不是不可逆的。代价说清楚：**误按 Delete 会真的进废纸篓**，
   * 所以本函数会：① 立刻在视图里标灰（看得见"这些已经删了"）② 回读宿主标记核对
   * ③ 提示里给出张数与去向，用户看到不对可以马上去废纸篓恢复。
   *
   * 另一条决定：**成功后不立刻把条目从视图里拿掉**。
   * 几百张逐条 moveToTrash 本来就慢，再触发一次全量重算，用户会觉得点一下就卡住；
   * 而且"图突然跳走"比"图变灰"更难理解。所以先在视图里标灰，再由菜单里的「刷新」核实后移除。
   */
  const trashTargets = useCallback(
    async (
      ids: string[],
      opts?: {
        /** 删除成功后的收尾（文件夹场景要清空文件夹选择） */
        after?: () => void
        /** 成功提示的措辞（文件夹场景要带"来自 N 个文件夹"） */
        done?: string
      },
    ): Promise<number | null> => {
      if (ids.length === 0 || busy) return null
      setBusy(true)
      // 只有大批量才报进度（十几张逐条写很快，弹个 "1/12" 反而闪眼）
      const showProgress = ids.length > 20
      if (showProgress) setTransfer(`正在移入回收站 0/${ids.length}`)
      try {
        const out = await trashEntries(
          ids,
          showProgress ? (done, total) => setTransfer(`正在移入回收站 ${done}/${total}`) : undefined,
        )
        // 只把宿主**接受**的那些标灰；抛错的（failed）不标，否则会留下永远刷不掉的灰块
        setTrashedIds((prev) => Array.from(new Set([...prev, ...out.ok])))
        // 从选中里摘掉：已删的图不该还能被"打标签 / 加入挑选单"
        const gone = new Set(out.ok)
        setSelection((prev) => prev.filter((id) => !gone.has(id)))
        opts?.after?.()
        // 回读核对：删除请求发出去了，但到底有没有进 Pixcall 的废纸篓，要问宿主要标记（isDeleted）
        let confirmed = 0
        let unverified = 0
        let stillAlive = 0
        if (out.ok.length > 0) {
          const rb = await readTrashState(out.ok)
          confirmed = out.ok.filter((id) => rb.confirmed.has(id)).length
          unverified = out.ok.filter((id) => rb.failed.has(id)).length
          stillAlive = out.ok.filter((id) => rb.alive.has(id)).length
        }
        const bits: string[] = []
        const base = opts?.done ?? `已移入回收站：${out.ok.length} 张`
        bits.push(
          out.failed.length > 0 ? `${base}；${out.failed.length} 张没删成（宿主报错）` : base,
        )
        if (confirmed > 0) {
          bits.push(
            confirmed === out.ok.length
              ? '已核对：确实在 Pixcall 废纸篓里'
              : `其中 ${confirmed} 张已核对在废纸篓里`,
          )
        }
        if (stillAlive > 0) bits.push(`${stillAlive} 张回读仍在库里（可能没删成，点「刷新」可恢复）`)
        if (unverified > 0) bits.push(`${unverified} 张没核对上（宿主未返回状态）`)
        if (
          !opts?.done &&
          out.failed.length === 0 &&
          confirmed === 0 &&
          stillAlive === 0 &&
          unverified === 0
        ) {
          bits.push('变灰的条目点右键「刷新」后从视图消失')
        }
        if (out.failed.length > 0) bits.push(`首条失败：${out.failed[0].reason}`)
        notify(bits.join('；'))
        return out.ok.length
      } finally {
        setBusy(false)
        if (showProgress) setTransfer('')
      }
    },
    [busy, notify],
  )

  /** v0.7.69：把若干文件夹卡片里的「当前命中图」移入回收站（右键菜单与 Delete 键共用；文件夹本身保留）。
      v0.7.63 时这段写在 onFolderContextMenu 的 folder.trash 分支里；抽出来给「文件夹主视图选中卡片按 Delete」复用。 */
  const trashFolderBuckets = useCallback(
    async (targets: FolderBucket[]) => {
      const fileIds = targets.flatMap((t) => t.entries.map((e) => e.id))
      if (fileIds.length === 0) {
        notify('选中的文件夹里当前没有命中图')
        return
      }
      const names = targets.map((t) => t.name)
      const head = names.length <= 3 ? names.join('、') : `${names.slice(0, 3).join('、')} 等 ${names.length} 个文件夹`
      await trashTargets(fileIds, {
        after: clearFolderSelect,
        done: `已移入回收站：${fileIds.length} 张（来自 ${head}，文件夹本身保留；点右键「刷新」后从视图消失）`,
      })
    },
    [clearFolderSelect, notify, trashTargets],
  )

  /**
   * 删除 + 查看器自动翻页（v0.7.4）。
   *
   * 之前把"删完跳下一张"写在菜单分派里 → 按 Delete 键走的是另一条路，就不跳了（e2e 抓到的）。
   * 统一收在这里，菜单和键盘都调它，行为必然一致。
   */
  const trashAndAdvance = useCallback(
    async (ids: string[]) => {
      const removed = await trashTargets(ids)
      // 一张都没删成（宿主报错）时不跳页 —— 跳到下一张会让人以为删掉了
      if (removed == null || removed === 0 || viewerIdx === null) return
      const curId = activeList[viewerIdx]?.id
      if (!curId || !ids.includes(curId)) return
      // 单图没有"变灰留在原位"的表达空间：有下一张就跳，没有就退回网格
      if (viewerIdx < activeList.length - 1) setViewerIdx(viewerIdx + 1)
      else setViewerIdx(null)
    },
    [trashTargets, viewerIdx, activeList],
  )

  /**
   * v0.7.63：左侧范围面板的文件夹行右键 → 粘贴（移动）到该文件夹；v0.7.64 加重命名；v0.7.66 加「在资源管理器中显示」；
   * v0.7.69 加「移入回收站」（与右侧文件夹卡片同款：只删该文件夹里「当前筛选命中的直接图」，文件夹本身保留）。
   * 同时把这一行记为「当前行」（面板上细紫虚线框）—— 之后按 Delete 就是删这一行的命中图。
   * ★ 定义挪到 trashTargets 之后（原在 1566 行，依赖 trashTargets 会 TDZ，同 saveExpandedFolders 的坑）。
   */
  const onScopeRowMenu = useCallback(
    async (ev: ReactMouseEvent, id: string, name: string) => {
      void ev
      const cutN = cutIdsRef.current.length
      const isRootRow = Boolean(id && rootFolderId && id === rootFolderId)
      // 该文件夹里当前筛选命中的「直接」图（与右侧同名卡片同源：parentId === 该夹 id）
      const rowFileCount = id ? matchedEntries.reduce((acc, e) => ((e.parentId || '') === id ? acc + 1 : acc), 0) : 0
      setScopeRowCur(id || null)
      const pick = await showMenu([
        /* v0.7.64：重命名（库根行没有这一项） */
        ...(id && !isRootRow
          ? [{ id: 'row.rename', label: `重命名「${name}」…`, accelerator: 'F2' } as { id: string; label: string; accelerator?: string }]
          : []),
        /* v0.7.66：在资源管理器中显示（定位这个文件夹；库根行 = 定位库根文件夹） */
        ...(id ? [{ id: 'row.reveal', label: '在资源管理器中显示' } as { id: string; label: string }] : []),
        {
          id: 'row.paste',
          label: cutN > 0 ? `粘贴（移动 ${cutN} 张）到「${name}」` : '粘贴（没有剪切的文件）',
          enabled: cutN > 0 && Boolean(id),
        },
        /* v0.7.69：危险操作单独放最后（与右侧文件夹卡片菜单同一布局） */
        { id: 'row-sep-trash', type: 'separator' as const },
        {
          id: 'row.trash',
          label:
            rowFileCount > 0
              ? `把这 ${rowFileCount} 张移入回收站`
              : '把这 0 张移入回收站（这个文件夹里当前没有命中图）',
          accelerator: 'Delete',
          enabled: rowFileCount > 0,
        },
      ])
      if (pick === 'row.rename') openFolderRename(id)
      else if (pick === 'row.reveal') await revealFolderSafe(id)
      else if (pick === 'row.paste') await pasteCutTo(id)
      else if (pick === 'row.trash') {
        const ids = matchedEntries.filter((e) => (e.parentId || '') === id).map((e) => e.id)
        if (ids.length === 0) {
          notify('这个文件夹里当前没有命中图')
          return
        }
        setScopeRowCur(null)
        await trashTargets(ids, {
          done: `已移入回收站：${ids.length} 张（来自 「${name}」，文件夹本身保留；点右键「刷新」后从视图消失）`,
        })
      }
    },
    [pasteCutTo, openFolderRename, rootFolderId, revealFolderSafe, matchedEntries, trashTargets],
  )

  /**
   * 刷新（v0.7.3）：只处理"已经变灰的条目"，**不重扫整库**（那要几十秒）。
   * 逐批去问宿主这些 id 还在不在：查得到 → 取消变灰（说明其实没删成）；查不到 → 从视图移除。
   * 顺带把它们从挑选单里摘掉，否则挑选单会一直显示"缺失"。
   */
  const refreshView = useCallback(async () => {
    const ids = trashedIds
    if (ids.length === 0) {
      notify('没有需要刷新的内容 —— 移入回收站的条目会先变灰，点这里才真正消失')
      return
    }
    setBusy(true)
    try {
      const rb = await readTrashState(ids)
      // 2026-12-02 v0.7.5 修：以前拿"查得到"当"没删成"，可宿主回收站里的条目照样查得到，
      // 于是刷新一下把灰化全撤了（用户："已确认删除的文件，不要再次刷新后恢复"）。
      // 现在只认宿主给的 isDeleted/inTrash 标记，并且**只有明确说没删**才恢复。
      const gone = ids.filter((id) => rb.gone.has(id))
      const back = ids.filter((id) => rb.alive.has(id))
      const unknown = ids.filter((id) => rb.failed.has(id))
      if (gone.length > 0) {
        const g = new Set(gone)
        setFullData((prev) => prev.filter((e) => !g.has(e.id)))
        // v0.7.39：确认已删的条目从**所有**挑选单里摘掉（不只当前单）
        changePickStore((prev) => {
          let changed = false
          const lists = prev.lists.map((l) => {
            const kept = l.ids.filter((id) => !g.has(id))
            if (kept.length !== l.ids.length) {
              changed = true
              return { ...l, ids: kept }
            }
            return l
          })
          return changed ? { ...prev, lists } : prev
        })
      }
      // 只把"已有结论"的两类摘下变灰名单：已删的（不再显示）、明确还在的（恢复原样）。
      // 没核对上的继续灰着，等下一次刷新 —— 宁可多留一会儿，也不凭猜测抹掉。
      const settled = new Set<string>([...gone, ...back])
      setTrashedIds((prev) => prev.filter((id) => !settled.has(id)))
      const parts: string[] = []
      if (gone.length > 0) parts.push(`移除 ${gone.length} 个（确认已进废纸篓）`)
      if (back.length > 0) parts.push(`${back.length} 个其实还在库里，已恢复原样`)
      if (unknown.length > 0) parts.push(`${unknown.length} 个没核对上（宿主查询失败），先留着变灰`)
      notify(`刷新完成：${parts.join('；')}`)
    } finally {
      setBusy(false)
    }
  }, [trashedIds, notify, changePickStore])

  const dispatchEntryAction = useCallback(
    async (pick: string, entryId: string, targets: string[]) => {
      const ctx = menuCtxRef.current
      const cur = ctx.allById.get(entryId)
      try {
        if (pick === 'open') {
          const i = ctx.activeList.findIndex((e) => e.id === entryId)
          setViewerIdx(i >= 0 ? i : 0)
          return
        }
        if (pick === 'reveal') {
          await revealEntry(entryId)
          notify('已在资源管理器中定位')
          return
        }
        if (pick === 'openDefault') {
          try {
            await openEntryWithDefault(entryId, externalApp)
          } catch (e) {
            notify(`打不开：${String((e as Error)?.message ?? e).slice(0, 150)}`)
          }
          return
        }
        if (pick === 'copyPath') {
          const p = await entryPath(entryId)
          if (!p) {
            notify('宿主没给出这个条目的绝对路径（可以先「在资源管理器中显示」再复制地址栏）')
            return
          }
          await copyText(p)
          notify(`路径已复制：${p.length > 60 ? p.slice(0, 60) + '…' : p}`)
          return
        }
        if (pick === 'copyImage') {
          if (!cur) {
            notify('找不到这个条目')
            return
          }
          setTransfer('正在复制图片…')
          const info = await copyImageToClipboard(cur, ctx.fileServer)
          notify(`图片已复制到剪贴板（${info}），去资源管理器里 Ctrl+V 即可粘贴成文件`)
          return
        }
        /* v0.7.63：复制文件（Windows 文件列表）到系统剪贴板 / 剪切（记内部剪贴板，等粘贴移动） */
        if (pick === 'copyFiles') {
          await copyEntriesToClipboard(targets)
          return
        }
        if (pick === 'cutFiles') {
          cutEntries(targets)
          return
        }
        if (pick === 'compare') {
          if (targets.length < 2) {
            notify('至少选 2 张才能对比（Ctrl+单击 加选）')
            return
          }
          setCompareActive(null)
          setCompareOpen(targets.slice(0, 4))
          return
        }
        if (pick === 'copyTags') {
          await copyAllTags(entryId)
          return
        }
        if (pick === 'pasteTags') {
          await pasteAllTags(entryId)
          return
        }
        if (pick.startsWith('pick.list:')) {
          togglePickInList(pick.slice('pick.list:'.length), targets)
          return
        }
        if (pick === 'pick.add') {
          addPicks(targets)
          return
        }
        if (pick === 'pick.remove') {
          removePicks(targets)
          return
        }
        /* v0.7.22：菜单里只剩一项「加入看板…」→ 直接开面板（原来是个子菜单，只列前 4 个） */
        if (pick === 'board.open') {
          openBoardPanel(targets)
          return
        }
        if (pick === 'tag') {
          openTagDialog(targets)
          return
        }
        if (pick === 'scopeFolder' || pick === 'scopeFolderAll') {
          const pid = cur?.parentId || ''
          if (!pid) {
            notify('这一批不在任何文件夹里（库根），没法「仅筛选 / 专注此文件夹」')
            return
          }
          /* v0.7.24 修 bug：这里原来传的是 `cur?.name`，而 cur 是**那张图**，不是文件夹 ——
             提示语一直显示成「已仅筛选「IMG_0001.jpg」」。文件夹名要按 parentId 去 folders 里查。 */
          const fname = folders.find((f) => f.id === pid)?.name
          toggleFocus(pick === 'scopeFolderAll' ? 'all' : 'filter', pid, fname)
          return
        }
        if (pick === 'selectAll') {
          selectAllInView()
          return
        }
        if (pick === 'clearSelection') {
          // v0.7.20：只清选中，不动筛选条件、不退出专注（与工具栏那个「取消选择（N）」同源）
          setSelection([])
          return
        }
        if (pick === 'selectInvert') {
          invertSelection()
          return
        }
        if (pick === 'exportZip') {
          const list = targets.map((id) => ctx.allById.get(id)).filter((e): e is MediaEntry => Boolean(e))
          await runTransfer(list)
          return
        }
        if (pick === 'trash') {
          await trashAndAdvance(targets)
          return
        }
        if (pick === 'refresh') {
          await refreshView()
          return
        }
      } catch (e) {
        notify(`操作失败：${String((e as Error)?.message ?? e).slice(0, 170)}`)
      } finally {
        setBusy(false)
        setTransfer('')
      }
    },
    [addPicks, removePicks, togglePickInList, notify, runTransfer, selectAllInView, invertSelection, openTagDialog, trashAndAdvance, refreshView, toggleFocus, copyAllTags, pasteAllTags,
      // v0.7.24：菜单里「仅筛选 / 专注」的提示语要按 parentId 查真夹名（原来错拿文件名）
      folders,
      // v0.7.61：用外部程序打开要读设置里的程序路径
      externalApp,
      // v0.7.63：右键「复制文件到剪贴板 / 剪切」
      copyEntriesToClipboard,
      cutEntries],
  )

  /** 缩略图右键：点中的那张若不在选中里，先把它设为唯一选中
   *  v0.7.45：第 3 参 pane = 并排挑选单里某一单的那一块 —— 右键按「所在那一块」算：
   *   移除/加入/标签/导出等都以该单为范围；同一张图在别的列里不受串扰。 */
  const onEntryContextMenu = useCallback(
    async (ev: ReactMouseEvent, id: string, pane?: { listId: string; entries: MediaEntry[] }) => {
      void ev
      const ctx = menuCtxRef.current
      const paneList = pane ? ctx.pickLists.find((l) => l.id === pane.listId) : null
      const scopeIds = paneList ? paneList.ids : ctx.picks
      let targets: string[]
      if (ctx.selection.includes(id)) {
        targets = paneList ? ctx.selection.filter((x) => scopeIds.includes(x)) : ctx.selection
        if (targets.length === 0) targets = [id]
      } else {
        targets = [id]
        anchorRef.current = id
        setSelection([id])
      }
      if (paneList && ctx.activePickId !== paneList.id) {
        changePickStore((prev) => setActivePickList(prev, paneList.id))
      }
      const cur = ctx.allById.get(id)
      let boards = ctx.boardList
      if (boards.length === 0) {
        boards = await listBoards().catch(() => [])
        setBoardList(boards)
      }
      const pick = await showMenu(
        buildEntryMenu({
          entryName: cur?.name ?? id,
          count: targets.length,
          inPick: scopeIds.includes(id),
          allInPick: targets.every((t) => scopeIds.includes(t)),
          pickCount: scopeIds.length,
          pickTargets: pickTargetsFor(targets),
          canScopeFolder: Boolean(cur?.parentId),
          focusMode: Boolean(cur?.parentId) && ctx.focusedFolderId === cur?.parentId ? ctx.focusMode : null,
          boards,
          trashedCount: ctx.trashed.length,
        }),
      )
      if (!pick) return
      if (pick === 'open' && pane) {
        const at = pane.entries.findIndex((e) => e.id === id)
        setViewerIdx(at >= 0 ? at : 0)
        return
      }
      await dispatchEntryAction(pick, id, targets)
    },
    [dispatchEntryAction, pickTargetsFor, changePickStore],
  )

  /**
   * 单图查看器右键（2026-12-02 v0.7.4）。
   *
   * 作用对象只有"当前正在看的这一张"—— 查看器里没有网格多选那套语义。
   * 菜单由 buildViewerMenu 单独构造，不适用的项**根本不出现**（不是变灰占位）；
   * 这里只做两件事：把最新状态喂给菜单，然后把选中的 id 交回统一分发，避免两套动作逻辑。
   */
  const onViewerContextMenu = useCallback(
    async (ev: ReactMouseEvent, id: string) => {
      void ev
      // 对比层 / 选图层盖在上面时，右键不该弹查看器的菜单
      if (compareOverlayOpen || pickerOpen) return
      const ctx = menuCtxRef.current
      const cur = ctx.allById.get(id)
      let boards = ctx.boardList
      if (boards.length === 0) {
        boards = await listBoards().catch(() => [] as BoardOption[])
        setBoardList(boards)
      }
      const pick = await showMenu(
        buildViewerMenu({
          inPick: ctx.picks.includes(id),
          pickTargets: pickTargetsFor([id]),
          // 音频 / 视频没有可复制的位图 —— 与其给一个点了会报错的项，不如不出现
          canCopyImage: Boolean(cur && !isVideo(cur) && !isAudio(cur)),
          canScopeFolder: Boolean(cur?.parentId),
          focusMode: Boolean(cur?.parentId) && ctx.focusedFolderId === cur?.parentId ? ctx.focusMode : null,
          trashedCount: ctx.trashed.length,
          alreadyTrashed: ctx.trashed.includes(id),
          boards,
        }),
      )
      if (!pick) return
      await dispatchEntryAction(pick, id, [id])
    },
    [compareOverlayOpen, pickerOpen, dispatchEntryAction, pickTargetsFor],
  )

  /**
   * 文件夹卡片右键（2026-11-30 v0.7.0 重写：4 项 → 12 项，且支持多选批量）
   *
   * 多选语义：右键点中的夹**已在选中集合里** → 对整批动手；否则只对这一个动手
   * （顺手把它设为唯一选中，跟条目右键的行为一致，不然「右键另一个夹」会让人以为是批量）。
   */
  const onFolderContextMenu = useCallback(
    async (ev: ReactMouseEvent, b: FolderBucket) => {
      void ev
      const all = folderBuckets
      const inSel = folderSel.includes(b.id)
      /** 本次真正参与操作的文件夹（选中集合里可能混进已被筛掉的夹，所以按 all 过滤一遍） */
      let targets: FolderBucket[] = inSel ? all.filter((x) => folderSel.includes(x.id)) : []
      if (targets.length === 0) targets = [all.find((x) => x.id === b.id) ?? b]
      if (!inSel) {
        folderAnchorRef.current = b.id
        setFolderSel([b.id])
      }
      const files = targets.flatMap((t) => t.entries)
      const fileIds = files.map((e) => e.id)

      let boards = menuCtxRef.current.boardList
      if (boards.length === 0) {
        boards = await listBoards().catch(() => [] as BoardOption[])
        setBoardList(boards)
      }

      const pick = await showMenu(
        buildFolderMenu({
          name: b.name,
          hasId: Boolean(b.id),
          folderCount: targets.length,
          fileCount: fileIds.length,
          totalFolders: all.length,
          totalFiles: matchedEntries.length,
          pickTargets: pickTargetsFor(fileIds),
          boards,
          trashedCount: menuCtxRef.current.trashed.length,
          focusMode: menuCtxRef.current.focusedFolderId === b.id ? menuCtxRef.current.focusMode : null,
          // v0.7.63：剪贴板里有剪切的文件 → 出现「粘贴到此文件夹」（库根散图卡 → 根夹）
          cutCount: cutIdsRef.current.length,
          canPaste: Boolean(b.id || rootFolderId),
          // v0.7.64：库根禁止改名
          isRoot: Boolean(b.id && rootFolderId && b.id === rootFolderId),
        }),
      )
      if (!pick) return

      try {
        /* ① 文件夹本身 */
        if (pick === 'folder.enter') {
          enterFolder(b.id)
          return
        }
        if (pick === 'folder.rename') {
          openFolderRename(b.id)
          return
        }
        if (pick === 'folder.paste') {
          const tid = b.id || rootFolderId || ''
          if (!tid) {
            notify('这张卡片没有可用的目标文件夹')
            return
          }
          await pasteCutTo(tid)
          return
        }
        if (pick === 'folder.reveal') {
          // v0.7.66：定位「文件夹」本身（取文件夹路径 → showItemInFolder）；以前走 entries.reveal 会指到文件
          await revealFolderSafe(b.id)
          return
        }
        if (pick === 'folder.copyPath') {
          const ids = targets.map((t) => t.id).filter(Boolean)
          if (ids.length === 0) {
            notify('这张卡片是库根散图，没有文件夹路径可复制')
            return
          }
          const paths: string[] = []
          for (const id of ids) {
            const p = await entryPath(id)
            if (p) paths.push(p)
          }
          if (paths.length === 0) {
            notify('宿主没给出这些文件夹的绝对路径')
            return
          }
          await copyText(paths.join('\n'))
          notify(
            paths.length === 1
              ? `路径已复制：${paths[0].length > 60 ? paths[0].slice(0, 60) + '…' : paths[0]}`
              : `已复制 ${paths.length} 个文件夹路径（一行一个，可直接粘到资源管理器地址栏）`,
          )
          return
        }

        /* ② 夹内文件（可能是多个夹的合集） */
        if (pick.startsWith('pick.list:')) {
          togglePickInList(pick.slice('pick.list:'.length), fileIds)
          return
        }
        if (pick === 'folder.pick.add') {
          addPicks(fileIds)
          return
        }
        if (pick === 'folder.board.open') {
          openBoardPanel(fileIds)
          return
        }
        if (pick === 'folder.tag') {
          openTagDialog(fileIds)
          return
        }
        if (pick === 'folder.exportZip') {
          await runTransfer(files)
          return
        }

        /* ③ 视图级：仅筛选（条件照旧）/ 专注（看全部），两者互斥 */
        if (pick === 'folder.scope' || pick === 'folder.focusAll') {
          toggleFocus(pick === 'folder.focusAll' ? 'all' : 'filter', b.id, b.name)
          clearFolderSelect()
          return
        }
        if (pick === 'folder.selectAll') {
          setFolderSel(all.map((x) => x.id))
          folderAnchorRef.current = all[0]?.id ?? null
          return
        }
        if (pick === 'folder.selectInvert') {
          setFolderSel((prev) => all.map((x) => x.id).filter((id) => !prev.includes(id)))
          return
        }
        if (pick === 'folder.selectAllFiles') {
          // A 方案：全选的是「当前视图的全部命中文件」，跟看图视图共用同一套 selection
          selectAllInView()
          notify(`已全选当前视图 ${matchedEntries.length.toLocaleString()} 张文件 —— 切到「看图」能看到选中角标`)
          return
        }

        /* 危险操作 */
        if (pick === 'folder.trash') {
          // v0.7.5：不再弹确认框（与主界面一致，由 Pixcall 废纸篓兜底）；
          // 张数、来自哪几个夹、"只删图不删夹"全部写进事后提示，看提示不对就去废纸篓恢复。
          // v0.7.69：抽成 trashFolderBuckets，与「文件夹主视图选中卡片按 Delete」共用同一路径
          await trashFolderBuckets(targets)
          return
        }
        if (pick === 'folder.refresh') {
          await refreshView()
          return
        }
      } catch (e) {
        notify(`操作失败：${String((e as Error)?.message ?? e).slice(0, 170)}`)
      } finally {
        setBusy(false)
        setTransfer('')
      }
    },
    [
      addPicks,
      clearFolderSelect,
      enterFolder,
      folderBuckets,
      folderSel,
      matchedEntries.length,
      notify,
      openBoardPanel,
      openTagDialog,
      pickTargetsFor,
      runTransfer,
      selectAllInView,
      togglePickInList,
      toggleFocus,
      // v0.7.63：右键「粘贴到此文件夹」
      pasteCutTo,
      rootFolderId,
      // v0.7.64：右键「重命名…」
      openFolderRename,
      // v0.7.66：右键「在资源管理器中显示」（定位文件夹）
      revealFolderSafe,
      // v0.7.69：右键「移入回收站」抽成 trashFolderBuckets（与选中卡片按 Delete 共用）
      trashFolderBuckets,
    ],
  )

  /**
   * 这批图里每个标签出现过几次（tagId → 张数）。
   * v0.7.9：原来只算"全都有"，用来挂「已有」角标；现在要分三态（全有/部分/都没有），
   * 所以直接给整张覆盖表，判断交给面板自己（面板才知道 count 是多少）。
   */
  const tagCoverageOf = useCallback(
    (ids: string[]): Map<string, number> => {
      const cov = new Map<string, number>()
      for (const id of ids) {
        const e = allById.get(id)
        if (!e) continue
        // 同一张图里重复的 tagId 只算一次（宿主理论上不会给重复，但不能假设）
        for (const t of new Set(e.tagIds)) cov.set(t, (cov.get(t) ?? 0) + 1)
      }
      return cov
    },
    [allById],
  )

  /* ══════════════ v0.7.1：标签整理（合并同名 / 冒号→短横线） ══════════════ */

  /** 标签表拍平成一行一个（带上组名，纯粹给对话框看） */
  const tagRows = useMemo<TagRow[]>(() => {
    const out: TagRow[] = []
    for (const g of groups) {
      // 只有真·组 id 才拿来当新标签的归属；「未归类」这种合成组给 null
      const gid = /^\d+$/.test(g.id) ? g.id : null
      for (const t of g.tags) out.push({ id: t.id, name: t.name, groupId: gid, groupName: g.rawName })
    }
    return out
  }, [groups])

  /** 每个标签在本地数据里命中多少张（Tag 本身没有文件数，只能自己数） */
  const countByTag = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of fullData) for (const t of e.tagIds) m.set(t, (m.get(t) ?? 0) + 1)
    return m
  }, [fullData])

  const hygienePlan = useMemo<HygieneAction[]>(
    () => planHygiene(tagRows, countByTag, fullData.length > 0),
    [tagRows, countByTag, fullData.length],
  )
  /** 带冒号的动作数 —— 设置面板上单独报一句，因为用户这轮最关心这个 */
  const hygieneColon = useMemo(() => hygienePlan.filter((a) => a.kind === 'colon').length, [hygienePlan])
  /**
   * v0.7.10：设置面板要逐条列出「旧名 → 保留名 · N 张」。
   * 打标签面板顶部那条提示只用数字，两处共用这一个对象（别各算一遍）。
   */
  const hygieneInfo = useMemo(
    () => ({ actions: hygienePlan.length, colon: hygieneColon, items: hygieneItemsOf(hygienePlan) }),
    [hygienePlan, hygieneColon],
  )

  /**
   * 执行整理。
   *
   * 每一步：挑出本地带「来源标签」的条目 → mergeTagsInto 逐条现读现写 → 本地就地同步 tagIds。
   * 每一处单独 try/catch：某一处目标标签建不出来，不该把前面已经搬好的也一起回滚（那会更乱）。
   *
   * v0.7.2 两处改动：
   *   · 只跑对话框**当前筛选出来的**那些（picked）—— 用户可能只想清冒号，不想连带合并同名；
   *   · 跑完**不关窗**，把结算单交给对话框（待删旧标签清单），否则用户不知道去主程序删哪几个，
   *     旧名字照旧躺在标签库里，视觉混淆一点没解决。
   */
  const runHygiene = useCallback(
    async (picked: HygieneAction[]) => {
      if (busy) return
      if (picked.length === 0) {
        setHygieneOpen(false)
        return
      }
      setBusy(true)
      setHygieneProgress('准备中…')
      let moved = 0
      let failed = 0
      let created = 0
      let aborted = 0
      const pairs: { from: string; to: string }[] = []
      const problems: string[] = []
      try {
        for (let i = 0; i < picked.length; i += 1) {
          const a = picked[i]
          const from = new Set(a.movers.map((m) => m.id))
          // SDK 没有「按标签查条目」，只能从本地扫描数据里筛
          const entryIds = fullData.filter((e) => e.tagIds.some((t) => from.has(t))).map((e) => e.id)
          if (entryIds.length === 0) continue
          setHygieneProgress(`第 ${i + 1}/${picked.length} 处「${a.target}」 0/${entryIds.length} 张`)
          try {
            const r = await mergeTagsInto(
              { id: a.targetId, name: a.target, groupId: a.groupId },
              [...from],
              entryIds,
              (done, total) =>
                setHygieneProgress(`第 ${i + 1}/${picked.length} 处「${a.target}」 ${done}/${total} 张`),
            )
            moved += r.moved
            failed += r.failed
            if (r.created) created += 1
            if (r.problems.length > 0) problems.push(...r.problems)
            // 待删清单：这些旧标签已从「本地扫到的图」上摘掉 → 交给用户去主程序删
            for (const m of a.movers) pairs.push({ from: m.name, to: a.target })
            // 本地同步：不用重扫就能按新标签筛
            const idset = new Set(entryIds)
            setFullData((prev) =>
              prev.map((e) => {
                if (!idset.has(e.id)) return e
                const keep = e.tagIds.filter((t) => !from.has(t))
                return keep.includes(r.targetId) ? { ...e, tagIds: keep } : { ...e, tagIds: [...keep, r.targetId] }
              }),
            )
          } catch (e) {
            aborted += 1
            problems.push(`「${a.target}」整处跳过：${String((e as Error)?.message ?? e).slice(0, 120)}`)
          }
        }
        if (problems.length > 0) console.warn('[标签整理] 明细：', problems)
        // v0.7.10：原因也放进结算页 —— 只写「N 处跳过」用户不知道该修什么
        setHygieneResult({ moved, failed, created, aborted, pairs, reasons: problems.slice(0, 4) })
        void refreshTagData()
      } finally {
        setBusy(false)
        setHygieneProgress('')
      }
    },
    [busy, fullData, refreshTagData],
  )

  /** 关掉整理对话框（顺便清掉上一轮的结算单，下次进来是干净清单） */
  const closeHygiene = useCallback(() => {
    setHygieneOpen(false)
    setHygieneResult(null)
  }, [])

  /** 从任何入口打开整理对话框：永远从「待整理清单」开始 */
  const openHygiene = useCallback(() => {
    setHygieneResult(null)
    setHygieneOpen(true)
  }, [])

  /* ══════════════ 能力探针 ══════════════ */

  const probeSample = useMemo(() => {
    const first = fullData.find((e) => !e.isFolder && e.contentHash && e.mediaType !== 'audio')
    return first ?? null
  }, [fullData])

  const doProbe = useCallback(
    async (write: boolean) => {
      if (!probeSample) {
        notify('还没有样图 —— 先「扫描」一次')
        return
      }
      if (write) setProbeWriteRunning(true)
      else setProbeRunning(true)
      try {
        const res = await runProbes({ entry: probeSample, fileServer }, { write })
        setProbe(res)
        const okN = res.filter((r) => r.status === 'ok').length
        notify(`探测完成：${okN} 项可用 / ${res.length} 项`)
      } catch (e) {
        notify(`探测失败：${String((e as Error)?.message ?? e).slice(0, 160)}`)
      } finally {
        setProbeRunning(false)
        setProbeWriteRunning(false)
      }
    },
    [probeSample, fileServer, notify],
  )

  /* ══════════════ 键盘：Ctrl+A / Esc ══════════════ */

  useEffect(() => {
    if (phase !== 'ready') return
    const onKey = (e: KeyboardEvent) => {
      /* v0.7.34：收起成小条时不接任何快捷键（小条里没有主界面，别在后台改选中/筛选） */
      if (win.collapsed) return
      const el = e.target as HTMLElement | null
      const tag = el?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || el?.isContentEditable) return
      /* v0.7.64：改名弹框开着 → 其余快捷键一律不接；但 Esc 要能关（焦点不在输入框时，如点过按钮/宿主失败后） */
      if (folderRename) {
        if (e.key === 'Escape' && !folderRenameBusy) {
          e.preventDefault()
          setFolderRename(null)
          setFolderRenameErr('')
        }
        return
      }
      if (pickerOpen || compareOpen || tagTarget || boardTarget || probeOpen || pickPanel) return
      const key = e.key.toLowerCase()
      /* v0.7.14：`/` 把光标送进「批量标签」搜索框（只有筛选页有这个框）。
         上面那条 INPUT 早退保证了"在输入框里打斜杠"不会被抢走；面板开着时上面的
         对话框守卫也早退了，所以这里不用再判一次。 */
      if (key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && view === 'filter') {
        const box = document.querySelector<HTMLInputElement>('[data-role="tag-search"]')
        if (box) {
          e.preventDefault()
          box.focus()
          box.select()
          return
        }
      }
      /* v0.7.64：F2 = 重命名文件夹（只在文件夹主视图、恰好选中 1 个文件夹卡片、没开看图时）。
         图片的 F2 不接（看图右侧「文件信息」里就能改名；宿主自带的批量重命名也占 F2，不去抢它）。 */
      if (key === 'f2' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        if (view === 'folders' && folderId === null && viewerIdx === null && folderSel.length === 1) {
          e.preventDefault()
          openFolderRename(folderSel[0])
        }
        return
      }
      /* ══ v0.7.20：菜单上那些 accelerator **只是"画给你看"** ══
         宿主只负责把 Enter / Ctrl+Enter 之类画在菜单右侧，既不注册也不触发（v0.7.15 给 M 加键时
         已经确认过一次）。所以每一个都得在这一层自己接 —— 这就是「菜单上写着 Enter 但按了没反应」的原因。
         ★ 带修饰键的几条必须放在下面「修饰键一律不抢」之前，否则永远走不到。 */

      /* v0.7.51：Ctrl+Shift+C = 复制图片全部标签；Ctrl+Shift+V = 粘贴全部标签（与右键菜单同源）。
         作用对象：看图页 = 当前这张；网格/其它视图 = 恰好选中 1 张时（多选不猜「要哪张」，提示用右键指定）。
         焦点在输入框时上面已早退（正常复制/粘贴文字）；对比层由 CompareView 自己处理。 */
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (key === 'c' || key === 'v')) {
        const only = viewerIdx !== null ? (activeList[viewerIdx]?.id ?? null) : selection.length === 1 ? selection[0] : null
        if (!only) {
          // 多选/没选时不猜「要哪张」：拦掉浏览器默认的复制粘贴，免得误改剪贴板
          e.preventDefault()
          notify('先选中 1 张图（或用右键菜单指定哪一张），再按 Ctrl+Shift+C / Ctrl+Shift+V')
          return
        }
        e.preventDefault()
        if (key === 'c') void copyAllTags(only)
        else void pasteAllTags(only)
        return
      }

      // v0.7.63：Ctrl+C = 复制选中的文件到系统剪贴板；Ctrl+X = 剪切待移动；Ctrl+V = 粘贴（移动到目标文件夹）
      // 只在有图片网格的视图生效（看图 / 挑选单 / 进入文件夹后的网格）；单图查看器与筛选列表不接。
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (key === 'c' || key === 'x' || key === 'v')) {
        // Ctrl+V 在所有视图都接（文件夹主视图里粘贴目标是选中的文件夹卡片；其它视图会给出提示）
        if (key === 'v') {
          if (viewerIdx !== null) return
          if (cutIdsRef.current.length === 0) return
          e.preventDefault()
          void pasteCutAuto()
          return
        }
        const imageView = view === 'grid' || view === 'picks' || (view === 'folders' && folderId !== null)
        if (!imageView || viewerIdx !== null) return
        if (selection.length === 0) return
        e.preventDefault()
        if (key === 'c') void copyEntriesToClipboard(selection)
        else cutEntries(selection)
        return
      }

      // Ctrl+Alt+A = 反选。★ 必须排在 Ctrl+A 前面 —— 否则那一支先 return，这个组合永远进不来
      if ((e.ctrlKey || e.metaKey) && e.altKey && !e.shiftKey && key === 'a') {
        e.preventDefault()
        invertSelection()
        return
      }

      // Ctrl+E = 把选中的这些导出到下载文件夹（ZIP）。空选不弹任何东西，只提示一句
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && key === 'e') {
        e.preventDefault()
        const list = selection.map((id) => allById.get(id)).filter((x): x is MediaEntry => Boolean(x))
        if (list.length === 0) {
          notify('先选几张再导出')
          return
        }
        void runTransfer(list)
        return
      }

      // Ctrl/⌘ + A：保留系统「全选」语义，网格里改成全选当前视图
      // v0.7.61：文件夹主视图里 = 全选所有含命中文件的文件夹（与工具条那个「全选」同一动作）
      if ((e.ctrlKey || e.metaKey) && !e.altKey && key === 'a') {
        if (view !== 'filter' && viewerIdx === null) {
          e.preventDefault()
          if (folderMainView) selectAllFolders()
          else selectAllInView()
        }
        return
      }

      // Ctrl/⌘+Enter = 在资源管理器中显示（看图时=当前这张，网格里=选中的第 1 张）
      // v0.7.33：用户要求从 Alt+Enter 改绑 Ctrl+Enter（菜单两侧都标 Ctrl+Enter；Alt+Enter 不再触发）
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key === 'Enter') {
        const only = viewerIdx !== null ? (activeList[viewerIdx]?.id ?? null) : (selection[0] ?? null)
        if (!only) return
        e.preventDefault()
        void revealEntry(only).catch((err: unknown) =>
          notify(`打开资源管理器失败：${String((err as Error)?.message ?? err).slice(0, 120)}`),
        )
        return
      }

      // Alt+A = 取消选择（与菜单里那一项同源；只清选中，不动筛选条件、不退出专注）
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && key === 'a') {
        e.preventDefault()
        setSelection([])
        return
      }

      // 其余带修饰键的组合、输入法组字中，一律不抢
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return

      /* Space / Enter = 打开看图（v0.7.20：Space 是主推，Enter 顺带保留 —— 两个不冲突）。
         只在「有缩略图网格的视图 + 有选中」时动：筛选页/文件夹页里 Space 留给滚动与卡片。
         preventDefault 是必须的：网格是可滚容器，空格默认会向下滚一屏。
         ★ 焦点守卫要分两半：网格格子**本身就是 <button>**，点完格子焦点就落在它上面，
           这时若把 BUTTON 一律让开，Space 就永远用不上。所以"焦点在这个格子里"要放行；
           焦点在工具条/其它按钮上时才让位（那时 Space 是"按下这个按钮"）。 */
      const inGridCell = Boolean(el?.closest('.grid-cell'))
      const onForeignControl = !inGridCell && (tag === 'BUTTON' || tag === 'A')
      if (
        (e.key === ' ' || e.key === 'Enter') &&
        !onForeignControl &&
        !e.shiftKey &&
        viewerIdx === null &&
        selection.length > 0 &&
        (view === 'grid' || view === 'picks')
      ) {
        const i = activeList.findIndex((x) => x.id === selection[0])
        if (i >= 0) {
          e.preventDefault()
          openViewer(i)
          return
        }
      }

      /* F9 = 刷新视图（清掉已删的 + 重读数据）。
         为什么不是 F5：F5 在 Electron 里通常是"整页刷新"，很可能把插件自己刷掉（等于重启、状态全丢），
         而且 iframe 里的 preventDefault 拦不拦得住主进程的快捷键不由我们说了算。 */
      if (e.key === 'F9') {
        e.preventDefault()
        void refreshView()
        return
      }
      // 作用对象：查看器里就是"当前这一张"，网格里是选中集合（v0.7.4 起查看器也支持 Q/T/Delete）
      const viewerId = viewerIdx !== null ? (activeList[viewerIdx]?.id ?? null) : null
      const actTargets: string[] = viewerId ? [viewerId] : selection
      /* v0.7.41：文件夹主视图里，选中的文件夹卡片（可多选）＝ 夹内「当前筛选命中的图」全部选中
         —— 作用集合与右键菜单「打标签…（N 张）/ 加入挑选单（N 张）」完全同源（folderBuckets 的 entries），
         所以 Q / T 在文件夹页不用逐张勾图（口径：仅当前命中的图；不含被筛掉的；跨夹合并）。 */
      const folderViewRoot = view === 'folders' && folderId === null && viewerIdx === null
      const folderActTargets: string[] = folderViewRoot
        ? folderBuckets
            .filter((x) => folderSel.includes(x.id))
            .flatMap((x) => x.entries.map((en) => en.id))
        : []
      /* v0.7.45（用户确认 5 含② / 6 是）：数字键 1–9 = 直接加入/移出对应顺序的挑选单（不切当前单、不丢选中、同 Q 翻转口径） */
      if (/^[1-9]$/.test(e.key) && !e.shiftKey && (view !== 'filter' || viewerIdx !== null)) {
        const idx = Number(e.key) - 1
        const list = pickLists[idx]
        if (!list) return
        const ids = folderViewRoot ? folderActTargets : actTargets
        if (ids.length === 0) {
          notify('先选几张图（单击选中，Ctrl 加选）')
          return
        }
        e.preventDefault()
        togglePickInList(list.id, ids)
        return
      }
      /* v0.7.15：M = 对比（用户要求给右键「对比」配的键）。
         触发条件照抄右键菜单那一项：**选中 ≥2 张才可用**（菜单里 n<2 是灰的）。
         不学工具栏那个按钮"没选够就弹候选层" —— 顺手按一下键就冒出个遮罩面板，很吓人。 */
      if (key === 'm' && selection.length >= 2) {
        e.preventDefault()
        startCompare()
        return
      }
      /* v0.7.23：B = 加入看板（与右键「加入看板…（共 N 个）」同源）。
         作用对象跟 Q/T 一致，但**多认一个文件夹视图**：那里没有 selection，
         推的是"选中夹里的全部命中图"（等于右键那一项的效果）。
         ★ 为什么必须在这里接一手：菜单上的 accelerator 只是画给人看的，宿主不注册也不触发 ——
           只写菜单就会变成"写着 B、按了没反应"（v0.7.20 你已经报过一次同类问题）。 */
      if (key === 'b' && !e.shiftKey) {
        let ids: string[] = []
        if (viewerIdx !== null) {
          const only = activeList[viewerIdx]?.id
          if (only) ids = [only]
        } else if (view === 'folders') {
          ids = folderBuckets
            .filter((x) => folderSel.includes(x.id))
            .flatMap((x) => x.entries.map((en) => en.id))
          if (ids.length === 0) {
            notify('先在文件夹页选几个文件夹（单击选中，Ctrl 加选）—— B 会把这几个夹里的图一起推进去')
            return
          }
        } else {
          ids = selection
        }
        if (ids.length === 0) {
          notify('先选几张图（单击选中，Ctrl 加选），再按 B')
          return
        }
        e.preventDefault()
        openBoardPanel(ids)
        return
      }
      /* v0.7.24：J = 仅筛选此文件夹（按当前条件）/ Z = 专注此文件夹（看全部）。
         与右键菜单那两项同源（都走 toggleFocus），所以"同一项再按一次＝退出"、
         "两种模式互切"这些开关语义是白送的。
         ★ 作用对象按视图取（与 v0.7.23 的 B 同一个道理，见坑 77）：
           网格 / 挑选单 = 选中项里第一个所在的文件夹；看图 = 当前这张的文件夹；文件夹页 = 选中的那一个夹。
           文件夹页多选时**拒绝**——右键菜单里这两项在多选时本来就是灰的，键盘要和它一致。
         ★ 只认裸键：Ctrl+Z 是通用撤销、Ctrl+J / Alt+Z 也不该被抢。 */
      if ((key === 'j' || key === 'z') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        const mode: 'filter' | 'all' = key === 'z' ? 'all' : 'filter'
        let folderId = ''
        let folderName: string | undefined
        if (view === 'folders') {
          if (folderSel.length === 0) {
            notify('先在文件夹页点一个文件夹，再按 J（仅筛选）/ Z（专注）')
            return
          }
          if (folderSel.length > 1) {
            notify(`J / Z 一次只能对一个文件夹用（现在选了 ${folderSel.length} 个）—— 只选一个再按`)
            return
          }
          folderId = folderSel[0]
          folderName = folderBuckets.find((x) => x.id === folderId)?.name
        } else {
          const only = viewerIdx !== null ? (activeList[viewerIdx]?.id ?? null) : (selection[0] ?? null)
          if (!only) {
            notify('先选一张图（J / Z 作用在这张图所在的文件夹），再按 J / Z')
            return
          }
          const entry = viewerIdx !== null ? activeList[viewerIdx] : allById.get(only)
          folderId = entry?.parentId || ''
          if (!folderId) {
            notify('这张图不在任何文件夹里（库根），没法「仅筛选 / 专注此文件夹」')
            return
          }
          folderName = folders.find((f) => f.id === folderId)?.name
        }
        e.preventDefault()
        toggleFocus(mode, folderId, folderName)
        // 与菜单里那条 `clearFolderSelect()` 保持一致（进专注后视图会切到网格，文件夹选中已无意义）
        if (view === 'folders') clearFolderSelect()
        return
      }
      // Q = 加入/移出挑选单；T = 打标签（与宿主自己的 Q/T 肌肉记忆一致，但只在本窗口内生效）
      if ((key === 'q' || key === 't') && (view !== 'filter' || viewerIdx !== null)) {
        e.preventDefault()
        // v0.7.41：文件夹主视图里：选中的文件夹 = 夹内当前命中的全部图（多选合并；与 B / 右键同源）
        if (folderViewRoot) {
          if (folderActTargets.length === 0) {
            notify(
              key === 'q'
                ? '先在文件夹页选几个文件夹（单击选中，Ctrl 加选）—— Q 会把这几个夹里的命中图一起加入/移出挑选单'
                : '先在文件夹页选几个文件夹（单击选中，Ctrl 加选）—— T 会把这几个夹里的命中图一起打标签',
            )
            return
          }
          // v0.7.65：q 走 handleQKey（连按两次 = 撤销第一次 + 弹挑选单面板；单击照旧 toggle）
          if (key === 'q') handleQKey(folderActTargets)
          else openTagDialog(folderActTargets)
          return
        }
        // 空选中不在这里拦：togglePicks/openTagDialog 自己会提示"先选几张图"（别把提示吞掉）
        if (key === 'q') handleQKey(actTargets)
        else openTagDialog(actTargets)
        return
      }
      // Delete = 移入回收站（2026-12-02 v0.7.3）。菜单里那串 accelerator 只是显示，
      // 宿主不会替我们触发；真正让按键生效的是这里。确认框与菜单走同一条 trashTargets。
      // v0.7.69：新增两路作用对象（按优先级）——
      //   ① 文件夹主视图选中卡片：删这批夹里的当前命中图（与右键「移入回收站」同路 trashFolderBuckets）
      //   ② 左侧树行「当前行」（最近右键过的树行）：删该夹里当前命中的直接图
      // 图片选中 / 查看器当前张仍按老优先级（actTargets 非空时先走它）。
      if (e.key === 'Delete' || e.key === 'Del') {
        if (folderViewRoot && folderSel.length > 0) {
          e.preventDefault()
          const targets = folderBuckets.filter((x) => folderSel.includes(x.id))
          if (targets.length === 0) {
            notify('选中的文件夹里当前没有命中图')
            return
          }
          void trashFolderBuckets(targets)
          return
        }
        if (actTargets.length > 0) {
          e.preventDefault()
          // 已在回收站里的图不重复删（菜单里那一项是灰的，键盘也得保持一致）
          if (viewerIdx !== null && actTargets.every((id) => trashedIds.includes(id))) {
            notify('这张已经在回收站了（右键「刷新」可清理）')
            return
          }
          void trashAndAdvance(actTargets)
          return
        }
        const curRow = scopeRowCurRef.current
        if (curRow) {
          e.preventDefault()
          const ids = matchedEntries.filter((e) => (e.parentId || '') === curRow).map((e) => e.id)
          if (ids.length === 0) {
            notify('这个文件夹里当前没有命中图')
            return
          }
          const nm = folders.find((f) => f.id === curRow)?.name ?? curRow
          setScopeRowCur(null)
          void trashTargets(ids, {
            done: `已移入回收站：${ids.length} 张（来自 「${nm}」，文件夹本身保留；点右键「刷新」后从视图消失）`,
          })
          return
        }
      }
      /* v0.7.16：看图（viewerIdx !== null）时不接 Esc。
       * 返回键已经挪到 ` 上，Esc 在插件里就只剩"清空选中"这一件事；
       * 可是单看一张图时按 Esc（宿主那边是「还原窗口」），顺手把网格上选中的 5 张也清掉，
       * 回来一看选中没了 —— 这属于用户没要求的连带损失。看图时不碰选中。 */
      if (e.key === 'Escape' && viewerIdx === null) {
        if (selection.length > 0) setSelection([])
        // v0.7.61：文件夹主视图里 Esc 同时清掉文件夹选中（与工具条「取消选择」同一口径）
        if (folderMainView && folderSel.length > 0) clearFolderSelect()
        // v0.7.63：Esc 也取消「剪切」标记（否则会一直挂着待粘贴）
        if (cutIdsRef.current.length > 0) {
          setCutIds([])
          notify('已取消剪切')
        }
        // v0.7.69：Esc 同时清掉左侧树行「当前行」（细紫虚线框）
        if (scopeRowCurRef.current != null) setScopeRowCur(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    phase,
    view,
    // v0.7.41：文件夹主视图 Q/T 要看是否在文件夹主视图（folderId === null），要点进/退出文件夹时换闭包
    folderId,
    // v0.7.45：数字键 1–9 直达挑选单
    pickLists,
    togglePickInList,
    viewerIdx,
    selection,
    pickerOpen,
    compareOpen,
    tagTarget,
    boardTarget,
    probeOpen,
    selectAllInView,
    selectAllFolders,
    folderMainView,
    togglePicks,
    openTagDialog,
    startCompare,
    trashAndAdvance,
    // v0.7.69：Delete 也作用于文件夹卡片选中 / 左侧树行「当前行」
    trashFolderBuckets,
    trashTargets,
    matchedEntries,
    activeList,
    trashedIds,
    notify,
    // v0.7.20 新增的几条键用到的
    invertSelection,
    runTransfer,
    refreshView,
    openViewer,
    allById,
    copyAllTags,
    pasteAllTags,
    // v0.7.23：B = 加入看板（文件夹视图要用 folderBuckets/folderSel）
    openBoardPanel,
    folderBuckets,
    folderSel,
    // v0.7.24：J / Z = 仅筛选 / 专注此文件夹（要按视图取目标 + 查真夹名）
    toggleFocus,
    folders,
    clearFolderSelect,
    // v0.7.34：收起小条时全局快捷键不生效
    win.collapsed,
    // v0.7.63：Ctrl+C/X/V 与 Esc 取消剪切
    copyEntriesToClipboard,
    cutEntries,
    pasteCutAuto,
    // v0.7.64：F2 重命名文件夹
    openFolderRename,
    // v0.7.65：Q / 连按两次 Q 弹挑选单面板
    handleQKey,
    // ★ v0.7.65 补：守卫里直接读到的弹层状态也要进依赖（否则闭包里是旧值 → 面板关掉后 Q/Esc 被旧闭包挡住/漏掉）
    folderRename,
    folderRenameBusy,
    pickPanel,
  ])

  /* ══════════════ 渲染 ══════════════ */

  if (phase === 'loading') {
    return (
      <div className="center">
        <div>
          <div className="center-title">Pixcall 增强筛选</div>
          <div className="hint">{progress || '正在加载…'}</div>
        </div>
      </div>
    )
  }

  if (phase === 'error') {
    return (
      <div className="center">
        <div>
          <div className="center-title">加载失败</div>
          <pre className="err">{errorMsg}</pre>
          <button type="button" className="btn" onClick={() => void boot()}>
            重试
          </button>
        </div>
      </div>
    )
  }

  const dataActions = (
    <>
      <button
        type="button"
        className="btn-ghost"
        onClick={() => void doScan()}
        disabled={scanning}
        title="扫描工程库：约 2.4 万条，一次读入并缓存，之后各文件夹通用（不会自动触发）"
      >
        <IconRefresh size={13} />
        <span>扫描</span>
      </button>
      <button type="button" className="btn-ghost" onClick={() => setDiagOpen(true)} title="诊断：看宿主返回了什么、全屏能力、缓存状态">
        诊断
      </button>
    </>
  )

  /* 第 2 行右侧：筛选｜看图｜文件夹 三段 → 扫描 → 诊断 */
  const viewSwitch = (
    <div className="view-switch" role="group" aria-label="视图切换">
      <button
        type="button"
        className={view === 'filter' ? 'on' : ''}
        aria-pressed={view === 'filter'}
        onClick={() => switchView('filter')}
        title="筛选视图：按标签组设置筛选条件"
      >
        筛选
      </button>
      <button
        type="button"
        className={view === 'grid' ? 'on' : ''}
        aria-pressed={view === 'grid'}
        onClick={() => switchView('grid')}
        title="看图视图：全部命中结果的缩略图网格"
      >
        看图
      </button>
      <button
        type="button"
        className={view === 'folders' ? 'on' : ''}
        aria-pressed={view === 'folders'}
        onClick={() => switchView('folders')}
        title="文件夹视图：先按结果所在文件夹分组，进夹后只看该夹的命中"
      >
        文件夹
      </button>
      <button
        type="button"
        className={view === 'picks' ? 'on' : ''}
        aria-pressed={view === 'picks'}
        onClick={() => switchView('picks')}
        title="挑选单：手动挑出来的图集中看、批量打标签、推送主程序看板、导出"
      >
        挑选单
        {picks.length > 0 && <span className="vs-badge">{picks.length}</span>}
      </button>
    </div>
  )

  /* v0.7.34：收起成小条（假最小化）—— 整页换成一个 360×32 的小条（v0.7.36 由 48 压到 1 行高），
     只留 图标 + 标题 + 「展开」+ 关闭 ✕；点「展开」回收起前位置大小（含最大化态）。
     v0.7.62：整条小条都可点展开（关闭 ✕ 除外），替代 v0.7.58 那条会被系统焦点误触发的自动展开。 */
  if (win.collapsed) {
    return (
      <div className="mini-bar" role="toolbar" aria-label="Pixcall 增强筛选（已收起）">
        <button
          type="button"
          className="mini-restore"
          onClick={() => void win.expand()}
          title="点这里展开窗口（回到收起前的位置与大小）"
        >
          <span className="mini-icon" aria-hidden="true">
            <IconFilter size={14} />
          </span>
          <span className="mini-title">Pixcall 增强筛选</span>
        </button>
        <button
          type="button"
          className="mini-expand"
          onClick={() => void win.expand()}
          title="展开窗口（回到收起前的位置与大小）"
        >
          展开
        </button>
        <button
          type="button"
          className="win-btn mini-close"
          onClick={win.closeWindow}
          title="关闭面板（关闭插件窗口）"
          aria-label="关闭"
        >
          <IconWinClose />
        </button>
      </div>
    )
  }

  /* v0.7.53：单选模式下 ↑/↓ 切换文件夹的可用条件 —— 看图/对比/挑选单弹层/任何对话框（设置、打标签、看板、探针、诊断、标签整理）开着时都不抢方向键
     （看图里 ↑/↓ 是上一张/下一张，见 ImageViews；收起小条时上面已提前 return） */
  const scopeArrowNav =
    phase === 'ready' &&
    viewerIdx === null &&
    !compareOverlayOpen &&
    !tagTarget &&
    !boardTarget &&
    !probeOpen &&
    !settingsOpen &&
    !hygieneOpen &&
    !folderRename &&
    !pickPanel &&
    !diagOpen

  return (
    <div
      className={`app${scopePinned ? ' has-scope-pin' : ''}${scopePinned && scopePinSide === 'right' ? ' has-scope-pin-right' : ''}`}
      style={{ '--scope-pin-w': `${scopePinWidth}px` } as CSSProperties}
    >
      {/* ═══ 第 1 行：标题 · 总 · 范围按钮（自带数量） · 命中 · 数据 · 三窗口图标 ═══ */}
      <header className="topbar">
        <span className="topbar-title">Pixcall 增强筛选</span>

        {/* 2026-11-28：范围数量已经写在范围按钮里（scope-count），这里不再重复「范围 N」；
            只留「总」，并挪到范围按钮左侧。窄窗口（<1080px）仍随 .metric-optional 一起隐藏。 */}
        <div className="metrics-lead">
          <span className="metric metric-optional" title="本地已载入的全库条目数">
            总 <b>{fullData.length.toLocaleString()}</b>
          </span>
        </div>

        <ScopeControl
          scope={scope}
          tree={tree}
          foldersLoaded={foldersLoaded}
          hostFolder={hostFolder}
          scopeCount={scoped.length}
          recentFolders={recentFolders}
          hasFullData={fullData.length > 0}
          onToggle={toggleScope}
          onSelectAll={selectAll}
          onToggleFolder={toggleFolder}
          onSelectFolders={selectFolders}
          onReplaceFolders={replaceFolders}
          onInvertFolders={invertFolders}
          onSetExclude={setExcludeFolders}
          onRefreshFolders={() => void refreshFolders()}
          onClearRecent={clearRecent}
          pinned={scopePinned}
          pinWidth={scopePinWidth}
          pinSide={scopePinSide}
          onPinWidth={setScopePinWidth}
          folderSort={folderSort}
          onChangeFolderSort={setFolderSort}
          hitByFolder={hitByFolder}
          scopeOnlyHit={scopeOnlyHit}
          onChangeScopeOnlyHit={changeScopeOnlyHit}
          pinnedFolders={pinnedFolders}
          onTogglePinnedFolder={togglePinnedFolder}
          expandedFolders={expandedFolders}
          onSaveExpandedFolders={saveExpandedFolders}
          scopeSingle={scopeSingle}
          onChangeScopeSingle={changeScopeSingle}
          historyRows={historyRows}
          arrowNavEnabled={scopeArrowNav}
          dropTargetFolderId={dragTarget}
          onRowMenu={(ev, id, name) => void onScopeRowMenu(ev, id, name)}
          locateFolderId={locateImageFolderId}
          locateEntryId={locateTargetId}
          onRowDragStart={onScopeRowDragStart}
          currentRowId={scopeRowCur}
        />

        <div className="metrics">
          {/* v0.7.41：命中同时显示图片张数 + 命中结果分布的文件夹数（库根散图不计文件夹） */}
          <span
            className="metric metric-hit"
            title="满足当前所有组条件的图片张数 · 以及这些图片分布在多少个文件夹里（不在文件夹里的散图不计入文件夹数）"
          >
            命中 <b>{matchedIds.length.toLocaleString()}</b> 张 ·{' '}
            <b className="metric-folder-count" data-folder-count={matchedFolderCount}>
              {matchedFolderCount.toLocaleString()}
            </b>{' '}
            个文件夹
          </span>
          <span className="metric-sep" />
          <span className="metric metric-muted metric-optional" title="数据来源与更新时间">
            数据 <b>{sourceShort}</b>
          </span>
        </div>

        <div className="topbar-right">
          {/* v0.7.14：「扫描」「诊断」从第 2 行挪上来，放在设置齿轮左边 ——
              这两个是"整个库级别"的运维动作，不是日常筛选操作，和窗口/设置同属一类。 */}
          {dataActions}
          <WindowControls
            stage={win.stage}
            supported={win.supported}
            onRestore={() => void win.restore()}
            onMaximize={() => void win.maximize()}
            onCollapse={() => void win.collapse()}
            onClose={win.closeWindow}
            onSettings={() => setSettingsOpen(true)}
            settingsTitle="设置（切换方式 / 快捷键 / 标签分组）"
          />
        </div>
      </header>

      {/* ═══ 第 2 行：操作 ═══
          v0.7.14 按语义分组：竖线左边＝"显示 / 条件"这类常驻状态，竖线右边＝点一下就结束的一次性动作。 */}
      <div className="toolbar">
        {view === 'filter' ? (
          <>
            <TagPicker
              groups={groups}
              query={tagQuery}
              onQueryChange={setTagQuery}
              onApply={applyTags}
            />
            {/* v0.7.16 回滚：方案名平铺成 chip，点哪个就用哪个（用户这里有自定义的「倒数」等方案，
                收成翻面按钮后换方案要开设置面板，反而难用）。新增/编辑方案仍在设置面板。 */}
            <div
              className="sort-presets toolbar-presets"
              title="标签排序方案（点一个即切换；名称 / 数量 点一下在顺序/倒序间切换；新增/编辑在设置面板）"
            >
              {sortChips.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  className={`sort-chip${c.active ? ' on' : ''}`}
                  aria-pressed={c.active}
                  data-sort-key={c.group}
                  data-dir={c.dir}
                  onClick={() => onSortChipClick(c)}
                  title={c.title}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <span className="tb-sep" aria-hidden="true" />
            {/* v0.7.61（用户 2026-12-29）：原来「只看已启用」复选框在排序 chip 左边、「清空条件」按钮在竖线右边，
                两件事各占一块。现在合并成一个二段式按钮「清空|仅启用」，放在「数量」chip 之后、用上面的竖线隔开：
                左段＝清空所有筛选条件（含搜索框；resetAll 里就有 setTagQuery('')）；
                右段＝只看已启用开关（按下态 .on 高亮，再点取消）。 */}
            <div className="seg-pair" role="group" aria-label="清空条件 / 只看已启用" data-seg="clear-only-active">
              <button
                type="button"
                className="seg-pair-btn"
                data-clear-cond="1"
                onClick={resetAll}
                title="清空所有筛选条件（含顶部搜索框），不动已选中的图、也不动挑选单"
              >
                清空
              </button>
              <button
                type="button"
                className={`seg-pair-btn${onlyActive ? ' on' : ''}`}
                data-only-active={onlyActive ? '1' : '0'}
                aria-pressed={onlyActive}
                onClick={() => setOnlyActive((v) => !v)}
                title="只看已启用：隐藏已停用的标签组（按下＝只看已启用，再点一下取消）"
              >
                仅启用
              </button>
            </div>
            {diag && diag.unmapped > 0 && (
              <span
                className="hint"
                title="这些标签在宿主的标签组里找不到归属（组 id 对不上、静态表也没有），已放进「未归类」，仍可按标签 id 筛选；到设置里点「重新读取标签与分组」可刷新"
              >
                {diag.unmapped} 个标签未归类
              </span>
            )}
          </>
        ) : (
          <>
            {/* 2026-11-29：文件夹主视图里调的是「卡片」大小，文案跟着视图变，避免叫「缩略图」却调卡片 */}
            <span className="hint">{view === 'folders' && folderId === null ? '卡片' : '缩略图'}</span>
            {(['s', 'm', 'l'] as GridSize[]).map((g) => (
              <button
                type="button"
                key={g}
                className={gridSize === g ? 'btn-primary' : 'btn'}
                onClick={() => setGridSize(g)}
              >
                {g === 's' ? '小' : g === 'm' ? '中' : '大'}
              </button>
            ))}
            {/* v0.7.13：倒序开关（用户要求插在「小中大」右边）。开关形态：亮起＝倒序 */}
            <button
              type="button"
              className={`order-toggle ${descOrder ? 'btn-primary' : 'btn'}`}
              aria-pressed={descOrder}
              data-desc-order={descOrder ? '1' : '0'}
              onClick={() => setDescOrder((v) => !v)}
              title={
                descOrder
                  ? '现在是倒序：图片＝宿主顺序的反向；文件夹卡片＝命中少的在前。点一下回到正序（这个选择会记住）'
                  : '把当前视图整个倒过来：图片＝宿主顺序的反向；文件夹卡片＝命中少的在前。点一下开启（这个选择会记住）'
              }
            >
              ↓ 倒序
            </button>
            <span className="hint">
              {activeList.length.toLocaleString()} 张
              {view === 'folders' && folderId !== null ? '（本文件夹）' : ''}
              {view === 'picks' && pickMissing > 0 ? `（另有 ${pickMissing} 张不在当前数据里）` : ''}
            </span>
            <span className="tb-sep" aria-hidden="true" />
            {folderMainView ? (
              /* v0.7.61（用户 2026-12-29）：文件夹主视图里这批按钮改成按「文件夹卡片」生效 ——
                 与看图视图那套「全选 / 取消选择 / 加入挑选单」一一对应，作用单位 = 含命中文件的文件夹：
                 全选＝选中全部文件夹卡片；取消选择＝清空文件夹选中；加入挑选单＝把所选文件夹里的命中图一次性加入。
                 计数也换成文件夹口径（以包含文件的文件夹为准），不再用图片的 selection。 */
              <>
                {folderSel.length > 0 && (
                  <button
                    type="button"
                    className="btn-ghost"
                    data-folder-clear-sel="1"
                    onClick={clearFolderSelect}
                    title="取消选中的所有文件夹（Esc）—— 只改选中，不动挑选单"
                  >
                    取消选择（{folderSel.length} 个文件夹 · {selectedFolderFiles.length.toLocaleString()} 张）
                  </button>
                )}
                <button
                  type="button"
                  className="btn-ghost"
                  data-folder-select-all="1"
                  onClick={selectAllFolders}
                  title={`全选当前视图里的全部文件夹（Ctrl+A）—— 共 ${folderBuckets.length} 个，都是含命中文件的文件夹`}
                >
                  全选（{folderBuckets.length} 个文件夹）
                </button>
                {folderSel.length > 0 && (
                  <button
                    type="button"
                    className="btn-ghost"
                    data-folder-add-picks="1"
                    onClick={() => addPicks(selectedFolderFiles.map((e) => e.id))}
                    title={`把所选 ${folderSel.length} 个文件夹里的 ${selectedFolderFiles.length.toLocaleString()} 张图一次性加入挑选单（Q）`}
                  >
                    加入挑选单（{selectedFolderFiles.length.toLocaleString()} 张）
                  </button>
                )}
              </>
            ) : (
              <>
                {selection.length > 0 && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setSelection([])}
                    title="取消当前所有选中（Esc）—— 只改选中，不动挑选单"
                  >
                    取消选择（{selection.length}）
                  </button>
                )}
                <button type="button" className="btn-ghost" onClick={selectAllInView} title="全选当前视图（Ctrl+A）">
                  全选
                </button>
                {selection.length > 0 && view !== 'picks' && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => addPicks(selection)}
                    title="把选中的图一次性加入挑选单（Q）"
                  >
                    加入挑选单
                  </button>
                )}
              </>
            )}
          </>
        )}

        <div className="toolbar-right">
          <span className="hint" title={scopePath}>
            {progress}
          </span>
          {viewSwitch}
          {/* v0.7.14：「对比」挪到「挑选单」右边 —— 两个功能近似，挨着才找得到。
              三个视图共用一个：已选 ≥2 张直接对比（最多 4 张），没选够就先弹挑选面板。 */}
          <button
            type="button"
            className="btn compare-btn"
            disabled={activeList.length < 2}
            onClick={startCompare}
            title="对比：已选 ≥2 张直接对比（只取前 4 张）；没选够会先弹出挑选面板让你点"
          >
            对比{selection.length > 0 ? ` (${Math.min(selection.length, 4)})` : ''}
          </button>
        </div>
      </div>

      {/* ═══ 主体 ═══
          v0.7.27：外面包一层 .work，只为了在「范围面板常驻左侧」时给它一个 padding-left 让位口 ——
          主体各视图自己是 flex:1，直接加 padding 会覆盖各自的内边距，包一层最省事。 */}
      <div className="work">
      {view === 'filter' ? (
        <FilterList
          groups={groups}
          filters={filters}
          collapsed={collapsed}
          tagTokens={tagTokens}
          onlyActive={onlyActive}
          sort={activeSort}
          counts={countByTag}
          recent={recentTags}
          onToggleTag={toggleTag}
          onSetMode={setMode}
          onToggleCollapse={toggleCollapse}
        />
      ) : view === 'grid' ? (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {fullData.length === 0 ? (
            <EmptyState
              title="还没有全库数据"
              hint="点「扫描」一次（约 2.4 万条，缓存后各文件夹通用）。范围可先用 ▾ 勾选多个文件夹。"
              onScan={() => void doScan()}
              scanning={scanning}
            />
          ) : scoped.length === 0 ? (
            <EmptyState
              title="这个范围里没有文件"
              hint={`范围：${scopePath}${scope.kind === 'folders' ? (scope.includeSub ? '（含子文件夹）' : '（仅本层）') : ''} —— 换个文件夹或改成「全库」`}
              onScan={() => void doScan()}
              scanning={scanning}
            />
          ) : matchedIds.length === 0 ? (
            <EmptyState
              title="没有命中的条目"
              hint={`当前范围 ${scoped.length.toLocaleString()} 条可选 —— 减少选中的标签，或改变组内匹配模式`}
              onScan={() => void doScan()}
              scanning={scanning}
            />
          ) : (
            <ImageGrid
              /* v0.7.13：这里必须用 viewEntries（带倒序），不能用 matchedEntries ——
                 网格渲染的顺序和 activeList（双击看图按**下标**打开）必须是同一份；
                 两边不一致就会出现"点 A 打开 B"。 */
              entries={viewEntries}
              fileServer={fileServer}
              size={gridSize}
              resetKey={resetKey}
              clickMode={clickMode}
              onOpen={openViewer}
              selectedIds={selection}
              pickIds={picks}
              trashedIds={trashedIds}
              onSelect={applySelect}
              onContextMenu={onEntryContextMenu}
              /* v0.7.17：专注「看全部」时把退出钩子交给网格 —— 双击图片即退出专注；
                 不传则完全维持原来的单击/双击语义（不专注时行为一个字没变）。 */
              onFocusExit={focusMode === 'all' ? exitFocus : undefined}
              cutIds={cutIds}
              onEntryDragStart={onEntryDragStart}
              /* v0.7.69：空白处拖矩形框选图片（替换 / Ctrl 加选 / Shift 减选） */
              onBoxSelect={applyBoxSelect}
            />
          )}
        </div>
      ) : view === 'folders' ? (
        /* 文件夹视图：fullData 未载入 / 无命中时给同样的空状态，避免「空白一片」 */
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {fullData.length === 0 ? (
            <EmptyState
              title="还没有全库数据"
              hint="点「扫描」一次（约 2.4 万条，缓存后各文件夹通用）。"
              onScan={() => void doScan()}
              scanning={scanning}
            />
          ) : matchedIds.length === 0 ? (
            <EmptyState
              title="没有命中的条目"
              hint={`当前范围 ${scoped.length.toLocaleString()} 条可选 —— 减少选中的标签，或改变组内匹配模式`}
              onScan={() => void doScan()}
              scanning={scanning}
            />
          ) : (
            <FolderView
              entries={matchedEntries}
              tree={tree}
              folderRank={folderRank}
              fileServer={fileServer}
              clickMode={clickMode}
              folderId={folderId}
              onEnter={enterFolder}
              onLeave={leaveFolder}
              gridSize={gridSize}
              descOrder={descOrder}
              resetKey={resetKey}
              onOpen={openViewer}
              selectedIds={selection}
              pickIds={picks}
              trashedIds={trashedIds}
              onSelect={applySelect}
              onContextMenu={onEntryContextMenu}
              onFolderMenu={(e, b) => void onFolderContextMenu(e, b)}
              selectedFolderIds={folderSel}
              onFolderSelect={applyFolderSelect}
              onClearFolderSelect={clearFolderSelect}
              cutIds={cutIds}
              rootFolderId={rootFolderId}
              dropTargetFolderId={dragTarget}
              onEntryDragStart={onEntryDragStart}
              onFolderDragStart={onFolderDragStart}
              /* v0.7.69：框选 —— 主视图框文件夹卡片 / 进入文件夹后的网格框图片 */
              onEntryBoxSelect={applyBoxSelect}
              onFolderBoxSelect={applyFolderBoxSelect}
            />
          )}
        </div>
      ) : (
        /* v0.7.45（用户确认）：顶部按钮 = 左侧小方框勾选并排显示（可多选、记住）；点名称 = 只看这一单并设为当前单。
           下方只显示勾选的挑选单，每行最多 2 块并排（窄窗自动 1 列），每块自带自己的操作按钮。 */
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div className="pick-lists" role="group" aria-label="挑选单（勾选并排显示，点名称只看这一单）">
            {pickLists.map((l, idx) => {
              const isActive = l.id === activePickId
              const isShown = shownPickIds.includes(l.id)
              const keyHint = idx < 9 ? idx + 1 : null
              return (
                <span
                  key={l.id}
                  className={`pick-list-chip${isActive ? ' on' : ''}${isShown ? ' is-shown' : ''}`}
                  data-pick-list={l.id}
                  data-active={isActive ? '1' : '0'}
                  data-shown={isShown ? '1' : '0'}
                >
                  <input
                    type="checkbox"
                    className="pick-list-show"
                    data-pick-show={l.id}
                    checked={isShown}
                    onChange={() => toggleShownPickListCb(l.id)}
                    aria-label={`并排显示「${l.name}」`}
                    title={isShown ? `取消并排显示「${l.name}」` : `并排显示「${l.name}」`}
                  />
                  <button
                    type="button"
                    className="pick-list-switch"
                    data-pick-switch={l.id}
                    aria-pressed={isActive}
                    onClick={() => focusPickListCb(l.id)}
                    title={`只看「${l.name}」并设为当前挑选单${keyHint ? `（数字键 ${keyHint} 可直接加入/移出这个单）` : ''}（${l.ids.length} 张）`}
                  >
                    {keyHint && (
                      <span className="pick-list-key" title={`数字键 ${keyHint}：加入/移出这个单`}>
                        {keyHint}
                      </span>
                    )}
                    <span className="pick-list-name">{l.name}</span>
                    <span className="pick-list-n">{l.ids.length}</span>
                  </button>
                </span>
              )
            })}
          </div>
          {pickPanes.length === 0 ? (
            <div className="pick-parallel-empty">
              <div>
                <div style={{ fontSize: 14, marginBottom: 8 }}>没有勾选要显示的挑选单</div>
                <div className="hint">
                  点顶部挑选单按钮前的方框可勾选并排显示（可多选）；点名称只看这一单并设为当前挑选单。
                </div>
              </div>
            </div>
          ) : (
            <div className={`pick-parallel${pickPanes.length === 1 ? ' is-single' : ''}`} data-count={pickPanes.length}>
              {pickPanes.map(({ list, entries, missing }) => (
                <div
                  key={list.id}
                  className={`pick-pane${list.id === activePickId ? ' is-current' : ''}`}
                  data-pick-pane={list.id}
                  data-current={list.id === activePickId ? '1' : '0'}
                >
                  <PickList
                    name={list.name}
                    entries={entries}
                    missing={missing}
                    fileServer={fileServer}
                    clickMode={clickMode}
                    gridSize={gridSize}
                    resetKey={resetKey}
                    onOpen={(index) => openPickPaneViewer(list.id, index)}
                    selectedIds={selection}
                    onSelect={(id, mode) => {
                      if (activePickId !== list.id) changePickStore((prev) => setActivePickList(prev, list.id))
                      applySelectOn(entries.map((e) => e.id), id, mode)
                    }}
                    onContextMenu={(ev, id) => void onEntryContextMenu(ev, id, { listId: list.id, entries })}
                    onClear={() => clearPickListById(list.id)}
                    onPushBoard={() => openBoardPanel(list.ids)}
                    onTag={() => openTagDialog(list.ids)}
                    onExport={() => void runTransfer(entries)}
                    trashedIds={trashedIds}
                    cutIds={cutIds}
                    onEntryDragStart={onEntryDragStart}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      </div>

      {/* ═══ 底部状态 ═══
          v0.7.14：删掉原来那段「范围：…」—— 第 1 行的范围按钮自己带数量、悬停有完整路径，
          这里再写一遍是同一件事说两遍，还把页脚挤成三截。 */}
      <footer className="footer">
        <span>组间固定「且」，组内按各自模式</span>
        {/* v0.7.17：专注状态必须有一处常驻可见的出口。
            「看全部」会临时绕过筛选条件 —— 不写出来的话，用户会以为标签条件失效了。
            胶囊本身就是退出按钮（除了"再点菜单项"和"双击图片"之外的第三个入口）。 */}
        {focusMode && (
          <button
            type="button"
            className={`focus-pill${focusMode === 'all' ? ' focus-pill-all' : ''}`}
            onClick={() => {
              exitFocus()
              notify(focusMode === 'all' ? '已退出「专注此文件夹」，筛选条件与范围都回到进入之前' : '已退出「仅筛选此文件夹」，范围回到进入之前')
            }}
            title={
              focusMode === 'all'
                ? '专注中：只看这个文件夹的全部文件，标签条件暂不生效（条件没被删，退出即恢复）。点这里退出'
                : '仅筛选：范围锁在这个文件夹，仍按当前标签条件过滤。点这里退出'
            }
          >
            {focusMode === 'all' ? '专注' : '仅筛选'}：{focusFolderName}
            {focusMode === 'all' ? '（看全部，条件暂不生效）' : '（按当前条件）'}
            <span className="focus-pill-x" aria-hidden="true">退出 ✕</span>
          </button>
        )}
      </footer>

      {toast && (
        <div className="toast" onClick={() => setToast('')} role="status" aria-live="polite">
          {toast}
        </div>
      )}

      {diagOpen && (
        <Diagnostics
          libPath={libPath}
          fileServer={fileServer}
          invocation={invocation}
          fullSource={fullSource}
          fullAt={fullAt}
          fullCount={fullData.length}
          foldersCount={folders.length}
          scopePath={scopePath}
          onClose={() => setDiagOpen(false)}
          notify={notify}
        />
      )}

      {settingsOpen && (
        <SettingsPanel
          clickMode={clickMode}
          onChangeClickMode={changeClickMode}
          viewerInfo={viewerInfo}
          onToggleViewerInfo={(on) => {
            setViewerInfo(on)
            notify(on ? '看图时右侧显示文件信息' : '已隐藏看图右侧的文件信息')
          }}
          scopePin={scopePin}
          scopePinViews={scopePinViews}
          scopePinSide={scopePinSide}
          onChangeScopePinSide={changeScopePinSide}
          historyRows={historyRows}
          onChangeHistoryRows={changeHistoryRows}
          startView={startView}
          onChangeStartView={changeStartView}
          railPlate={railPlate}
          onChangeRailPlate={changeRailPlate}
          externalApp={externalApp}
          onChangeExternalApp={changeExternalApp}
          taskbarAutoExpand={taskbarAutoExpand}
          onChangeTaskbarAutoExpand={changeTaskbarAutoExpand}
          onToggleScopePin={(on) => {
            setScopePin(on)
            notify(
              on
                ? '范围面板改为「固定到窗口左侧」—— 再到下面勾在哪些视图里常驻'
                : '范围面板回到「点 ▾ 弹出」',
            )
          }}
          onToggleScopePinView={(v, on) => {
            toggleScopePinView(v, on)
            const name = { filter: '筛选', grid: '看图', viewer: '全屏看图', folders: '文件夹', picks: '挑选单' }[v]
            notify(on ? `「${name}」视图里常驻范围面板` : `「${name}」视图不再常驻（回到下拉）`)
          }}
          includeSub={includeSub}
          onChangeIncludeSub={changeIncludeSub}
          diag={diag}
          groupCount={groups.filter((g) => g.id !== '__unmapped__').length}
          refreshing={tagsRefreshing}
          onRefreshTags={() => {
            void refreshTagData().then((d) => {
              if (!d) {
                notify('标签读取失败：宿主没返回数据，稍后再试')
                return
              }
              notify(`标签已更新：${d.groups} 组 / ${d.tags} 个标签${d.unmapped > 0 ? `，${d.unmapped} 个仍未归类` : ''}`)
            })
          }}
          onClose={() => setSettingsOpen(false)}
          pickLists={pickLists}
          activePickListId={activePickId}
          onSetActivePickList={switchPickList}
          onRenamePickList={renamePickListCb}
          onAddPickList={addNewPickList}
          onDeletePickList={deletePickListCb}
          hygiene={hygieneInfo}
          tagSort={tagSort}
          groups={groups}
          onSetActivePreset={setActivePreset}
          onPatchSort={patchSort}
          onResetSort={resetSort}
          onSavePreset={savePreset}
          onRenamePreset={renamePreset}
          onDeletePreset={deletePreset}
          onOpenHygiene={() => {
            // 设置面板关掉再开整理，避免两个模态叠着
            setSettingsOpen(false)
            openHygiene()
          }}
          probe={probe}
          onOpenProbe={() => {
            setSettingsOpen(false)
            setProbeOpen(true)
          }}
        />
      )}

      {viewerIdx !== null && activeList.length > 0 && (
        <ImageViewer
          entries={activeList}
          fileServer={fileServer}
          index={viewerIdx}
          stage={win.stage}
          supported={win.supported}
          clickMode={clickMode}
          onIndex={setViewerIdx}
          onClose={() => {
            if (!compareOverlayOpen) setViewerIdx(null)
          }}
          onCompare={(id) => openPicker([id])}
          onMaximize={() => void win.maximize()}
          onRestore={() => void win.restore()}
          onCollapse={() => void win.collapse()}
          onCloseWindow={win.closeWindow}
          onContextMenu={(e, id) => void onViewerContextMenu(e, id)}
          trashed={activeList[viewerIdx] ? trashedIds.includes(activeList[viewerIdx].id) : false}
          infoPanel={
            viewerInfo && curViewer ? (
              /* key = 这张图的 id：换图时整块重建，输入框里的草稿不会串到下一张 */
              <ViewerInfo
                key={curViewer.id}
                entry={curViewer}
                detail={viewerDetail}
                loading={detailLoading}
                width={viewerInfoWidth}
                tagList={viewerTagList}
                folderName={viewerFolder.name}
                folderJumpable={viewerFolder.jumpable}
                resetTick={detailResetTick}
                onWidth={setViewerInfoWidth}
                onDraft={onViewerDraft}
                onCommit={commitViewerDraft}
                onCancel={cancelViewerDraft}
                onRemoveTag={(tagId) => void removeViewerTag(tagId)}
                onJumpFolder={() => jumpToViewerFolder(viewerFolder.id)}
              />
            ) : null
          }
        />
      )}

      {pickerOpen !== null && (
        <ComparePicker
          entries={matchedEntries}
          fileServer={fileServer}
          preselect={pickerOpen}
          onCancel={() => setPickerOpen(null)}
          onConfirm={confirmPicker}
        />
      )}

      {compareEntries.length >= 2 && (
        <CompareView
          entries={compareEntries}
          fileServer={fileServer}
          stage={win.stage}
          supported={win.supported}
          onRestore={() => void win.restore()}
          onMaximize={() => void win.maximize()}
          onCollapse={() => void win.collapse()}
          onCloseWindow={win.closeWindow}
          onClose={() => setCompareOpen(null)}
          nav={compareNav}
          onActivateSlot={(i) => setCompareActive(i)}
          onStep={stepCompareSlot}
          onPickCandidate={switchCompareTo}
          onCopyActiveTags={copyCompareActiveTags}
          onPasteActiveTags={pasteCompareActiveTags}
        />
      )}

      {/* ═══ v0.5.0：打标签 / 推送看板 / 能力探针 ═══ */}
      {tagTarget !== null && (
        <TagDialog
          count={tagTarget.length}
          groups={groups}
          coverage={tagCoverageOf(tagTarget)}
          busy={busy}
          hygiene={hygieneInfo}
          onOpenHygiene={openHygiene}
          sort={activeSort}
          sortChips={sortChips}
          counts={countByTag}
          recent={recentTags}
          onSortChipClick={onSortChipClick}
          onBumpRecent={bumpTag}
          onCancel={() => setTagTarget(null)}
          onApply={(plan: TagPlan) => {
            const ids = tagTarget
            setBusy(true)
            // 300 张会逐条写，显示进度，否则看起来像卡死
            setTransfer(`正在写标签 0/${ids.length}`)
            void setTags(ids, plan, null, (done, total) => setTransfer(`正在写标签 ${done}/${total}`))
              .then((r) => {
                // 降级说明只进控制台，不拿技术细节糊用户的脸（真出问题时按 F12 能捞到）
                if (r.problems.length > 0) console.warn('[打标签] 明细：', r.problems)
                const bits: string[] = []
                if (r.onIds.length > 0) bits.push(`加 ${r.onIds.length} 个`)
                if (r.offIds.length > 0) bits.push(`移除 ${r.offIds.length} 个`)
                const what = bits.length > 0 ? bits.join('、') : '无变化'
                if (r.changed === 0 && r.failed === 0) {
                  notify(`这批图的标签本来就是这样，没有改动`)
                } else {
                  const tail = r.failed > 0 ? `，其中 ${r.failed} 张没写成` : ''
                  const pTail =
                    r.problems.length > 0 ? `（${r.problems.length} 个标签没建成，已跳过，见控制台）` : ''
                  notify(`已更新 ${r.changed} 张图的标签：${what}${tail}${pTail}`)
                }
                // v0.7.38：打标签真的改动了 → 把这批图所在文件夹（整条路径）记进最近操作印象
                if (r.changed > 0) {
                  markFoldersFromEntryIds(ids)
                  // v0.7.40：应用成功后，把这次真正加上的标签（含新建成功的）按面板里「加入」的先后补记「最近使用」
                  // —— 最后加入的排最前；只移除的（不在 adds/names 里）不记；写库失败不记。
                  const order =
                    plan.bumpOrder ??
                    plan.onTagIds.map((id) => ({ type: 'id' as const, id: String(id) }))
                  for (const ref of order) {
                    const tid =
                      ref.type === 'id'
                        ? plan.onTagIds.includes(ref.id)
                          ? ref.id
                          : ''
                        : plan.names.includes(ref.name)
                          ? (r.nameIds.get(ref.name) ?? '')
                          : ''
                    if (tid) bumpTag(tid)
                  }
                }
                setTagTarget(null)
                // 本地按写成功的真值补齐 tagIds（不用重扫就能按新标签筛到）
                if (r.finalTagIds.size > 0) {
                  setFullData((prev) =>
                    prev.map((e) => {
                      const next = r.finalTagIds.get(e.id)
                      return next ? { ...e, tagIds: next } : e
                    }),
                  )
                  // 单图右栏如果正看着这批图里的一张，也跟着变（"与右侧信息栏同步"就是要这一下）
                  setViewerDetail((prev) =>
                    prev && r.finalTagIds.has(prev.id) ? { ...prev, tagIds: r.finalTagIds.get(prev.id) ?? [] } : prev,
                  )
                }
                void refreshTagData()
              })
              .catch((e) => notify(`打标签失败：${String((e as Error)?.message ?? e).slice(0, 160)}`))
              .finally(() => {
                setBusy(false)
                setTransfer('')
              })
          }}
        />
      )}

      {/* 标签整理：入口在「打标签面板顶部提示条」和「设置 → 标签整理」两处 */}
      {hygieneOpen && (
        <TagHygieneDialog
          actions={hygienePlan}
          countsKnown={fullData.length > 0}
          busy={busy}
          progress={hygieneProgress}
          result={hygieneResult}
          onRun={(picked) => void runHygiene(picked)}
          onCancel={closeHygiene}
        />
      )}

      {boardTarget !== null && (
        <BoardDialog
          mode={boardTarget.mode}
          count={boardTarget.ids.length}
          boards={boardList}
          loading={boardLoading}
          query={boardQuery}
          recent={recentBoardRows}
          busy={busy}
          defaultName={`挑选单 ${new Date().toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}`}
          onQuery={setBoardQuery}
          onModeChange={(m) => setBoardTarget((t) => (t ? { ...t, mode: m } : t))}
          onCancel={() => {
            setBoardTarget(null)
            setBoardQuery('')
          }}
          onPick={(boardId) => {
            const ids = boardTarget.ids
            const name =
              boardList.find((b) => b.id === boardId)?.name ??
              allBoards.find((b) => b.id === boardId)?.name ??
              boardId
            setBusy(true)
            void addEntriesToBoard(boardId, ids)
              .then(async (n) => {
                notify(`已加入看板「${name}」：${n} 张`)
                // v0.7.38：加入看板成功 → 记最近操作印象
                if (n > 0) markFoldersFromEntryIds(ids)
                setBoardTarget(null)
                setBoardQuery('')
                // 记一笔「最近用过」—— 左栏那一列就靠它（SDK 没有 lastUsedAt 字段）
                await bumpRecentBoard(boardId).then(setRecentBoards).catch(() => {})
                void listBoards().then((rows) => {
                  setAllBoards(rows)
                }).catch(() => {})
              })
              .catch((e) => notify(`加入看板失败：${String((e as Error)?.message ?? e).slice(0, 160)}`))
              .finally(() => setBusy(false))
          }}
          onNew={(name) => {
            const ids = boardTarget.ids
            setBusy(true)
            void createBoard(name, '1')
              .then(async (boardId) => {
                const n = await addEntriesToBoard(boardId, ids)
                notify(`已新建看板「${name}」（库根下）并加入 ${n} 张`)
                if (n > 0) markFoldersFromEntryIds(ids)
                setBoardTarget(null)
                setBoardQuery('')
                await bumpRecentBoard(boardId).then(setRecentBoards).catch(() => {})
                void listBoards().then((rows) => {
                  setAllBoards(rows)
                }).catch(() => {})
              })
              .catch((e) => notify(`建看板失败：${String((e as Error)?.message ?? e).slice(0, 160)}`))
              .finally(() => setBusy(false))
          }}
        />
      )}

      {/* v0.7.65：连按两次 Q 弹出的挑选单面板（与看板面板同形态） */}
      {pickPanel !== null && (
        <PickPanelDialog
          count={pickPanel.ids.length}
          rows={pickPanelRows}
          recent={pickPanelRecent}
          query={pickQuery}
          busy={busy}
          mode={pickPanel.mode}
          defaultName={nextPickListName(pickLists)}
          canCreate={pickLists.length < MAX_PICK_LISTS}
          onQuery={setPickQuery}
          onModeChange={(m) => setPickPanel((t) => (t ? { ...t, mode: m } : t))}
          onCancel={() => {
            setPickPanel(null)
            setPickQuery('')
          }}
          onPick={onPickPanelPick}
          onNew={onPickPanelNew}
        />
      )}

      {probeOpen && (
        <CapProbe
          results={probe}
          running={probeRunning}
          writeRunning={probeWriteRunning}
          sampleLabel={probeSample ? `${probeSample.name}（${probeSample.id}）` : '还没有样图，先扫描'}
          onRun={() => void doProbe(false)}
          onRunWrite={() => void doProbe(true)}
          onClose={() => setProbeOpen(false)}
        />
      )}

      {/* v0.7.64：重命名文件夹（卡片右键 / 左侧树行右键 / F2） */}
      {folderRename !== null && (
        <FolderRenameDialog
          currentName={folderRename.name}
          siblings={folderRenameSiblings}
          busy={folderRenameBusy}
          error={folderRenameErr}
          onSubmit={(nm) => void submitFolderRename(nm)}
          onCancel={() => {
            if (folderRenameBusy) return
            setFolderRename(null)
            setFolderRenameErr('')
          }}
        />
      )}

      {transfer && (
        <div className="transfer" role="status">
          <span className="transfer-dot" />
          {transfer}
        </div>
      )}

      {/* v0.7.67：文件夹拖拽提示（松开后的动作与目标 / 不能移的原因） */}
      {folderDragIds && (
        <div
          className={`drag-hint${dragBlock ? ' is-block' : dragTarget ? ' is-move' : ''}`}
          data-drag-hint={dragBlock ? 'block' : dragTarget ? 'move' : 'none'}
          data-drag-kind="folder"
        >
          {dragBlock
            ? dragBlock
            : dragTarget
              ? folderDragIds.length === 1
                ? `松开：移动文件夹「${folderDisplayName(folderDragIds[0])}」→ 「${folderDisplayName(dragTarget)}」`
                : `松开：移动 ${folderDragIds.length} 个文件夹 → 「${folderDisplayName(dragTarget)}」`
              : folderDragIds.length === 1
                ? `拖动文件夹「${folderDisplayName(folderDragIds[0])}」：拖到左侧文件夹行 / 文件夹卡片 / 空白处（库根）`
                : `拖动 ${folderDragIds.length} 个文件夹：拖到左侧文件夹行 / 文件夹卡片 / 空白处（库根）`}
        </div>
      )}
      {/* v0.7.63：拖拽提示（松开后的动作与目标）/ 剪切待粘贴提示 */}
      {dragIds && (
        <div
          className={`drag-hint${dragCopy ? ' is-copy' : dragTarget ? ' is-move' : ''}`}
          data-drag-hint={dragCopy ? 'copy' : dragTarget ? 'move' : 'none'}
        >
          {dragCopy
            ? `松开：把 ${dragIds.length} 个文件复制到系统剪贴板`
            : dragTarget
              ? `松开：移动 ${dragIds.length} 张 → 「${folderDisplayName(dragTarget)}」`
              : `拖动 ${dragIds.length} 张：拖到文件夹卡片 / 左侧文件夹行 / 空白处（库根）`}
        </div>
      )}
      {cutIds.length > 0 && !dragIds && (
        <div className="cut-hint" data-cut-hint={cutIds.length}>
          已剪切 {cutIds.length} 张 —— 到目标文件夹按 Ctrl+V 粘贴移动（Esc 取消）
        </div>
      )}
    </div>
  )
}

/* ══════════════ 小组件 ══════════════ */

function EmptyState({
  title,
  hint,
  onScan,
  scanning,
}: {
  title: string
  hint: string
  onScan: () => void
  scanning: boolean
}) {
  return (
    <div className="empty">
      <div>
        <div style={{ fontSize: 14, marginBottom: 8 }}>{title}</div>
        <div className="hint" style={{ maxWidth: 460, lineHeight: 1.6 }}>
          {hint}
        </div>
        <div className="empty-actions">
          <button type="button" className="btn-primary" onClick={onScan} disabled={scanning}>
            {scanning ? '扫描中…' : '扫描'}
          </button>
        </div>
      </div>
    </div>
  )
}

/* ══════════════ 数据小工具 ══════════════ */

function scopeIdsPath(tree: ReturnType<typeof buildFolderTree>, ids: string[]): string {
  const names = ids
    .map((id) => tree.byId.get(id)?.name ?? id)
    .filter(Boolean)
  return names.length > 4 ? `${names.slice(0, 4).join(' / ')} 等 ${names.length} 个` : names.join(' / ')
}

async function loadSavedFilter(): Promise<GroupFilter[] | null> {
  try {
    const raw = await pixcall.storage.get(SAVED_FILTER_KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as unknown
    if (!Array.isArray(v)) return null
    const MODES: MatchMode[] = ['any', 'all', 'exclude']
    return v
      .filter(
        (x): x is GroupFilter =>
          Boolean(x) &&
          typeof x === 'object' &&
          typeof (x as GroupFilter).groupId === 'string' &&
          Array.isArray((x as GroupFilter).tagIds),
      )
      .map((f) => ({ groupId: f.groupId, tagIds: f.tagIds.map(String), mode: MODES.includes(f.mode) ? f.mode : 'any' }))
  } catch {
    return null
  }
}

async function writeSavedFilter(active: GroupFilter[]): Promise<void> {
  await pixcall.storage.set(SAVED_FILTER_KEY, JSON.stringify(active))
}

async function readSavedScope(): Promise<SavedScope | null> {
  try {
    const raw = await pixcall.storage.get(SAVED_SCOPE_KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as SavedScope
    if (v && (v.kind === 'all' || v.kind === 'folders')) return v
    return null
  } catch {
    return null
  }
}

/**
 * v0.7.39：读多挑选单。新键 `picklists` 有 → 规范化；
 * 没有 → 把旧版单挑选单（`picklist`）迁成第一个「挑选单」并写回新键（旧数据不丢）。
 */
async function loadPickStore(): Promise<PickStore> {
  try {
    const raw = await pixcall.storage.get(PICKLISTS_KEY)
    if (raw) {
      return normalizePickStore(JSON.parse(raw) as unknown)
    }
  } catch {
    return defaultPickStore()
  }
  try {
    const legacy = await readPicks()
    const migrated = migratePickStore(legacy)
    await pixcall.storage.set(PICKLISTS_KEY, JSON.stringify(migrated)).catch(() => {})
    return migrated
  } catch {
    return defaultPickStore()
  }
}

/** 旧版单一挑选单（仅迁移时读） */
async function readPicks(): Promise<string[]> {
  try {
    const raw = await pixcall.storage.get(PICKS_KEY)
    if (!raw) return []
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}

async function readRecentFolders(): Promise<string[]> {
  try {
    const raw = await pixcall.storage.get(RECENT_FOLDERS_KEY)
    if (!raw) return []
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? v.map(String).slice(0, RECENT_FOLDERS_LIMIT) : []
  } catch {
    return []
  }
}

async function writeRecentFolders(ids: string[]): Promise<void> {
  await pixcall.storage.set(RECENT_FOLDERS_KEY, JSON.stringify(ids))
}

async function readImpressionFolders(): Promise<string[]> {
  try {
    const raw = await pixcall.storage.get(IMPRESSION_FOLDERS_KEY)
    if (!raw) return []
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? v.map(String).slice(0, IMPRESSION_FOLDERS_LIMIT) : []
  } catch {
    return []
  }
}

async function writeImpressionFolders(ids: string[]): Promise<void> {
  await pixcall.storage.set(IMPRESSION_FOLDERS_KEY, JSON.stringify(ids))
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}
