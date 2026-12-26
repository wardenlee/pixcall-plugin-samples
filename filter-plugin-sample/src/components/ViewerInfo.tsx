/*
 * 单图查看器右侧「文件信息」面板（2026-12-03 v0.7.8）
 *
 * 需求来源（用户原话要点）：单图看图时右侧复现主界面的文件信息，并互通 ——
 *   ① 文件名可即时编辑、自动保存
 *   ② 所在文件夹，点击跳进去
 *   ③ 标签，点右侧 × 一步移除
 *   ④ 描述可即时编辑、自动保存
 *   ⑤ 基本信息
 *
 * 边界（已在需求确认时讲明，代码里也照这个口径实现）：
 *   · 这不是宿主那个面板 —— 宿主的面板是它自己画的，插件在 iframe 里做不到像素级复刻，
 *     这里是"功能对齐、样子自建"。
 *   · 宿主主界面**不会自动刷新**（SDK 没有变更事件、也没有 refresh 调用）。数据层面是同一份，
 *     但要看到变化，用户得切走再回来。
 *   · 移除标签是"读出剩余全量再整体写回"，没有 removeTag 接口（见 lib/entryDetail.ts 注释）。
 *
 * 组件只负责"输入与显示"，写库时机交给 App（一个 800ms 防抖 + 失焦立即写）。
 * 这样切图/关查看器时 App 能把没写完的改动 flush 掉，不会因为组件卸载而丢。
 *
 * ── 2026-12-06 v0.7.18：右侧信息自适应高度 ──
 * 用户原话：「右侧的信息都自适应高度，右下角的基本信息可以贴底。现在的描述文本框内
 * 信息有折叠，可以适度展开」。落地口径（用户逐项确认）：
 *   ① 前 4 段（文件名/文件夹/标签/描述）按内容自然长高，不再固定死；
 *   ② 文件名从单行 input 换成**会自动换行的多行框**；
 *   ③ 描述框**自动长高**，长到约 240px 才在框内滚动（原来是写死 88px，早就折着）；
 *   ④ 第 5 段「基本信息」跟着往下走，**内容少时沉到面板最底部**（详见 .vinfo-sec-kv）。
 * 只改"长多高 / 摆哪儿"，写库逻辑（防抖、失焦写、Esc 撤销、拖动改宽）一个字没动。
 */

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { fmtSize, fmtTime, type EntryDetail } from '../lib/entryDetail'
import type { MediaEntry } from '../lib/media'

/* ── 自动长高（v0.7.18）──
   为什么用 JS 量，不用纯 CSS：
   · `field-sizing: content` 只有很新的 Chromium 认，宿主内嵌的 Electron 版本不由我们定；
   · `calc(1lh * N)` 在不认 `lh` 的老内核里整条声明失效，直接退化成默认高度。
   所以老实量 scrollHeight：给个下限（至少 N 行）、给个上限（超过就框内滚动），
   中间这段内容多高就多高。

   `.vinfo-input` 是 `box-sizing: border-box`，`style.height` 写的是"含边框的总高"，
   而 `scrollHeight` 不含边框 —— 所以这边要把上下边框补回去。 */
const NAME_MAX_PX = 108 // 文件名最多长到约 5 行，再长就框内滚动
const DESC_MAX_PX = 240 // 描述上限（用户指定「约 240px」）

function grow(el: HTMLTextAreaElement | null, minLines: number, maxPx: number) {
  if (!el) return
  const cs = getComputedStyle(el)
  const lh = parseFloat(cs.lineHeight) || 18
  const padV = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
  const bdV = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0)
  const min = Math.ceil(lh * minLines + padV + bdV)
  el.style.height = 'auto'
  const want = Math.round(el.scrollHeight + bdV)
  el.style.height = `${Math.max(min, Math.min(maxPx, want))}px`
  // 没到上限就不该出现滚动条（默认 scrollHeight 会撑出一条，视觉上像"折着了"）
  el.style.overflowY = want > maxPx ? 'auto' : 'hidden'
}

export interface ViewerInfoTag {
  id: string
  name: string
}

