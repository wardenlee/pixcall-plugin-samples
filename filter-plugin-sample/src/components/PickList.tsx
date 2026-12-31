/*
 * 挑选单视图（2026-11-27 v0.5.0 新增）
 *
 * 用户诉求（2026-11-27 原话拆开）：
 *   ① 手动挑图后能「集中看」也能「单独看」—— 集中=这个网格，单独=双击进单图查看器；
 *   ② 能加需要的标签（插件其实可以写标签，不是只有主程序能打）；
 *   ③ 能快速把文件复制到资源管理器某位置（右键菜单 + 这里的「导出 / 复制到文件夹」）。
 *
 * 挑选单只存条目 id（存宿主 storage），图和标签仍以库里为准 ——
 * 所以库里改名/换标签这里会跟着变，删掉的条目会显示成「缺失」而不是凭空消失。
 */

import { memo } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import type { MediaEntry } from '../lib/media'
import type { ClickMode } from '../lib/settings'
import { ImageGrid, type GridSize, type SelectMode } from './ImageViews'

export const PickList = memo(function PickList({
  name,
  entries,
  missing,
  fileServer,
  clickMode,
  gridSize,
  resetKey,
  onOpen,
  selectedIds,
  onSelect,
  onContextMenu,
  onClear,
  onPushBoard,
  onTag,
  onExport,
  trashedIds = [],
  cutIds = [],
  onEntryDragStart,
}: {
  /** v0.7.39：当前挑选单名称（可自定义） */
  name: string
  entries: MediaEntry[]
  /** 挑选单里已不存在于当前数据的条目数（没扫描/被删） */
  missing: number
  fileServer: string
  clickMode: ClickMode
  gridSize: GridSize
  resetKey: string
  onOpen: (index: number) => void
  selectedIds: string[]
  onSelect: (id: string, mode: SelectMode) => void
  onContextMenu: (e: ReactMouseEvent, id: string) => void
  onClear: () => void
  onPushBoard: () => void
  onTag: () => void
  onExport: () => void
  /** 已移入回收站还没刷新的 id（v0.7.3）：挑选单里也要跟着变灰 */
  trashedIds?: string[]
  /** v0.7.63：已剪切（待粘贴）的 id → 半透明 */
  cutIds?: string[]
  /** v0.7.63：开始拖拽图片（透传 App） */
  onEntryDragStart?: (ids: string[]) => void
}) {
  return (
    <div className="pick" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div className="pick-bar">
        <span className="pick-count">
          挑选单「<span className="pick-cur-name">{name}</span>」 <b>{entries.length.toLocaleString()}</b> 张
          {missing > 0 && (
            <span className="pick-missing" title="这些 id 在当前数据里找不到（可能在范围外、或已被删）">
              {' '}
              · {missing} 张不在当前数据里
            </span>
          )}
        </span>
        <span className="hint">右键单张可移除 / 打标签 / 推送看板</span>
        <div className="pick-actions">
          <button type="button" className="btn-ghost" onClick={onTag} title="给挑选单里全部图片追加标签（快捷键 T）">
            全部打标签
          </button>
          <button type="button" className="btn" onClick={onPushBoard} title="推送到主程序看板（新建 or 追加）">
            推送到看板
          </button>
          <button type="button" className="btn" onClick={onExport} title="打包成 ZIP 下载到下载文件夹 —— 只依赖「能读到原图字节」，宿主不需要写盘权限">
            导出 ZIP
          </button>
          <button type="button" className="btn-ghost" onClick={onClear} title="清空挑选单（不动库里的文件）">
            清空
          </button>
        </div>
      </div>
      {entries.length === 0 ? (
        /* v0.7.45：并排显示时空单也要保留标题栏（看得到名字/张数），空态放在块内 */
        <div className="pick-empty">
          <div>
            <div style={{ fontSize: 14, marginBottom: 8 }}>挑选单还是空的</div>
            <div className="hint" style={{ maxWidth: 520, lineHeight: 1.7 }}>
              在缩略图上右键 →「加入挑选单」，或选中一批图后按右键加进来。
              <br />
              挑选单是插件的临时工作台：挑完可以集中看、单独看、批量打标签、打包导出，
              或者一键推到 Pixcall 主程序的看板里。
            </div>
          </div>
        </div>
      ) : (
        <ImageGrid
          entries={entries}
          fileServer={fileServer}
          size={gridSize}
          resetKey={resetKey}
          clickMode={clickMode}
          onOpen={onOpen}
          selectedIds={selectedIds}
          // 挑选单里每一张本来就在单里：v0.7.59 起不再重复画左下角圆点（用户要求）
          pickIds={entries.map((e) => e.id)}
          hidePickDots
          trashedIds={trashedIds}
          cutIds={cutIds}
          onSelect={onSelect}
          onContextMenu={onContextMenu}
          onEntryDragStart={onEntryDragStart}
        />
      )}
    </div>
  )
})
