/*
 * 截图脚本 v0.7.8（单图右侧「文件信息」面板）
 *
 * 用 mock 宿主 + 生成的假图片，把四个界面各截一张：
 *   1 筛选页（含范围胶囊、命中数、数据来源）
 *   2 范围下拉面板（文件夹树）
 *   3 看图网格
 *   4 单图查看器（三窗口图标 + 胶片条）
 *
 * 运行：
 *   NODE_PATH=C:\Users\Administrator\.workbuddy\binaries\node\workspace\node_modules \
 *     node scripts/shoot-v078.cjs
 */

const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const IMG_DIR = 'C:/Users/Administrator/AppData/Local/Temp/pixcall-shot-img'
const PORT = 5245
const shorts = (p) => path.join(ROOT, p)

const F1 = '506255972227851264'
const F1A = '506255972227851265'
const F1B = '506255972227851266'
const F2 = '641492984815133696'

const folders = [
  { id: '1', name: '参考案例', parentId: '0', fileCount: 90, inTrash: false },
  { id: F1, name: '01-品牌珠宝空间-557', parentId: '1', fileCount: 62, inTrash: false },
  { id: F1A, name: '01a-商场店-312', parentId: F1, fileCount: 40, inTrash: false },
  { id: F1B, name: '01b-街边店-245', parentId: F1, fileCount: 22, inTrash: false },
  { id: F2, name: '02-同业珠宝空间-512', parentId: '1', fileCount: 28, inTrash: false },
]

const tagGroups = [
  { id: 'g1', name: '1-品类（每图=1）' },
  { id: 'g2', name: '2-空间（每图≤1-2）' },
  { id: 'g3', name: '3-风格（每图≤1-2）' },
]
const tags = [
  { id: 't11', name: '珠宝', groupId: 'g1' },
  { id: 't12', name: '非珠宝', groupId: 'g1' },
  { id: 't13', name: '3D模型', groupId: 'g1' },
  { id: 't21', name: '店铺-商场店', groupId: 'g2' },
  { id: 't22', name: '店铺-街边店', groupId: 'g2' },
  { id: 't23', name: '展柜-中岛', groupId: 'g2' },
  { id: 't24', name: '休息区', groupId: 'g2' },
  { id: 't31', name: '酷感', groupId: 'g3' },
  { id: 't32', name: '温柔', groupId: 'g3' },
  { id: 't33', name: '极简', groupId: 'g3' },
]

const names = [
  'IMG_0921_周大福-商场店-中岛展柜.png',
  'IMG_0922_老铺黄金-街边店-橱窗.png',
  'IMG_0923_某品牌-商场中庭-酷感金属.png',
  'IMG_0924_珠宝店-入口-暖光.png',
  'IMG_0925_柜台陈列-戒指区.png',
  'IMG_0926_休息区-软装.png',
  'IMG_0927_墙面展示-极简.png',
  'IMG_0928_橱窗-丝绒背景.png',
  'IMG_0929_中岛-环形展柜.png',
  'IMG_0930_收银台-灯箱.png',
]

const entries = []
for (let i = 0; i < 90; i++) {
  const parent = i < 40 ? F1A : i < 62 ? F1B : F1
  const tagsFor = []
  tagsFor.push(i % 5 === 0 ? 't12' : i % 7 === 0 ? 't13' : 't11')
  tagsFor.push(i % 3 === 0 ? 't21' : i % 3 === 1 ? 't22' : 't23')
  if (i % 4 !== 3) tagsFor.push(i % 2 === 0 ? 't31' : 't32')
  entries.push({
    id: '65' + String(1000000000000000 + i),
    name: `${names[i % names.length].replace('.png', '')}_${i}.png`,
    contentHash: 'c' + String(i).padStart(6, '0'),
    parentId: parent,
    isFolder: false,
    mediaType: i % 23 === 0 ? 'video' : 'image',
    imageWidth: 4000 + (i % 3) * 100,
    imageHeight: 3000,
    tagIds: tagsFor,
    // v0.7.8：右侧「文件信息」要读的字段（真宿主每条都有）
    description: i % 7 === 0 ? '暖光下的中岛环形展柜，金属柜边与丝绒面对比' : '',
    size: 1024 * (200 + i),
    fileType: i % 23 === 0 ? 'mp4' : 'png',
    contentType: i % 23 === 0 ? 'video/mp4' : 'image/png',
    hasAlpha: i % 5 === 0,
    creation: '2024-03-11T08:20:00.000Z',
    modification: '2024-03-11T08:40:00.000Z',
    createdAt: '2026-11-20T02:30:00.000Z',
    updatedAt: '2026-11-28T09:15:00.000Z',
    sourcePath: 'D:/1-参考案例/01-品牌珠宝空间-557',
  })
}

