/*
 * 截图脚本 v0.4.0（2026-11-27）：顶栏图标组 / 文件夹主视图 / 进夹后 / 设置面板
 * 跑法同 e2e：NODE_PATH=C://Users//Administrator//.workbuddy//binaries//node//workspace//node_modules \
 *   node scripts/shoot-v8.cjs
 * 产物：shot-v8-0-topbar.png、shot-v8-1-folders.png、shot-v8-2-inside.png、shot-v8-3-settings.png
 */
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const PORT = 5244
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

function buildData() {
  const folders = [
    { id: '1', name: '01-参考库', parentId: '0', fileCount: 500, inTrash: false },
    { id: 'f1', name: '01-品牌珠宝空间', parentId: '1', fileCount: 420, inTrash: false },
    { id: 'f1a', name: '01a-细分空间', parentId: 'f1', fileCount: 120, inTrash: false },
    { id: 'f2', name: '02-同业珠宝空间', parentId: '1', fileCount: 80, inTrash: false },
  ]
  const entries = []
  for (let i = 0; i < 500; i++) {
    const parent = i < 300 ? 'f1' : i < 420 ? 'f1a' : 'f2'
    entries.push({
      id: '65' + String(1000000000000000 + i),
      name: `珠宝空间参考图_${i}.png`,
      contentHash: String(i).padStart(4, '0') + 'a'.repeat(60),
      parentId: parent,
      isFolder: false,
      mediaType: 'image',
      imageWidth: 4000,
      imageHeight: 3000,
      tagIds: [i % 3 === 0 ? 't1' : 't2'],
    })
  }
  return {
    folders,
    entries,
    tagGroups: [
      { id: '504382793460982784', name: '1-品类（每图=1）' },
      { id: '505611606878561280', name: '2-空间（每图≤1-2）' },
      { id: '651321361843594240', name: '19-画面元素' },
    ],
    tags: [
      { id: 't1', name: '珠宝', groupId: 504382793460982784 },
      { id: 't2', name: '非珠宝', groupId: 504382793460982784 },
      { id: 't3', name: '店铺-商场店', groupId: 505611606878561280 },
      { id: 't4', name: '木饰面', groupId: 651321361843594240 },
    ],
  }
}

function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0])
      if (url.startsWith('/thumbs/') || url.startsWith('/masters/')) {
        res.writeHead(200, { 'Content-Type': 'image/png' })
        res.end(PNG)
        return
      }
      const file = path.join(ROOT, url === '/' ? 'index.prod.html' : url)
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        const ext = path.extname(file)
        const mime = ext === '.html' ? 'text/html; charset=utf-8' : ext === '.js' ? 'text/javascript; charset=utf-8' : ext === '.css' ? 'text/css; charset=utf-8' : 'application/octet-stream'
        res.writeHead(200, { 'Content-Type': mime })
        res.end(fs.readFileSync(file))
      } else {
        res.writeHead(404)
        res.end('404')
      }
    })
    srv.listen(PORT, '127.0.0.1', () => resolve(srv))
  })
}

const preload = (data) => `(() => {
  const DATA = ${JSON.stringify(data)};
  const LS = '__pc_store__:';
  const lsGet = (k) => localStorage.getItem(LS + k);
  const pageOf = (list, p) => {
    const limit = Math.max(1, Math.min(200, Number(p && p.limit) || 200));
    const start = Number((p && p.cursor) || 0) || 0;
    const slice = list.slice(start, start + limit);
    const next = start + slice.length < list.length ? String(start + slice.length) : null;
    return { entries: slice, hasMore: next !== null, nextCursor: next };
  };
  const R = {
    getContext: () => ({
      library: { path: 'D:/1-参考案例', fileServer: 'http://127.0.0.1:${PORT}' },
      current: {}, env: {},
      invocation: { command: 'pixcall-filter.open', trigger: 'context_menu', selection: { entryIds: ['f1'] }, location: 'folder_tree' },
      preferences: { colorMode: 'light', locale: 'zh-CN' },
      plugin: { id: 'pixcall-filter', name: 'x', version: '0.4.0', pluginPath: '/' },
      view: { width: 1180, height: 820 },
    }),
    'library.entries.list': (p) => pageOf(DATA.entries, p),
    'library.entries.listSelected': (p) => pageOf([], p),
    'library.entries.getByIds': (p) => (p && p.ids ? p.ids : []).map((id) => DATA.entries.find((e) => e.id === id)).filter(Boolean),
    'library.folders.list': () => ({ folders: DATA.folders, hasMore: false, nextCursor: null }),
    'library.tagGroups.list': () => ({ tagGroups: DATA.tagGroups, hasMore: false, nextCursor: null }),
    'library.tags.list': () => ({ tags: DATA.tags, hasMore: false, nextCursor: null }),
    'plugin.storage.get': (p) => lsGet(p.key),
    'plugin.storage.set': (p) => { if (p.value == null) localStorage.removeItem(LS + p.key); else localStorage.setItem(LS + p.key, String(p.value)); return null; },
    'plugin.storage.delete': (p) => { localStorage.removeItem(LS + p.key); return null; },
    'window.close': () => null,
  };
  globalThis.__PIXCALL_PRELOAD_API__ = {
    window: { close: () => ({ type: 'ok', result: null }) },
    request: async (method, params) => {
      try {
        const fn = R[method];
        if (!fn) throw new Error('Unsupported plugin API method: ' + method);
        return { type: 'ok', result: fn(params || {}) };
      } catch (e) { return { type: 'error', message: e && e.message ? e.message : String(e) } }
    },
    getContext: async () => R['getContext'](),
    subscribe: () => () => {},
  };
})();`

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const srv = await startServer()
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } })
  await page.addInitScript(preload(buildData()))
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar')
  await wait(600)
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(800)

  // 1. 顶栏图标组特写
  const tb = await page.locator('.topbar-right').boundingBox()
  await page.screenshot({ path: path.join(ROOT, 'shot-v8-0-topbar.png'), clip: { x: tb.x - 240, y: 0, width: 240 + tb.width, height: 40 } })

  // 2. 文件夹主视图
  await page.getByRole('button', { name: '清空' }).click()
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  await page.screenshot({ path: path.join(ROOT, 'shot-v8-1-folders.png') })

  // 3. 进夹
  await page.locator('.folder-card', { hasText: '01-品牌珠宝空间' }).first().dblclick()
  await wait(800)
  await page.screenshot({ path: path.join(ROOT, 'shot-v8-2-inside.png') })

  // 4. 设置面板
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(300)
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  await wait(300)
  await page.screenshot({ path: path.join(ROOT, 'shot-v8-3-settings.png') })

  await browser.close()
  srv.close()
  console.log('shots ok')
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
