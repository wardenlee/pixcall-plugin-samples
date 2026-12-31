/*
 * 右键菜单（2026-11-27 v0.5.0 新增）
 *
 * 机制（读 SDK 源码确认，2026-11-27）：
 *   menu.open({menu}) 由宿主弹出原生菜单；用户点中某一项后宿主回传 {command, payload}，
 *   SDK 内部立刻用 command 去 commands.execute 里找处理器 —— 而 commands.register 填的
 *   就是那张表。所以菜单项必须带 command，处理器必须先注册。
 *   open() 的 promise 是在处理器跑完之后才 resolve 的，因此「点了哪一项」可以用一个
 *   模块级变量接住，不需要额外的 Promise 编排。
 *
 * 菜单项不带坐标：SDK 的 open() 会把 event/target 丢掉，宿主用当前鼠标位置弹菜单，
 * 对我们的场景（真右键触发）刚好够用。
 */

import pixcall from 'pixcall'

export interface MenuSpec {
  id: string
  label?: string
  accelerator?: string
  enabled?: boolean
  /** 勾选态（v0.7.6）—— 宿主原生菜单会在左侧打勾，用来表达「专注中」这种开关状态 */
  checked?: boolean
  type?: 'normal' | 'separator' | 'checkbox'
  submenu?: MenuSpec[]
}

/**
 * 每一项用**各自的命令名**（而不是「同一个命令 + payload 区分」）。
 * 原因：不确定真机宿主会不会把 payload 原样回传；命令名是宿主的既有契约，
 * 就算 payload 丢了，点中哪一项仍然能还原出来。
 * payload 照样带上，作为第二重保险（命令名被改写时还有机会救回来）。
 */
const COMMAND_PREFIX = 'pixcall-filter.menu#'
const commandOf = (id: string) => COMMAND_PREFIX + id

const registeredIds = new Set<string>()
let lastPick: string | null = null

function ensureRegistered(ids: string[]): void {
  const missing = ids.filter((id) => !registeredIds.has(id))
  if (missing.length === 0) return
  const map: Record<string, (payload?: unknown) => void> = {}
  for (const id of missing) {
    registeredIds.add(id)
    map[commandOf(id)] = () => {
      lastPick = id
    }
  }
  pixcall.commands.register(map)
}

/** 摊平出所有叶子项 id（子菜单也要注册） */
function collectIds(items: MenuSpec[]): string[] {
  const out: string[] = []
  for (const it of items) {
    if (it.type === 'separator') continue
    if (it.submenu) out.push(...collectIds(it.submenu))
    else if (it.id) out.push(it.id)
  }
  return out
}

interface HostMenuItem {
  type?: 'normal' | 'separator' | 'submenu' | 'checkbox' | 'radio'
  label?: string
  accelerator?: string
  enabled?: boolean
  checked?: boolean
  command?: string
  payload?: unknown
  submenu?: HostMenuItem[]
}

function toHost(items: MenuSpec[]): HostMenuItem[] {
  const out: HostMenuItem[] = []
  for (const it of items) {
    if (it.type === 'separator') {
      // 连续分隔符只留一个，末尾分隔符丢掉
      if (out.length === 0 || out[out.length - 1].type === 'separator') continue
      out.push({ type: 'separator' })
      continue
    }
    if (it.submenu) {
      out.push({
        type: 'submenu',
        label: it.label,
        enabled: it.enabled !== false,
        submenu: toHost(it.submenu),
      })
      continue
    }
    out.push({
      // v0.7.6：带 checked 的项必须是 checkbox 类型，否则宿主只画个普通项、勾不显示
      type: it.checked === undefined && it.type !== 'checkbox' ? 'normal' : 'checkbox',
      label: it.label,
      accelerator: it.accelerator,
      enabled: it.enabled !== false,
      // 以前这里只搬白名单字段，checked 被悄悄丢掉 —— 勾选态看上去"写了但没生效"就是这个原因
      ...(it.checked === undefined ? null : { checked: it.checked }),
      command: commandOf(it.id),
      payload: { id: it.id },
    })
  }
  while (out.length > 0 && out[out.length - 1].type === 'separator') out.pop()
  return out
}

