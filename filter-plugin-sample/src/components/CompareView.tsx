/*
 * 对比查看（2026-10-31）
 *
 *   · CompareView：全窗口覆盖层，并排显示 2/3/4 张图（等比完整显示，不缩放不拖动）；
 *   · ComparePicker：手动选图弹层，从「当前筛选结果」里勾 2-4 张；
 *   · 两者都不参与原有布局（fixed 覆盖），所以网格区 / 单图区的 x/y/宽/高不变。
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { isAudio, isVideo, masterUrl, thumbUrl, type MediaEntry } from '../lib/media'
import type { WindowStage } from '../hooks/useWindowStage'
import { IconArrowLeft } from './Icons'
import { WindowControls } from './WindowControls'

/** 对比层「当前格 + 可切换来源」——由 App 算好传进来（挑选单优先、其次文件夹、跳过其它格） */
export interface CompareNav {
  slot: number | null
  activeId: string | null
  sourceLabel: string
  candidates: MediaEntry[]
  /** 其它格正在显示的 id（缩略图栏里标灰禁用；滚轮自动跳过） */
  usedIds: string[]
  /** 当前图在 candidates 里的下标（0 基；-1 = 不在） */
  index: number
  kind: 'pick' | 'folder' | null
}

/** 对比查看覆盖层 */
export function CompareView({
  entries,
  fileServer,
  stage,
  supported,
  onRestore,
  onMaximize,
  onCollapse,
  onCloseWindow,
  onClose,
  nav,
  onActivateSlot,
  onStep,
  onPickCandidate,
  onCopyActiveTags,
  onPasteActiveTags,
}: {
  entries: MediaEntry[]
  fileServer: string
  stage: WindowStage
  supported: boolean
  onRestore: () => void
  onMaximize: () => void
  /** v0.7.34：收起成右下角小条（假最小化） */
  onCollapse: () => void
  /** 关闭插件窗口（右上角 ✕，与筛选页/单图页同源） */
  onCloseWindow: () => void
  /** 只关对比层、回原页面（返回箭头 / Esc） */
  onClose: () => void
  /** v0.7.51：当前格与切换来源（null = 还没激活 / 没有可切换来源） */
  nav: CompareNav | null
  onActivateSlot: (index: number) => void
  onStep: (dir: 1 | -1) => void
  onPickCandidate: (id: string) => void
  onCopyActiveTags: () => void
  onPasteActiveTags: () => void
}) {
  const cols = entries.length <= 2 ? 2 : entries.length === 3 ? 3 : 2
  const rootRef = useRef<HTMLDivElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const wheelAccRef = useRef(0)
  const wheelLockRef = useRef(0)
  const activeSlot = nav?.slot ?? null
  const activeId = nav?.activeId ?? null
  const candidates = nav?.candidates ?? []
  const usedIds = nav?.usedIds ?? []

  /* v0.7.19：M 也能退出对比（与「进入对比」同一个键，开关键）；Esc 原样不 preventDefault。
     v0.7.51：对比层里也接 Ctrl+Shift+C / V（复制/粘贴当前格那张图的全部标签）—— App 的全局键盘
     在 compareOpen 时会早退，所以这两条必须由本层自己接。 */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      const tag = t?.tagName
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || Boolean(t?.isContentEditable)
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && !inField) {
        const k = e.key.toLowerCase()
        if (k === 'c' || k === 'v') {
          e.preventDefault()
          e.stopPropagation()
          if (k === 'c') onCopyActiveTags()
          else onPasteActiveTags()
          return
        }
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
      if (inField) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key.toLowerCase() === 'm') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, onCopyActiveTags, onPasteActiveTags])

  /* v0.7.51：滚轮切换 —— 只有激活了某一格才生效；向下滚 = 下一张，向上 = 上一张。
     用原生监听（React 的 wheel 是被动的，preventDefault 拦不住页面滚动）；
     累加阈值 + 140ms 冷却，避免触控板一次轻扫连切好几张。 */
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (activeSlot == null) return
      if (!e.deltaY) return
      e.preventDefault()
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
      if (now - wheelLockRef.current < 140) {
        wheelAccRef.current = 0
        return
      }
      wheelAccRef.current += e.deltaY
      if (Math.abs(wheelAccRef.current) < 30) return
      const dir: 1 | -1 = wheelAccRef.current > 0 ? 1 : -1
      wheelAccRef.current = 0
      wheelLockRef.current = now
      onStep(dir)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [activeSlot, onStep])

  useEffect(() => {
    wheelAccRef.current = 0
  }, [activeSlot])

  /* 当前项变化时，把底栏缩略图滚到可见位置（不滚整个页面） */
  useEffect(() => {
    const strip = stripRef.current
    if (!strip || !activeId) return
    const cur = strip.querySelector<HTMLElement>('.compare-film-item.on')
    if (cur && typeof cur.scrollIntoView === 'function') {
      cur.scrollIntoView({ block: 'nearest', inline: 'center' })
    }
  }, [activeId, nav?.sourceLabel])

  const active = activeSlot != null && activeId != null
  const canMove = candidates.some((e) => e.id !== activeId && !usedIds.includes(e.id))

  return (
    <div className="compare" role="dialog" aria-label={`对比 ${entries.length} 张`} ref={rootRef}>
      <div className="compare-bar">
        <button type="button" className="compare-back" onClick={onClose} title="关闭对比（M / Esc）" aria-label="关闭对比">
          <IconArrowLeft />
        </button>
        <span className="compare-title">对比 {entries.length} 张</span>
        <span className="compare-names">
          {entries.map((e, i) => `${i + 1}. ${e.name || e.id}`).join('　')}
        </span>
        {/* v0.7.19：这儿原来只写「Esc 返回」，用户不知道 M 也能退 —— 两个键都写上；v0.7.51 补滚轮提示 */}
        <span className="compare-hint">点图后滚轮切换 · M / Esc 返回</span>
        <WindowControls
          stage={stage}
          supported={supported}
          onRestore={onRestore}
          onMaximize={onMaximize}
          onCollapse={onCollapse}
          onClose={onCloseWindow}
          theme="dark"
        />
      </div>

      <div className="compare-body">
        <div className="compare-grid" data-count={entries.length} style={{ ['--cmp-cols' as string]: String(cols) }}>
          {entries.map((e, i) => {
            const isActive = activeSlot === i
            return (
              <figure
                className={`compare-cell${isActive ? ' is-active' : ''}`}
                key={e.id}
                data-index={i + 1}
                data-id={e.id}
                data-compare-active={isActive ? '1' : '0'}
                onClick={() => onActivateSlot(i)}
                title="点击选中这格：之后滚轮上下可换它的图（也可点底部缩略图）"
              >
                <img src={masterUrl(fileServer, e) ?? ''} alt={e.name || e.id} draggable={false} />
                {isActive && <span className="compare-active-tag">当前 · 滚轮切换</span>}
                <figcaption>
                  <b>{i + 1}</b>
                  <span className="compare-name" title={e.name || e.id}>
                    {e.name || e.id}
                  </span>
                  {e.imageWidth && e.imageHeight ? (
                    <span className="compare-size">
                      {e.imageWidth}×{e.imageHeight}
                    </span>
                  ) : null}
                </figcaption>
              </figure>
            )
          })}
        </div>
      </div>

      {/* v0.7.51：底部缩略图栏 —— 没激活时给提示；激活后显示当前格的来源列表（当前高亮、其它格在用的标灰禁用） */}
      <div className={`compare-film${active ? '' : ' is-idle'}`} data-compare-film="1">
        {!active ? (
          <div className="compare-film-idle">
            点一张图选中它，然后滚轮上下切换：优先在「挑选单」里换，不在挑选单就在它「所在文件夹」里换；下方缩略图也能直接点
          </div>
        ) : (
          <>
            <div className="compare-film-head">
              <span className="compare-film-source">{nav?.sourceLabel || '没有可切换的来源'}</span>
              {candidates.length > 0 && (
                <span className="compare-film-pos">
                  {Math.max(1, (nav?.index ?? -1) + 1)} / {candidates.length}
                </span>
              )}
              <span className="compare-film-tip">
                {candidates.length <= 1
                  ? '没有可切换的其它图'
                  : canMove
                    ? '滚轮上下切换 · 点缩略图直达'
                    : '其它可切换的图已在对比格中'}
              </span>
            </div>
            <div className="compare-film-strip" ref={stripRef}>
              {candidates.map((e) => {
                const cur = e.id === activeId
                const used = usedIds.includes(e.id)
                const t = thumbUrl(fileServer, e)
                return (
                  <button
                    type="button"
                    key={e.id}
                    className={`compare-film-item${cur ? ' on' : ''}${used ? ' is-used' : ''}`}
                    data-id={e.id}
                    disabled={used && !cur}
                    aria-current={cur ? 'true' : undefined}
                    title={used ? '已在其它对比格中（跳过）' : `${e.name || e.id}${cur ? '（当前）' : ''}`}
                    onClick={() => {
                      if (!cur) onPickCandidate(e.id)
                    }}
                  >
                    {t ? <img src={t} alt="" loading="lazy" draggable={false} /> : <span className="compare-film-ph">—</span>}
                    {cur && <span className="compare-film-cur">当前</span>}
                  </button>
                )
              })}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** 手动选图（2-4 张）弹层 */
export function ComparePicker({
  entries,
  fileServer,
  preselect,
  onCancel,
  onConfirm,
}: {
  entries: MediaEntry[]
  fileServer: string
  /** 预选（从单图页进来时=当前图） */
  preselect: string[]
  onCancel: () => void
  onConfirm: (ids: string[]) => void
}) {
  const images = useMemo(() => entries.filter((e) => !isVideo(e) && !isAudio(e)), [entries])
  const idSet = useMemo(() => new Set(images.map((e) => e.id)), [images])
  const [sel, setSel] = useState<string[]>(() => preselect.filter((id) => idSet.has(id)).slice(0, 4))
  const [limit, setLimit] = useState(300)
  const scrollerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCancel()
      } else if (e.key === 'Enter' && sel.length >= 2) {
        e.stopPropagation()
        onConfirm(sel)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [sel, onCancel, onConfirm])

  const toggle = (id: string) => {
    setSel((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      if (prev.length >= 4) return prev
      return [...prev, id]
    })
  }

  const onScroll = () => {
    const el = scrollerRef.current
    if (!el) return
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 300) {
      setLimit((n) => (n >= images.length ? n : n + 300))
    }
  }

  const shown = images.slice(0, limit)

  return (
    <div className="picker-mask" onClick={onCancel}>
      <div className="picker" role="dialog" aria-label="选择对比图片" onClick={(e) => e.stopPropagation()}>
        <div className="picker-head">
          <b>选择对比图片</b>
          <span className="hint">
            已选 {sel.length} / 4 · 当前结果 {images.length.toLocaleString()} 张
          </span>
          <button type="button" className="picker-x" onClick={onCancel} aria-label="取消">
            ✕
          </button>
        </div>

        <div className="picker-grid" ref={scrollerRef} onScroll={onScroll}>
          {shown.map((e) => {
            const at = sel.indexOf(e.id)
            const t = thumbUrl(fileServer, e)
            return (
              <button
                type="button"
                key={e.id}
                data-id={e.id}
                className={`picker-thumb${at >= 0 ? ' on' : ''}`}
                onClick={() => toggle(e.id)}
                title={e.name || e.id}
                aria-pressed={at >= 0}
              >
                {t ? <img src={t} alt="" loading="lazy" draggable={false} /> : <span className="picker-ph">—</span>}
                {at >= 0 && <span className="pick-badge">{at + 1}</span>}
                <span className="picker-name">{e.name || e.id}</span>
              </button>
            )
          })}
          {limit < images.length && (
            <div className="picker-more">已显示 {limit.toLocaleString()} / {images.length.toLocaleString()} · 继续滚动加载</div>
          )}
        </div>

        <div className="picker-foot">
          <span className="hint">点缩略图勾选，最多 4 张；至少 2 张才能对比</span>
          <button type="button" className="btn" onClick={onCancel}>
            取消
          </button>
          <button type="button" className="btn-primary" disabled={sel.length < 2} onClick={() => onConfirm(sel)}>
            开始对比（{sel.length}）
          </button>
        </div>
      </div>
    </div>
  )
}
