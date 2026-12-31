/*
 * 宿主能力层（2026-11-27 v0.5.0 新增）
 *
 * 集中放「要跟宿主打交道」的动作，UI 只调用，不直接摸 pixcall API。
 * 每个动作都自己兜异常并把原因翻译成人话 —— 插件出错时用户看到的是
 * 「为什么不行」而不是一串堆栈。
 *
 * 已查实的能力（读 node_modules/pixcall/dist/index.js + index.d.ts，2026-11-27）：
 *   ✅ entries.reveal(id)                  在资源管理器中显示（不用自己拼路径）
 *   ✅ entries.getPath(id)                 取绝对路径
 *   ✅ clipboard.copyImage(dataUrl)        复制图片到剪贴板
 *   ✅ clipboard.copyText(text)            复制文本
 *   ✅ entries.update({id,tags,addTags})   打标签（插件可写，不只有主程序能打）
 *   ✅ tags.getByName(name) → Tag[]        模糊搜索，**返回数组**；要精确同名自己比对
 *   ✅ tags.create({name,groupId})         新建标签（groupId 传 null = 未分组）
 *   ✅ boards.create({parentId,filter,name}) / createBoardEntry
 *   ✅ entries.moveToTrash(id)
 *   ❌ 没有 fs.writeFile —— 唯一的写盘原语是 zip.extractEntry
 *   ❌ 没有 webContents.startDrag —— HTML5 拖拽拖不到资源管理器
 */

import pixcall from 'pixcall'
import type { EntryTagInput } from 'pixcall'
import type { MediaEntry } from './media'
import { blobPart, makeZip, uniqueName } from './zip'
import { normalizeTagName } from './tags'

/* ══════════════ 基础工具 ══════════════ */

export function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let s = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return `data:${mime || 'application/octet-stream'};base64,${btoa(s)}`
}

function mimeOf(e: MediaEntry): string {
  if (e.mediaType === 'video') return 'video/mp4'
  if (e.mediaType === 'audio') return 'audio/mpeg'
  const name = (e.name || '').toLowerCase()
  if (name.endsWith('.png')) return 'image/png'
  if (name.endsWith('.webp')) return 'image/webp'
  if (name.endsWith('.gif')) return 'image/gif'
  if (name.endsWith('.bmp')) return 'image/bmp'
  if (name.endsWith('.tif') || name.endsWith('.tiff')) return 'image/tiff'
  if (name.endsWith('.mp4')) return 'video/mp4'
  if (name.endsWith('.mov')) return 'video/quicktime'
  return 'image/jpeg'
}

/** 取原图字节：先 fetch，失败再 XHR（有的环境只放行一种） */
export async function fetchBytes(url: string): Promise<Uint8Array> {
  try {
    const res = await fetch(url, { credentials: 'omit' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return new Uint8Array(await res.arrayBuffer())
  } catch (first) {
    try {
      return await new Promise<Uint8Array>((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('GET', url, true)
        xhr.responseType = 'arraybuffer'
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300 && xhr.response) resolve(new Uint8Array(xhr.response as ArrayBuffer))
          else reject(new Error(`HTTP ${xhr.status}`))
        }
        xhr.onerror = () => reject(new Error('网络错误或被跨域策略拦下'))
        xhr.send()
      })
    } catch {
      throw new Error(`读不到原图字节（${String((first as Error)?.message ?? first)}）—— 通常是宿主图片服务不允许跨域读取`)
    }
  }
}

export function masterUrlOf(fileServer: string, e: MediaEntry): string | null {
  if (!fileServer || e.isFolder) return null
  return `${fileServer}/masters/${e.id}`
}

/* ══════════════ 单项动作 ══════════════ */

export async function copyText(text: string): Promise<void> {
  await pixcall.clipboard.copyText(text)
}

export async function revealEntry(id: string): Promise<void> {
  await pixcall.entries.reveal(id)
}

/**
 * v0.7.66：在资源管理器中「定位文件夹」（不是定位某个文件）。
 *   先取文件夹的绝对路径（宿主 `entries.getPath` 对文件夹 id 也返回它自己的目录路径 ——
 *   真机已验：子夹 → `D://1-参考案例//…//夹名`；库根 → `D://1-参考案例`），
 *   再交给系统壳 `shell.showItemInFolder(path)`（Electron：打开父目录并选中这一项）。
 * 为什么不走 `entries.reveal`：宿主那个"揭示"命令按条目定位，对文件夹条目不保证选中文件夹目录
 *   （用户实测会定位到某个文件）；按路径走结果可控，且能区分「文件夹」与「图片」两种定位。
 */
export async function revealFolder(id: string): Promise<{ ok: boolean; reason: string }> {
  if (!id) return { ok: false, reason: '没有文件夹 id' }
  const p = await entryPath(id)
  if (!p) return { ok: false, reason: '宿主没给出这个文件夹的绝对路径' }
  try {
    await pixcall.shell.showItemInFolder(p)
    return { ok: true, reason: '' }
  } catch (e) {
    return { ok: false, reason: String((e as Error)?.message ?? e).slice(0, 140) }
  }
}

export async function entryPath(id: string): Promise<string | null> {
  try {
    const p = await pixcall.entries.getPath(id)
    return typeof p === 'string' && p.length > 0 ? p : null
  } catch {
    return null
  }
}

/**
 * 绝对路径 → file:// URL（喂给 shell.openExternal）。
 * 中文、空格、# 等一律 encodeURIComponent 逐段转义 —— 不转义的话带 # 的文件名会被当成 hash 截断。
 *
 * ⚠ v0.7.61 实测结论：**这个 URL 只有纯 ASCII 路径才打得开**。宿主 0.9.7 的 shell.openExternal
 * 就是 Electron 的 shell.openExternal，内部先把 URL 做 GURL 规范化再交给 Windows ShellExecuteEx；
 * 含中文的 file:// URL 哪怕百分号编码正确也报「找不到文件」(0x2)，原始宽字符 URL 反倒能开（但
 * GURL 会把它重新编码）。所以带中文/空格路径的文件改走下面 open-with.vbs 启动器，这里只留作兜底。
 */
export function pathToFileUrl(p: string): string {
  const norm = p.replace(/\\/g, '/')
  const enc = norm
    .split('/')
    .map((seg, i) => (i === 0 && /^[A-Za-z]:$/.test(seg) ? seg : encodeURIComponent(seg)))
    .join('/')
  if (/^[A-Za-z]:/.test(enc)) return `file:///${enc}`
  return `file://${enc.startsWith('/') ? '' : '/'}${enc}`
}