/** 弹菜单，返回被点中项 id；没点/关掉返回 null */
export async function showMenu(items: MenuSpec[]): Promise<string | null> {
  const menu = toHost(items)
  if (menu.length === 0) return null
  ensureRegistered(collectIds(items))
  lastPick = null
  try {
    await pixcall.menu.open({ menu })
  } catch {
    return null
  }
  return lastPick
}

/* ══════════════ 菜单内容（顺序 = 用户 2026-11-27 拍板：最常用在顶部） ══════════════ */

/**
 * v0.7.45（用户确认：右键菜单直接列出各挑选单）：
 * 每条挑选单在本次作用对象上的状态 —— allIn 全在→点它移出；someIn 部分在→补齐加入；否则→加入。
 */
export interface PickTargetInfo {
  id: string
  name: string
  count: number
  allIn: boolean
  someIn: boolean
  /** 数字快捷键（1–9，仅前 9 个单） */
  key?: number | null
}

/** 多挑选单时的右键子菜单项（单挑选单仍走原来的直加项，老习惯不变） */
function pickSubmenu(targets: PickTargetInfo[]): MenuSpec[] {
  return targets.map((t) => {
    const k = t.key != null ? `${t.key}. ` : ''
    const mark = t.allIn ? '✓' : t.someIn ? '◐' : '○'
    const act = t.allIn ? '移出' : t.someIn ? '补齐加入' : '加入'
    return {
      id: `pick.list:${t.id}`,
      label: `${k}${mark} ${t.name}（${t.count} 张）— ${act}`,
    }
  })
}

export interface EntryMenuCtx {
  /** 当前右键点中的条目 */
  entryName: string
  /** 实际会被操作的张数（已选中的一批） */
  count: number
  /** 右键点中的这张是否已在挑选单里 */
  inPick: boolean
  /** 这一批是否「全都在」挑选单里（决定 Q/菜单是加入还是移出） */
  allInPick: boolean
  /** 挑选单现有张数 */
  pickCount: number
  /** v0.7.45：全部挑选单（>1 个时右键变成子菜单逐单加入/移出；只有 1 个保持原来的直加项） */
  pickTargets?: PickTargetInfo[]
  /** 能否「仅筛选 / 专注此文件夹」（在文件夹里 / 有 parentId） */
  canScopeFolder: boolean
  /**
   * 当前范围是否正好卡在这个夹，以及是哪种「专注」（v0.7.6 新增，v0.7.17 分两种）。
   *   'filter' = 仅筛选：范围收到这个夹，**筛选条件照旧**
   *   'all'    = 专注：范围收到这个夹，**筛选条件暂时不用**（看这个夹的全部）
   *   null     = 没在专注
   * 用同一个字段既表达"是不是在这个夹"又表达"哪种模式"，勾选态才不会两个一起亮。
   */
  focusMode: 'filter' | 'all' | null
  /**
   * 看板列表（v0.7.22：**菜单里不再逐条列**，只用它算出「共 N 个」写进菜单项）。
   * 具体选哪个由命令面板负责（搜索 + 最近 + 全部）—— 原来 submenu 只列前 4 个，
   * 用户建到 8 个就只看得到一半。
   */
  boards: { id: string; name: string; count: number }[]
  /** 已移入回收站、但还没刷新的条目数（v0.7.3）—— 决定「刷新」那项的文案 */
  trashedCount: number
}

/**
 * 「刷新」那一项的文案（2026-12-02 v0.7.3）。
 * 有变灰的条目时把数量写进菜单，用户才知道点下去会清掉什么；没有时也别让这一项看着像坏掉。
 */
