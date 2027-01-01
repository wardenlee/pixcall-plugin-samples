/*
 * 图片网格 + 单图查看器（2026-10-22 重写）
 *
 * 修掉的老问题：
 *   · 换筛选结果后网格停在中段（滚动位置没归零）→ resetKey 变化时 scrollTop=0；
 *   · 重置签名太弱（首图+数量）→ 现在由 App 传入稳定 resetKey；
 *   · 查看器 index 越界时静默消失/诈尸 → Clamp + 由 App 兜底；
 *   · 视频/音频用 <img> 打开 → 黑屏 → 现在按 mediaType 选 <video>/<audio>；
 *   · 窗口按钮在这里另写一套（尺寸/颜色不一致）→ 统一用 <WindowControls>。
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { isAudio, isVideo, masterUrl, placeholderLabel, thumbUrl, type MediaEntry } from '../lib/media'
import { WindowControls } from './WindowControls'
import type { WindowStage } from '../hooks/useWindowStage'
import { MarqueeOverlay, useMarquee } from '../hooks/useMarquee'
import type { ClickMode } from '../lib/settings'

export type GridSize = 's' | 'm' | 'l'

const COL_W: Record<GridSize, number> = { s: 140, m: 220, l: 340 }
const PAGE = 300

/**
 * 选择语义（2026-11-27 v0.5.0 改）：
 *   replace = 单选替换（普通单击）
 *   toggle  = 加选 / 减选（Ctrl / ⌘ + 单击，不限张数）
 *   range   = 范围选（Shift + 单击，从锚点到当前）
 */
export type SelectMode = 'replace' | 'toggle' | 'range'

/** v0.7.63：拖拽图片卡片时写进 dataTransfer 的自定义类型（App 用它在 dragover/drop 时识别） */
export const ENTRY_DRAG_MIME = 'application/x-pixcall-entries'

/**
 * v0.7.73：图片网格右侧的悬浮「刻度导航」（参考图：竖排粗横线）。
 *   · 条数随内容屏数自适应：2–9 条（ceil(scrollHeight / clientHeight) 夹在 [2, 9]）；一屏放得下 / 不能滚动 → 不显示；
 *   · 点第 j 条 = 按比例滚到 (j/(n-1)) × 最大滚动距离（第 1 条=最顶、最后一条=最底）；
 *   · 按住横线上下拖动（移动超过 3px 才进入拖动）→ 按指针在整列里的纵向比例连续滚；
 *   · 当前条 = 按 scrollTop 比例四舍五入到最近刻度，紫色高亮、随滚动实时更新（rAF 节流）。
 * 放在 .grid-wrap（相对定位）里、不放进 .grid-scroll（否则会跟着内容滚走，也会被框选的 mousedown 捕获）。
 */