function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0])
      let file = null
      if (url.startsWith('/thumbs/')) {
        const n = hashNum(url.split('/').pop()) % 12
        file = path.join(IMG_DIR, `thumb-${n}.png`)
      } else if (url.startsWith('/masters/')) {
        const n = hashNum(url.split('/').pop()) % 12
        file = path.join(IMG_DIR, `master-${n}.png`)
      } else {
        file = path.join(ROOT, url === '/' ? 'index.prod.html' : url)
      }
      if (file && fs.existsSync(file) && fs.statSync(file).isFile()) {
        const ext = path.extname(file)
        res.writeHead(200, {
          'Content-Type': ext === '.js' ? 'text/javascript; charset=utf-8' : ext === '.css' ? 'text/css; charset=utf-8' : ext === '.html' ? 'text/html; charset=utf-8' : 'image/png',
        })
        res.end(fs.readFileSync(file))
      } else {
        res.writeHead(404)
        res.end('404')
      }
    })
    srv.listen(PORT, '127.0.0.1', () => resolve(srv))
  })
}

function hashNum(s) {
  let n = 0
  for (const ch of String(s)) n += ch.charCodeAt(0)
  return n
}

function preload() {
  return `(() => {
  const ENT = ${JSON.stringify(entries)};
  const FOLDERS = ${JSON.stringify(folders)};
  const TAGS = ${JSON.stringify(tags)};
  const GROUPS = ${JSON.stringify(tagGroups)};
  const LS = '__shot__:';
  const enc = new TextEncoder();
  const bytes = (s) => enc.encode(s || '').length;
  const total = () => Object.keys(localStorage).filter((k) => k.startsWith(LS)).reduce((n, k) => n + bytes(localStorage.getItem(k)), 0);
  const pageOf = (l, p, key) => { const lim = 200; const st = Number((p && p.cursor) || 0) || 0; const sl = l.slice(st, st + lim); const nx = st + sl.length < l.length ? String(st + sl.length) : null; return { [key]: sl, hasMore: nx !== null, nextCursor: nx }; };
  const R = {
    'getContext': () => ({ library: { path: 'D:/1-参考案例', fileServer: 'http://127.0.0.1:${PORT}' }, current: {}, env: {},
      invocation: { command: 'pixcall-filter.open', trigger: 'context_menu', selection: { entryIds: ['${F1}'] }, location: 'folder_tree' },
      preferences: { colorMode: 'light', locale: 'zh-CN' }, plugin: { id: 'x', name: 'x', version: '0', pluginPath: '/' }, view: { width: 1180, height: 820 } }),
    'library.entries.list': (p) => pageOf(ENT, p, 'entries'),
    'library.entries.listSelected': (p) => pageOf(ENT.slice(0, 5), p, 'entries'),
    // 与真宿主同形：宿主回 { entries: [...] }，SDK 替我们拆 .entries（回数组会让 SDK 取到 undefined）
    'library.entries.getByIds': (p) => ({ entries: (p.ids || []).map((id) => ENT.find((e) => e.id === id)).filter(Boolean) }),
    'library.entries.getPath': (p) => {
      const e = ENT.find((x) => x.id === p.id);
      if (!e) return '';
      const chain = [];
      let cur = FOLDERS.find((f) => f.id === e.parentId);
      while (cur) { chain.unshift(cur.name); cur = FOLDERS.find((f) => f.id === cur.parentId); }
      return 'D:/' + chain.join('/') + '/' + e.name;
    },
    'library.entries.getParentIds': (p) => {
      const e = ENT.find((x) => x.id === p.id);
      const out = [];
      let pid = e && e.parentId;
      while (pid && pid !== '0') { out.push(pid); const f = FOLDERS.find((x) => x.id === pid); pid = f && f.parentId; }
      return out;
    },
    'library.folders.list': () => ({ folders: FOLDERS, hasMore: false, nextCursor: null }),
    'library.tagGroups.list': () => ({ tagGroups: GROUPS, hasMore: false, nextCursor: null }),
    'library.tags.list': () => ({ tags: TAGS, hasMore: false, nextCursor: null }),
    'plugin.storage.get': (p) => localStorage.getItem(LS + p.key),
    'plugin.storage.set': (p) => { if (p.value == null) localStorage.removeItem(LS + p.key); else localStorage.setItem(LS + p.key, String(p.value)); return null; },
    'plugin.storage.delete': (p) => { localStorage.removeItem(LS + p.key); return null; },
    'plugin.storage.clear': () => { for (const k of Object.keys(localStorage)) if (k.startsWith(LS)) localStorage.removeItem(k); return null; },
    'window.close': () => null,
    'window.resize': () => { throw new Error('window.resize is only available in iframe plugins'); },
  };
  globalThis.__PIXCALL_PRELOAD_API__ = {
    window: { close: () => ({ type: 'ok', result: null }) },
    request: async (m, p) => { try { const f = R[m]; if (!f) throw new Error('Unsupported plugin API method: ' + m); return { type: 'ok', result: f(p || {}) }; } catch (e) { return { type: 'error', message: e.message }; } },
    getContext: async () => R['getContext'](),
    subscribe: () => () => {},
  };
})();`
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))