function refreshLabel(trashed: number): string {
  return trashed > 0 ? `刷新（清掉 ${trashed} 个已删除的）` : '刷新视图'
}

/**
 * 「加入看板…」那一项的文案（v0.7.22）。
 *
 * v0.7.23：三项都配了 accelerator `B` —— 但**这里只是画给人看**（宿主不注册也不触发），
 * 真正让 B 生效的是 App 窗口内 keydown 里那一段。改键位时两处都要改，缺一处就是"写着按不动"。
 * 把总数写进去是有用的：用户一眼能看到"我有 8 个"，而不是点开才发现只有 4 个。
 * 列表没读到（0 个）时不写数字 —— 写「共 0 个」会让人以为看板被删光了。
 */
function boardOpenLabel(boards: { id: string }[]): string {
  return boards.length > 0 ? `加入看板…（共 ${boards.length} 个）` : '加入看板…'
}

export function buildEntryMenu(ctx: EntryMenuCtx): MenuSpec[] {
  const many = ctx.count > 1
  const n = ctx.count

  return [
    /* v0.7.20：accelerator 是**纯视觉**的（宿主不注册也不触发），真正生效的监听在 App 的窗口内 keydown。
       这轮按用户要求把"看着像能按、其实按不动"的几个补齐：
       Space（打开看图，Enter 也仍然可用）/ Ctrl+Enter（资源管理器，v0.7.33 由 Alt+Enter 改绑）/ Alt+A（取消选择）/
       Ctrl+Alt+A（反选）/ F9（刷新）/ Ctrl+E（导出）。
       F5 没用 —— 它在 Electron 里是整页刷新，很可能把插件自己刷掉。 */
    { id: 'open', label: many ? `打开看图（第 1 张）` : '打开看图', accelerator: 'Space' },
    { id: 'reveal', label: many ? `在资源管理器中显示（${n} 个中的第 1 个）` : '在资源管理器中显示', accelerator: 'Ctrl+Enter' },
    /* v0.7.57：用系统默认程序打开（与主程序「打开方式 > 默认程序」同一意思）。
       主程序那层「多个外部软件」的选择要读注册表 + 直接起 exe，插件 API 没给这条口子，只能请系统默认程序代劳。 */
    { id: 'openDefault', label: '用外部程序打开' },
    { id: 'copyPath', label: '复制路径' },
    { id: 'copyImage', label: many ? '复制图片（只复制第 1 张）' : '复制图片到剪贴板' },
    /* v0.7.63：把选中的文件以「Windows 文件列表」写进系统剪贴板（粘到资源管理器/其他软件）；
       剪切 = 记进插件内部剪贴板，再 Ctrl+V / 右键文件夹「粘贴」= 库内移动到目标文件夹 */
    { id: 'copyFiles', label: many ? `复制 ${n} 个文件到剪贴板` : '复制文件到剪贴板', accelerator: 'Ctrl+C' },
    { id: 'cutFiles', label: many ? `剪切 ${n} 张（待粘贴）` : '剪切（待粘贴）', accelerator: 'Ctrl+X' },
    { id: 'sep-1', type: 'separator' },
    // v0.7.15：加上 M（用户要求）。accelerator 在这里**只是显示** —— 宿主菜单不注册也不触发，
    // 真正让 M 生效的是 App 里那条窗口内 keydown（和 Q / T / Delete 同一套路）。
    { id: 'compare', label: `对比（取选中的前 4 张）`, accelerator: 'M', enabled: n >= 2 },
    ...((ctx.pickTargets?.length ?? 0) > 1
      ? [
          {
            id: 'pick.menu',
            label: `加入挑选单…（共 ${ctx.pickTargets!.length} 个）`,
            submenu: pickSubmenu(ctx.pickTargets!),
          } as MenuSpec,
        ]
      : [
          {
            id: ctx.inPick && ctx.allInPick ? 'pick.remove' : 'pick.add',
            label: ctx.inPick && ctx.allInPick
              ? many
                ? `从挑选单移除这 ${n} 张`
                : '从挑选单移除'
              : many
                ? `加入挑选单（${n} 张）`
                : '加入挑选单',
            // 宿主菜单的 accelerator 只能「显示」不能注册，这里纯做提示；真正生效的是窗口内 Q/T
            accelerator: 'Q',
          } as MenuSpec,
        ]),
    /* v0.7.22：子菜单（只列前 4 个）改成一项直开面板 —— 用户建了 8 个只看到 4 个。
       面板里能搜索/看全部/新建，功能不减，还少一层菜单。 */
    { id: 'board.open', label: boardOpenLabel(ctx.boards), accelerator: 'B' },
    { id: 'tag', label: '打标签…', accelerator: 'T' },
    /* v0.7.51：与主程序对齐的「复制图片全部标签 / 粘贴全部标签」（Ctrl+Shift+C / Ctrl+Shift+V）。
       accelerator 只是显示，真正接键在 App 的窗口 keydown；右键永远只作用「右键点中的这一张」。 */
    { id: 'copyTags', label: '复制图片全部标签', accelerator: 'Ctrl+Shift+C' },
    { id: 'pasteTags', label: '粘贴全部标签', accelerator: 'Ctrl+Shift+V' },
    /* v0.7.6：原来是单向的「专注此文件夹」，v0.7.17 拆成互斥的两项。
       「仅筛选」= 范围收到这个夹、**条件照旧**（老行为，只是名字改准了）；
       「专注」  = 范围收到这个夹、**条件暂时不用**，看这个夹的全部。
       两个都带勾选态；同一项再点一次就是退出（退出时范围与条件一起还原）。
       名字后面带括号后缀 —— 只差几个字的相邻项，不写清用途必然点错。 */
    /* v0.7.24：两项各配 J / Z（「仅」的拼音 J、「专」的拼音 Z）。accelerator 依然只是显示，
       真正接键在 App 的窗口 keydown；只写这里就是"写着 J、按了没反应"（坑 71）。 */
    { id: 'scopeFolder', label: '仅筛选此文件夹（按当前条件）', checked: ctx.focusMode === 'filter', enabled: ctx.canScopeFolder, accelerator: 'J' },
    { id: 'scopeFolderAll', label: '专注此文件夹（看全部）', checked: ctx.focusMode === 'all', enabled: ctx.canScopeFolder, accelerator: 'Z' },
    { id: 'sep-2', type: 'separator' },
    { id: 'selectAll', label: '全选（当前视图）', accelerator: 'Ctrl+A' },
    // v0.7.20：新增「取消选择」（用户要求）。摆在"全选"和"反选"中间 —— 一进一出两个相反动作挨着，顺手
    { id: 'clearSelection', label: '取消选择', accelerator: 'Alt+A', enabled: ctx.count > 0 },
    { id: 'selectInvert', label: '反选', accelerator: 'Ctrl+Alt+A' },
    // 2026-12-02 v0.7.3：删完不立刻消失（怕几百张时刷新卡顿），由用户点这里清掉变灰的条目
    { id: 'refresh', label: refreshLabel(ctx.trashedCount), accelerator: 'F9' },
    { id: 'sep-3', type: 'separator' },
    // 2026-11-28：原来的「复制文件到文件夹…」已删 —— 真机探针证明宿主不接受内存 zip 句柄，
    // 插件没有任何写盘 API。能落地的替代是「导出到下载文件夹（ZIP）」＋「复制图片→Ctrl+V」。
    { id: 'exportZip', label: many ? `导出 ${n} 张到下载文件夹（ZIP）` : '导出到下载文件夹（ZIP）', accelerator: 'Ctrl+E' },
    { id: 'sep-4', type: 'separator' },
    // accelerator 只是显示（宿主菜单不注册也不触发），真正生效的是 App 里窗口内的 Delete 监听
    { id: 'trash', label: many ? `移入回收站（${n} 张）` : '移入回收站', accelerator: 'Delete' },
  ]
}

