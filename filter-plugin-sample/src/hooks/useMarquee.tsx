/*
 * 框选（marquee / 橡皮筋选择）hook —— v0.7.69
 *
 * 用途：看图视图网格（.grid-cell）与文件夹视图主视图卡片（.folder-card）里，
 *       在「空白处 / 格子间隙」按下左键拖出矩形，把所有与矩形相交的格子/卡片选出来。
 *
 * 口径（2026-12-31 用户「都按推荐」）：
 *   · 只在容器内非格子/卡片/控件处按下才起框 —— 从格子/卡片上按下仍是原来的单击选中、
 *     拖拽移动（图片 v0.7.63 / 文件夹 v0.7.67）、双击进夹；单击空白（移动 < 4px）不改选择。
 *   · 普通拖 = 替换为框到的；Ctrl/⌘ + 拖 = 加选（并集）；Shift + 拖 = 减选。
 *   · 松手时一个都没框到 → 不改选择（还原成按下前的选择）；拖动中按 Esc → 取消并还原。
 *   · 拖动中实时回传（所见即所选）；拖到容器上下边缘自动滚动（滚出的新格子纳入计算）。
 *   · 只能框到当前已渲染的格子；拖出窗口松手按最后位置结算；窗口失焦按取消还原。
 *
 * 回传的是「最终集合」（已按模式与按下前的快照合并好），调用方只需要把选择整体替换成它。
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, RefObject } from 'react'

export interface MarqueeBox {
  left: number
  top: number
  width: number
  height: number
}

type MarqueeMode = 'replace' | 'add' | 'sub'

/** 起框的最小位移：小于它当「点了一下空白」处理（不改选择、不显示框） */
const DRAG_MIN = 4
/** 触发自动滚动的边缘距离（px）与每帧滚动量 */
const EDGE = 40
const SCROLL_STEP = 14

interface DragState {
  startX: number
  startY: number
  curX: number
  curY: number
  mode: MarqueeMode
  /** 按下那一刻的选择快照（拖拽中 live 回传会改选择，所以必须冻结一份） */
  base: string[]
  moved: boolean
  active: boolean
  raf: number
  lastKey: string
}

