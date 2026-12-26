/*
 * 截图脚本 v0.7.30（最大化 = 普通最大化；单独看图/对比 = 满屏；底部文案清理）
 *
 * 三张：
 *   1 网格页全窗：底部只剩「组间固定「且」，组内按各自模式」（「数据只在本机」已删）
 *   2 点右上角「最大化」→ 舞台 resized（普通最大化、留出任务栏；无 toast、底部无「已最大化」字样）
 *   3 进大图点「最大化」→ 真全屏（document.fullscreenElement=true）
 *
 * 运行：
 *   NODE_PATH=C://Users//Administrator//.workbuddy//binaries//node//workspace//node_modules \
 *     node scripts/shoot-v0730.cjs
 */

const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const IMG_DIR = 'C:/Users/Administrator/AppData/Local/Temp/pixcall-shot-img'
const PORT = 5262
const shorts = (p) => path.join(ROOT, p)

const F1 = '506255972227851264'
const F1A = '506255972227851265'
const F1B = '506255972227851266'
const F2 = '506255972227851267'

const folders = [
  { id: '1', name: '01-参考案例', parentId: '0', fileCount: 62, inTrash: false },
  { id: F1, name: '01-品牌珠宝空间-557', parentId: '1', fileCount: 40, inTrash: false },
  { id: F1A, name: '01a-商场店-312', parentId: F1, fileCount: 30, inTrash: false },
  { id: F1B, name: '01b-街边店-245', parentId: F1, fileCount: 10, inTrash: false },
  { id: F2, name: '02-同业珠宝空间-180', parentId: '1', fileCount: 22, inTrash: false },
]