/* ══════════════ 单图查看器右键菜单（2026-12-02 v0.7.4） ══════════════ */

/**
 * 为什么单独写一个，而不是给 `buildEntryMenu` 加个 `surface` 参数：
 *   查看器里**没有网格、没有多选、也不在"当前视图"里**这三件事，直接决定了一半的项该不该存在
 *   （打开看图 = 已经在看；对比 = 取"选中的前 4 张"；全选/反选 = 网格概念）。
 *   用参数去裁剪一张本来就不适用的表，等于把"不适合"藏进条件里，容易漏。分开写，缺什么一眼看得见。
 *
 * 作用对象永远只有一张：当前正在看的那张（不是网格里的选中集合）。
 */
export interface ViewerMenuCtx {
  /** 当前这张是否已在挑选单里（决定"加入"还是"移除"） */
  inPick: boolean
  /** v0.7.45：全部挑选单（>1 个时子菜单逐单加入/移出） */
  pickTargets?: PickTargetInfo[]
  /** 能不能"复制图片"：音频 / 视频没有可复制的位图 */
  canCopyImage: boolean
  /** 当前范围是否正好卡在这个夹、以及是哪种模式（勾选态，v0.7.6 / v0.7.17） */
  focusMode: 'filter' | 'all' | null
  /** 有没有归属文件夹（没有 parentId 就没法"仅筛选 / 专注此文件夹"） */
  canScopeFolder: boolean
  /** 已移入回收站还没刷新的条目数：为 0 时「刷新」整项不出现 */
  trashedCount: number
  /** 当前这张是不是已经在"变灰名单"里（是则"移入回收站"置灰，避免重复删） */
  alreadyTrashed: boolean
  /**
   * 看板列表：同上，只用来在菜单上写「共 N 个」；选择交给命令面板。
   */
  boards: { id: string; name: string; count: number }[]
}

