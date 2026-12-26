/*
 * 截图脚本 v0.7.20（右键菜单快捷键 + 文件夹面板加宽加高与行重排）
 *
 * 两张：
 *   1 范围面板特写（442×700、第 1 行合并、搜索框右侧替换/追加、四个元素一行）
 *   2 顶栏范围按钮特写（入口放大后）
 * 原生右键菜单截不到（不在 DOM 里），键位改成打印 __menuAccel。
 *
 * 运行：
 *   NODE_PATH=C://Users//Administrator//.workbuddy//binaries//node//workspace//node_modules \
 *     node scripts/shoot-v0720.cjs
 */

const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const IMG_DIR = 'C:/Users/Administrator/AppData/Local/Temp/pixcall-shot-img'
const PORT = 5259
const shorts = (p) => path.join(ROOT, p)

const F1 = '506255972227851264'
const F1A = '506255972227851265'
const F1B = '506255972227851266'

const folders = [
  { id: '1', name: '参考案例', parentId: '0', fileCount: 62, inTrash: false },
  { id: F1, name: '01-品牌珠宝空间-557', parentId: '1', fileCount: 62, inTrash: false },
  { id: F1A, name: '01a-商场店-312', parentId: F1, fileCount: 40, inTrash: false },
  { id: F1B, name: '01b-街边店-245', parentId: F1, fileCount: 22, inTrash: false },
]

// 组 id 用真机同款数字串：SourceTagRow 只认 /^\d+$/ 的组 id，用 'g1' 会被当成未分组
const tagGroups = [
  { id: '504382793460982784', name: '1-品类（每图=1）' },
  { id: '505611606878561280', name: '2-空间（每图≤1-2）' },
  { id: '507662667613185024', name: '3-材质（每图≤3-4）' },
]
const tags = [
  { id: 't11', name: '珠宝', groupId: '504382793460982784' },
  { id: 't12', name: '非珠宝', groupId: '504382793460982784' },
  { id: 't13', name: '3D模型', groupId: '504382793460982784' },
  { id: 't21', name: '店铺-商场店', groupId: '505611606878561280' },
  { id: 't22', name: '店铺-街边店', groupId: '505611606878561280' },
  { id: 't23', name: '展柜-中岛', groupId: '505611606878561280' },
  { id: 't24', name: '休息区', groupId: '505611606878561280' },
  { id: 't31', name: '酷感', groupId: '507662667613185024' },
  { id: 't32', name: '温柔', groupId: '507662667613185024' },
  { id: 't33', name: '极简', groupId: '507662667613185024' },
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
  const parent = i < 40 ? F1A : F1B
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
    mediaType: 'image',
    imageWidth: 4000,
    imageHeight: 3000,
    tagIds: tagsFor,
    description: i % 7 === 0 ? '暖光下的中岛环形展柜，金属柜边与丝绒面对比' : '',
    size: 1024 * (200 + i),
    fileType: 'png',
    contentType: 'image/png',
    hasAlpha: false,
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
        file = path.join(IMG_DIR, `master-${hashNum(url.split('/').pop()) % 12}.png`)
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
  const bytes = (s) => enc.encode(s || '').length;
  const pageOf = (l, p, key) => { const lim = 200; const st = Number((p && p.cursor) || 0) || 0; const sl = l.slice(st, st + lim); const nx = st + sl.length < l.length ? String(st + sl.length) : null; return { [key]: sl, hasMore: nx !== null, nextCursor: nx }; };
  const R = {
    'getContext': () => ({ library: { path: 'D:/1-参考案例', fileServer: 'http://127.0.0.1:${PORT}' }, current: {}, env: {},
      invocation: { command: 'pixcall-filter.open', trigger: 'context_menu', selection: { entryIds: ['${F1}'] }, location: 'folder_tree' },
      preferences: { colorMode: 'light', locale: 'zh-CN' }, plugin: { id: 'x', name: 'x', version: '0', pluginPath: '/' }, view: { width: 1180, height: 820 } }),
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
    // v0.7.17：右键菜单要能被脚本"点"到 —— 宿主原生菜单不在 DOM 里，
    // 这里按 window.__menuPick 把对应项的 command/payload 回传（与 e2e 同一套办法）。
    'menu.open': (p) => {
      window.__menuTop = (p.menu || []).map((it) => (it.type === 'separator' ? '---' : it.label || '?'));
      window.__menuChecked = (p.menu || []).filter((it) => it && it.checked).map((it) => it.label || '?');
      const pick = window.__menuPick;
      window.__menuPick = null;
      if (!pick) return null;
      let hit = null;
      const find = (items) => {
        for (const it of items || []) {
          if (it.submenu) find(it.submenu);
          if (it.payload && it.payload.id === pick) hit = it;
        }
      };
      find(p.menu);
      return hit ? { command: hit.command, payload: hit.payload } : null;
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
    await page.screenshot({ path: shorts(name), quality: 88, type: 'jpeg' })
    console.log('saved ' + name)
  }
  const hitNum = async () =>
    Number((await page.locator('.metric', { hasText: '命中' }).first().innerText()).replace(/[^\d]/g, ''))

  // ① 打开范围面板
  await page.locator('.scope-caret').click()
  await page.waitForSelector('.scope-panel')
  await wait(600)

  const box = await page.locator('.scope-panel').boundingBox()
  console.log(`PANEL=${Math.round(box.width)}x${Math.round(box.height)}`)
  await page.screenshot({
    path: shorts('shot-v0720-1-scope-panel.jpg'),
    quality: 94,
    type: 'jpeg',
    clip: { x: Math.round(box.x) - 6, y: Math.round(box.y) - 6, width: Math.round(box.width) + 12, height: Math.round(box.height) + 12 },
  })
  console.log('saved shot-v0720-1-scope-panel.jpg')

  const rows = await page.evaluate(() => {
    const pick = (s) => {
      const el = document.querySelector(s)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { t: Math.round(r.top), h: Math.round(r.height), w: Math.round(r.width) }
    }
    return {
      第一行: pick('.scope-head-row'),
      搜索行: pick('.scope-search-row'),
      批量行: pick('.scope-bulk-row'),
      列表: pick('.folder-list'),
    }
  })
  console.log('ROWS=' + JSON.stringify(rows))

  // ② 顶栏范围按钮特写
  await page.keyboard.press('Escape')
  await wait(300)
  const scope = await page.locator('.scope').boundingBox()
  await page.screenshot({
    path: shorts('shot-v0720-2-scope-trigger.jpg'),
    quality: 96,
    type: 'jpeg',
    clip: { x: Math.round(scope.x) - 8, y: Math.round(scope.y) - 6, width: Math.round(scope.width) + 16, height: Math.round(scope.height) + 12 },
  })
  console.log('saved shot-v0720-2-scope-trigger.jpg')

  // ③ 右键菜单的键位（原生菜单截不到，只能打印）
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(250)
  await page.locator('.grid-cell').first().click()
  await wait(300)
  await page.evaluate(() => {
    window.__menuPick = null
  })
  await page.locator('.grid-cell').first().click({ button: 'right' })
  await wait(700)
  const acc = await page.evaluate(() => window.__menuAccel || {})
  const top = await page.evaluate(() => window.__menuTop || [])
  console.log('MENU=' + JSON.stringify(top))
  console.log('ACCEL=' + JSON.stringify(acc))
  await page.keyboard.press('Escape')

  await browser.close()
  srv.close()
})().catch((e) => {
  console.error('截图失败：', e && e.stack ? e.stack : e)
  process.exit(1)
})