/**
 * v0.7.61 / v0.7.63：定位随插件部署的 .vbs 启动器 URL（open-with.vbs / copy-files.vbs）。
 *
 * 插件页面自己就是一个 file:// URL（宿主用 file://.../index.prod.html 加载），
 * 所以把最后的文件名换成启动器文件名就得到启动器地址；e2e 里页面挂在 http 上也能算出来。
 * 两种情况下返回 null（调用方退回旧办法）：
 *   · 不是插件页面（vite dev / 没有 location）—— dev 下没有 .vbs 可执行；
 *   · 启动器路径含非 ASCII（例如 Windows 用户名是中文）—— file:// 里会被百分号编码，ShellExecute 找不到。
 */
function launcherUrl(file: string): string | null {
  try {
    const href = typeof location !== 'undefined' ? location.href : ''
    if (!href) return null
    const page = new URL(href)
    const isPluginPage = page.protocol === 'file:' || /index\.prod\.html$/i.test(page.pathname)
    if (!isPluginPage) return null
    const u = new URL(file, page.href)
    const decoded = decodeURIComponent(u.pathname)
    if (/[^\x20-\x7E]/.test(decoded)) return null
    return u.href
  } catch {
    return null
  }
}

function externalLauncherUrl(): string | null {
  return launcherUrl('open-with.vbs')
}

/**
 * v0.7.57 / v0.7.61：用外部程序打开这个条目（右键「用外部程序打开」）。
 *
 * 为什么是「外部程序」而不是主程序里的「选择打开方式 > 多个外部图像软件」：
 *   主程序靠桌面端读注册表文件关联、直接启动对应 exe；插件 API（pixcall.shell / request 白名单）
 *   只有 shell.openExternal，既不能枚举本机装了哪些软件，也不能带参数启动指定 exe。
 *   v0.7.61 起改为：外部程序路径在设置里配置（默认 FastStone Image Viewer），
 *   启动器 open-with.vbs 通过剪贴板接收「程序 + 文件」两行原始路径，再用 ShellExecute 启动 ——
 *   这样中文/空格路径也能用，程序没配/路径失效时自动退回系统默认程序。
 */