const RAIL_MAX = 9
function GridRail({ scrollerRef, deps }: { scrollerRef: React.RefObject<HTMLDivElement | null>; deps: string }) {
  const [info, setInfo] = useState({ n: 0, k: 0, max: 0 })
  const railRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ id: number; y: number; moved: boolean } | null>(null)
  /* 目标比例：点线/拖动后记住，若随后懒加载把内容撑高（scrollHeight 变了），按新 max 重落到同一比例，
     否则点最后一条 → 触发加载更多 → 又不在最底了。用户自己滚轮/拖滚动条/按键/触屏 → 清掉目标。 */
  const goalRef = useRef<number | null>(null)
  const lastMaxRef = useRef(-1)

  const measure = useCallback(() => {
    const el = scrollerRef.current
    if (!el) return
    const max = Math.max(0, el.scrollHeight - el.clientHeight)
    const prevMax = lastMaxRef.current
    lastMaxRef.current = max
    if (goalRef.current != null && max > 0 && max !== prevMax) {
      const t = Math.max(0, Math.min(max, Math.round(goalRef.current * max)))
      if (Math.abs(el.scrollTop - t) > 1) el.scrollTop = t
    }
    if (max <= 1 || el.clientHeight <= 0) {
      setInfo((p) => (p.n === 0 ? p : { n: 0, k: 0, max: 0 }))
      return
    }
    const n = Math.min(RAIL_MAX, Math.max(2, Math.ceil(el.scrollHeight / el.clientHeight)))
    const k = Math.min(n - 1, Math.max(0, Math.round((el.scrollTop / max) * (n - 1))))
    setInfo((p) => (p.n === n && p.k === k && p.max === max ? p : { n, k, max }))
  }, [scrollerRef])

  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    goalRef.current = null
    lastMaxRef.current = -1
    let raf = 0
    const onScroll = () => {
      if (raf) return
      raf = window.requestAnimationFrame(() => {
        raf = 0
        measure()
      })
    }
    const clearGoal = () => {
      goalRef.current = null
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    el.addEventListener('wheel', clearGoal, { passive: true })
    el.addEventListener('pointerdown', clearGoal)
    el.addEventListener('touchstart', clearGoal, { passive: true })
    el.addEventListener('keydown', clearGoal)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null
    if (ro) {
      ro.observe(el)
      const g = el.querySelector('.grid')
      if (g) ro.observe(g)
    }
    measure()
    return () => {
      el.removeEventListener('scroll', onScroll)
      el.removeEventListener('wheel', clearGoal)
      el.removeEventListener('pointerdown', clearGoal)
      el.removeEventListener('touchstart', clearGoal)
      el.removeEventListener('keydown', clearGoal)
      if (ro) ro.disconnect()
      if (raf) window.cancelAnimationFrame(raf)
    }
  }, [scrollerRef, measure, deps])

  const scrollTo = useCallback(
    (top: number) => {
      const el = scrollerRef.current
      if (!el) return
      const max = Math.max(0, el.scrollHeight - el.clientHeight)
      el.scrollTop = Math.max(0, Math.min(max, Math.round(top)))
    },
    [scrollerRef],
  )

  const { n, k, max } = info
  if (n < 2 || max <= 0) return null

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    dragRef.current = null
    try {
      railRef.current?.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }

  return (
    <div
      className="grid-rail"
      ref={railRef}
      data-grid-rail="1"
      data-rail-count={n}
      data-rail-active={k}
      role="group"
      aria-label="图片滚动定位刻度"
      onPointerMove={(e) => {
        const d = dragRef.current
        if (!d || d.id !== e.pointerId) return
        if (!d.moved && Math.abs(e.clientY - d.y) < 3) return
        d.moved = true
        const r = railRef.current?.getBoundingClientRect()
        if (!r || r.height <= 0) return
        const ratio = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))
        goalRef.current = ratio
        scrollTo(ratio * max)
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      {Array.from({ length: n }, (_, j) => (
        <button
          key={j}
          type="button"
          className={`grid-rail-line${j === k ? ' is-active' : ''}`}
          data-rail-line={j}
          data-rail-active={j === k ? '1' : '0'}
          aria-label={`定位到第 ${j + 1}/${n} 段`}
          aria-pressed={j === k}
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return
            e.preventDefault()
            dragRef.current = { id: e.pointerId, y: e.clientY, moved: false }
            try {
              railRef.current?.setPointerCapture(e.pointerId)
            } catch {
              /* ignore */
            }
            goalRef.current = j / (n - 1)
            scrollTo((j / (n - 1)) * max)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              goalRef.current = j / (n - 1)
              scrollTo((j / (n - 1)) * max)
            }
          }}
        >
          <span className="grid-rail-dot" />
        </button>
      ))}
    </div>
  )
}