export function buildViewerMenu(ctx: ViewerMenuCtx): MenuSpec[] {

  // v0.7.33：查看器右键菜单这项也标上 Ctrl+Enter（与网格右键一致；原先这里没写快捷键）
  const items: MenuSpec[] = [
    { id: 'reveal', label: '在资源管理器中显示', accelerator: 'Ctrl+Enter' },
    { id: 'openDefault', label: '用外部程序打开' },
    { id: 'copyPath', label: '复制路径' },
  ]
  // 音频 / 视频没有位图可复制 —— 与其显示一个点了会报错的项，不如不出现
  if (ctx.canCopyImage) items.push({ id: 'copyImage', label: '复制图片到剪贴板' })

  const pickItems: MenuSpec[] =
    (ctx.pickTargets?.length ?? 0) > 1
      ? [{ id: 'pick.menu', label: `加入挑选单…（共 ${ctx.pickTargets!.length} 个）`, submenu: pickSubmenu(ctx.pickTargets!) }]
      : [
          {
            id: ctx.inPick ? 'pick.remove' : 'pick.add',
            label: ctx.inPick ? '从挑选单移除' : '加入挑选单',
            accelerator: 'Q',
          },
        ]
  items.push(
    { id: 'sep-1', type: 'separator' },
    ...pickItems,
    { id: 'board.open', label: boardOpenLabel(ctx.boards), accelerator: 'B' },
    { id: 'tag', label: '打标签…', accelerator: 'T' },
    /* v0.7.51：与主程序对齐的「复制图片全部标签 / 粘贴全部标签」（Ctrl+Shift+C / Ctrl+Shift+V）。
       accelerator 只是显示，真正接键在 App 的窗口 keydown；右键永远只作用「右键点中的这一张」。 */
    { id: 'copyTags', label: '复制图片全部标签', accelerator: 'Ctrl+Shift+C' },
    { id: 'pasteTags', label: '粘贴全部标签', accelerator: 'Ctrl+Shift+V' },
  )

  // 视图段：两个都是"看情况才存在"，条件不满足就整项不出现（不留灰块占地方）
  const view: MenuSpec[] = []
  if (ctx.canScopeFolder) {
    view.push({ id: 'scopeFolder', label: '仅筛选此文件夹（按当前条件）', checked: ctx.focusMode === 'filter', accelerator: 'J' })
    view.push({ id: 'scopeFolderAll', label: '专注此文件夹（看全部）', checked: ctx.focusMode === 'all', accelerator: 'Z' })
  }
  if (ctx.trashedCount > 0) view.push({ id: 'refresh', label: refreshLabel(ctx.trashedCount) })
  if (view.length > 0) items.push({ id: 'sep-2', type: 'separator' }, ...view)

  items.push(
    { id: 'sep-3', type: 'separator' },
    { id: 'exportZip', label: '导出到下载文件夹（ZIP）' },
    { id: 'sep-4', type: 'separator' },
    {
      id: 'trash',
      label: ctx.alreadyTrashed ? '已在回收站' : '移入回收站',
      accelerator: 'Delete',
      enabled: !ctx.alreadyTrashed,
    },
  )
  return items
}

