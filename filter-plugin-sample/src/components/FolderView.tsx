/*
 * 文件夹视图（2026-11-27 v0.4.0 新增）
 *
 * 需求（用户原话拆开）：
 *   ① 主视图显示「筛选结果所在的文件夹」—— 按命中结果的实际 parentId 归组，
 *      每个文件夹一张卡片，卡片里用 2×2 拼图预览该文件夹的命中图；
 *   ② 双击卡片进入某个文件夹 → 只显示该文件夹内的命中结果；
 *   ③ 在文件夹内点「看图」= 看全量结果；点「文件夹」= 回主视图（由 App 控制）。
 *
 * 排序：命中数降序（用户 2026-11-27 选定），同数量按名称，便于先找「料最多」的夹。
 * 切换方式跟随设置里的 clickMode（双击 / 单击），与缩略图、单图保持一致。
 *
 * v0.7.0（2026-11-30）新增卡片多选：
 *   用户要「可快速选择任意个文件夹」，再以「文件夹」为单位把夹内文件加入挑选单/打标签/看板。
 *   Ctrl(⌘)+单击 = 加减选；Shift+单击 = 范围选（按当前卡片顺序）；两种都不进夹。
 *   普通单击 = 只选这一个；单击模式下顺带进夹（沿用老习惯），双击模式下双击进夹。
 */

import { memo, useMemo, useRef } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { placeholderLabel, thumbUrl, type MediaEntry } from '../lib/media'
import { FOLDER_DRAG_MIME, groupByFolder, type FolderBucket, type FolderTree } from '../lib/folders'
import type { ClickMode } from '../lib/settings'
import { MarqueeOverlay, useMarquee } from '../hooks/useMarquee'
import { ImageGrid, type GridSize, type SelectMode } from './ImageViews'

/**
 * 文件夹卡片的三档宽度（2026-11-29 新增）。
 * 与缩略图共用同一个「小 / 中 / 大」按钮和同一个 gridSize 状态，切到文件夹视图时自动跟着变。
 * 数值不直接复用 ImageViews 的 COL_W（140/220/340）：卡片比纯缩略图格子多一行名称 + 计数，
 * 小档 140 会把夹名挤成两三个字，所以小档抬到 160；中/大与缩略图一致，档位差别看得清。
 */
const FV_COL_W: Record<GridSize, number> = { s: 160, m: 220, l: 340 }

/** 卡片封面最多放 4 张，取前 4 个有缩略图的 */
function coverOf(list: MediaEntry[], fileServer: string): string[] {
  const urls: string[] = []
  for (const e of list) {
    const u = thumbUrl(fileServer, e)
    if (u) urls.push(u)
    if (urls.length >= 4) break
  }
  return urls
}

/**
 * 卡片多选回调。
 * `order` 只有 mode='range' 时才有意义 —— 传当前卡片的 id 顺序，让 App 直接切区间，
 * 免得 App 为了算范围又把 matchedEntries 重新分一次组。
 */
export type FolderSelectHandler = (id: string, mode: SelectMode, order: string[]) => void