export async function openEntryWithDefault(id: string, externalApp = ''): Promise<string> {
  const p = await entryPath(id)
  if (!p) throw new Error('宿主没给出这个条目的绝对路径')
  // 双引号会让启动器拼命令时串位；Windows 路径本身也不允许引号，这里直接剔掉防御一下
  const exe = String(externalApp || '').replace(/"/g, '').trim()
  const safePath = p.replace(/"/g, '')
  const launcher = externalLauncherUrl()
  if (launcher) {
    // 第 1 行 = 外部程序（可为空 → 启动器退回系统默认程序），第 2 行 = 文件
    await pixcall.clipboard.copyText(`${exe}\n${safePath}`)
    await pixcall.shell.openExternal(launcher)
    return p
  }
  // 兜底：没有启动器（dev / 安装路径含中文）→ 老办法，只能开纯 ASCII 路径
  await pixcall.shell.openExternal(pathToFileUrl(safePath))
  return p
}

/**
 * v0.7.63：把选中的库内文件以「Windows 文件列表（CF_HDROP）」写进系统剪贴板
 * （Ctrl+C / Ctrl+拖 用；粘到资源管理器或其他软件里就是这些文件）。
 *
 * 宿主插件 API 只有 clipboard.copyText / copyImage，没有「写文件列表」的接口，
 * 所以走和 open-with.vbs 同一套绕行：先 copyText 把绝对路径按行放进剪贴板 →
 * shell.openExternal 执行插件目录下的 copy-files.vbs → VBS 写临时 Unicode 列表 →
 * 隐藏 PowerShell 跑 Set-Clipboard -Path 换成标准文件列表（OS 层实测通过，中文路径完整）。
 * 返回实际写入的文件数（拿不到绝对路径的条目会被跳过）。
 */
export async function copyEntryFilesToClipboard(ids: string[]): Promise<number> {
  const paths: string[] = []
  for (const id of ids) {
    const p = await entryPath(id)
    if (p) paths.push(p.replace(/[\r\n]/g, ''))
  }
  if (paths.length === 0) throw new Error('宿主没给出这些条目的绝对路径')
  const launcher = launcherUrl('copy-files.vbs')
  if (!launcher) throw new Error('启动器 copy-files.vbs 不可用（插件目录路径含非 ASCII？）')
  await pixcall.clipboard.copyText(paths.join('\n'))
  await pixcall.shell.openExternal(launcher)
  return paths.length
}

/** 移动结果：ok = 宿主接受；failed = 抛错的那几条（逐条记原因，不整批回滚） */
export interface MoveOutcome {
  ok: string[]
  failed: { id: string; reason: string }[]
}

/**
 * v0.7.63：把条目移到目标文件夹（库内移动；parentId 传文件夹 id，库根用根夹 id）。
 * 宿主没有批量接口，N 张 = N 次 `entries.update({ id, parentId })`（插件 SDK 的 UpdateEntryInput.parentId）。
 * 真机探针 2026-12-31：单张 0.4 秒左右生效；逐条容错，失败的不整批回滚。
 */
export async function moveEntriesToFolder(
  ids: string[],
  parentId: string,
  onProgress?: (done: number, total: number) => void,
): Promise<MoveOutcome> {
  const ok: string[] = []
  const failed: { id: string; reason: string }[] = []
  for (const id of ids) {
    try {
      await pixcall.entries.update({ id, parentId })
      ok.push(id)
    } catch (e) {
      failed.push({ id, reason: String((e as Error)?.message ?? e).slice(0, 120) })
    }
    const done = ok.length + failed.length
    // 大批量时每 10 条报一次进度（每条都 setState 会让 React 重渲染几百次）
    if (done % 10 === 0 || done === ids.length) onProgress?.(done, ids.length)
  }
  return { ok, failed }
}

/** 删除结果：ok = 宿主接受（`moveToTrash` 正常返回）；failed = 抛错的那些（逐条记原因，不再一条失败整批报废） */
export interface TrashOutcome {
  ok: string[]
  failed: { id: string; reason: string }[]
}

/**
 * 逐个移入回收站。宿主没有批量接口，所以 N 张 = N 次请求。
 * 2026-11-30：加 onProgress —— 文件夹为单位一次可能几百张，不报进度会像卡死。
 * 2026-12-02 v0.7.5：不再"一条抛错就整批中断"——以前第 37 张失败，后面 380 张根本没发出去，
 * 而调用方还以为整批都删了。现在逐条接住异常，成功的进 ok、失败的带原因进 failed。
 */
export async function trashEntries(
  ids: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<TrashOutcome> {
  const ok: string[] = []
  const failed: { id: string; reason: string }[] = []
  for (const id of ids) {
    try {
      await pixcall.entries.moveToTrash(id)
      ok.push(id)
    } catch (e) {
      failed.push({ id, reason: String((e as Error)?.message ?? e).slice(0, 120) })
    }
    onProgress?.(ok.length + failed.length, ids.length)
  }
  return { ok, failed }
}

/**
 * 读宿主的回收站标记（2026-12-02 v0.7.5，替代原来的 `aliveIds`）。
 *
 * **为什么要重写**：旧实现只问"这个 id 还查得到吗"，把"查得到"当成"没删成"。
 * 真机上的事实是：条目移入回收站后 `entries.getByIds` **照样查得到**，只是身上带了
 * `isDeleted: true`。于是用户点「刷新」，插件把灰化全撤了 —— 删掉的东西又"活了回来"。
 *
 * 现在按宿主给的标记分四种，**只有明确说"没删"才算没删**：
 *   confirmed  明确读到 isDeleted/inTrash 为真 → 确实在废纸篓里
 *   gone       判定为已删 = confirmed ∪ 查不到 ∪ 宿主没给标记（默认按已删，因为 moveToTrash 已成功返回）
 *   alive      **明确**读到标记为假 → 真的还在库里（删除没生效）
 *   failed     这一批查询抛错 → 没核对上（保持原样，不猜）
 */
export interface TrashReadback {
  confirmed: Set<string>
  gone: Set<string>
  alive: Set<string>
  failed: Set<string>
}

/** 宿主可能用 `isDeleted`（条目）或 `inTrash`（文件夹），d.ts 不敢全信，认识的都试一遍 */
function deletedFlag(e: unknown): boolean | undefined {
  if (!e || typeof e !== 'object') return undefined
  const o = e as Record<string, unknown>
  for (const k of ['isDeleted', 'inTrash', 'deleted', 'trashed']) {
    const v = o[k]
    if (typeof v === 'boolean') return v
  }
  return undefined
}

export async function readTrashState(ids: string[]): Promise<TrashReadback> {
  const rb: TrashReadback = { confirmed: new Set(), gone: new Set(), alive: new Set(), failed: new Set() }
  if (ids.length === 0) return rb
  const BATCH = 100
  for (let i = 0; i < ids.length; i += BATCH) {
    const chunk = ids.slice(i, i + BATCH).map(String)
    let list: Array<{ id?: string | number }> | null = null
    try {
      const res: unknown = await pixcall.entries.getByIds(chunk)
      // 与 mergeTagsInto 同一个教训：SDK 可能已经拆了一层，也可能原样返回，两种都接住
      list = (Array.isArray(res) ? res : ((res as { entries?: unknown[] } | null)?.entries ?? [])) as Array<{
        id?: string | number
      }>
    } catch {
      for (const id of chunk) rb.failed.add(id)
      continue
    }
    const got = new Map<string, unknown>()
    for (const e of list as unknown[]) {
      const id = (e as { id?: string | number } | null)?.id
      if (id != null) got.set(String(id), e)
    }
    for (const id of chunk) {
      if (!got.has(id)) {
        // 宿主完全不认识这个 id → 确实不在库里了
        rb.gone.add(id)
        continue
      }
      const flag = deletedFlag(got.get(id))
      if (flag === true) {
        rb.confirmed.add(id)
        rb.gone.add(id)
      } else if (flag === false) {
        rb.alive.add(id)
      } else {
        // 宿主没给回收站标记：这次删除是 moveToTrash 成功返回过的，按已删处理
        // （用户明确要求：已确认删除的，不能刷新一下又活回来）
        rb.gone.add(id)
      }
    }
  }
  return rb
}

/**
 * 复制图片到剪贴板。
 * 走「先拿字节 → blob URL → canvas 转 PNG」的路线：blob URL 与页面同源，
 * canvas 不会被污染，因此 toDataURL 可用；
 * 拿不到字节时退化为直接读宿主地址的 <img>（多半会被跨域污染，只在宿主放开 CORS 时成功）。
 */
export async function copyImageToClipboard(e: MediaEntry, fileServer: string): Promise<string> {
  const url = masterUrlOf(fileServer, e)
  if (!url) throw new Error('这个条目没有可读的原图地址')
  const bytes = await fetchBytes(url)
  if (bytes.length > 40 * 1024 * 1024) throw new Error('图片超过 40MB，剪贴板放不下')

  const mime = mimeOf(e)
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const blobUrl = URL.createObjectURL(new Blob([blobPart(bytes)], { type: mime }))
    const img = new Image()
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth || 1
        canvas.height = img.naturalHeight || 1
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('无法创建画布')
        ctx.drawImage(img, 0, 0)
        resolve(canvas.toDataURL('image/png'))
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)))
      } finally {
        URL.revokeObjectURL(blobUrl)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(blobUrl)
      reject(new Error('图片解码失败（格式可能不被支持）'))
    }
    img.src = blobUrl
  })
  await pixcall.clipboard.copyImage(dataUrl)
  return `${Math.round(bytes.length / 1024)}KB`
}

/* ══════════════ 标签 ══════════════ */

/* ══════════════ 打标签 ══════════════ */

/** 把异常翻成一句人话（宿主拒绝时常常只给一个字符串或 {message}） */
function errText(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === 'string') return e
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message)
  try {
    return JSON.stringify(e).slice(0, 120)
  } catch {
    return String(e)
  }
}

/** 从任意「可能是 tag、可能是 {tag}、可能是 id 数字/字符串」的东西里抠出 id 字符串 */
function tagIdOf(x: unknown): string | null {
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  const inner = 'tag' in o ? o.tag : o          // 宿主/ mock 可能多包一层 {tag}
  if (!inner || typeof inner !== 'object') return null
  const id = (inner as Record<string, unknown>).id
  return id === undefined || id === null ? null : String(id)
}

