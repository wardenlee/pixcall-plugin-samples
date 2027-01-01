/*
 * 设置面板（2026-11-27 v0.4.0 新增，入口=右上角齿轮）
 *
 * 四块内容：
 *   ① 切换方式：双击（默认）/ 单击 —— 同时管「缩略图 ↔ 单图」和「文件夹卡片 → 进入」
 *   ② 启动快捷键：只读展示 Alt+Q。它在 manifest 的 contributes.keybindings 里，
 *      是宿主安装级注册，插件运行时改不了；要改只能在 Pixcall 的快捷键设置里动。
 *   ③ 标签与分组：显示本次读到的组/标签/未归类数量与时间，并提供「重新读取」按钮
 *      —— 修「标签归类不跟随主界面、扫描后也不更新」的可见入口。
 *   ④ 标签排序（v0.7.7，v0.7.6 第 2 条）：规则（名称/数量 × 顺序/倒序 + 手动）+ 手动上移下移
 *      + 最多 4 套命名方案。方案名在筛选页「含子文件夹」右边就能点着切，这里管"怎么排"。
 */

import { useEffect, useMemo, useState } from 'react'
import type { GroupBucket, GroupDiag } from '../lib/filterCore'
import type { ProbeResult } from '../lib/caps'
import { DEFAULT_EXTERNAL_APP, HISTORY_ROWS_MAX, HISTORY_ROWS_MIN, RAIL_PLATE_OPTIONS, START_VIEW_OPTIONS, type ClickMode, type RailPlate, type ScopePinViews, type StartView } from '../lib/settings'
import type { HygieneItem } from '../lib/tags'
import { DEFAULT_PICK_NAME, MAX_PICK_LISTS, type PickListDef } from '../lib/pickLists'
import {
  activePreset,
  moveInArray,
  resolvedGroupOrder,
  resolvedTagOrder,
  sortLabel,
  MAX_USER_PRESETS,
  type TagSortPreset,
  type TagSortState,
} from '../lib/tagSort'

function fmtTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

/* v0.7.27：范围面板常驻的五个视图。顺序按顶栏按钮排，别改（用户按这个顺序想事）
   v0.7.28：'viewer'（全屏看图）紧跟 'grid' 后面 —— 它们是同一张图的两个层次，放一起才好理解 */
const PIN_VIEW_KEYS: (keyof ScopePinViews)[] = ['filter', 'grid', 'viewer', 'folders', 'picks']
const PIN_VIEW_LABEL: Record<keyof ScopePinViews, string> = {
  filter: '筛选',
  grid: '看图（网格）',
  viewer: '全屏看图',
  folders: '文件夹',
  picks: '挑选单',
}

/** v0.7.39：设置里的一行挑选单（输入框改名：失焦或回车提交；空名自动退回原名） */
function PickListEditRow({
  list,
  active,
  canDelete,
  onSetActive,
  onRename,
  onDelete,
}: {
  list: PickListDef
  active: boolean
  canDelete: boolean
  onSetActive: (id: string) => void
  onRename: (id: string, name: string) => void
  onDelete: (id: string) => void
}) {
  const [draft, setDraft] = useState(list.name)
  useEffect(() => {
    setDraft(list.name)
  }, [list.name])
  const commit = () => {
    const v = draft.trim()
    if (!v) {
      setDraft(list.name)
      return
    }
    if (v !== list.name) onRename(list.id, v)
    else setDraft(list.name)
  }
  return (
    <div className="set-pick-row" data-pick-id={list.id}>
      <input
        className="input pick-name-input"
        value={draft}
        aria-label={`挑选单名称：${list.name}`}
        data-pick-name={list.id}
        placeholder="挑选单名称"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit()
            ;(e.target as HTMLInputElement).blur()
          }
        }}
      />
      <span className="hint pick-n" data-pick-n={list.ids.length}>
        {list.ids.length} 张
      </span>
      {active ? (
        <span className="set-pick-current" title="当前挑选单：Q / 右键加入都进它">
          当前
        </span>
      ) : (
        <button
          type="button"
          className="btn-ghost"
          onClick={() => onSetActive(list.id)}
          title="设为当前挑选单（Q / 右键加入都进它；挑选单视图也显示它）"
        >
          设为当前
        </button>
      )}
      <button
        type="button"
        className="btn-ghost pick-del"
        onClick={() => onDelete(list.id)}
        disabled={!canDelete}
        title={canDelete ? '删除这个挑选单（只删列表，不动库里的图片）' : '至少保留 1 个挑选单'}
      >
        删除
      </button>
    </div>
  )
}