export function useMarquee({
  containerRef,
  itemSelector,
  idAttr,
  keepEmptyId = false,
  getBaseIds,
  onIds,
  enabled = true,
}: {
  /** 滚动容器（框只在它的范围内找格子；自动滚动也滚它） */
  containerRef: RefObject<HTMLElement | null>
  /** 命中元素选择器：'.grid-cell' / '.folder-card' */
  itemSelector: string
  /** 从命中元素上取 id 的属性名：'data-entry-id' / 'data-folder-id' */
  idAttr: string
  /** id 为空串时是否也算一个可选项（文件夹视图「库根散图」卡的 data-folder-id="" 也算） */
  keepEmptyId?: boolean
  /** 起框那一刻的「原选择」快照 */
  getBaseIds: () => string[]
  /** 选择集合变化（拖动中实时 / 松手结算 / Esc 或失焦还原 / 空框还原） */
  onIds: (ids: string[]) => void
  enabled?: boolean
}): {
  box: MarqueeBox | null
  dragging: boolean
  onMouseDown: (e: ReactMouseEvent) => void
} {
  const [box, setBox] = useState<MarqueeBox | null>(null)
  const [dragging, setDragging] = useState(false)
  const stateRef = useRef<DragState | null>(null)
  const optsRef = useRef({ containerRef, itemSelector, idAttr, keepEmptyId, getBaseIds, onIds })
  optsRef.current = { containerRef, itemSelector, idAttr, keepEmptyId, getBaseIds, onIds }

  /** 当前拖拽矩形（视口坐标，已归一化左<右、上<下） */
  const normOf = (s: DragState) => ({
    left: Math.min(s.startX, s.curX),
    top: Math.min(s.startY, s.curY),
    right: Math.max(s.startX, s.curX),
    bottom: Math.max(s.startY, s.curY),
  })

  /** 矩形与容器内当前已渲染的格子/卡片求交（DOM 顺序 = 列表顺序） */
  const collect = (s: DragState): string[] => {
    const c = optsRef.current.containerRef.current
    if (!c) return []
    const r = normOf(s)
    const out: string[] = []
    for (const el of Array.from(c.querySelectorAll<HTMLElement>(optsRef.current.itemSelector))) {
      const id = el.getAttribute(optsRef.current.idAttr)
      if (id === null) continue
      if (id === '' && !optsRef.current.keepEmptyId) continue
      const b = el.getBoundingClientRect()
      // 压线也算命中（>= / <=）
      if (b.right < r.left || b.left > r.right || b.bottom < r.top || b.top > r.bottom) continue
      out.push(id)
    }
    return out
  }

  /** 按模式把「框到的」合并进按下前的快照 */
  const combine = (s: DragState, boxed: string[]): string[] => {
    if (s.mode === 'add') {
      const seen = new Set(s.base)
      const out = [...s.base]
      for (const id of boxed) {
        if (!seen.has(id)) {
          seen.add(id)
          out.push(id)
        }
      }
      return out
    }
    if (s.mode === 'sub') {
      const rm = new Set(boxed)
      return s.base.filter((id) => !rm.has(id))
    }
    // replace：一个没框到 → 还原成按下前的选择（防手滑清空）
    return boxed.length > 0 ? boxed : s.base
  }

  const emit = (s: DragState, force = false) => {
    const next = combine(s, collect(s))
    const key = next.join('\u0001')
    if (!force && key === s.lastKey) return
    s.lastKey = key
    optsRef.current.onIds(next)
  }

  const onMouseDown = useCallback(
    (e: ReactMouseEvent) => {
      if (!enabled) return
      if (e.button !== 0) return
      const target = e.target as HTMLElement | null
      if (!target) return
      // 从格子 / 卡片 / 任何控件上按下：不归框选
      if (target.closest(itemSelector)) return
      if (target.closest('button,a,input,select,textarea,label')) return
      if (stateRef.current) return
      // 阻止拖拽时选中文字 / 抢焦点
      e.preventDefault()
      /* v0.7.69：冻结工具栏高度 —— 拖动中「选中数」一变，工具栏会多出「取消选择 / 加入挑选单」等按钮并换行，
         把网格/卡片区整体往下推（约 35px），拖框位置与已画出的矩形就错位了。拖动期间用 CSS 变量把工具栏
         卡在当前高度（body.is-marquee .toolbar），松手/取消再放开。 */
      const tb = document.querySelector('.toolbar') as HTMLElement | null
      if (tb && tb.offsetHeight > 0) document.body.style.setProperty('--marquee-tb-h', `${tb.offsetHeight}px`)
      const base = getBaseIds()
      const mode: MarqueeMode = e.ctrlKey || e.metaKey ? 'add' : e.shiftKey ? 'sub' : 'replace'
      const s: DragState = {
        startX: e.clientX,
        startY: e.clientY,
        curX: e.clientX,
        curY: e.clientY,
        mode,
        base,
        moved: false,
        active: true,
        raf: 0,
        lastKey: base.join('\u0001'),
      }
      stateRef.current = s

      const showBox = () => {
        const r = normOf(s)
        setBox({ left: r.left, top: r.top, width: r.right - r.left, height: r.bottom - r.top })
      }

      /** 每帧：靠近容器上下边缘就滚（滚出的新格子立刻纳入）；滚了或矩形变了就实时回传 */
      const tick = () => {
        if (!s.active) return
        const c = optsRef.current.containerRef.current
        if (c) {
          const cr = c.getBoundingClientRect()
          let dy = 0
          if (s.curY < cr.top + EDGE) dy = -SCROLL_STEP
          else if (s.curY > cr.bottom - EDGE) dy = SCROLL_STEP
          if (dy !== 0) {
            const before = c.scrollTop
            c.scrollTop = before + dy
            if (c.scrollTop !== before) {
              emit(s)
              return (s.raf = window.requestAnimationFrame(tick))
            }
          }
        }
        s.raf = window.requestAnimationFrame(tick)
      }

      const finish = (cancel: boolean) => {
        if (!s.active) return
        s.active = false
        stateRef.current = null
        if (s.raf) window.cancelAnimationFrame(s.raf)
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
        window.removeEventListener('keydown', onKey, true)
        window.removeEventListener('blur', onBlur)
        document.body.classList.remove('is-marquee')
        document.body.style.removeProperty('--marquee-tb-h')
        setDragging(false)
        setBox(null)
        if (!s.moved) return // 只是点了一下空白：不改选择
        if (cancel) {
          // 取消：还原成按下前的选择
          s.lastKey = s.base.join('\u0001')
          optsRef.current.onIds(s.base)
          return
        }
        // 松手结算：按最后位置重算一遍并强制回传（替换模式空框 → 还原；加/减模式 → 合并结果）
        emit(s, true)
      }

      const onMove = (ev: MouseEvent) => {
        if (!s.active) return
        s.curX = ev.clientX
        s.curY = ev.clientY
        if (!s.moved) {
          if (Math.abs(s.curX - s.startX) < DRAG_MIN && Math.abs(s.curY - s.startY) < DRAG_MIN) return
          s.moved = true
          setDragging(true)
          document.body.classList.add('is-marquee')
          s.raf = window.requestAnimationFrame(tick)
        }
        showBox()
        emit(s)
      }
      const onUp = (ev: MouseEvent) => {
        if (!s.active) return
        s.curX = ev.clientX
        s.curY = ev.clientY
        if (s.moved) showBox()
        finish(false)
      }
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key !== 'Escape' || !s.active) return
        // 拖动中按 Esc = 取消框选并还原选择；别再让全局 Esc（清空选中）接着跑
        ev.preventDefault()
        ev.stopImmediatePropagation()
        finish(true)
      }
      const onBlur = () => finish(true)

      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
      window.addEventListener('keydown', onKey, true)
      window.addEventListener('blur', onBlur)
    },
    [enabled, itemSelector, getBaseIds],
  )

  // 卸载时兜底清理（拖到一半组件被切走）
  useEffect(
    () => () => {
      const s = stateRef.current
      if (s) {
        s.active = false
        if (s.raf) window.cancelAnimationFrame(s.raf)
        stateRef.current = null
      }
      document.body.classList.remove('is-marquee')
      document.body.style.removeProperty('--marquee-tb-h')
    },
    [],
  )

  return { box, dragging, onMouseDown }
}

/** 拖动中框的渲染（固定定位、不挡鼠标） */
export function MarqueeOverlay({ box }: { box: MarqueeBox | null }) {
  if (!box) return null
  return (
    <div
      className="marquee-box"
      data-marquee="1"
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
    />
  )
}
