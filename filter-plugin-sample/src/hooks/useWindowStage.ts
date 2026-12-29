/*
 * 窗口控制：普通 / 最大化（resized） / 收起小条（collapsed）
 *
 * 2026-10-23 修（宿主源码确认，app/js/main/main.js 的 open-plugin-window / XU）：
 *   BrowserWindow({ frame:false, fullscreenable: (window.fullscreen||window.fullscreenable)===true, ... })
 *   ⇒ manifest 不写 fullscreenable 时，宿主把窗口设成 **fullscreenable:false**，浏览器 Fullscreen API 被禁。
 *   修复：manifest 的 window 里加 `"fullscreenable": true`（已加）。
 *
 * ★ 2026-12-16 v0.7.30：**普通最大化 与 满屏 拆成两条路** → v0.7.32 又整条拆掉满屏路：
 *   所有视图点右上角 □ 都走**普通最大化**：`moveTo(0,0)` + `resizeTo(availWidth, availHeight)`，
 *   即铺到「屏幕可用区」（任务栏以上那块），**任务栏照常露在下面**；不再调 requestFullscreen。
 *   宿主给插件窗口写死 `maximizable:false`、也不开放 window.minimize/hide（只开放 window.close），
 *   所以「最大化」只能自己算尺寸来铺。
 *
 * ★ 2026-12-16 v0.7.34（用户选 B + C）：
 *   B「收起成小条」（**假最小化**，不是系统最小化 —— 宿主不开放真最小化）：
 *     · 点右上角「收起」（短横线图标）→ 窗口缩成 360×32 的小条（v0.7.36 由 48 压到 1 行高），停在屏幕可用区**右下角**
 *       （离右边缘、任务栏上沿各 12px）；
 *     · 小条只留：图标 + 「Pixcall 增强筛选」+「展开」+ 关闭 ✕；
 *     · 点「展开」→ 回到收起前的位置和大小（收起前是最大化态 → 展开后仍是最大化态）。
 *   C 记住上次窗口位置大小：
 *     · 存在宿主 storage 的 `win-bounds.0734`：`{ x, y, w, h, maximized }`；
 *     · 关窗（点 ✕ / 窗口被关）时存下；最大化/还原/收起/展开当下也存一次；
 *       平时窗口被手动拖动/改大小靠 1.2 秒轮询 + resize 防抖跟上（宿主没给 move 事件）；
 *     · 下次打开自动还原：上次关在最大化 → 直接按最大化开；上次关在收起小条 → 按收起前的位置大小正常开；
 *       存的位置如果超出屏幕可用区（换过显示器 / 分辨率变小）→ 拉回屏内；
 *     · 收起小条的尺寸本身**不**存成下次打开的窗口大小。
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import pixcall from 'pixcall'

export type WindowStage = 'normal' | 'resized'

export interface WindowStageApi {
  stage: WindowStage
  supported: boolean
  /** 是否处于「收起成小条」态（由 App 负责渲染小条界面） */
  collapsed: boolean
  /** 普通最大化：铺到任务栏以上那块（**留出任务栏**）；所有视图统一用这一个 */
  maximize: () => Promise<void>
  restore: () => Promise<void>
  /** 收起成右下角小条（不弹提示；收起前的位置/大小会被记住，等「展开」用） */
  collapse: () => Promise<void>
  /** 从小条展开：回到收起前的位置与大小（含最大化态） */
  expand: () => Promise<void>
  closeWindow: () => void
}

const DEFAULT_W = 1180
const DEFAULT_H = 820
/** 收起小条的尺寸，以及离屏幕可用区右边缘 / 下边缘（任务栏上沿）的间距 */
const MINI_W = 360
/* v0.7.36：小条高度 48 → 32（用户真机反馈 48 仍有 3 行高，压到 1 行） */
const MINI_H = 32
const MINI_EDGE = 12
/** 正常窗口的最小尺寸：与 manifest 的 min_width / min_height 一致（为了让小条能缩到 360×32 而下调） */
const MIN_W = 360
const MIN_H = 32
/** 上次窗口位置/大小（v0.7.34 记住窗口位置与大小） */
const WIN_BOUNDS_KEY = 'win-bounds.0734'

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

