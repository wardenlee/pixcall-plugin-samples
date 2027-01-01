/*
 * 插件设置（2026-11-27 v0.4.0；2026-12-03 v0.7.7 扩标签排序）
 *
 * 两项：
 *   clickMode = 'double'（默认）| 'single'
 *     双击切换：缩略图/文件夹卡片双击才进，单图里双击图片才回（单击不误触）
 *     单击切换：上面三处都改成单击
 *   tagSort  = 标签排序方案（规则 + 手动顺序 + 最多 4 套命名方案），见 lib/tagSort.ts
 *   viewerInfo = 单图查看器右侧「文件信息」面板开关（v0.7.8，默认开）
 *   viewerInfoWidth = 那个面板的宽度（拖动后记住）
 *   descOrder = 图片/文件夹卡片的「倒序」开关（v0.7.13，默认关）
 *     开＝把当前视图的顺序整个倒过来：图片＝宿主顺序反向；文件夹卡片＝命中数少的在前。
 *     用户 2026-12-03 定：一个开关管当前视图，挑选单也跟随，且要记住。
 *   scopePin / scopePinViews / scopePinWidth = 范围面板「固定到窗口左侧」（v0.7.27，默认关）
 *     总开关 + 五个视图分别勾（筛选 / 看图 / 全屏看图 / 文件夹 / 挑选单）+ 常驻宽度（拖动后记住）。
 *     v0.7.28 起「看图」与「全屏看图」分开（原来是 grid 一项管两层）。
 * 存在宿主 storage 里（跟 saved-scope 同一套），关掉窗口再开还记得。
 *
 * ★ 写入策略（v0.7.7 改）：**整份写，调用点只有一个**（App 里那个统一 effect）。
 *   上一版是「按字段合并」——读旧值、合新值、写回。看着更宽松，但两个字段分别由
 *   两个 effect 触发时会出现竞争：A 读到旧值、B 也读到旧值，后写的把先写的那个字段抹掉。
 *   现在改成：state 里两个字段一起变 → 一个 effect → 一次全量写。想加新字段也照这条路走。
 */

import pixcall from 'pixcall'
import { defaultTagSort, normalizeTagSort, type TagSortState } from './tagSort'
import { DEFAULT_FOLDER_SORT, normalizeFolderSort, type FolderSort } from './folders'

export type ClickMode = 'double' | 'single'

/**
 * v0.7.27：范围面板「固定到左侧」按视图分别开关。
 * v0.7.28：**把「全屏看图」从「看图」里拆出来**（用户要求"网格看图和全屏看图分开"）。
 *
 * 五个键：
 *   filter / grid / folders / picks —— 就是 View，四个视图各一项；
 *   viewer —— 点开一张图后那个盖住整窗的层（它不是一个 View，是叠加在网格/文件夹上的状态）。
 *
 * ★ v0.7.28 拆分的迁移：老数据里只有 grid，而它当时同时管两层 ——
 *   按用户 2026-12-14 的定：「**仅看图继承原有**」→ 老勾留给 `grid`，
 *   `viewer` 缺省即**未勾**（不继承）。两个勾此后各管各的形态。
 */
export interface ScopePinViews {
  filter: boolean
  /** 缩略图网格那一页 */
  grid: boolean
  /** 全屏看图（点开一张图之后的层）；v0.7.28 起独立于 grid */
  viewer: boolean
  folders: boolean
  picks: boolean
}