/**
 * 按名字找一个**精确同名**的标签 id。
 *
 * 三个坑（2026-11-28 真机踩到，务必别再犯）：
 *  ① **`tags.getByName()` 的真实返回是 `{ tags: Tag[] }`，不是 `Tag[]`。**
 *     SDK 的 `index.d.ts` 写着 `Promise<TTag[]>`，但实现是
 *     `getByName(e,r){ return n("library.tags.getByName",{create,tagName:e}) }` ——
 *     把宿主响应**原样**返回，宿主给的是 `{tags:[...]}`。
 *     旧代码按单对象读 `.id` → 永远 undefined → 每个名字都解析失败，
 *     最终报「没能解析出任何标签（名字为空，或宿主拒绝新建）」。
 *  ② 既然是模糊搜索，就不能拿第一个凑数：搜「珠宝」可能先返回「非珠宝」，
 *     凑数会把标签打错。**只有名字完全相同才算命中，否则宁可为它新建一个。**
 *  ③ 兼容三种形状（`{tags:[]}` / `[]` / 单个 Tag），免得宿主哪天又变。
 */
async function resolveTagId(name: string): Promise<string | null> {
  const res: unknown = await pixcall.tags.getByName(name).catch(() => null)
  let list: unknown[] = []
  if (Array.isArray(res)) list = res
  else if (res && typeof res === 'object') {
    const bag = (res as Record<string, unknown>).tags
    list = Array.isArray(bag) ? bag : [res]
  }
  const want = name.trim()
  for (const t of list) {
    if (!t || typeof t !== 'object') continue
    const tag = t as { id?: unknown; name?: unknown }
    if (typeof tag.name !== 'string' || tag.name.trim() !== want) continue
    if (tag.id === undefined || tag.id === null) continue
    return String(tag.id)
  }
  return null
}

export interface AddTagResult {
  /** 成功写入的条目数 */
  added: number
  /** 写入失败的条目数 */
  failed: number
  /** 本次涉及的标签数 */
  tags: number
  /** 拿到的真实标签 id（给调用方就地更新本地缓存用；拿不到只影响"立刻筛到"） */
  tagIds: string[]
  /** 降级/失败的说明，成功时也可有内容（例如某个名字只能交给宿主建） */
  problems: string[]
}

/**
 * 选中要打的标签。
 * `tagIds` = 从标签库点选的（**带 id，绝不按名字重查**）；
 * `names`  = 输入框里手打的、标签库里查不到的新名字（只有这些才允许新建）。
 */
export interface TagSel {
  tagIds: string[]
  names: string[]
}

/**
 * 批量给条目加标签。
 *
 * ★ 2026-12-01 v0.7.1 重写 —— **只认 id，不再有「按名字写」这条路**。
 *
 * 为什么（用户报的真问题）：从标签库点选已有标签，打完库里多出一个同名标签。
 * 根因是旧实现把 id 丢掉、只拿名字去 `getByName` 反查；反查一失手就退化成
 * `{type:'name', value:{name,tempId}}` —— 宿主见到"按名字写"就**顺手新建一个**，于是复制。
 * 现在：
 *   ① 点选的 → 直接用它的 id；
 *   ② 手打的名字 → 先按精确同名查宿主；查到用 id，查不到才 `create`；
 *   ③ `create` 失败 → **跳过并记问题，绝不退回按名字写**（宁可明确失败，也不污染标签库）。
 *
 * 代价（明确告知）：某个新标签建不出来时，这批图会少打这一个标签，并把原因写进 problems。
 * 这是刻意选的：可见的失败 ≫ 悄悄多出一个同名标签。
 */
export async function addTags(
  entryIds: string[],
  sel: TagSel,
  groupId: string | null,
  onProgress?: (done: number, total: number) => void,
): Promise<AddTagResult> {
  const wantNames: string[] = []
  for (const raw of sel.names) {
    const n = normalizeTagName(raw)
    if (n && !wantNames.includes(n)) wantNames.push(n)
  }
  if (sel.tagIds.length === 0 && wantNames.length === 0) throw new Error('没有要打的标签（既没点选，也没输入名字）')
  if (entryIds.length === 0) throw new Error('没有选中任何图片')

  const inputs: EntryTagInput[] = []
  const ids: string[] = []
  const problems: string[] = []
  const seen = new Set<string>()

  const push = (id: string) => {
    if (seen.has(id)) return
    seen.add(id)
    inputs.push({ type: 'id', value: id })
    ids.push(id)
  }

  // ① 点选的：直接认 id
  for (const id of sel.tagIds) push(String(id))

  // ② 手打的：宿主已存在则用 id，否则显式新建
  for (const name of wantNames) {
    let id = await resolveTagId(name)
    if (!id) {
      try {
        // SDK 实现里已经取过 `.tag`；tagIdOf 再兼容一层 {tag} 包装，防宿主/mock 变脸。
        const created: unknown = await pixcall.tags.create({ name, groupId: groupId ?? null })
        id = tagIdOf(created)
        if (!id) problems.push(`新建「${name}」返回里没有 id：${errText(created)}`)
      } catch (e) {
        problems.push(`新建「${name}」失败：${errText(e)}`)
      }
    }
    if (id) push(id)
    // 建不出来的名字直接放弃 —— 这里以前会退回 {type:'name'}，正是复制同名标签的元凶
  }

  if (inputs.length === 0) {
    throw new Error(`一个标签都没能落到 id 上：${problems.join('；') || '没有可用标签'}`)
  }

  let added = 0
  let failed = 0
  let lastErr = ''
  for (const eid of entryIds) {
    try {
      await pixcall.entries.update({ id: eid, tags: inputs, addTags: true })
      added += 1
    } catch (e) {
      failed += 1
      lastErr = errText(e)
    }
    onProgress?.(added + failed, entryIds.length)
  }
  if (added === 0) {
    throw new Error(`写入全部失败（${failed} 张）：${lastErr || `标签数 ${inputs.length}`}`)
  }

  return { added, failed, tags: inputs.length, tagIds: Array.from(new Set(ids)), problems }
}

/* ══════════════ 按「目标状态」对齐标签（2026-12-03 v0.7.9） ══════════════ */

/**
 * 打标签面板的新语义：每个标签是一个**开关**，不是"只加不减"的待打列表。
 *   `onTagIds`  = 这批图都要有的（用户点成紫底）
 *   `offTagIds` = 这批图都不要的（用户从紫底点回白底 = 移除）
 *   `names`     = 库里没有的名字（应用时新建，建好即视为 on）
 */
