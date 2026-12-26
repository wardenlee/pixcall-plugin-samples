/*
 * 窗口图标组（2026-11-27 v0.4.0 调整）
 *
 * 顺序（屏幕从左到右）：[返回] · 齿轮（设置） · 收起 · 还原/最大化 · 关闭
 *   → 从右往左读就是：关闭、还原/最大化、收起、齿轮
 *
 * ★ 没有「系统最小化」：宿主（Pixcall 0.9.x，读 app.asar 确认）对插件 iframe
 *   只开放 window.close / window.resize / menu.* ；window/minimize 只存在于宿主
 *   自己的主进程 IPC 里，不开放给插件。
 *
 * ★ v0.7.34「收起」（短横线图标，与主程序最小化图标一致）＝**假最小化**：
 *   窗口缩成右下角 360×32 小条（v0.7.36 由 48 压到 1 行高），点小条上的「展开」回到原位置大小。
 *   三处（主界面 / 查看器 / 对比）都显示，由各层把 onCollapse 传进来。
 *
 * ★ 「还原/最大化」合并成一个按钮：普通态显示「□ 最大化」，最大化态显示
 *   「❐ 还原」，点一下就在两态间切 —— 不再有两个按钮一个永远灰着。
 *   v0.7.32：所有视图（含查看器 / 对比）都是普通最大化（留出任务栏），不再有满屏档。
 */

import { IconArrowLeft, IconGear, IconWinClose, IconWinMax, IconWinMin, IconWinRestore } from './Icons'
import type { WindowStage } from '../hooks/useWindowStage'

export function WindowControls({
  stage,
  supported,
  onRestore,
  onMaximize,
  onCollapse,
  collapseTitle = '收起为小条（缩到屏幕右下角，点「展开」还原）',
  onClose,
  onBack,
  backTitle = '返回',
  onSettings,
  settingsTitle = '设置',
  theme = 'light',
}: {
  stage: WindowStage
  supported: boolean
  onRestore: () => void
  onMaximize: () => void
  /** v0.7.34：收起成小条（假最小化） */
  onCollapse: () => void
  collapseTitle?: string
  onClose: () => void
  /** 有值时最左侧多一个返回图标 */
  onBack?: () => void
  backTitle?: string
  /** 有值时在「还原/最大化」左侧多一个齿轮（只在主界面传） */
  onSettings?: () => void
  settingsTitle?: string
  theme?: 'light' | 'dark'
}) {
  const expanded = stage !== 'normal'

  const cls = (enabled: boolean) => `win-btn${theme === 'dark' ? ' win-btn-dark' : ''}${enabled ? '' : ' is-off'}`

  /* 一个按钮两种形态：放大态 → 还原；普通态 → 最大化 */
  const toggleLabel = expanded ? '还原' : '最大化'
  const toggleTitle = expanded
    ? '还原为最大化之前的窗口位置与大小'
    : supported
      ? '最大化窗口（撑满任务栏以上，留出任务栏）'
      : '此窗口不支持程序化放大，请拖动边缘'
  const toggleDisabled = !expanded && !supported

  return (
    <div className="win-group">
      {onBack && (
        <button type="button" className={`${cls(true)} win-back`} onClick={onBack} title={backTitle} aria-label="返回">
          <IconArrowLeft size={13} />
        </button>
      )}
      {onSettings && (
        <button
          type="button"
          className={`${cls(true)} win-settings`}
          onClick={onSettings}
          title={settingsTitle}
          aria-label="设置"
        >
          <IconGear size={14} />
        </button>
      )}
      <button
        type="button"
        className={`${cls(true)} win-collapse`}
        onClick={onCollapse}
        title={collapseTitle}
        aria-label="收起"
      >
        <IconWinMin />
      </button>
      <button
        type="button"
        className={cls(!toggleDisabled)}
        onClick={expanded ? onRestore : onMaximize}
        disabled={toggleDisabled}
        title={toggleTitle}
        aria-label={toggleLabel}
        data-stage={stage}
      >
        {expanded ? <IconWinRestore /> : <IconWinMax />}
      </button>
      <button
        type="button"
        className={`${cls(true)} win-close${theme === 'dark' ? ' win-close-dark' : ''}`}
        onClick={onClose}
        title="关闭面板（关闭插件窗口）"
        aria-label="关闭"
      >
        <IconWinClose />
      </button>
    </div>
  )
}
