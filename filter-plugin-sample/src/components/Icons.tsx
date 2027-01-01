/*
 * 界面图标（内联 SVG，线性风格，stroke 1.6，对齐 Pixcall 的图标观感）
 *
 * ★ 2026-10-22：删掉与 Windows 标题栏图标重复的一套（IconShrink/Expand/Close），
 *   窗口控制统一用下面这几个 10×10 的 Windows 风格图标。
 * ★ v0.7.34：加回一条「短横线」（IconWinMin）—— 与主程序的最小化图标一致，
 *   但这里不是系统最小化，是「收起成小条」（点「展开」还原）。
 */

interface IconProps {
  size?: number
  className?: string
  style?: React.CSSProperties
  title?: string
}

function base(size: number, style?: React.CSSProperties) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    style,
  }
}

export function IconFilter({ size = 15, style, title }: IconProps) {
  return (
    <svg {...base(size, style)} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <path d="M3 4h18l-7 8v6l-4 2v-8L3 4z" />
    </svg>
  )
}

export function IconImage({ size = 15, style, title }: IconProps) {
  return (
    <svg {...base(size, style)} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M21 16l-5-5-9 9" />
    </svg>
  )
}

export function IconRefresh({ size = 15, style, title }: IconProps) {
  return (
    <svg {...base(size, style)} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <path d="M20 11a8 8 0 1 0-2.3 6" />
      <path d="M20 5v6h-6" />
    </svg>
  )
}

/** 文件夹 / 范围 */
export function IconFolder({ size = 15, style, title }: IconProps) {
  return (
    <svg {...base(size, style)} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
    </svg>
  )
}

/** 全库 */
export function IconLibrary({ size = 15, style, title }: IconProps) {
  return (
    <svg {...base(size, style)} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <rect x="3" y="4" width="5" height="16" rx="1" />
      <rect x="10" y="4" width="5" height="16" rx="1" />
      <path d="M17 5l4 14" />
    </svg>
  )
}

/** 下拉箭头 */
export function IconChevronDown({ size = 12, style, title }: IconProps) {
  return (
    <svg {...base(size, style)} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

/** 三条横线（库根目录：只看一级子目录 / 收起多级目录，v0.7.42） */
export function IconMenu({ size = 14, style, title }: IconProps) {
  return (
    <svg {...base(size, style)} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </svg>
  )
}

/**
 * 展开到最底层（v0.7.71 加；v0.7.73 换形；v0.7.74 按比例缩到与右侧实心 ▸ 同高）：两个左右部分重叠的空心三角
 * —— 画布仍按 22×16 设计，按比例渲染成 11×8：墨迹高 = (12+2)×8/16 = 7px，与原生 ▸（22px 字体下墨高 7px）一样高；
 * 用户反馈原来「空心大三角 + 内层实心小三角」在 12px 下糊成一个空心三角、太小看不清也难点，
 * 改为两个重叠的空心三角、整体放大（描边 1.7、两三角重叠约 1px、少留空隙）。
 * 用在「含孙文件夹」的树行左侧（原三角左边的空位里），点击 = 把该夹子树展开到最底层 / 再点折回。
 */
export function IconExpandDeep({
  width = 11,
  height = 8,
  style,
  title,
}: {
  width?: number
  height?: number
  style?: React.CSSProperties
  title?: string
}) {
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 22 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden={title ? undefined : true}
      style={style}
    >
      {title && <title>{title}</title>}
      {/* 两个左右部分重叠的空心三角（重叠约 1px；总宽约 21px） */}
      <path d="M1.2 2 L11.4 8 L1.2 14 Z" />
      <path d="M10.4 2 L20.6 8 L10.4 14 Z" />
    </svg>
  )
}

/** 返回（查看器左上角） */
export function IconArrowLeft({ size = 14, style, title }: IconProps) {
  return (
    <svg {...base(size, style)} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <path d="M19 12H5" />
      <path d="M11 18l-6-6 6-6" />
    </svg>
  )
}

/** 数据来源 / 同步 */
export function IconSync({ size = 14, style, title }: IconProps) {
  return (
    <svg {...base(size, style)} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <path d="M4 12a8 8 0 0 1 13.6-5.7L20 8.5" />
      <path d="M20 4v4.5h-4.5" />
      <path d="M20 12a8 8 0 0 1-13.6 5.7L4 15.5" />
      <path d="M4 20v-4.5h4.5" />
    </svg>
  )
}

/* ═══════ Windows 标题栏风格（与主界面一致：细线、无圆角） ═══════ */

/** 设置（齿轮）—— 用实心齿形：14px 下描边齿轮会糊成一团太阳 */
export function IconGear({ size = 15, style, title }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="none"
      aria-hidden={title ? undefined : true}
      style={style}
    >
      {title && <title>{title}</title>}
      <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z" />
    </svg>
  )
}

/** 收起（短横线，与主程序最小化图标一致；行高居中） */
export function IconWinMin({ size = 10 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth={1}>
      <path d="M0.5 5.5h9" />
    </svg>
  )
}

/** 还原（两层矩形） */
export function IconWinRestore({ size = 10 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth={1}>
      <rect x="0.5" y="2.5" width="6" height="6" />
      <path d="M3 2.5V0.5h6.5V7H7.5" />
    </svg>
  )
}

/** 最大化（单个矩形） */
export function IconWinMax({ size = 10 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth={1}>
      <rect x="0.5" y="0.5" width="9" height="9" />
    </svg>
  )
}

/** 关闭（✕） */
export function IconWinClose({ size = 10 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth={1}>
      <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" />
    </svg>
  )
}