export interface TagPlan {
  onTagIds: string[]
  offTagIds: string[]
  names: string[]
  /**
   * v0.7.40：面板里用户这次「点上」的先后顺序（'id'=已有标签，'name'=待新建名字）。
   * 应用成功且真改动了（changed > 0）后，App 按这个顺序补记「最近使用」标签 ——
   * 与点标签时即时记的口径一致：取消/移除的不算「用过」，不进这里。
   * 可选：老调用方（不传）就只按 onTagIds 顺序补记。
   */
  bumpOrder?: TagBumpRef[]
}

export type TagBumpRef = { type: 'id'; id: string } | { type: 'name'; name: string }

export interface SetTagResult {
  /** 真正改动过的条目数（算完发现没变化的不计） */
  changed: number
  failed: number
  /** 本次实际加上 / 去掉的标签 id（新建出来的也在 onIds 里） */
  onIds: string[]
  offIds: string[]
  /** 写成功的那批条目，写完之后的**全量** tagIds —— 给调用方就地更新本地缓存用 */
  finalTagIds: Map<string, string[]>
  /** plan.names 里每个名字最终落到的标签 id（新建的 / 库里本来就同名的）—— v0.7.40 给「最近使用」补记用 */
  nameIds: Map<string, string>
  problems: string[]
}

/**
 * 批量读条目的现有标签。
 *
 * ★ 为什么必须读：`entries.update` 的 `tags` 是**整份替换**（除非带 `addTags:true`），
 *   不先读就会把这张图原有的标签全抹掉。
 * ★ 为什么读失败要**跳过这张**而不是当成"没有标签"：把"读不到"当成空，
 *   一次网络抖动就能清空几十张图的标签，而且标签没有回收站、撤不回来。
 *   宁可少改一张并报出来，也不能赌。
 */
async function readTagIdsBulk(entryIds: string[]): Promise<{ ok: Map<string, string[]>; bad: number }> {
  const ok = new Map<string, string[]>()
  let bad = 0
  const CHUNK = 100
  for (let i = 0; i < entryIds.length; i += CHUNK) {
    const part = entryIds.slice(i, i + CHUNK)
    let res: unknown
    try {
      res = await pixcall.entries.getByIds(part)
    } catch {
      bad += part.length
      continue
    }
    // SDK 可能已经拆了一层、也可能原样给 {entries}（踩过多次，两种都接住）
    const rows: unknown[] = Array.isArray(res)
      ? res
      : ((res as { entries?: unknown[] } | null)?.entries ?? [])
    const got = new Set<string>()
    for (const raw of rows) {
      if (!raw || typeof raw !== 'object') continue
      const row = raw as { id?: unknown; tagIds?: unknown; tags?: unknown }
      if (row.id === undefined || row.id === null) continue
      const id = String(row.id)
      let ids: string[] = []
      if (Array.isArray(row.tagIds)) ids = row.tagIds.map((t) => String(t))
      else if (Array.isArray(row.tags)) {
        // 有的宿主把 tags 给成对象数组；只取带 id 的
        ids = row.tags
          .map((t) => (t && typeof t === 'object' ? (t as { id?: unknown }).id : t))
          .filter((t) => t !== undefined && t !== null)
          .map((t) => String(t))
      }
      ok.set(id, ids)
      got.add(id)
    }
    bad += part.filter((id) => !got.has(id)).length
  }
  return { ok, bad }
}

/**
 * 按目标状态把标签对齐。与 {@link addTags}（只加不减，走 `addTags:true`）是两条路：
 * 这条要能"减"，而 SDK 没有 removeTag，只能读出全量 → 改 → 整份写回。
 *
 * @param entryIds 这批图
 * @param plan     目标状态
 * @param groupId  新建标签挂哪个组（null = 未分组）
 */
export async function setTags(
  entryIds: string[],
  plan: TagPlan,
  groupId: string | null,
  onProgress?: (done: number, total: number) => void,
): Promise<SetTagResult> {
  if (entryIds.length === 0) throw new Error('没有选中任何图片')

  const problems: string[] = []
  const onIds: string[] = []
  const nameIds = new Map<string, string>()
  const seen = new Set<string>()
  const wantIt = (id: string) => {
    if (seen.has(id)) return
    seen.add(id)
    onIds.push(id)
  }
  for (const id of plan.onTagIds) wantIt(String(id))

  // 手打的新名字：先按精确同名查，查不到才建（与 addTags 同一条铁律：绝不按名字写）
  const wantNames: string[] = []
  for (const raw of plan.names) {
    const n = normalizeTagName(raw)
    if (n && !wantNames.includes(n)) wantNames.push(n)
  }
  for (const name of wantNames) {
    let id = await resolveTagId(name)
    if (!id) {
      try {
        const created: unknown = await pixcall.tags.create({ name, groupId: groupId ?? null })
        id = tagIdOf(created)
        if (!id) problems.push(`新建「${name}」返回里没有 id：${errText(created)}`)
      } catch (e) {
        problems.push(`新建「${name}」失败：${errText(e)}`)
      }
    }
    if (id) {
      wantIt(id)
      nameIds.set(name, id)
    }
  }

  // 同一个标签既"要"又"不要" —— 以"要"为准（正常 UI 走不到，防手抖/防以后改坏）
  const offIds = Array.from(new Set(plan.offTagIds.map((t) => String(t)))).filter((t) => !seen.has(t))
  if (onIds.length === 0 && offIds.length === 0) {
    throw new Error(`没有可对齐的标签${problems.length > 0 ? `（${problems.join('；')}）` : ''}`)
  }

  const { ok: before, bad } = await readTagIdsBulk(entryIds)
  const offSet = new Set(offIds)
  const finalTagIds = new Map<string, string[]>()
  let changed = 0
  let failed = bad
  let lastErr = ''

  let done = 0
  for (const eid of entryIds) {
    done += 1
    onProgress?.(done, entryIds.length)
    const cur = before.get(eid)
    // 读不到这一张 → 跳过（见 readTagIdsBulk 的注释：绝不能把"读不到"当成"没有标签"）
    if (!cur) continue
    const next = cur.filter((t) => !offSet.has(t))
    for (const t of onIds) if (!next.includes(t)) next.push(t)
    const same = next.length === cur.length && next.every((t, i) => t === cur[i])
    if (same) {
      finalTagIds.set(eid, cur)
      continue
    }
    try {
      // ⚠ 不带 addTags：这里要的就是整份替换
      await pixcall.entries.update({ id: eid, tags: next.map((v) => ({ type: 'id', value: v })) })
      finalTagIds.set(eid, next)
      changed += 1
    } catch (e) {
      failed += 1
      lastErr = errText(e)
    }
  }

  if (changed === 0 && failed === 0) {
    // 全部都没变化是合法结果（用户点开又原样关掉），交给调用方给一句"没有变化"
    return { changed: 0, failed: 0, onIds, offIds, finalTagIds, nameIds, problems }
  }
  if (changed === 0 && lastErr) {
    throw new Error(`写入全部失败（${failed} 张）：${lastErr}`)
  }
  return { changed, failed, onIds, offIds, finalTagIds, nameIds, problems }
}

