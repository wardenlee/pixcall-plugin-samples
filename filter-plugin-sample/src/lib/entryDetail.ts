/*
 * 单张条目的完整详情 + 三个写回动作（2026-12-03 v0.7.8）
 *
 * 为什么单独一个模块：
 *   ① 扫描缓存（MediaEntry）里**没有** description / size / 各类时间 —— 那些只在宿主条目上。
 *      缓存是为"筛 2.4 万张"服务的，不该为了右侧面板把体积翻一倍。
 *      所以侧栏是**打开/切图时现读一次** `getByIds([id])`，读到的就是宿主此刻的真值。
 *   ② 三个写回动作都要能拿到**宿主的错误原文**。这里有个坑：
 *      SDK 的 `updateName()` 实现是 `return n('library.entries.update',{id,name})`，
 *      **它没走 `ue()` 那一层错误检查**，宿主返回 error 时它静默当成功。
 *      `update()` 走了 `ue()` → 会 throw。所以改名也走 `update({id,name})`，不用 updateName。
 *   ③ 「移除一个标签」没有专用接口：`update({tags})` 是**整份替换**。
 *      所以移除 = 读最新 tagIds → 去掉那一个 → 整体写回（调用方负责先读，见 App 的 removeViewerTag）。
 */

import pixcall from 'pixcall'

/** 侧栏"基本信息"要显示的字段，全部来自宿主条目本身 */
export interface EntryDetail {
  id: string
  name: string
  description: string
  tagIds: string[]
  /** 父文件夹 id（库根可能是空串 / '0'） */
  parentId: string
  /** 宿主解析出来的路径文本；取不到就是 null */
  path: string | null
  /** 字节数 */
  size: number
  /** 宿主给的格式标签，如 PNG / MP4 */
  fileType: string | null
  contentType: string
  mediaType: string
  imageWidth: number
  imageHeight: number
  hasAlpha: boolean
  isDeleted: boolean
  createdAt: string
  creation: string | null
  modification: string | null
  updatedAt: string
  sourcePath: string | null
}

export interface WriteResult {
  ok: boolean
  /** 失败原因（宿主原文，截断到 160 字） */
  reason: string
}

const OK: WriteResult = { ok: true, reason: '' }

function fail(e: unknown): WriteResult {
  const msg = String((e as Error)?.message ?? e ?? '未知错误')
  return { ok: false, reason: msg.slice(0, 160) }
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const strOrNull = (v: unknown) => (v == null ? null : String(v))

/**
 * 取 getByIds 的第一条。
 * 与 mergeTagsInto 同一个教训（踩过三次）：SDK 可能已经拆了一层、也可能原样返回 `{entries}`，
 * 两种形状都接住 —— 只看 d.ts 会被骗。
 */
function firstRow(res: unknown): Record<string, unknown> | null {
  const arr = Array.isArray(res) ? res : ((res as { entries?: unknown[] } | null)?.entries ?? null)
  const first = Array.isArray(arr) ? arr[0] : null
  return first && typeof first === 'object' ? (first as Record<string, unknown>) : null
}

export async function readEntryDetail(id: string): Promise<EntryDetail | null> {
  let row: Record<string, unknown> | null
  try {
    row = firstRow(await pixcall.entries.getByIds([id]))
  } catch {
    return null
  }
  if (!row) return null

  // 路径单独 try：宿主可能对某些条目（库根散图、在线资源）不给路径，
  // 那只是少显示一行，不该让整个面板读不出来。
  let path: string | null = null
  try {
    const p: unknown = await pixcall.entries.getPath(id)
    path = typeof p === 'string' && p ? p : null
  } catch {
    path = null
  }

  return {
    id: String(row.id ?? id),
    name: str(row.name),
    description: str(row.description),
    tagIds: Array.isArray(row.tagIds) ? row.tagIds.map((t) => String(t)) : [],
    parentId: row.parentId == null ? '' : String(row.parentId),
    path,
    size: num(row.size),
    fileType: strOrNull(row.fileType),
    contentType: str(row.contentType),
    mediaType: str(row.mediaType),
    imageWidth: num(row.imageWidth),
    imageHeight: num(row.imageHeight),
    hasAlpha: Boolean(row.hasAlpha),
    isDeleted: Boolean(row.isDeleted),
    createdAt: str(row.createdAt),
    creation: strOrNull(row.creation),
    modification: strOrNull(row.modification),
    updatedAt: str(row.updatedAt),
    sourcePath: strOrNull(row.sourcePath),
  }
}

/** 改名。空名字在 UI 层就被拦住，这里再兜一次（宿主可能把它当成清空） */
export async function renameEntry(id: string, name: string): Promise<WriteResult> {
  const nm = name.trim()
  if (!nm) return { ok: false, reason: '名字不能为空' }
  try {
    await pixcall.entries.update({ id, name: nm })
    return OK
  } catch (e) {
    return fail(e)
  }
}

/** 保存描述。允许空串（= 清空描述），宿主会收到 `{description:''}` */
export async function saveDescription(id: string, description: string): Promise<WriteResult> {
  try {
    await pixcall.entries.update({ id, description })
    return OK
  } catch (e) {
    return fail(e)
  }
}

/**
 * v0.7.64：重命名文件夹。
 *
 * 宿主 SDK 的 `folders` 命名空间**没有 update/rename**（只有 list/getAll/getByPath/create/setCover），
 * 但内置「重命名」插件（2026-12-31 读其 bundle 查实）改文件夹名走的就是 `entries.updateName(id, name)`
 * = `library.entries.update {id, name}` —— 文件夹在宿主里也是条目（`isFolder:true`）。
 * 真机探针（update_entry {id,name}）确认：200 返回、硬盘目录 ~200-500ms 跟着改名。
 * 与 renameEntry 一样走 `update()`（它带错误检查），不用 `updateName()`（返回 error 时静默）。
 */
export async function renameFolder(id: string, name: string): Promise<WriteResult> {
  const nm = name.trim()
  if (!nm) return { ok: false, reason: '名字不能为空' }
  try {
    await pixcall.entries.update({ id, name: nm })
    return OK
  } catch (e) {
    return fail(e)
  }
}

/**
 * 把标签整体设成 tagIds（`entries.update` 的 tags 是替换语义）。
 * 空数组是合法输入（= 这张图不要任何标签），宿主会收到 `{tags:[]}`。
 */
export async function setEntryTags(id: string, tagIds: string[]): Promise<WriteResult> {
  try {
    await pixcall.entries.update({
      id,
      tags: tagIds.map((v) => ({ type: 'id' as const, value: String(v) })),
    })
    return OK
  } catch (e) {
    return fail(e)
  }
}

/** 尺寸/大小/时间的可读化（侧栏显示用，纯展示不参与逻辑） */
export function fmtSize(bytes: number): string {
  if (!bytes || bytes < 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`
}

export function fmtTime(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return d.toLocaleString('zh-CN', { hour12: false })
}