export function ViewerInfo({
  entry,
  detail,
  loading,
  width,
  tagList,
  folderName,
  folderJumpable,
  resetTick,
  onWidth,
  onDraft,
  onCommit,
  onCancel,
  onRemoveTag,
  onJumpFolder,
}: {
  /** 本地已知的最小信息（扫描缓存里的），detail 没到之前先用它撑住界面 */
  entry: MediaEntry
  detail: EntryDetail | null
  loading: boolean
  /** 侧栏宽度（px），拖动后由 App 记住 */
  width: number
  /** 当前这张图的标签（id + 名字），按宿主返回的顺序 */
  tagList: ViewerInfoTag[]
  /** 父文件夹名；null = 库根 */
  folderName: string | null
  /** 这个父夹在当前文件夹列表里找得到 → 才能跳 */
  folderJumpable: boolean
  /** 每次 +1 = 写入失败，把输入框回滚成库里的真值 */
  resetTick: number
  onWidth: (w: number) => void
  onDraft: (kind: 'name' | 'description', value: string) => void
  onCommit: (kind: 'name' | 'description') => void
  /** v0.7.18：Esc 撤销时，把还没落盘的那份草稿丢掉（否则 blur 会把它又写回去） */
  onCancel: (kind: 'name' | 'description') => void
  onRemoveTag: (tagId: string) => void
  onJumpFolder: () => void
}) {
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')

  // 回填：detail 变了（现读回来 / 写入成功后 App 更新）就同步；
  // 值相同的更新不会造成重渲染抖动，也不会打断正在输入的内容。
  useEffect(() => {
    setName(detail?.name ?? entry.name ?? '')
  }, [detail?.name, entry.name])

  useEffect(() => {
    setDesc(detail?.description ?? '')
  }, [detail?.description])

  // 写失败 → App 把 resetTick +1 → 强制回滚成库里真值（否则用户以为存上了）
  useEffect(() => {
    if (resetTick === 0) return
    setName(detail?.name ?? entry.name ?? '')
    setDesc(detail?.description ?? '')
    // 只依赖 resetTick：detail 同时变的话上面两个 effect 已经处理
  }, [resetTick])

  /* ── 拖宽 ──
     ★ 拖动过程中只改组件本地的 dragW（纯渲染），**松手才 onWidth 上去**。
     原因：宽度最终落在 settings 里，而 settings 由一个 effect 全量写 storage；
     如果每 move 一次都提升到 App，拖一下会写几十次盘（还可能和别的设置互相覆盖）。 */
  const [dragW, setDragW] = useState<number | null>(null)
  const dragRef = useRef<{ x: number; w: number } | null>(null)
  const lastW = useRef(0)

  const onGripDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    lastW.current = 0
    dragRef.current = { x: e.clientX, w: dragW ?? width }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onGripMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const st = dragRef.current
    if (!st) return
    // 侧栏在右边：鼠标往左拖 = 变宽
    const next = Math.round(st.w + (st.x - e.clientX))
    const w = Math.max(240, Math.min(640, next))
    lastW.current = w
    setDragW(w)
  }
  const onGripUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    dragRef.current = null
    if (lastW.current) onWidth(lastW.current)
    setDragW(null)
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* 指针已经不在这个元素上了，忽略 */
    }
  }

  /* ── 两个框的长高（v0.7.18）──
     依赖里带上宽度：拖动改宽 → 换行位置变了 → 同样一段文字占的行数也变了，
     不重量一次的话高度会停在旧值（文字被截一半）。 */
  const nameRef = useRef<HTMLTextAreaElement | null>(null)
  const descRef = useRef<HTMLTextAreaElement | null>(null)
  const boxW = dragW ?? width

  useLayoutEffect(() => {
    grow(nameRef.current, 1, NAME_MAX_PX)
  }, [name, boxW])

  useLayoutEffect(() => {
    grow(descRef.current, 3, DESC_MAX_PX)
  }, [desc, boxW])

  const dims =
    detail && detail.imageWidth > 0 && detail.imageHeight > 0
      ? `${detail.imageWidth} × ${detail.imageHeight}`
      : entry.imageWidth && entry.imageHeight
        ? `${entry.imageWidth} × ${entry.imageHeight}`
        : '—'

  return (
    <aside className="vinfo" style={{ width: dragW ?? width }} aria-label="文件信息">
      <div
        className="vinfo-grip"
        onPointerDown={onGripDown}
        onPointerMove={onGripMove}
        onPointerUp={onGripUp}
        onPointerCancel={onGripUp}
        title="拖动调整宽度"
      />

      <div className="vinfo-scroll">
        {/* ① 文件名 */}
        <div className="vinfo-sec">
          <div className="vinfo-label">
            文件名
            {loading && <span className="vinfo-dim"> 读取中…</span>}
          </div>
          {/*
            v0.7.18：input（单行）→ textarea（自动换行）。
            名字长了以前是"框内横向滚动、只看得见半截"，现在是折行显示、框跟着变高。
            Enter 仍然 = 保存（不是换行）—— 文件名里不该有换行，粘贴进来的多行也压成空格。
          */}
          <textarea
            ref={nameRef}
            className="vinfo-input vinfo-name"
            rows={1}
            value={name}
            onChange={(e) => {
              const v = e.target.value.replace(/[\r\n]+/g, ' ')
              setName(v)
              onDraft('name', v)
            }}
            onBlur={() => onCommit('name')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              }
              if (e.key === 'Escape') {
                // v0.7.18：先丢掉草稿再 blur —— 不然失焦的自动保存会把它写回去，"撤销"白撤
                onCancel('name')
                setName(detail?.name ?? entry.name ?? '')
                e.currentTarget.blur()
              }
              // 空格/方向键等要留给输入框，别被查看器的翻页快捷键吃掉
              e.stopPropagation()
            }}
            title="改完自动保存；Esc 撤销"
          />
        </div>

        {/* ② 所在文件夹 */}
        <div className="vinfo-sec">
          <div className="vinfo-label">所在文件夹</div>
          {folderJumpable ? (
            <button type="button" className="vinfo-folder" onClick={onJumpFolder} title="进入这个文件夹（会离开当前看图）">
              <span className="vinfo-folder-name">{folderName ?? '库根'}</span>
              <span className="vinfo-folder-go">进入 ›</span>
            </button>
          ) : (
            <div className="vinfo-folder is-static" title="这个文件夹不在当前列表里，无法跳转">
              <span className="vinfo-folder-name">{folderName ?? '库根'}</span>
            </div>
          )}
          <div className="vinfo-path" title="宿主解析出来的路径">
            {detail?.path ?? (loading ? '…' : '—')}
          </div>
        </div>

        {/* ③ 标签（点 × 一步移除） */}
        <div className="vinfo-sec">
          <div className="vinfo-label">
            标签{tagList.length > 0 && <span className="vinfo-count">{tagList.length}</span>}
          </div>
          {tagList.length === 0 ? (
            <div className="vinfo-dim">{loading ? '读取中…' : '没有标签'}</div>
          ) : (
            <div className="vinfo-tags">
              {tagList.map((t) => (
                <span key={t.id} className="vinfo-tag" data-tag-id={t.id} title={`${t.name}（点 × 移除）`}>
                  {t.name}
                  <button
                    type="button"
                    className="vinfo-tag-x"
                    aria-label={`移除标签 ${t.name}`}
                    title={`移除「${t.name}」`}
                    onClick={() => onRemoveTag(t.id)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* ④ 描述 */}
        <div className="vinfo-sec vinfo-sec-desc">
          <div className="vinfo-label">
            描述
            <span className="vinfo-dim"> 停手自动保存</span>
          </div>
          <textarea
            ref={descRef}
            className="vinfo-input vinfo-desc"
            rows={3}
            value={desc}
            placeholder="还没有描述"
            onChange={(e) => {
              setDesc(e.target.value)
              onDraft('description', e.target.value)
            }}
            onBlur={() => onCommit('description')}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onCancel('description')
                setDesc(detail?.description ?? '')
                e.currentTarget.blur()
              }
              // 多行框里回车要能换行，不当"提交"用
              e.stopPropagation()
            }}
            title="改完自动保存；Esc 撤销"
          />
        </div>

        {/* ⑤ 基本信息（v0.7.18：内容少时沉到面板最底部，见 .vinfo-sec-kv 的 margin-top:auto） */}
        <div className="vinfo-sec vinfo-sec-kv">
          <div className="vinfo-label">基本信息</div>
          <dl className="vinfo-kv">
            <dt>尺寸</dt>
            <dd>{dims}</dd>
            <dt>大小</dt>
            <dd>{detail ? fmtSize(detail.size) : '—'}</dd>
            <dt>格式</dt>
            <dd>{detail?.fileType ?? (entry.mediaType === 'video' ? '视频' : entry.mediaType === 'audio' ? '音频' : '—')}</dd>
            <dt>类型</dt>
            <dd>{detail?.contentType || '—'}</dd>
            {detail?.mediaType === 'image' && (
              <>
                <dt>透明通道</dt>
                <dd>{detail.hasAlpha ? '有' : '无'}</dd>
              </>
            )}
            <dt>创建时间</dt>
            <dd>{detail ? fmtTime(detail.creation) : '—'}</dd>
            <dt>修改时间</dt>
            <dd>{detail ? fmtTime(detail.modification) : '—'}</dd>
            <dt>入库时间</dt>
            <dd>{detail ? fmtTime(detail.createdAt) : '—'}</dd>
            <dt>更新时间</dt>
            <dd>{detail ? fmtTime(detail.updatedAt) : '—'}</dd>
            {detail?.sourcePath && (
              <>
                <dt>原文件</dt>
                <dd className="vinfo-source" title={detail.sourcePath}>
                  {detail.sourcePath}
                </dd>
              </>
            )}
          </dl>
        </div>
      </div>
    </aside>
  )
}