export const FolderView = memo(function FolderView({
  entries,
  tree,
  folderRank,
  fileServer,
  clickMode,
  folderId,
  onEnter,
  onLeave,
  gridSize,
  descOrder,
  resetKey,
  onOpen,
  selectedIds,
  onSelect,
  onContextMenu,
  onFolderMenu,
  selectedFolderIds,
  onFolderSelect,
  onClearFolderSelect,
  pickIds = [],
  trashedIds = [],
  cutIds = [],
  rootFolderId = null,
  dropTargetFolderId = null,
  onEntryDragStart,
  onFolderDragStart,
  onEntryBoxSelect,
  onFolderBoxSelect,
}: {
  /** 当前命中的全部结果 */
  entries: MediaEntry[]
  tree: FolderTree
  /** v0.7.43：文件夹排序序号（非「主程序」时由 App 传入）；有值时卡片按它排，否则保留老的命中数降序 */
  folderRank?: Map<string, number> | null
  fileServer: string
  clickMode: ClickMode
  /** null = 主视图（文件夹卡片）；有值 = 已进入某个文件夹 */
  folderId: string | null
  onEnter: (id: string) => void
  onLeave: () => void
  gridSize: GridSize
  /** 倒序开关（v0.7.13）：卡片顺序 + 夹内图片顺序都反过来 */
  descOrder: boolean
  resetKey: string
  onOpen: (index: number) => void
  selectedIds: string[]
  onSelect: (id: string, mode: SelectMode) => void
  onContextMenu: (e: ReactMouseEvent, id: string) => void
  /** 在文件夹卡片上右键（b.id 为空 = 不在任何文件夹里） */
  onFolderMenu: (e: ReactMouseEvent, bucket: FolderBucket) => void
  /** 已被选中的文件夹 id（v0.7.0） */
  selectedFolderIds: string[]
  onFolderSelect: FolderSelectHandler
  /** 清空文件夹选择（卡片 id 可能就是空串=库根，所以清空必须走单独回调，不能用哨兵 id） */
  onClearFolderSelect: () => void
  /** 已在挑选单里的图片 id（v0.7.3）：夹内全部命中 → 实心红方块，只有部分 → 半透明 */
  pickIds?: string[]
  /** 已移入回收站还没刷新的 id（v0.7.3）：透传给夹内网格，让它们变灰 */
  trashedIds?: string[]
  /** v0.7.63：已剪切（待粘贴）的 id → 夹内网格半透明标记 */
  cutIds?: string[]
  /** v0.7.63：库根文件夹 id（唯一顶层夹）；把拖到「库根散图」卡片（b.id === ''）的落点换算成这个 id */
  rootFolderId?: string | null
  /** v0.7.63：当前拖拽悬停命中的目标夹 id → 卡片高亮 + data-drop-folder 供 App 用 elementFromPoint 判定 */
  dropTargetFolderId?: string | null
  /** v0.7.63：夹内网格开始拖拽图片（透传 App） */
  onEntryDragStart?: (ids: string[]) => void
  /** v0.7.67：开始拖拽文件夹卡片（拖已选中的卡片 = 整批已选文件夹；拖未选中的 = 只拖这一张；b.id 为空=库根散图，不可拖） */
  onFolderDragStart?: (ids: string[]) => void
  /** v0.7.69：文件夹主视图框选卡片 → 回传最终的文件夹选择集合（替换/加选/减选已在组件里合并好） */
  onFolderBoxSelect?: (ids: string[]) => void
  /** v0.7.69：进入文件夹后的图片网格框选 → 回传最终的图片选择集合（透传 ImageGrid） */
  onEntryBoxSelect?: (ids: string[]) => void
}) {
  const buckets = useMemo(() => {
    let bs = groupByFolder(entries, tree)
    /* v0.7.43：非「主程序」文件夹排序 → 卡片按文件夹显示先后排（同序按原次序）；找不到夹的排最后 */
    if (folderRank) {
      bs = bs
        .map((b, i) => ({ b, i, r: folderRank.get(b.id) ?? Number.MAX_SAFE_INTEGER }))
        .sort((a, b) => a.r - b.r || a.i - b.i)
        .map((x) => x.b)
    }
    if (!descOrder) return bs
    /*
     * v0.7.13 倒序：
     *   · 卡片顺序反过来 = 命中数**少**的在前（原序是命中数降序）；v0.7.43 有文件夹排序时 = 组顺序整体反过来
     *   · **每个夹内的图片顺序也要反** —— 这一条是硬约束，不是顺手：
     *     App 的 activeList（= viewEntries）也跟着倒，双击缩略图时传的是**下标**（onOpen(index)），
     *     两边顺序不一致就会"点 A 打开 B"。两张表必须同口径。
     */
    return [...bs].reverse().map((b) => ({ ...b, entries: [...b.entries].reverse() }))
  }, [entries, tree, descOrder, folderRank])

  const inside = folderId === null ? null : buckets.find((b) => b.id === folderId)

  /* v0.7.69：主视图框选文件夹卡片（在空白处按下拖矩形；从卡片上按下仍是点击/拖拽）。
     hook 必须在下面所有 early-return 之前调用（hooks 数量不能随状态变）。 */
  const fvScrollRef = useRef<HTMLDivElement>(null)
  const marquee = useMarquee({
    containerRef: fvScrollRef,
    itemSelector: '.folder-card',
    idAttr: 'data-folder-id',
    keepEmptyId: true,
    getBaseIds: () => selectedFolderIds,
    onIds: (ids) => onFolderBoxSelect?.(ids),
    enabled: Boolean(onFolderBoxSelect) && folderId === null,
  })

  /* ── 进了文件夹，但筛选结果里已经没有这个夹（改了条件）→ 自动回主视图 ── */
  if (folderId !== null && !inside) {
    return (
      <div className="fv-bar">
        <span className="fv-path">这个文件夹里已经没有命中结果了</span>
        <button type="button" className="btn" onClick={onLeave}>
          返回文件夹
        </button>
      </div>
    )
  }

  if (inside) {
    return (
      <div className="fv" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div className="fv-bar">
          <button type="button" className="btn-ghost fv-back" onClick={onLeave} title="回到文件夹列表">
            ← 文件夹
          </button>
          <span className="fv-path" title={inside.path}>
            {inside.path}
          </span>
          <span className="fv-count">{inside.entries.length.toLocaleString()} 张命中</span>
        </div>
        <ImageGrid
          entries={inside.entries}
          fileServer={fileServer}
          size={gridSize}
          resetKey={resetKey}
          clickMode={clickMode}
          onOpen={onOpen}
          selectedIds={selectedIds}
          pickIds={pickIds}
          trashedIds={trashedIds}
          cutIds={cutIds}
          onSelect={onSelect}
          onContextMenu={onContextMenu}
          onEntryDragStart={onEntryDragStart}
          onBoxSelect={onEntryBoxSelect}
        />
      </div>
    )
  }

  /* ── 主视图：文件夹卡片 ── */
  const hint = clickMode === 'double' ? '双击进文件夹' : '单击进文件夹'
  const order = buckets.map((b) => b.id)
  const selSet = new Set(selectedFolderIds)
  /** 搬运单成员（v0.7.3）：夹内**全部**命中在挑选单里 → 实心；只有**部分** → 半透明 */
  const pickSet = new Set(pickIds)
  /** 选中的夹里一共多少张（跟随选择实时变，让用户知道「现在这批有多大」） */
  const selFiles = buckets.reduce((n, b) => (selSet.has(b.id) ? n + b.entries.length : n), 0)
  const selCount = buckets.filter((b) => selSet.has(b.id)).length

  return (
    <div className="grid-scroll fv-scroll" ref={fvScrollRef} onMouseDown={marquee.onMouseDown}>
      <MarqueeOverlay box={marquee.box} />
      <div className="fv-head">
        <span>
          筛选结果分布在 <b>{buckets.length.toLocaleString()}</b> 个文件夹 · 共 {entries.length.toLocaleString()} 张
        </span>
        <span className="hint">
          {selCount > 0 ? (
            <>
              已选 <b>{selCount}</b> 个文件夹 · {selFiles.toLocaleString()} 张
              <button type="button" className="btn-ghost fv-clear" onClick={onClearFolderSelect}>
                清空
              </button>
            </>
          ) : (
            `${hint} · Ctrl/Shift+单击只选文件夹`
          )}
        </span>
      </div>
      <div
        className="fv-grid"
        data-size={gridSize}
        style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${FV_COL_W[gridSize]}px, 1fr))` }}
      >
        {buckets.map((b) => {
          const covers = coverOf(b.entries, fileServer)
          const picked = selSet.has(b.id)
          const inPickAll = b.entries.length > 0 && b.entries.every((e) => pickSet.has(e.id))
          const inPickSome = !inPickAll && b.entries.some((e) => pickSet.has(e.id))
          /* v0.7.63：拖拽落点 —— 卡片本身是文件夹；b.id === ''（库根散图）换算成库根夹 id */
          const dropId = b.id || rootFolderId || ''
          const isDropTarget = Boolean(dropId) && dropTargetFolderId === dropId
          return (
            <button
              type="button"
              key={b.id || '__root__'}
              className={`folder-card${picked ? ' is-selected' : ''}${isDropTarget ? ' is-drop-target' : ''}`}
              data-folder-id={b.id}
              data-drop-folder={dropId || undefined}
              draggable={Boolean(onFolderDragStart) && Boolean(b.id)}
              onDragStart={(ev) => {
                // v0.7.67：文件夹卡片拖拽移动 —— 库根散图（b.id 为空）不是真文件夹，不可拖
                if (!onFolderDragStart || !b.id) {
                  ev.preventDefault()
                  return
                }
                // 拖已选中的卡片 = 整批已选文件夹（去掉空 id 的「库根散图」卡）；拖未选中的 = 只拖这一张（不改选择）
                const ids = picked ? selectedFolderIds.filter((x) => Boolean(x)) : [b.id]
                ev.dataTransfer.effectAllowed = 'move'
                ev.dataTransfer.setData(FOLDER_DRAG_MIME, String(ids.length))
                ev.dataTransfer.setData('text/plain', String(ids.length))
                onFolderDragStart(ids)
              }}
              aria-pressed={picked}
              title={`${b.path} · ${b.entries.length} 张\n${hint}；Ctrl+单击加减选、Shift+单击范围选（只选不进夹）`}
              onClick={(ev) => {
                // 带修饰键 = 纯选择，绝不进夹（否则想多选却一直被带进第一个夹）
                if (ev.ctrlKey || ev.metaKey) {
                  onFolderSelect(b.id, 'toggle', order)
                  return
                }
                if (ev.shiftKey) {
                  onFolderSelect(b.id, 'range', order)
                  return
                }
                onFolderSelect(b.id, 'replace', order)
                if (clickMode === 'single') onEnter(b.id)
              }}
              onDoubleClick={() => {
                if (clickMode === 'double') onEnter(b.id)
              }}
              onContextMenu={(ev) => {
                ev.preventDefault()
                ev.stopPropagation()
                onFolderMenu(ev, b)
              }}
            >
              <span className={`fc-mark${picked ? ' on' : ''}`} aria-hidden="true">
                {picked ? '✓' : ''}
              </span>
              {(inPickAll || inPickSome) && (
                <span
                  className={`pick-dot${inPickSome ? ' part' : ''}`}
                  data-pick={inPickSome ? 'part' : 'all'}
                  aria-hidden="true"
                />
              )}
              <span className={`fc-cover fc-cover-${Math.max(1, Math.min(4, covers.length))}`}>
                {covers.length > 0 ? (
                  covers.map((u, i) => <img key={i} src={u} alt="" loading="lazy" draggable={false} />)
                ) : (
                  <span className="fc-empty">{placeholderLabel(b.entries[0])}</span>
                )}
              </span>
              <span className="fc-foot">
                <span className="fc-name">{b.name}</span>
                <span className="fc-count">{b.entries.length.toLocaleString()}</span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
})
