/*
 * v0.7.46（2026-12-18）：错误兜底 —— 插件再出错不再整窗白屏
 *
 * 为什么加：用户反馈「从筛选切到看图，整窗纯白」（连顶栏、工具栏、左侧面板都没有）。
 * React 18/19 下，渲染 / 副作用里抛了没接住的异常，会把整棵树卸载 → #root 空 → 白页。
 * 以前没有任何兜底：出一次错就是一个纯白窗口，也看不到错在哪。
 *
 * 这层做三件事：
 *   ① 错误边界：接住子树里渲染/生命周期/副作用抛出的异常 → 显示卡片（不再白屏）；
 *   ② 全局兜底：另听 window 的 error / unhandledrejection（定时器、事件、没 catch 的异步）
 *      → 叠加一张卡片；界面还在，点「先收起，继续用」可继续，右下角留小条可再点开；
 *   ③ 记录：最近一条错误写进插件存储 `last-error`（含 message / stack / 位置 / 时间），
 *      卡片上有「重新载入插件」（location.reload()）与「技术细节」可展开。
 */

import { Component } from 'react'
import type { ErrorInfo as ReactErrorInfo, ReactNode } from 'react'
import pixcall from 'pixcall'

export type ErrFrom = 'render' | 'window' | 'promise'

export interface ErrInfo {
  message: string
  stack: string
  from: ErrFrom
  /** 本地时间 YYYY-MM-DD HH:MM:SS */
  at: string
  /** 渲染异常时的组件栈（截断） */
  comp?: string
}

/** 插件存储里只留最近一条错误的键 */
const KEY = 'last-error'

function fmtTime(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/** 把任意抛出物整理成可读、可存储的小对象（不抛二次异常） */
export function toErrInfo(e: unknown, from: ErrFrom): ErrInfo {
  let message = '未知错误'
  let stack = ''
  try {
    if (e instanceof Error) {
      message = e.message || e.name || message
      stack = e.stack || ''
    } else if (typeof e === 'string') {
      message = e
    } else if (e && typeof e === 'object') {
      const o = e as { message?: unknown; stack?: unknown }
      if (typeof o.message === 'string' && o.message) message = o.message
      if (typeof o.stack === 'string') stack = o.stack
      if (message === '未知错误') message = JSON.stringify(e)
    } else if (e !== undefined && e !== null) {
      message = String(e)
    }
  } catch {
    /* 保留默认值 */
  }
  return { message: String(message).slice(0, 400), stack: stack.slice(0, 2400), from, at: fmtTime() }
}

/** 记最近一条错误（写失败也不能再炸一次） */
function saveErr(info: ErrInfo): void {
  try {
    if (typeof window !== 'undefined') {
      ;(window as unknown as { __lastErr?: ErrInfo }).__lastErr = info
    }
    void Promise.resolve(pixcall.storage.set(KEY, JSON.stringify(info))).catch(() => {})
  } catch {
    /* 忽略 */
  }
}

interface Props {
  children: ReactNode
}

interface State {
  err: ErrInfo | null
  /** 是否整棵树被卸载了（渲染层异常）—— 这种收起也没界面，只能重新载入 */
  crashed: boolean
  hidden: boolean
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { err: null, crashed: false, hidden: false }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { err: toErrInfo(error, 'render'), crashed: true, hidden: false }
  }

  componentDidMount(): void {
    window.addEventListener('error', this.onWindowError)
    window.addEventListener('unhandledrejection', this.onRejection)
  }

  componentWillUnmount(): void {
    window.removeEventListener('error', this.onWindowError)
    window.removeEventListener('unhandledrejection', this.onRejection)
  }

  componentDidCatch(error: unknown, info: ReactErrorInfo): void {
    const e = toErrInfo(error, 'render')
    e.comp = (info.componentStack || '').trim().slice(0, 1000)
    saveErr(e)
    // getDerivedStateFromError 那一步还没拿到组件栈，这里补全
    this.setState({ err: e, crashed: true, hidden: false })
  }

  /** 脚本运行时未捕获错误（定时器 / 事件回调里抛的） */
  private onWindowError = (ev: ErrorEvent): void => {
    const e = toErrInfo(ev.error ?? ev.message, 'window')
    if (!e.stack && ev.filename) e.stack = `${ev.filename}:${ev.lineno}:${ev.colno}`
    saveErr(e)
    // 渲染层已经崩了就别覆盖那张「整页没画出来」的卡片
    if (this.state.crashed) return
    this.setState({ err: e, hidden: false })
  }

  /** 没接住的 Promise 拒绝（异步操作忘了 catch） */
  private onRejection = (ev: PromiseRejectionEvent): void => {
    const e = toErrInfo(ev.reason, 'promise')
    saveErr(e)
    if (this.state.crashed) return
    this.setState({ err: e, hidden: false })
  }

  private hide = (): void => this.setState({ hidden: true })
  private show = (): void => this.setState({ hidden: false })

  private renderCard(): ReactNode {
    const { err, crashed } = this.state
    if (!err) return null
    const where = crashed ? '界面渲染' : err.from === 'promise' ? '异步操作' : '脚本运行'
    const detail = [err.stack, err.comp ? `组件栈：\n${err.comp}` : ''].filter(Boolean).join('\n\n')
    return (
      <div className={`err-screen${crashed ? '' : ' is-overlay'}`} role="alert" data-err-from={err.from}>
        <div className="err-card">
          <h2 className="err-title">{crashed ? '插件出了个错，界面没能画出来' : '插件刚出了个错'}</h2>
          <p className="err-msg">{err.message}</p>
          <p className="err-meta">
            时间：{err.at} · 位置：{where}
            {crashed ? '' : '（界面还在，可收起继续用）'}
          </p>
          {detail && (
            <details className="err-detail">
              <summary>技术细节（截图发我可定位）</summary>
              <pre>{detail}</pre>
            </details>
          )}
          <div className="err-actions">
            <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
              重新载入插件
            </button>
            {!crashed && (
              <button type="button" className="btn" onClick={this.hide}>
                先收起，继续用
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  render(): ReactNode {
    const { err, crashed, hidden } = this.state
    // 渲染层崩了：整棵树已被 React 卸载，只能显示卡片
    if (crashed && err) return this.renderCard()
    return (
      <>
        {this.props.children}
        {err && !hidden && this.renderCard()}
        {err && hidden && (
          <button type="button" className="err-chip" onClick={this.show} title="点开看刚才的错误内容">
            刚才出了个错：{err.message.slice(0, 40)}
          </button>
        )}
      </>
    )
  }
}