export interface FolderMenuCtx {
  /** 右键点中的这个文件夹名（多选时只用于「进入」那一项的文案） */
  name: string
  /** v0.7.45：全部挑选单（>1 个时子菜单逐单加入/移出） */
  pickTargets?: PickTargetInfo[]
  /** 库根 / 未知文件夹时无 id，路径类操作禁用 */
  hasId: boolean
  /** 本次实际参与操作的文件夹数（右键的夹若不在选中里，就是 1） */
  folderCount: number
  /** 这些文件夹里命中文件的合计张数 */
  fileCount: number
  /** 当前视图里一共多少张文件夹卡片（"全选/反选"的文案与启用条件用） */
  totalFolders: number
  /** 当前视图全部命中文件的张数（"全选这批文件"用，跟选中夹的合计数不是一回事） */
  totalFiles: number
  /**
   * 看板列表（v0.7.22：**菜单里不再逐条列**，只用它算出「共 N 个」写进菜单项）。
   * 具体选哪个由命令面板负责（搜索 + 最近 + 全部）—— 原来 submenu 只列前 4 个，
   * 用户建到 8 个就只看得到一半。
   */
  boards: { id: string; name: string; count: number }[]
  /** 已移入回收站、但还没刷新的条目数（v0.7.3） */
  trashedCount: number
  /** 当前范围是否正好卡在这个夹、以及是哪种模式（勾选态，v0.7.6 / v0.7.17） */
  focusMode: 'filter' | 'all' | null
  /** v0.7.63：内部剪贴板里待移动的张数（>0 才出现「粘贴到此文件夹」） */
  cutCount?: number
  /** v0.7.63：这张卡能不能当粘贴目标（库根散图卡也能 → 根夹） */
  canPaste?: boolean
  /** v0.7.64：这张卡是不是「库根」本身 —— 库根禁止改名（禁用「重命名」） */
  isRoot?: boolean
}

/**
 * 文件夹卡片右键菜单（2026-11-30 v0.7.0 大改：从 4 项扩到 12 项）
 *
 * 三种作用对象，靠分隔线隔开，避免"这个删的是文件夹还是里面的图"这种误解：
 *   ① 文件夹本身：进入 / 在资源管理器中显示 / 复制路径
 *   ② 夹内文件（可能是多个夹的合集）：加入挑选单 / 加入看板 / 打标签 / 导出 ZIP
 *   ③ 视图级：仅筛选此文件夹（按当前条件）/ 专注此文件夹（看全部）/ 全选 / 反选 / 全选全部文件
 * 移入回收站单独放最后，且文案带张数 —— 它作用的是文件，不是文件夹。
 */