const tagGroups = [
  { id: '504382793460982784', name: '1-品类（每图=1）' },
  { id: '505611606878561280', name: '2-空间（每图≤1-2）' },
]
const tags = [
  { id: 't11', name: '珠宝', groupId: '504382793460982784' },
  { id: 't12', name: '非珠宝', groupId: '504382793460982784' },
  { id: 't21', name: '店铺-商场店', groupId: '505611606878561280' },
  { id: 't22', name: '店铺-街边店', groupId: '505611606878561280' },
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
for (let i = 0; i < 62; i++) {
  const parent = i < 30 ? F1A : i < 40 ? F1B : F2
  entries.push({
    id: '65' + String(1000000000000000 + i),
    name: `${names[i % names.length].replace('.png', '')}_${i}.png`,
    contentHash: 'c' + String(i).padStart(6, '0'),
    parentId: parent,
    isFolder: false,
    mediaType: 'image',
    imageWidth: 4000,
    imageHeight: 3000,
    tagIds: i % 3 === 0 ? ['t11', 't21'] : i % 3 === 1 ? ['t11', 't22'] : ['t12', 't21'],
    description: i % 7 === 0 ? '暖光下的中岛环形展柜，金属柜边与丝绒面对比' : '',
    size: 1024 * (200 + i),
    fileType: 'png',
    contentType: 'image/png',
    hasAlpha: false,
    isDeleted: false,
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
        file = path.join(IMG_DIR, `thumb-${hashNum(url.split('/').pop()) % 12}.png`)
      } else if (url.startsWith('/masters/')) {
        file = path.join(IMG_DIR, 'master-detail.png')
      } else {
        file = path.join(ROOT, url === '/' ? 'index.prod.html' : url)
      }
      if (file && fs.existsSync(file) && fs.statSync(file).isFile()) {
        const ext = path.extname(file)
        res.writeHead(200, {
          'Content-Type':
            ext === '.js'
              ? 'text/javascript; charset=utf-8'
              : ext === '.css'
                ? 'text/css; charset=utf-8'
                : ext === '.html'
                  ? 'text/html; charset=utf-8'
                  : 'image/png',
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
  const pageOf = (l, p, key) => { const lim = 200; const st = Number((p && p.cursor) || 0) || 0; const sl = l.slice(st, st + lim); const nx = st + sl.length < l.length ? String(st + sl.length) : null; return { [key]: sl, hasMore: nx !== null, nextCursor: nx }; };
  const R = {
    'getContext': () => ({ library: { path: 'D:/1-参考案例', fileServer: 'http://127.0.0.1:${PORT}' }, current: {}, env: {},
      invocation: { command: 'pixcall-filter.open', trigger: 'context_menu', selection: { entryIds: ['${F1}'] }, location: 'folder_tree' },
      preferences: { colorMode: 'light', locale: 'zh-CN' }, plugin: { id: 'x', name: 'x', version: '0', pluginPath: '/' }, view: { width: 1180, height: 860 } }),
    'library.entries.list': (p) => pageOf(ENT, p, 'entries'),
    'library.entries.listSelected': (p) => pageOf(ENT.slice(0, 5), p, 'entries'),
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
    'library.boards.list': () => ({ boards: [], hasMore: false, nextCursor: null }),
    'library.boards.createBoardEntry': () => null,
    'library.boards.create': () => ({ id: 'bnew' }),
    'menu.open': () => null,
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
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('__shot__:')) localStorage.removeItem(k)
  })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar')
  await wait(600)

  await page.getByRole('button', { name: /^扫描/ }).first().click()
  await page.waitForFunction(() => /缓存已保存|扫描完成/.test(document.body.innerText), null, { timeout: 30000 })
  await wait(900)

  const shot = async (name) => {
    await page.screenshot({ path: shorts(name), quality: 90, type: 'jpeg' })
    console.log('saved ' + name)
  }
  const hitNum = async () =>
    Number((await page.locator('.metric', { hasText: '命中' }).first().innerText()).replace(/[^\d]/g, ''))

  /* 面板：网格视图下拉（不常驻），这样截图里顶栏胶囊和面板同时在画面里 */
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(800)
  await page.click('.scope-caret')
  await page.waitForSelector('.scope-panel')
  await wait(300)

  const wrapOf = (name) =>
    page.locator('.folder-row-wrap', { has: page.locator('.folder-row', { hasText: name }) }).first()
  const ensureOpen = async (name) => {
    const btn = wrapOf(name).locator('.folder-carets')
    if ((await btn.count()) === 0) return
    if ((await btn.innerText()).trim() === '▸') {
      await btn.click()
      await wait(250)
    }
  }
  const checkbox = (name) => wrapOf(name).locator('.folder-row input[type="checkbox"]')

  await page.keyboard.press('Escape')
  await wait(250)

  // ① 网格页底部：只剩「组间固定「且」，组内按各自模式」（「数据只在本机」已删）
  await shot('shot-v0730-1-footer-clean.jpg')

  // ② 打桩窗口 API → 点右上角「最大化」→ 普通最大化（留出任务栏、不弹提示）
  await page.evaluate(() => {
    const sim = { x: 120, y: 80, w: 1180, h: 820, aw: 1280, ah: 680 }
    window.__winSim = sim
    Object.defineProperty(window, 'outerWidth', { configurable: true, get: () => sim.w })
    Object.defineProperty(window, 'outerHeight', { configurable: true, get: () => sim.h })
    Object.defineProperty(window, 'screenX', { configurable: true, get: () => sim.x })
    Object.defineProperty(window, 'screenY', { configurable: true, get: () => sim.y })
    Object.defineProperty(window.screen, 'availWidth', { configurable: true, get: () => sim.aw })
    Object.defineProperty(window.screen, 'availHeight', { configurable: true, get: () => sim.ah })
    window.moveTo = (x, y) => { sim.x = x; sim.y = y }
    window.resizeTo = (w, h) => { sim.w = w; sim.h = h }
  })
  if (await page.locator('.toast').count()) {
    await page.locator('.toast').click()
    await wait(250)
  }
  await page.locator('.topbar-right .win-group [aria-label="最大化"]').click()
  await wait(400)
  console.log('MAX=' + JSON.stringify(await page.evaluate(() => ({
    ...window.__winSim,
    stage: document.querySelector('.topbar-right .win-group [data-stage]')?.getAttribute('data-stage'),
    toast: document.querySelector('.toast')?.innerText || '',
    fs: Boolean(document.fullscreenElement),
  }))))
  await shot('shot-v0730-2-maximized.jpg')

  // ③ 先还原回普通窗口，再进大图点「最大化」→ 真全屏（单独看图例外）
  await page.locator('.topbar-right .win-group [aria-label="还原"]').click()
  await wait(350)
  await page.locator('.grid-cell').first().dblclick()
  await page.waitForSelector('.viewer')
  await wait(300)
  await page.locator('.viewer-bar .win-group [aria-label="最大化"]').click()
  await wait(450)
  console.log('FS=' + JSON.stringify(await page.evaluate(() => ({
    fs: Boolean(document.fullscreenElement),
    stage: document.querySelector('.viewer-bar .win-group [data-stage]')?.getAttribute('data-stage'),
  }))))
  await shot('shot-v0730-3-fullscreen.jpg')
  await page.locator('.viewer-bar .win-group [aria-label="还原"]').click()
  await wait(300)

  await browser.close()
  srv.close()
})().catch((e) => {
  console.error('截图失败：', e && e.stack ? e.stack : e)
  process.exit(1)
})
