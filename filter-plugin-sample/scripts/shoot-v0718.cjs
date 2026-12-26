/*
 * 截图脚本 v0.7.18（右侧信息自适应高度 + 描述展开 + 基本信息贴底）
 *
 * 四张：
 *   1 默认状态整页：右栏前 4 段按内容长，基本信息沉在面板底部
 *   2 右栏特写（默认状态）：文件名 1 行 / 描述 3 行
 *   3 长名字：文件名框折行变高（原来单行只看得到半截）
 *   4 长描述：描述框长到 240px 封顶、框内滚动，基本信息被推下去
 *
 * 运行：
 *   NODE_PATH=C://Users//Administrator//.workbuddy//binaries//node//workspace//node_modules \
 *     node scripts/shoot-v0718.cjs
 */

const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const IMG_DIR = 'C:/Users/Administrator/AppData/Local/Temp/pixcall-shot-img'
const PORT = 5257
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

  const viewerOpen = async () => {
    await page.locator('.grid-cell').first().click()
    await wait(900)
    if ((await page.locator('.viewer').count()) === 0) {
      await page.locator('.grid-cell').first().dblclick()
      await wait(1200)
    }
    await page.waitForSelector('.vinfo')
    await wait(600)
  }

  const rectOf = (sel) =>
    page.evaluate((q) => {
      const el = document.querySelector(q)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        h: Math.round(r.height),
        sh: el.scrollHeight,
        ch: el.clientHeight,
      }
    }, sel)

  const report = async (tag) => {
    const n = await rectOf('.vinfo-name')
    const d = await rectOf('.vinfo-desc')
    const kv = await rectOf('.vinfo-sec-kv')
    const sc = await page.evaluate(() => {
      const el = document.querySelector('.vinfo-scroll')
      const k = document.querySelector('.vinfo-sec-kv')
      return {
        gap: Math.round(el.getBoundingClientRect().bottom - k.getBoundingClientRect().bottom),
        overflow: el.scrollHeight - el.clientHeight,
      }
    })
    console.log(
      `${tag} 名字高=${n.h} 描述高=${d.h}(内容${d.sh}/可视${d.ch}) 基本信息top=${kv.top} 贴底余量=${sc.gap} 面板溢出=${sc.overflow}`,
    )
  }

  // ① 进图（默认状态）
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(800)
  await viewerOpen()
  await report('默认')
  await shot('shot-v0718-1-default.jpg')

  const aside = await page.locator('.vinfo').boundingBox()
  await page.screenshot({
    path: shorts('shot-v0718-2-panel.jpg'),
    quality: 94,
    type: 'jpeg',
    clip: {
      x: Math.round(aside.x),
      y: Math.round(aside.y),
      width: Math.round(aside.width),
      height: Math.round(aside.height),
    },
  })
  console.log('saved shot-v0718-2-panel.jpg')

  // ② 长名字：折行变高
  const nameOrig = await page.locator('.vinfo-name').inputValue()
  await page.locator('.vinfo-name').fill('IMG_0921_周大福-商场店-中岛环形展柜-金属柜边与丝绒面对比-暖光-4K原图-2024年3月拍摄.png')
  await wait(500)
  await report('长名字')
  await shot('shot-v0718-3-long-name.jpg')
  await page.keyboard.press('Escape')
  await wait(500)

  // ③ 长描述：长到 240 封顶 + 框内滚动
  const descOrig = await page.locator('.vinfo-desc').inputValue()
  const longDesc = Array.from(
    { length: 14 },
    (_, i) =>
      `第 ${i + 1} 段：暖光打在中岛环形展柜上，金属柜边反出一道亮线；柜内丝绒台面承托戒指与项链，背景墙面为浅米色木饰面，右侧有一组高低组合的独立展柜。`,
  ).join('\n')
  await page.locator('.vinfo-desc').fill(longDesc)
  await wait(600)
  await report('长描述')
  await shot('shot-v0718-4-long-desc.jpg')

  // 收尾：还原
  await page.locator('.vinfo-desc').fill(descOrig)
  await page.locator('.vinfo-name').click()
  await wait(400)
  console.log('NAME_BACK=' + (await page.locator('.vinfo-name').inputValue()) + ' 原名=' + nameOrig)

  await browser.close()
  srv.close()
})().catch((e) => {
  console.error('截图失败：', e && e.stack ? e.stack : e)
  process.exit(1)
})