/* ══════════════ 标签整理：合并同名 / 冒号改名（2026-12-01 v0.7.1） ══════════════ */

export interface MergeResult {
  /** 最终保留（或新建）的标签 id */
  targetId: string
  /** 目标是不是这次新建的 */
  created: boolean
  /** 成功搬到目标标签上的条目数 */
  moved: number
  /** 出错条目数 */
  failed: number
  /** 当前已不含来源标签而跳过的条目数 */
  skipped: number
  problems: string[]
}

/**
 * 把一个（或几个）标签名下的条目，改挂到目标标签上。
 *
 * 用途：同名合并、带冒号标签改名（SDK 没有 tags.update/delete，只能"新建+搬家"）。
 *
 * ★ 为什么不丢标签：**每条都先 `getByIds` 现读最新 tagIds**，再"去掉来源、补上目标"整体写回，
 *   不用本地扫描缓存覆盖。缓存可能是几小时前的，直接覆盖会把你期间新加的标签抹掉。
 *
 * @param target 目标：已有 id 就复用；id 为空则先按 targetName 新建（groupId 沿用原组）
 * @param fromIds 来源标签 id（可能多个）
 */
export async function mergeTagsInto(
  target: { id: string | null; name: string; groupId: string | null },
  fromIds: string[],
  entryIds: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<MergeResult> {
  const from = new Set(fromIds.map(String))
  const problems: string[] = []
  let targetId = target.id
  let created = false

  if (!targetId) {
    try {
      const made: unknown = await pixcall.tags.create({ name: target.name, groupId: target.groupId ?? null })
      targetId = tagIdOf(made)
      created = Boolean(targetId)
      if (!targetId) problems.push(`新建「${target.name}」没返回 id：${errText(made)}`)
    } catch (e) {
      problems.push(`新建「${target.name}」失败：${errText(e)}`)
    }
    // 建不出目标就**一张都不动** —— 半途改挂到不存在的标签上等于把图扔进黑洞
    if (!targetId) throw new Error(`目标标签「${target.name}」建不出来，已中止（没有改动任何图）：${problems.join('；')}`)

    /**
     * 2026-12-03 v0.7.10：新建后**回读真实名字**。
     *
     * 宿主在"同一个组里已经有同名标签"时会**悄悄给新建的这个加后缀**（`精致` → `精致-（1）精致`）。
     * 这次整理的目的正是把这种脏名字消掉，如果新建出来又被改名，等于白干、还会让用户以为成功。
     * 所以：新建完立刻 getById 回读，名字对不上就**整处中止**（此时一张图都还没动），如实报出来。
     *
     * 读不到（接口报错/字段缺失）**不算失败** —— 不能把"没法验证"当成"验证不通过"。
     */
    let realName = ''
    try {
      const got: unknown = await pixcall.tags.getById(targetId)
      realName = String((got as { name?: unknown } | null)?.name ?? '').trim()
    } catch (e) {
      problems.push(`新建后没能回读「${target.name}」的名字（不当作失败）：${errText(e).slice(0, 100)}`)
    }
    if (realName && realName !== target.name.trim()) {
      throw new Error(
        `宿主把新建的「${target.name}」改名成了「${realName}」（同组已有同名标签），` +
          `这一处已跳过、没有改动任何图；请先把它合并掉再整理`,
      )
    }
  }

  let moved = 0
  let failed = 0
  let skipped = 0
  for (const eid of entryIds) {
    try {
      const res: unknown = await pixcall.entries.getByIds([eid])
      // SDK 实现里已经拆了一层（`(...).entries`），但 getByName 那次证明"实现随时可能是原样返回"，
      // 所以这里对 数组 / {entries} 两种都接住，别让形状差异变成"一张都没搬"。
      const list = Array.isArray(res)
        ? res
        : ((res as { entries?: unknown[] } | null)?.entries ?? [])
      const e = list[0] as { tagIds?: Array<string | number> } | undefined
      if (!e) {
        skipped += 1
        continue
      }
      const cur = (e.tagIds ?? []) as Array<string | number>
      const curStr = cur.map((t) => String(t))
      if (!curStr.some((t) => from.has(t))) {
        skipped += 1
        continue
      }
      const next: Array<string | number> = []
      for (let i = 0; i < cur.length; i += 1) if (!from.has(curStr[i])) next.push(cur[i])
      if (!curStr.includes(targetId) && !next.map(String).includes(targetId)) next.push(targetId)
      await pixcall.entries.update({
        id: eid,
        tags: next.map((v) => ({ type: 'id' as const, value: String(v) })),
        addTags: false,
      })
      moved += 1
    } catch (e) {
      failed += 1
      if (problems.length < 6) problems.push(`条目 ${String(eid).slice(-6)} 改挂失败：${errText(e)}`)
    }
    onProgress?.(moved + failed + skipped, entryIds.length)
  }

  return { targetId, created, moved, failed, skipped, problems }
}

/* ══════════════ 主程序看板 ══════════════ */

export interface BoardOption {
  id: string
  name: string
  count: number
  /** 宿主给的图标名与颜色（可能为 null）。面板上有就用，没有就用统一的书签图标 */
  icon?: string | null
  iconColor?: string | null
  /** 看板描述（宿主字段，可能为 null） */
  description?: string | null
  /** 创建时间（ISO 串），面板里排序/调试用 */
  createdAt?: string | null
}

/**
 * 读看板列表。
 *
 * v0.7.22：加 `query` —— 让**宿主**去按名字过滤（`boards.list` 原生支持 `query`），
 * 面板的搜索框因此不用先把几千个看板全拉到本地再筛。
 * 不带 query 时仍然翻页取到底（v0.7.0 起就这样：limit 100/页，最多 20 页）。
 */
export async function listBoards(query?: string): Promise<BoardOption[]> {
  const q = (query ?? '').trim()
  const out: BoardOption[] = []
  let cursor: string | undefined
  for (let guard = 0; guard < 20; guard += 1) {
    const page = await pixcall.boards.list(q ? { limit: 100, cursor, query: q } : { limit: 100, cursor })
    for (const b of page.boards ?? []) {
      out.push({
        id: String(b.id),
        name: b.name,
        count: Number(b.fileCount) || 0,
        icon: (b.icon as string | null) ?? null,
        iconColor: (b.iconColor as string | null) ?? null,
        description: (b.description as string | null) ?? null,
        createdAt: (b.createdAt as string | null) ?? null,
      })
    }
    if (!page.hasMore || !page.nextCursor) break
    cursor = String(page.nextCursor)
  }
  return out
}

/* ══════════ 最近用过的看板（v0.7.22）══════════
 * 主程序那个面板左栏有「最近」，但 SDK 的 Board 里**没有**「最近使用时间」这种字段
 * （只有 createdAt / ranking）。所以这一栏只能插件自己记：用插件往哪个看板推过图，
 * 就把那个 id + 时间记一笔（存在 storage，跨会话）。
 * 只存 {id, at}，名字每次从实时列表里反查 —— 看板改名了也不会显示旧名字。
 */
const RECENT_BOARDS_KEY = 'recent-boards'
/** 8 个：截图里主程序左栏也是一屏的量，多了就变成"又一个列表" */
export const MAX_RECENT_BOARDS = 8

export interface RecentBoardHit {
  id: string
  at: number
}

export async function loadRecentBoards(): Promise<RecentBoardHit[]> {
  try {
    const raw = await pixcall.storage.get(RECENT_BOARDS_KEY)
    if (!raw) return []
    const v = JSON.parse(raw) as unknown
    if (!Array.isArray(v)) return []
    const out: RecentBoardHit[] = []
    for (const x of v) {
      if (!x || typeof x !== 'object') continue
      const id = String((x as { id?: unknown }).id ?? '')
      const at = Number((x as { at?: unknown }).at ?? 0)
      if (!id || !Number.isFinite(at)) continue
      if (out.some((y) => y.id === id)) continue
      out.push({ id, at })
      if (out.length >= MAX_RECENT_BOARDS) break
    }
    return out
  } catch {
    return []
  }
}

/** 记一笔「刚往这个看板推过图」，返回新的最近列表（把重复项提到最前） */
export async function bumpRecentBoard(id: string): Promise<RecentBoardHit[]> {
  const prev = await loadRecentBoards()
  const next: RecentBoardHit[] = [{ id, at: Date.now() }, ...prev.filter((x) => x.id !== id)].slice(0, MAX_RECENT_BOARDS)
  try {
    await pixcall.storage.set(RECENT_BOARDS_KEY, JSON.stringify(next))
  } catch {
    /* 存不下就算了：它只是"顺手一点"的便利，不该让推送失败 */
  }
  return next
}

/** 新建看板（挂在库根下）：filters 传 '{}' = 手动型看板，条目靠 createBoardEntry 逐条加 */
export async function createBoard(name: string, parentId = '1'): Promise<string> {
  const b = await pixcall.boards.create({ name, filters: '{}', parentId })
  return String(b.id)
}

export async function addEntriesToBoard(boardId: string, entryIds: string[]): Promise<number> {
  let n = 0
  for (const id of entryIds) {
    await pixcall.boards.createBoardEntry({ boardId, entryId: id })
    n += 1
  }
  return n
}

/* ══════════════ 导出 / 复制到文件夹 ══════════════ */

export interface TransferProgress {
  (done: number, total: number, note: string): void
}

/** 单个文件直接触发下载（体积小、不打包更省事） */
export async function downloadOne(e: MediaEntry, fileServer: string): Promise<void> {
  const url = masterUrlOf(fileServer, e)
  if (!url) throw new Error('没有可读的原图地址')
  const bytes = await fetchBytes(url)
  const blob = new Blob([blobPart(bytes)], { type: mimeOf(e) })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = e.name || `${e.id}`
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

/** 打包下载：不依赖任何宿主写能力，只要能读到字节 */
export async function zipDownload(
  entries: MediaEntry[],
  fileServer: string,
  zipName: string,
  onProgress?: TransferProgress,
): Promise<{ count: number; bytes: number }> {
  const items: { name: string; data: Uint8Array }[] = []
  const used = new Set<string>()
  let total = 0
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i]
    const url = masterUrlOf(fileServer, e)
    if (!url) continue
    onProgress?.(i, entries.length, e.name || e.id)
    try {
      const data = await fetchBytes(url)
      total += data.length
      items.push({ name: uniqueName(used, e.name || `${e.id}.jpg`), data })
    } catch {
      /* 单张失败跳过，最后报总数 */
    }
  }
  if (items.length === 0) throw new Error('一张都没读到 —— 宿主图片服务可能不允许跨域读取')
  onProgress?.(entries.length, entries.length, '打包中')
  const blob = makeZip(items)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = zipName
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  return { count: items.length, bytes: total }
}

