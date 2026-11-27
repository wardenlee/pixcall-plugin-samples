/*
 * 窗口图标组：返回（可选）/ 还原 / 放大（满屏）/ 关闭
 *
 * 2026-10-23：状态扩展为 normal / fullscreen / resized（窗口被 resizeTo 放大时也算「已放大」）。
 * 三处（筛选 / 网格 / 单图）共用同一份实现。
 * 2026-11-02（v0.3.5）：单图页的「返回网格」从左上角并入本组，作为第 1 个图标
 *   （传 onBack 才有，对比层不传 → 仍只有三个窗口图标）。
 */

import { IconArrowLeft, IconWinClose, IconWinMax, IconWinRestore } from './Icons'
import type { WindowStage } from '../hooks/useWindowStage'

export function WindowControls({
  stage,
  supported,
  onRestore,
  onMaximize,
  onClose,
  onBack,
  backTitle = '返回',
  theme = 'light',
}: {
  stage: WindowStage
  supported: boolean
  onRestore: () => void
  onMaximize: () => void
  onClose: () => void
  /** 有值时在「还原」左侧多一个返回图标 */
  onBack?: () => void
  backTitle?: string
  theme?: 'light' | 'dark'
}) {
  const expanded = stage !== 'normal'
  const canMax = supported && !expanded
  const canRestore = expanded

  const cls = (enabled: boolean) => `win-btn${theme === 'dark' ? ' win-btn-dark' : ''}${enabled ? '' : ' is-off'}`

  return (
    <div className="win-group">
      {onBack && (
        <button type="button" className={`${cls(true)} win-back`} onClick={onBack} title={backTitle} aria-label="返回">
          <IconArrowLeft size={13} />
        </button>
      )}
      <button
        type="button"
        className={cls(canRestore)}
        onClick={onRestore}
        disabled={!canRestore}
        title={canRestore ? '还原为窗口大小' : '当前已是窗口大小'}
        aria-label="还原"
      >
        <IconWinRestore />
      </button>
      <button
        type="button"
        className={cls(canMax)}
        onClick={onMaximize}
        disabled={!canMax}
        title={
          expanded
            ? stage === 'fullscreen'
              ? '已满屏'
              : '已放大窗口'
            : supported
              ? '放大（满屏）'
              : '此窗口不支持程序化放大，请用拖动边缘'
        }
        aria-label="放大"
      >
        <IconWinMax />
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
