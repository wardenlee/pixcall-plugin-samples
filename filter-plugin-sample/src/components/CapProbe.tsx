/*
 * 能力探针面板（2026-11-27 v0.5.0 新增）
 *
 * 为什么要有这块：
 *   用户的诉求里有两件事「宿主到底支不支持」事先不知道 ——
 *   ① 能不能把图片字节读出来（导出 / 复制图片 / 复制到文件夹都靠它）；
 *   ② 能不能往指定文件夹写文件（插件 API 里根本没有 writeFile）。
 *   与其我猜，不如把探测做成按钮，跑完把「能 / 不能 + 原因」摆在这里。
 *   结论会存进宿主 storage，右键菜单里「复制到文件夹…」据此给不同的提示。
 *
 * 唯一会改你东西的是「写盘」那一项（要在弹出的目录框里选一个目录，会写入一张测试图）。
 * 其余项要么只读，要么就是直接写你的剪贴板。
 */

import type { ProbeResult } from '../lib/caps'

const ICON: Record<string, string> = { ok: '✓', fail: '✕', skip: '—' }

export function CapProbe({
  results,
  running,
  writeRunning,
  sampleLabel,
  onRun,
  onRunWrite,
  onClose,
}: {
  results: ProbeResult[] | null
  running: boolean
  writeRunning: boolean
  sampleLabel: string
  onRun: () => void
  onRunWrite: () => void
  onClose: () => void
}) {
  return (
    <div className="diag-mask" onClick={onClose}>
      <div className="diag probe" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="能力探针">
        <div className="diag-head">
          <span>能力探针 · 宿主能做什么</span>
          <div className="diag-actions">
            <button type="button" className="btn" onClick={onClose}>
              关闭
            </button>
          </div>
        </div>

        <div className="diag-body">
          <div className="dlg-note">
            样图：<code>{sampleLabel}</code>
            <br />
            「复制图片」会把这张图真的写进你的剪贴板；「写文件」会弹目录选择框，选中后会往里面写一张测试图。
          </div>

          <div className="probe-list">
            {(results ?? []).length === 0 && <div className="hint">还没跑过 —— 点下面的「开始探测」</div>}
            {(results ?? []).map((r) => (
              <div key={r.id} className={`probe-row ${r.status}`}>
                <span className="probe-ico">{ICON[r.status] ?? '?'}</span>
                <span className="probe-label">{r.label}</span>
                <span className="probe-detail" title={r.detail}>
                  {r.detail}
                </span>
                <span className="probe-gate">{r.gates}</span>
              </div>
            ))}
          </div>

          <div className="dlg-sec">
            <div className="dlg-sec-title">按结论分流的做法</div>
            <div className="dlg-note">
              · 读得到字节 → 「导出到下载文件夹（ZIP）」「复制图片到剪贴板」都可用；
              <br />· 写盘那一项是**验证宿主边界**用的：2026-11-28 真机实测返回
              「宿主没有接受这个中转包（fs.getHandleForFile 返回空）」—— 插件没有写盘 API，
              内存里拼的 ZIP 没有真实路径，宿主不认。所以不再有任何功能依赖它；
              <br />· 拖拽拖不出去 —— 宿主的 Electron 没开放 startDrag，同样是平台限制。
            </div>
          </div>
        </div>

        <div className="diag-foot">
          <button type="button" className="btn" onClick={onRun} disabled={running || writeRunning}>
            {running ? '探测中…' : '开始探测'}
          </button>
          <button type="button" className="btn-ghost" onClick={onRunWrite} disabled={running || writeRunning}>
            {writeRunning ? '等你在目录框里选…' : '测试写盘（会弹目录框）'}
          </button>
        </div>
      </div>
    </div>
  )
}