/**
 * 复制文件到指定文件夹（真正的写盘）。
 *
 * ★ 2026-11-28 真机实测结论：**走不通**。
 *   探针在真机上返回「宿主没有接受这个中转包（fs.getHandleForFile 返回空）」——
 *   Electron 的 getHandleForFile 要的是磁盘上有真实路径的 File，内存里拼出来的 ZIP 没有路径。
 *   所以 UI 里已经不再挂这个入口（右键改为「导出到下载文件夹（ZIP）」），
 *   代码与探针保留，作为「宿主以后开放写盘」时的验证工具，别再拿它当可用功能宣传。
 */
export async function copyToFolder(
  entries: MediaEntry[],
  fileServer: string,
  onProgress?: TransferProgress,
): Promise<{ count: number; dir: string }> {
  const picked = await pixcall.fs.showOpenDialog({ properties: ['openDirectory'] })
  if (picked.canceled || picked.handles.length === 0) throw new Error('CANCELED')
  const dest = picked.handles.find((h) => h.kind === 'directory')
  if (!dest) throw new Error('选中的不是一个文件夹')

  const items: { name: string; data: Uint8Array }[] = []
  const used = new Set<string>()
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i]
    const url = masterUrlOf(fileServer, e)
    if (!url) continue
    onProgress?.(i, entries.length, e.name || e.id)
    try {
      const data = await fetchBytes(url)
      items.push({ name: uniqueName(used, e.name || `${e.id}.jpg`), data })
    } catch {
      /* 跳过 */
    }
  }
  if (items.length === 0) throw new Error('一张都没读到 —— 宿主图片服务可能不允许跨域读取')

  onProgress?.(0, items.length, '正在生成中转包')
  const blob = makeZip(items)
  const file = new File([blob], `pixcall-export-${Date.now()}.zip`, { type: 'application/zip' })
  const zipHandle = await pixcall.fs.getHandleForFile(file)
  if (!zipHandle) throw new Error('宿主没有接受这个中转包（fs.getHandleForFile 返回空）')

  for (let i = 0; i < items.length; i += 1) {
    onProgress?.(i, items.length, items[i].name)
    await pixcall.zip.extractEntry(zipHandle, items[i].name, dest, items[i].name)
  }
  let dir = ''
  try {
    dir = await pixcall.fs.resolvePath(dest, '.')
  } catch {
    dir = ''
  }
  return { count: items.length, dir }
}

