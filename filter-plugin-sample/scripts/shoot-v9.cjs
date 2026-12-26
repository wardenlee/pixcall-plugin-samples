/*
 * 截图脚本 v0.5.0（2026-11-27）：挑选单 / 打标签 / 推送看板 / 能力探针 / 四视图切换
 * 跑法同 e2e：
 *   NODE_PATH=C:/Users/Administrator/.workbuddy/binaries/node/workspace/node_modules node scripts/shoot-v9.cjs
 * 产物：shot-v9-1-picks.png、shot-v9-2-tag.png、shot-v9-3-board.png、shot-v9-4-probe.png、shot-v9-5-views.png
 */
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const PORT = 5245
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
        const mime =
          ext === '.html'
            ? 'text/html; charset=utf-8'
            : ext === '.js'
              ? 'text/javascript; charset=utf-8'
              : ext === '.css'
                ? 'text/css; charset=utf-8'
                : 'application/octet-stream'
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
  // v0.7.1：造「标签库脏」的场景给截图用（同名重复 + 全角冒号）
  window.__injectTagHygiene = () => {
    if (DATA.tags.some((t) => t.id === 't1b')) return;
    DATA.tags.push({ id: 't1b', name: '珠宝', groupId: '504382793460982784' });
    DATA.tags.push({ id: 't9', name: '品类：珠宝', groupId: '504382793460982784' });
    for (let i = 0; i < 26; i += 1) DATA.entries[i].tagIds.push('t1b');
    for (let i = 30; i < 52; i += 1) DATA.entries[i].tagIds.push('t9');
  };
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
      plugin: { id: 'pixcall-filter', name: 'x', version: '0.5.0', pluginPath: '/' },
      view: { width: 1180, height: 820 },
    }),
    'library.entries.list': (p) => pageOf(DATA.entries, p),
    'library.entries.listSelected': (p) => pageOf([], p),
    'library.entries.getByIds': (p) => ({ entries: (p && p.ids ? p.ids : []).map((id) => DATA.entries.find((e) => e.id === id)).filter(Boolean) }),
    // 与真宿主同形：条目留在库里但带 isDeleted:true（回收站语义），不是凭空消失
    'library.entries.moveToTrash': (p) => {
      if (window.__trashMutates) {
        const e = DATA.entries.find((x) => x.id === p.id);
        if (e) e.isDeleted = true;
      }
      return null;
    },
    'library.entries.getPath': (p) => 'D:/1-参考案例/01-品牌珠宝空间/珠宝空间参考图.png',
    'library.entries.reveal': () => null,
    'library.entries.update': () => null,
    'library.folders.list': () => ({ folders: DATA.folders, hasMore: false, nextCursor: null }),
    'library.tagGroups.list': () => ({ tagGroups: DATA.tagGroups, hasMore: false, nextCursor: null }),
    'library.tags.list': () => ({ tags: DATA.tags, hasMore: false, nextCursor: null }),
    'library.tags.getByName': (p) => ({ id: 'tg-' + String(p.tagName), name: String(p.tagName), groupId: null }),
    // v0.7.2：截图要拍「结算页」，得真能建出规范名标签，否则整处会被跳过（与真宿主同形：{ tag })
    'library.tags.create': (p) => {
      const name = String((p && p.name) || '').trim();
      const tag = { id: 'new-' + name, name, groupId: (p && p.groupId) || null };
      DATA.tags.push(tag);
      return { tag };
    },
    'library.boards.list': () => ({
      boards: [
        { id: 'b1', name: '风格迁移原图', fileCount: 74, parentId: '1', filters: '{}' },
        { id: 'b2', name: '待筛选-新中式', fileCount: 12, parentId: '1', filters: '{}' },
      ],
      hasMore: false, nextCursor: null,
    }),
    'library.boards.create': () => ({ id: 'bnew' }),
    'library.boards.createBoardEntry': () => null,
    'clipboard.copyText': () => null,
    'clipboard.copyImage': () => null,
    // 与 e2e 一致：模拟"用户直接敲 Enter"→ 返回 defaultId 指向的按钮（v0.7.5 起确认项排第一）
    'window.showMessageBox': (p) => ({ response: typeof p?.defaultId === 'number' ? p.defaultId : 0 }),
    'fs.showOpenDialog': () => ({ canceled: false, handles: [{ id: 'd1', kind: 'directory', name: '导出测试' }] }),
    'fs.resolvePath': () => 'D:/导出测试',
    'zip.extractEntry': () => null,
    'menu.open': () => null,
    'plugin.storage.get': (p) => lsGet(p.key),
    'plugin.storage.set': (p) => { if (p.value == null) localStorage.removeItem(LS + p.key); else localStorage.setItem(LS + p.key, String(p.value)); return null; },
    'plugin.storage.delete': (p) => { localStorage.removeItem(LS + p.key); return null; },
    'window.close': () => null,
  };
  globalThis.__PIXCALL_PRELOAD_API__ = {
    window: { close: () => ({ type: 'ok', result: null }) },
    fs: { getHandleForFile: (file) => ({ type: 'ok', result: { id: 'zip1', kind: 'file', name: (file && file.name) || 'x.zip' } }) },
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
  // 先注入「脏标签库」（同名重复 + 全角冒号），再扫描，这样张数统计是对的
  await page.evaluate(() => window.__injectTagHygiene())
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(800)
  await page.getByRole('button', { name: '清空' }).click()
  await wait(200)

  // 筛选视图 + 打开范围面板（v0.6.3：面板头不再重复范围摘要、折叠三角放大 2 倍）
  await page.click('.scope-caret')
  await page.waitForSelector('.scope-panel')
  await wait(500)
  await page.screenshot({ path: path.join(ROOT, 'shot-v9-7-scope-panel.png') })
  await page.keyboard.press('Escape')
  await wait(300)

  // 看图视图：选 6 张（演示不限张数 + 角标）
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.locator('.grid-cell').nth(0).click()
  for (const i of [1, 2, 3, 4, 5]) await page.locator('.grid-cell').nth(i).click({ modifiers: ['Control'] })
  await wait(300)
  await page.screenshot({ path: path.join(ROOT, 'shot-v9-5-views.png') })

  // 文件夹视图（v0.6.6：卡片大小跟随缩略图三档）
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  await page.screenshot({ path: path.join(ROOT, 'shot-v9-8-folders.png') })

  // v0.7.0：卡片多选（Ctrl 加选）+ 顶部「已选 N 个文件夹 · M 张」
  await page.locator('.folder-card').first().click()
  await wait(200)
  await page.locator('.folder-card').nth(1).click({ modifiers: ['Control'] })
  await wait(350)
  await page.screenshot({ path: path.join(ROOT, 'shot-v10-1-folder-multi.png') })
  // 注意：这里不要按 Esc —— 后面还要用「看图视图里已选的 6 张」演示加入挑选单
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(600)

  // 加入挑选单 → 挑 12 张
  await page.locator('.toolbar').getByRole('button', { name: /加入挑选单/ }).click()
  await wait(400)
  await page.locator('.grid-cell').nth(6).click()
  for (const i of [7, 8, 9, 10, 11]) await page.locator('.grid-cell').nth(i).click({ modifiers: ['Control'] })
  await page.locator('.toolbar').getByRole('button', { name: /加入挑选单/ }).click()
  await wait(400)
  await page.locator('.view-switch button', { hasText: '挑选单' }).click()
  await wait(900)
  await page.screenshot({ path: path.join(ROOT, 'shot-v9-1-picks.png') })

  // v0.7.2：设置面板里的「标签整理」常驻入口（以前找不到门）
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.diag.settings')
  await wait(400)
  await page.locator('.set-sec', { hasText: '标签整理' }).first().scrollIntoViewIfNeeded()
  await wait(250)
  await page.screenshot({ path: path.join(ROOT, 'shot-v12-1-settings-hygiene.png') })
  await page.locator('.diag.settings').getByRole('button', { name: '关闭' }).click()
  await wait(300)

  // 打标签面板（v0.6.0：与筛选页统一的分组 chips）
  await page.locator('.pick-bar').getByRole('button', { name: /全部打标签/ }).click()
  await page.waitForSelector('.dialog.tagdlg')
  await wait(400)
  // v0.7.1：顶部「N 处可整理」提示条 + 标签整理对话框
  await page.screenshot({ path: path.join(ROOT, 'shot-v11-1-hygiene-bar.png') })
  if ((await page.locator('.tagdlg-hygiene').count()) > 0) {
    await page.locator('.tagdlg-hygiene').getByRole('button', { name: '整理…' }).click()
    await page.waitForSelector('.dialog.hyg')
    await wait(400)
    // v0.7.2：分类筛选 —— 只想清冒号时单独看这一类
    await page.locator('.hyg-tabs button[data-hyg-filter="colon"]').click()
    await wait(300)
    await page.screenshot({ path: path.join(ROOT, 'shot-v12-2-hygiene-colon.png') })
    await page.locator('.hyg-tabs button[data-hyg-filter="all"]').click()
    await wait(150)
    await page.locator('.dialog.hyg .diag-foot button.btn-primary').click()
    await wait(300)
    await page.screenshot({ path: path.join(ROOT, 'shot-v11-2-hygiene-dialog.png') })
    // v0.7.2：真跑一次，把结算页（待删旧标签清单）拍下来
    await page.locator('.dialog.hyg .diag-foot button.btn-danger').click()
    await page.waitForSelector('.hyg-todo', { timeout: 25000 })
    await wait(450)
    await page.screenshot({ path: path.join(ROOT, 'shot-v12-3-hygiene-result.png') })
    await page.locator('.dialog.hyg').getByRole('button', { name: '知道了' }).click()
    await wait(450)
  }
  await page.locator('.dialog.tagdlg .tag[data-tag-name="珠宝"]').first().click()
  await page.locator('.dialog.tagdlg .tag[data-tag-name="店铺-商场店"]').click()
  await page.locator('.dialog.tagdlg .tag[data-tag-name="木饰面"]').click()
  await wait(250)
  await page.locator('.tagdlg-new input').fill('石材墙面')
  await page.keyboard.press('Enter')
  await wait(450)
  await page.screenshot({ path: path.join(ROOT, 'shot-v9-2-tag.png') })
  await page.locator('.dialog').getByRole('button', { name: '取消' }).click()
  await wait(250)

  // 推送看板对话框（追加模式）
  await page.locator('.pick-bar').getByRole('button', { name: /推送到看板/ }).click()
  await page.waitForSelector('.dialog')
  await wait(400)
  await page.screenshot({ path: path.join(ROOT, 'shot-v9-3-board.png') })
  await page.locator('.dialog').getByRole('button', { name: '取消' }).click()
  await wait(250)

  // 能力探针（跑完整流程，含写盘）
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  await page.locator('.settings').getByRole('button', { name: /打开能力探针/ }).click()
  await page.waitForSelector('.diag.probe')
  await page.locator('.diag.probe').getByRole('button', { name: '开始探测' }).click()
  await wait(2200)
  await page.locator('.diag.probe').getByRole('button', { name: /测试写盘/ }).click()
  await wait(2200)
  await page.screenshot({ path: path.join(ROOT, 'shot-v9-4-probe.png') })

  /* ══ v0.7.3：挑选单红方块 / 删除后变灰 / 文件夹卡片红方块 ══
     放在最后拍：删除会让格子变灰，早拍会污染后续所有截图。 */
  await page.locator('.diag.probe').getByRole('button', { name: '关闭' }).click()
  await wait(300)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(800)
  // 先滚到顶：挑选单成员是前 12 张，滚在中段只能看到 2 个红块（第一次拍就踩了这个坑）
  await page.locator('.grid-scroll').evaluate((el) => { el.scrollTop = 0 })
  await wait(400)
  // 选第 1 格：左上角蓝序号（这次选的第 1 张）+ 左下角红方块（在挑选单里）在同一格里同框
  await page.locator('.grid-cell').nth(0).click()
  await wait(350)
  await page.screenshot({ path: path.join(ROOT, 'shot-v13-1-pick-dot.png') })

  // 按 Delete 删一张：变灰 + 「已删」角标，但不立刻从视图消失
  await page.evaluate(() => { window.__trashMutates = true })
  await page.locator('.grid-cell').nth(2).click()
  await wait(250)
  await page.keyboard.press('Delete')
  await wait(1500)
  await page.screenshot({ path: path.join(ROOT, 'shot-v13-2-trashed.png') })
  await page.evaluate(() => { window.__trashMutates = false })
  // 文件夹卡片：夹内部分图在挑选单里 → 半透明红方块
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(900)
  await page.screenshot({ path: path.join(ROOT, 'shot-v13-3-folder-dot.png') })

  /* ══ v0.7.4：单图查看器 ══
     说明：宿主右键菜单是 Electron 原生菜单，网页里渲染不出来（mock 的 menu.open 只记数据），
     所以这里不 P 一张假菜单；菜单项清单直接写进改造说明，真机外观等用户看。 */
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(900)
  await page.locator('.grid-scroll').evaluate((el) => { el.scrollTop = 0 })
  await wait(400)
  const picIdx = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.grid-cell')]
    return cells.findIndex((c) => !c.querySelector('.grid-badge') && !c.classList.contains('is-trashed'))
  })
  await page.locator('.grid-cell').nth(picIdx >= 0 ? picIdx : 3).dblclick()
  await page.waitForSelector('.viewer')
  await wait(600)
  await page.screenshot({ path: path.join(ROOT, 'shot-v14-1-viewer.png') })

  // 删掉当前这张 → 自动跳到下一张（序号 +1，画面是另一张干净的图）
  await page.evaluate(() => { window.__trashMutates = true })
  await page.keyboard.press('Delete')
  await wait(1600)
  await page.screenshot({ path: path.join(ROOT, 'shot-v14-2-viewer-advance.png') })
  await page.evaluate(() => { window.__trashMutates = false })

  // 打开一张已删的图：顶部挂「已移入回收站」标
  await page.keyboard.press('Escape')
  await wait(500)
  const dead13 = page.locator('.grid-cell.is-trashed').first()
  if ((await dead13.count()) > 0) {
    await dead13.dblclick()
    await page.waitForSelector('.viewer')
    await wait(600)
    await page.screenshot({ path: path.join(ROOT, 'shot-v14-3-viewer-trashed.png') })
  }

  await browser.close()
  srv.close()
  console.log('shots ok')
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
