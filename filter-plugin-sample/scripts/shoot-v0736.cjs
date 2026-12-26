/*
 * 截图/取证脚本 v0.7.36（小条高度 48 → 32，1 行高）
 *
 * 在 headless 里打桩 window API 观察收起后的窗口尺寸；小条截图把视口设成 360×32 看 1 行观感：
 *   1 shot-v0736-1-main.jpg     主界面（右上角「收起」短横线）
 *   2 shot-v0736-2-minibar.jpg  收起后的小条（360×32，贴屏右下角 908,636）
 * 打印 MINI_SIM / MINI_BAR_TEXT / MINI_OVERFLOW（小条内是否溢出） / MINI_CTRL_H（控件高度）。
 *
 * 运行：
 *   NODE_PATH=C:/Users/Administrator/.workbuddy/binaries/node/workspace/node_modules \
 *     node scripts/shoot-v0736.cjs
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
    'menu.open': (p) => {
      const accel = {};
      for (const it of (p && p.menu) || []) if (it && it.accelerator) accel[it.label || it.command || '?'] = it.accelerator;
      window.__menuAccel = accel;
      return null;
    },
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
  await page.addInitScript(() => {
    const sim = { x: 300, y: 160, w: 1180, h: 820, aw: 1280, ah: 680, moves: 0, resizes: 0 }
    window.__winSim = sim
    Object.defineProperty(window, 'outerWidth', { configurable: true, get: () => sim.w })
    Object.defineProperty(window, 'outerHeight', { configurable: true, get: () => sim.h })
    Object.defineProperty(window, 'screenX', { configurable: true, get: () => sim.x })
    Object.defineProperty(window, 'screenY', { configurable: true, get: () => sim.y })
    Object.defineProperty(window.screen, 'availWidth', { configurable: true, get: () => sim.aw })
    Object.defineProperty(window.screen, 'availHeight', { configurable: true, get: () => sim.ah })
    window.moveTo = (x, y) => { sim.x = x; sim.y = y; sim.moves += 1 }
    window.resizeTo = (w, h) => { sim.w = w; sim.h = h; sim.resizes += 1 }
  })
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
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(800)
  await page.keyboard.press('Escape')
  await wait(250)

  const sim = () => page.evaluate(() => ({ ...window.__winSim }))
  const shot = async (name) => {
    await page.screenshot({ path: shorts(name), quality: 90, type: 'jpeg' })
    console.log('saved ' + name)
  }

  await shot('shot-v0736-1-main.jpg')
  console.log('BEFORE=' + JSON.stringify(await sim()))

  // ① 收起 → 小条（坐标应 908,620,360×48）
  await page.click('.topbar-right .win-group [aria-label="收起"]')
  await wait(450)
  const miniText = await page.evaluate(() => document.querySelector('.mini-bar')?.innerText || '')
  console.log('MINI_SIM=' + JSON.stringify(await sim()))
  console.log('MINI_BAR_TEXT=' + JSON.stringify(miniText))
  await page.setViewportSize({ width: 360, height: 32 })
  await wait(250)
  console.log(
    'MINI_FIT=' +
      JSON.stringify(
        await page.evaluate(() => {
          const b = document.querySelector('.mini-bar')
          const r = (sel) => document.querySelector(sel)?.getBoundingClientRect()
          return {
            viewport: [window.innerWidth, window.innerHeight],
            barH: b ? b.getBoundingClientRect().height : 0,
            overflowY: b ? b.scrollHeight - b.clientHeight : -1,
            overflowX: b ? b.scrollWidth - b.clientWidth : -1,
            expandH: r('.mini-expand')?.height,
            closeH: r('.mini-close')?.height,
            iconH: r('.mini-icon')?.height,
          }
        }),
      ),
  )
  await shot('shot-v0736-2-minibar.jpg')
  await page.setViewportSize({ width: 1180, height: 860 })
  await wait(250)

  // ② 展开 → 回原大小
  await page.click('.mini-expand')
  await wait(450)
  console.log('EXPANDED=' + JSON.stringify(await sim()))
  console.log('EXPANDED_TOPBAR=' + (await page.locator('.topbar').count()))

  // ③ 挪到 222,111,1000×520 → 点关闭（存记录）→ 重开还原
  await page.evaluate(() => {
    const s = window.__winSim
    s.x = 222; s.y = 111; s.w = 1000; s.h = 520
  })
  await page.click('.topbar-right .win-group [aria-label="关闭"]')
  await wait(350)
  console.log('STORED=' + (await page.evaluate(() => localStorage.getItem('__shot__:win-bounds.0734'))))
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar')
  await wait(900)
  console.log('REOPENED=' + JSON.stringify(await sim()))
  await shot('shot-v0736-3-restored.jpg')

  await browser.close()
  srv.close()
})().catch((e) => {
  console.error('脚本失败：', e && e.stack ? e.stack : e)
  process.exit(1)
})