export interface Settings {
  /** 缩略图/单图/文件夹卡片 的切换方式 */
  clickMode: ClickMode
  /** 标签排序（筛选页与打标签面板共用同一份） */
  tagSort: TagSortState
  /** 单图看图时，右侧是否显示「文件信息」面板（v0.7.8） */
  viewerInfo: boolean
  /** 右侧面板宽度（px，240–640）；拖动后记住，下次打开还是这个宽度 */
  viewerInfoWidth: number
  /** 倒序开关（v0.7.13）：图片/挑选单/文件夹卡片整体倒过来显示 */
  descOrder: boolean
  /** v0.7.27：范围面板固定到窗口左侧（总开关，默认关＝保持原来的下拉） */
  scopePin: boolean
  /** v0.7.27：哪些视图里常驻（默认四个全关，跟着总开关一起生效） */
  scopePinViews: ScopePinViews
  /** v0.7.27：常驻时的宽度（px，280–640）；拖右边缘后记住 */
  scopePinWidth: number
  /** v0.7.35：范围面板文件夹排序（同一层兄弟的先后 + 方向；默认主程序顺序） */
  folderSort: FolderSort
  /** v0.7.47：含子文件夹（勾文件夹时把它的整棵子树一起选入范围）；从范围面板挪进设置，**默认开** */
  includeSub: boolean
  /** v0.7.49：范围面板「只看有命中」开关（隐藏当前筛选下命中为 0 的文件夹）；默认关、记住 */
  scopeOnlyHit: boolean
  /** v0.7.49：范围面板收藏/置顶的文件夹 id（列表最上方单独一块，原位置保留）；最多 50 个 */
  scopePinnedFolders: string[]
  /** v0.7.49：范围面板手动展开过的文件夹 id（关面板/重启后仍记得展开）；最多 200 个 */
  scopeExpandedFolders: string[]
  /** v0.7.52：范围面板「单选」开关（点文件夹只选它一个，再点取消）；默认关、记住 */
  scopeSingle: boolean
  /** v0.7.52：历史记录展开时显示几行（折叠固定 2 行）；2–30，默认 10 */
  historyRows: number
  /** v0.7.52：常驻面板固定在哪一侧（左 / 右）；默认左（老行为） */
  scopePinSide: 'left' | 'right'
  /** v0.7.54：启动时右侧主视图默认打开哪个视图（筛选 / 看图 / 文件夹 / 挑选单）；默认筛选 */
  startView: StartView
  /**
   * v0.7.61：右键「用外部程序打开」使用的外部程序绝对路径（默认 FastStone Image Viewer）。
   * 留空 = 用系统默认程序打开。改这里即可换软件（设置面板里留了输入框与「恢复默认」）。
   */
  externalApp: string
  /**
   * v0.7.62：是否允许「收起小条后一拿到窗口 focus 就自动展开」（v0.7.58 的实验行为）。
   * 默认关 —— 插件是独立顶层窗口（modal:false、无 parent），Windows 在主程序最小化、
   * 切窗或后台激活时都会把 focus 递给小条，导致无人操作就自动弹回最大化。
   * 需要时可在设置里显式开启；平时点小条任意处一步还原即可。
   */
  taskbarAutoExpand: boolean
  /**
   * v0.7.76：图片网格右侧悬浮刻度导航的「胶囊底板」不透明度档位（0 = 不显示底板，只留圆点）。
   * 四档 0 / 40 / 60 / 80，默认 80（在任意图片背景上都能看清刻度）。
   */
  railPlate: RailPlate
}

/** v0.7.61：外部程序默认路径（用户 2026-12-29 指定：FastStone Image Viewer） */
export const DEFAULT_EXTERNAL_APP = 'E:\\Program Files (x86)\\FastStone Image Viewer\\FSViewer.exe'

/** v0.7.54：启动时默认视图（右侧主视图） */
export type StartView = 'filter' | 'grid' | 'folders' | 'picks'
export const START_VIEW_OPTIONS: { key: StartView; label: string }[] = [
  { key: 'filter', label: '筛选' },
  { key: 'grid', label: '看图' },
  { key: 'folders', label: '文件夹' },
  { key: 'picks', label: '挑选单' },
]

/** v0.7.76：右侧刻度导航「白色胶囊底板」透明度档位（百分比；0 = 不显示底板，只留深浅紫圆点） */
export type RailPlate = 0 | 40 | 60 | 80
export const RAIL_PLATE_OPTIONS: { value: RailPlate; label: string }[] = [
  { value: 0, label: '不显示' },
  { value: 40, label: '淡 40%' },
  { value: 60, label: '中 60%' },
  { value: 80, label: '明显 80%' },
]
export const DEFAULT_RAIL_PLATE: RailPlate = 80

/** v0.7.52：历史区行数范围（折叠固定 2 行） */
export const HISTORY_ROWS_MIN = 2
export const HISTORY_ROWS_MAX = 30
export const DEFAULT_HISTORY_ROWS = 10

export const DEFAULT_VIEWER_INFO_WIDTH = 300
/** v0.7.27：常驻宽度默认 360 —— 比下拉的 442 窄，因为它是长期占位；面板是单列布局，360 够用 */
export const DEFAULT_SCOPE_PIN_WIDTH = 360
export const DEFAULT_SETTINGS: Settings = {
  clickMode: 'double',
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
  scopePinnedFolders: [],
  scopeExpandedFolders: [],
  scopeSingle: false,
  historyRows: DEFAULT_HISTORY_ROWS,
  scopePinSide: 'left',
  startView: 'filter',
  externalApp: DEFAULT_EXTERNAL_APP,
  taskbarAutoExpand: false,
  railPlate: DEFAULT_RAIL_PLATE,
}

const SETTINGS_KEY = 'settings'

function fresh(): Settings {
  return {
    clickMode: 'double',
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
    scopePinnedFolders: [],
    scopeExpandedFolders: [],
    scopeSingle: false,
    historyRows: DEFAULT_HISTORY_ROWS,
    scopePinSide: 'left',
    startView: 'filter',
    externalApp: DEFAULT_EXTERNAL_APP,
    taskbarAutoExpand: false,
    railPlate: DEFAULT_RAIL_PLATE,
  }
}

/** 宽度兜底：storage 里可能是脏值（0 / NaN / 99999），夹到能用的区间 */
function clampWidth(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_VIEWER_INFO_WIDTH
  return Math.round(Math.max(240, Math.min(640, n)))
}

