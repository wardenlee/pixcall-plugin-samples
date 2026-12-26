/*
 * 极简 ZIP 打包（2026-11-27 v0.5.0 新增）
 *
 * 为什么需要它：
 *   宿主插件 API 里**没有任何写文件的方法**（fs 只有 read / stat / readdir / rm / utimes）。
 *   唯一的写盘原语是 zip.extractEntry(handle, entryName, destDir, destPath)
 *   —— 它能把 zip 里的一个条目解到「用户选的目录句柄」里。
 *   于是思路是：把要导出的图片在内存里打成一个 zip → 换句柄 → 逐条解到目标目录。
 *   即使这条路不通，这个 zip 也能直接 blob 下载，作为降级方案。
 *
 * 只用 store（不压缩）：
 *   图片本来就是压缩格式，deflate 收益极小；store 不引入任何依赖、内存只多一份。
 *   ZIP64 / 加密 / 分卷一律不支持（单批上限在 UI 里限制）。
 */

/**
 * TS 5.9 的 DOM 类型把 BlobPart 收窄成「ArrayBuffer 视图」，
 * 而 Uint8Array 的泛型参数默认是 ArrayBufferLike（可能是 SharedArrayBuffer）。
 * 运行期完全没问题，这里做一次显式收窄，免得到处写 as。
 */
export function blobPart(u: Uint8Array): BlobPart {
  return u as unknown as BlobPart
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(buf: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export interface ZipItem {
  /** 压缩包内路径；重名由调用方先处理 */
  name: string
  data: Uint8Array
  /** 修改时间，缺省=当前 */
  date?: Date
}

function dosTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear())
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  }
}

/** 打包成 Blob（MIME 用 zip） */
export function makeZip(items: ZipItem[]): Blob {
  const enc = new TextEncoder()
  const parts: BlobPart[] = []
  const central: Uint8Array[] = []
  let offset = 0

  for (const it of items) {
    const nameBuf = enc.encode(it.name)
    const crc = crc32(it.data)
    const t = dosTime(it.date ?? new Date())
    const local = new Uint8Array(30 + nameBuf.length)
    const dv = new DataView(local.buffer)
    dv.setUint32(0, 0x04034b50, true)
    dv.setUint16(4, 20, true) // version needed = 2.0
    dv.setUint16(6, 0x0800, true) // bit 11 = 文件名按 UTF-8
    dv.setUint16(8, 0, true) // method 0 = store
    dv.setUint16(10, t.time, true)
    dv.setUint16(12, t.date, true)
    dv.setUint32(14, crc, true)
    dv.setUint32(18, it.data.length, true)
    dv.setUint32(22, it.data.length, true)
    dv.setUint16(26, nameBuf.length, true)
    dv.setUint16(28, 0, true)
    local.set(nameBuf, 30)

    const cd = new Uint8Array(46 + nameBuf.length)
    const cv = new DataView(cd.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true) // version made by
    cv.setUint16(6, 20, true) // version needed
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, t.time, true)
    cv.setUint16(14, t.date, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, it.data.length, true)
    cv.setUint32(24, it.data.length, true)
    cv.setUint16(28, nameBuf.length, true)
    cv.setUint16(30, 0, true) // extra len
    cv.setUint16(32, 0, true) // comment len
    cv.setUint16(34, 0, true) // disk start
    cv.setUint16(36, 0, true) // internal attrs
    cv.setUint32(38, 0, true) // external attrs
    cv.setUint32(42, offset, true) // local header offset
    cd.set(nameBuf, 46)

    parts.push(blobPart(local), blobPart(it.data))
    central.push(cd)
    offset += local.length + it.data.length
  }

  let cdSize = 0
  for (const c of central) cdSize += c.length
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, items.length, true)
  ev.setUint16(10, items.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)
  ev.setUint16(20, 0, true)

  return new Blob([...parts, ...central.map(blobPart), blobPart(eocd)], { type: 'application/zip' })
}

/** 重名去重：`a.jpg` → `a (2).jpg` */
export function uniqueName(used: Set<string>, name: string): string {
  if (!used.has(name)) {
    used.add(name)
    return name
  }
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  for (let i = 2; i < 10000; i += 1) {
    const next = `${base} (${i})${ext}`
    if (!used.has(next)) {
      used.add(next)
      return next
    }
  }
  const fallback = `${base}-${Date.now()}${ext}`
  used.add(fallback)
  return fallback
}