/** 图片网格（增量渲染 + 换结果时归零） */
export const ImageGrid = memo(function ImageGrid({
  entries,
  fileServer,
  size,
  resetKey,
  clickMode = 'double',
  onOpen,
  selectedIds = [],
  pickIds = [],
  hidePickDots = false,
  trashedIds = [],
  cutIds = [],
  onSelect,
  onContextMenu,
  onFocusExit,
  onEntryDragStart,
  onBoxSelect,
}: {
  entries: MediaEntry[]
  fileServer: string
  size: GridSize
  /** 筛选 / 范围 / 数据批次变化时传一个新值，网格会重置滚动与已渲染数量 */
  resetKey: string
  /** 进单图的触发方式（设置里可改）：双击默认，单击为可选 */
  clickMode?: ClickMode
  onOpen: (index: number) => void
  /** 已选中的条目 id（顺序即角标序号；对比只取前 4 张） */
  selectedIds?: string[]
  /**
   * 已在挑选单里的 id（2026-12-02 v0.7.3）→ 卡片**左下角**打紫色圆形标记（v0.7.59 由红方块改来，
   * 与左上角序号圆章同尺寸 18px）。
   * 与左上角的数字序号是两件事：序号是"这次选了第几张"（改选择就变），
   * 圆点是"这张在挑选单里"（持久，直到清空挑选单）。
   */
  pickIds?: string[]
  /** v0.7.59：挑选单视图里每张本来就在单里，左下角圆点不再显示（传 true 关掉） */
  hidePickDots?: boolean
  /** 已移入回收站但还没刷新的 id → 整格变灰变暗，与正常图区分开 */
  trashedIds?: string[]
  /** v0.7.63：已剪切（Ctrl+X 待粘贴）的条目 → 整格半透明，粘贴后恢复 */
  cutIds?: string[]
  /** 单击 / Ctrl 单击 / Shift 单击 */
  onSelect?: (id: string, mode: SelectMode) => void
  /** 右键某一张（App 会先把它纳入选择再弹菜单） */
  onContextMenu?: (e: ReactMouseEvent, id: string) => void
  /**
   * v0.7.17：专注「看全部」时的退出钩子。传了它就代表"现在是专注状态"——
   * 这时候**单击只选中**（若单击就进看图，双击永远触发不了），**双击 = 退出专注**。
   * 想看大图走右键「打开看图」。不传（undefined）则完全维持原来的单击/双击语义。
   */
  onFocusExit?: () => void
  /**
   * v0.7.63：开始拖拽图片卡片 → 把这次要拖的条目 id 交给 App（已选中的那张 = 整批已选；未选中的 = 只拖它）。
   * 不传则卡片不可拖（比如挑选单里如果将来不让拖）。
   */
  onEntryDragStart?: (ids: string[]) => void
  /**
   * v0.7.69：框选 —— 在空白处/格子间隙按下拖出矩形，把所有与矩形相交的格子选出来；
   * 回传的是「最终选择集合」（已按 替换/加选/减选 与按下前快照合并好），调用方整体替换选择即可。
   * 不传则本网格不支持框选（挑选单等）。
   */
  onBoxSelect?: (ids: string[]) => void
}) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [limit, setLimit] = useState(PAGE)
  const [loaded, setLoaded] = useState<Record<string, true>>({})
  const [failed, setFailed] = useState<Record<string, true>>({})

  /* v0.7.69：框选（见 hooks/useMarquee） */
  const marquee = useMarquee({
    containerRef: scrollerRef,
    itemSelector: '.grid-cell',
    idAttr: 'data-entry-id',
    getBaseIds: () => selectedIds,
    onIds: (ids) => onBoxSelect?.(ids),
    enabled: Boolean(onBoxSelect),
  })

  const pickSet = useMemo(() => new Set(pickIds), [pickIds])
  const trashSet = useMemo(() => new Set(trashedIds), [trashedIds])
  const cutSet = useMemo(() => new Set(cutIds), [cutIds])

  useEffect(() => {
    setLimit(PAGE)
    /* v0.7.17：**不再清 loaded / failed**。
       这两张表按条目 id 记，换结果后旧 id 根本不渲染，留着无害；而清掉会引出一个真 bug ——
       见下面 bindImg 的注释（React 复用同一个 <img> 节点时 load 不会再触发，清了就补不回来）。
       这里只做「换结果后回到顶部」。 */
    const el = scrollerRef.current
    if (el) el.scrollTop = 0
  }, [resetKey])

  const onScroll = useCallback(() => {
    const el = scrollerRef.current
    if (!el) return
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 400) {
      setLimit((n) => (n >= entries.length ? n : n + PAGE))
    }
  }, [entries.length])

  const shown = useMemo(() => entries.slice(0, limit), [entries, limit])

  const markLoaded = useCallback((id: string) => setLoaded((p) => (p[id] ? p : { ...p, [id]: true })), [])
  const markFailed = useCallback((id: string) => setFailed((p) => (p[id] ? p : { ...p, [id]: true })), [])

  /**
   * v0.7.17：图片「亮起来」的兜底。
   *
   * 为什么需要：`.grid-img` 默认 `opacity: 0`，只有加上 `.is-loaded`（由 `onLoad` 标记）才显示。
   * 而 React 换结果时**会复用同一个 `<img>` DOM 节点**（key 是条目 id，同一批图顺序没变）。
   * 节点复用 + `src` 没变 → 浏览器不会再发 load 事件 → `onLoad` 永远不来 → 图就一直是灰块。
   * 实测（v0.7.17 退出专注后）：42 格里只有 14 格亮，其余 28 格 `naturalWidth` 明明是 480（早加载好了）。
   *
   * 所以在"节点挂上/被复用"的那一刻直接看一眼 `complete`：已经加载好的立刻标记。
   * `markLoaded` 是幂等的（已标记就返回同一个 state），不会触发无限重渲染。
   */
  const bindImg = useCallback(
    (id: string) => (el: HTMLImageElement | null) => {
      if (el && el.complete && el.naturalWidth > 0) markLoaded(id)
    },
    [markLoaded],
  )

  return (
    <div className="grid-wrap">
      <div className="grid-scroll" ref={scrollerRef} onScroll={onScroll} onMouseDown={marquee.onMouseDown}>
        <MarqueeOverlay box={marquee.box} />
      <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${COL_W[size]}px, 1fr))` }}>
        {shown.map((e, i) => {
          const src = thumbUrl(fileServer, e)
          const bad = Boolean(failed[e.id])
          const ok = Boolean(loaded[e.id])
          const selAt = selectedIds.indexOf(e.id)
          const dead = trashSet.has(e.id)
          const cut = cutSet.has(e.id)
          return (
            <button
              type="button"
              key={e.id}
              className={`grid-cell${selAt >= 0 ? ' is-selected' : ''}${dead ? ' is-trashed' : ''}${cut ? ' is-cut' : ''}`}
              data-entry-id={e.id}
              data-in-pick={pickSet.has(e.id) ? '1' : undefined}
              data-trashed={dead ? '1' : undefined}
              data-cut={cut ? '1' : undefined}
              draggable={Boolean(onEntryDragStart)}
              onDragStart={(ev) => {
                if (!onEntryDragStart) return
                // v0.7.63：拖已选中的一张 = 拖整批已选；拖未选中的 = 只拖这一张（不改选择）
                const ids = selectedIds.includes(e.id) ? selectedIds : [e.id]
                ev.dataTransfer.effectAllowed = 'copyMove'
                ev.dataTransfer.setData(ENTRY_DRAG_MIME, String(ids.length))
                ev.dataTransfer.setData('text/plain', String(ids.length))
                onEntryDragStart(ids)
              }}
              onClick={(ev) => {
                if (ev.ctrlKey || ev.metaKey) {
                  ev.preventDefault()
                  onSelect?.(e.id, 'toggle')
                  return
                }
                if (ev.shiftKey) {
                  ev.preventDefault()
                  onSelect?.(e.id, 'range')
                  return
                }
                // 单击=选中；「单击打开」模式下直接进图（选中改由 Ctrl+单击 / 右键触发）
                // v0.7.17：专注（看全部）中一律只选中 —— 双击才是退出，单击若先进图，双击永远到不了
                if (onFocusExit) {
                  onSelect?.(e.id, 'replace')
                  return
                }
                if (clickMode === 'single') onOpen(i)
                else onSelect?.(e.id, 'replace')
              }}
              onDoubleClick={() => {
                // v0.7.17：专注（看全部）中双击 = 退出专注、回到进之前的状态
                if (onFocusExit) {
                  onFocusExit()
                  return
                }
                if (clickMode === 'double') onOpen(i)
              }}
              onContextMenu={(ev) => {
                if (!onContextMenu) return
                ev.preventDefault()
                ev.stopPropagation()
                onContextMenu(ev, e.id)
              }}
              title={e.name || e.id}
            >
              {selAt >= 0 && <span className="pick-badge grid-badge-num">{selAt + 1}</span>}
              {/* v0.7.3：左下角红方块 = 在挑选单里（持久）；左上角蓝数字 = 这次选的第几张（临时） */}
              {pickSet.has(e.id) && !hidePickDots && <span className="pick-dot" aria-hidden="true" />}
              {dead && <span className="grid-dead">已删</span>}
              {src && !bad && (
                <img
                  className={`grid-img${ok ? ' is-loaded' : ''}`}
                  ref={bindImg(e.id)}
                  src={src}
                  alt={e.name || ''}
                  loading="lazy"
                  draggable={false}
                  onLoad={() => markLoaded(e.id)}
                  onError={() => markFailed(e.id)}
                />
              )}
              {(!src || bad) && <span className="grid-ph">{bad ? '缩略图不可用' : placeholderLabel(e)}</span>}
              {isVideo(e) && <span className="grid-badge">视频</span>}
            </button>
          )
        })}
      </div>
      {limit < entries.length && (
        <div className="loadmore">
          已显示 {limit.toLocaleString()} / {entries.length.toLocaleString()} 张 · 继续滚动加载
        </div>
      )}
      </div>
      <GridRail scrollerRef={scrollerRef} deps={`${resetKey}|${size}`} />
    </div>
  )
})

/** 单图查看器 */
export function ImageViewer({
  entries,
  fileServer,
  index,
  stage,
  supported,
  clickMode = 'double',
  onIndex,
  onClose,
  onCompare,
  onMaximize,
  onRestore,
  onCollapse,
  onCloseWindow,
  onContextMenu,
  trashed = false,
  infoPanel,
}: {
  entries: MediaEntry[]
  fileServer: string
  index: number
  stage: WindowStage
  supported: boolean
  /** 返回缩略图的触发方式：双击图片（默认）/ 单击图片 */
  clickMode?: ClickMode
  onIndex: (i: number) => void
  /** 关查看器、回网格 */
  onClose: () => void
  /** 打开对比选图（当前图预选） */
  onCompare: (id: string) => void
  onMaximize: () => void
  onRestore: () => void
  /** v0.7.34：收起成右下角小条（假最小化） */
  onCollapse: () => void
  onCloseWindow: () => void
  /**
   * 在图片区域右键（2026-12-02 v0.7.4）。作用对象永远是"当前正在看的这一张"，
   * 不是网格里的选中集合 —— 查看器里那套选择语义根本不成立。
   */
  onContextMenu?: (e: ReactMouseEvent, id: string) => void
  /** 当前这张已移入回收站、还没刷新 → 标题旁挂个标，菜单里"移入回收站"置灰 */
  trashed?: boolean
  /**
   * v0.7.8：右侧「文件信息」面板。由 App 组装好整块传进来 ——
   * 查看器只管腾出位置（body 左边、面板右边），不掺和面板内部的读/写逻辑。
   */
  infoPanel?: ReactNode
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const filmRef = useRef<HTMLDivElement>(null)
  const lockRef = useRef(false)
  const mediaRef = useRef<HTMLImageElement>(null)

  /* v0.7.26：Ctrl+滚轮放大**图片本身**（用户选定："只放大，不缩小" → 100%~800%，双击复位）。
     ★ 为什么不交给宿主做页面缩放：宿主的 Ctrl+滚轮是**整页**缩放（字和图一起变大、插件 UI 会变形），
       而且查看器里滚轮早就被 preventDefault 吃掉了，宿主根本收不到这个手势。
       这里只缩放 <img>（`transform: translate + scale`），容器和其余 UI 一个字不动。
     z = 1 表示"适应窗口"（object-fit: contain 的自然大小），不是原始像素 100%。 */
  const [view, setView] = useState({ z: 1, x: 0, y: 0 })

  const safeIndex = entries.length === 0 ? -1 : Math.min(Math.max(index, 0), entries.length - 1)
  const cur = safeIndex >= 0 ? entries[safeIndex] : null

  /** 把平移量夹回"内容边缘不露出空白"的范围（z<=1 一律归零） */
  const clampPan = useCallback((z: number, p: { x: number; y: number }) => {
    const el = mediaRef.current
    if (!el || z <= 1) return { x: 0, y: 0 }
    // offsetWidth/Height 是**未被 transform 影响**的布局尺寸，正好当基准
    const baseW = el.offsetWidth
    const baseH = el.offsetHeight
    const nw = el.naturalWidth
    const nh = el.naturalHeight
    if (!baseW || !baseH || !nw || !nh) return { x: 0, y: 0 }
    // object-fit: contain → 放大前图片实际显示尺寸
    const k = Math.min(baseW / nw, baseH / nh)
    const maxX = Math.max(0, (nw * k * z - baseW) / 2)
    const maxY = Math.max(0, (nh * k * z - baseH) / 2)
    return {
      x: Math.min(maxX, Math.max(-maxX, p.x)),
      y: Math.min(maxY, Math.max(-maxY, p.y)),
    }
  }, [])

  /** 按倍率缩放：下限 1（不缩小）、上限 8（800%）；缩小时顺手把平移夹回边界 */
  const zoomBy = useCallback(
    (factor: number) => {
      setView((v) => {
        const z = Math.min(8, Math.max(1, v.z * factor))
        if (Math.abs(z - v.z) < 0.0005) return v
        const p = clampPan(z, v)
        return { z, x: p.x, y: p.y }
      })
    },
    [clampPan],
  )

  const resetView = useCallback(() => setView({ z: 1, x: 0, y: 0 }), [])

  /** 换图就回到 100%：上一张放大了，下一张不该继承那个倍数（否则一进去就糊成一片） */
  useEffect(() => {
    setView({ z: 1, x: 0, y: 0 })
  }, [cur?.id])

  const go = useCallback(
    (delta: number) => {
      if (lockRef.current || entries.length === 0) return
      const next = safeIndex + delta
      if (next < 0 || next >= entries.length) return
      lockRef.current = true
      onIndex(next)
      window.setTimeout(() => (lockRef.current = false), 110)
    },
    [safeIndex, entries.length, onIndex],
  )

  useEffect(() => {
    boxRef.current?.focus({ preventScroll: true })
  }, [])

  /*
   * 键盘/滚轮回调一律从 ref 里取最新值，这个 effect 只在挂载时跑一次（2026-12-03 v0.7.8 修）。
   *
   * ★ 为什么不能把 go / onClose 写进依赖数组（踩过的坑，别再改回去）：
   *   App 里 onClose 是行内箭头函数，每次渲染都是新身份 → 依赖数组永远"变了" →
   *   这个 effect 每帧先 removeEventListener 再 addEventListener。而 App 的全局快捷键
   *   监听（同样挂在 window 上、且注册在本监听之后）在 Escape 时会 setSelection([])，
   *   触发一次**同步**重渲染。浏览器派发键盘事件时按"派发开始那一刻的监听器快照"遍历：
   *   旧监听已被移除（快照里跳过）、新监听不在快照里（不会被调）——Esc 就这样被静默吞掉，
   *   表现为"按了没反应，再按一次才行"。挂一次不动就没这问题。
   */
  const liveRef = useRef({ go, onClose, zoomBy })
  liveRef.current = { go, onClose, zoomBy }

  useEffect(() => {
    const el = boxRef.current
    const onWheel = (e: WheelEvent) => {
      /* v0.7.26：**Ctrl+滚轮 = 只放大图片**（100%→800%），不翻页。
         带 Ctrl 的分支必须排在"翻页"之前；而且必须 preventDefault —— 否则宿主会把这一手势
         当成整页缩放，插件 UI 跟着变形。鼠标不在看图区（比如右侧文件信息、胶片条）时不缩放，
         但仍吞掉这次 Ctrl+滚轮，免得误把整个插件缩了。 */
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        const t = e.target as HTMLElement | null
        if (!t || !t.closest('.viewer-body')) return
        if (e.deltaY === 0) return
        /* 只缩放**图片**：视频/音频不接缩放（mediaRef 只在 <img> 上挂），
           否则会出现"倍率胶囊亮着、画面却没动"的假反馈。 */
        if (!mediaRef.current) return
        // 每格（deltaY=±100）约 ×1.17 / ÷1.17；触控板小增量也按比例走
        liveRef.current.zoomBy(Math.exp(-e.deltaY * 0.0016))
        return
      }
      e.preventDefault()
      if (Math.abs(e.deltaY) < 4) return
      liveRef.current.go(e.deltaY > 0 ? 1 : -1)
    }
    const onKey = (e: KeyboardEvent) => {
      const { go: step, onClose: close } = liveRef.current
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') step(-1)
      /* v0.7.16：返回键从 Esc 改成 Esc 正下方那个键（键帽 ` ~ ·，Backquote）。
       *
       * 为什么换：Esc 在宿主那边还绑着「还原窗口」—— 单独看图时按一下 Esc，
       * 窗口退还原 + 图也退了，两件事一起发生，用户原话「同时绑定了还原窗口、返回 2 个功能」。
       * 把返回挪到 Backquote 之后，Esc 在插件里不再被吃，职责就分开了。
       * 只认 e.code（物理键位）：中文输入法下键帽上印的是「·」，e.key 会给 ` 或 ·，都对得上。
       * 带修饰键时不抢（Ctrl+` 之类留给别处）。 */
      else if (e.code === 'Backquote' || e.key === '`' || e.key === '·') {
        if (e.ctrlKey || e.metaKey || e.altKey) return
        /* 焦点在右侧「文件信息」的输入框里时，` 就是普通字符（改文件名时按到不该退出）。
           只给这一支加守卫：方向键维持原来的行为，免得顺手改出别的问题。 */
        const t = e.target as HTMLElement | null
        const tagName = t?.tagName
        if (tagName === 'INPUT' || tagName === 'TEXTAREA' || t?.isContentEditable) return
        e.preventDefault()
        close()
      }
      /* v0.7.21：空格 = 查看器的开关（网格里按空格打开看图，看图里按空格回网格）。
         ★ 三道守卫必须一起做，少一道就跟别的东西抢键：
         ① 焦点在文件名/描述框里 → 空格是打字，一律不拦（否则改名字时敲个空格图就没了）；
         ② 焦点在顶栏按钮/右栏标签上 → 空格是"按下那个按钮"，让给它；
         ③ 胶片条格子本身是 <button>（跟网格格子一样），点完焦点就落在上面 ——
            若一刀切让给按钮，空格在查看器里就永远用不上。所以 .film 里要放行。
         preventDefault 必须有：查看器是可滚容器，空格默认会往下滚一屏。 */
      else if (e.key === ' ') {
        if (e.ctrlKey || e.metaKey || e.altKey) return
        const t = e.target as HTMLElement | null
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
        const onBtn = t?.closest?.('button, a, [role="button"]')
        if (onBtn && !onBtn.closest('.film')) return
        e.preventDefault()
        if (e.repeat) return
        close()
      }
    }
    el?.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKey)
    return () => {
      el?.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  // 胶片条把当前项滚进可视区
  useEffect(() => {
    const strip = filmRef.current
    if (!strip) return
    const active = strip.querySelector<HTMLElement>('[data-active="1"]')
    active?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [safeIndex])

  if (!cur) return null

  const src = masterUrl(fileServer, cur)
  const filmStart = Math.max(0, safeIndex - 40)
  const filmEnd = Math.min(entries.length, safeIndex + 41)
  const film = entries.slice(filmStart, filmEnd)

  /* v0.7.26：放大后按住图片拖动看细节。
     拖拽的 move/up 挂在 window 上 —— 鼠标划出图片边界也不会断，拖完再把监听摘掉。
     注意不要在 pointerup 里再 setView 一次：那会让"最后一帧"跳一下。 */
  const onMediaPointerDown = (e: ReactPointerEvent<HTMLImageElement>) => {
    if (view.z <= 1) return
    e.preventDefault()
    const sx = e.clientX
    const sy = e.clientY
    const ox = view.x
    const oy = view.y
    const move = (ev: PointerEvent) => {
      setView((v) => {
        if (v.z <= 1) return v
        const p = clampPan(v.z, { x: ox + (ev.clientX - sx), y: oy + (ev.clientY - sy) })
        return { z: v.z, x: p.x, y: p.y }
      })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  return (
    <div className="viewer" data-entry-id={cur.id} ref={boxRef} tabIndex={-1}>
      <div className="viewer-bar">
        {/* v0.3.5：返回不再放左上角，改到右上角窗口图标组的最左侧（返回｜还原｜放大｜关闭） */}
        {/* 对比：留在左侧（与缩略图页工具栏的「对比」同侧），长文件名不会把它挤走 */}
        <button type="button" className="btn viewer-compare" onClick={() => onCompare(cur.id)} title="选 2-4 张图对比（当前图已预选）">
          对比
        </button>
        <span className="viewer-title">{cur.name || cur.id}</span>
        <span className="viewer-meta">
          {safeIndex + 1} / {entries.length}
        </span>
        {cur.imageWidth && cur.imageHeight && (
          <span className="viewer-meta">
            {cur.imageWidth}×{cur.imageHeight}
          </span>
        )}
        {trashed && <span className="viewer-meta viewer-trashed">已移入回收站</span>}
        {isVideo(cur) && <span className="viewer-meta">视频</span>}
        {isAudio(cur) && <span className="viewer-meta">音频</span>}
        {/* v0.7.26：放大后才出现 —— 既是倍率显示，也是"回到 100%"的按钮（双击图片同样复位） */}
        {view.z > 1 && (
          <button type="button" className="viewer-zoom" onClick={resetView} title="回到适应窗口（也可双击图片）">
            放大 {Math.round(view.z * 100)}%
          </button>
        )}
        <span className="viewer-hint">
          滚轮翻页 · Ctrl+滚轮 放大 · ← → 切换 · <kbd>空格</kbd> / <kbd>`</kbd> 返回 · {clickMode === 'single' ? '单击' : '双击'}图片返回
        </span>
        <WindowControls
          stage={stage}
          supported={supported}
          onRestore={onRestore}
          onMaximize={onMaximize}
          onCollapse={onCollapse}
          onClose={onCloseWindow}
          onBack={onClose}
          backTitle="返回网格（空格 / `）"
          theme="dark"
        />
      </div>

      {/* v0.7.8：中间区做成横向 flex —— 左边看图、右边文件信息（面板由 App 传进来，可为空） */}
      <div className="viewer-main">
        {/* 2026-11-27：单击空白不再退出（老行为会误关）；返回统一放在图片上（双击/单击取决于设置） */}
        {/* v0.7.4：图片区域右键 = 这张图的菜单（只给适用的项，见 lib/entryMenu.ts 的 buildViewerMenu） */}
        <div
          className="viewer-body"
          onContextMenu={(e) => {
            if (!onContextMenu) return
            e.preventDefault()
            e.stopPropagation()
            onContextMenu(e, cur.id)
          }}
        >
          {!src ? (
            <div className="viewer-empty">无法载入该文件</div>
          ) : isVideo(cur) ? (
            <video
              key={cur.id}
              className="viewer-media"
              src={src}
              controls
              autoPlay
              onClick={(e) => e.stopPropagation()}
            />
          ) : isAudio(cur) ? (
            <audio
              key={cur.id}
              style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', width: '60%' }}
              src={src}
              controls
              autoPlay
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <img
              key={cur.id}
              ref={mediaRef}
              className="viewer-media"
              src={src}
              alt={cur.name}
              draggable={false}
              style={{
                transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`,
                transformOrigin: 'center center',
                cursor: view.z > 1 ? 'grab' : 'default',
                touchAction: 'none',
              }}
              onPointerDown={onMediaPointerDown}
              onClick={(e) => {
                e.stopPropagation()
                // v0.7.26：放大状态下单击不退出 —— 否则想拖/想双击都会被"顺手关掉"
                if (view.z > 1) return
                if (clickMode === 'single') onClose()
              }}
              onDoubleClick={(e) => {
                e.stopPropagation()
                // v0.7.26：放大状态下双击 = 回到 100%（不关窗）；100% 时保持原来的"双击返回"
                if (view.z > 1) {
                  resetView()
                  return
                }
                if (clickMode === 'double') onClose()
              }}
            />
          )}
        </div>

        {infoPanel}
      </div>

      <div className="filmstrip" ref={filmRef} onClick={(e) => e.stopPropagation()}>
        {film.map((e, k) => {
          const i = filmStart + k
          const t = thumbUrl(fileServer, e)
          return (
            <button
              type="button"
              key={e.id}
              data-active={i === safeIndex ? '1' : undefined}
              className={`film${i === safeIndex ? ' on' : ''}`}
              onClick={() => onIndex(i)}
              title={e.name || e.id}
            >
              {t ? (
                <img
                  src={t}
                  alt=""
                  loading="lazy"
                  onError={(ev) => {
                    ev.currentTarget.style.visibility = 'hidden'
                  }}
                />
              ) : (
                <span>—</span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