export function SettingsPanel({
  clickMode,
  onChangeClickMode,
  diag,
  groupCount,
  refreshing,
  onRefreshTags,
  hygiene,
  onOpenHygiene,
  probe,
  onOpenProbe,
  viewerInfo,
  onToggleViewerInfo,
  scopePin,
  scopePinViews,
  onToggleScopePin,
  onToggleScopePinView,
  scopePinSide,
  onChangeScopePinSide,
  includeSub,
  onChangeIncludeSub,
  historyRows,
  onChangeHistoryRows,
  startView,
  onChangeStartView,
  railPlate,
  onChangeRailPlate,
  externalApp,
  onChangeExternalApp,
  taskbarAutoExpand,
  onChangeTaskbarAutoExpand,
  tagSort,
  groups,
  onSetActivePreset,
  onPatchSort,
  onResetSort,
  onSavePreset,
  onRenamePreset,
  onDeletePreset,
  onClose,
  pickLists,
  activePickListId,
  onSetActivePickList,
  onRenamePickList,
  onAddPickList,
  onDeletePickList,
}: {
  clickMode: ClickMode
  onChangeClickMode: (m: ClickMode) => void
  diag: GroupDiag | null
  groupCount: number
  refreshing: boolean
  onRefreshTags: () => void
  /** v0.7.2：可整理的标签动作数；v0.7.10：连清单一起传，面板里逐条列出「旧名 → 保留名 · N 张」 */
  hygiene: { actions: number; colon: number; items: HygieneItem[] }
  onOpenHygiene: () => void
  probe: ProbeResult[] | null
  onOpenProbe: () => void
  /* ── v0.7.8 单图查看器的右侧文件信息 ── */
  viewerInfo: boolean
  onToggleViewerInfo: (on: boolean) => void
  /* ── v0.7.27 范围面板固定到左侧 ── */
  scopePin: boolean
  scopePinViews: ScopePinViews
  onToggleScopePin: (on: boolean) => void
  onToggleScopePinView: (view: keyof ScopePinViews, on: boolean) => void
  /* ── v0.7.52 常驻位置（左 / 右）＋ 历史展开行数 ── */
  scopePinSide: 'left' | 'right'
  onChangeScopePinSide: (side: 'left' | 'right') => void
  /* ── v0.7.47 含子文件夹（从范围面板挪进设置；默认开） ── */
  includeSub: boolean
  onChangeIncludeSub: (on: boolean) => void
  /* ── v0.7.52 历史区展开行数（2–30，默认 10） ── */
  historyRows: number
  onChangeHistoryRows: (n: number) => void
  /* ── v0.7.54 启动时右侧主视图默认打开哪个视图 ── */
  startView: StartView
  onChangeStartView: (v: StartView) => void
  /* ── v0.7.76 图片网格右侧刻度导航的白色胶囊底板透明度（0/40/60/80） ── */
  railPlate: RailPlate
  onChangeRailPlate: (v: RailPlate) => void
  /* ── v0.7.61 外部程序路径（右键「用外部程序打开」用；默认 FastStone；空串 = 系统默认程序） ── */
  externalApp: string
  onChangeExternalApp: (v: string) => void
  /* ── v0.7.62 实验：收起小条后是否允许 focus 触发自动展开（默认关，防误弹） ── */
  taskbarAutoExpand: boolean
  onChangeTaskbarAutoExpand: (v: boolean) => void
  /* ── v0.7.7 标签排序 ── */
  tagSort: TagSortState
  groups: GroupBucket[]
  onSetActivePreset: (id: string) => void
  onPatchSort: (patch: Partial<TagSortPreset>) => void
  onResetSort: () => void
  onSavePreset: (name: string) => void
  onRenamePreset: (id: string, name: string) => void
  onDeletePreset: (id: string) => void
  onClose: () => void
  /* ── v0.7.39 多挑选单 ── */
  pickLists: PickListDef[]
  activePickListId: string
  onSetActivePickList: (id: string) => void
  onRenamePickList: (id: string, name: string) => void
  onAddPickList: () => void
  onDeletePickList: (id: string) => void
}) {
  const cur = activePreset(tagSort)
  const userCount = tagSort.presets.filter((p) => !p.builtin).length
  const [newName, setNewName] = useState('')
  /** v0.7.61：外部程序路径的输入草稿（失焦 / 回车才提交，避免逐字写 storage） */
  const [extDraft, setExtDraft] = useState(externalApp)
  useEffect(() => {
    setExtDraft(externalApp)
  }, [externalApp])
  const commitExt = () => {
    const v = extDraft.trim()
    if (v !== externalApp) onChangeExternalApp(v)
  }
  const resetExt = () => {
    setExtDraft(DEFAULT_EXTERNAL_APP)
    onChangeExternalApp(DEFAULT_EXTERNAL_APP)
  }
  /** 手动排序时展开看组内标签的那一组 */
  const [openGid, setOpenGid] = useState<string | null>(null)

  /** 手动排序按"看到的顺序"算，而不是按可能过期的 groupOrder 数组算 */
  const orderedGroups = useMemo(() => {
    const ord = resolvedGroupOrder(cur, groups)
    const byId = new Map(groups.map((g) => [g.id, g]))
    return ord.map((id) => byId.get(id)).filter((g): g is GroupBucket => Boolean(g))
  }, [cur, groups])

  const moveGroup = (i: number, delta: number) => {
    onPatchSort({ groupOrder: moveInArray(orderedGroups.map((g) => g.id), i, delta) })
  }

  const moveTag = (g: GroupBucket, i: number, delta: number) => {
    const ids = resolvedTagOrder(cur, g.id, g.tags)
    const next = moveInArray(ids, i, delta)
    onPatchSort({ tagOrder: { ...cur.tagOrder, [g.id]: next } })
  }

  return (
    <div className="diag-mask" onClick={onClose}>
      <div className="diag settings" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="设置">
        <div className="diag-head">
          <span>设置</span>
          <div className="diag-actions">
            <button type="button" className="btn" onClick={onClose}>
              关闭
            </button>
          </div>
        </div>

        <div className="diag-body">
          <div className="set-sec">
            <div className="set-title">视图切换方式</div>
            <div className="set-row">
              <button
                type="button"
                className={clickMode === 'double' ? 'btn-primary' : 'btn'}
                aria-pressed={clickMode === 'double'}
                onClick={() => onChangeClickMode('double')}
              >
                双击（默认）
              </button>
              <button
                type="button"
                className={clickMode === 'single' ? 'btn-primary' : 'btn'}
                aria-pressed={clickMode === 'single'}
                onClick={() => onChangeClickMode('single')}
              >
                单击
              </button>
            </div>
            <div className="set-tip">
              管三件事：缩略图 → 单图、单图里双击图片 → 回缩略图、文件夹卡片 → 进入文件夹。
              「双击」模式下单击缩略图 = <b>选中</b>（Ctrl+单击加选、Shift+单击范围选），双击才进图；
              切到「单击」后点一下就进图，选中改由 Ctrl+单击 或右键触发。
            </div>
          </div>

          {/* v0.7.54：启动时右侧主视图默认打开哪个视图（筛选 / 看图 / 文件夹 / 挑选单） */}
          <div className="set-sec set-start-view" data-start-view={startView}>
            <div className="set-title">启动时默认视图</div>
            <div className="set-row">
              <span className="hint">启动时，右侧主视图默认打开</span>
              <div className="scope-side-mode" role="group" aria-label="启动时默认视图">
                {START_VIEW_OPTIONS.map((o) => (
                  <button
                    type="button"
                    key={o.key}
                    className={startView === o.key ? 'on' : ''}
                    aria-pressed={startView === o.key}
                    data-start-view-btn={o.key}
                    onClick={() => onChangeStartView(o.key)}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="set-tip">
              每次启动插件（或重开窗口）时右侧主视图先打开这里选的视图；<b>默认是「筛选」</b>（老行为）。
              启动后仍可随时用顶栏的「筛选 / 看图 / 文件夹 / 挑选单」切换，不会改动这个设置。
            </div>
          </div>

          {/* v0.7.76：图片网格右侧悬浮刻度导航的「胶囊底板」透明度（四档；0 = 不显示底板只留深浅紫圆点） */}
          <div className="set-sec set-rail-plate" data-rail-plate={railPlate}>
            <div className="set-title">看图 · 右侧刻度导航底板</div>
            <div className="set-row">
              <span className="hint">刻度列背后白色胶囊底板的不透明度</span>
              <div className="scope-side-mode" role="group" aria-label="刻度导航底板透明度">
                {RAIL_PLATE_OPTIONS.map((o) => (
                  <button
                    type="button"
                    key={o.value}
                    className={railPlate === o.value ? 'on' : ''}
                    aria-pressed={railPlate === o.value}
                    data-rail-plate-btn={o.value}
                    onClick={() => onChangeRailPlate(o.value)}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="set-tip">
              图片较多时看图网格右侧会出现一列悬浮「刻度圆点」（点击 / 按住拖动按比例定位，当前圆点紫色随滚动更新）。
              底板就是这列圆点后面那层<b>半透明白色圆角底</b>：白底 / 深色 / 花纹图片上都靠它把刻度衬出来。
              选<b>「不显示」</b>则只留深浅紫圆点（更不挡图，但在花背景上可能看不清）；<b>默认「明显 80%」</b>。改了立刻生效、记住。
            </div>
          </div>

          {/* v0.7.61：外部程序（右键「用外部程序打开」用的软件）—— 默认 FastStone Image Viewer，留修改方式 */}
          <div className="set-sec set-ext-app" data-ext-app="1">
            <div className="set-title">外部程序</div>
            <div className="set-row">
              <span className="hint">右键「用外部程序打开」使用</span>
              <input
                className="input set-ext-input"
                value={extDraft}
                data-ext-app-input="1"
                placeholder="外部程序 exe 的完整路径；留空 = 用系统默认程序"
                spellCheck={false}
                aria-label="外部程序路径"
                onChange={(e) => setExtDraft(e.target.value)}
                onBlur={commitExt}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                }}
              />
              <button
                type="button"
                className="btn"
                data-ext-app-reset="1"
                onClick={resetExt}
                title={`恢复默认路径：${DEFAULT_EXTERNAL_APP}`}
              >
                恢复默认
              </button>
            </div>
            <div className="set-tip">
              默认 <b>{DEFAULT_EXTERNAL_APP}</b>。改完<b>失焦或回车即保存</b>（下一次右键生效，无需重启）；
              <b>留空 = 用系统默认程序打开</b>；路径失效（文件不存在）时也会自动退回系统默认程序。
              启动方式：插件先把「程序路径 + 图片路径」两行写进剪贴板，再执行插件目录下的
              <b> open-with.vbs </b>启动器由 Windows 启动（宿主的 shell.openExternal 打不开含中文的 file:// 路径，
              也没法带参数启动 exe）。因此<b>每次「用外部程序打开」都会覆盖剪贴板</b>，请留意。
            </div>
          </div>

          {/* v0.7.8：单图右侧「文件信息」面板开关（用户要求"设置里有 1 个开关"） */}
          <div className="set-sec">
            <div className="set-title">单图查看器</div>
            <label className="check set-check">
              <input
                type="checkbox"
                checked={viewerInfo}
                onChange={(e) => onToggleViewerInfo(e.target.checked)}
              />
              看图时在右侧显示「文件信息」
            </label>
            <div className="set-tip">
              右侧面板可改<b>文件名</b>和<b>描述</b>（停手自动保存）、可点标签右侧的 × 一步移除、
              点所在文件夹能进入那个夹。改完<b>立刻写回库</b>，但宿主主界面<span>不会自动刷新</span>，
              切走再回来才看到 —— 宿主没给「通知刷新」的接口。面板宽度可以拖，记住上次的。
            </div>
          </div>

          {/* v0.7.62：v0.7.58 的「点任务栏一步还原」改为默认关的实验开关 */}
          <div className="set-sec set-taskbar-auto-expand" data-taskbar-auto-expand="1">
            <div className="set-title">收起小条后的还原</div>
            <label className="check set-check">
              <input
                type="checkbox"
                checked={taskbarAutoExpand}
                onChange={(e) => onChangeTaskbarAutoExpand(e.target.checked)}
                data-taskbar-auto-expand-input="1"
              />
              允许「窗口一拿到焦点就自动展开」（实验，默认关）
            </label>
            <div className="set-tip">
              默认<b>关闭</b>：平时<b>点小条任意处</b>一步展开（不用精准点「展开」按钮），也不会在主程序最小化、
              切窗或完全没操作时自己弹成最大化。插件是独立顶层窗口，Windows 会把主程序最小化后空出来的焦点递给小条；
              若打开这个开关，小条仍可能<b>误触发自动展开</b>，仅作实验保留。
            </div>
          </div>

          {/* v0.7.27：范围面板「固定到窗口左侧」（用户要求：多一种模式，可按视图自由组合） */}
          <div className="set-sec">
            <div className="set-title">筛选范围面板</div>
            {/* v0.7.47：含子文件夹从范围面板挪到这里（默认开） */}
            <label className="check set-check" data-include-sub="1">
              <input
                type="checkbox"
                checked={includeSub}
                onChange={(e) => onChangeIncludeSub(e.target.checked)}
                data-include-sub-input="1"
              />
              含子文件夹（勾选文件夹时，连它的子文件夹一起选入范围）
            </label>
            <div className="set-tip">
              默认<b>开启</b>。开启时：勾一个文件夹 = 连同它整棵子树一起勾上（取消父夹也连子树一起取消）；
              关闭时：勾哪个文件夹就只选它自己这一层。改了之后当前已选的勾选会立刻按新规则<b>补齐 / 收敛</b>，命中数跟着变。
            </div>
            <label className="check set-check">
              <input
                type="checkbox"
                checked={scopePin}
                onChange={(e) => onToggleScopePin(e.target.checked)}
                data-pin-master="1"
              />
              固定到窗口一侧（常驻显示，不用点 ▾ 弹出）
            </label>
            {/* v0.7.52：常驻位置左 / 右（默认左侧 = 老行为） */}
            <div
              className={`set-row set-pin-side${scopePin ? '' : ' is-off'}`}
              data-pin-side={scopePinSide}
            >
              <span className="hint">固定在</span>
              <div className="scope-side-mode" role="group" aria-label="常驻位置">
                <button
                  type="button"
                  className={scopePinSide === 'left' ? 'on' : ''}
                  aria-pressed={scopePinSide === 'left'}
                  data-pin-side-btn="left"
                  disabled={!scopePin}
                  onClick={() => onChangeScopePinSide('left')}
                >
                  左侧
                </button>
                <button
                  type="button"
                  className={scopePinSide === 'right' ? 'on' : ''}
                  aria-pressed={scopePinSide === 'right'}
                  data-pin-side-btn="right"
                  disabled={!scopePin}
                  onClick={() => onChangeScopePinSide('right')}
                >
                  右侧
                </button>
              </div>
            </div>
            <div
              className={`set-row set-pin-views${scopePin ? '' : ' is-off'}`}
              data-pin-views={PIN_VIEW_KEYS.filter((k) => scopePinViews[k]).join(',')}
            >
              <span className="hint">在哪些视图里常驻</span>
              {PIN_VIEW_KEYS.map((k) => (
                <label className="check" key={k} data-pin-view={k}>
                  <input
                    type="checkbox"
                    checked={scopePinViews[k]}
                    disabled={!scopePin}
                    onChange={(e) => onToggleScopePinView(k, e.target.checked)}
                  />
                  {PIN_VIEW_LABEL[k]}
                </label>
              ))}
            </div>
            <div className="set-tip">
              常驻后<b>占掉所选那一侧的一条</b>（主区跟着变窄，不再盖住内容），靠主区那一侧边缘可以<b>拖动改宽</b>，宽度自动记住。
              固定在<b>右侧</b>时面板贴窗口右边、主区和看图区改为让出右边；查看器里的文件信息面板会被挤在范围面板左边，互不遮挡。
              「看图（网格）」和「全屏看图」<b>分开管</b>：只勾网格 → 点开大图时面板收起、看图区回到满宽；
              只勾全屏 → 网格页仍是下拉，进大图才常驻；两个都勾就一路都在（全屏那层盖住顶栏，只有它能让你看图时改范围）。
              切到没勾的形态时，面板自动收起、顶栏那枚「范围」按钮回来。
              <b>在任何形态里改勾选，命中数 / 网格 / 文件夹张数都会立刻跟着变。</b>
            </div>
            {/* v0.7.52：历史区展开行数（折叠固定 2 行；这里控制展开后的行数） */}
            <div className="set-row set-hist-rows" data-hist-rows-row="1">
              <span className="hint">历史区展开行数</span>
              <input
                type="number"
                className="input set-num"
                min={HISTORY_ROWS_MIN}
                max={HISTORY_ROWS_MAX}
                step={1}
                value={historyRows}
                data-history-rows-input="1"
                aria-label="历史区展开行数"
                onChange={(e) => onChangeHistoryRows(Number(e.target.value))}
              />
              <span className="hint">行（折叠时固定 2 行；范围 {HISTORY_ROWS_MIN}–{HISTORY_ROWS_MAX}）</span>
            </div>
          </div>

          {/* ═══ v0.7.39：多挑选单 + 自定义名称 ═══ */}
          <div className="set-sec set-picks">
            <div className="set-title">挑选单</div>
            <div className="set-pick-list">
              {pickLists.map((l) => (
                <PickListEditRow
                  key={l.id}
                  list={l}
                  active={l.id === activePickListId}
                  canDelete={pickLists.length > 1}
                  onSetActive={onSetActivePickList}
                  onRename={onRenamePickList}
                  onDelete={onDeletePickList}
                />
              ))}
            </div>
            <div className="set-row">
              <button
                type="button"
                className="btn pick-add"
                data-pick-add="1"
                onClick={onAddPickList}
                disabled={pickLists.length >= MAX_PICK_LISTS}
                title={
                  pickLists.length >= MAX_PICK_LISTS
                    ? `最多 ${MAX_PICK_LISTS} 个挑选单`
                    : '新建一个空挑选单并设为当前'
                }
              >
                ＋ 新建挑选单
              </button>
              <span className="hint" data-pick-count={pickLists.length}>
                {pickLists.length} / {MAX_PICK_LISTS} 个 · 当前「
                {pickLists.find((l) => l.id === activePickListId)?.name ?? ''}」
              </span>
            </div>
            <div className="set-tip">
              每个挑选单的图片集合互相独立（同一张图可以在多个单里）。按 <b>Q</b> / 右键「加入挑选单」都加进
              <b>当前挑选单</b>；「挑选单」视图顶部那排按钮也能直接切换当前单。
              名称改完点别处或按回车即保存（空名不生效，保留原名）；删到只剩 1 个时不能再删
              （目前第一个叫「{DEFAULT_PICK_NAME}」，可以随便改名）。
            </div>
          </div>

          <div className="set-sec">
            <div className="set-title">启动快捷键</div>
            <div className="set-row">
              <code className="set-key">Alt + Q</code>
              <span className="hint">不分大小写；中文输入法状态下同样有效</span>
            </div>
            <div className="set-tip">
              这是宿主级快捷键（写在 manifest 里，安装时注册），插件窗口内不能改。
              要换键请在 Pixcall 的快捷键设置里改；改完需重启 Pixcall。
            </div>
          </div>

          {/* ═══ v0.7.7：标签排序 ═══ */}
          <div className="set-sec">
            <div className="set-title">标签排序</div>

            <div className="set-row">
              <span className="hint">方案</span>
              <div className="sort-presets">
                {tagSort.presets.map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    className={`sort-chip${p.id === tagSort.activeId ? ' on' : ''}`}
                    aria-pressed={p.id === tagSort.activeId}
                    onClick={() => onSetActivePreset(p.id)}
                    title={`${p.name}：${sortLabel(p)}${p.builtin ? '（内置，不可删）' : ''}`}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <span className="hint">已用 {userCount}/{MAX_USER_PRESETS}</span>
            </div>

            <div className="set-row">
              <input
                className="input set-sort-name"
                value={cur.name}
                maxLength={12}
                aria-label="当前方案名"
                onChange={(e) => {
                  if (cur.builtin) return
                  onRenamePreset(cur.id, e.target.value)
                }}
                readOnly={Boolean(cur.builtin)}
                title={cur.builtin ? '内置方案名不可改' : '改方案名'}
              />
              {!cur.builtin && (
                <button type="button" className="btn-ghost" onClick={() => onDeletePreset(cur.id)}>
                  删除
                </button>
              )}
              <span className="hint">当前规则：{sortLabel(cur)}</span>
            </div>

            <div className="set-row">
              <span className="hint">依据</span>
              <button
                type="button"
                className={cur.key === 'name' ? 'btn-primary' : 'btn'}
                aria-pressed={cur.key === 'name'}
                onClick={() => onPatchSort({ key: 'name' })}
              >
                名称
              </button>
              <button
                type="button"
                className={cur.key === 'count' ? 'btn-primary' : 'btn'}
                aria-pressed={cur.key === 'count'}
                onClick={() => onPatchSort({ key: 'count' })}
              >
                数量
              </button>
              <span className="hint">方向</span>
              <button
                type="button"
                className={cur.dir === 'asc' && (cur.key === 'name' || cur.key === 'count') ? 'btn-primary' : 'btn'}
                disabled={cur.key === 'order' || cur.key === 'manual'}
                onClick={() => onPatchSort({ dir: 'asc' })}
              >
                顺序
              </button>
              <button
                type="button"
                className={cur.dir === 'desc' && (cur.key === 'name' || cur.key === 'count') ? 'btn-primary' : 'btn'}
                disabled={cur.key === 'order' || cur.key === 'manual'}
                onClick={() => onPatchSort({ dir: 'desc' })}
              >
                倒序
              </button>
              <button
                type="button"
                className={cur.key === 'manual' ? 'btn-primary' : 'btn'}
                aria-pressed={cur.key === 'manual'}
                onClick={() => onPatchSort({ key: 'manual' })}
              >
                手动排序
              </button>
              <button type="button" className="btn-ghost" onClick={onResetSort} title="规则回到宿主原序并清掉手动顺序">
                恢复默认
              </button>
            </div>

            {cur.key === 'manual' ? (
              <div className="sort-manual" aria-label="手动排序">
                {orderedGroups.length === 0 && <div className="hint">还没读到标签组</div>}
                {orderedGroups.map((g, i) => {
                  const open = openGid === g.id
                  const tagIds = resolvedTagOrder(cur, g.id, g.tags)
                  const byId = new Map(g.tags.map((t) => [t.id, t]))
                  return (
                    <div key={g.id} className="sort-manual-g">
                      <div className="sort-manual-row">
                        <span className="sort-manual-name">{g.rawName}</span>
                        <span className="hint">{g.tags.length} 个标签</span>
                        <button
                          type="button"
                          className="mv"
                          disabled={i === 0}
                          onClick={() => moveGroup(i, -1)}
                          title="这一组上移"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="mv"
                          disabled={i === orderedGroups.length - 1}
                          onClick={() => moveGroup(i, 1)}
                          title="这一组下移"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="mv-toggle"
                          onClick={() => setOpenGid(open ? null : g.id)}
                          disabled={g.tags.length < 2}
                        >
                          {open ? '收起' : '排组内标签'}
                        </button>
                      </div>
                      {open && (
                        <div className="sort-manual-tags">
                          {tagIds.map((tid, j) => {
                            const t = byId.get(tid)
                            if (!t) return null
                            return (
                              <div key={tid} className="sort-manual-row sort-manual-tag">
                                <span className="sort-manual-tname">{t.name}</span>
                                <button
                                  type="button"
                                  className="mv"
                                  disabled={j === 0}
                                  onClick={() => moveTag(g, j, -1)}
                                  title="这个标签上移"
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  className="mv"
                                  disabled={j === tagIds.length - 1}
                                  onClick={() => moveTag(g, j, 1)}
                                  title="这个标签下移"
                                >
                                  ↓
                                </button>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="set-row" style={{ marginTop: 6 }}>
                <input
                  className="input set-sort-name"
                  placeholder="新方案名（≤12 字）"
                  value={newName}
                  maxLength={12}
                  aria-label="新方案名"
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newName.trim()) {
                      e.preventDefault()
                      onSavePreset(newName)
                      setNewName('')
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn"
                  disabled={!newName.trim() || userCount >= MAX_USER_PRESETS}
                  onClick={() => {
                    onSavePreset(newName)
                    setNewName('')
                  }}
                >
                  另存为新方案
                </button>
                <span className="hint">
                  {userCount >= MAX_USER_PRESETS ? `已满 ${MAX_USER_PRESETS} 个，先删一个` : '存下来的方案名会出现在筛选页第一行'}
                </span>
              </div>
            )}

            <div className="set-tip">
              排序只影响<b>显示的先后</b>，不改标签本身、不改分组归属。
              方案名会出现在筛选页「含子文件夹」右边、以及打标签面板第 1 行，点一下就换。
              手动排序时先调好组序，再逐组「排组内标签」。
            </div>
          </div>

          <div className="set-sec">
            <div className="set-title">标签与分组</div>
            <div className="diag-grid set-grid">
              <span>分组 / 标签</span>
              <code>
                {groupCount} 组 · {diag?.tags ?? 0} 个标签
              </code>
              <span>未归类</span>
              <code>
                {diag?.unmapped ?? 0} 个
                {(diag?.byMap ?? 0) > 0 ? `（其中靠旧静态表兜底 ${diag?.byMap} 个）` : ''}
              </code>
              <span>读取时间</span>
              <code>{diag?.at ? fmtTime(diag.at) : '—'}</code>
            </div>
            <div className="set-row">
              <button type="button" className="btn" onClick={onRefreshTags} disabled={refreshing}>
                {refreshing ? '读取中…' : '重新读取标签与分组'}
              </button>
              <span className="hint">在主界面新建/改名/挪动标签后点这里；「扫描」完成后也会自动读一次</span>
            </div>
            <div className="set-tip">归属按宿主的标签组 id 比对，所以你改归类后这里会跟着变。</div>
          </div>

          {/* 2026-12-01 v0.7.2：标签整理常驻入口。以前只能从打标签面板顶部那条提示进，
              用户想「把已有标签里的冒号改成短横线」时根本找不到门。
              v0.7.10：只报数字看不出是哪几个标签被判成重复 —— 这里逐条列出「旧名 → 保留名 · N 张」。*/}
          <div className="set-sec">
            <div className="set-title">标签整理</div>
            <div className="set-row">
              <button type="button" className="btn" onClick={onOpenHygiene}>
                打开标签整理…
              </button>
              <span className="hint">
                {hygiene.actions === 0
                  ? '当前没有需要整理的标签'
                  : `${hygiene.actions} 处可整理${hygiene.colon > 0 ? `（其中 ${hygiene.colon} 处名字带「：」）` : ''}`}
              </span>
            </div>

            {hygiene.items.length > 0 && (
              <ul className="set-hyg-list" data-hyg-items={hygiene.items.length}>
                {hygiene.items.map((it) => (
                  <li className="set-hyg-item" key={`${it.to}:${it.from.join('|')}`} data-hyg-to={it.to}>
                    <span className="set-hyg-from" title={it.from.join(' / ')}>
                      {it.from.join(' / ')}
                    </span>
                    <span className="set-hyg-arrow">→</span>
                    <b className="set-hyg-to">{it.to}</b>
                    {it.isNew && <span className="set-hyg-new">新建</span>}
                    <span className="set-hyg-group">{it.group || '未归类'}</span>
                    <span className="set-hyg-count">{it.count.toLocaleString()} 张</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="set-tip">
              两类问题一起管：<b>同名重复</b>（库里有两个「珠宝」，或宿主自动加的「珠宝-（1）珠宝」）和
              <b>名字带「：」</b>（如「品类：珠宝」→「品类-珠宝」）。
              合并时<b>优先保留已分组的那个</b>（未分组的图会并进去，不丢归类）；
              宿主没有「改标签名/删标签」的接口，所以做法是：新建规范名 → 把图改挂过去 → 旧标签变成 0 张的空壳，
              <b>最后需要你回主程序手动删掉旧标签</b>（插件删不掉）；删完才不会再看到两个相似名字。
            </div>
          </div>

          <div className="set-sec">
            <div className="set-title">宿主能力（探针）</div>
            <div className="set-row">
              <button type="button" className="btn" onClick={onOpenProbe}>
                打开能力探针
              </button>
              <span className="hint">
                {probe && probe.length > 0
                  ? `上次：${probe.filter((r) => r.status === 'ok').length} / ${probe.length} 项可用`
                  : '还没跑过'}
              </span>
            </div>
            <div className="set-tip">
              探针会实测「能不能读原图字节、复制图片、资源管理器定位、写看板、写文件」。
              其中「写文件」是验证宿主边界用的：真机已确认插件没有写盘权限，导出统一走「下载文件夹（ZIP）」。
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