export function buildFolderMenu(ctx: FolderMenuCtx): MenuSpec[] {
  const many = ctx.folderCount > 1
  const sum = ctx.fileCount.toLocaleString()
  /** 「3 个文件夹 · 1,240 张」或「300 张」 */
  const lead = many ? `${ctx.folderCount} 个文件夹 · ${sum} 张` : `${sum} 张`


  return [
    {
      id: 'folder.enter',
      label: many ? `进入「${ctx.name}」（多选时只能进当前这个）` : `进入「${ctx.name}」（${sum} 张）`,
      enabled: !many,
    },
    { id: 'folder.reveal', label: many ? '在资源管理器中显示（当前右键的这个）' : '在资源管理器中显示文件夹', enabled: ctx.hasId },
    { id: 'folder.copyPath', label: many ? `复制这 ${ctx.folderCount} 个文件夹的路径` : '复制文件夹路径', enabled: ctx.hasId },
    /* v0.7.64：重命名文件夹。只改**右键点中的这一个**（多选时也是 —— 批量改名不做自动编号）；
       永远不出现「库根」（调用方对根夹传 hasId=false 或直接过滤） */
    {
      id: 'folder.rename',
      label: many ? `重命名（只改右键的这个「${ctx.name}」）…` : `重命名「${ctx.name}」…`,
      enabled: ctx.hasId && !ctx.isRoot,
      ...(many ? {} : { accelerator: 'F2' }),
    },
    /* v0.7.63：把剪切的文件移动到这个文件夹（多选文件夹时只作用于右键的那个） */
    ...((ctx.cutCount ?? 0) > 0
      ? [
          {
            id: 'folder.paste',
            label: `粘贴（移动 ${ctx.cutCount} 张）到「${ctx.name}」`,
            enabled: ctx.canPaste !== false,
          } as MenuSpec,
        ]
      : []),
    { id: 'sep-1', type: 'separator' },

    // ② 夹内文件：以「文件夹里的图」为单位
    ...((ctx.pickTargets?.length ?? 0) > 1
      ? [
          {
            id: 'pick.menu',
            label: `加入挑选单…（${lead}，共 ${ctx.pickTargets!.length} 个）`,
            submenu: pickSubmenu(ctx.pickTargets!),
          } as MenuSpec,
        ]
      : [{ id: 'folder.pick.add', label: `加入挑选单（${lead}）` } as MenuSpec]),
    { id: 'folder.board.open', label: boardOpenLabel(ctx.boards), accelerator: 'B' },
    { id: 'folder.tag', label: `打标签…（${lead}）` },
    { id: 'folder.exportZip', label: `导出到下载文件夹（ZIP，${lead}）` },
    { id: 'sep-2', type: 'separator' },

    // ③ 视图级：两项互斥 —— 仅筛选（条件照旧）/ 专注（看全部）
    { id: 'folder.scope', label: '仅筛选此文件夹（按当前条件）', checked: ctx.focusMode === 'filter', enabled: ctx.hasId && !many, accelerator: 'J' },
    { id: 'folder.focusAll', label: '专注此文件夹（看全部）', checked: ctx.focusMode === 'all', enabled: ctx.hasId && !many, accelerator: 'Z' },
    { id: 'folder.selectAll', label: `全选（当前视图的 ${ctx.totalFolders} 个文件夹）`, enabled: ctx.totalFolders > 1 },
    { id: 'folder.selectInvert', label: '反选文件夹', enabled: ctx.totalFolders > 1 },
    { id: 'folder.selectAllFiles', label: `全选这批文件（当前视图 ${ctx.totalFiles.toLocaleString()} 张）` },
    { id: 'folder.refresh', label: refreshLabel(ctx.trashedCount) },
    { id: 'sep-3', type: 'separator' },

    // 危险操作单独放最后，文案写明是「文件」
    { id: 'folder.trash', label: `把这 ${lead}移入回收站`, accelerator: 'Delete' },
  ]
}