/* ══════════════ 能力探针 ══════════════ */

export type ProbeStatus = 'ok' | 'fail' | 'skip'

export interface ProbeResult {
  id: string
  label: string
  status: ProbeStatus
  detail: string
  /** 这一项决定哪个功能可用 */
  gates: string
}

export interface ProbeSample {
  entry: MediaEntry | null
  fileServer: string
}

const PROBE_KEY = 'caps-probe'

export async function loadProbeResults(): Promise<ProbeResult[] | null> {
  try {
    const raw = await pixcall.storage.get(PROBE_KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? (v as ProbeResult[]) : null
  } catch {
    return null
  }
}

async function saveProbeResults(list: ProbeResult[]): Promise<void> {
  await pixcall.storage.set(
    PROBE_KEY,
    JSON.stringify(list.map((r) => ({ ...r, detail: r.detail.slice(0, 300) }))),
  ).catch(() => {})
}

/** 跑一遍全部探针；不改任何用户数据（唯一会写盘的是「写盘」项，且要用户选目录） */
export async function runProbes(sample: ProbeSample, opts?: { write?: boolean }): Promise<ProbeResult[]> {
  const out: ProbeResult[] = []
  const e = sample.entry
  const url = e ? masterUrlOf(sample.fileServer, e) : null

  const push = (r: ProbeResult) => out.push(r)

  // P1 读原图字节
  let bytes: Uint8Array | null = null
  if (!url) {
    push({ id: 'fetch', label: '读取原图字节', status: 'skip', detail: '没有可用的样图', gates: '导出 / 复制图片' })
  } else {
    const t0 = performance.now()
    try {
      bytes = await fetchBytes(url)
      push({
        id: 'fetch',
        label: '读取原图字节',
        status: 'ok',
        detail: `${Math.round(bytes.length / 1024)}KB，用时 ${Math.round(performance.now() - t0)}ms`,
        gates: '导出 / 复制图片',
      })
    } catch (err) {
      push({
        id: 'fetch',
        label: '读取原图字节',
        status: 'fail',
        detail: String((err as Error)?.message ?? err),
        gates: '导出 / 复制图片',
      })
    }
  }

  // P2 剪贴板（真实写入，成功后你自己的剪贴板里就是这张图）
  if (e && bytes) {
    try {
      const info = await copyImageToClipboard(e, sample.fileServer)
      push({ id: 'clipboard', label: '复制图片到剪贴板', status: 'ok', detail: `已写入剪贴板（${info}）`, gates: '复制图片' })
    } catch (err) {
      push({ id: 'clipboard', label: '复制图片到剪贴板', status: 'fail', detail: String((err as Error)?.message ?? err), gates: '复制图片' })
    }
  } else {
    push({ id: 'clipboard', label: '复制图片到剪贴板', status: 'skip', detail: '上一步没拿到字节', gates: '复制图片' })
  }

  // P3 取路径 / 在资源管理器中显示
  if (e) {
    const p = await entryPath(e.id)
    push({
      id: 'reveal',
      label: '在资源管理器中显示',
      status: p ? 'ok' : 'fail',
      detail: p ?? 'entries.getPath 返回空（宿主不给路径，reveal 可能仍可用）',
      gates: '在资源管理器中显示 / 复制路径',
    })
  } else {
    push({ id: 'reveal', label: '在资源管理器中显示', status: 'skip', detail: '没有样图', gates: '在资源管理器中显示 / 复制路径' })
  }

  // P4 看板
  try {
    const list = await listBoards()
    push({
      id: 'boards',
      label: '主程序看板',
      status: 'ok',
      detail: `${list.length} 个看板：${list.slice(0, 3).map((b) => b.name).join(' / ') || '（无）'}`,
      gates: '加入主程序看板',
    })
  } catch (err) {
    push({ id: 'boards', label: '主程序看板', status: 'fail', detail: String((err as Error)?.message ?? err), gates: '加入主程序看板' })
  }

  // P5 写盘（会弹目录选择；用户不选就算 skip）
  if (!opts?.write) {
    push({
      id: 'write',
      label: '写文件到指定文件夹',
      status: 'skip',
      detail: '未测试（要弹目录选择框，需手动触发）',
      gates: '（平台限制，不门控功能）',
    })
  } else if (!bytes || !e) {
    push({ id: 'write', label: '写文件到指定文件夹', status: 'skip', detail: '上一步没拿到字节', gates: '（平台限制，不门控功能）' })
  } else {
    try {
      const r = await copyToFolder([e], sample.fileServer)
      push({ id: 'write', label: '写文件到指定文件夹', status: 'ok', detail: `已写入 1 个文件 → ${r.dir || '所选目录'}`, gates: '（平台限制，不门控功能）' })
    } catch (err) {
      const msg = String((err as Error)?.message ?? err)
      push({
        id: 'write',
        label: '写文件到指定文件夹',
        status: msg === 'CANCELED' ? 'skip' : 'fail',
        detail: msg === 'CANCELED' ? '你取消了目录选择' : msg,
        gates: '（平台限制，不门控功能）',
      })
    }
  }

  await saveProbeResults(out)
  return out
}

/** 某个能力是否被探针确认过（没跑过 = false，UI 据此提示） */
export function gateOk(list: ProbeResult[] | null, id: string): boolean {
  if (!list) return false
  return list.some((r) => r.id === id && r.status === 'ok')
}
