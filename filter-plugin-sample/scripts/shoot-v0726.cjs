/*
 * 截图脚本 v0.7.26（Ctrl+滚轮放大图片）
 *
 * 三张：
 *   1 100%：适应窗口的原始观感（含顶栏新提示「Ctrl+滚轮 放大」）
 *   2 Ctrl+滚轮 3 格（约 170%）：图片变大、顶栏出现「放大 178%」胶囊
 *   3 继续放大到 800% 并拖到边角：验证"放大后能拖看细节"
 *
 * 运行：
 *   NODE_PATH=C://Users//Administrator//.workbuddy//binaries//node//workspace//node_modules \
 *     node scripts/shoot-v0726.cjs
 */

const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const IMG_DIR = 'C:/Users/Administrator/AppData/Local/Temp/pixcall-shot-img'
const PORT = 5261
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

/* 看板候选（v0.7.22 截图用）：前 7 个照用户截图，后面补到 18 个。
   ★ 注意：这份数据是"Node 侧常量"，真正的注入靠下面 preload() 里那行 JSON.stringify —— 
   直接写 BOARDS 到 mock 里会报 "BOARDS is not defined"（mock 跑在浏览器里，不是 Node 里）。 */
const boards = [
  { id: 'b01', name: '去水印', fileCount: 128, iconColor: '#6e5df6', description: null },
  { id: 'b02', name: '转真实', fileCount: 42, iconColor: '#6e5df6', description: null },
  { id: 'b03', name: '去人物', fileCount: 17, iconColor: null, description: null },
  { id: 'b04', name: '挑选单 12/04 19:53', fileCount: 36, iconColor: '#6e5df6', description: null },
  { id: 'b05', name: '挑选单 12/04 11:56', fileCount: 21, iconColor: '#6e5df6', description: null },
  { id: 'b06', name: '挑选单 11/28 00:46', fileCount: 9, iconColor: null, description: null },
  { id: 'b07', name: '风格迁移原图', fileCount: 74, iconColor: '#6e5df6', description: '新中式珠宝零售空间' },
  { id: 'b08', name: '挑选单 12/02 16:45', fileCount: 15, iconColor: null, description: null },
  { id: 'b09', name: '待筛选-新中式', fileCount: 12, iconColor: null, description: null },
  { id: 'b10', name: '参考-珠宝柜台', fileCount: 63, iconColor: '#e8710a', description: null },
  { id: 'b11', name: '参考-展柜灯光', fileCount: 28, iconColor: '#e8710a', description: null },
  { id: 'b12', name: '待训练-素材', fileCount: 156, iconColor: '#1e8e3e', description: null },
  { id: 'b13', name: '废片', fileCount: 7, iconColor: null, description: null },
  { id: 'b14', name: '视频-串珠', fileCount: 4, iconColor: '#1e8e3e', description: null },
  { id: 'b15', name: '封面候选', fileCount: 11, iconColor: '#6e5df6', description: null },
  { id: 'b16', name: '客户-张掖', fileCount: 88, iconColor: '#c5221f', description: null },
  { id: 'b17', name: '风格迁移-结果', fileCount: 33, iconColor: '#6e5df6', description: null },
  { id: 'b18', name: '待定', fileCount: 0, iconColor: null, description: null },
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
        // v0.7.26：换成「细节可辨」的测试卡，放大效果才看得出来（原图是纯色块）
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
  const BOARDS = ${JSON.stringify(boards)};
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
    /* v0.7.22：看板面板要真数据 —— 名字照用户截图里的那几个，再补到 18 个，
       这样"能装 15 行 + 需要滚动"才看得出来。 */
    'library.boards.list': (p) => {
      const all = BOARDS
      const q = String((p && p.query) || '').trim().toLowerCase()
      const rows = q ? all.filter((b) => b.name.toLowerCase().includes(q)) : all.slice()
      const limit = Math.min(200, Number((p && p.limit) || 100) || 100)
      const start = Number((p && p.cursor) || 0) || 0
      const page = rows.slice(start, start + limit)
      const next = start + limit < rows.length ? String(start + limit) : null
      return { boards: page, hasMore: Boolean(next), nextCursor: next }
    },
    'library.boards.createBoardEntry': () => null,
    'library.boards.create': () => ({ id: 'bnew' }),
    // v0.7.17：右键菜单要能被脚本"点"到 —— 宿主原生菜单不在 DOM 里，
    // 这里按 window.__menuPick 把对应项的 command/payload 回传（与 e2e 同一套办法）。
    'menu.open': (p) => {
      window.__menuTop = (p.menu || []).map((it) => (it.type === 'separator' ? '---' : it.label || '?'));
      window.__menuChecked = (p.menu || []).filter((it) => it && it.checked).map((it) => it.label || '?');
      // v0.7.24：记一份 accelerator，用来代替"菜单截图"（原生菜单不在 DOM 里）
      const accel = {};
      for (const it of p.menu || []) if (it.accelerator) accel[it.label || it.command || '?'] = it.accelerator;
      window.__menuAccel = accel;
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

  // 进「看图」视图
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(800)
  await page.locator('.grid-cell').first().click()
  await wait(300)

  const clipShot = async (sel, name, pad = 8) => {
    const b = await page.locator(sel).boundingBox()
    await page.screenshot({
      path: shorts(name),
      quality: 94,
      type: 'jpeg',
      clip: { x: Math.round(b.x) - pad, y: Math.round(b.y) - pad, width: Math.round(b.width) + pad * 2, height: Math.round(b.height) + pad * 2 },
    })
    console.log('saved ' + name)
  }

  const scaleOf = () =>
    page.evaluate(() => {
      const el = document.querySelector('.viewer-media')
      const t = el ? getComputedStyle(el).transform : 'none'
      const m = t && t.match(/matrix\(([^)]+)\)/)
      return m ? Number(m[1].split(',')[0]) : 1
    })
  const ctrlWheel = async (dy, times = 1) => {
    for (let i = 0; i < times; i++) {
      await page.keyboard.down('Control')
      await page.mouse.wheel(0, dy)
      await page.keyboard.up('Control')
      await wait(120)
    }
  }

  // 打开查看器（全部是图片，直接第一格）
  await page.locator('.grid-cell').first().click()
  await wait(400)
  if ((await page.locator('.viewer').count()) === 0) {
    await page.locator('.grid-cell').first().dblclick()
    await page.waitForSelector('.viewer')
  }
  await wait(900)

  await shot('shot-v0726-1-zoom-100.jpg')
  console.log('S1=' + JSON.stringify({ scale: await scaleOf() }))

  // ② Ctrl+滚轮 3 格
  await page.locator('.viewer-media').hover()
  await ctrlWheel(-120, 3)
  const s2 = await scaleOf()
  const badge = await page.locator('.viewer-zoom').innerText().catch(() => '')
  console.log('S2=' + JSON.stringify({ scale: s2, badge: badge.trim() }))
  await shot('shot-v0726-2-zoom-170.jpg')

  // ③ 顶到 800% 再拖到「文字区」（测试卡的文字在左下，需要往左上看到位）
  await ctrlWheel(-120, 14)
  const dragBy = async (dx, dy) => {
    // ★ 起手点必须取"容器中心"，不能取图片 bbox 中心 —— 图片一平移，它的 bbox 中心就跑到容器外面了
    const b = await page.locator('.viewer-body').boundingBox()
    const cx = b.x + b.width / 2
    const cy = b.y + b.height / 2
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx + dx, cy + dy, { steps: 6 })
    await page.mouse.up()
    await wait(150)
  }
  for (let i = 0; i < 6; i++) await dragBy(470, -176)
  const pan = await page.evaluate(() => {
    const t = getComputedStyle(document.querySelector('.viewer-media')).transform
    const m = t.match(/matrix\(([^)]+)\)/)
    if (!m) return null
    const p = m[1].split(',').map(Number)
    return { scale: p[0], e: Math.round(p[4]), f: Math.round(p[5]) }
  })
  console.log('S3=' + JSON.stringify(pan))
  await shot('shot-v0726-3-zoom-800-panned.jpg')

  await browser.close()
  srv.close()
})().catch((e) => {
  console.error('截图失败：', e && e.stack ? e.stack : e)
  process.exit(1)
})