;(async () => {
  const srv = await startServer()
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 860 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  await page.addInitScript(preload())
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar')
  await wait(500)
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('__shot__:')) localStorage.removeItem(k) })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar')
  await wait(500)

  await page.getByRole('button', { name: /^扫描/ }).first().click()
  await page.waitForFunction(() => /缓存已保存|扫描完成/.test(document.body.innerText), null, { timeout: 30000 })
  await wait(800)

  // 1) 筛选页：最近使用 + 第一行方案名
  const pick = async (group, tag) => {
    const g = page.locator('.group', { hasText: group })
    await g.getByRole('button', { name: tag, exact: true }).click()
    await wait(200)
  }
  await pick('1-品类', '珠宝')
  await pick('2-空间', '店铺-商场店')
  await pick('3-风格', '酷感')
  await wait(600)
  await page.screenshot({ path: shorts('shot-v078-1-filter-recent.jpg'), quality: 82, type: 'jpeg' })
  console.log('saved shot-v078-1-filter-recent.jpg')

  // 2) 设置面板：标签排序段
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  await wait(400)
  const sec = page.locator('.settings .set-sec', { hasText: '标签排序' })
  await sec.scrollIntoViewIfNeeded()
  await wait(300)
  await page.screenshot({ path: shorts('shot-v078-2-settings-sort.jpg'), quality: 82, type: 'jpeg' })
  console.log('saved shot-v078-2-settings-sort.jpg')

  // 3) 手动排序列表 + 另存一个方案（验证方案名出现在第一行）
  await sec.getByRole('button', { name: '手动排序', exact: true }).click()
  await wait(300)
  await page.locator('.sort-manual .sort-manual-g').nth(1).locator('.mv').first().click()
  await wait(200)
  await page.screenshot({ path: shorts('shot-v078-3-settings-manual.jpg'), quality: 82, type: 'jpeg' })
  console.log('saved shot-v078-3-settings-manual.jpg')

  await sec.getByRole('button', { name: '恢复默认' }).click()
  await wait(200)
  await sec.getByRole('button', { name: '名称', exact: true }).click()
  await sec.getByRole('button', { name: '倒序', exact: true }).click()
  await wait(200)
  await page.locator('.settings .set-sort-name').nth(1).fill('名称倒序')
  await sec.getByRole('button', { name: '另存为新方案' }).click()
  await wait(300)
  await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
  await wait(400)
  await page.screenshot({ path: shorts('shot-v078-4-filter-preset.jpg'), quality: 82, type: 'jpeg' })
  console.log('saved shot-v078-4-filter-preset.jpg')

  // 4) 打标签面板：第 1 行（搜索｜方案名｜加入/取消/应用）+ 第 2 行最近使用
  await page.getByRole('button', { name: '看图', exact: true }).click()
  await wait(1200)
  await page.locator('.grid-cell').nth(0).click()
  await wait(300)
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg')
  await wait(500)
  await page.screenshot({ path: shorts('shot-v078-5-tagdialog.jpg'), quality: 82, type: 'jpeg' })
  console.log('saved shot-v078-5-tagdialog.jpg')

  // 6) 设置面板：单图查看器（右侧文件信息）开关段
  await page.keyboard.press('Escape')
  await wait(400)
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  await wait(400)
  const vsec = page.locator('.settings .set-sec', { hasText: '单图查看器' })
  await vsec.scrollIntoViewIfNeeded()
  await wait(300)
  await page.screenshot({ path: shorts('shot-v078-6-settings-viewer.jpg'), quality: 82, type: 'jpeg' })
  console.log('saved shot-v078-6-settings-viewer.jpg')
  await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
  await wait(300)

  // 7) 单图查看器 + 右侧文件信息面板
  await page.locator('.grid-cell').nth(0).dblclick()
  await page.waitForSelector('.viewer')
  await page.waitForSelector('.vinfo')
  await wait(900)
  await page.screenshot({ path: shorts('shot-v078-7-viewer-info.jpg'), quality: 82, type: 'jpeg' })
  console.log('saved shot-v078-7-viewer-info.jpg')

  await browser.close()
  srv.close()
})().catch((e) => {
  console.error('截图失败：', e && e.stack ? e.stack : e)
  process.exit(1)
})