/** v0.7.27：常驻宽度单独夹 —— 下限 280 比 240 高，再窄文件夹名就只剩几个字了 */
function clampPinWidth(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_SCOPE_PIN_WIDTH
  return Math.round(Math.max(280, Math.min(640, n)))
}

/** v0.7.49：字符串数组字段兜底（只留非空字符串、去重、截断上限） */
function stringList(v: unknown, max: number): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const x of v) {
    if (typeof x !== 'string' || !x || seen.has(x)) continue
    seen.add(x)
    out.push(x)
    if (out.length >= max) break
  }
  return out
}

/** v0.7.52：历史区展开行数兜底（2–30；非数字/越界夹回区间，缺省 10） */
function clampHistoryRows(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return DEFAULT_HISTORY_ROWS
  return Math.round(Math.max(HISTORY_ROWS_MIN, Math.min(HISTORY_ROWS_MAX, n)))
}

/** v0.7.27：只认明确写了 true 的项 —— 老版本存的对象里没有这个字段，必须按"关"处理 */
function normalizePinViews(v: unknown): ScopePinViews {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const grid = o.grid === true
  return {
    filter: o.filter === true,
    grid,
    /* ★ v0.7.28 迁移（用户 2026-12-14 定：「仅看图继承原有，2 个勾对应不同的视图」）：
       老数据里没有 viewer 这个键 → 按**未勾**处理，也就是"老的那一下只留给「看图（网格）」"。
       两个勾各管各的形态，全屏不继承网格的值。 */
    viewer: o.viewer === true,
    folders: o.folders === true,
    picks: o.picks === true,
  }
}

/** v0.7.76：底板透明度兜底到四档之一；不认识的脏值 → 默认 80 */
function normalizeRailPlate(v: unknown): RailPlate {
  const n = Number(v)
  return n === 0 || n === 40 || n === 60 || n === 80 ? (n as RailPlate) : DEFAULT_RAIL_PLATE
}

export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await pixcall.storage.get(SETTINGS_KEY)
    if (!raw) return fresh()
    const v = JSON.parse(raw) as unknown
    if (!v || typeof v !== 'object') return fresh()
    const o = v as Record<string, unknown>
    return {
      clickMode: o.clickMode === 'single' ? 'single' : 'double',
      tagSort: normalizeTagSort(o.tagSort),
      // 只有明确写了 false 才关 —— 老版本存的对象里没有这个字段，必须按"开"处理
      viewerInfo: o.viewerInfo !== false,
      viewerInfoWidth: clampWidth(o.viewerInfoWidth),
      // 只有明确写了 true 才倒序 —— 老版本存的对象里没有这个字段，必须按"正序"处理
      descOrder: o.descOrder === true,
      // v0.7.27：默认关（不突然改变老用户的界面）
      scopePin: o.scopePin === true,
      scopePinViews: normalizePinViews(o.scopePinViews),
      scopePinWidth: clampPinWidth(o.scopePinWidth),
      // v0.7.35：老数据没有这个字段 → 默认「主程序顺序」（与 v0.7.34 以前的名称升序不同，按用户定的默认走）
      folderSort: normalizeFolderSort(o.folderSort),
      // v0.7.47：含子文件夹从范围面板挪进设置 —— 默认开（只有明确写了 false 才关）
      includeSub: o.includeSub !== false,
      // v0.7.49：范围面板的三个记忆项（老数据没有 → 默认关 / 空清单）
      scopeOnlyHit: o.scopeOnlyHit === true,
      scopePinnedFolders: stringList(o.scopePinnedFolders, 50),
      scopeExpandedFolders: stringList(o.scopeExpandedFolders, 200),
      // v0.7.52：单选（默认关）/ 历史展开行数（2–30，默认 10）/ 常驻位置（默认左）
      scopeSingle: o.scopeSingle === true,
      historyRows: clampHistoryRows(o.historyRows),
      scopePinSide: o.scopePinSide === 'right' ? 'right' : 'left',
      // v0.7.54：启动时默认视图（老数据没有 → 默认「筛选」）
      startView:
        o.startView === 'grid' || o.startView === 'folders' || o.startView === 'picks'
          ? o.startView
          : 'filter',
      // v0.7.61：外部程序路径（老数据没有这个字段 → 默认 FastStone；空串是合法值 = 用系统默认程序，要保留）
      externalApp: typeof o.externalApp === 'string' ? o.externalApp : DEFAULT_EXTERNAL_APP,
      // v0.7.62：老存档没有这个字段 → 默认关，避免升上来就自动弹窗
      taskbarAutoExpand: o.taskbarAutoExpand === true,
      // v0.7.76：刻度导航底板透明度档位（老存档没有 → 默认 80）
      railPlate: normalizeRailPlate(o.railPlate),
    }
  } catch {
    return fresh()
  }
}

export async function saveSettings(s: Settings): Promise<void> {
  await pixcall.storage.set(SETTINGS_KEY, JSON.stringify(s))
}