interface Bounds {
  x: number
  y: number
  w: number
  h: number
}

interface WinRecord extends Bounds {
  maximized: boolean
}

function currentBounds(): Bounds {
  const x = Number.isFinite(window.screenX) ? window.screenX : 0
  const y = Number.isFinite(window.screenY) ? window.screenY : 0
  const w = window.outerWidth > 0 ? window.outerWidth : DEFAULT_W
  const h = window.outerHeight > 0 ? window.outerHeight : DEFAULT_H
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function parseRecord(raw: string | null): WinRecord | null {
  if (!raw) return null
  try {
    const o = JSON.parse(raw) as Partial<WinRecord> | null
    if (!o || !isFiniteNum(o.x) || !isFiniteNum(o.y) || !isFiniteNum(o.w) || !isFiniteNum(o.h)) return null
    if (!(o.w > 0) || !(o.h > 0)) return null
    return {
      x: Math.round(o.x),
      y: Math.round(o.y),
      w: Math.round(o.w),
      h: Math.round(o.h),
      maximized: o.maximized === true,
    }
  } catch {
    return null
  }
}

/** 拉回屏幕可用区：宽高不超出可用区，左上角不跑到屏幕外（v0.7.34「位置超出屏幕就拉回屏内」） */
function clampToWorkArea(b: Bounds): Bounds {
  const aw = window.screen?.availWidth ?? 0
  const ah = window.screen?.availHeight ?? 0
  if (!(aw > 0 && ah > 0)) return b
  const w = Math.min(Math.max(MIN_W, Math.round(b.w)), aw)
  const h = Math.min(Math.max(MIN_H, Math.round(b.h)), ah)
  const x = Math.min(Math.max(0, Math.round(b.x)), Math.max(0, aw - w))
  const y = Math.min(Math.max(0, Math.round(b.y)), Math.max(0, ah - h))
  return { x, y, w, h }
}

export function useWindowStage(notify: (msg: string) => void, autoExpandOnFocus = false): WindowStageApi {
  const [stage, setStage] = useState<WindowStage>('normal')
  const [supported, setSupported] = useState(true)
  const [collapsed, setCollapsed] = useState(false)
  const stageRef = useRef<WindowStage>('normal')
  const collapsedRef = useRef(false)
  /** 最大化前的位置与大小（「还原」用）；null = 没记到 */
  const savedRef = useRef<Bounds | null>(null)
  /** 收起前的位置与大小（普通态展开用）+ 收起前是不是最大化态 */
  const preCollapseRef = useRef<{ bounds: Bounds; wasResized: boolean } | null>(null)
  /** 最近一次写进 storage 的记录（内容相同就不重复写） */
  const lastWrittenRef = useRef<string | null>(null)
  /** 启动还原读完了才允许「按当前窗口写记录」，避免把默认值盖掉上次存的 */
  const boundsReadyRef = useRef(false)
  /** v0.7.58：最近一次在迷你条里按下指针的时间 —— 用来区分「从任务栏点回来」和「点小条自己的按钮」 */
  const miniPointerRef = useRef(0)

  const applyStage = useCallback((s: WindowStage) => {
    stageRef.current = s
    setStage(s)
  }, [])

  const writeRecord = useCallback((rec: WinRecord) => {
    const s = JSON.stringify({
      x: Math.round(rec.x),
      y: Math.round(rec.y),
      w: Math.round(rec.w),
      h: Math.round(rec.h),
      maximized: rec.maximized === true,
    })
    if (lastWrittenRef.current === s) return
    lastWrittenRef.current = s
    try {
      void pixcall.storage.set(WIN_BOUNDS_KEY, s).catch(() => {
        /* 存不下不影响窗口操作 */
      })
    } catch {
      /* ignore */
    }
  }, [])

  /** 铺到「屏幕可用区」（任务栏以外那块）并把左上角贴 (0,0)；到位了返回 true */
  const fillWorkArea = useCallback(async (): Promise<boolean> => {
    const availW = window.screen?.availWidth ?? 0
    const availH = window.screen?.availHeight ?? 0
    if (!(availW > 0 && availH > 0)) return false
    try {
      window.moveTo(0, 0)
      window.resizeTo(availW, availH)
    } catch {
      return false
    }
    await wait(150)
    return Math.abs(window.outerWidth - availW) <= 3 && Math.abs(window.outerHeight - availH) <= 3
  }, [])

  /* ══ C：启动时按上次记下的位置/大小还原（v0.7.34） ══ */
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const raw = await pixcall.storage.get(WIN_BOUNDS_KEY)
        if (cancelled) return
        const rec = parseRecord(raw)
        if (!rec) return
        if (collapsedRef.current || stageRef.current !== 'normal') return
        if (rec.maximized) {
          const saved: Bounds = { x: rec.x, y: rec.y, w: rec.w, h: rec.h }
          savedRef.current = saved
          const ok = await fillWorkArea()
          if (cancelled) return
          if (ok && stageRef.current === 'normal' && !collapsedRef.current) {
            applyStage('resized')
            lastWrittenRef.current = JSON.stringify({ ...saved, maximized: true })
            return
          }
          savedRef.current = null
          if (stageRef.current !== 'normal' || collapsedRef.current) return
        }
        const b = clampToWorkArea(rec)
        try {
          window.resizeTo(b.w, b.h)
          window.moveTo(b.x, b.y)
        } catch {
          /* ignore */
        }
      } catch {
        /* 存储读不到 / 内容坏了：按默认窗口开，不提示 */
      } finally {
        boundsReadyRef.current = true
      }
    })()
    return () => {
      cancelled = true
    }
  }, [fillWorkArea, applyStage])

  /* ══ C：平时跟着窗口变化存（手动拖动/改大小时；宿主没有 move 事件，用轮询 + resize 防抖） ══ */
  useEffect(() => {
    let timer = 0
    const saveNormal = () => {
      if (!boundsReadyRef.current || collapsedRef.current || stageRef.current !== 'normal') return
      writeRecord({ ...currentBounds(), maximized: false })
    }
    const onResize = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(saveNormal, 350)
    }
    const onUnload = () => {
      if (!boundsReadyRef.current || collapsedRef.current) return
      if (stageRef.current === 'resized') {
        const s = savedRef.current
        writeRecord(s ? { ...s, maximized: true } : { ...currentBounds(), maximized: true })
      } else {
        writeRecord({ ...currentBounds(), maximized: false })
      }
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('beforeunload', onUnload)
    window.addEventListener('pagehide', onUnload)
    const iv = window.setInterval(saveNormal, 1200)
    return () => {
      window.clearTimeout(timer)
      window.clearInterval(iv)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('beforeunload', onUnload)
      window.removeEventListener('pagehide', onUnload)
    }
  }, [writeRecord])

  /** 普通最大化（所有视图统一）：铺满任务栏以上，任务栏露着 */
  const maximize = useCallback(async () => {
    if (collapsedRef.current || stageRef.current !== 'normal') return

    const pre = currentBounds()
    savedRef.current = pre
    const ok = await fillWorkArea()
    if (ok) {
      applyStage('resized')
      writeRecord({ ...pre, maximized: true })
      return // 用户 2026-12-16：最大化不要弹提示
    }

    savedRef.current = null
    setSupported(false)
    notify('此窗口不允许程序化最大化：请拖动窗口边缘调整，或重启 Pixcall 后再试（已记录到诊断）')
  }, [fillWorkArea, notify, applyStage, writeRecord])

  const restore = useCallback(async () => {
    if (collapsedRef.current || stageRef.current !== 'resized') return
    const s = savedRef.current
    const target: Bounds = s
      ? { ...s }
      : { x: Math.round(window.screenX || 0), y: Math.round(window.screenY || 0), w: DEFAULT_W, h: DEFAULT_H }
    try {
      if (s) {
        window.resizeTo(s.w, s.h)
        window.moveTo(s.x, s.y)
      } else {
        window.resizeTo(DEFAULT_W, DEFAULT_H)
      }
    } catch {
      /* ignore */
    }
    savedRef.current = null
    applyStage('normal')
    writeRecord({ ...target, maximized: false })
  }, [applyStage, writeRecord])

  /** B：收起成右下角小条（假最小化；不弹提示） */
  const collapse = useCallback(async () => {
    if (collapsedRef.current) return
    const nowStage = stageRef.current
    const cur = currentBounds()
    if (nowStage === 'resized') {
      // 记录保持「收起前是最大化」：下次打开仍按最大化开；展开时重新铺满可用区
      const s = savedRef.current
      writeRecord({ ...(s ?? cur), maximized: true })
    } else {
      // 记录保持收起前的正常位置大小：下次打开按这个正常开（不存小条坐标）
      writeRecord({ ...cur, maximized: false })
    }
    preCollapseRef.current = { bounds: { ...cur }, wasResized: nowStage === 'resized' }
    const aw = window.screen?.availWidth ?? 0
    const ah = window.screen?.availHeight ?? 0
    const x = aw > 0 ? Math.max(0, aw - MINI_W - MINI_EDGE) : cur.x
    const y = ah > 0 ? Math.max(0, ah - MINI_H - MINI_EDGE) : cur.y
    collapsedRef.current = true
    try {
      window.resizeTo(MINI_W, MINI_H)
      window.moveTo(x, y)
    } catch {
      /* ignore */
    }
    setCollapsed(true)
  }, [writeRecord])

  /** B：从小条展开 → 回到收起前的位置与大小（含最大化态） */
  const expand = useCallback(async () => {
    if (!collapsedRef.current) return
    const pre = preCollapseRef.current
    collapsedRef.current = false
    if (pre?.wasResized) {
      const aw = window.screen?.availWidth ?? 0
      const ah = window.screen?.availHeight ?? 0
      if (aw > 0 && ah > 0) {
        try {
          window.moveTo(0, 0)
          window.resizeTo(aw, ah)
        } catch {
          /* ignore */
        }
      }
    } else if (pre) {
      try {
        window.resizeTo(pre.bounds.w, pre.bounds.h)
        window.moveTo(pre.bounds.x, pre.bounds.y)
      } catch {
        /* ignore */
      }
    }
    setCollapsed(false)
  }, [])

  /* v0.7.58 / v0.7.62：收起成小条后「点任务栏一步还原」的实验行为。
     ★ v0.7.62 默认**关闭**（autoExpandOnFocus=false，不挂任何 focus/visibilitychange 监听）：
       插件窗口在宿主 manifest 里是 modal:false、无 parent 的独立顶层窗口，Windows 在主程序最小化、
       切窗、任务栏切换甚至完全无操作时都可能把 focus 递给这枚 360×32 的小条；
       v0.7.58 只要「拿到 focus / 重新可见」就 expand()，于是小条会自己弹回收起前的最大化窗口。
       现在默认改为：点小条任意处一步展开（App.tsx 的 .mini-bar onClick），不再被系统焦点牵着走。
       若用户在设置里显式开启 taskbarAutoExpand，才恢复监听，并加严守卫：
       必须经历过真实 blur→focus、回调时窗口确实可见且有焦点、且最近 900ms 没戳过小条本身。 */
  useEffect(() => {
    if (!autoExpandOnFocus || !collapsed) return
    let timer = 0
    let hadBlur = false
    const onPointerDown = (ev: Event) => {
      const t = ev.target
      if (t instanceof Element && t.closest('.mini-bar')) miniPointerRef.current = Date.now()
    }
    const onBlur = () => {
      hadBlur = true
    }
    const tryExpand = () => {
      if (!collapsedRef.current || !hadBlur) return
      hadBlur = false
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (!collapsedRef.current) return
        if (document.hidden || !document.hasFocus()) return
        if (Date.now() - miniPointerRef.current < 900) return
        void expand()
      }, 160)
    }
    const onVisibility = () => {
      if (!document.hidden) tryExpand()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', tryExpand)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', tryExpand)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [autoExpandOnFocus, collapsed, expand])

  const closeWindow = useCallback(() => {
    if (boundsReadyRef.current && !collapsedRef.current) {
      if (stageRef.current === 'resized') {
        const s = savedRef.current
        writeRecord(s ? { ...s, maximized: true } : { ...currentBounds(), maximized: true })
      } else {
        writeRecord({ ...currentBounds(), maximized: false })
      }
    }
    void pixcall.window.close()
  }, [writeRecord])

  return { stage, supported, collapsed, maximize, restore, collapse, expand, closeWindow }
}
