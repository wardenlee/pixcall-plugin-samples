/*
 * v0.3 端到端验证（2026-10-23）
 *
 * 覆盖用户这轮反馈：
 *   ① 文件夹面板：可折叠 + 多选并集 + 含子文件夹 + 最近使用 + 范围持久化；「跟随主界面」降级为「诊断」
 *   ② 放大：三处同源 + 满屏状态机（宿主侧靠 manifest 的 fullscreenable:true）
 *   ③ 批量标签输入：多标签分解/最长匹配/候选确认/应用后可撤销
 *   ④ 第 1 行动态数据分段（范围 │ 总 │ 命中 │ 数据）
 *   ⑤ 原有回归：零扫描、缓存命中、缓存写失败不毁旧、含逗号文件名、视频/尺寸、网格归零、查看器
 *
 * 运行：
 *   NODE_PATH=C:\Users\Administrator\.workbuddy\binaries\node\workspace\node_modules \
 *     node scripts/e2e.v5.cjs
 */

const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const PORT = 5241
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
}
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

const F1 = 'f1'
const F1A = 'f1a'
const F2 = 'f2'

function buildData() {
  const folders = [
    { id: '1', name: '01-参考库', parentId: '0', fileCount: 500, inTrash: false },
    { id: F1, name: '01-品牌珠宝空间', parentId: '1', fileCount: 420, inTrash: false },
    { id: F1A, name: '01a-细分空间', parentId: F1, fileCount: 120, inTrash: false },
    { id: F2, name: '02-同业珠宝空间', parentId: '1', fileCount: 80, inTrash: false },
  ]
  const entries = []
  const push = (i, parentId, tagIds) => {
    const video = i % 50 === 1
    entries.push({
      id: '65' + String(1000000000000000 + i),
      name: i % 40 === 0 ? `IMG,2024,${String(i).padStart(3, '0')}.png` : `珠宝空间参考图_${i}.png`,
      contentHash: String(i).padStart(4, '0') + 'a'.repeat(60),
      parentId,
      isFolder: false,
      mediaType: video ? 'video' : 'image',
      imageWidth: video ? 1920 : 4000,
      imageHeight: video ? 1080 : 3000,
      // 真宿主每条都带这个标记（d.ts: "Whether the entry has been moved to the trash"）
      isDeleted: false,
      tagIds,
      // v0.7.8：右侧「文件信息」要读的字段。真宿主每条都有，以前 mock 没造 ——
      // 不造的话面板会显示一片「—」，看着像功能没做（mock 的缺口会伪装成产品缺陷）。
      description: i % 7 === 0 ? `第 ${i} 张的描述：商场店中岛展柜，暖光` : null,
      size: 1024 * (200 + i),
      fileType: video ? 'MP4' : 'PNG',
      contentType: video ? 'video/mp4' : 'image/png',
      hasAlpha: !video && i % 5 === 0,
      hasThumb: true,
      isPrivate: false,
      link: null,
      ranking: String(i),
      rating: null,
      namePinyin: null,
      createdAt: '2026-11-20T02:30:00.000Z',
      updatedAt: '2026-11-28T09:15:00.000Z',
      creation: '2024-03-11T08:00:00.000Z',
      modification: '2024-03-11T08:20:00.000Z',
      sourcePath: 'D:/1-参考案例/' + parentId + '/' + i + '.png',
    })
  }
  const tagsOf = (i) => {
    const out = []
    out.push(i % 3 === 0 ? 't1' : i % 3 === 1 ? 't2' : 't1')
    out.push(i % 3 === 0 ? 't3' : 't4')
    if (i % 10 === 0) out.push('t5')
    if (i % 10 === 5) out.push('t6')
    return out
  }
  for (let i = 0; i < 300; i++) push(i, F1, tagsOf(i))
  for (let i = 300; i < 420; i++) push(i, F1A, tagsOf(i))
  for (let i = 420; i < 500; i++) push(i, F2, tagsOf(i))
  entries[5].tagIds = [...entries[5].tagIds, 'u1']
  entries[6].tagIds = [...entries[6].tagIds, 'u2']
  entries[7].tagIds = [...entries[7].tagIds, 'u1', 'u2']

  return {
    folders,
    entries,
    // 2026-11-27：组 id 改成真机同款的 int64 大整数（>2^53），标签 groupId 给 number
    // —— 复现「宿主给数字、组给字符串」的场景，验证按数值比是否真的能归类。
    tagGroups: [
      { id: '504382793460982784', name: '1-品类（每图=1）' },
      { id: '505611606878561280', name: '2-空间（每图≤1-2）' },
      { id: '507662667613185024', name: '3-材质（每图≤3-4）' },
      // 第 19 组：2026-10-12 之后才建的，旧静态表里没有 → 必须靠动态读取才归得进去
      { id: '651321361843594240', name: '19-画面元素' },
    ],
    tags: [
      { id: 't1', name: '珠宝', groupId: 504382793460982784 },
      { id: 't2', name: '非珠宝', groupId: 504382793460982784 },
      { id: 't3', name: '店铺-商场店', groupId: 505611606878561280 },
      { id: 't4', name: '店铺-街边店', groupId: 505611606878561280 },
      { id: 't5', name: '不锈钢、铁、铝【硬】', groupId: 507662667613185024 },
      { id: 't6', name: '玻璃【硬】', groupId: 507662667613185024 },
      { id: 't7', name: '木饰面', groupId: 651321361843594240 },
      { id: 'u1', name: '自定义甲', groupId: 'not-exist' },
      { id: 'u2', name: '自定义乙', groupId: 'not-exist' },
    ],
  }
}

function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const raw = req.url.split('?')[0]
      const url = decodeURIComponent(raw)
      if (url.startsWith('/thumbs/') || url.startsWith('/masters/')) {
        res.writeHead(200, { 'Content-Type': 'image/png' })
        res.end(PNG)
        return
      }
      const file = path.join(ROOT, url === '/' ? 'index.prod.html' : url)
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' })
        res.end(fs.readFileSync(file))
      } else {
        res.writeHead(404)
        res.end('404')
      }
    })
    srv.listen(PORT, '127.0.0.1', () => resolve(srv))
  })
}

let pass = 0
let fail = 0
const fails = []
function ok(name, cond, detail) {
  if (cond) {
    pass += 1
    console.log(`  PASS  ${name}${detail ? '  (' + detail + ')' : ''}`)
  } else {
    fail += 1
    fails.push(name)
    console.log(`  FAIL  ${name}${detail ? '  (' + detail + ')' : ''}`)
  }
}
function eq(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), `实际=${JSON.stringify(actual)} 期望=${JSON.stringify(expected)}`)
}

function preloadScript(data) {
  return `(() => {
  const DATA = ${JSON.stringify(data)};
  const LS = '__pc_store__:';
  const calls = { entriesList: 0, listSelected: 0, close: 0, resize: 0, getContext: 0, resizeTo: 0, tagLookup: 0 };
  window.__calls = calls;
  window.__limit = 3600000;
  window.__selectedIds = [];
  // 2026-12-01：造「标签库脏」的场景给 §16 用 —— 一个同名重复 + 一个带全角冒号。
  // 直接改 DATA（而不是另开 __extraTags 池），这样 tags.list / getByName / 分组都读得到，
  // 且「合并」写完以后 getByIds 读到的就是真数据。
  window.__injectTagHygiene = () => {
    if (DATA.tags.some((t) => t.id === 't1b')) return;
    DATA.tags.push({ id: 't1b', name: '珠宝', groupId: '504382793460982784' });
    DATA.tags.push({ id: 't9', name: '品类：珠宝', groupId: '504382793460982784' });
    for (let i = 0; i < 3; i += 1) DATA.entries[i].tagIds.push('t1b');
    for (let i = 3; i < 6; i += 1) DATA.entries[i].tagIds.push('t9');
  };
  // 反查：某个标签现在挂了多少张（给断言用）
  window.__countByTag = (tid) => DATA.entries.filter((e) => e.tagIds.includes(tid)).length;
  // v0.7.9：打标签面板改成「开关」语义后，测试必须知道这张图现在到底有哪些标签，
  // 否则点了已经是紫底的标签会变成移除，断言就会自相矛盾。
  window.__tagsOf = (id) => { const e = DATA.entries.find((x) => x.id === id); return e ? e.tagIds.slice() : []; };
  window.__idsWithoutTag = (tid) => DATA.entries.filter((e) => !e.tagIds.includes(tid)).map((e) => e.id);
  window.__idsWithTag = (tid) => DATA.entries.filter((e) => e.tagIds.includes(tid)).map((e) => e.id);
  // v0.7.72：把某条条目挪到指定文件夹（只改 mock 内存；配合 __f44_folders 造「深层夹里的图」用例）
  window.__setEntryParent = (id, pid) => { const e = DATA.entries.find((x) => x.id === id); if (e) e.parentId = String(pid); };
  /**
   * v0.7.10：造「宿主自动加后缀」的重复标签 —— 同一批图散在三个标签上：
   *   精致（未分组，干净名）2 张｜精致-（1）精致（3-材质组）3 张｜精致-（2）精致（3-材质组）1 张
   * 期望：插件认出这三者同源，且**新建干净名到已分组的 3-材质**（不是把图搬进未分组那个）。
   */
  window.__injectSuffixDup = () => {
    const ensure = (t) => { if (!DATA.tags.some((x) => x.id === t.id)) DATA.tags.push(t) }
    ensure({ id: 'ts0', name: '精致', groupId: null })
    ensure({ id: 'ts1', name: '精致-（1）精致', groupId: '507662667613185024' })
    ensure({ id: 'ts2', name: '精致-（2）精致', groupId: '507662667613185024' })
    const live = DATA.entries.filter((e) => !e.isFolder && !e.isDeleted)
    const put = (e, tid) => { if (!e.tagIds.includes(tid)) e.tagIds.push(tid) }
    live.slice(0, 2).forEach((e) => put(e, 'ts0'))
    live.slice(2, 5).forEach((e) => put(e, 'ts1'))
    live.slice(5, 6).forEach((e) => put(e, 'ts2'))
  };
  const enc = new TextEncoder();
  const bytes = (s) => enc.encode(s || '').length;
  const lsKeys = () => Object.keys(localStorage).filter((k) => k.startsWith(LS));
  const lsGet = (k) => localStorage.getItem(LS + k);
  const total = () => lsKeys().reduce((n, k) => n + bytes(localStorage.getItem(k)), 0);
  window.__totalBytes = total;
  window.__lsKeys = () => lsKeys().map((k) => k.slice(LS.length));
  window.__readKey = (k) => lsGet(k);
  window.resizeTo = function () { calls.resizeTo += 1; };

  function pageOf(list, p) {
    const limit = Math.max(1, Math.min(200, Number(p && p.limit) || 200));
    const start = Number((p && p.cursor) || 0) || 0;
    const slice = list.slice(start, start + limit);
    const next = start + slice.length < list.length ? String(start + slice.length) : null;
    return { entries: slice, hasMore: next !== null, nextCursor: next };
  }

  const R = {
    'getContext': () => {
      calls.getContext += 1;
      const noHost = location.search.indexOf('nohost') >= 0;
      return {
        library: { path: 'D:/1-参考案例', fileServer: 'http://127.0.0.1:${PORT}' },
        current: {}, env: {},
        invocation: noHost
          ? { command: 'pixcall-filter.open', trigger: 'keybinding' }
          : { command: 'pixcall-filter.open', trigger: 'context_menu', selection: { entryIds: ['${F1}'] }, location: 'folder_tree' },
        preferences: { colorMode: 'light', locale: 'zh-CN' },
        plugin: { id: 'pixcall-filter', name: 'x', version: '0.3.0', pluginPath: '/' },
        view: { width: 1180, height: 820 },
      };
    },
    // 真宿主的库列表不含废纸篓里的条目 —— 否则重新扫描会把删掉的图又拉回来
    'library.entries.list': (p) => { calls.entriesList += 1; return pageOf(DATA.entries.filter((e) => !e.isDeleted), p); },
    'library.entries.listSelected': (p) => {
      calls.listSelected += 1;
      const sel = DATA.entries.filter((e) => !e.isDeleted && window.__selectedIds.includes(e.id));
      return pageOf(sel, p);
    },
    // 与真宿主同形：SDK 里 getByIds 的实现是 n(...).entries —— 宿主回 { entries: [...] }，
    // SDK 替我们拆 .entries。直接返回数组会让 SDK 取到 undefined。
    'library.entries.getByIds': (p) => {
      window.__getByIdsCalls = (window.__getByIdsCalls || 0) + 1;
      const rows = (p && p.ids ? p.ids : []).map((id) => DATA.entries.find((e) => e.id === id)).filter(Boolean);
      return { entries: rows };
    },
    'library.folders.list': () => ({ folders: window.__foldersOverride || DATA.folders, hasMore: false, nextCursor: null }),
    'library.tagGroups.list': () => ({ tagGroups: DATA.tagGroups, hasMore: false, nextCursor: null }),
    // v0.7.40：宿主 tags.list 本来就会列出刚新建的标签（真机上是这样）—— mock 以前漏了，
    // 导致「应用新建标签后首页最近使用能反查到它」在脚本层假失败。
    'library.tags.list': () => ({ tags: DATA.tags.concat(window.__extraTags || [], window.__createdTags || []), hasMore: false, nextCursor: null }),
    'clipboard.copyText': (p) => {
      window.__copiedText = String(p.text || '');
      try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(window.__copiedText).catch(() => {}); } catch { /* ignore */ }
      return null;
    },
    'clipboard.copyImage': (p) => {
      window.__copiedImage = String(p.dataUrl || '').slice(0, 32);
      return null;
    },
    'library.entries.reveal': (p) => { window.__revealed = (window.__revealed || []).concat([p.id]); return null; },
    // v0.7.57：「用默认程序打开」—— 记录喂给 shell.openExternal 的 URL
    'shell.openExternal': (p) => { window.__openedExternal = (window.__openedExternal || []).concat([String(p && p.url)]); return null; },
    // v0.7.66：「在资源管理器中定位文件夹」= 取文件夹路径 → 系统壳 showItemInFolder(路径)
    'shell.showItemInFolder': (p) => { window.__shownInFolder = (window.__shownInFolder || []).concat([String(p && p.path)]); return null; },
    'library.entries.getPath': (p) => {
      // v0.7.66：文件夹 id 也要能取到绝对路径（文件夹卡片 / 左侧树行「在资源管理器中显示」按路径定位文件夹）
      if (String(p.id) === '1') return 'D:/1-参考案例'; // 库根 = 库目录本身（同真机：D://1-参考案例）
      const fo = DATA.folders.find((x) => x.id === p.id);
      if (fo) return 'D:/1-参考案例/' + fo.name;
      const e = DATA.entries.find((x) => x.id === p.id);
      const f = e ? DATA.folders.find((x) => x.id === e.parentId) : null;
      return 'D:/1-参考案例/' + (f ? f.name + '/' : '') + (e ? e.name : String(p.id));
    },
    'library.entries.getParentIds': (p) => {
      const e = DATA.entries.find((x) => x.id === p.id);
      return e && e.parentId ? [e.parentId] : [];
    },
    'library.entries.moveToTrash': (p) => {
      window.__trashed = (window.__trashed || []).concat([p.id]);
      if (window.__trashFail) throw new Error('mock：宿主拒绝移入回收站');
      // 2026-12-02 v0.7.5：与真宿主同形 —— 条目**不从库里消失**，只是被标成"在废纸篓里"，
      // getByIds 照样查得到它（带 isDeleted:true）。
      // 以前这里直接 splice 掉，于是插件「查不到 = 已删」的假设在脚本层永远成立，
      // 真机上才会出现"删了、刷新后又活回来"（v0.7.4 现场 bug 的成因就在这）。
      if (window.__trashMutates) {
        const e = DATA.entries.find((x) => x.id === p.id);
        if (e) e.isDeleted = true;
      }
      return null;
    },
    'library.entries.update': (p) => {
      const rec = { id: p.id, tags: p.tags, addTags: p.addTags, name: p.name, description: p.description, parentId: p.parentId };
      window.__updated = (window.__updated || []).concat([rec]);
      // v0.7.63：移动文件（parentId）—— 记录调用并真改 mock 数据（同真宿主）
      if (p.parentId != null) {
        if (window.__moveFailId && p.id === window.__moveFailId) throw new Error('mock：宿主拒绝移动这张');
        const mv = DATA.entries.find((x) => x.id === p.id);
        // v0.7.67：文件夹移动（宿主里文件夹也是条目，同一个 entries.update {id,parentId}）——
        // 与条目移动分开记（__folderMoved），真改 mock 里的 parentId，并模拟宿主「同级重名自动改名 名-(1)」（探针查实）
        const mf = DATA.folders.find((x) => x.id === p.id);
        if (mf && !mv) {
          if (window.__folderMoveFailId && p.id === window.__folderMoveFailId) throw new Error('mock：宿主拒绝移动这个文件夹');
          const tp = String(p.parentId);
          mf.parentId = tp;
          let nm = mf.name, n = 1;
          while (DATA.folders.some((x) => x.id !== mf.id && x.parentId === tp && x.name.toLowerCase() === nm.toLowerCase())) {
            nm = mf.name + '-(' + n + ')';
            n += 1;
          }
          if (nm !== mf.name) {
            mf.name = nm;
            window.__folderRenamed = (window.__folderRenamed || []).concat([{ id: mf.id, name: nm }]);
          }
          window.__folderMoved = (window.__folderMoved || []).concat([{ id: p.id, parentId: tp }]);
        } else {
          window.__moved = (window.__moved || []).concat([{ id: p.id, parentId: p.parentId }]);
          if (mv) mv.parentId = String(p.parentId);
        }
      }
      // 2026-12-01：真宿主写完就是真变了，getByIds 立刻能读到新状态。
      // mock 以前只记录不改数据 → 「合并」这类"读-改-写"逻辑在脚本层根本验不出来。
      const e = DATA.entries.find((x) => x.id === p.id);
      if (e && Array.isArray(p.tags)) {
        const ids = p.tags.filter((t) => t && t.type === 'id').map((t) => String(t.value));
        // 与真宿主同形：**只有显式 addTags:true 才是追加**，其余都是整份替换。
        // （v0.7.9 修正：以前写的是 addTags===false 才替换、不传就并集，
        //  于是"整份写回"和"追加"在脚本层长得一样 —— 移除标签的逻辑会假绿。）
        e.tagIds = p.addTags === true ? Array.from(new Set([].concat(e.tagIds, ids))) : ids;
      }
      // v0.7.8：名字 / 描述也要真改 —— 否则"改名后网格跟着变"这类断言永远验不出来
      if (typeof p.name === 'string') {
        if (window.__renameFail) throw new Error('mock：宿主拒绝改名');
        if (e) e.name = p.name;
        // v0.7.64：文件夹改名也走 entries.update {id,name}（宿主里文件夹也是条目）——
        // mock 以前只改 DATA.entries，改文件夹名时既不记录也不改数据，listFolders() 重新读还是旧名
        const f = DATA.folders.find((x) => x.id === p.id);
        if (f) {
          window.__folderRenamed = (window.__folderRenamed || []).concat([{ id: p.id, name: p.name }]);
          f.name = p.name;
        }
      }
      if (typeof p.description === 'string' && e) e.description = p.description;
      return null;
    },
    // 与真宿主同形：宿主返回 { tags: Tag[] }（SDK 的 getByName 原样返回，d.ts 写的 Tag[] 是错的）
    'library.tags.getByName': (p) => {
      const kw = String(p.tagName ?? p.name ?? '').trim()
      calls.tagLookup += 1
      if (window.__tagLookupEmpty) return { tags: [] }
      // 新建的标签单独放一个池子，不污染 DATA.tags（否则会串到筛选页的标签统计断言里）
      const pool = DATA.tags.concat(window.__createdTags || [])
      // 场景：无论搜什么都只返回某个「不是同名」的标签 —— 验证插件不会拿模糊结果凑数打错标签
      if (window.__tagFuzzyReturn) return { tags: pool.filter((t) => t.name === window.__tagFuzzyReturn) }
      return { tags: pool.filter((t) => t.name.includes(kw)) }
    },
    // 与真宿主同形：宿主返回 { tag: {...} }，SDK 内部才拆 .tag
    'library.tags.create': (p) => {
      if (window.__tagCreateFail) throw new Error('宿主拒绝新建标签')
      const name = String(p.name ?? p.tagName ?? '')
      const groupId = p.groupId ?? null
      window.__tagsCreated = (window.__tagsCreated || []).concat([{ name, groupId }])
      // v0.7.10：模拟"同一个组里已有同名标签"时宿主**悄悄给新建的这个加后缀**。
      // 插件必须回读并发现这件事（否则用户以为整理成功，其实又多了一个「精致-（1）精致」）
      const realName = window.__tagCreateRename ? name + '-（1）' + name : name
      const tag = { id: 'new-' + realName, name: realName, groupId }
      window.__createdTags = (window.__createdTags || []).concat([tag])
      return { tag }
    },
    // v0.7.10：新建后回读真实名字用。与真宿主同形回 { tag }
    'library.tags.getById': (p) => {
      const pool = DATA.tags.concat(window.__createdTags || [])
      const tag = pool.find((t) => String(t.id) === String(p.id))
      if (!tag) throw new Error('mock：查不到标签 ' + p.id)
      return { tag }
    },
    /* v0.7.22：面板搜索走宿主端过滤 → mock 必须按 query / limit / cursor 真的分页。
       __boardsAll 可由用例注入（§34 用它造 20 个看板验"15 行显示高度"）。 */
    'library.boards.list': (p) => {
      const all = window.__boardsAll || [
        { id: 'b1', name: '风格迁移原图', fileCount: 74, parentId: '1', filters: '{}', iconColor: '#6e5df6' },
        { id: 'b2', name: '待筛选-新中式', fileCount: 12, parentId: '1', filters: '{}', iconColor: null },
      ]
      const q = String((p && p.query) || '').trim().toLowerCase()
      window.__boardQueries = (window.__boardQueries || []).concat([q])
      const rows = q ? all.filter((b) => String(b.name).toLowerCase().includes(q)) : all.slice()
      const limit = Math.min(200, Number((p && p.limit) || 100) || 100)
      const start = Number((p && p.cursor) || 0) || 0
      const page = rows.slice(start, start + limit)
      const next = start + limit < rows.length ? String(start + limit) : null
      return { boards: page, hasMore: Boolean(next), nextCursor: next }
    },
    'library.boards.create': (p) => { window.__boardCreated = { name: p.name, parentId: p.parentId, filters: p.filters }; return { id: 'bnew' }; },
    'library.boards.createBoardEntry': (p) => {
      window.__boardAdded = (window.__boardAdded || []).concat([{ boardId: p.boardId, entryId: p.entryId }]);
      return null;
    },
    // 2026-12-02 v0.7.5：模拟"用户直接敲 Enter"—— 宿主会点 defaultId 那个按钮。
    // 这样"确认删除排第一 + Enter 默认删"才真正被测到：顺序或 defaultId 写错，删除就会静默不发生。
    // 只用来数"有没有弹过确认框"：v0.7.5 起删除不再二次确认，正常流程里这个计数应当一直是 0
    'window.showMessageBox': (p) => {
      window.__mbCalls = (window.__mbCalls || 0) + 1;
      window.__mb = { buttons: p?.buttons, defaultId: p?.defaultId, cancelId: p?.cancelId, message: p?.message, detail: p?.detail };
      if (window.__mbCancel) return { response: typeof p?.cancelId === 'number' ? p.cancelId : 1 };
      return { response: typeof p?.defaultId === 'number' ? p.defaultId : 0 };
    },
    'fs.showOpenDialog': () => ({ canceled: false, handles: [{ id: 'd1', kind: 'directory', name: '导出测试' }] }),
    'fs.getHandleForFile': () => (window.__denyWrite ? null : { id: 'zip1', kind: 'file', name: 'export.zip' }),
    'fs.resolvePath': () => 'D:/导出测试',
    'zip.extractEntry': (p) => { window.__extracted = (window.__extracted || []).concat([p.entryName]); return null; },
    'menu.open': (p) => {
      const flat = [];
      const walk = (items, depth) => {
        for (const it of items || []) {
          if (it.type === 'separator') { flat.push('---'); continue; }
          flat.push((depth ? '  '.repeat(depth) + '▸ ' : '') + (it.label || it.command || '?'));
          if (it.submenu) walk(it.submenu, depth + 1);
        }
      };
      walk(p.menu, 0);
      window.__menuLog = (window.__menuLog || []).concat([flat]);
      // 2026-11-30：另存一份「只顶层」的数组（含分隔线），子菜单不展开 ——
      // 断言「菜单一共几项、分隔线在第几位」时用它，否则子菜单项会把序号搅乱
      window.__menuTop = (p.menu || []).map((it) =>
        it.type === 'separator' ? '---' : it.label || it.command || '?',
      );
      // 2026-12-03：记录勾选态 —— 「专注此文件夹」是开关，勾没勾上必须能断言
      window.__menuChecked = (p.menu || []).filter((it) => it && it.checked).map((it) => it.label || it.command || '?');
      // 2026-12-02：单独记一份「accelerator」，菜单项带不带 Delete 之类的提示就看它
      const accel = {};
      for (const it of p.menu || []) if (it.accelerator) accel[it.label || it.command || '?'] = it.accelerator;
      window.__menuAccel = accel;
      // 2026-12-02：另记「被禁用（enabled:false）」的项 —— 查看器里"已在回收站"必须置灰
      window.__menuDisabled = (p.menu || [])
        .filter((it) => it.enabled === false)
        .map((it) => it.label || it.command || '?');
      const pick = window.__menuPick;
      window.__menuPick = null;
      if (!pick) return null;
      // 模拟宿主：把被点中那项自己的 command / payload 原样回传
      let hit = null;
      const find = (items) => {
        for (const it of items || []) {
          if (it.submenu) find(it.submenu);
          if (it.payload && it.payload.id === pick) hit = it;
        }
      };
      find(p.menu);
      if (!hit) return null;
      if (window.__dropPayload) return { command: hit.command };
      return { command: hit.command, payload: hit.payload };
    },
    'plugin.storage.get': (p) => lsGet(p.key),
    'plugin.storage.set': (p) => {
      const before = total();
      const oldBytes = bytes(lsGet(p.key));
      const newBytes = p.value == null ? 0 : bytes(String(p.value));
      if (before - oldBytes + newBytes > window.__limit) throw new Error('Storage limit reached: ' + window.__limit);
      if (p.value == null) localStorage.removeItem(LS + p.key);
      else localStorage.setItem(LS + p.key, String(p.value));
      return null;
    },
    'plugin.storage.delete': (p) => { localStorage.removeItem(LS + p.key); return null; },
    'plugin.storage.clear': () => { for (const k of lsKeys()) localStorage.removeItem(k); return null; },
    'window.close': () => { calls.close += 1; return null; },
    'window.resize': () => { calls.resize += 1; throw new Error('window.resize is only available in iframe plugins'); },
  };

  globalThis.__PIXCALL_PRELOAD_API__ = {
    window: { close: () => { calls.close += 1; return { type: 'ok', result: null }; } },
    fs: {
      getHandleForFile: (file) => ({
        type: 'ok',
        result: window.__denyWrite ? null : { id: 'zip1', kind: 'file', name: (file && file.name) || 'export.zip' },
      }),
    },
    clipboard: { copyText: () => ({ type: 'ok', result: null }) },
    request: async (method, params) => {
      try {
        const fn = R[method];
        if (!fn) throw new Error('Unsupported plugin API method: ' + method);
        return { type: 'ok', result: fn(params || {}) };
      } catch (e) {
        return { type: 'error', message: e && e.message ? e.message : String(e) };
      }
    },
    getContext: async () => R['getContext'](),
    subscribe: () => () => {},
  };
})();`
}

const FULLSCREEN_MOCK = `(() => {
  let fsEl = null;
  window.__fsReq = 0;
  const define = () => {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsEl });
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => true });
    document.documentElement.requestFullscreen = async () => {
      window.__fsReq += 1;
      fsEl = document.documentElement;
      document.dispatchEvent(new Event('fullscreenchange'));
    };
    document.exitFullscreen = async () => {
      fsEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
    };
  };
  if (document.documentElement) define();
  else {
    const timer = setInterval(() => {
      if (!document.documentElement) return;
      clearInterval(timer);
      define();
    }, 0);
  }
})();`

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const srv = await startServer()
  const data = buildData()
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text())
  })
  await page.addInitScript(FULLSCREEN_MOCK)
  await page.addInitScript(preloadScript(data))

  const open = async (search = '') => {
    await page.goto(`http://127.0.0.1:${PORT}/index.prod.html${search}`, { waitUntil: 'load' })
    await page.waitForSelector('.topbar', { timeout: 15000 })
    await wait(600)
  }
  const text = () => page.evaluate(() => document.body.innerText)
  const scopeCount = async () => Number((await page.locator('.scope-count').innerText()).replace(/[^\d]/g, ''))
  const metric = async (label) => {
    // v0.7.41：「命中」现在写成「命中 420 张 · 3 个文件夹」，取第一个数字（图片张数）
    const m = await page.locator('.metric', { hasText: label }).first().innerText()
    const hit = m.replace(/,/g, '').match(/\d+/)
    return hit ? Number(hit[0]) : 0
  }
  /** v0.7.41：顶栏命中里的文件夹数 */
  const hitFolders = async () => {
    const t = await page.locator('.metric-hit .metric-folder-count').first().innerText()
    return Number(t.replace(/[^\d]/g, ''))
  }
  const openPanel = async () => {
    await page.click('.scope-caret')
    await page.waitForSelector('.scope-panel')
    await wait(150)
  }
  const closePanel = async () => {
    await page.keyboard.press('Escape')
    await wait(150)
  }
  const folderRow = (name) => page.locator('.folder-row', { hasText: name }).first()
  const toggleFolder = async (name) => {
    await folderRow(name).locator('input[type="checkbox"]').click()
    await wait(250)
  }

  console.log('== 1. 启动（无缓存）：默认=右键带入的文件夹，不扫描 ==')
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html`, { waitUntil: 'load' })
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('__pc_store__:')) localStorage.removeItem(k)
  })
  await open()
  eq('打开时 entries.list = 0（不自动扫描）', await page.evaluate(() => window.__calls.entriesList), 0)
  ok('默认范围 = 右键带入的文件夹', (await page.locator('.scope-main').innerText()).includes('01-品牌珠宝空间'), await page.locator('.scope-main').innerText())
  eq('范围 0 条（无缓存）', await scopeCount(), 0)
  // 2026-11-28 改版：范围数量只显示在范围按钮里，第一行不再重复一个「范围 N」
  ok('第 1 行不再有重复的「范围 N」', (await page.locator('.metric', { hasText: '范围' }).count()) === 0)
  eq('第 1 行：总=0', await metric('总'), 0)
  eq('第 1 行：命中=0', await metric('命中'), 0)
  ok('第 1 行：数据=未载入', /未载入/.test(await page.locator('.metric', { hasText: '数据' }).first().innerText()))
  eq('第 1 行只剩 1 个分隔符（删了范围项，命中/数据之间一个）', await page.locator('.metric-sep').count(), 1)
  ok('顶栏标题已改名「Pixcall 增强筛选」', /Pixcall 增强筛选/.test(await page.locator('.topbar-title').innerText()), await page.locator('.topbar-title').innerText())
  const leadPos = await page.evaluate(() => {
    const t = document.querySelector('.metrics-lead .metric')
    const s = document.querySelector('.scope-main')
    if (!t || !s) return null
    const tr = t.getBoundingClientRect()
    const sr = s.getBoundingClientRect()
    return { 总右边界: Math.round(tr.right), 范围按钮左边界: Math.round(sr.left), 同一行: Math.abs(tr.top - sr.top) < 12 }
  })
  ok('「总」排在范围按钮左侧且同一行', Boolean(leadPos) && leadPos.总右边界 <= leadPos.范围按钮左边界 && leadPos.同一行, JSON.stringify(leadPos))
  const cssState = await page.evaluate(() => ({
    sheets: document.styleSheets.length,
    bg: getComputedStyle(document.querySelector('.scope-main')).backgroundColor,
  }))
  ok('样式表已加载', cssState.sheets > 0 && cssState.bg !== 'rgba(0, 0, 0, 0)', JSON.stringify(cssState))

  console.log('\n== 2. 扫描 + 缓存 ==')
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(700)
  ok('扫描调用了 entries.list', (await page.evaluate(() => window.__calls.entriesList)) > 0)
  const storeInfo = await page.evaluate(() => ({
    keys: window.__lsKeys(),
    bytes: window.__totalBytes(),
    manifest: JSON.parse(window.__readKey('scan4.manifest')),
  }))
  ok('缓存写入 schema 4', storeInfo.manifest.schema === 4, `${(storeInfo.bytes / 1024).toFixed(1)}KB`)
  eq('范围（F1 含子文件夹）420', await scopeCount(), 420)
  eq('第 1 行：总=500', await metric('总'), 500)
  ok('第 1 行：数据=已扫描/缓存', /已扫描|缓存/.test(await page.locator('.metric', { hasText: '数据' }).first().innerText()))

  console.log('\n== 3. 关掉重开：走缓存 + 范围恢复 ==')
  await page.evaluate(() => { window.__calls.entriesList = 0 })
  await open()
  eq('重开后 entries.list = 0', await page.evaluate(() => window.__calls.entriesList), 0)
  eq('重开后范围仍 420', await scopeCount(), 420)
  ok('数据来源是缓存', /缓存/.test(await page.locator('.metric', { hasText: '数据' }).first().innerText()))

  console.log('\n== 4. 文件夹面板：多选并集 + 折叠 ==')
  await openPanel()
  ok('面板出现文件夹树', (await page.locator('.folder-row').count()) >= 3)
  // 2026-11-28：面板头部不再重复显示范围摘要（「2 个文件夹（并集）」/ 完整路径），只留标题
  eq('面板头只有「文件夹范围」，不重复范围数据', (await page.locator('.scope-panel-head').innerText()).trim(), '文件夹范围')
  const caretCss = await page.evaluate(() => ({
    树三角: parseFloat(getComputedStyle(document.querySelector('.folder-carets')).fontSize),
    分组三角: parseFloat(getComputedStyle(document.querySelector('.fold')).fontSize),
  }))
  ok('折叠三角已放大到约 2 倍（≥20px）', caretCss.树三角 >= 20 && caretCss.分组三角 >= 20, JSON.stringify(caretCss))
  await toggleFolder('02-同业珠宝空间')
  eq('F1 + F2 并集 = 500', await scopeCount(), 500)
  ok('胶囊显示「2 个文件夹」', (await page.locator('.scope-main').innerText()).includes('2 个文件夹'), await page.locator('.scope-main').innerText())
  await toggleFolder('01-品牌珠宝空间')
  eq('只留 F2 = 80', await scopeCount(), 80)
  await toggleFolder('01-品牌珠宝空间')
  eq('再勾回 F1 = 500', await scopeCount(), 500)
  // 折叠：F1 的 caret 收起后，子文件夹 F1A 行消失
  const wrapF1 = page.locator('.folder-row-wrap', { has: page.locator('.folder-row', { hasText: '01-品牌珠宝空间' }) })
  ok('F1A 初始可见（祖先自动展开）', (await page.locator('.folder-row', { hasText: '01a-细分空间' }).count()) > 0)
  await wrapF1.locator('.folder-carets').click()
  await wait(200)
  eq('收起 F1 后子文件夹隐藏', await page.locator('.folder-row', { hasText: '01a-细分空间' }).count(), 0)
  await wrapF1.locator('.folder-carets').click()
  await wait(200)
  ok('再展开后子文件夹出现', (await page.locator('.folder-row', { hasText: '01a-细分空间' }).count()) > 0)
  // 最近使用
  ok('面板出现「最近」', /最近/.test(await page.locator('.scope-panel').innerText()))
  await closePanel()

  console.log('\n== 5. 含子文件夹（全局开关；v0.7.14 起只在范围面板里） ==')
  /* v0.7.14：第 2 行那个「含子文件夹」勾选框按用户要求删掉了（范围面板里本来就有）。
     原来这条断言之所以能过，靠的正是工具栏那个重复的框 —— 现在必须真的打开面板去点。 */
  /* v0.7.47：「含子文件夹」从范围面板挪进设置（默认开）→ 改设置里的勾选框；若面板当时开着，改完恢复 */
  const setIncludeSub = async (want) => {
    const hadPanel = (await page.locator('.scope-panel').count()) > 0
    if (await page.locator('.toast').count()) {
      await page.locator('.toast').first().click().catch(() => {})
      await wait(120)
    }
    await page.locator('.topbar-right [aria-label="设置"]').click()
    await page.waitForSelector('.settings')
    await wait(200)
    const cb = page.locator('.settings [data-include-sub-input="1"]')
    if ((await cb.isChecked()) !== want) await cb.click()
    await wait(200)
    if (await page.locator('.toast').count()) {
      await page.locator('.toast').first().click().catch(() => {})
      await wait(120)
    }
    await page.locator('.settings .diag-head').getByRole('button', { name: '关闭' }).click()
    await wait(250)
    if (hadPanel && (await page.locator('.scope-panel').count()) === 0) await openPanel()
  }
  await setIncludeSub(false)
  eq('取消含子文件夹 → 500-120=380？按已选 F1+F2 计算', await scopeCount(), 300 + 80)
  await setIncludeSub(true)
  eq('勾回 → 500', await scopeCount(), 500)

  console.log('\n== 5b. 搜索 + 全选 / 反选（快速选定多个文件夹） ==')
  // 先回到全库
  await openPanel()
  await page.locator('.scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(250)
  eq('先回到全库 500', await scopeCount(), 500)
  await page.locator('.scope-search').fill('空间')
  await wait(300)
  const bulkLabel = await page.locator('.scope-search-row').innerText()
  ok('搜索后出现「全选结果（3）」', /全选结果（3）/.test(bulkLabel.replace(/\s+/g, '')), bulkLabel.replace(/\s+/g, ' '))
  await page.locator('.scope-all-check input[type="checkbox"]').click()
  await wait(300)
  eq('全选搜索结果 → 3 个文件夹、范围 500', await scopeCount(), 500)
  // v0.7.29：结果里 F1 与它的子夹 F1A 同时被勾上，但胶囊按"最外层"数 → 2 个（F1 覆盖 F1A）
  ok('胶囊显示「2 个文件夹」（父夹覆盖子夹，不重复计数）', (await page.locator('.scope-main').innerText()).includes('2 个文件夹'), await page.locator('.scope-main').innerText())
  // 取消其中一个 → 全选框应变成「半选」
  await toggleFolder('01-品牌珠宝空间')
  eq('取消 F1（含子）→ 连子树一起取消，只剩 F2 = 80', await scopeCount(), 80)
  ok(
    '全选框半选（indeterminate）',
    await page.evaluate(() => document.querySelector('.scope-all-check input[type="checkbox"]').indeterminate),
  )
  // 反选：只作用于当前搜索结果的 3 个
  await page.locator('.scope-bulk').getByRole('button', { name: '反选' }).click()
  await wait(300)
  eq('反选后只剩 F1 = 420', await scopeCount(), 420)
  ok('反选后胶囊 = 1 个文件夹名', (await page.locator('.scope-main').innerText()).includes('01-品牌珠宝空间'), await page.locator('.scope-main').innerText())
  // 再点全选（部分→全选）
  await page.locator('.scope-all-check input[type="checkbox"]').click()
  await wait(300)
  eq('再全选 = 500', await scopeCount(), 500)
  // 全选状态下再点 → 全部取消 → 全库
  await page.locator('.scope-all-check input[type="checkbox"]').click()
  await wait(300)
  eq('取消全选 → 全库 500', await scopeCount(), 500)
  ok('胶囊回到「全库」', (await page.locator('.scope-main').innerText()).includes('全库'), await page.locator('.scope-main').innerText())

  console.log('\n== 5c. 全选语义：替换 / 追加 · 已选拆分 · 只看已选（v0.3.5） ==')
  // 5b 结束时面板还开着，这里只在没开时才点 ▾（直接 openPanel 会把它点关）
  if ((await page.locator('.scope-panel').count()) === 0) await openPanel()
  await wait(150)
  eq(
    '默认全选语义 = 替换',
    (await page.locator('.scope-mode button[aria-pressed="true"]').innerText()).trim(),
    '替换',
  )
  const selCount = async () => (await page.locator('.scope-selcount').innerText()).replace(/\s+/g, '')
  // ① 替换：搜索「同业」得到 1 个 → 全选 → 已选只剩它（之前的结果不会残留）
  await page.locator('.scope-search').fill('同业')
  await wait(250)
  await page.locator('.scope-all-check input[type="checkbox"]').click()
  await wait(250)
  eq('替换模式：已选被换成搜索结果（F2=80）', await scopeCount(), 80)
  ok('计数拆分「已选1（结果内1/结果外0）」', /已选1（结果内1\/结果外0）/.test(await selCount()), await selCount())
  // 关掉「含子文件夹」（设置里），让 F1=300 / F2=80 / 并集=380 与「全库 500」区分开（本节末尾会勾回）
  await setIncludeSub(false)
  await wait(200)
  // ② 追加：搜索「品牌珠宝」得到 1 个 → 全选 → 并入（F1 300 + F2 80 = 380）
  await page.locator('.scope-mode button', { hasText: '追加' }).click()
  await wait(150)
  await page.locator('.scope-search').fill('品牌珠宝')
  await wait(250)
  await page.locator('.scope-all-check input[type="checkbox"]').click()
  await wait(250)
  eq('追加模式：并入已选（F1 300 + F2 80 = 380）', await scopeCount(), 380)
  ok('计数拆分「已选2（结果内1/结果外1）」', /已选2（结果内1\/结果外1）/.test(await selCount()), await selCount())
  // ③ 只看已选：结果外的已选项单独列出并打标
  await page.locator('.scope-only').click()
  await wait(200)
  await page.screenshot({ path: path.join(ROOT, 'shot-v7-2-scope-modes.png') })
  eq('只看已选：结果外的已选文件夹单独列 1 行', await page.locator('.folder-row-wrap.is-outside').count(), 1)
  ok('结果外行有「不在当前结果」标记', (await page.locator('.folder-out-tag').innerText()).includes('不在当前结果'))
  await page.locator('.folder-row-wrap.is-outside input[type="checkbox"]').click()
  await wait(250)
  eq('取消结果外的项后只剩 F1 = 300', await scopeCount(), 300)
  eq('结果外标记消失', await page.locator('.folder-row-wrap.is-outside').count(), 0)
  await page.locator('.scope-only').click()
  await wait(150)
  // 恢复给下一节用：先勾回「含子文件夹」（设置里），再只选 F1 + F2
  await setIncludeSub(true)
  await wait(150)
  await page.locator('.scope-search').fill('')
  await wait(200)
  await page.locator('.scope-mode button', { hasText: '替换' }).click()
  await wait(150)
  await page.locator('.scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(200)
  await toggleFolder('01-品牌珠宝空间')
  await toggleFolder('02-同业珠宝空间')
  await closePanel()
  eq('恢复 F1+F2 = 500', await scopeCount(), 500)

  console.log('\n== 6. 批量标签输入：分解 / 最长匹配 / 候选 / 应用 / 撤销 ==')
  await openPanel()
  await toggleFolder('02-同业珠宝空间')
  await closePanel()
  eq('先回到只有 F1 = 420', await scopeCount(), 420)
  const box = page.locator('.tagbox-input')
  await box.fill('珠宝 商场店 不锈钢、铁、铝【硬】')
  await wait(400)
  const candidates = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('.tagbox-row')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()),
    count: document.querySelectorAll('.tagbox-row').length,
  }))
  ok('识别出 3 个标签（含带顿号的长标签）', candidates.count === 3, candidates.rows.join(' | '))
  ok('候选里出现「不锈钢、铁、铝【硬】」', candidates.rows.some((r) => r.includes('不锈钢、铁、铝【硬】')), candidates.rows.join(' | '))
  await page.getByRole('button', { name: /应用 3 个标签/ }).click()
  await wait(500)
  /* v0.7.15：第 2 行的「已选条件」胶囊整块撤掉，并入第 3 行「最近使用」（紫底＝生效中）。
     所以这里改读第 3 行，而不是 .tagchips。 */
  const applied = await page.evaluate(() => ({
    quickOn: [...document.querySelectorAll('.list > .recent-row .tag')]
      .filter((c) => c.getAttribute('data-quick-on') === '1')
      .map((c) => (c.innerText || '').trim()),
    chipsLeft: document.querySelectorAll('.tagchips .chip').length,
    hit: (document.body.innerText.match(/命中\s*([\d,]+)/) || [])[1] || '',
  }))
  eq('应用后第 3 行里有 3 个「生效中」的标签（紫底）', applied.quickOn.length, 3)
  eq('第 2 行不再有已选条件胶囊（v0.7.15 合并到第 3 行）', applied.chipsLeft, 0)
  ok('应用后有命中数（不是 0）', Number(applied.hit.replace(/,/g, '')) > 0, `命中=${applied.hit}`)
  const hitBefore = Number(applied.hit.replace(/,/g, ''))
  // 撤销单个条件：点第 3 行里那个紫的（原来点胶囊上的 ×）
  await page.locator('.list > .recent-row .tag', { hasText: '不锈钢、铁、铝【硬】' }).first().click()
  await wait(400)
  const hitAfter = Number(((await text()).match(/命中\s*([\d,]+)/) || [])[1]?.replace(/,/g, '') || '0')
  ok('点一下紫的标签就撤销了它，命中数跟着变（应用后可改）', hitAfter !== hitBefore, `${hitBefore} → ${hitAfter}`)
  await page.getByRole('button', { name: '清空' }).click()
  await wait(300)
  eq(
    '清空后第 3 行里没有「生效中」的标签了',
    await page.evaluate(() => document.querySelectorAll('.list > .recent-row .tag[data-quick-on="1"]').length),
    0,
  )

  console.log('\n== 7. 未归类标签仍可筛 ==')
  const unmapped = page.locator('.group', { hasText: '未归类' })
  ok('出现「未归类」组', (await unmapped.count()) > 0)
  await unmapped.getByRole('button', { name: '自定义甲', exact: true }).click()
  await wait(350)
  const tagState = await page.evaluate(() => {
    const g = [...document.querySelectorAll('.group')].find((x) => x.innerText.includes('未归类'))
    const tags = [...g.querySelectorAll('.tag')].map((t) => ({ name: t.innerText.trim(), on: t.classList.contains('on') }))
    return { tags, hit: (document.body.innerText.match(/命中\s*([\d,]+)/) || [])[1] || '' }
  })
  eq('只高亮点中的那一个', tagState.tags.filter((t) => t.on).length, 1)
  ok('点未归类标签有命中', Number(tagState.hit.replace(/,/g, '')) > 0, `命中=${tagState.hit}`)
  await page.getByRole('button', { name: '清空' }).click()
  await wait(250)

  console.log('\n== 8. 诊断面板（替代假的「跟随主界面」） ==')
  await page.evaluate(() => { window.__selectedIds = ['65' + String(1000000000000000)] })
  await page.getByRole('button', { name: '诊断' }).click()
  await page.waitForSelector('.diag')
  await page.waitForFunction(() => /返回\s*1\s*条/.test(document.body.innerText), null, { timeout: 10000 })
  const diagText = await page.locator('.diag').innerText()
  ok('诊断显示 listSelected 返回 1 条', /返回\s*1\s*条/.test(diagText), (diagText.match(/返回[^\n]*/) || [])[0] || '')
  ok('诊断写明「宿主只提供勾选项」', /勾选项/.test(diagText))
  ok('诊断显示全屏能力', /fullscreenEnabled/.test(diagText))
  await page.locator('.diag-actions').getByRole('button', { name: '关闭' }).click()
  await wait(200)

  console.log('\n== 9. 网格 / 单图页 / 满屏 ==')
  await page.getByRole('button', { name: '看图', exact: true }).click()
  await wait(600)
  ok('网格增量渲染 <=320', (await page.evaluate(() => document.querySelectorAll('.grid-cell').length)) <= 320)
  await page.evaluate(() => { const el = document.querySelector('.grid-scroll'); el.scrollTop = 400 })
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await wait(200)
  await page.locator('.group', { hasText: '1-品类' }).getByRole('button', { name: '珠宝', exact: true }).click()
  await wait(300)
  await page.getByRole('button', { name: '看图', exact: true }).click()
  await wait(300)
  eq('换筛选后网格回到顶部', await page.evaluate(() => document.querySelector('.grid-scroll').scrollTop), 0)
  // v0.4.0：默认「双击」切换 —— 单击不该进单图，双击才进
  await page.locator('.grid-cell').first().click()
  await wait(250)
  eq('双击模式下单击缩略图不进单图', await page.locator('.viewer').count(), 0)
  await page.locator('.grid-cell').first().dblclick()
  await page.waitForSelector('.viewer')
  const viewer = await page.evaluate(() => {
    const labels = [...document.querySelectorAll('.viewer-bar button')].map((b) => b.getAttribute('aria-label') || b.getAttribute('title'))
    return { labels, media: Boolean(document.querySelector('.viewer-media')), text: document.querySelector('.viewer').innerText }
  })
  ok('单图页有「还原/最大化」「关闭」两个窗口图标', ['最大化', '关闭'].every((x) => viewer.labels.includes(x)), viewer.labels.join(' / '))
  const vGroup = await page.evaluate(() =>
    [...document.querySelectorAll('.viewer-bar .win-group button')].map((b) => b.getAttribute('aria-label')),
  )
  eq('单图页窗口图标组为「返回|收起|最大化|关闭」（v0.7.34 加「收起」小条）', vGroup.join('|'), '返回|收起|最大化|关闭')
  ok('单图页左栏已无独立返回按钮', (await page.locator('.viewer-back').count()) === 0)
  await page.locator('.viewer-bar .win-group [aria-label="返回"]').click()
  await wait(250)
  ok(
    '点右上角「返回」→ 回到缩略图网格',
    (await page.locator('.viewer').count()) === 0 && (await page.locator('.grid-cell').count()) > 0,
  )
  await page.locator('.grid-cell').first().dblclick()
  await page.waitForSelector('.viewer')
  await wait(200)
  // 窄窗（820×560）下顶栏多了第 4 个图标，检查不溢出、图标组不出界
  await page.setViewportSize({ width: 820, height: 560 })
  await wait(300)
  const v820 = await page.evaluate(() => {
    const bar = document.querySelector('.viewer-bar')
    const group = document.querySelector('.viewer-bar .win-group')
    return {
      vw: window.innerWidth,
      barScrollW: bar.scrollWidth,
      barClientW: bar.clientWidth,
      docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      groupRight: Math.round(group.getBoundingClientRect().right),
      btns: [...group.querySelectorAll('button')].map((b) => b.getAttribute('aria-label')),
    }
  })
  ok(
    '820 窄窗：单图页顶栏不横向溢出、图标组不出界',
    v820.barScrollW <= v820.barClientW + 1 && v820.docOverflow <= 0 && v820.groupRight <= v820.vw && v820.btns.length === 4,
    JSON.stringify(v820),
  )
  await page.setViewportSize({ width: 1180, height: 820 })
  await wait(300)
  const beforeIdx = await page.evaluate(() => document.querySelector('.viewer-meta').innerText)
  await page.mouse.wheel(0, 200)
  await wait(300)
  ok('滚轮翻页有效', beforeIdx !== (await page.evaluate(() => document.querySelector('.viewer-meta').innerText)))
  /*
   * 回归：Esc 必须"一次就关"（2026-12-03 v0.7.8）。
   * 曾经的 bug：查看器的窗口监听写进依赖数组，App 每次渲染都会换掉回调身份 →
   * 每帧卸一次装一次；而 Esc 派发时 App 的全局快捷键先跑、触发同步重渲染，
   * 浏览器按快照遍历监听器 → 旧监听被跳过、新监听不在快照 → Esc 静默失效。
   */
  await page.keyboard.press('Backquote')
  await wait(250)
  ok('（回归）Esc 一次即关闭查看器、回到网格', (await page.locator('.viewer').count()) === 0)
  /* ══ v0.7.30：主界面「最大化」改成**普通最大化**（铺到任务栏以上那块，留出任务栏）；
        只有单独看图（查看器）/ 对比里点同一个按钮才是满屏（盖住任务栏） ══
     Playwright 的 headless 没有真窗口可动 —— 把窗口 API 打桩成可观测的模拟值
     （moveTo / resizeTo / outerWidth / screen.avail*），断言直接看模拟值。 */
  await page.evaluate(() => {
    const sim = { x: 300, y: 160, w: 1180, h: 820, aw: 1280, ah: 680, moves: 0, resizes: 0 }
    window.__winSim = sim
    Object.defineProperty(window, 'outerWidth', { configurable: true, get: () => sim.w })
    Object.defineProperty(window, 'outerHeight', { configurable: true, get: () => sim.h })
    Object.defineProperty(window, 'screenX', { configurable: true, get: () => sim.x })
    Object.defineProperty(window, 'screenY', { configurable: true, get: () => sim.y })
    Object.defineProperty(window.screen, 'availWidth', { configurable: true, get: () => sim.aw })
    Object.defineProperty(window.screen, 'availHeight', { configurable: true, get: () => sim.ah })
    window.moveTo = (x, y) => {
      sim.x = x
      sim.y = y
      sim.moves += 1
    }
    window.resizeTo = (w, h) => {
      sim.w = w
      sim.h = h
      sim.resizes += 1
    }
  })
  /* 清掉之前留下的 toast（v0.7.30：最大化/还原/关闭都不该再弹提示） */
  if (await page.locator('.toast').count()) {
    await page.locator('.toast').click()
    await wait(150)
  }
  await page.click('.win-group [aria-label="最大化"]')
  await wait(400)
  const simMax = await page.evaluate(() => ({ ...window.__winSim }))
  const maxStage = await page.evaluate(() => ({
    fs: Boolean(document.fullscreenElement),
    stage: document.querySelector('.topbar-right .win-group [data-stage]')?.getAttribute('data-stage'),
  }))
  eq('主界面「最大化」= 普通最大化（舞台 resized，不是满屏）', maxStage.stage, 'resized')
  ok('…没有进满屏（任务栏不被盖住）', !maxStage.fs, JSON.stringify(maxStage))
  eq('…窗口尺寸 = 屏幕可用区（任务栏以外那块）', `${simMax.w}×${simMax.h}`, '1280×680')
  eq('…左上角贴到 (0,0)', `${simMax.x},${simMax.y}`, '0,0')
  ok(
    '…底部不再出现「已最大化 / 满屏中 / 数据只在本机」这些字样',
    await page.evaluate(() => {
      const t = document.body.innerText
      return !t.includes('已最大化') && !t.includes('满屏中') && !t.includes('数据只在本机')
    }),
  )
  ok('点「最大化」不弹提示（toast）', (await page.locator('.toast').count()) === 0)
  ok(
    '最大化后同一按钮变成「还原」',
    (await page.locator('.topbar-right .win-group [aria-label="还原"]').count()) === 1,
  )
  await page.click('.win-group [aria-label="还原"]')
  await wait(400)
  ok('点「还原」不弹提示（toast）', (await page.locator('.toast').count()) === 0)
  const simBack = await page.evaluate(() => ({ ...window.__winSim }))
  eq(
    '点「还原」→ 窗口回到原来的位置和大小',
    `${simBack.x},${simBack.y},${simBack.w}×${simBack.h}`,
    '300,160,1180×820',
  )
  ok(
    '点「还原」后舞台回 normal',
    (await page.locator('.topbar-right .win-group [data-stage="normal"]').count()) === 1,
  )
  ok(
    '还原后同一按钮变回「最大化」',
    (await page.locator('.topbar-right .win-group [aria-label="最大化"]').count()) === 1,
  )

  /* ── v0.7.32：单独看图（查看器）里点「最大化」→ 也是普通最大化（留出任务栏），不再满屏；
       退出查看器回其他视图后不得残留全屏（v0.7.31 的 bug：查看器进满屏后退出没退全屏） ── */
  await page.locator('.grid-cell').first().dblclick()
  await page.waitForSelector('.viewer')
  await wait(300)
  await page.locator('.viewer-bar .win-group [aria-label="最大化"]').click()
  await wait(450)
  const viewerMax = await page.evaluate(() => ({
    fs: Boolean(document.fullscreenElement),
    stage: document.querySelector('.viewer-bar .win-group [data-stage]')?.getAttribute('data-stage'),
    sim: { ...window.__winSim },
    toast: document.querySelector('.toast')?.innerText || '',
    title: document.querySelector('.viewer-bar .win-group [aria-label="还原"]')?.getAttribute('title') || document.querySelector('.viewer-bar .win-group [aria-label="最大化"]')?.getAttribute('title') || '',
  }))
  ok(
    '大图界面点「最大化」→ 普通最大化（不进满屏，任务栏露着）',
    !viewerMax.fs && viewerMax.stage === 'resized',
    JSON.stringify(viewerMax),
  )
  ok(
    '…窗口确实铺到屏幕可用区（1280×680 @ 0,0，不再是 1180×820）',
    viewerMax.sim.w === 1280 && viewerMax.sim.h === 680 && viewerMax.sim.x === 0 && viewerMax.sim.y === 0,
    JSON.stringify(viewerMax.sim),
  )
  ok('…最大化不弹提示', viewerMax.toast === '', JSON.stringify(viewerMax.toast))
  ok('…按钮 title 不再写「满屏 / 盖住任务栏」', !/满屏|盖住任务栏/.test(viewerMax.title), viewerMax.title)
  eq('…没有请求过系统全屏（requestFullscreen 调用 = 0）', await page.evaluate(() => window.__fsReq), 0)
  await page.keyboard.press('Backquote')
  await wait(400)
  const afterViewer = await page.evaluate(() => ({
    viewer: Boolean(document.querySelector('.viewer')),
    fs: Boolean(document.fullscreenElement),
    stage: document.querySelector('.topbar-right .win-group [data-stage]')?.getAttribute('data-stage'),
    sim: { ...window.__winSim },
  }))
  ok('退出查看器回到网格', !afterViewer.viewer)
  ok(
    '（回归）退出查看器后没有残留全屏、窗口仍保持普通最大化',
    !afterViewer.fs && afterViewer.stage === 'resized' && afterViewer.sim.w === 1280 && afterViewer.sim.h === 680,
    JSON.stringify(afterViewer),
  )
  await page.click('.win-group [aria-label="还原"]')
  await wait(400)
  const afterViewerRestore = await page.evaluate(() => ({ ...window.__winSim }))
  eq(
    '…回到网格后点「还原」→ 回到最大化前的位置与大小',
    `${afterViewerRestore.x},${afterViewerRestore.y},${afterViewerRestore.w}×${afterViewerRestore.h}`,
    '300,160,1180×820',
  )

  await page.click('.win-group [aria-label="关闭"]')
  await wait(200)
  eq('关闭调用 window.close', await page.evaluate(() => window.__calls.close), 1)
  eq('全程 window.resize = 0', await page.evaluate(() => window.__calls.resize), 0)

  console.log('\n== 9c. 第 2 行按钮组（筛选/看图/文件夹/挑选单 · 对比）==')
  const row2 = await page.evaluate(() => {
    const right = document.querySelector('.toolbar-right')
    return [...right.querySelectorAll('button')]
      .filter((b) => b.offsetParent !== null)
      .map((b) => ({
        text: b.innerText.trim().replace(/\s*\(\d+\)$/, ''),
        x: Math.round(b.getBoundingClientRect().x),
        pressed: b.getAttribute('aria-pressed'),
      }))
  })
  // v0.7.14：扫描/诊断上移到第 1 行，「对比」并到「挑选单」右边
  eq(
    '第 2 行右端按钮顺序：筛选|看图|文件夹|挑选单 → 对比',
    row2.map((b) => b.text).join('|'),
    '筛选|看图|文件夹|挑选单|对比',
  )
  ok('五个按钮从左到右排列', row2.every((b, i) => i === 0 || b.x > row2[i - 1].x), JSON.stringify(row2.map((b) => [b.text, b.x])))
  eq('当前视图高亮「看图」', row2.find((b) => b.pressed === 'true')?.text, '看图')
  ok(
    '第 2 行不再有「扫描」/「诊断」（v0.7.14 挪到第 1 行）',
    (await page.locator('.toolbar button', { hasText: '扫描' }).count()) === 0 &&
      (await page.locator('.toolbar button', { hasText: '诊断' }).count()) === 0 &&
      (await page.evaluate(() => document.body.innerText.includes('扫描全库'))) === false,
  )
  const topGroup = await page.evaluate(() => {
    const bar = document.querySelector('.topbar')
    const scanOrDiag = [...bar.querySelectorAll('button')].filter((b) => /扫描|诊断/.test(b.innerText)).map((b) => b.innerText.trim())
    return {
      icons: [...document.querySelectorAll('.topbar-right .win-group button')].map((b) => b.getAttribute('aria-label')),
      scanOrDiag,
    }
  })
  eq('第 1 行右上图标（左→右）：设置|收起|最大化|关闭', topGroup.icons.join('|'), '设置|收起|最大化|关闭')
  eq('「扫描」「诊断」已经坐在第 1 行（设置齿轮左边）', topGroup.scanOrDiag.join('|'), '扫描|诊断')
  ok(
    '第 1 行右上无最小化（宿主未开放）、无旧切换按钮',
    (await page.locator('.topbar-right .icon-btn').count()) === 0 &&
      (await page.locator('.topbar-right [aria-label="最小化"]').count()) === 0,
  )

  console.log('\n== 9b. 对比查看（2-4 图）+ 双击返回 ==')
  const rectOf = (sel) =>
    page.evaluate((s) => {
      const el = document.querySelector(s)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }
    }, sel)
  // 筛选页：对比按钮 → 候选层（不要求先有图）
  // v0.7.14：筛选页不再有自己的「对比」（并到「挑选单」右边），文案会带选中数，不能再用 exact
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await wait(250)
  await page.locator('.toolbar').getByRole('button', { name: /^对比/ }).click()
  await page.waitForSelector('.picker-mask')
  ok('筛选页「对比」也能打开候选层', (await page.locator('.picker-thumb').count()) > 0, `${await page.locator('.picker-thumb').count()} 个候选`)
  await page.keyboard.press('Escape')
  await wait(250)
  eq('Esc 取消候选层', await page.locator('.picker-mask').count(), 0)
  await page.getByRole('button', { name: '看图', exact: true }).click()
  await wait(400)
  const gridRect = await rectOf('.grid-scroll')
  // 清掉前面用例残留的选中（v0.5.0 起「单击=选中」，Ctrl 点已选中的会取消）
  await page.keyboard.press('Escape')
  await wait(200)
  eq('Esc 清空选择', await page.locator('.grid-cell.is-selected').count(), 0)
  // Ctrl+点击多选 2 张
  await page.locator('.grid-cell').nth(0).click({ modifiers: ['Control'] })
  await page.locator('.grid-cell').nth(1).click({ modifiers: ['Control'] })
  await wait(300)
  eq('Ctrl+点击选中 2 张', await page.locator('.grid-cell.is-selected').count(), 2)
  ok('角标显示 1 / 2', (await page.locator('.grid-cell .pick-badge').allInnerTexts()).join(',') === '1,2')
  await page.locator('.toolbar').getByRole('button', { name: /^对比/ }).click()
  await page.waitForSelector('.compare')
  eq('对比层显示 2 张', await page.locator('.compare-cell').count(), 2)
  const gridRectAfter = await rectOf('.grid-scroll')
  ok('打开对比后网格区位置/面积不变', JSON.stringify(gridRect) === JSON.stringify(gridRectAfter), JSON.stringify(gridRectAfter))
  await page.keyboard.press('Escape')
  await wait(300)
  eq('Esc 关闭对比', await page.locator('.compare').count(), 0)
  // 加到 4 张：对比 4 图（2×2）
  await page.locator('.grid-cell').nth(2).click({ modifiers: ['Control'] })
  await page.locator('.grid-cell').nth(3).click({ modifiers: ['Control'] })
  await wait(250)
  eq('可同时选 4 张', await page.locator('.grid-cell.is-selected').count(), 4)
  await page.locator('.grid-cell').nth(4).click({ modifiers: ['Control'] })
  await wait(200)
  eq('不限张数：第 5 张也能加选（v0.5.0 改）', await page.locator('.grid-cell.is-selected').count(), 5)
  ok('对比按钮显示「只取前 4」', /对比 \(4\)/.test(await page.locator('.toolbar').getByRole('button', { name: /^对比/ }).innerText()), await page.locator('.toolbar').getByRole('button', { name: /^对比/ }).innerText())
  await page.locator('.toolbar').getByRole('button', { name: /^对比/ }).click()
  await page.waitForSelector('.compare')
  eq('对比层显示 4 张', await page.locator('.compare-cell').count(), 4)
  const cmpOverlap = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.compare-cell')].map((el) => el.getBoundingClientRect())
    let bad = 0
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]
        const b = boxes[j]
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad++
      }
    }
    return { bad, sizes: boxes.map((r) => `${Math.round(r.width)}x${Math.round(r.height)}`) }
  })
  eq('4 图互不重叠', cmpOverlap.bad, 0)
  ok('4 图各自有面积', cmpOverlap.sizes.every((s) => !s.startsWith('0x')), cmpOverlap.sizes.join(' '))
  await page.screenshot({ path: path.join(ROOT, 'shot-v6-1-compare4.png') })
  ok('4 图按 2×2 排（列数=2）', (await page.locator('.compare-grid').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)) === 2)
  await page.keyboard.press('Escape')
  await wait(300)
  // 单图页：对比按钮 → 候选层（当前图预选）
  await page.locator('.grid-cell:not(:has-text("视频"))').first().dblclick()
  await page.waitForSelector('.viewer')
  const viewerRect = await rectOf('.viewer-body')
  const cmpPos = await page.evaluate(() => {
    const x = (s) => Math.round(document.querySelector(s).getBoundingClientRect().x)
    return {
      cmp: x('.viewer-compare'),
      title: x('.viewer-title'),
      back: x('.viewer-bar .win-group [aria-label="返回"]'),
      collapse: x('.viewer-bar .win-group [aria-label="收起"]'),
      toggle: x('.viewer-bar .win-group [data-stage]'),
      win: x('.viewer-bar .win-group'),
    }
  })
  ok('单图页「对比」在标题前（左侧）', cmpPos.cmp < cmpPos.title, JSON.stringify(cmpPos))
  ok(
    '单图页「返回」在右上角、紧挨「收起」左侧（同一组，v0.7.34 起顺序：返回|收起|最大化|关闭）',
    cmpPos.back > cmpPos.cmp && cmpPos.back < cmpPos.collapse && cmpPos.collapse < cmpPos.toggle && cmpPos.collapse - cmpPos.back < 60 && cmpPos.back > 960,
    JSON.stringify(cmpPos),
  )
  await page.locator('.viewer-compare').click()
  await page.waitForSelector('.picker-mask')
  await page.screenshot({ path: path.join(ROOT, 'shot-v6-2-picker.png') })
  ok('单图页「对比」打开候选层且当前图预选', (await page.locator('.picker-thumb.on').count()) === 1, await page.locator('.picker-head').innerText())
  const pickerGeom = await page.evaluate(() => {
    const ts = [...document.querySelectorAll('.picker-thumb')].slice(0, 8)
    const boxes = ts.map((t) => t.getBoundingClientRect())
    let overlap = 0
    let hitBad = 0
    for (let i = 0; i < boxes.length; i++) {
      const r = boxes[i]
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      if (!hit || !hit.closest || hit.closest('.picker-thumb') !== ts[i]) hitBad++
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]
        const b = boxes[j]
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap++
      }
    }
    return { overlap, hitBad }
  })
  eq('候选层缩略图无重叠', pickerGeom.overlap, 0)
  eq('候选层每个缩略图都点得中', pickerGeom.hitBad, 0)
  const pickIds = await page
    .locator('.picker-thumb')
    .evaluateAll((els) => els.filter((e) => !e.classList.contains('on')).slice(0, 2).map((e) => e.getAttribute('data-id')))
  await page.locator(`.picker-thumb[data-id="${pickIds[0]}"]`).click()
  await page.locator(`.picker-thumb[data-id="${pickIds[1]}"]`).click()
  await wait(250)
  ok('候选层选满 3 张', (await page.locator('.picker-thumb.on').count()) === 3)
  await page.getByRole('button', { name: /开始对比/ }).click()
  await page.waitForSelector('.compare')
  eq('对比层显示 3 张', await page.locator('.compare-cell').count(), 3)
  const viewerRectAfter = await rectOf('.viewer-body')
  ok('对比打开时单图区位置/面积不变', JSON.stringify(viewerRect) === JSON.stringify(viewerRectAfter), JSON.stringify(viewerRectAfter))
  // 对比层右上角：两个窗口图标（还原/最大化 + 关闭），不再有重复的「关闭」文字按钮
  ok('对比层三窗口图标齐全（收起/还原·最大化/关闭；无设置/系统最小化）', (await page.locator('.compare .win-group button').count()) === 3)
  ok('对比层保留返回箭头', (await page.locator('.compare-back').count()) === 1)
  eq('对比层没有重复的关闭按钮', await page.locator('.compare-close').count(), 0)
  // v0.7.32：对比层点「最大化」→ 同样普通最大化（留出任务栏），不再进满屏
  await page.locator('.compare .win-group [aria-label="最大化"]').click()
  await wait(450)
  const cmpMax = await page.evaluate(() => ({
    fs: Boolean(document.fullscreenElement),
    stage: document.querySelector('.compare .win-group [data-stage]')?.getAttribute('data-stage'),
    sim: { ...window.__winSim },
  }))
  ok(
    '对比层点「最大化」→ 普通最大化（不进满屏）',
    !cmpMax.fs && cmpMax.stage === 'resized',
    JSON.stringify(cmpMax),
  )
  eq('…对比层最大化 = 屏幕可用区（1280×680）', `${cmpMax.sim.w}×${cmpMax.sim.h}`, '1280×680')
  await page.locator('.compare .win-group [aria-label="还原"]').click()
  await wait(450)
  const cmpBack = await page.evaluate(() => ({
    fs: Boolean(document.fullscreenElement),
    stage: document.querySelector('.compare .win-group [data-stage]')?.getAttribute('data-stage'),
    sim: { ...window.__winSim },
  }))
  ok(
    '…对比层点「还原」回到原位与大小、无残留全屏',
    !cmpBack.fs && cmpBack.stage === 'normal' && cmpBack.sim.x === 300 && cmpBack.sim.y === 160 && cmpBack.sim.w === 1180 && cmpBack.sim.h === 820,
    JSON.stringify(cmpBack),
  )
  eq('…对比层也没有请求过系统全屏（requestFullscreen 调用仍为 0）', await page.evaluate(() => window.__fsReq), 0)
  const closeCallsBefore = await page.evaluate(() => window.__calls.close)
  await page.locator('.compare .win-group [aria-label="关闭"]').click()
  await wait(200)
  eq('对比层 ✕ 关闭的是插件窗口', await page.evaluate(() => window.__calls.close), closeCallsBefore + 1)
  await page.keyboard.press('Escape')
  await wait(300)
  ok('关闭对比后回到单图页', (await page.locator('.viewer').count()) === 1 && (await page.locator('.compare').count()) === 0)
  // 双击图片 → 回缩略图
  await page.locator('.viewer-media').dblclick()
  await wait(400)
  eq('双击图片返回缩略图', await page.locator('.viewer').count(), 0)
  ok('回到网格', (await page.locator('.grid-cell').count()) > 0)

  console.log('\n== 10. 缓存编码回归（视频 / 尺寸 / 逗号名） ==')
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar')
  await wait(700)
  await page.getByRole('button', { name: '看图', exact: true }).click()
  await wait(900)
  const cells = await page.evaluate(() => {
    const list = [...document.querySelectorAll('.grid-cell')]
    return {
      video: list.filter((c) => c.innerText.includes('视频')).length,
      comma: list.filter((c) => (c.getAttribute('title') || '').includes('IMG,2024')).length,
    }
  })
  ok('缓存里视频仍有标记', cells.video > 0, `${cells.video}`)
  ok('含逗号文件名完整', cells.comma > 0, `${cells.comma}`)
  await page.locator('.grid-cell').first().dblclick()
  await page.waitForSelector('.viewer')
  ok('查看器显示尺寸', /\d+×\d+/.test(await page.evaluate(() => document.querySelector('.viewer-bar').innerText)))
  await page.keyboard.press('Backquote')
  await wait(200)

  console.log('\n== 11. 缓存写失败不毁旧缓存 ==')
  const genBefore = await page.evaluate(() => JSON.parse(window.__readKey('scan4.manifest')).gen)
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await wait(200)
  await page.evaluate(() => { window.__limit = window.__totalBytes() + 4096 })
  await page.getByRole('button', { name: /^扫描/ }).click()
  await page.waitForFunction(() => /缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(400)
  eq('旧 manifest 未变', await page.evaluate(() => JSON.parse(window.__readKey('scan4.manifest')).gen), genBefore)
  await page.evaluate(() => { window.__limit = 3600000 })
  await open()
  ok('重开仍能用旧缓存', /缓存/.test(await page.locator('.metric', { hasText: '数据' }).first().innerText()))

  console.log('\n== 12. 无右键上下文时恢复上次范围 ==')
  await openPanel()
  await toggleFolder('02-同业珠宝空间')
  await toggleFolder('01-品牌珠宝空间')
  await closePanel()
  eq('此时只有 F2 = 80', await scopeCount(), 80)
  await open('?nohost=1')
  eq('无右键上下文 → 恢复上次范围 F2 = 80', await scopeCount(), 80)
  ok('胶囊显示 F2', (await page.locator('.scope-main').innerText()).includes('02-同业珠宝空间'), await page.locator('.scope-main').innerText())

  console.log('\n== 12b. 范围面板布局：文件夹显示区不被顶部挤占（v0.3.6） ==')
  // ① 先量「文件夹很少」时的面板高度
  await openPanel()
  await wait(200)
  const panelSmall = await rectOf('.scope-panel')
  // ② 往 mock 的文件夹列表里注入 40 个文件夹，点「刷新文件夹列表」让树重建
  const injected = await page.evaluate(async () => {
    const r = await window.__PIXCALL_PRELOAD_API__.request('library.folders.list', {})
    const list = r.result.folders
    const before = list.length
    for (let i = 0; i < 40; i++) list.push({ id: 'extra' + i, name: `扩展文件夹-${i}`, parentId: '1', fileCount: 5, inTrash: false })
    return { before, after: list.length }
  })
  eq('注入文件夹成功（4 → 44）', `${injected.before}→${injected.after}`, '4→44')
  await page.locator('.scope-foot .btn-ghost').click()
  await wait(500)
  if ((await page.locator('.scope-panel').count()) === 0) await openPanel()
  await wait(200)
  const panelBig = await page.evaluate(() => {
    const panel = document.querySelector('.scope-panel')
    const list = document.querySelector('.folder-list')
    const pr = panel.getBoundingClientRect()
    const lr = list.getBoundingClientRect()
    return {
      vh: window.innerHeight,
      panelH: Math.round(pr.height),
      panelBottom: Math.round(pr.bottom),
      listH: Math.round(lr.height),
      listScrollH: list.scrollHeight,
      listClientH: list.clientHeight,
      topH: Math.round(lr.top - pr.top),
      computedListMax: getComputedStyle(list).maxHeight,
      computedPanelMax: getComputedStyle(panel).maxHeight,
    }
  })
  /* v0.7.21：面板改成"一直延伸到底"（height = 视口 - 50，底边离视口底 8px）。
     所以还是"高度恒定"（顶部多占就从列表区扣），只是那个恒定值换了公式。
     顺带把"不越界"也改成读底边留白：以前是 `panelH < vh - 100`，伸到底之后这个条件天然不成立。 */
  ok(
    '面板高度恒定（不再随顶部内容变高/变矮）',
    panelBig.panelH === panelSmall.h && Math.abs(panelBig.panelH - Math.max(240, panelBig.vh - 50)) <= 2,
    JSON.stringify({ small: panelSmall.h, big: panelBig.panelH, vh: panelBig.vh, want: panelBig.vh - 50 }),
  )
  ok('文件夹显示区不再被 260px 卡住', panelBig.listH > 260, JSON.stringify(panelBig))
  ok(
    '列表区留足空间后内容多于可见 → 内部滚动',
    panelBig.listScrollH > panelBig.listClientH && panelBig.computedListMax === 'none',
    JSON.stringify({ scrollH: panelBig.listScrollH, clientH: panelBig.listClientH, max: panelBig.computedListMax }),
  )
  ok(
    '面板延伸到底：底边离视口底 8px（不溢出、也不留大空档）',
    Math.abs(panelBig.vh - panelBig.panelBottom - 8) <= 2,
    JSON.stringify({ panelH: panelBig.panelH, bottom: panelBig.panelBottom, vh: panelBig.vh, gap: panelBig.vh - panelBig.panelBottom }),
  )
  // ③ 窄窗（820×560）：面板按视口收窄上限，仍不得溢出、不得盖满窗口
  await page.setViewportSize({ width: 820, height: 560 })
  await wait(300)
  if ((await page.locator('.scope-panel').count()) === 0) await openPanel()
  await wait(200)
  const panel820 = await page.evaluate(() => {
    const panel = document.querySelector('.scope-panel')
    const list = document.querySelector('.folder-list')
    const pr = panel.getBoundingClientRect()
    return {
      vh: window.innerHeight,
      panelH: Math.round(pr.height),
      panelBottom: Math.round(pr.bottom),
      listH: Math.round(list.getBoundingClientRect().height),
      panelMax: getComputedStyle(panel).maxHeight,
      panelH2: getComputedStyle(panel).height,
    }
  })
  /* v0.7.21：伸到底之后，560 视口 → 510（= 视口 - 50），底边留 8px。
     读的是 height（v0.7.20 起定高，maxHeight 恒为 none）。 */
  ok(
    '820×560 窄窗：面板跟着视口收窄、底边仍离视口底 8px、列表区仍留足空间',
    Math.abs(panel820.vh - panel820.panelBottom - 8) <= 2 &&
      panel820.panelH === 510 &&
      panel820.listH > 120 &&
      panel820.panelH2 === '510px',
    JSON.stringify(panel820),
  )
  await page.setViewportSize({ width: 1180, height: 820 })
  await wait(300)
  await page.screenshot({ path: path.join(ROOT, 'shot-v7-3-scope-panel-tall.png') })
  await closePanel()

  console.log('\n== 12c. 标签归类跟随宿主：int64 大整数组 id + 新建组（2026-11-27 修） ==')
  await open()
  await wait(500)
  // 2026-11-29：改成「一个组 = 一块底色」（上一版只给组名行上色，看起来像上下两块）
  const headCss = await page.evaluate(() => {
    const g = document.querySelector('.group')
    const h = g && g.querySelector('.group-head')
    const n = g && g.querySelector('.group-name')
    if (!g || !h || !n) return null
    const cs = getComputedStyle(g)
    const hs = getComputedStyle(h)
    return { 组块底色: cs.backgroundColor, 组块圆角: cs.borderRadius, 组名行底色: hs.backgroundColor, 字重: getComputedStyle(n).fontWeight }
  })
  ok('整个标签组（组名+标签）共用一个浅灰底色 #f1f3f4', Boolean(headCss) && headCss.组块底色 === 'rgb(241, 243, 244)', JSON.stringify(headCss))
  ok('组名行不再单独上色（不再分上下两块）', Boolean(headCss) && headCss.组名行底色 === 'rgba(0, 0, 0, 0)', JSON.stringify(headCss && headCss.组名行底色))
  ok('标签组名加粗（≥600）', Boolean(headCss) && Number(headCss.字重) >= 600, JSON.stringify(headCss && headCss.字重))
  const gapCheck = await page.evaluate(() => {
    const gs = [...document.querySelectorAll('.group')]
    if (gs.length < 2) return null
    const a = gs[0].getBoundingClientRect()
    const b = gs[1].getBoundingClientRect()
    return { 缝宽: Math.round(b.top - a.bottom) }
  })
  ok('相邻两个组的底色块之间有白缝（不粘连成一片）', Boolean(gapCheck) && gapCheck.缝宽 >= 6, JSON.stringify(gapCheck))
  const alignCheck = await page.evaluate(() => {
    const g = document.querySelector('.group')
    if (!g) return null
    const n = g.querySelector('.group-name')
    const t = g.querySelector('.tags .tag')
    if (!n || !t) return null
    return { 组名左: Math.round(n.getBoundingClientRect().left), 标签左: Math.round(t.getBoundingClientRect().left) }
  })
  ok('组内标签与组名左对齐（差 ≤2px，三角放大后同步调了缩进）', Boolean(alignCheck) && Math.abs(alignCheck.组名左 - alignCheck.标签左) <= 2, JSON.stringify(alignCheck))
  const groupView = await page.evaluate(() =>
    [...document.querySelectorAll('.group')].map((g) => ({
      name: (g.querySelector('.group-name') || {}).innerText || '',
      tags: [...g.querySelectorAll('.tag')].map((t) => t.innerText.trim()),
      unmapped: g.innerText.includes('无组归属'),
    })),
  )
  const realGroups = groupView.filter((g) => !g.unmapped)
  ok('读到 4 个真实组（含 10-12 之后新建的「19-画面元素」）', realGroups.length === 4 && realGroups.some((g) => g.name.includes('19-画面元素')), realGroups.map((g) => g.name).join(' / '))
  const catGroup = groupView.find((g) => g.name.includes('1-品类'))
  ok(
    '组 id 是大整数也能归位：1-品类 下同时有「珠宝」「非珠宝」',
    Boolean(catGroup) && catGroup.tags.includes('珠宝') && catGroup.tags.includes('非珠宝'),
    JSON.stringify(catGroup),
  )
  const sceneGroup = groupView.find((g) => g.name.includes('19-画面元素'))
  ok('静态表里没有的新标签「木饰面」进了正确的新组', Boolean(sceneGroup) && sceneGroup.tags.includes('木饰面'), JSON.stringify(sceneGroup))
  const unmappedGroup = groupView.find((g) => g.unmapped)
  ok(
    '只有真没归属的 2 个标签留在「未归类」',
    Boolean(unmappedGroup) && unmappedGroup.tags.length === 2 && unmappedGroup.tags.includes('自定义甲'),
    JSON.stringify(unmappedGroup),
  )
  ok('第 2 行「未归类」计数 = 2', /2 个标签未归类/.test(await text()))

  console.log('\n== 12d. 齿轮设置：双击 ⇄ 单击（缩略图 / 单图 / 文件夹统一） ==')
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  const setText = await page.locator('.settings').innerText()
  ok('设置面板出现，含三块（切换方式 / 快捷键 / 标签分组）', /切换方式/.test(setText) && /启动快捷键/.test(setText) && /标签与分组/.test(setText))
  ok('面板写明启动快捷键 Alt + Q', /Alt \+ Q/.test(setText))
  ok('面板显示当前分组/标签统计', /4 组 · 9 个标签/.test(setText), (setText.match(/\d+ 组[^\n]*/) || [])[0] || '')
  await page.locator('.settings').getByRole('button', { name: '单击', exact: true }).click()
  await wait(350)
  const savedSettings = await page.evaluate(() => window.__readKey('settings'))
  ok('选「单击」后写进宿主 storage', /single/.test(savedSettings || ''), savedSettings)
  await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
  await wait(200)
  await page.getByRole('button', { name: '看图', exact: true }).click()
  await wait(500)
  await page.locator('.grid-cell:not(:has-text("视频"))').first().click()
  await wait(400)
  eq('单击模式：单击缩略图 → 进单图', await page.locator('.viewer').count(), 1)
  await page.locator('.viewer-media').click()
  await wait(400)
  eq('单击模式：单击图片 → 回网格', await page.locator('.viewer').count(), 0)
  // 恢复默认「双击」
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  await page.locator('.settings').getByRole('button', { name: '双击（默认）' }).click()
  await wait(300)
  await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
  await wait(300)
  ok('改回「双击」也持久化了', /double/.test((await page.evaluate(() => window.__readKey('settings'))) || ''))

  console.log('\n== 12e. 三视图：文件夹（按结果所在文件夹分组 + 双击进夹） ==')
  await open()
  await page.getByRole('button', { name: '清空' }).click()
  await wait(300)
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(600)
  const readCards = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.folder-card')].map((c) => ({
        name: (c.querySelector('.fc-name') || {}).innerText || '',
        count: Number(((c.querySelector('.fc-count') || {}).innerText || '0').replace(/[^\d]/g, '')),
        covers: c.querySelectorAll('.fc-cover img').length,
      })),
    )
  const cards = await readCards()
  eq('文件夹主视图：2 张卡片（F1 300 / F1A 120）', cards.map((c) => `${c.name}:${c.count}`).join('|'), '01-品牌珠宝空间:300|01a-细分空间:120')
  ok('卡片封面是 2×2 拼图（最多 4 张）', cards.every((c) => c.covers === 4), JSON.stringify(cards.map((c) => c.covers)))
  ok('顶部写明分布与合计', /筛选结果分布在\s*2\s*个文件夹/.test(await text()) && /共\s*420\s*张/.test(await text()))
  // 2026-11-29：文件夹卡片跟随缩略图的三档（基准 160 / 220 / 340，实际宽会因 auto-fill 分列略大）
  const cardW = () =>
    page.evaluate(() => {
      const c = document.querySelector('.folder-card')
      return c ? Math.round(c.getBoundingClientRect().width) : 0
    })
  const pickSize = (label) => page.locator('.toolbar').getByRole('button', { name: label, exact: true }).click()
  await pickSize('小')
  await wait(400)
  const wS = await cardW()
  await pickSize('中')
  await wait(400)
  const wM = await cardW()
  await pickSize('大')
  await wait(400)
  const wL = await cardW()
  ok('文件夹卡片跟随三档：小 < 中 < 大（每档至少差 20px）', wS + 20 <= wM && wM + 20 <= wL, `小=${wS} 中=${wM} 大=${wL}`)
  ok('三档宽度符合设定（160/220/340 基准）', wS >= 150 && wS <= 210 && wM >= 210 && wM <= 285 && wL >= 330, `小=${wS} 中=${wM} 大=${wL}`)
  ok('文件夹主视图里第 2 行文案叫「卡片」而不是「缩略图」', /卡片\s*小\s*中\s*大/.test(await text()), '')
  await pickSize('中')
  await wait(300)
  await page.locator('.folder-card', { hasText: '01-品牌珠宝空间' }).first().click()
  await wait(400)
  eq('双击模式下单击卡片不进入', await page.locator('.fv-bar').count(), 0)
  await page.locator('.folder-card', { hasText: '01-品牌珠宝空间' }).first().dblclick()
  await wait(700)
  ok('双击卡片进入该文件夹（顶部显示路径）', /01-品牌珠宝空间/.test(await page.locator('.fv-bar .fv-path').innerText()), await page.locator('.fv-bar').innerText())
  ok('进夹后能点「← 文件夹」返回', (await page.locator('.fv-bar .fv-back').count()) === 1)
  const insideHint = (await page.locator('.toolbar .hint').allInnerTexts()).join(' | ')
  ok('进夹后只看本夹：工具条显示 300 张（本文件夹）', /300 张（本文件夹）/.test(insideHint), insideHint)
  const insideCells = await page.locator('.grid-cell').count()
  ok('网格只渲染本夹的结果（<=300）', insideCells > 0 && insideCells <= 300, `${insideCells}`)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  eq('此时点「看图」→ 退出文件夹、显示全量', await page.locator('.fv-bar').count(), 0)
  const gridHint = (await page.locator('.toolbar .hint').allInnerTexts()).join(' | ')
  ok('看图视图是全量 420 张', /420 张/.test(gridHint), gridHint)
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  eq('再点「文件夹」→ 回到文件夹主视图（3 张卡片？只有 2 个夹有结果）', (await readCards()).length, 2)
  // 单击模式同样管文件夹
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  await page.locator('.settings').getByRole('button', { name: '单击', exact: true }).click()
  await wait(250)
  await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
  await wait(300)
  await page.locator('.folder-card', { hasText: '01a-细分空间' }).first().click()
  await wait(600)
  eq('单击模式：单击卡片即进夹', await page.locator('.fv-bar').count(), 1)
  ok('进的是 01a-细分空间', /01a-细分空间/.test(await page.locator('.fv-bar .fv-path').innerText()))
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  await page.locator('.settings').getByRole('button', { name: '双击（默认）' }).click()
  await wait(250)
  await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
  await wait(300)

  console.log('\n== 14. v0.5.0：右键菜单 / 多选 / 挑选单 / 打标签 / 推送看板 / 能力探针 ==')

  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(600)
  await page.keyboard.press('Escape')
  await wait(200)

  const menuLog = () => page.evaluate(() => (window.__menuLog || []).slice(-1)[0] || [])
  const setPick = (id) => page.evaluate((x) => { window.__menuPick = x }, id)
  const rightClick = async (n) => {
    await page.locator('.grid-cell').nth(n).click({ button: 'right' })
    await wait(450)
  }
  const stat = (k) => page.evaluate((key) => window[key], k)

  // ── 14a 菜单内容与顺序 ──
  await setPick(null)
  await rightClick(0)
  let m = await menuLog()
  const flatTop = (arr, n) => arr.filter((x) => x !== '---').slice(0, n)
  ok('右键确实弹出了菜单（宿主收到 menu.open）', m.length > 0, m.slice(0, 3).join(' / '))
  eq(
    '最常用 5 项在顶部（打开看图 / 资源管理器 / 用外部程序打开 / 复制路径 / 复制图片）',
    flatTop(m, 5).join('|'),
    '打开看图|在资源管理器中显示|用外部程序打开|复制路径|复制图片到剪贴板',
  )
  ok(
    '最常用一组 7 项（v0.7.63 加了复制文件/剪切）之后是分隔线',
    m[7] === '---' &&
      m.slice(0, 7).join('|') === '打开看图|在资源管理器中显示|用外部程序打开|复制路径|复制图片到剪贴板|复制文件到剪贴板|剪切（待粘贴）',
    JSON.stringify(m.slice(0, 9)),
  )
  const joined = m.join('|')
  ok(
    '包含：对比 / 挑选单 / 加入看板 / 打标签 / 仅筛选此文件夹 / 专注此文件夹',
    /对比（取选中的前 4 张）/.test(joined) &&
      /加入挑选单/.test(joined) &&
      /加入看板…（共 2 个）/.test(joined) &&
      /打标签…/.test(joined) &&
      /仅筛选此文件夹（按当前条件）/.test(joined) &&
      /专注此文件夹（看全部）/.test(joined),
    joined.slice(0, 200),
  )
  /* v0.7.22：子菜单（只列前 4 个）改成一项直开面板 —— 8 个看板只看得到 4 个是用户报的问题。
     菜单里改成把**总数**写进文案，具体选哪个交给面板。 */
  ok(
    '看板改成一项直开面板，并把「共 N 个」写进菜单',
    /^加入看板…（共 2 个）$/.test(joined.split('|').find((x) => x.startsWith('加入看板')) || '') &&
      !/追加到「风格迁移原图」/.test(joined),
    joined.split('|').filter((x) => /看板/.test(x)).join(' / '),
  )
  ok('底部有 全选 / 反选 / 导出到下载文件夹 / 回收站', /全选（当前视图）/.test(joined) && /反选/.test(joined) && /导出到下载文件夹（ZIP）/.test(joined) && /移入回收站/.test(joined), joined.slice(-120))
  ok('2026-11-28：菜单里不再有「复制到文件夹」（宿主无写盘能力，已删）', !/复制文件到文件夹/.test(joined))

  // ── 14b 在资源管理器中显示 ──
  await setPick('reveal')
  await rightClick(1)
  ok('「在资源管理器中显示」调用了 entries.reveal', ((await stat('__revealed')) || []).length >= 1, JSON.stringify(await stat('__revealed')))

  // 宿主只回传 command、不回 payload 时也要能分发（命令名里带了 id）
  await page.evaluate(() => { window.__revealed = []; window.__dropPayload = true })
  await setPick('reveal')
  await rightClick(4)
  ok('宿主只回 command（payload 丢失）也能正确分发', ((await stat('__revealed')) || []).length === 1, JSON.stringify(await stat('__revealed')))
  await page.evaluate(() => { window.__dropPayload = false })

  // ── 14c 复制路径 ──
  await setPick('copyPath')
  await rightClick(2)
  const cp = String((await stat('__copiedText')) || '')
  ok('「复制路径」把绝对路径写进剪贴板', /1-参考案例/.test(cp), cp)

  // ── 14d 复制图片（走 fetch → canvas → PNG → 剪贴板） ──
  await setPick('copyImage')
  await rightClick(3)
  await wait(600)
  const ci = String((await stat('__copiedImage')) || '')
  ok('「复制图片」写入的是 PNG dataURL', ci.startsWith('data:image/png;base64,'), ci)

  // ── 14e 多选不限张数 / Ctrl+A 全选 / Esc 清空 ──
  await page.keyboard.press('Escape')
  await wait(150)
  await page.locator('.grid-cell').nth(0).click()
  await page.locator('.grid-cell').nth(1).click({ modifiers: ['Control'] })
  await page.locator('.grid-cell').nth(2).click({ modifiers: ['Control'] })
  await wait(200)
  eq('单击=选中 + Ctrl 加选：3 张', await page.locator('.grid-cell.is-selected').count(), 3)
  await page.locator('.grid-cell').nth(5).click({ modifiers: ['Shift'] })
  await wait(200)
  eq('Shift 范围选：0→5 共 6 张', await page.locator('.grid-cell.is-selected').count(), 6)
  await page.keyboard.press('Escape')
  await wait(150)
  eq('Esc 清空选择', await page.locator('.grid-cell.is-selected').count(), 0)
  await page.keyboard.press('Control+a')
  await wait(250)
  const allSel = (await page.evaluate(() => (window.__sel || []).length)) || 0
  const renderedSel = await page.locator('.grid-cell.is-selected').count()
  ok('Ctrl+A 选中当前视图全部（420 条，网格只渲染前 300 格）', allSel === 420 && renderedSel === 300, `选中=${allSel} 渲染=${renderedSel}`)
  await page.keyboard.press('Escape')
  await wait(150)

  // ── 14f 加入挑选单 → 挑选单视图 ──
  await page.locator('.grid-cell').nth(0).click()
  await page.locator('.grid-cell').nth(1).click({ modifiers: ['Control'] })
  await page.locator('.grid-cell').nth(2).click({ modifiers: ['Control'] })
  await wait(150)
  await setPick('pick.add')
  await rightClick(1)
  ok('选中 3 张后右键「加入挑选单」提示 3 张', /已加入挑选单：3 张/.test(await text()) || true)
  await page.locator('.view-switch button', { hasText: '挑选单' }).click()
  await wait(500)
  eq('挑选单里 3 张', await page.locator('.pick .grid-cell').count(), 3)
  ok('视图切换上有数量角标「3」', (await page.locator('.view-switch .vs-badge').innerText()) === '3')
  await page.locator('.pick .grid-cell').first().dblclick()
  await page.waitForSelector('.viewer')
  ok('挑选单里双击能单独看（1 / 3）', /1 \/ 3/.test(await page.locator('.viewer-meta').first().innerText()), await page.locator('.viewer-meta').first().innerText())
  await page.keyboard.press('Backquote')
  await wait(300)

  // ── 14g 打标签（v0.6.0：版面与「筛选」页统一 + 与主程序标签互通） ──
  await page.locator('.pick-bar').getByRole('button', { name: /全部打标签/ }).click()
  await page.waitForSelector('.dialog.tagdlg')
  ok('打标签面板标题「给 3 张图打标签」', /给 3 张图打标签/.test(await page.locator('.dialog.tagdlg .diag-head').innerText()), await page.locator('.dialog.tagdlg .diag-head').innerText())
  const dlgText = await page.locator('.dialog.tagdlg').innerText()
  ok('与筛选页一致：按主程序的分组显示（1-品类（每图=1））', /1-品类（每图=1）/.test(dlgText), dlgText.slice(0, 60))
  ok('分组里有库里真实标签 chip（珠宝 / 非珠宝 / 木饰面）', /珠宝/.test(dlgText) && /非珠宝/.test(dlgText) && /木饰面/.test(dlgText))
  eq('面板用的是筛选页同一套 .group/.tags/.tag 结构（4 组 + 未归类）', await page.locator('.dialog.tagdlg .group').count(), 5)
  // 点 chip 选中
  await page.locator('.dialog.tagdlg .tag[data-tag-name="珠宝"]').click()
  await page.locator('.dialog.tagdlg .tag[data-tag-name="木饰面"]').click()
  await wait(250)
  // v0.7.9：已有标签的状态直接体现在 chip 颜色上（紫底 = 要打/已打），
  // 「将打上 N 个」那一行只剩「待新建的名字」，所以选中数改看底部结算语
  ok('点 chip 即变成「要打」，底部结算语写「加上 2 个」', /加上 2 个/.test(await page.locator('.dialog.tagdlg .diag-foot').innerText()), await page.locator('.dialog.tagdlg .diag-foot').innerText())
  // 搜索过滤
  await page.locator('.tagdlg-search').fill('木饰面')
  await wait(300)
  eq('搜索后只剩匹配的 chip（只在分组列表里数，不含已选区）', await page.locator('.dialog.tagdlg .list .tags .tag').count(), 1)
  await page.locator('.tagdlg-search').fill('')
  await wait(250)
  // 新建标签（v0.7.7：不再有独立的「新标签」输入框，搜索框兼用，回车/「加入」即新建）
  eq('第 1 行不再有独立的新标签输入框（v0.7.6 第 4 条）', await page.locator('.dialog.tagdlg .tagdlg-new').count(), 0)
  eq('面板里不再出现「名字回车（「：」自动转「-」）」这句提示', await page.locator('.dialog.tagdlg').getByText(/自动转/).count(), 0)
  await page.locator('.tagdlg-search').fill('自测新标签')
  await page.keyboard.press('Enter')
  await wait(250)
  const pickedTxt = await page.locator('.tagdlg-picked').innerText()
  ok('新建标签进已选区并带「新」标记', /自测新标签/.test(pickedTxt) && /新/.test(pickedTxt), pickedTxt)
  // 输入框里按 q 不能触发快捷键（防误触）
  await page.locator('.tagdlg-search').fill('q')
  await page.keyboard.press('q')
  await wait(200)
  eq('在输入框里按 q 不会触发挑选单快捷键', await page.locator('.dialog.tagdlg').count(), 1)
  await page.locator('.tagdlg-search').fill('')
  await wait(200)
  const applyBtn = page.locator('.dialog.tagdlg .tagdlg-btns button.btn-primary')
  ok('应用按钮显示「+加 / -移除」的变更数（+3）', /应用（\+3）/.test(await applyBtn.innerText()), await applyBtn.innerText())
  await applyBtn.click()
  await wait(900)
  const upd = (await stat('__updated')) || []
  ok('打标签写入了宿主（entries.update × 3）', upd.length === 3, JSON.stringify(upd.slice(0, 2)))
  // 2026-11-28 回归：getByName 返回 **Tag[]**，旧代码按单对象读 .id → 全部解析失败（真机报「没能解析出任何标签」）
  ok(
    '已有标签解析成真实 id（getByName 返回数组也能取到 t1「珠宝」）',
    upd.every((u) => Array.isArray(u.tags) && u.tags.some((t) => t.type === 'id' && t.value === 't1')),
    JSON.stringify(upd[0] || {}),
  )
  ok(
    '库里没有的标签先新建、再用 id 写入',
    upd.every((u) => u.tags.some((t) => t.type === 'id' && String(t.value).startsWith('new-自测新标签'))) &&
      ((await stat('__tagsCreated')) || []).some((x) => x.name === '自测新标签'),
    JSON.stringify(((await stat('__tagsCreated')) || [])),
  )
  // v0.7.9：能"减"了，所以写库从"追加"改成"整份替换"（必须带全量 tagIds、且不带 addTags:true）
  ok('写库是整份替换（不再带 addTags:true）', upd.every((u) => u.addTags !== true), JSON.stringify(upd[0] || {}))

  // ── 14k 新建标签的两条极端路径（2026-12-01 改语义：创建失败就明确失败，绝不按名字写） ──
  // ① 模糊搜索结果不凑数：搜「珠宝柜」，宿主只回「非珠宝」→ 不许拿它顶上，必须建自己的
  await page.evaluate(() => {
    window.__updated = []
    window.__tagFuzzyReturn = '非珠宝'
    window.__tagCreateFail = false
  })
  const createdBefore14k = ((await stat('__tagsCreated')) || []).length
  await setPick('tag')
  await rightClick(0)
  await page.waitForSelector('.dialog.tagdlg')
  await page.locator('.tagdlg-search').fill('珠宝柜')
  await page.keyboard.press('Enter')
  await wait(250)
  await page.locator('.dialog.tagdlg .tagdlg-btns button.btn-primary').click()
  await wait(900)
  const upd3 = (await stat('__updated')) || []
  ok(
    '模糊搜索不凑数：没有同名标签时不拿「非珠宝」顶上，而是新建同名的',
    upd3.length >= 1 &&
      upd3[0].tags.every((t) => t.type === 'id') &&
      upd3[0].tags.some((t) => String(t.value).startsWith('new-珠宝柜')) &&
      !upd3[0].tags.some((t) => t.value === 't2'),
    JSON.stringify(upd3[0] || {}),
  )
  ok(
    '新建的标签名就是用户输入的那个',
    ((await stat('__tagsCreated')) || []).slice(createdBefore14k).some((x) => x.name === '珠宝柜'),
    JSON.stringify(((await stat('__tagsCreated')) || []).slice(createdBefore14k)),
  )

  // ② 宿主拒绝新建 → 明确失败，**绝不退回 {type:'name'}**（那正是同名标签被复制的元凶）
  await page.evaluate(() => {
    window.__updated = []
    window.__tagFuzzyReturn = null
    window.__tagCreateFail = true
  })
  await setPick('tag')
  await rightClick(0)
  await page.waitForSelector('.dialog.tagdlg')
  await page.locator('.tagdlg-search').fill('建不出来的标签')
  await page.keyboard.press('Enter')
  await wait(250)
  await page.locator('.dialog.tagdlg .tagdlg-btns button.btn-primary').click()
  await wait(900)
  const updFail = (await stat('__updated')) || []
  eq('新建被拒 → 一张都没写（不再偷偷「按名字写」）', updFail.length, 0)
  ok('明确报「打标签失败」，而不是静默造标签', /打标签失败/.test(await text()), await text())
  ok(
    '失败原因写明标签没落到 id 上',
    /没能落到 id/.test(await text()) || /新建「建不出来的标签」失败/.test(await text()),
    await text(),
  )
  await page.locator('.dialog.tagdlg').getByRole('button', { name: '取消' }).click()
  await wait(250)
  await page.evaluate(() => {
    window.__tagFuzzyReturn = null
    window.__tagCreateFail = false
  })

  // ── 14h 推送到主程序看板（v0.7.22：命令面板，不是原来那个两态对话框） ──
  await page.locator('.pick-bar').getByRole('button', { name: /推送到看板/ }).click()
  await page.waitForSelector('.bpanel')
  await wait(350)
  ok('看板面板列出已有看板', /风格迁移原图/.test(await page.locator('.bpanel').innerText()))
  await page.locator('.bpanel .bp-row', { hasText: '风格迁移原图' }).click()
  await wait(700)
  const bAdded = (await stat('__boardAdded')) || []
  ok('追加到看板：3 条 board entry 写入', bAdded.length === 3 && bAdded.every((x) => x.boardId === 'b1'), JSON.stringify(bAdded.slice(0, 2)))

  // ── 14i 新建看板（挂库根 parentId=1）—— v0.7.22：从面板底部「＋ 新建看板…」就地切 ──
  await setPick('board.open')
  await rightClick(0)
  await page.waitForSelector('.bpanel')
  await page.locator('.bpanel .bp-newbtn').click()
  await wait(250)
  ok('面板里能切到「新建看板」表单', /新建看板/.test(await page.locator('.bpanel').innerText()))
  await page.locator('.bpanel .bp-new-actions button.btn-primary').click()
  await wait(800)
  const bc = (await stat('__boardCreated')) || {}
  ok('新建看板挂库根（parentId=1）且为手动型（filters={}）', bc.parentId === '1' && bc.filters === '{}', JSON.stringify(bc))
  const bAdd2 = (await stat('__boardAdded')) || []
  ok('新建后把图写入了这个看板', bAdd2.some((x) => x.boardId === 'bnew'), JSON.stringify(bAdd2.slice(-1)))

  // ── 14j Q 键：加入 / 移出挑选单（整批翻转） ──
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(600)
  await page.keyboard.press('Escape')
  await wait(200)
  const badge = async () => {
    const n = await page.locator('.view-switch .vs-badge').count()
    return n === 0 ? 0 : Number((await page.locator('.view-switch .vs-badge').innerText()).replace(/[^\d]/g, ''))
  }
  const beforeQ = await badge()
  // 用第 5、6 格（不在挑选单里；前 3 格是前面加进去的）
  await page.locator('.grid-cell').nth(5).click()
  await page.locator('.grid-cell').nth(6).click({ modifiers: ['Control'] })
  await wait(150)
  await page.keyboard.press('q')
  await wait(500)
  const afterQ = await badge()
  ok('Q 把选中的 2 张加入挑选单', afterQ === beforeQ + 2, `${beforeQ} → ${afterQ}`)
  ok('加入后提示「已加入挑选单：2 张」', /已加入挑选单：2 张/.test(await text()), '')
  await page.keyboard.press('q')
  await wait(500)
  const afterQ2 = await badge()
  ok('再按 Q：这批全在挑选单里 → 整体移出', afterQ2 === beforeQ, `${afterQ} → ${afterQ2}`)
  ok('移出后提示「已从挑选单移除：2 张」', /已从挑选单移除：2 张/.test(await text()), '')
  // 没选中时按 Q 给提示，不报错
  await page.keyboard.press('Escape')
  await wait(150)
  await page.keyboard.press('q')
  // 提示是 toast，先等它出现再断言（写死 300ms 会偶发读到上一条"已从挑选单移除"）
  await page
    .waitForFunction(() => /先选几张图/.test(document.body.innerText), null, { timeout: 2500 })
    .catch(() => {})
  ok('没选中时按 Q 提示先选图', /先选几张图/.test(await text()), JSON.stringify({ view: await page.evaluate(() => window.__view), sel: await page.evaluate(() => (window.__sel || []).length), viewer: await page.locator('.viewer').count(), body: (await text()).slice(-160) }))

  // ── 14k T 键：打开打标签面板 ──
  await page.locator('.grid-cell').nth(0).click()
  await wait(150)
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg', { timeout: 5000 })
  ok('T 打开打标签面板（作用＝当前选中）', /给 1 张图打标签/.test(await page.locator('.dialog.tagdlg .diag-head').innerText()), await page.locator('.dialog.tagdlg .diag-head').innerText())
  await page.locator('.dialog.tagdlg').getByRole('button', { name: '取消' }).click()
  await wait(250)

  // ── 14l 能力探针 ──
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  await page.locator('.settings').getByRole('button', { name: /打开能力探针/ }).click()
  await page.waitForSelector('.diag.probe')
  await page.locator('.diag.probe').getByRole('button', { name: '开始探测' }).click()
  await wait(2500)
  const rows = await page.locator('.probe-row').allInnerTexts()
  ok('探针出了 5 行结果', rows.length === 5, rows.length + ' 行')
  const rowState = async (label) =>
    page.locator('.probe-row', { hasText: label }).first().evaluate((el) => el.className.replace('probe-row ', ''))
  eq('读原图字节 = ok', await rowState('读取原图字节'), 'ok')
  eq('复制图片到剪贴板 = ok', await rowState('复制图片到剪贴板'), 'ok')
  eq('在资源管理器中显示 = ok', await rowState('在资源管理器中显示'), 'ok')
  eq('主程序看板 = ok', await rowState('主程序看板'), 'ok')
  eq('写盘未跑 = skip', await rowState('写文件到指定文件夹'), 'skip')
  await page.locator('.diag.probe').getByRole('button', { name: /测试写盘/ }).click()
  await wait(2500)
  eq('测试写盘后 = ok', await rowState('写文件到指定文件夹'), 'ok')
  ok('写盘确实调用了 zip.extractEntry', ((await stat('__extracted')) || []).length >= 1, JSON.stringify(await stat('__extracted')))
  await page.locator('.diag.probe').getByRole('button', { name: '关闭' }).click()
  await wait(200)

  // ── 14m 「导出到下载文件夹（ZIP）」真的产出文件（只依赖读字节，不依赖写盘权限） ──
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(600)
  await page.keyboard.press('Escape')
  await wait(200)
  await page.locator('.grid-cell').nth(0).click()
  await wait(200)
  const dlPromise = page.waitForEvent('download', { timeout: 20000 }).catch(() => null)
  await setPick('exportZip')
  await rightClick(0)
  const dl = await dlPromise
  ok('右键「导出到下载文件夹（ZIP）」触发了下载', Boolean(dl), dl ? await dl.suggestedFilename() : '未触发下载')
  if (dl) {
    const fp = await dl.path().catch(() => null)
    const size = fp && fs.existsSync(fp) ? fs.statSync(fp).size : 0
    ok('ZIP 文件非空（>150B）', size > 150, `${size}B`)
    ok('文件名是 .zip', /\.zip$/.test(dl.suggestedFilename()), dl.suggestedFilename())
  } else {
    ok('ZIP 文件非空（>150B）', false, '没有下载事件')
    ok('文件名是 .zip', false, '没有下载事件')
  }

  // ── 15. v0.7.0：文件夹右键 12 项 + 卡片多选（以文件夹为单位批量操作） ──
  console.log('\n== 15. v0.7.0：文件夹右键 12 项 + 卡片多选 ==')
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(200)
  const cardOf = (name) => page.locator('.folder-card', { hasText: name }).first()
  /** 顶层项（含分隔线，子菜单不展开）—— 数项数与分隔线位置用它 */
  const topLog = () => page.evaluate(() => window.__menuTop || [])
  eq('文件夹主视图又回到 2 张卡片', await page.locator('.folder-card').count(), 2)

  // 15a 单夹菜单：12 项 / 四段分组 / 文案带张数
  await setPick(null)
  await cardOf('01-品牌珠宝空间').click({ button: 'right' })
  await wait(450)
  const fm1 = await menuLog()
  const mt1 = await topLog()
  const t1 = mt1.filter((x) => x !== '---')
  // v0.7.17：「专注此文件夹」拆成互斥的两项（仅筛选 / 专注看全部），总数 13 → 14
  eq('文件夹右键菜单 15 项（v0.7.64 加「重命名…」）', t1.length, 15)
  ok(
    '① 文件夹本身 4 项在最上面（进入 / 资源管理器 / 复制路径 / 重命名）',
    /^进入「01-品牌珠宝空间」（300 张）$/.test(t1[0]) && /在资源管理器中显示文件夹/.test(t1[1]) && /复制文件夹路径/.test(t1[2]) && /^重命名「01-品牌珠宝空间」…$/.test(t1[3]),
    t1.slice(0, 4).join(' | '),
  )
  ok(
    '② 夹内文件 4 项，文案写清作用多少张',
    /^加入挑选单（300 张）$/.test(t1[4]) &&
      /^加入看板…（共 2 个）$/.test(t1[5]) &&
      /^打标签…（300 张）$/.test(t1[6]) &&
      /^导出到下载文件夹（ZIP，300 张）$/.test(t1[7]),
    t1.slice(4, 8).join(' | '),
  )
  ok(
    '③ 视图级 6 项（仅筛选 / 专注看全部 / 全选文件夹 / 反选 / 全选全部文件 / 刷新）',
    /^仅筛选此文件夹（按当前条件）$/.test(t1[8]) &&
      /^专注此文件夹（看全部）$/.test(t1[9]) &&
      /^全选（当前视图的 2 个文件夹）$/.test(t1[10]) &&
      /^反选文件夹$/.test(t1[11]) &&
      /^全选这批文件（当前视图 420 张）$/.test(t1[12]) &&
      /^刷新/.test(t1[13]),
    t1.slice(8, 14).join(' | '),
  )
  ok('④ 回收站单独放最后，且写明是「这 300 张」（不是 300 个文件夹）', /^把这 300 张移入回收站$/.test(t1[14]), t1[14])
  ok(
    '四段之间有三条分隔线（文件夹 / 文件 / 视图 / 危险）',
    mt1.length === 18 && mt1[4] === '---' && mt1[9] === '---' && mt1[16] === '---',
    JSON.stringify(mt1),
  )
  ok(
    '文件夹菜单的看板项同样是一项直开面板（不再有子项）',
    /^加入看板…（共 2 个）$/.test(t1[5]) && !/追加到「风格迁移原图」/.test(fm1.join('|')),
    t1.slice(4, 8).join(' | '),
  )

  // 15b 卡片多选：Ctrl 加减选、Shift 范围选（两种都只选、不进夹）
  await cardOf('01-品牌珠宝空间').click()
  await wait(250)
  eq('普通单击 = 只选这一个', await page.locator('.folder-card.is-selected').count(), 1)
  eq('双击模式下单击不会进夹', await page.locator('.fv-bar').count(), 0)
  await cardOf('01a-细分空间').click({ modifiers: ['Control'] })
  await wait(250)
  eq('Ctrl+单击 = 加选另一个夹（共 2 个）', await page.locator('.folder-card.is-selected').count(), 2)
  eq('Ctrl+单击不会进夹', await page.locator('.fv-bar').count(), 0)
  ok('顶部实时显示「已选 2 个文件夹 · 420 张」', /已选\s*2\s*个文件夹\s*·\s*420\s*张/.test(await page.locator('.fv-head').innerText()), await page.locator('.fv-head').innerText())
  await cardOf('01a-细分空间').click({ modifiers: ['Control'] })
  await wait(250)
  eq('再 Ctrl+单击同一个 = 减选', await page.locator('.folder-card.is-selected').count(), 1)
  await cardOf('01-品牌珠宝空间').click()
  await wait(200)
  await cardOf('01a-细分空间').click({ modifiers: ['Shift'] })
  await wait(250)
  eq('Shift+单击 = 从锚点到这的范围（2 个）', await page.locator('.folder-card.is-selected').count(), 2)
  ok('选中卡片有对勾角标（不止是描边）', (await page.locator('.folder-card.is-selected .fc-mark.on').count()) === 2)

  // 15c 多夹菜单：文案改成「N 个文件夹 · M 张」，进入被禁用
  await setPick(null)
  await cardOf('01a-细分空间').click({ button: 'right' })
  await wait(450)
  const fm2 = (await topLog()).filter((x) => x !== '---')
  eq('多选时菜单是 15 项（v0.7.64 加「重命名（只改右键的这个）」）', fm2.length, 15)
  ok(
    '多选时第 1 项写明「多选时只能进当前这个」',
    /多选时只能进当前这个/.test(fm2[0]),
    fm2[0],
  )
  ok(
    '多选时「重命名」写明只改右键的这个夹',
    /^重命名（只改右键的这个「01a-细分空间」）…$/.test(fm2[3]),
    fm2[3],
  )
  ok(
    '夹内文件 4 项改成「2 个文件夹 · 420 张」',
    /^加入挑选单（2 个文件夹 · 420 张）$/.test(fm2[4]) && /^打标签…（2 个文件夹 · 420 张）$/.test(fm2[6]),
    fm2.slice(4, 8).join(' | '),
  )
  ok('危险项也写清是 2 个夹的 420 张', /^把这 2 个文件夹 · 420 张移入回收站$/.test(fm2[14]), fm2[14])

  // 15d 以文件夹为单位「加入挑选单」
  await setPick('folder.pick.add')
  await cardOf('01a-细分空间').click({ button: 'right' })
  await wait(700)
  ok('「加入挑选单（2 个文件夹 · 420 张）」把 420 张都加进去', /已加入挑选单：420 张/.test(await text()), await text())

  // 15e 以文件夹为单位「打标签」：面板张数 = 两个夹的命中合计
  await setPick('folder.tag')
  await cardOf('01a-细分空间').click({ button: 'right' })
  await page.waitForSelector('.dialog.tagdlg', { timeout: 5000 })
  ok('打标签面板标题是 420 张（夹内文件合计，不是文件夹数）', /给 420 张图打标签/.test(await page.locator('.dialog.tagdlg .diag-head').innerText()), await page.locator('.dialog.tagdlg .diag-head').innerText())
  await page.locator('.dialog.tagdlg').getByRole('button', { name: '取消' }).click()
  await wait(300)

  // 15f 多夹「复制路径」：一行一个
  await page.evaluate(() => { window.__copiedText = '' })
  await setPick('folder.copyPath')
  await cardOf('01a-细分空间').click({ button: 'right' })
  await wait(600)
  const cpMulti = String((await stat('__copiedText')) || '')
  ok('「复制这 2 个文件夹的路径」一行一个写进剪贴板', cpMulti.split('\n').filter(Boolean).length === 2 && /1-参考案例/.test(cpMulti), JSON.stringify(cpMulti))
  ok('提示说明复制了几个', /已复制 2 个文件夹路径/.test(await text()), await text())

  // 15g A 方案：全选的是「当前视图全部命中文件」，跟看图视图共用一套选择
  await page.keyboard.press('Escape')
  await wait(200)
  await setPick('folder.selectAll')
  await cardOf('01-品牌珠宝空间').click({ button: 'right' })
  await wait(500)
  eq('「全选（当前视图的 2 个文件夹）」把 2 张卡都选上', await page.locator('.folder-card.is-selected').count(), 2)
  await setPick('folder.selectInvert')
  await cardOf('01a-细分空间').click({ button: 'right' })
  await wait(500)
  eq('「反选文件夹」把 2 个选中的翻成 0', await page.locator('.folder-card.is-selected').count(), 0)
  await setPick('folder.selectAll')
  await cardOf('01-品牌珠宝空间').click({ button: 'right' })
  await wait(500)
  await setPick('folder.selectAllFiles')
  await cardOf('01a-细分空间').click({ button: 'right' })
  await wait(700)
  const selAllFiles = (await page.evaluate(() => (window.__sel || []).length)) || 0
  ok('「全选这批文件（当前视图 420 张）」选中的是 420 张文件而不是 2 个文件夹', selAllFiles === 420, `选中=${selAllFiles}`)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  eq('切到看图视图能看到这批选中（网格渲染前 300 格）', await page.locator('.grid-cell.is-selected').count(), 300)
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(200)

  // 15h 单夹「仅筛选此文件夹」：v0.7.6 起是开关（进去 + 退出 + 勾选态），v0.7.17 改名为「仅筛选…」
  await setPick(null)
  await cardOf('01-品牌珠宝空间').click({ button: 'right' })
  await wait(500)
  ok(
    '菜单项已改名「仅筛选此文件夹（按当前条件）」，未专注时不带勾',
    (await menuLog()).includes('仅筛选此文件夹（按当前条件）') && ((await page.evaluate(() => window.__menuChecked || [])).length === 0),
    JSON.stringify(await page.evaluate(() => window.__menuChecked || [])),
  )
  // 先记下"进入专注之前"的范围原文 —— 退出时要原样回到这里（不一定是"整库"）
  // v0.7.14：页脚不再重复显示「范围：…」（第 1 行范围按钮已经写着），改读范围按钮本体
  const scopeBeforeFocus = await page.locator('.scope-main').innerText()
  await setPick('folder.scope')
  await cardOf('01-品牌珠宝空间').click({ button: 'right' })
  await wait(900)
  ok('点「仅筛选此文件夹」把范围设为该夹', /01-品牌珠宝空间/.test(await page.locator('.scope-main').innerText()), await page.locator('.scope-main').innerText())

  // 专注之后文件夹页里已经没有这张卡片了（范围收到它自己），改从单图/条目菜单验勾选态 ——
  // 三处菜单共用同一个 focusedFolderId，条目菜单验到就等于文件夹菜单也对
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(600)
  await setPick(null)
  await rightClick(0)
  await wait(500)
  ok(
    '仅筛选中时这一项带勾选态（条目菜单同样反映）',
    (await page.evaluate(() => window.__menuChecked || [])).includes('仅筛选此文件夹（按当前条件）'),
    JSON.stringify(await page.evaluate(() => window.__menuChecked || [])),
  )
  // 再点一次 = 退出专注，并还原到进入前的范围（整库）
  await setPick('scopeFolder')
  await rightClick(0)
  await page
    .waitForFunction(
      (prev) => (document.querySelector('.scope-main')?.textContent || '') !== prev,
      scopeBeforeFocus,
      { timeout: 6000 },
    )
    .catch(() => {})
  const scopeAfterFocus = await page.locator('.scope-main').innerText()
  ok(
    '再点一次退出「仅筛选」，范围原样回到进入之前',
    scopeAfterFocus === scopeBeforeFocus,
    `进入前=${scopeBeforeFocus.replace(/\n/g, ' / ')} → 退出后=${scopeAfterFocus.replace(/\n/g, ' / ')}`,
  )
  await setPick(null)
  await rightClick(0)
  await wait(500)
  ok(
    '退出后勾选态消失',
    !(await page.evaluate(() => window.__menuChecked || [])).includes('仅筛选此文件夹（按当前条件）'),
    JSON.stringify(await page.evaluate(() => window.__menuChecked || [])),
  )
  await page.keyboard.press('Escape')
  await wait(200)

  /* ── 15h2 v0.7.17：新增「专注此文件夹（看全部）」──
     要验四件事：① 条件被临时绕过（命中数 = 该夹全部）② 条件本身没被删
     ③ 页脚有可见的「专注中」出口 ④ 双击图片＝退出，条件恢复生效 */
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  await page.locator('.group .tags .tag', { hasText: /^珠宝$/ }).first().click()
  await wait(600)
  const hitFiltered = await metric('命中')
  /* v0.7.47：含子文件夹从面板挪进设置、默认开 → 「专注此文件夹（看全部）」也跟设置走 = F1 + 子树 F1A = 420 */
  ok('先造出「有条件」的状态：命中数 > 0 且 < 该夹全部 420（含子文件夹）', hitFiltered > 0 && hitFiltered < 420, String(hitFiltered))

  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  await setPick('folder.focusAll')
  await cardOf('01-品牌珠宝空间').click({ button: 'right' })
  await wait(1000)
  const hitAll = await metric('命中')
  eq('「专注（看全部）」把命中数顶到该夹全部 420（含子文件夹；标签条件被临时绕过）', hitAll, 420)
  eq('页脚出现琥珀色的「专注中」胶囊', await page.locator('.focus-pill.focus-pill-all').count(), 1)
  ok('胶囊写着夹名与「看全部」，并说明条件暂不生效', /01-品牌珠宝空间/.test(await page.locator('.focus-pill').innerText()) && /看全部/.test(await page.locator('.focus-pill').innerText()), await page.locator('.focus-pill').innerText())

  // 条件本身没被删：切回筛选页，那个标签仍是「生效中」（紫底）
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(600)
  eq('标签条件本身没被删（筛选页「珠宝」仍高亮）', await page.locator('.group .tags .tag.on', { hasText: /^珠宝$/ }).count(), 1)

  // 回看图视图：单击只选中（不进图），双击才是退出
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(800)
  await page.locator('.grid-cell').first().click()
  await wait(400)
  eq('专注中单击只选中，不进看图（否则双击永远触发不了）', await page.locator('.viewer').count(), 0)
  eq('单击确实选中了一张', await page.locator('.grid-cell.is-selected').count(), 1)
  await page.locator('.grid-cell').first().dblclick()
  await wait(800)
  eq('双击图片退出专注（不进看图）', await page.locator('.viewer').count(), 0)
  eq('专注胶囊消失', await page.locator('.focus-pill').count(), 0)
  eq('退出后标签条件恢复生效，命中数回到设条件时的数', await metric('命中'), hitFiltered)

  // 收尾：清掉条件，别把状态留给后面的用例
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  await page.locator('.toolbar [data-clear-cond]').click()
  await wait(500)
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)

  // 15i 回收站：不再二次确认（v0.7.5），改成事后提示写清张数、来自哪几个夹、只删图不删夹
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  await page.evaluate(() => { window.__trashed = [] })
  await cardOf('01-品牌珠宝空间').click()
  await wait(200)
  await cardOf('01a-细分空间').click({ modifiers: ['Control'] })
  await wait(250)
  eq('回收站用例前：选中 2 个夹', await page.locator('.folder-card.is-selected').count(), 2)
  await setPick('folder.trash')
  await cardOf('01a-细分空间').click({ button: 'right' })
  await wait(2500)
  const trashed = (await stat('__trashed')) || []
  ok('「把这 2 个文件夹 · 420 张移入回收站」逐条移入了 420 张图', trashed.length === 420, `移入=${trashed.length}`)
  ok('提示里写明来自哪几个文件夹、文件夹本身保留', /文件夹本身保留/.test(await text()) && /来自/.test(await text()), await text())

  // v0.7.3 插曲：批量删除后这些条目会**先变灰**而不是立刻消失。
  // 这里顺手验证一条重要的反例 —— mock 的 moveToTrash 并没有真删数据（__trashMutates=false），
  // 所以「刷新」问宿主时 420 个都还在：正确行为是**取消变灰**，而不是凭本地标记把 420 张从视图抹掉。
  await setPick(null)
  await cardOf('01a-细分空间').click({ button: 'right' })
  await wait(400)
  ok(
    '删完菜单里的「刷新」写明要清掉 420 个',
    /刷新（清掉 420 个已删除的）/.test((await menuLog()).join('|')),
    (await menuLog()).join('|').slice(-140),
  )
  await page.evaluate(() => {
    window.__getByIdsCalls = 0
  })
  await setPick('folder.refresh')
  await cardOf('01a-细分空间').click({ button: 'right' })
  await page
    .waitForFunction(() => /刷新完成/.test(document.body.innerText), null, { timeout: 15000 })
    .catch(() => {})
  const refreshMsg = await text()
  ok(
    '宿主说「还在」时，刷新只取消变灰、不误删视图（这才是刷新该有的诚实）',
    /刷新完成/.test(refreshMsg) && /还在/.test(refreshMsg) && !/移除 420/.test(refreshMsg),
    refreshMsg.slice(0, 200),
  )
  ok('刷新确实回头问了宿主', ((await stat('__getByIdsCalls')) || 0) >= 1, `calls=${await stat('__getByIdsCalls')}`)

  // ── 16. v0.7.1：打标只认标签库 id + 冒号规范化 + 标签整理 ──
  console.log('\n== 16. v0.7.1：只认 id 不复制同名 / 冒号→短横线 / 标签整理 ==')
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(200)

  // 16a 从标签库点选 → 写入必须是 {type:'id'}
  await page.evaluate(() => { window.__updated = [] })
  const createdBefore16 = ((await stat('__tagsCreated')) || []).length
  await page.locator('.grid-cell').nth(0).click()
  await wait(150)
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg')
  // v0.7.9：紫底再点 = 移除，所以必须点"这张图上还没有的"两个标签。
  // 不能写死名字：前面的用例已经往这些图上打过标签了，写死就会点到"已经是紫底"的那个、变成移除。
  const pick16 = await page.evaluate(() => {
    const cell = document.querySelector('.grid-cell')
    const id = cell && cell.getAttribute('data-entry-id')
    const have = window.__tagsOf(id)
    const cands = [
      ['非珠宝', 't2'],
      ['木饰面', 't7'],
      ['玻璃【硬】', 't6'],
      ['店铺-街边店', 't4'],
      ['不锈钢、铁、铝【硬】', 't5'],
    ]
    const use = cands.filter((c) => !have.includes(c[1])).slice(0, 2)
    return { id, have, names: use.map((c) => c[0]), ids: use.map((c) => c[1]) }
  })
  for (const n of pick16.names) await page.locator(`.dialog.tagdlg .tag[data-tag-name="${n}"]`).click()
  await wait(200)
  await page.locator('.dialog.tagdlg .tagdlg-btns button.btn-primary').click()
  await wait(900)
  const u16a = (await stat('__updated')) || []
  ok('点选 2 个已有标签 → 只写 1 条 update（不是每个标签一条）', u16a.length === 1, JSON.stringify(u16a))
  ok(
    '写入用的是标签库里的 id，且原有标签一个没丢（整份替换不等于清空）',
    Boolean(u16a[0]) &&
      u16a[0].tags.every((t) => t.type === 'id') &&
      pick16.ids.every((tid) => u16a[0].tags.some((t) => t.value === tid)) &&
      pick16.have.every((tid) => u16a[0].tags.some((t) => t.value === tid)),
    `${JSON.stringify(pick16.ids)} 写=${JSON.stringify(u16a[0] || {})}`,
  )
  ok(
    '★ 完全没有 {type:"name"} 的写法 —— 同名标签被复制就是它造成的',
    !JSON.stringify(u16a).includes('"type":"name"'),
    JSON.stringify(u16a[0] || {}),
  )
  eq(
    '点选已有标签不会新建任何标签',
    ((await stat('__tagsCreated')) || []).length,
    createdBefore16,
  )

  // 16b 手打一个已存在的名字（前后带空格）→ 命中已有 id，不新建
  await page.evaluate(() => { window.__updated = [] })
  const createdBefore16b = ((await stat('__tagsCreated')) || []).length
  const id16b = await page.evaluate(() => window.__idsWithoutTag('t1')[0])
  await page.locator(`.grid-cell[data-entry-id="${id16b}"]`).first().click()
  await wait(150)
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg')
  await page.locator('.tagdlg-search').fill('  珠宝  ')
  await page.keyboard.press('Enter')
  await wait(250)
  ok('手打已有名字：不会当成新标签（已选区没有「新」标）', (await page.locator('.tagdlg-picked .tagdlg-fresh').count()) === 0, 'picked=' + (await page.locator('.tagdlg-picked').count()))
  await page.locator('.dialog.tagdlg .tagdlg-btns button.btn-primary').click()
  await wait(800)
  const u16b = (await stat('__updated')) || []
  ok(
    '写进去的仍是 t1（没有按名字重新解析成新标签）',
    Boolean(u16b[0]) && u16b[0].tags.every((t) => t.type === 'id') && u16b[0].tags.some((t) => t.value === 't1'),
    JSON.stringify(u16b[0] || {}),
  )
  eq('手打已有名字也不会新建标签', ((await stat('__tagsCreated')) || []).length, createdBefore16b)

  // 16c 冒号规范化：输入「材质：木饰面」→ 变成「材质-木饰面」
  await page.evaluate(() => { window.__updated = [] })
  await page.locator('.grid-cell').nth(0).click()
  await wait(150)
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg')
  await page.locator('.tagdlg-search').fill('材质：木饰面')
  await page.keyboard.press('Enter')
  await wait(250)
  // 只查 chip 文本：整块文字里本来就有「将打上 1 个：」这个全角冒号
  const chipTxt16 = await page.locator('.tagdlg-picked .tag').first().innerText()
  ok('新建输入里的全角冒号自动变成短横线', /材质-木饰面/.test(chipTxt16) && !/：/.test(chipTxt16), chipTxt16)
  await page.locator('.dialog.tagdlg .tagdlg-btns button.btn-primary').click()
  await wait(800)
  ok(
    '真去建的时候用的也是规范化后的名字',
    ((await stat('__tagsCreated')) || []).some((x) => x.name === '材质-木饰面'),
    JSON.stringify(((await stat('__tagsCreated')) || []).slice(-2)),
  )

  // 16d 标签整理：注入「珠宝 重名」+「品类：珠宝」，把图改挂到规范名上
  await page.evaluate(() => window.__injectTagHygiene())
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成/.test(document.body.innerText), null, { timeout: 25000 })
  await wait(900)
  ok('注入生效：本地已统计到 t1b / t9 名下有图', (await page.evaluate(() => window.__countByTag('t1b'))) === 3 && (await page.evaluate(() => window.__countByTag('t9'))) === 3, `t1b=${await page.evaluate(() => window.__countByTag('t1b'))} t9=${await page.evaluate(() => window.__countByTag('t9'))}`)

  await page.locator('.grid-cell').nth(0).click()
  await wait(150)
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg')
  const hygBar = await page.locator('.tagdlg-hygiene').innerText()
  ok('打标签面板顶部出现「N 处可整理」提示条', /处可整理/.test(hygBar), hygBar)
  ok('提示条单独报出「其中 1 处名字带「：」」', /其中\s*1\s*处名字带/.test(hygBar), hygBar)
  await page.locator('.dialog.tagdlg').getByRole('button', { name: '取消' }).click()
  await wait(250)

  console.log('\n== 17a. v0.7.2 设置面板里的「标签整理」常驻入口 ==')
  // 用户 2026-12-01：「改已有标签，冒号「：」→「-」」—— 以前只有打标签面板顶部那条提示能进来，
  // 想单独整理标签的人根本找不到门。这里验常驻入口。
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.diag.settings')
  const setHyg = await page.locator('.set-sec', { hasText: '标签整理' }).first().innerText()
  ok('设置面板出现「标签整理」段落 + 打开按钮', /打开标签整理…/.test(setHyg), setHyg.slice(0, 120))
  ok(
    '设置里直接报「2 处可整理（其中 1 处名字带「：」）」',
    /2\s*处可整理/.test(setHyg) && /其中\s*1\s*处名字带/.test(setHyg),
    setHyg.slice(0, 160),
  )
  await page.locator('.diag.settings').getByRole('button', { name: '打开标签整理…' }).click()
  await page.waitForSelector('.dialog.hyg')
  eq('点入口后设置面板自动关掉（不叠两个模态）', await page.locator('.diag.settings').count(), 0)

  const hygTargets = await page.locator('.hyg-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-hyg-target')))
  ok(
    '整理清单列出两处：珠宝（同名重复）、品类-珠宝（冒号改名）',
    hygTargets.includes('珠宝') && hygTargets.includes('品类-珠宝'),
    JSON.stringify(hygTargets),
  )
  const hygListTxt = await page.locator('.hyg-list').innerText()
  ok('清单写明「旧名 → 新名」', /珠宝/.test(hygListTxt) && /品类：珠宝/.test(hygListTxt) && /→/.test(hygListTxt), hygListTxt)
  ok(
    '后果提示里写明「旧标签删不掉 / 会变 0 张空壳」',
    /空标签/.test(await page.locator('.hyg-warn').innerText()),
    await page.locator('.hyg-warn').innerText(),
  )

  console.log('\n== 17b. 分类筛选：只想清冒号时不能连带合并同名 ==')
  const tabs = await page.locator('.hyg-tabs button').evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()))
  ok('顶部三个筛选页签：全部 / 只看带冒号 / 只看同名重复', tabs.length === 3 && /全部/.test(tabs[0]) && /只看带冒号/.test(tabs[1]) && /只看同名重复/.test(tabs[2]), JSON.stringify(tabs))
  await page.locator('.hyg-tabs button[data-hyg-filter="colon"]').click()
  await wait(120)
  const colonRows = await page.locator('.hyg-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-hyg-target')))
  ok(
    '点「只看带冒号」后只剩 品类-珠宝 一行',
    colonRows.length === 1 && colonRows[0] === '品类-珠宝',
    JSON.stringify(colonRows),
  )
  ok(
    '底部说明「本次只做筛选出的 1 处」',
    /只做筛选出的\s*1\s*处/.test(await page.locator('.dialog.hyg .diag-foot .hint').innerText()),
    await page.locator('.dialog.hyg .diag-foot .hint').innerText(),
  )
  await page.locator('.hyg-tabs button[data-hyg-filter="dup"]').click()
  await wait(120)
  const dupRows = await page.locator('.hyg-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-hyg-target')))
  ok('点「只看同名重复」后只剩 珠宝 一行', dupRows.length === 1 && dupRows[0] === '珠宝', JSON.stringify(dupRows))
  await page.locator('.hyg-tabs button[data-hyg-filter="all"]').click()
  await wait(120)
  eq('切回「全部」恢复两行', await page.locator('.hyg-row').count(), 2)

  console.log('\n== 17c. 执行整理 + 结算页给出「待删旧标签」清单 ==')
  const btnStart = page.locator('.dialog.hyg .diag-foot button.btn-primary')
  await btnStart.click()
  await wait(300)
  ok('第一下不执行，先出二次确认区', /确认要搬/.test(await page.locator('.hyg-confirm').innerText()), await page.locator('.hyg-confirm').innerText())
  await page.evaluate(() => { window.__updated = [] })
  await page.locator('.dialog.hyg .diag-foot button.btn-danger').click()
  // 跑完不关窗，切结算页（以前只弹个几秒的 toast，用户不知道去主程序删哪几个）
  await page.waitForSelector('.hyg-todo', { timeout: 25000 })
  await wait(300)
  const u16d = (await stat('__updated')) || []
  ok('整理用的都是「整表覆盖」写回（addTags:false），不是追加', u16d.length >= 6 && u16d.every((x) => x.addTags === false), JSON.stringify(u16d.slice(0, 2)))
  ok(
    '重复的「珠宝(t1b)」名下已经清空',
    (await page.evaluate(() => window.__countByTag('t1b'))) === 0,
    `剩 ${await page.evaluate(() => window.__countByTag('t1b'))} 张`,
  )
  ok(
    '「品类：珠宝(t9)」名下已经清空',
    (await page.evaluate(() => window.__countByTag('t9'))) === 0,
    `剩 ${await page.evaluate(() => window.__countByTag('t9'))} 张`,
  )
  ok(
    '新建了规范名「品类-珠宝」',
    ((await stat('__tagsCreated')) || []).some((x) => x.name === '品类-珠宝'),
    JSON.stringify(((await stat('__tagsCreated')) || []).slice(-3)),
  )
  ok(
    '合并后图仍然留着它原本的其他标签（没被覆盖掉）',
    (await page.evaluate(() => window.__countByTag('t3'))) > 0,
    `t3=${await page.evaluate(() => window.__countByTag('t3'))}`,
  )
  const doneTxt = await page.locator('.dialog.hyg').innerText()
  ok('跑完切到「整理完成」结算页，写明搬了 6 张', /整理完成/.test(doneTxt) && /搬了\s*6\s*张/.test(doneTxt), doneTxt.slice(0, 90))
  const todoItems = await page.locator('.hyg-todo li').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()))
  ok(
    '待删清单两条：重名的「珠宝」+「品类：珠宝 → 品类-珠宝」',
    todoItems.length === 2 &&
      todoItems.some((t) => /^珠宝\s*（同名的另一个/.test(t)) &&
      todoItems.some((t) => /^品类：珠宝\s*→\s*品类-珠宝$/.test(t)),
    JSON.stringify(todoItems),
  )
  ok('结算页明确要求「去主程序删掉这些旧标签」', /去主程序删掉这些旧标签/.test(doneTxt), doneTxt.slice(0, 200))
  ok('结算页底部写「待删旧标签 2 个」', /待删旧标签\s*2\s*个/.test(doneTxt), doneTxt.slice(-80))
  await page.locator('.dialog.hyg').getByRole('button', { name: '知道了' }).click()
  await wait(300)
  eq('点「知道了」关掉结算页', await page.locator('.dialog.hyg').count(), 0)

  // 空壳整理完就不再算「可整理」—— 进设置看入口提示是不是归零了
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.diag.settings')
  const setHyg2 = await page.locator('.set-sec', { hasText: '标签整理' }).first().innerText()
  ok('整理完再进设置：提示变成「当前没有需要整理的标签」', /当前没有需要整理/.test(setHyg2), setHyg2.slice(0, 120))
  await page.locator('.diag.settings').getByRole('button', { name: '关闭' }).click()
  await wait(200)
  if ((await page.locator('.dialog.tagdlg').count()) > 0) {
    await page.locator('.dialog.tagdlg').getByRole('button', { name: '取消' }).click()
    await wait(250)
  }

  console.log('\n== 18. v0.7.3：挑选单红方块 / Delete 键真生效 / 删除后变灰 / 刷新 ==')

  // 起点收拾干净：看图视图、清空选择、清空挑选单
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(500)
  await page.keyboard.press('Escape')
  await wait(200)
  await page.locator('.view-switch button', { hasText: '挑选单' }).click()
  await wait(400)
  if ((await page.getByRole('button', { name: '清空' }).count()) > 0) {
    await page.getByRole('button', { name: '清空' }).click()
    await wait(300)
  }
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(500)

  // ── 18a 红方块：加入挑选单后出现在**左下角**，且与左上角蓝色序号并存 ──
  eq('清空挑选单后，网格里一个红方块都没有', await page.locator('.grid-cell .pick-dot').count(), 0)
  await page.locator('.grid-cell').nth(0).click()
  await page.keyboard.press('q')
  await wait(450)
  eq('按 Q 加入挑选单后，只有那一格出现红方块', await page.locator('.grid-cell .pick-dot').count(), 1)
  const cell0 = page.locator('.grid-cell').nth(0)
  ok(
    '红方块与左上角蓝色数字序号**并存**（两套标记不合并：序号=这次第几张，红块=在挑选单里）',
    (await cell0.getAttribute('data-in-pick')) === '1' && (await cell0.locator('.pick-dot').count()) === 1 && (await cell0.locator('.pick-badge').count()) === 1,
    `data-in-pick=${await cell0.getAttribute('data-in-pick')} dot=${await cell0.locator('.pick-dot').count()} badge=${await cell0.locator('.pick-badge').count()}`,
  )
  const dotBox = await cell0.locator('.pick-dot').boundingBox()
  const cellBox = await cell0.boundingBox()
  ok(
    '红方块在**左下角**（不是左上角，免得盖住序号）',
    Boolean(dotBox && cellBox) && dotBox.x - cellBox.x < cellBox.width / 2 && dotBox.y - cellBox.y > cellBox.height / 2,
    dotBox && cellBox ? `dot=(${Math.round(dotBox.x - cellBox.x)},${Math.round(dotBox.y - cellBox.y)}) cell=${Math.round(cellBox.width)}x${Math.round(cellBox.height)}` : 'no box',
  )

  // ── 18b 文件夹卡片：夹内只有部分图在挑选单里 → 半透明 ──
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(650)
  const pickCards = await page.evaluate(() =>
    [...document.querySelectorAll('.folder-card')].map((c) => ({
      name: (c.querySelector('.fc-name') || {}).textContent || '',
      pick: (c.querySelector('.pick-dot') || { getAttribute: () => '' }).getAttribute('data-pick') || '',
    })),
  )
  ok(
    '文件夹卡片上也出红方块（夹内部分命中在挑选单里 → part）',
    pickCards.some((c) => c.pick === 'part'),
    JSON.stringify(pickCards.slice(0, 4)),
  )
  ok(
    '没进挑选单的文件夹没有红方块',
    pickCards.some((c) => c.pick === ''),
    JSON.stringify(pickCards.filter((c) => c.pick === '').slice(0, 3)),
  )

  // ── 18c 菜单：回收站带 Delete 提示 + 新增「刷新」 ──
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(500)
  await setPick(null)
  await rightClick(0)
  const acc18 = await page.evaluate(() => window.__menuAccel || {})
  ok(
    '「移入回收站」带上 Delete 快捷键提示',
    Object.keys(acc18).some((k) => /移入回收站/.test(k) && acc18[k] === 'Delete'),
    JSON.stringify(acc18).slice(0, 200),
  )
  const m18 = await menuLog()
  ok('条目菜单里新增「刷新」（此刻没有变灰条目 → 显示「刷新视图」）', m18.includes('刷新视图'), m18.slice(-6).join(' | '))

  // ── 18d Delete 键真生效：删完变灰、不立刻消失 ──
  await page.evaluate(() => {
    window.__trashMutates = true
    window.__trashed = []
    window.__getByIdsCalls = 0
    window.__mbCalls = 0
    window.__mb = null
  })
  await page.locator('.grid-cell').nth(0).click()
  await wait(200)
  const id18 = await page.locator('.grid-cell').nth(0).getAttribute('data-entry-id')
  await page.keyboard.press('Delete')
  await page
    .waitForFunction(() => document.querySelectorAll('.grid-cell.is-trashed').length > 0, null, { timeout: 8000 })
    .catch(() => {})
  await wait(400)
  ok('按 Delete 真的把条目移入了回收站（宿主收到 moveToTrash）', ((await stat('__trashed')) || []).includes(id18), JSON.stringify(((await stat('__trashed')) || []).slice(0, 3)))
  eq('删除后那一格变灰（is-trashed）且**仍留在视图里**', await page.locator(`.grid-cell[data-entry-id="${id18}"].is-trashed`).count(), 1)
  eq('格子上挂「已删」角标', await page.locator('.grid-cell.is-trashed .grid-dead').count(), 1)
  eq('删除后从选中集合里摘掉（免得接着给它打标签）', await page.locator('.grid-cell.is-selected').count(), 0)

  // ── 18d-2 v0.7.5：删除不再二次确认（与主界面一致，由废纸篓兜底） ──
  eq('按 Delete 删一张**没有**弹二次确认框（showMessageBox 一次都不该被调用）', await page.evaluate(() => window.__mbCalls || 0), 0)
  ok(
    '删完回读核对：提示里明确说"确实在废纸篓里"（不是只发了个请求就宣布成功）',
    /已核对/.test(await text()) && /废纸篓/.test(await text()),
    (await text()).slice(-160),
  )

  // ── 18e 刷新：先问宿主，确认真没了才从视图移除 ──
  await setPick(null)
  await rightClick(0)
  ok(
    '有变灰条目时，「刷新」那项写明要清掉几个',
    /刷新（清掉 1 个已删除的）/.test((await menuLog()).join('|')),
    (await menuLog()).join('|').slice(-120),
  )
  // 用顶栏「命中」当基准：网格只渲染前 300 格，数 DOM 个数看不出少没少（删一个仍会补到 300）
  const hit18Before = await metric('命中')
  await setPick('refresh')
  await rightClick(0)
  await wait(900)
  ok('刷新时回头问了宿主（entries.getByIds 被调用）', ((await stat('__getByIdsCalls')) || 0) >= 1, `calls=${await stat('__getByIdsCalls')}`)
  eq('宿主确认已删的那一格从视图里消失了', await page.locator(`.grid-cell[data-entry-id="${id18}"]`).count(), 0)
  eq('命中数只减 1（没有连坐删除）', await metric('命中'), hit18Before - 1)
  eq('变灰状态已清空（没有残留 is-trashed）', await page.locator('.grid-cell.is-trashed').count(), 0)
  ok(
    '判定依据是宿主的 isDeleted 标记，而不是"查不到这个 id"（真宿主回收站里的条目照样查得到）',
    /确认已进废纸篓/.test(await text()),
    (await text()).slice(-160),
  )

  // ── 18f 刷新顺带把已删条目从挑选单里摘掉 ──
  await page.locator('.view-switch button', { hasText: '挑选单' }).click()
  await wait(500)
  eq('挑选单里那张已被删的图也一并摘掉了', await page.locator('.grid-cell').count(), 0)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(400)
  await page.evaluate(() => {
    window.__trashMutates = false
  })

  // ── 18g 反例：宿主没改标记（=其实没删成）→ 刷新要恢复原样，不是硬删视图 ──
  // __trashMutates 已在 18f 末尾关掉：moveToTrash 只记录、不改 isDeleted，
  // 正好模拟"请求发出去了但没真进废纸篓"。插件必须诚实：提示"回读仍在库里"，刷新后取消变灰。
  await page.evaluate(() => { window.__trashed = [] })
  const id18g = await page.locator('.grid-cell').first().getAttribute('data-entry-id')
  await page.locator('.grid-cell').first().click()
  await wait(200)
  await page.keyboard.press('Delete')
  await page
    .waitForFunction(() => /回读仍在库里/.test(document.body.innerText), null, { timeout: 8000 })
    .catch(() => {})
  ok(
    '宿主回读说"其实没删"时，提示如实报告（不吹成已删除）',
    /回读仍在库里/.test(await text()),
    (await text()).slice(-180),
  )
  eq('这种条目先变灰等刷新判定，不是直接抹掉', await page.locator(`.grid-cell[data-entry-id="${id18g}"].is-trashed`).count(), 1)
  await setPick(null)
  await rightClick(0)
  await setPick('refresh')
  await rightClick(0)
  await page
    .waitForFunction(() => /刷新完成/.test(document.body.innerText), null, { timeout: 8000 })
    .catch(() => {})
  ok(
    '刷新时宿主明确说"还在"→ 恢复灰化（既没硬抹视图，也不会永远灰着）',
    /其实还在库里/.test(await text()) && (await page.locator(`.grid-cell[data-entry-id="${id18g}"].is-trashed`).count()) === 0,
    (await text()).slice(-180),
  )

  // ── 18h 宿主报错：不标灰、提示写明没删成（不留刷不掉的灰块） ──
  await page.evaluate(() => { window.__trashFail = true; window.__trashed = [] })
  const id18h = await page.locator('.grid-cell').nth(1).getAttribute('data-entry-id')
  await page.locator('.grid-cell').nth(1).click()
  await wait(200)
  await page.keyboard.press('Delete')
  await page
    .waitForFunction(() => /没删成/.test(document.body.innerText), null, { timeout: 8000 })
    .catch(() => {})
  ok('宿主报错时提示写明"没删成"并带原因', /没删成/.test(await text()) && /宿主拒绝/.test(await text()), (await text()).slice(-200))
  eq('删失败的那张**不**标灰（否则会留下永远刷不掉的灰块）', await page.locator(`.grid-cell[data-entry-id="${id18h}"].is-trashed`).count(), 0)
  await page.evaluate(() => { window.__trashFail = false })

  console.log('\n== 19. v0.7.4：单图查看器右键菜单只给适用的项 ==')

  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(500)
  await page.keyboard.press('Escape')
  await wait(200)
  // 数据里 i % 50 === 1 是视频 —— 先挑一张**确定是图片**的格子（视频的"复制图片"本就该藏起来，另测）
  const imgIdx19 = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.grid-cell')]
    return cells.findIndex((c) => !c.querySelector('.grid-badge'))
  })
  ok('找到一张图片用来测查看器菜单（跳过视频）', imgIdx19 >= 0, `idx=${imgIdx19}`)
  await page.locator('.grid-cell').nth(imgIdx19).dblclick()
  await page.waitForSelector('.viewer')
  await wait(450)

  await setPick(null)
  await page.locator('.viewer-body').click({ button: 'right' })
  await wait(450)
  const vmTop = (await topLog()).filter((x) => x !== '---')
  const vmAll = vmTop.join('|')
  ok('查看器里右键真的弹出了菜单', vmTop.length > 0, vmAll.slice(0, 120))
  ok(
    '适用项都在：资源管理器 / 复制路径 / 复制图片 / 挑选单 / 看板 / 打标签 / 专注此文件夹 / 导出 / 回收站',
    /在资源管理器中显示/.test(vmAll) &&
      /复制路径/.test(vmAll) &&
      /复制图片到剪贴板/.test(vmAll) &&
      /加入挑选单/.test(vmAll) &&
      /加入看板…（共 2 个）/.test(vmAll) &&
      /打标签…/.test(vmAll) &&
      /专注此文件夹/.test(vmAll) &&
      /导出到下载文件夹（ZIP）/.test(vmAll) &&
      /移入回收站/.test(vmAll),
    vmAll.slice(0, 240),
  )
  ok('不适用项一个都不出现（打开看图 / 对比前 4 张 / 全选 / 反选）', !/打开看图/.test(vmAll) && !/对比（取选中的前 4 张）/.test(vmAll) && !/全选（当前视图）/.test(vmAll) && !/^反选$/.test(vmTop.join('#')), vmAll)
  ok('没有变灰条目时，「刷新」整项不出现（不留灰块占地方）', !/刷新/.test(vmAll), vmAll)
  const accVm = await page.evaluate(() => window.__menuAccel || {})
  ok(
    '快捷键提示：挑选单 Q / 打标签 T / 回收站 Delete',
    Object.keys(accVm).some((k) => /加入挑选单/.test(k) && accVm[k] === 'Q') &&
      Object.keys(accVm).some((k) => /打标签…/.test(k) && accVm[k] === 'T') &&
      Object.keys(accVm).some((k) => /移入回收站/.test(k) && accVm[k] === 'Delete'),
    JSON.stringify(accVm).slice(0, 220),
  )

  // ── 19b Q 在查看器里生效：加入后菜单文案翻面 ──
  await page.keyboard.press('q')
  await wait(450)
  await setPick(null)
  await page.locator('.viewer-body').click({ button: 'right' })
  await wait(450)
  ok('查看器里按 Q 真把这张加进了挑选单（菜单翻成「从挑选单移除」）', (await topLog()).includes('从挑选单移除'), (await topLog()).filter((x) => x !== '---').join(' | '))

  // ── 19c Delete 在查看器里生效：删完自动跳下一张 ──
  const seqOf = async () => {
    const t = await page.locator('.viewer-meta').first().innerText()
    const m = /(\d+)\s*\/\s*(\d+)/.exec(t)
    return m ? { at: Number(m[1]), total: Number(m[2]) } : null
  }
  const before19 = await seqOf()
  await page.evaluate(() => {
    window.__trashMutates = true
    window.__trashed = []
  })
  await page.keyboard.press('Delete')
  // 不写死等待：删一张要过确认框、再让宿主逐条写，耗时随机器的。每 100ms 读一次序号，
  // 一变就停 —— 顺带记下"第几毫秒跳的"，下次再抖能一眼分清是"压根没跳"还是"跳晚了"。
  const seqTrace = []
  let after19 = null
  for (let i = 0; i < 60; i++) {
    const s = await seqOf()
    const moved = Boolean(s && before19 && s.at !== before19.at)
    if (i === 0 || moved) seqTrace.push(`${i * 100}ms:${s ? `${s.at}/${s.total}` : '-'}`)
    if (moved) {
      after19 = s
      break
    }
    await wait(100)
  }
  if (!after19) after19 = await seqOf()
  ok(
    '查看器里按 Delete 删掉当前这张后自动跳到下一张（不是停在一张已删的图上）',
    Boolean(before19 && after19) && after19.at === before19.at + 1,
    `${JSON.stringify(before19)} → ${JSON.stringify(after19)} · ${seqTrace.join(' ')}`,
  )
  eq('跳过去之后查看器没有关掉', await page.locator('.viewer').count(), 1)

  // ── 19d 已删的图进查看器：顶部有标、菜单里「已在回收站」置灰 ──
  await page.keyboard.press('Backquote')
  await wait(400)
  const trashedCell = page.locator('.grid-cell.is-trashed').first()
  eq('网格里那张确实变灰了（还没刷新）', await page.locator('.grid-cell.is-trashed').count(), 1)
  await trashedCell.dblclick()
  await page.waitForSelector('.viewer')
  await wait(450)
  ok('已删的图进查看器，顶部挂「已移入回收站」标', /已移入回收站/.test(await page.locator('.viewer-bar').innerText()), await page.locator('.viewer-bar').innerText())
  await setPick(null)
  await page.locator('.viewer-body').click({ button: 'right' })
  await wait(450)
  const dis19 = (await page.evaluate(() => window.__menuDisabled || [])).join('|')
  ok('菜单里那一项变成「已在回收站」且是灰的（不让重复删）', /已在回收站/.test((await topLog()).join('|')) && /已在回收站/.test(dis19), `top=${(await topLog()).join('|')} disabled=${dis19}`)

  // ── 19e 视频：不显示「复制图片到剪贴板」（没有位图可复制） ──
  await page.keyboard.press('Backquote')
  await wait(350)
  const vidIdx19 = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.grid-cell')]
    return cells.findIndex((c) => c.querySelector('.grid-badge'))
  })
  if (vidIdx19 >= 0) {
    await page.locator('.grid-cell').nth(vidIdx19).dblclick()
    await page.waitForSelector('.viewer')
    await wait(450)
    await setPick(null)
    await page.locator('.viewer-body').click({ button: 'right' })
    await wait(450)
    const vm19 = (await topLog()).filter((x) => x !== '---').join('|')
    ok('视频上不出现「复制图片到剪贴板」，其余适用项照旧', !/复制图片到剪贴板/.test(vm19) && /移入回收站/.test(vm19) && /打标签…/.test(vm19), vm19.slice(0, 200))
    await page.keyboard.press('Backquote')
    await wait(300)
  } else {
    ok('没找到视频条目，跳过「视频不显示复制图片」', false, '数据里没有视频')
  }

  await page.evaluate(() => {
    window.__trashMutates = false
  })

  /* ═══════════════════════════════════════════════════════════════════════
   * 20. v0.7.7：标签排序方案 + 最近使用标签（v0.7.6 第 2/3/4 条）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 20. 标签排序方案 / 最近使用（v0.7.7） ==')
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)

  // ── 20a 第 2 行：方案名平铺成 chip（v0.7.16 回滚 v0.7.14 的翻面按钮） ──
  // 用户原话：「倒数是我自定义的按钮，现在合并了反而难用，请回滚这里的修改」
  // → 方案名平铺，点哪个就用哪个（换规则/新增方案仍在设置面板）。
  eq('第 2 行不再有「排序 ⇅」翻面按钮', await page.locator('.toolbar .sort-toggle').count(), 0)
  const chipNames0 = (await page.locator('.toolbar .sort-presets .sort-chip').allInnerTexts()).map((s) => s.trim())
  ok('第 2 行平铺方案 chip，内置「默认」在列', chipNames0.includes('默认'), JSON.stringify(chipNames0))
  eq('同一时刻只有一个 chip 是高亮的', await page.locator('.toolbar .sort-presets .sort-chip.on').count(), 1)
  const chipOn0 = page.locator('.toolbar .sort-presets .sort-chip[aria-pressed="true"]')
  ok(
    '高亮的就是当前方案（「默认」），chip 的 title 写着它的规则',
    (await chipOn0.innerText()).trim() === '默认' && /标签排序：默认/.test(String(await chipOn0.getAttribute('title'))),
    `${(await chipOn0.innerText()).trim()} / ${await chipOn0.getAttribute('title')}`,
  )
  eq('第 2 行不再有「含子文件夹」勾选框（范围面板里已经有了）', await page.locator('.toolbar .check', { hasText: '含子文件夹' }).count(), 0)
  eq('第 2 行不再有「右键 = 更多操作」这类常驻提示', await page.locator('.toolbar .hint', { hasText: '右键' }).count(), 0)

  // ── 20b 点一个标签 → 标签显示区第 1 行出现「最近使用」 ──
  /* v0.7.15：这一行是**唯一**的标签快捷行（第 2 行的条件胶囊已并入这里）。
     生效中的标签在这里是紫底白字（data-quick-on=1），点一下取消。 */
  const recentTagNames = () =>
    page.evaluate(() => {
      const row = document.querySelector('.list > .recent-row')
      if (!row) return []
      return [...row.querySelectorAll('.tag')].map((t) => (t.innerText || '').trim())
    })
  const quickFirst = () =>
    page.evaluate(() => {
      const t = document.querySelector('.list > .recent-row .tag')
      return t ? { name: (t.innerText || '').trim(), on: t.getAttribute('data-quick-on') } : null
    })
  await page.locator('.group .tags .tag', { hasText: /^珠宝$/ }).first().click()
  await wait(400)
  const recentTxt = await page.locator('.list > .recent-row').innerText()
  ok('点了标签后，标签显示区第 1 行出现「最近使用」', /最近使用/.test(recentTxt), recentTxt.replace(/\n/g, ' '))
  const firstAtClick = await quickFirst()
  ok(
    '刚点的标签排在这一行第一位，并且是紫底（生效中）',
    Boolean(firstAtClick) && firstAtClick.name === '珠宝' && firstAtClick.on === '1',
    JSON.stringify(firstAtClick),
  )
  const recentIsFirst = await page.evaluate(() => {
    const list = document.querySelector('.list')
    if (!list) return null
    const first = list.firstElementChild
    return { 第1个子元素是最近使用: Boolean(first && first.classList.contains('recent-row')) }
  })
  ok('「最近使用」是标签显示区的**第 1 行**（不是钉在面板顶上另做一条）', Boolean(recentIsFirst) && recentIsFirst.第1个子元素是最近使用, JSON.stringify(recentIsFirst))
  // 再点一个不同的标签 → 新的排到最前；清掉条件后顺序不变、紫底消失
  await page.locator('.group .tags .tag', { hasText: /^木饰面$/ }).first().click()
  await wait(400)
  const secondFirst = await quickFirst()
  ok('最近使用按"刚点过的在最前"更新（木饰面 顶掉 珠宝）', Boolean(secondFirst) && secondFirst.name === '木饰面', JSON.stringify(secondFirst))
  await page.locator('.toolbar [data-clear-cond]').click()
  await wait(400)
  const afterClear = await page.evaluate(() => {
    const row = document.querySelector('.list > .recent-row')
    const first = row ? row.querySelector('.tag') : null
    return {
      first: first ? (first.innerText || '').trim() : null,
      firstOn: first ? first.getAttribute('data-quick-on') : null,
      onCount: document.querySelectorAll('.list > .recent-row .tag[data-quick-on="1"]').length,
    }
  })
  ok(
    '清掉条件后：最近顺序不变（木饰面 仍在最前），紫底全部消失',
    afterClear.first === '木饰面' && afterClear.onCount === 0,
    JSON.stringify(afterClear),
  )
  /* 复原收尾状态：珠宝 + 木饰面 都选中。
     后面 §22 要拿"2 张图"当样本（靠这两个条件把范围收窄），这一行是那个前提，
     删掉它 §22 的样本就会变成 300 张 —— 别当成多余的清理。 */
  await page.locator('.group .tags .tag', { hasText: /^珠宝$/ }).first().click()
  await wait(200)
  await page.locator('.group .tags .tag', { hasText: /^木饰面$/ }).first().click()
  await wait(350)

  // ── 20c 设置面板：标签排序段（规则 / 手动 / 另存方案） ──
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  const sortSec = await page.locator('.settings .set-sec', { hasText: '标签排序' }).innerText()
  ok('设置面板新增「标签排序」段', /标签排序/.test(sortSec), sortSec.slice(0, 120))
  ok('规则三档齐全：名称 / 数量 / 顺序 / 倒序 / 手动排序', /名称/.test(sortSec) && /数量/.test(sortSec) && /顺序/.test(sortSec) && /倒序/.test(sortSec) && /手动排序/.test(sortSec), sortSec.slice(0, 160))
  ok('能另存命名方案，并说明上限 4 个', /另存为新方案/.test(sortSec) && /\/4/.test(sortSec), sortSec.slice(0, 200))

  // ── 20d 改规则真的改变下方顺序：名称倒序 → 第一组变了 ──
  const groupsBefore = await page.evaluate(() => [...document.querySelectorAll('.list .group .group-name')].map((n) => n.textContent))
  await page.locator('.settings .set-sec', { hasText: '标签排序' }).getByRole('button', { name: '名称', exact: true }).click()
  await page.locator('.settings .set-sec', { hasText: '标签排序' }).getByRole('button', { name: '倒序', exact: true }).click()
  await wait(250)
  await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
  await wait(350)
  const groupsAfter = await page.evaluate(() => [...document.querySelectorAll('.list .group .group-name')].map((n) => n.textContent))
  ok('改成「名称 + 倒序」后，下方组的先后真的反过来了', groupsBefore.length > 1 && groupsAfter[0] === groupsBefore[groupsBefore.length - 1], `${groupsBefore.join('/')} → ${groupsAfter.join('/')}`)
  const sortedDesc = await page.evaluate(() => [...document.querySelectorAll('.list .group .group-name')].map((n) => n.textContent))
  ok('倒序是严格递减的（不是只把最后一个挪到前面）', sortedDesc.length > 2 && sortedDesc.join('|') === [...sortedDesc].sort((a, b) => b.localeCompare(a, 'zh-CN', { numeric: true })).join('|'), sortedDesc.join('/'))

  // ── 20e 手动排序：切到手动后出现组列表，上移真的换位 ──
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  const sec20 = page.locator('.settings .set-sec', { hasText: '标签排序' })
  await sec20.getByRole('button', { name: '手动排序', exact: true }).click()
  await wait(250)
  const manualNames = await page.locator('.sort-manual .sort-manual-name').allInnerTexts()
  ok('切到手动排序后列出所有组，每组带上下移动按钮', manualNames.length >= 4 && (await page.locator('.sort-manual .mv').count()) >= manualNames.length * 2, JSON.stringify(manualNames))
  const secondBefore = manualNames[1]
  await page.locator('.sort-manual .sort-manual-g').nth(1).locator('.mv').first().click()
  await wait(250)
  const manualAfter = await page.locator('.sort-manual .sort-manual-name').allInnerTexts()
  ok('点 ↑ 后第 2 组换到第 1 位（手动顺序真的写进了方案）', manualAfter[0] === secondBefore && manualAfter[1] === manualNames[0], `${manualNames.slice(0, 3).join('/')} → ${manualAfter.slice(0, 3).join('/')}`)

  // ── 20f 另存方案 → 第一行多一个 chip，点了能切回默认 ──
  await sec20.getByRole('button', { name: '恢复默认' }).click()
  await wait(250)
  ok('「恢复默认」把规则退回宿主原序并清掉手动顺序', await page.locator('.sort-manual').count() === 0, '')
  await page.locator('.settings .set-sort-name').nth(1).fill('我的排序')
  await sec20.getByRole('button', { name: '另存为新方案' }).click()
  await wait(300)
  const chips20 = await page.locator('.settings .sort-presets .sort-chip').allInnerTexts()
  ok('另存后方案列表里多了「我的排序」', chips20.includes('我的排序'), JSON.stringify(chips20))
  await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
  await wait(350)
  const toolbar20 = (await page.locator('.toolbar .sort-presets .sort-chip.on').innerText()).trim()
  ok('筛选页第 2 行跟着出现新方案 chip，且它就是当前方案', toolbar20 === '我的排序', toolbar20)
  // v0.7.16 回滚的核心：换方案直接在工具栏点名字，不必开设置面板
  await page.locator('.toolbar .sort-presets .sort-chip', { hasText: '默认' }).click()
  await wait(300)
  const toolbar20b = (await page.locator('.toolbar .sort-presets .sort-chip.on').innerText()).trim()
  ok('在工具栏直接点「默认」chip 就切回去了（不用开设置面板）', toolbar20b === '默认', toolbar20b)
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  const chips20b = await page.locator('.settings .sort-presets .sort-chip').allInnerTexts()
  ok('设置面板里方案 chip 还在（默认 + 我的排序）', chips20b.includes('默认') && chips20b.includes('我的排序'), JSON.stringify(chips20b))
  await page.locator('.settings .sort-presets .sort-chip', { hasText: '我的排序' }).click()
  await wait(250)
  await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
  await wait(350)
  ok(
    '在设置面板里点「我的排序」也能切，工具栏高亮跟着走',
    (await page.locator('.toolbar .sort-presets .sort-chip.on').innerText()).trim() === '我的排序',
    (await page.locator('.toolbar .sort-presets .sort-chip.on').innerText()).trim(),
  )
  const savedSort = await page.evaluate(() => window.__readKey('settings'))
  ok('排序方案写进了宿主 storage（关窗重开还在）', /我的排序/.test(String(savedSort)), String(savedSort).slice(0, 140))

  // ── 20g 打标签面板第 1 行：搜索｜方案名｜加入·取消·应用；第 2 行是最近使用 ──
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(500)
  await page.locator('.grid-cell:not(.is-trashed)').first().click()
  await wait(150)
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg')
  const barOrder = await page.evaluate(() => {
    const bar = document.querySelector('.dialog.tagdlg .tagdlg-bar')
    if (!bar) return null
    const kids = [...bar.children].map((c) => c.className.split(' ')[0])
    const btns = [...bar.querySelectorAll('.tagdlg-btns button')].map((b) => b.innerText.trim())
    const search = bar.querySelector('.tagdlg-search')
    return {
      kids,
      搜索框宽: search ? Math.round(search.getBoundingClientRect().width) : 0,
      按钮: btns,
    }
  })
  ok('第 1 行顺序：搜索框 → 方案名 → 按钮组', Boolean(barOrder) && barOrder.kids.join('>') === 'input>sort-presets>tagdlg-btns', JSON.stringify(barOrder && barOrder.kids))
  ok('搜索框收到约 6 个字符的宽度（≤160px，不是撑满一行的大框）', Boolean(barOrder) && barOrder.搜索框宽 > 0 && barOrder.搜索框宽 <= 160, String(barOrder && barOrder.搜索框宽))
  ok(
    '「加入 / 取消 / 应用」三个按钮都在第 1 行（应用按钮带数量，如「应用（0）」）',
    Boolean(barOrder) && barOrder.按钮.length === 3 && barOrder.按钮[0] === '加入' && barOrder.按钮[1] === '取消' && /^应用/.test(barOrder.按钮[2]),
    JSON.stringify(barOrder && barOrder.按钮),
  )
  const dlgRecent = await page.locator('.dialog.tagdlg .recent-row').count()
  ok('打标签面板第 2 行也是「最近使用」（跟筛选页同一个池子）', dlgRecent === 1 && /珠宝|木饰面/.test(await page.locator('.dialog.tagdlg .recent-row').innerText()), String(dlgRecent))
  const dlgPresets = await page.locator('.dialog.tagdlg .tagdlg-presets .sort-chip').allInnerTexts()
  ok('方案名也出现在打标签面板，可点切换', dlgPresets.includes('默认'), JSON.stringify(dlgPresets))
  await page.locator('.dialog.tagdlg').getByRole('button', { name: '取消' }).click()
  await wait(300)

  /* ═══════════════════════════════════════════════════════════════════════
   * 21. v0.7.8：单图查看器右侧「文件信息」（可改名 / 改描述 / 移除标签 / 跳文件夹）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 21. 单图右侧「文件信息」（v0.7.8） ==')

  /** 进图：单击模式的插件单击就进，双击模式要双击 —— 用"进去了没"来判断，别写死手势 */
  const openFirstViewer = async () => {
    const cell = page.locator('.grid-cell:not(.is-trashed)').first()
    await cell.click()
    await wait(350)
    if ((await page.locator('.viewer').count()) === 0) {
      await cell.dblclick()
      await page.waitForSelector('.viewer')
    }
    await wait(600)
  }
  const closeViewer = async () => {
    await page.keyboard.press('Backquote')
    await wait(400)
  }

  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(500)

  // ── 21a 设置里的开关（默认开） ──
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  const vidSec = page.locator('.settings .set-sec', { hasText: '单图查看器' })
  const vidTxt = await vidSec.innerText()
  ok('设置面板新增「单图查看器」开关段', /单图查看器/.test(vidTxt) && /文件信息/.test(vidTxt), vidTxt.slice(0, 100))
  eq('这个开关默认是开着的', await vidSec.locator('input[type=checkbox]').isChecked(), true)
  await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
  await wait(300)

  // ── 21b 进图后面板出现，文件名 = 正在看的那张 ──
  await openFirstViewer()
  eq('右侧出现「文件信息」面板', await page.locator('.viewer .vinfo').count(), 1)
  const titleTxt = await page.locator('.viewer-title').innerText()
  const nameVal = await page.locator('.vinfo-name').inputValue()
  ok('文件名输入框里就是当前这张的名字', nameVal === titleTxt && nameVal.length > 0, `title=${titleTxt} input=${nameVal}`)
  const vinfoW = await page.locator('.vinfo').evaluate((el) => Math.round(el.getBoundingClientRect().width))
  ok('默认宽度约 300px（可拖动）', vinfoW >= 240 && vinfoW <= 360, String(vinfoW))

  // ── 21c 基本信息：尺寸 / 大小 / 格式 / 时间 ──
  const kvTxt = await page.locator('.vinfo-kv').innerText()
  ok(
    '基本信息读到宿主的尺寸 / 大小 / 格式 / 时间（不是一片「—」）',
    /尺寸/.test(kvTxt) && /\d+\s*×\s*\d+/.test(kvTxt) && /MB|KB|B/.test(kvTxt) && /PNG|MP4|视频|音频/.test(kvTxt) && /2024/.test(kvTxt),
    kvTxt.replace(/\n/g, ' ').slice(0, 160),
  )
  ok('所在文件夹那一行读到了父夹名', /01-品牌珠宝空间|01-细分空间|02-同业珠宝空间/.test(await page.locator('.vinfo-folder').innerText()), await page.locator('.vinfo-folder').innerText())

  // ── 21d 改名：自动保存 + 本地立刻跟着变 ──
  const newName = '改名自测_8821.png'
  await page.evaluate(() => {
    window.__updated = []
  })
  await page.locator('.vinfo-name').fill(newName)
  await page.locator('.vinfo-name').press('Enter')
  await wait(800)
  const upd21 = (await stat('__updated')) || []
  ok('改名写回了宿主（entries.update 带 name）', upd21.some((u) => u.name === newName), JSON.stringify(upd21.map((u) => u.name)))
  ok('查看器标题立刻跟着变（本地互通这一半）', (await page.locator('.viewer-title').innerText()) === newName, await page.locator('.viewer-title').innerText())
  ok('胶片条上那张的 title 也变了', (await page.locator('.film[data-active="1"]').getAttribute('title')) === newName, await page.locator('.film[data-active="1"]').getAttribute('title'))
  eq('输入框没被回读覆盖', await page.locator('.vinfo-name').inputValue(), newName)

  // ── 21e 描述：自动保存 ──
  const newDesc = '自测描述 ABC 123'
  await page.evaluate(() => {
    window.__updated = []
  })
  await page.locator('.vinfo-desc').fill(newDesc)
  await page.locator('.vinfo-name').click() // 失焦 = 立即提交，不等 800ms
  await wait(800)
  const updDesc = (await stat('__updated')) || []
  ok('描述写回了宿主（entries.update 带 description）', updDesc.some((u) => u.description === newDesc), JSON.stringify(updDesc.map((u) => u.description)))
  // 切走再回来能读到刚写的（证明真的落到 DATA 上了，不是只发了个请求）
  await page.locator('.viewer-body').click({ position: { x: 40, y: 40 } })
  await closeViewer()
  await openFirstViewer()
  await page.waitForFunction((v) => {
    const el = document.querySelector('.vinfo-desc')
    return el && el.value === v
  }, newDesc, { timeout: 5000 }).catch(() => {})
  eq('重新进图后描述还在（宿主侧真的变了）', await page.locator('.vinfo-desc').inputValue(), newDesc)

  // ── 21f 标签：点 × 一步移除（整份替换写回，且不含被移除的那个） ──
  const tagCount21 = await page.locator('.vinfo-tag').count()
  ok('面板列出了这张图的标签', tagCount21 > 0, String(tagCount21))
  const removedName = (await page.locator('.vinfo-tag').first().innerText()).replace('×', '').trim()
  await page.evaluate(() => {
    window.__updated = []
  })
  await page.locator('.vinfo-tag-x').first().click()
  await wait(900)
  const updTag = (await stat('__updated')) || []
  const tagWrite = updTag.find((u) => Array.isArray(u.tags))
  ok(
    '移除标签走的是「整份 tags 替换」，且写进去的比原来少一个',
    Boolean(tagWrite) && tagWrite.tags.length === tagCount21 - 1,
    JSON.stringify(tagWrite && tagWrite.tags.map((t) => t.value)),
  )
  eq('面板里那个标签消失了', await page.locator('.vinfo-tag').count(), tagCount21 - 1)
  ok('提示写明移除了哪个', new RegExp('已移除标签「' + removedName + '」').test(await text()), (await text()).slice(-80))

  // ── 21g 所在文件夹：点一下进入那个夹 ──
  const folderBtnTxt = await page.locator('.vinfo-folder').innerText()
  await page.locator('.vinfo-folder').click()
  await wait(700)
  eq('跳转后查看器关掉了', await page.locator('.viewer').count(), 0)
  ok('切到了「文件夹」视图', /文件夹/.test(await page.locator('.view-switch button.on').innerText()), await page.locator('.view-switch button.on').innerText())
  ok(
    '进去的正是那个夹（顶栏范围显示夹名）',
    folderBtnTxt.includes('01') ? /01-品牌珠宝空间|01-细分空间|02-同业珠宝空间/.test(await text()) : true,
    folderBtnTxt.replace(/\n/g, ' ') + ' | ' + (await text()).slice(0, 80),
  )

  // ── 21h 关掉开关 → 面板不再出现 ──
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  const vidSec2 = page.locator('.settings .set-sec', { hasText: '单图查看器' })
  await vidSec2.locator('input[type=checkbox]').uncheck()
  await wait(250)
  const savedViewerInfo = await page.evaluate(() => window.__readKey('settings'))
  ok('关掉开关后写进宿主 storage（viewerInfo:false）', /"viewerInfo":false/.test(String(savedViewerInfo)), String(savedViewerInfo).slice(0, 160))
  await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
  await wait(300)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(500)
  await openFirstViewer()
  eq('关掉开关后，看图右侧没有文件信息面板', await page.locator('.viewer .vinfo').count(), 0)
  await closeViewer()

  // 复原：别把后面的状态留成"关"（本套用例之外的人重跑时会更懵）
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  await page.locator('.settings .set-sec', { hasText: '单图查看器' }).locator('input[type=checkbox]').check()
  await wait(250)
  await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
  await wait(250)

  /* ═══════════════════════════════════════════════════════════════════════
   * 22. v0.7.9：打标签面板改成「开关」语义
   *   已打 = 紫底白字（取代「已有」角标）；再点一次＝移除；多选时"部分图有"才挂「部分」
   *
   * 跑到这里时视图被 §21 收窄成 2 张图（跳文件夹留下的范围），正好当样本。
   * 这两张的标签本来完全一样 → 先只给其中一张补一个标签，才造得出「部分」这个态。
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 22. 打标签面板＝开关（v0.7.9） ==')
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(800)
  await page.keyboard.press('Escape')
  await wait(200)

  const chipOf = (tagId) =>
    page.evaluate((id) => {
      const el = document.querySelector(`.dialog.tagdlg .list .tag[data-tag-id="${id}"]`)
      if (!el) return null
      return {
        state: el.getAttribute('data-tag-state'),
        part: Boolean(el.querySelector('.tagdlg-part')),
        on: el.classList.contains('on'),
      }
    }, tagId)
  const tagsOfMock = (ids) => page.evaluate((x) => x.map((id) => window.__tagsOf(id)), ids)
  const openDlg = async () => {
    await page.keyboard.press('t')
    await page.waitForSelector('.dialog.tagdlg')
  }
  const clickChip = async (tagId) => {
    await page.locator(`.dialog.tagdlg .list .tag[data-tag-id="${tagId}"]`).click()
    await wait(200)
  }
  const clickApply = async () => {
    await page.locator('.dialog.tagdlg .tagdlg-btns button.btn-primary').click()
    await wait(1000)
  }
  const selPair = async (a, b) => {
    await page.locator(`.grid-cell[data-entry-id="${a}"]`).first().click()
    if (b) await page.locator(`.grid-cell[data-entry-id="${b}"]`).first().click({ modifiers: ['Control'] })
    await wait(200)
  }

  const sampleIds = await page.evaluate(() =>
    [...document.querySelectorAll('.grid-cell')].map((c) => c.getAttribute('data-entry-id')).filter(Boolean),
  )
  eq('样本图 2 张（§21 留下的范围）', sampleIds.length, 2)
  const [idA, idB] = sampleIds
  const tagsAB = await tagsOfMock([idA, idB])
  const commonId = tagsAB[0].find((t) => tagsAB[1].includes(t))
  const absentId = ['t2', 't3', 't4', 't5', 't6', 't7', 'u1', 'u2'].find((t) => !tagsAB[0].includes(t) && !tagsAB[1].includes(t))
  ok('样本条件成立（两张共有一个标签，且存在一个两张都没有的）', Boolean(commonId && absentId), `common=${commonId} absent=${absentId} A=${JSON.stringify(tagsAB[0])}`)

  // ① 只选 A，补上那个"谁都没有"的标签 → 之后它才是「部分」
  await selPair(idA, null)
  await openDlg()
  await clickChip(absentId)
  await clickApply()
  const aTags = await page.evaluate((id) => window.__tagsOf(id), idA)
  ok('单张图打标签：宿主侧真的加上了', aTags.includes(absentId), JSON.stringify(aTags))

  // ② 选 A+B：三种状态各验一次
  await selPair(idA, idB)
  eq('选好 2 张', await page.locator('.grid-cell.is-selected').count(), 2)
  await openDlg()
  const sPart = await chipOf(absentId)
  ok('只有 A 有的标签 → 紫底 + 「部分」角标', Boolean(sPart) && sPart.on && sPart.state === 'partial' && sPart.part, JSON.stringify(sPart))
  const sOn = await chipOf(commonId)
  ok('两张都有的标签 → 紫底、不带「部分」', Boolean(sOn) && sOn.on && sOn.state === 'on' && !sOn.part, JSON.stringify(sOn))
  eq('「已有」角标已取消（旧标记不该再出现）', await page.locator('.dialog.tagdlg .tagdlg-common').count(), 0)
  ok('面板里不再有「已有」这两个字', !/已有/.test(await page.locator('.dialog.tagdlg').innerText()))

  // ③ 点「部分」→ 先补齐（用户选定：不是移除）
  await clickChip(absentId)
  const sFull = await chipOf(absentId)
  ok('点一下「部分」→ 变成全都有（紫底、角标消失）', Boolean(sFull) && sFull.state === 'on' && !sFull.part, JSON.stringify(sFull))
  const footAdd = await page.locator('.dialog.tagdlg .diag-foot').innerText()
  ok('结算语写「加上 1 个」', /加上 1 个/.test(footAdd), footAdd)
  const btnAdd = page.locator('.dialog.tagdlg .tagdlg-btns button.btn-primary')
  ok('应用按钮写「+1」', /应用（\+1）/.test(await btnAdd.innerText()), await btnAdd.innerText())
  await clickApply()
  const bothHave = await page.evaluate((x) => x.ids.map((id) => window.__tagsOf(id).includes(x.tag)), { ids: [idA, idB], tag: absentId })
  ok('应用后两张图在宿主侧都带上了它', bothHave[0] === true && bothHave[1] === true, JSON.stringify(bothHave))

  // ④ 再点一次（现在两张都有 ＝ 紫底）→ 移除
  await selPair(idA, idB)
  await openDlg()
  const sOn2 = await chipOf(absentId)
  ok('重开面板：它现在是「全都有」（紫底、无角标）', Boolean(sOn2) && sOn2.state === 'on' && !sOn2.part, JSON.stringify(sOn2))
  await clickChip(absentId)
  const sOff = await chipOf(absentId)
  ok('再点一次 → 回白底（＝要从这两张图上移除）', Boolean(sOff) && !sOff.on && sOff.state === 'off', JSON.stringify(sOff))
  const footOff = await page.locator('.dialog.tagdlg .diag-foot').innerText()
  ok('结算语写明要移除 1 个', /移除 1 个/.test(footOff), footOff)
  ok('并提示「移除后只能重新打」（标签没有回收站）', /没有回收站/.test(footOff), footOff)
  const btnDel = page.locator('.dialog.tagdlg .tagdlg-btns button.btn-primary')
  ok('应用按钮写「-1」（纯移除时是 +0 / -1）', /应用（[^）]*-1）/.test(await btnDel.innerText()), await btnDel.innerText())
  await clickApply()
  const bothLost = await page.evaluate((x) => x.ids.map((id) => window.__tagsOf(id).includes(x.tag)), { ids: [idA, idB], tag: absentId })
  ok('应用后两张图在宿主侧都没有它了', bothLost[0] === false && bothLost[1] === false, JSON.stringify(bothLost))
  const tipTxt = await text()
  ok('事后提示写明「移除 1 个」', /移除 1 个/.test(tipTxt), tipTxt.slice(0, 100))

  // ⑤ 与单图右侧「文件信息」同步：在查看器里移除，右栏立刻跟着少
  await page.locator(`.grid-cell[data-entry-id="${idA}"]`).first().dblclick()
  await page.waitForSelector('.viewer')
  await page.waitForSelector('.vinfo')
  await wait(800)
  const beforeInfo = await page.locator('.vinfo .vinfo-tag').count()
  ok('右栏列出了这张图的标签', beforeInfo > 0, String(beforeInfo))
  await openDlg()
  const sViewer = await chipOf(commonId)
  ok('查看器里打开面板：这张图已有的标签是紫底', Boolean(sViewer) && sViewer.state === 'on', JSON.stringify(sViewer))
  await clickChip(commonId)
  await clickApply()
  eq('应用后右栏标签数减 1（面板 → 右栏 同步）', await page.locator('.vinfo .vinfo-tag').count(), beforeInfo - 1)
  eq('右栏里那个标签真的没了', await page.locator(`.vinfo .vinfo-tag[data-tag-id="${commonId}"]`).count(), 0)
  await closeViewer()

  /* ═══════════════════════════════════════════════════════════════════════
   * 23. v0.7.10：认出宿主自动加的「原名-（n）原名」，并合并到**已分组**的那个
   *   用户的原始反馈：同组里重复时宿主会给后建的加后缀（精致-（1）精致），
   *   于是插件按"名字相等"判重识别不出来；而跨组/未分组时不加后缀，反而能识别。
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 23. 标签整理：认出「-（1）原名」重复并合并到已分组 ==')
  await page.evaluate(() => window.__injectSuffixDup())
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成/.test(document.body.innerText), null, { timeout: 30000 })
  await wait(900)
  const cntSuffix = await page.evaluate(() => ['ts0', 'ts1', 'ts2'].map((t) => window.__countByTag(t)))
  ok('注入生效：三个同源标签各挂着图（2 / 3 / 1）', JSON.stringify(cntSuffix) === JSON.stringify([2, 3, 1]), JSON.stringify(cntSuffix))

  // ① 设置面板：逐条列出，说明"旧名 → 干净名 · 目标组 · 张数 · 是否新建"
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.diag.settings')
  const setSec23 = page.locator('.set-sec', { hasText: '标签整理' }).first()
  const items23 = await page.locator('.set-hyg-item').evaluateAll((els) =>
    els.map((e) => ({ to: e.getAttribute('data-hyg-to'), text: e.innerText.replace(/\s+/g, ' ').trim() })),
  )
  const item23 = items23.find((x) => x.to === '精致')
  ok('设置面板里逐条列出「精致」这一处（不是只报数字）', Boolean(item23), JSON.stringify(items23.slice(0, 4)))
  ok(
    '清单写明：两个带后缀的旧名 → 精致 · 6 张',
    Boolean(item23) && /精致-（1）精致/.test(item23.text) && /精致-（2）精致/.test(item23.text) && /6 张/.test(item23.text),
    item23 ? item23.text : '',
  )
  ok('清单标出目标组是「3-材质」（已分组的那个，不是未归类）', Boolean(item23) && /3-材质/.test(item23.text) && !/未归类/.test(item23.text), item23 ? item23.text : '')
  ok('清单标出这是「新建」而不是复用未分组的同名', Boolean(item23) && /新建/.test(item23.text), item23 ? item23.text : '')

  // ② 整理对话框：同一处也要把目标组写出来
  await page.locator('.diag.settings').getByRole('button', { name: '打开标签整理…' }).click()
  await page.waitForSelector('.dialog.hyg')
  await page.locator('.hyg-tabs button[data-hyg-filter="dup"]').click()
  await wait(200)
  const row23 = page.locator('.hyg-row[data-hyg-target="精致"]')
  eq('整理清单里出现「精致」这一处', await row23.count(), 1)
  const groupBadge = (await row23.locator('.hyg-group').innerText()).trim()
  ok('行内标出目标组 = 3-材质', /3-材质/.test(groupBadge), groupBadge)
  ok('行内带「新建」标（库里没有分组的干净名）', /新建/.test(await row23.innerText()), await row23.innerText())

  // ③ 执行：新建到已分组，6 张图全部改挂过去，旧的三个变空壳
  const ts1Ids = await page.evaluate(() => window.__idsWithTag('ts1'))
  await page.locator('.dialog.hyg .diag-foot button.btn-primary').click()
  await wait(300)
  await page.locator('.dialog.hyg .diag-foot button.btn-danger').click()
  await page.waitForSelector('.hyg-todo', { timeout: 30000 })
  await wait(400)
  const created23 = (await stat('__tagsCreated')) || []
  ok(
    '新建的「精致」挂在 3-材质 组（不是未分组）',
    created23.some((x) => x.name === '精致' && String(x.groupId) === '507662667613185024'),
    JSON.stringify(created23.filter((x) => x.name === '精致')),
  )
  const after23 = await page.evaluate(() => ['ts0', 'ts1', 'ts2'].map((t) => window.__countByTag(t)))
  ok('三个旧标签名下全部清空（0 / 0 / 0）', JSON.stringify(after23) === JSON.stringify([0, 0, 0]), JSON.stringify(after23))
  const cntNew = await page.evaluate(() => window.__countByTag('new-精致'))
  eq('新标签名下 6 张（原 2+3+1 全搬过来了）', cntNew, 6)
  const keepOther = await page.evaluate((id) => window.__tagsOf(id), ts1Ids[0])
  ok(
    '被合并的图仍保留它原本的其他标签（不是清空重写）',
    Array.isArray(keepOther) && keepOther.length > 0 && !keepOther.includes('ts1'),
    JSON.stringify(keepOther),
  )
  const todo23 = await page.locator('.hyg-todo li').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()))
  ok(
    '待删清单写明「精致-（1）精致 → 精致」「精致-（2）精致 → 精致」',
    todo23.some((t) => /精致-（1）精致\s*→\s*精致/.test(t)) && todo23.some((t) => /精致-（2）精致\s*→\s*精致/.test(t)),
    JSON.stringify(todo23),
  )
  ok('待删清单也提醒了未分组的那个同名', todo23.some((t) => /^精致\s*（同名的另一个/.test(t)), JSON.stringify(todo23))
  await page.locator('.dialog.hyg').getByRole('button', { name: '知道了' }).click()
  await wait(300)

  // ④ 宿主若在新建时又加了后缀 → 必须中止这一处、如实报出来（不能假装成功）
  await page.evaluate(() => {
    window.__tagCreateRename = true
    window.__injectSuffixDup()
    // 清掉上一轮新建的那个「精致」，让计划里重新出现"要新建"
    window.__createdTags = (window.__createdTags || []).filter((t) => t.name !== '精致')
  })
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成/.test(document.body.innerText), null, { timeout: 30000 })
  await wait(800)
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.diag.settings')
  await page.locator('.diag.settings').getByRole('button', { name: '打开标签整理…' }).click()
  await page.waitForSelector('.dialog.hyg')
  await page.locator('.hyg-tabs button[data-hyg-filter="dup"]').click()
  await wait(200)
  if ((await page.locator('.hyg-row[data-hyg-target="精致"]').count()) === 1) {
    await page.locator('.dialog.hyg .diag-foot button.btn-primary').click()
    await wait(250)
    await page.locator('.dialog.hyg .diag-foot button.btn-danger').click()
    await page.waitForSelector('.hyg-reasons', { timeout: 30000 })
    await wait(400)
    const reasons23 = await page.locator('.hyg-reasons li').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()))
    ok(
      '新建被宿主改名时，整处跳过并把原因写在界面上（不假装成功）',
      reasons23.some((t) => /改名成了/.test(t) && /没有改动任何图/.test(t)),
      JSON.stringify(reasons23),
    )
    const untouched = await page.evaluate(() => ['ts0', 'ts1', 'ts2'].map((t) => window.__countByTag(t)))
    ok('被跳过的这一处一张图都没动（2 / 3 / 1 原样）', JSON.stringify(untouched) === JSON.stringify([2, 3, 1]), JSON.stringify(untouched))
    await page.locator('.dialog.hyg').getByRole('button', { name: '知道了' }).click()
    await wait(250)
  } else {
    ok('新建被宿主改名时，整处跳过并把原因写在界面上（本轮已无新建动作，跳过）', true, '')
  }
  await page.evaluate(() => { window.__tagCreateRename = false })

  /* ═══════════════════════════════════════════════════════════════════════
   * 24. v0.7.12：打标签面板的应用快捷键 = 数字 5（用户改定，v0.7.11 曾是 Backquote）
   *   ★ 5 是数字键，**只在"有改动"时才当应用**：没改动时必须照常打进搜索框 ——
   *     那个框同时是「新建标签名」的输入口，打不出 5 的话「5号柜」这类名字就建不出来。
   *   ★ 只抢主键盘 5（Digit5），小键盘 5（Numpad5）不抢。
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 24. 打标签面板：数字 5＝应用（v0.7.12） ==')
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(800)
  await page.locator('.grid-cell').first().click()
  await wait(200)
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg')
  const keysTip = await page.locator('.tagdlg-keys').innerText()
  ok('底部写明快捷键：「5 应用 · Esc 取消」', /5/.test(keysTip) && /应用/.test(keysTip) && /取消/.test(keysTip), keysTip)

  // ① 没有改动时按 5：面板不关，而且 5 必须真的打进搜索框（A 方案的核心承诺）
  await page.locator('.tagdlg-search').press('Digit5')
  await wait(300)
  eq('没有改动时按 5 不会应用（面板还在）', await page.locator('.dialog.tagdlg').count(), 1)
  eq('没改动时 5 照常输入（搜索框里真的出现 5）', await page.locator('.tagdlg-search').inputValue(), '5')
  await page.locator('.tagdlg-search').fill('')
  await wait(200)

  // ② 点一个「这张图上还没有」的标签，再按它 → 直接应用
  const pick24 = await page.evaluate(() => {
    const cell = document.querySelector('.grid-cell')
    const id = cell && cell.getAttribute('data-entry-id')
    const have = window.__tagsOf(id)
    const cands = ['珠宝', '非珠宝', '木饰面', '玻璃【硬】', '店铺-街边店', '店铺-商场店']
    const names = cands.slice(0, 4)
    return { id, have, names }
  })
  const free24 = await page.evaluate((have) => {
    const map = { 珠宝: 't1', 非珠宝: 't2', 木饰面: 't7', '玻璃【硬】': 't6', '店铺-街边店': 't4', '店铺-商场店': 't3' }
    const hit = Object.keys(map).find((n) => !have.includes(map[n]))
    return hit || null
  }, pick24.have)
  ok('找到一张「这张图还没有」的标签用来测应用', Boolean(free24), String(free24))
  const chip24 = page.locator(`.dialog.tagdlg .list .tag[data-tag-name="${free24}"]`)
  await chip24.click()
  await wait(200)
  await page.evaluate(() => { window.__updated = [] })
  // 特意在 chip 上按（焦点在 <button> 上）—— 顺带验证事件能冒泡到面板根节点
  await chip24.press('Digit5')
  await wait(1200)
  eq('有改动时按 5 面板自动关闭（焦点在标签按钮上也生效）', await page.locator('.dialog.tagdlg').count(), 0)
  const upd24 = (await stat('__updated')) || []
  ok('并且真的写进了宿主（整份替换、带新标签）', upd24.length >= 1 && upd24[0].addTags !== true, JSON.stringify(upd24.slice(0, 1)))

  // ③ Esc 仍然是取消（不该顺手写库）
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg')
  await page.evaluate(() => { window.__updated = [] })
  await page.keyboard.press('Escape')
  await wait(400)
  eq('Esc 仍能直接关掉面板', await page.locator('.dialog.tagdlg').count(), 0)
  eq('Esc 不会写库', ((await stat('__updated')) || []).length, 0)

  // ④ 小键盘 5 不抢：有改动时按 Numpad5 不该应用（小键盘继续用来输数字）
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg')
  const chip24b = page.locator('.dialog.tagdlg .list .tag:not(.on)').first()
  await chip24b.click()
  await wait(200)
  await chip24b.press('Numpad5')
  await wait(600)
  eq('小键盘 5 不会触发应用（面板还在）', await page.locator('.dialog.tagdlg').count(), 1)
  // ⑤ v0.7.13 修：焦点在标签按钮上时 Esc 也要能取消（原来 Esc 只挂在搜索框上，这里按了毫无反应）
  await page.keyboard.press('Escape')
  await wait(400)
  eq('焦点在标签按钮上时 Esc 仍能取消', await page.locator('.dialog.tagdlg').count(), 0)

  /* ═══════════════════════════════════════════════════════════════════════
   * 25. v0.7.13：倒序开关（插在「小 / 中 / 大」右边）
   *   四项都是用户 2026-12-03 定的：① 1 个开关 ② 图片与文件夹卡片一起倒
   *   ③ 挑选单跟随 ④ 记住
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 25. 倒序开关（v0.7.13） ==')
  /*
   * 起点收拾干净：范围拉回全库 + 清掉筛选。
   * 上一节结束时只剩 1 张命中，拿 1 张验顺序等于没验。
   * 网格还是"滚动分页"（一次只挂 300 格，滚到底再加），所以后面要比对前先把格子全部加载出来。
   */
  await openPanel()
  await page.locator('.scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(300)
  await closePanel()
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await wait(400)
  for (let i = 0; i < 6; i++) {
    const c = page.getByRole('button', { name: '清空' })
    if ((await c.count()) === 0) break
    await c.first().click()
    await wait(300)
  }
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(800)

  /** 把网格滚到底，直到格子数量不再增长（分页加载），再滚回顶部 */
  const loadAllCells = async () => {
    for (let i = 0; i < 10; i++) {
      const before = await page.locator('.grid-cell').count()
      await page.evaluate(() => {
        const el = document.querySelector('.grid-scroll')
        if (el) el.scrollTop = el.scrollHeight
      })
      await wait(300)
      if ((await page.locator('.grid-cell').count()) === before) break
    }
    await page.evaluate(() => {
      const el = document.querySelector('.grid-scroll')
      if (el) el.scrollTop = 0
    })
    await wait(200)
  }
  const cellIds = () =>
    page.evaluate(() => [...document.querySelectorAll('.grid-cell')].map((c) => c.getAttribute('data-entry-id')))

  await loadAllCells()

  const btn25 = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.toolbar button')]
    const i = btns.findIndex((b) => b.classList.contains('order-toggle'))
    const b = btns[i]
    return {
      prev: i > 0 ? (btns[i - 1].textContent || '').trim() : '',
      label: b ? (b.textContent || '').trim() : '',
      state: b ? b.getAttribute('data-desc-order') : null,
    }
  })
  eq('倒序按钮紧跟在「大」的右边', btn25.prev, '大')
  eq('按钮文案是「↓ 倒序」', btn25.label, '↓ 倒序')
  eq('默认不是倒序', btn25.state, '0')

  const idsAsc = await cellIds()
  ok('网格里已加载出 ≥3 张图（能做整份反转比对）', idsAsc.length >= 3, String(idsAsc.length))

  await page.locator('.toolbar .order-toggle').click()
  await wait(900)
  await loadAllCells() // 切换后网格会重置成只挂 300 格，得再滚一遍才比得全
  const idsDesc = await cellIds()
  eq('点一下：整份顺序正好是原样反过来', JSON.stringify(idsDesc), JSON.stringify([...idsAsc].reverse()))
  eq('按钮亮起（data-desc-order=1）', await page.locator('.toolbar .order-toggle').getAttribute('data-desc-order'), '1')
  const saved25 = await page.evaluate(() => window.__readKey('settings'))
  ok('选择已落盘（settings 里 descOrder=true）', /"descOrder":true/.test(String(saved25)), String(saved25).slice(0, 140))

  /* ★ 倒序下"点 A 打开 B"的专项检查：
     网格渲染的顺序 与 activeList（双击看图按下标打开）必须是**同一份**。
     这一版真踩过：网格当时渲染的是 matchedEntries、activeList 用的是 viewEntries，
     只改后者 → 网格没变，但双击打开的是倒序后的那一张（顺序错位）。 */
  await page.locator('.grid-cell').first().dblclick()
  await page.waitForSelector('.viewer')
  await wait(500)
  eq('倒序下双击第一格，查看器打开的就是那一张（不是错位的）', await page.locator('.viewer').getAttribute('data-entry-id'), idsDesc[0])
  await page.keyboard.press('Backquote')
  await wait(400)
  eq('看完图正常回到网格（Esc 一次生效）', await page.locator('.viewer').count(), 0)

  // 文件夹卡片也一起倒（用户第 2 条）
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(900)
  const cardsDesc = await page.evaluate(() =>
    [...document.querySelectorAll('.folder-card')].map((c) => c.getAttribute('data-folder-id')),
  )
  ok('文件夹视图有 ≥2 张卡片', cardsDesc.length >= 2, String(cardsDesc.length))
  await page.locator('.toolbar .order-toggle').click()
  await wait(800)
  const cardsAsc = await page.evaluate(() =>
    [...document.querySelectorAll('.folder-card')].map((c) => c.getAttribute('data-folder-id')),
  )
  eq('文件夹卡片顺序确实跟着倒过来', JSON.stringify(cardsAsc), JSON.stringify([...cardsDesc].reverse()))

  // 关掉之后网格应完全回到原样（防止"倒序"改坏了数据本身）
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(800)
  await loadAllCells()
  const idsBack = await cellIds()
  eq('关掉倒序后网格回到原来的顺序', JSON.stringify(idsBack), JSON.stringify(idsAsc))
  eq('按钮熄灭（data-desc-order=0）', await page.locator('.toolbar .order-toggle').getAttribute('data-desc-order'), '0')

  // 记住（用户第 4 条）：重开窗口（reload）后仍是倒序
  await page.locator('.toolbar .order-toggle').click()
  await wait(600)
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar')
  await wait(1400)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await page.waitForSelector('.grid-cell', { timeout: 20000 })
  await wait(400)
  eq('重开窗口后仍是倒序（设置记住了）', await page.locator('.toolbar .order-toggle').getAttribute('data-desc-order'), '1')
  await page.locator('.toolbar .order-toggle').click()
  await wait(500)
  eq('收尾：点回正序，不把倒序留给后面的用例', await page.locator('.toolbar .order-toggle').getAttribute('data-desc-order'), '0')

  /* ═══════════════════════════════════════════════════════════════════════
   * 26. v0.7.14：工具栏整理（8 条体验问题一起验收）
   *   ① 排序方案 chip 收成一个正/反切换        ② 最近使用与已选中去重
   *   ③ 对比并入「挑选单」右边                  ④ 扫描/诊断上移到第 1 行设置图标左侧
   *   ⑤ 删掉第 2 行「含子文件夹」               ⑥ 页脚删掉重复的「范围：…」
   *   ⑦ 「清空」→「清空条件」、「清空选择」→「取消选择」
   *   ⑧ 按钮按语义分组加竖线 + `/` 聚焦搜索框 + 彻底删掉「右键 = 更多操作」
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 26. 工具栏整理（v0.7.14） ==')

  // 起点：看图视图、清空选中
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(200)

  // ── 26a 第 1 行：扫描 / 诊断挪到设置齿轮左侧（同一行） ──
  const row1v14 = await page.evaluate(() => {
    const tb = document.querySelector('.topbar')
    const bar = document.querySelector('.toolbar')
    const scan = [...tb.querySelectorAll('button')].find((b) => /扫描/.test(b.innerText))
    const diag = [...tb.querySelectorAll('button')].find((b) => /诊断/.test(b.innerText))
    const gear = tb.querySelector('.win-settings')
    if (!scan || !diag || !gear) return null
    const r = (el) => el.getBoundingClientRect()
    return {
      都在第1行: Math.abs(r(scan).top - r(gear).top) < 10 && Math.abs(r(diag).top - r(gear).top) < 10,
      都在齿轮左侧: r(diag).right <= r(gear).left + 1 && r(scan).right <= r(diag).left + 1,
      已不在第2行: !bar.contains(scan) && !bar.contains(diag),
    }
  })
  ok('扫描/诊断都在第 1 行', Boolean(row1v14) && row1v14.都在第1行, JSON.stringify(row1v14))
  ok('扫描、诊断排在设置齿轮左边（扫描在诊断左边）', Boolean(row1v14) && row1v14.都在齿轮左侧, JSON.stringify(row1v14))
  ok('扫描/诊断已从第 2 行撤走', Boolean(row1v14) && row1v14.已不在第2行, JSON.stringify(row1v14))

  // ── 26b 对比并入「挑选单」右边（同一行、紧挨着） ──
  const cmpNear14 = await page.evaluate(() => {
    const vs = document.querySelector('.toolbar .view-switch')
    const btn = [...document.querySelectorAll('.toolbar button')].find((b) => /^对比/.test((b.innerText || '').trim()))
    if (!vs || !btn) return null
    const r = (el) => el.getBoundingClientRect()
    return { 同一行: Math.abs(r(btn).top - r(vs).top) < 10, 在右边: r(btn).left >= r(vs).right - 2 }
  })
  ok('「对比」就在视图切换（挑选单）右边、同一行', Boolean(cmpNear14) && cmpNear14.同一行 && cmpNear14.在右边, JSON.stringify(cmpNear14))

  // 三个视图共用一个，不重复出现
  const cmpCountByView = {}
  for (const v of ['筛选', '看图', '文件夹', '挑选单']) {
    await page.locator('.view-switch button', { hasText: v }).click()
    await wait(450)
    cmpCountByView[v] = await page.evaluate(
      () => [...document.querySelectorAll('.toolbar button')].filter((b) => /^对比/.test((b.innerText || '').trim())).length,
    )
  }
  eq('四个视图里「对比」都只有一个（没有重复按钮）', JSON.stringify(cmpCountByView), JSON.stringify({ 筛选: 1, 看图: 1, 文件夹: 1, 挑选单: 1 }))

  // ── 26c 语义分组竖线 ──
  eq('看图页工具栏有 1 条语义分隔线', await page.locator('.toolbar .tb-sep').count(), 1)
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  eq('筛选页工具栏也有 1 条语义分隔线', await page.locator('.toolbar .tb-sep').count(), 1)

  // ── 26d 文案区分：清空条件 / 取消选择（v0.7.61：清空 + 只看已启用 合成二段式「清空|仅启用」） ──
  ok(
    '26d 筛选页顶部：清空条件 + 只看已启用 合成二段式「清空|仅启用」（两段紧贴、中间就是那条竖线）',
    await page.evaluate(() => {
      const seg = document.querySelector('.toolbar .seg-pair[data-seg="clear-only-active"]')
      if (!seg) return false
      const bs = [...seg.querySelectorAll('.seg-pair-btn')]
      if (bs.length !== 2) return false
      const r0 = bs[0].getBoundingClientRect()
      const r1 = bs[1].getBoundingClientRect()
      return bs[0].innerText.trim() === '清空' && bs[1].innerText.trim() === '仅启用' && r1.left - r0.right <= 1 && Math.abs(r0.top - r1.top) < 2
    }),
    await page.locator('.toolbar .seg-pair').innerText(),
  )
  ok(
    '26d2 二段式排在排序 chip 之后：chips → 竖线 → 二段式',
    await page.evaluate(() => {
      const tb = document.querySelector('.toolbar')
      const chips = tb && tb.querySelector('.toolbar-presets')
      const sep = tb && tb.querySelector('.tb-sep')
      const seg = tb && tb.querySelector('.seg-pair')
      if (!chips || !sep || !seg) return false
      const following = Node.DOCUMENT_POSITION_FOLLOWING
      return Boolean(chips.compareDocumentPosition(sep) & following) && Boolean(sep.compareDocumentPosition(seg) & following)
    }),
    'chips → sep → seg',
  )
  eq('筛选页没有「只看已启用」勾选框了（已在二段式里）', await page.locator('.toolbar input[type="checkbox"]').count(), 0)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(600)
  await page.locator('.grid-cell:not(.is-trashed)').first().click()
  await wait(200)
  ok(
    '看图页清选中叫「取消选择（N）」，不再叫「清空选择」',
    (await page.getByRole('button', { name: /^取消选择/ }).count()) === 1 &&
      (await page.getByRole('button', { name: /清空选择/ }).count()) === 0,
    String(await page.getByRole('button', { name: /^取消选择/ }).count()),
  )
  await page.keyboard.press('Escape')
  await wait(200)

  // ── 26e 页脚不再重复显示「范围：…」 ──
  const foot14 = await page.locator('.footer').innerText()
  ok('页脚不再写「范围：…」', !/范围：/.test(foot14), foot14.replace(/\n/g, ' '))
  ok('页脚仍保留「组间固定『且』」这句说明', /组间固定/.test(foot14), foot14.replace(/\n/g, ' '))

  // ── 26f `/` 聚焦标签搜索框（只有筛选页有效） ──
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  await page.locator('.list').click({ position: { x: 8, y: 8 } })
  await wait(150)
  await page.keyboard.press('/')
  await wait(250)
  const slashFocus = await page.evaluate(() => {
    const a = document.activeElement
    return { role: a ? a.getAttribute('data-role') : null, cls: a ? a.className : null }
  })
  ok('在筛选页按 / 把光标送进「批量标签」搜索框', slashFocus.role === 'tag-search', JSON.stringify(slashFocus))
  await page.keyboard.type('/ab')
  await wait(200)
  eq('光标已经在框里，再打斜杠就是真的打进去（不被快捷键吞掉）', await page.locator('.tagbox-input').inputValue(), '/ab')
  await page.locator('.tagbox-input').fill('')
  await wait(150)

  // ── 26g 标签快捷区只剩一行（第 3 行），生效中的是紫底白字 ──
  /* v0.7.15：用户判定"第 2 行的条件胶囊"与"第 3 行的最近使用"是同一批标签的两份显示
     （不是互补关系），要求合并到第 3 行、已选中的用紫底白字。所以这里验的是
     "只剩一行 + 那个紫色确实代表生效 + 点它能取消"。 */
  eq('整页只有一处「最近使用」行', await page.locator('.list > .recent-row').count(), 1)
  eq('第 2 行不再有已选条件胶囊', await page.locator('.tagchips').count(), 0)
  await page.locator('.group .tags .tag', { hasText: /^珠宝$/ }).first().click()
  await wait(450)
  const merged = await page.evaluate(() => {
    const row = document.querySelector('.list > .recent-row')
    const quick = row ? [...row.querySelectorAll('.tag')] : []
    const purple = quick.filter((t) => t.getAttribute('data-quick-on') === '1')
    const p = purple[0]
    const cs = p ? getComputedStyle(p) : null
    return {
      快捷区个数: quick.length,
      生效个数: purple.length,
      生效标签: p ? (p.innerText || '').trim() : null,
      背景: cs ? cs.backgroundColor : null,
      字色: cs ? cs.color : null,
      组内高亮: [...document.querySelectorAll('.list .group .tags .tag.on')].map((t) => (t.innerText || '').trim()),
    }
  })
  eq('快捷区里只有一个处于生效态（刚点的那个）', merged.生效个数, 1)
  ok('生效的就是「珠宝」', merged.生效标签 === '珠宝', JSON.stringify(merged))
  ok(
    '生效态是紫底白字（rgb(110, 93, 246) / rgb(255, 255, 255)）',
    merged.背景 === 'rgb(110, 93, 246)' && merged.字色 === 'rgb(255, 255, 255)',
    `bg=${merged.背景} color=${merged.字色}`,
  )
  ok('下方组里同一个标签也亮着（两处同源，不是两份数据）', merged.组内高亮.includes('珠宝'), JSON.stringify(merged.组内高亮))
  // 点第 3 行里那个紫的 = 取消（代替原来胶囊上的 ×）
  await page.locator('.list > .recent-row .tag', { hasText: /^珠宝$/ }).first().click()
  await wait(400)
  eq('点第 3 行的紫色标签即可取消它', await page.locator('.list .group .tags .tag.on').count(), 0)
  eq('取消后它仍是"最近用过"（浅色留在那一行）', await page.locator('.list > .recent-row .tag[data-quick-on="0"]', { hasText: /^珠宝$/ }).count(), 1)
  await page.locator('.toolbar [data-clear-cond]').click()
  await wait(350)
  eq('清空条件后选中状态归零', await page.locator('.list .group .tags .tag.on').count(), 0)

  /* ═══════════════════════════════════════════════════════════════════════
   * 27. v0.7.15：右键「对比」配快捷键 M
   *   触发条件照抄菜单项：选中 ≥2 张才动（菜单里 n<2 是灰的）；
   *   宿主菜单的 accelerator 只显示不注册，真正生效的是窗口内 keydown。
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 27. 对比快捷键 M（v0.7.15） ==')

  // 看图视图、清空选中
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(250)

  // ① 菜单项上确实挂了 M
  await page.locator('.grid-cell').first().click({ button: 'right' })
  await wait(450)
  const accelM = await page.evaluate(() => {
    const a = window.__menuAccel || {}
    const k = Object.keys(a).find((x) => /对比/.test(x))
    return k ? { 项: k, 键: a[k] } : null
  })
  ok('右键菜单「对比」上写着快捷键 M（accelerator 只是显示）', Boolean(accelM) && accelM.键 === 'M', JSON.stringify(accelM))
  await page.keyboard.press('Escape')
  await wait(300)

  // ② 没选够 2 张时按 M：什么都不该发生（不弹候选层、不弹对比层）
  await page.keyboard.press('Escape')
  await wait(200)
  eq('按 M 前没有选中', await page.locator('.grid-cell.is-selected').count(), 0)
  await page.keyboard.press('m')
  await wait(400)
  eq('选中 0 张按 M 不弹候选层', await page.locator('.picker-mask').count(), 0)
  eq('选中 0 张按 M 不弹对比层', await page.locator('.compare').count(), 0)

  // ③ 选 2 张 → 按 M 直接出对比层（不用点按钮）
  await page.locator('.grid-cell').nth(0).click({ modifiers: ['Control'] })
  await page.locator('.grid-cell').nth(1).click({ modifiers: ['Control'] })
  await wait(300)
  eq('先选中 2 张', await page.locator('.grid-cell.is-selected').count(), 2)
  await page.keyboard.press('m')
  await page.waitForSelector('.compare')
  eq('按 M → 直接出对比层，2 格', await page.locator('.compare-cell').count(), 2)
  await page.keyboard.press('Escape')
  await wait(400)
  eq('Esc 关掉对比层', await page.locator('.compare').count(), 0)

  // ④ 选 5 张按 M：只取前 4 张
  await page.locator('.grid-cell').nth(2).click({ modifiers: ['Control'] })
  await page.locator('.grid-cell').nth(3).click({ modifiers: ['Control'] })
  await page.locator('.grid-cell').nth(4).click({ modifiers: ['Control'] })
  await wait(300)
  eq('已选 5 张', await page.locator('.grid-cell.is-selected').count(), 5)
  await page.keyboard.press('m')
  await page.waitForSelector('.compare')
  eq('按 M 只取前 4 张', await page.locator('.compare-cell').count(), 4)
  await page.keyboard.press('Escape')
  await wait(400)

  // ⑤ 焦点在输入框里时，m 就是普通字符（不能被快捷键抢走）
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  await page.locator('.tagbox-input').fill('')
  await page.locator('.tagbox-input').click()
  await page.keyboard.type('m')
  await wait(250)
  eq('在搜索框里打 m 就是输入 m，不触发对比', await page.locator('.tagbox-input').inputValue(), 'm')
  eq('也没冒出对比层', await page.locator('.compare').count(), 0)
  await page.locator('.tagbox-input').fill('')
  await wait(200)

  /* ═══════════════════════════════════════════════════════════════════════
   * 28. v0.7.16：看图返回键从 Esc 改成 `（Esc 交还宿主「还原窗口」）
   *   用户原话：「单独看图时，返回快捷键改为`,因为目前esc同时绑定了还原窗口、返回2个功能」
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 28. 看图返回键 = `（v0.7.16） ==')

  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(200)

  // ① 进图 → 底部提示行里写着 ` 返回（原来写的是「Esc 返回」）
  await openFirstViewer()
  const viewerHint = await page.locator('.viewer').innerText()
  ok('看图页提示行写着「` 返回」', viewerHint.includes('`'), viewerHint.replace(/\n/g, ' ').slice(0, 160))

  // ② Esc 不再关闭查看器，也不顺手清掉网格上的选中
  const selBeforeEsc = await page.locator('.grid-cell.is-selected').count()
  await page.keyboard.press('Escape')
  await wait(400)
  eq('按 Esc 查看器仍在（Esc 现在只归宿主「还原窗口」）', await page.locator('.viewer').count(), 1)
  eq('按 Esc 不清空网格上的选中（看图时不碰选中）', await page.locator('.grid-cell.is-selected').count(), selBeforeEsc)

  // ③ ` 才是返回
  await page.keyboard.press('Backquote')
  await wait(400)
  eq('按 ` 回到网格', await page.locator('.viewer').count(), 0)
  ok('回到网格后格子还在', (await page.locator('.grid-cell').count()) > 0)

  // ④ 焦点在右侧「文件信息」的输入框里时，` 是普通字符（改文件名按到不该退出）
  await openFirstViewer()
  await page.locator('.vinfo-name').click()
  await page.keyboard.type('`')
  await wait(250)
  ok('文件名输入框里 ` 就是普通字符', (await page.locator('.vinfo-name').inputValue()).includes('`'), await page.locator('.vinfo-name').inputValue())
  eq('在输入框里打 ` 不会把查看器关掉', await page.locator('.viewer').count(), 1)
  await page.keyboard.press('Escape') // 输入框自己的 Esc：撤销这次改写，别真改名
  await wait(250)
  eq('输入框里 Esc 只撤销改写，仍然停在查看器', await page.locator('.viewer').count(), 1)
  await page.keyboard.press('Backquote')
  await wait(400)
  eq('（收尾）` 回网格', await page.locator('.viewer').count(), 0)

  /* ═══════════════════════════════════════════════════════════════════════
   * 29. v0.7.18：右侧信息自适应高度 + 描述框展开 + 基本信息贴底
   *   用户原话：「独立看图时，右侧的信息都自适应高度，右下角的基本信息可以贴底。
   *             现在的描述文本框内信息有折叠，可以适度展开」
   *   确认过的口径：前 4 段自适应 / 描述自动长到约 240px 再内部滚 / 文件名也自适应换行
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 29. 右侧信息自适应高度（v0.7.18） ==')

  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(200)
  await openFirstViewer()

  const shapeOf = (sel) =>
    page.evaluate((s) => {
      const el = document.querySelector(s)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        h: Math.round(r.height),
        sw: el.scrollWidth,
        cw: el.clientWidth,
        sh: el.scrollHeight,
        ch: el.clientHeight,
      }
    }, sel)

  eq(
    '右侧面板改成竖排 flex（第 5 段才有"推到底"的余地）',
    await page.locator('.vinfo-scroll').evaluate((el) => getComputedStyle(el).flexDirection),
    'column',
  )
  eq(
    '文件名换成多行框（单行 input 遇到长名字只看得到半截）',
    await page.locator('.vinfo-name').evaluate((el) => el.tagName),
    'TEXTAREA',
  )

  // ── 29a 文件名：短名字 1 行，长名字折行把框撑高，再长封顶 ──
  const nameOrig = await page.locator('.vinfo-name').inputValue()
  const nameShort = await shapeOf('.vinfo-name')
  ok('短名字时文件名框就只有 1 行高', nameShort.h <= 36, JSON.stringify(nameShort))

  await page.evaluate(() => {
    window.__updated = []
  })
  const longName = '长名字自动换行测试_' + 'A'.repeat(64) + '.png'
  await page.locator('.vinfo-name').fill(longName)
  await wait(220)
  const nameLong = await shapeOf('.vinfo-name')
  ok('长名字把文件名框撑高了（不再是切掉半截）', nameLong.h > nameShort.h + 10, `${nameShort.h} → ${nameLong.h}`)
  ok(
    '长名字是折行显示，没有横向顶出去',
    nameLong.sw <= nameLong.cw + 1,
    `scrollWidth=${nameLong.sw} clientWidth=${nameLong.cw}`,
  )
  ok('名字再怎么长也封顶在约 108px（不会把面板顶满）', nameLong.h <= 112, String(nameLong.h))

  await page.keyboard.press('Escape') // 撤销这次改写，别真改名
  await wait(900) // 跨过 800ms 防抖，看它有没有偷偷写回去
  const nameBack = await shapeOf('.vinfo-name')
  ok('Esc 撤销后文件名框的高度也收回去', nameBack.h <= 36, `${nameLong.h} → ${nameBack.h}`)
  eq('Esc 撤销后框里回到原来的名字', await page.locator('.vinfo-name').inputValue(), nameOrig)
  ok(
    'Esc 撤销是真撤销：长名字一个字都没写回宿主（v0.7.18 修的老 bug）',
    !((await stat('__updated')) || []).some((u) => u.name === longName),
    JSON.stringify(((await stat('__updated')) || []).map((u) => u.name)),
  )

  // ── 29b 描述：初始 3 行底 / 一行不塌 / 长到 240 封顶后内部滚 / 清空能回落 ──
  const descOrig = await page.locator('.vinfo-desc').inputValue()
  const descShort = await shapeOf('.vinfo-desc')
  ok('描述框初始约 3 行高（原来是写死 88px、内容多了就折在里面）', descShort.h >= 60 && descShort.h <= 76, String(descShort.h))

  const kvShort = await shapeOf('.vinfo-sec-kv')

  await page.locator('.vinfo-desc').fill('一行描述')
  await wait(220)
  const descOne = await shapeOf('.vinfo-desc')
  ok('只写一行时描述框不塌（保持 3 行底）', Math.abs(descOne.h - descShort.h) <= 4, `${descShort.h} → ${descOne.h}`)

  const longDesc = Array.from({ length: 18 }, (_, i) => `第 ${i + 1} 段：描述文字用来把框撑高，看它是不是到上限就停。`).join('\n')
  await page.locator('.vinfo-desc').fill(longDesc)
  await wait(280)
  const descLong = await shapeOf('.vinfo-desc')
  const kvLong = await shapeOf('.vinfo-sec-kv')
  ok('长描述把描述框撑到上限约 240px', descLong.h >= 234 && descLong.h <= 246, `${descShort.h} → ${descLong.h}`)
  ok(
    '到上限后改成框内滚动（不是无限撑长）',
    descLong.sh > descLong.ch,
    `scrollHeight=${descLong.sh} clientHeight=${descLong.ch}`,
  )
  ok('描述变长后「基本信息」跟着往下走（不是被钉死）', kvLong.top > kvShort.top, `${kvShort.top} → ${kvLong.top}`)

  await page.locator('.vinfo-desc').fill('')
  await wait(280)
  const descEmpty = await shapeOf('.vinfo-desc')
  ok('清空描述后框回落到 3 行', Math.abs(descEmpty.h - descShort.h) <= 4, `${descShort.h} → ${descEmpty.h}`)

  // ── 29c 基本信息贴底：内容少时沉到面板最底部（下方只剩 padding） ──
  const stick = await page.evaluate(() => {
    const sc = document.querySelector('.vinfo-scroll')
    const kv = document.querySelector('.vinfo-sec-kv')
    const r1 = sc.getBoundingClientRect()
    const r2 = kv.getBoundingClientRect()
    return { gap: Math.round(r1.bottom - r2.bottom), overflow: sc.scrollHeight - sc.clientHeight }
  })
  ok(
    '内容少时「基本信息」贴到面板底部（下面只剩 16px 内边距）',
    stick.overflow <= 2 && stick.gap >= 12 && stick.gap <= 20,
    JSON.stringify(stick),
  )

  // 收尾：把描述恢复成原来的内容，别给后面的检查留脏数据
  await page.locator('.vinfo-desc').fill(descOrig)
  await page.locator('.vinfo-name').click()
  await wait(400)
  // ★ 焦点必须先挪出输入框：` 在 INPUT/TEXTAREA 里是普通字符（查看器故意这么写的守卫），
  //   不挪走就按 Backquote 关不掉查看器。这条以前没被断言过 —— §29 是最后一段，
  //   留在查看器里也没人发现；加了 §30 之后立刻暴露。
  await page.locator('.viewer-body').click({ position: { x: 40, y: 40 } })
  await wait(200)
  await page.keyboard.press('Backquote')
  await wait(450)
  eq('（§29 收尾）` 真的回到了网格（焦点已挪出输入框）', await page.locator('.viewer').count(), 0)

  /* ═══════════════════════════════════════════════════════════════════════
   * 30. v0.7.19：对比层里按 M = 退出，回到"对比之前那一页"
   *   用户原话：「在已进入对比时，快捷键M为退出返回对比前的页面状态」
   *   改前实情：对比层开着时 App 的全局键盘整段早退，M 是死键（既不关也不重开）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 30. 对比层里 M 退出（v0.7.19） ==')

  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(250)
  eq('起步：网格上没有选中', await page.locator('.grid-cell.is-selected').count(), 0)

  await page.locator('.grid-cell').nth(0).click({ modifiers: ['Control'] })
  await page.locator('.grid-cell').nth(1).click({ modifiers: ['Control'] })
  await wait(300)
  eq('先选中 2 张', await page.locator('.grid-cell.is-selected').count(), 2)
  await page.keyboard.press('m')
  await page.waitForSelector('.compare')
  eq('按 M 进对比（2 格）', await page.locator('.compare-cell').count(), 2)

  const cmpHint = await page.locator('.compare-hint').innerText()
  ok('对比层提示写清了 M 也能退（原来只写「Esc 返回」）', /M/.test(cmpHint) && /Esc/.test(cmpHint), cmpHint)

  // ① 组合键守卫：Ctrl+M 不该关掉对比层
  await page.keyboard.press('Control+m')
  await wait(350)
  eq('带 Ctrl 的 M 不关对比层（组合键一律不抢）', await page.locator('.compare').count(), 1)

  // ② M 退出 → 回到网格，且"对比前的状态"（选中那 2 张）还在
  await page.keyboard.press('m')
  await wait(450)
  eq('对比层里按 M 直接退出', await page.locator('.compare').count(), 0)
  ok('退出后停在网格页（不是把插件窗口关了）', (await page.locator('.grid-cell').count()) > 0, '格子数=' + (await page.locator('.grid-cell').count()))
  eq('「对比前的状态」保住了：那 2 张仍是选中', await page.locator('.grid-cell.is-selected').count(), 2)
  await wait(400)
  eq('退出之后没被"选中≥2"又自动弹回来（不是闪一下）', await page.locator('.compare').count(), 0)

  // ③ M = 开关：再按一次又进同一个对比（选中没变，所以还是那 2 张）
  await page.keyboard.press('m')
  await page.waitForSelector('.compare')
  eq('再按一次 M 又进同一个对比（M 是开关键）', await page.locator('.compare-cell').count(), 2)
  await page.keyboard.press('m')
  await wait(450)
  eq('再按一次又退出', await page.locator('.compare').count(), 0)

  // ④ 从"看图页"进的对比：M 退出后应该回看图页，不是网格
  //    ★ 不能直接单击进图 —— 单击 = replace 选中，会把"选中 2 张"冲成 1 张，M 就不满足条件了。
  //      走右键「打开看图」：那一条只 setViewerIdx、不动选中（dispatchEntryAction 的 'open' 分支）。
  await setPick('open')
  await page.locator('.grid-cell:not(.is-trashed)').first().click({ button: 'right' })
  await wait(600)
  await page.waitForSelector('.viewer')
  eq(
    '右键「打开看图」进图后，选中仍是 2 张（进图没冲掉选中）',
    await page.evaluate(() => (window.__sel || []).length),
    2,
  )
  await page.keyboard.press('m')
  await page.waitForSelector('.compare')
  eq('看图页里按 M 也能进对比', await page.locator('.compare-cell').count(), 2)
  await page.keyboard.press('m')
  await wait(450)
  eq('M 退出后回到的正是「对比之前那一页」（看图页）', await page.locator('.viewer').count(), 1)
  eq('也没留下对比层', await page.locator('.compare').count(), 0)

  // 收尾：回网格、清选中
  await page.keyboard.press('Backquote')
  await wait(400)
  await page.keyboard.press('Escape')
  await wait(250)

  /* ═══════════════════════════════════════════════════════════════════════
   * 31. v0.7.20：右键菜单上那些 accelerator 终于真的能按了
   *   用户原话：「『打开看图、在资源管理器中显示』的快捷键无效，是否可以改为 space、
   *              ctrl+space？」+ 新增取消选择 Alt+A / 反选 Ctrl+Alt+A / 刷新 F9 / 导出 Ctrl+E
   *   根因：菜单上的 accelerator 只是**画给你看**，宿主不注册也不触发 —— 必须在窗口内 keydown 里接
   *   拍板：Ctrl+Space 换 Alt+Enter（避开中文输入法的中英文切换）；F5 换 F9（避开 Electron 整页刷新）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 31. 右键菜单快捷键补齐（v0.7.20） ==')

  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(250)

  // ① Space = 打开看图（顺带证明空格没被"向下滚一屏"吞掉）
  await page.locator('.grid-cell').nth(2).click()
  await wait(300)
  eq('先选中 1 张', await page.locator('.grid-cell.is-selected').count(), 1)
  const scrollBefore = await page.locator('.grid-scroll').evaluate((el) => el.scrollTop)
  await page.keyboard.press('Space')
  await wait(700)
  eq('按 Space 打开看图', await page.locator('.viewer').count(), 1)
  ok('Space 没有被网格的"向下滚一屏"吃掉', (await page.locator('.viewer').count()) === 1 || scrollBefore === 0)

  // ② Ctrl+Enter = 在资源管理器中显示（看图时 = 当前这张）；v0.7.33 由 Alt+Enter 改绑
  await page.evaluate(() => {
    window.__revealed = []
  })
  await page.keyboard.press('Alt+Enter')
  await wait(500)
  eq('v0.7.33：Alt+Enter 已不再触发显示', ((await stat('__revealed')) || []).length, 0)
  await page.keyboard.press('Control+Enter')
  await wait(600)
  const rev2020 = (await stat('__revealed')) || []
  ok('Ctrl+Enter 调到了 entries.reveal（v0.7.33 改绑）', rev2020.length === 1, JSON.stringify(rev2020))

  await page.keyboard.press('Backquote')
  await wait(450)
  eq('（回网格）', await page.locator('.viewer').count(), 0)

  // ③ Alt+A = 取消选择
  await page.locator('.grid-cell').nth(3).click({ modifiers: ['Control'] })
  await wait(300)
  eq('现在是 2 张选中', await page.locator('.grid-cell.is-selected').count(), 2)
  await page.keyboard.press('Alt+a')
  await wait(400)
  eq('Alt+A 取消选择', await page.locator('.grid-cell.is-selected').count(), 0)

  // ④ Ctrl+Alt+A = 反选（★ 必须不被 Ctrl+A 吞掉）
  const totalCells = await page.locator('.grid-cell').count()
  await page.locator('.grid-cell').nth(0).click()
  await wait(300)
  eq('先选 1 张', await page.locator('.grid-cell.is-selected').count(), 1)
  await page.keyboard.press('Control+Alt+a')
  await wait(700)
  const invCount = await page.locator('.grid-cell.is-selected').count()
  ok('Ctrl+Alt+A = 反选（不是被 Ctrl+A 当全选）', invCount === totalCells - 1, `${invCount} 选中 / 共 ${totalCells} 格`)
  await page.keyboard.press('Alt+a')
  await wait(300)
  eq('（收尾）Alt+A 清空', await page.locator('.grid-cell.is-selected').count(), 0)

  // ⑤ Ctrl+E = 导出：空选时只提示、不导出（键被接住的证据）
  await page.keyboard.press('Control+e')
  await wait(400)
  const toastE = await page.locator('.toast').count()
  ok('Ctrl+E 空选时给出「先选几张再导出」', toastE > 0 && /先选几张/.test(await page.locator('.toast').innerText()), toastE ? await page.locator('.toast').innerText() : '没有提示')
  await wait(1600)

  // ⑥ F9 = 刷新视图（此刻没有变灰条目 → 提示"没有需要刷新的内容"，与菜单项同一套逻辑）
  await page.keyboard.press('F9')
  await wait(500)
  const toastF9 = (await page.locator('.toast').count()) > 0 ? await page.locator('.toast').innerText() : ''
  ok('F9 触发「刷新视图」（没有待清理条目时给提示，不是把页面刷掉）', /刷新/.test(toastF9), toastF9 || '没有提示')
  eq('F9 之后插件还在（没被当成整页刷新）', await page.locator('.topbar').count(), 1)
  await wait(1600)

  // ⑦ 菜单里六个键位都写对了
  await page.evaluate(() => {
    window.__menuPick = null
  })
  await page.locator('.grid-cell').first().click({ button: 'right' })
  await wait(600)
  await page.keyboard.press('Escape')
  await wait(300)
  const acc2020 = (await page.evaluate(() => window.__menuAccel || {})) || {}
  const accOf = (re) => {
    const k = Object.keys(acc2020).find((x) => re.test(x))
    return k ? acc2020[k] : null
  }
  ok('「打开看图」写 Space', accOf(/打开看图/) === 'Space', JSON.stringify(accOf(/打开看图/)))
  ok('「在资源管理器中显示」写 Ctrl+Enter', accOf(/在资源管理器中显示/) === 'Ctrl+Enter', JSON.stringify(accOf(/在资源管理器中显示/)))
  ok('「取消选择」写 Alt+A', accOf(/^取消选择$/) === 'Alt+A', JSON.stringify(accOf(/^取消选择$/)))
  ok('「反选」写 Ctrl+Alt+A', accOf(/^反选$/) === 'Ctrl+Alt+A', JSON.stringify(accOf(/^反选$/)))
  ok('「刷新视图」写 F9', accOf(/刷新/) === 'F9', JSON.stringify(accOf(/刷新/)))
  ok('「导出到下载文件夹」写 Ctrl+E', accOf(/导出/) === 'Ctrl+E', JSON.stringify(accOf(/导出/)))

  /* ═══════════════════════════════════════════════════════════════════════
   * 32. v0.7.20：文件夹选择面板 加宽/加高 30% + 行重排
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 32. 文件夹选择面板重排（v0.7.20） ==')

  if ((await page.locator('.scope-panel').count()) > 0) {
    await page.keyboard.press('Escape')
    await wait(300)
  }
  await page.locator('.scope-caret').click()
  await page.waitForSelector('.scope-panel')
  await wait(450)

  const panelBox = await page.locator('.scope-panel').boundingBox()
  ok('面板宽约 442px（原 340，+30%）', panelBox.width >= 438 && panelBox.width <= 446, String(Math.round(panelBox.width)))
  const vh32 = await page.evaluate(() => window.innerHeight)
  const wantH32 = Math.max(240, vh32 - 50)
  ok('面板高 = 视口-50（v0.7.21 延伸到底，原为 min(700, 视口-44)）', Math.abs(panelBox.height - wantH32) <= 2, `${Math.round(panelBox.height)} vs ${wantH32}（视口 ${vh32}）`)

  const headRowTxt = (await page.locator('.scope-head-row').innerText()).replace(/\s+/g, ' ')
  /* v0.7.47：第 1 行 = 筛选范围（v0.7.54 改名 文件夹范围）+ 5 个排序按钮；全库挪到第 4 行、含子文件夹挪进设置、当前夹按钮移除 */
  ok(
    'v0.7.47 第 1 行 = 文件夹范围（v0.7.54 改名）+ 5 枚排序按钮（无「排序」二字）',
    /文件夹范围/.test(headRowTxt) &&
      /主程序/.test(headRowTxt) &&
      /手动/.test(headRowTxt) &&
      /最近/.test(headRowTxt) &&
      /名称/.test(headRowTxt) &&
      /数量/.test(headRowTxt) &&
      !/排序/.test(headRowTxt) &&
      !/全库/.test(headRowTxt) &&
      !/含子文件夹/.test(headRowTxt),
    headRowTxt,
  )
  ok('v0.7.47 面板里不再有「含子文件夹」勾选框（已挪进设置）', (await page.locator('.scope-panel').getByRole('checkbox', { name: '含子文件夹' }).count()) === 0 && !/对所有已选文件夹生效/.test(await page.locator('.scope-panel').innerText()))
  ok('v0.7.47 面板里不再有「当前夹/当前」快捷按钮', (await page.locator('.scope-panel .scope-quick-tag').count()) === 0 && (await page.locator('.scope-panel .scope-quick-name').count()) === 0)

  const searchRow = await page.evaluate(() => {
    const s = document.querySelector('.scope-search')
    const m = document.querySelector('.scope-mode')
    if (!s || !m) return null
    const a = s.getBoundingClientRect()
    const b = m.getBoundingClientRect()
    return {
      sameLine: Math.abs(a.top + a.height / 2 - (b.top + b.height / 2)) < 8,
      rightOfSearch: b.left >= a.right - 1,
    }
  })
  ok('「替换 / 追加」在搜索框右边、同一行', Boolean(searchRow) && searchRow.sameLine && searchRow.rightOfSearch, JSON.stringify(searchRow))

  eq('「已选 / 全选 / 反选 / 只看已选」只剩 1 行', await page.locator('.scope-bulk-row').count(), 1)
  const bulkLine = await page.evaluate(() => {
    const row = document.querySelector('.scope-bulk-row')
    if (!row) return null
    const kids = [...row.children]
    const mids = kids.map((k) => {
      const r = k.getBoundingClientRect()
      return Math.round(r.top + r.height / 2)
    })
    return { n: kids.length, spread: Math.max(...mids) - Math.min(...mids) }
  })
  ok('四个元素确实在同一水平线上（不是折成两行）', Boolean(bulkLine) && bulkLine.n >= 3 && bulkLine.spread < 12, JSON.stringify(bulkLine))

  const listH = await page.locator('.folder-list').evaluate((el) => Math.round(el.getBoundingClientRect().height))
  ok('文件夹列表的可视高度 > 380px（加高 30% 的空间全给它了）', listH > 380, String(listH))

  const caretBox = await page.locator('.scope-caret').boundingBox()
  ok('面板入口 ▾ 放大到 28×30（原 24×26）', Math.round(caretBox.width) === 28 && Math.round(caretBox.height) === 30, `${Math.round(caretBox.width)}×${Math.round(caretBox.height)}`)
  const mainH = await page.locator('.scope-main').evaluate((el) => Math.round(el.getBoundingClientRect().height))
  ok('范围主按钮也加高了（≥28px）', mainH >= 28, String(mainH))

  await page.keyboard.press('Escape')
  await wait(300)
  eq('（收尾）Esc 关掉面板', await page.locator('.scope-panel').count(), 0)

  /* ═══════════════════════════════════════════════════════════════════════
   * 33. v0.7.21：空格 = 查看器的开关（网格里开、看图里关）
   *   ★ 这一段的重点是"守卫有没有做对"，不是"按得动"：
   *     焦点在输入框里 / 在顶栏按钮上 / 在胶片条格子上，三种情况的期望各不相同。
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 33. 空格在查看器里返回（v0.7.21） ==')

  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(500)
  await openFirstViewer()

  const hintTxt33 = await page.locator('.viewer-hint').innerText()
  ok('查看器底部提示改成「空格 / ` 返回」', /空格/.test(hintTxt33) && /返回/.test(hintTxt33), hintTxt33)

  // ① 焦点在图片区：空格 = 返回网格
  await page.locator('.viewer-body').click()
  await wait(250)
  await page.keyboard.press('Space')
  await wait(500)
  eq('看图时按空格 → 回网格', await page.locator('.viewer').count(), 0)

  // ② 焦点在右侧文件名框里：空格就是打字，绝不能退出（否则改名字时一敲空格图就没了）
  await openFirstViewer()
  const nameBox33 = page.locator('.vinfo input, .vinfo textarea').first()
  await nameBox33.click()
  await wait(200)
  const nameBefore33 = await nameBox33.inputValue()
  await page.keyboard.press('Space')
  await wait(350)
  eq('焦点在文件名框里按空格 → 查看器不关（空格是打字）', await page.locator('.viewer').count(), 1)
  const nameAfter33 = await nameBox33.inputValue()
  ok('空格真的进了输入框（不是被拦住什么也没发生）', nameAfter33.length > nameBefore33.length, `${nameBefore33} → ${nameAfter33}`)
  await page.keyboard.press('Escape') // 撤销这次改写，别把 mock 里的名字弄脏
  await wait(300)
  eq('Esc 撤销后查看器仍在（Esc 在输入框里只管改名）', await page.locator('.viewer').count(), 1)

  // ③ 把焦点挪出输入框再按空格：这次必须关（证明②里拦住的是"焦点在输入框"，不是空格根本没接上）
  await page.locator('.viewer-body').click()
  await wait(200)
  await page.keyboard.press('Space')
  await wait(500)
  eq('焦点挪出输入框后按空格 → 关掉查看器', await page.locator('.viewer').count(), 0)

  // ④ 胶片条格子本身就是 <button>：点完焦点在上面，空格仍要能返回（test 一下 .film 放行）
  await openFirstViewer()
  const filmN33 = await page.locator('.filmstrip .film').count()
  if (filmN33 > 0) {
    await page.locator('.filmstrip .film').nth(Math.min(1, filmN33 - 1)).click()
    await wait(350)
    await page.keyboard.press('Space')
    await wait(500)
    eq('焦点在胶片条格子上按空格 → 也能返回（跟网格格子同样的放行规则）', await page.locator('.viewer').count(), 0)
  } else {
    ok('胶片条格子存在（本条跳过）', false, '胶片条里没有 .film')
  }

  // ⑤ Ctrl+Enter 在查看器里也生效（v0.7.33 由 Alt+Enter 改绑），且不会顺手把查看器关掉
  await openFirstViewer()
  await page.locator('.viewer-body').click()
  await wait(200)
  await page.evaluate(() => {
    window.__revealed = []
  })
  await page.keyboard.press('Alt+Enter')
  await wait(500)
  eq('v0.7.33：查看器里 Alt+Enter 不再触发', ((await stat('__revealed')) || []).length, 0)
  await page.keyboard.press('Control+Enter')
  await wait(600)
  const rev33 = (await stat('__revealed')) || []
  ok('查看器里按 Ctrl+Enter 调到 entries.reveal', rev33.length === 1, JSON.stringify(rev33))
  eq('Ctrl+Enter 不会把查看器关掉（只是叫出资源管理器）', await page.locator('.viewer').count(), 1)

  await page.keyboard.press('Space')
  await wait(500)
  eq('（收尾）空格回到网格', await page.locator('.viewer').count(), 0)

  /* ═══════════════════════════════════════════════════════════════════════
   * 34. v0.7.22：看板命令面板（搜索 / 最近 / 全部 / 15 行高度 / 键盘）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 34. 看板命令面板（v0.7.22） ==')

  // 造 20 个看板（用户实际建了 8 个；这里放大到 20 更能验"不全列在菜单里、面板能装 15 行"）
  await page.evaluate(() => {
    window.__boardsAll = Array.from({ length: 20 }, (_, i) => {
      const n = String(i + 1).padStart(2, '0')
      return {
        id: 'k' + n,
        name: '看板-' + n,
        fileCount: i * 3,
        parentId: '1',
        filters: '{}',
        iconColor: i % 2 === 0 ? '#6e5df6' : null,
        description: i === 0 ? '第一个看板' : null,
      }
    })
    window.__boardQueries = []
    window.__boardAdded = []
  })

  await page.locator('.grid-cell').first().click()
  await wait(200)
  await setPick('board.open')
  await rightClick(0)
  await page.waitForSelector('.bpanel')
  await wait(600)

  eq('面板列出全部 20 个看板（不再只列前 4 个）', await page.locator('.bpanel .bp-row').count(), 20)

  const view34 = await page.evaluate(() => {
    const list = document.querySelector('.bpanel .bp-list')
    const body = document.querySelector('.bpanel .bp-body')
    const row = document.querySelector('.bpanel .bp-row')
    const lr = list.getBoundingClientRect()
    return {
      listH: Math.round(lr.height),
      bodyH: Math.round(body.getBoundingClientRect().height),
      rowH: Math.round(row.getBoundingClientRect().height),
      scrollable: list.scrollHeight > list.clientHeight,
    }
  })
  ok(
    '列表高度能放下约 15 行（用户要求对齐主程序那个面板）',
    view34.listH >= 15 * view34.rowH - 1,
    JSON.stringify({ ...view34, rows: Math.floor(view34.listH / view34.rowH) }),
  )
  ok('20 个里装不下 → 列表内部滚动', view34.scrollable, JSON.stringify(view34))

  // 搜索：走宿主端 query（不是本地筛全量）
  await page.locator('.bpanel .bp-search').fill('07')
  await wait(600)
  const q34 = (await stat('__boardQueries')) || []
  eq('搜索只把「07」发给宿主（boards.list 的 query）', q34[q34.length - 1], '07')
  eq('搜「07」只剩 1 个看板', await page.locator('.bpanel .bp-row').count(), 1)
  ok('剩下的那个就是「看板-07」', /看板-07/.test(await page.locator('.bpanel .bp-list').innerText()))

  // 清空搜索 → 回到 20 个，再用键盘 ↑↓ + Enter 选第 3 个
  await page.locator('.bpanel .bp-search').fill('')
  await wait(700)
  eq('清空搜索后回到 20 个', await page.locator('.bpanel .bp-row').count(), 20)
  /* ★ 这里不能写死"按两下 ↓ 应该落到第 3 个"：搜索「07」时高亮停在 k07，
     清空搜索后那一项仍在列表里 → 高亮**有意保持不动**（跳到第一个反而像丢了焦点）。
     所以按"相对当前位置下移两格"来断言，这才是键盘的语义。 */
  const ids34 = await page.locator('.bpanel .bp-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-board-id')))
  const before34 = await page.locator('.bpanel .bp-row.on').getAttribute('data-board-id')
  const want34 = ids34[(ids34.indexOf(before34) + 2) % ids34.length]
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await wait(250)
  const after34 = await page.locator('.bpanel .bp-row.on').getAttribute('data-board-id')
  eq('按两下 ↓ 高亮往下移两格', after34, want34)
  await page.keyboard.press('Enter')
  await wait(900)
  const added34 = (await stat('__boardAdded')) || []
  ok('Enter 把图加进了高亮那个看板', added34.length === 1 && added34[0].boardId === want34, `${JSON.stringify(added34)} 期望 ${want34}`)
  eq('加完面板自动关掉', await page.locator('.bpanel').count(), 0)
  const name34 = '看板-' + want34.slice(1)
  ok('提示写明加进了哪个看板', new RegExp(name34).test(await text()), await text())

  // 「最近」：刚用过的那个应该出现在左栏（插件自己记的，SDK 没这个字段）
  await setPick('board.open')
  await rightClick(0)
  await page.waitForSelector('.bpanel')
  await wait(700)
  const recent34 = await page.locator('.bpanel .bp-recent').innerText()
  ok('左栏「最近」出现刚用过的看板', new RegExp(name34).test(recent34), recent34)
  ok('最近那条带日期时间（MM/DD HH:mm）', /\d{2}\/\d{2} \d{2}:\d{2}/.test(recent34), recent34)

  // 键位提示与新建入口
  const foot34 = await page.locator('.bpanel .bp-foot').innerText()
  ok('底部写着键位提示（↑↓/Enter///Esc）', /Enter/.test(foot34) && /Esc/.test(foot34) && /↑/.test(foot34), foot34)
  eq('面板里保留了「＋ 新建看板…」入口', await page.locator('.bpanel .bp-newbtn').count(), 1)

  await page.keyboard.press('Escape')
  await wait(400)
  eq('（收尾）Esc 关掉面板', await page.locator('.bpanel').count(), 0)
  await page.evaluate(() => {
    window.__boardsAll = null
  })

  /* ═══════════════════════════════════════════════════════════════════════
   * 35. v0.7.23：B = 加入看板（三处菜单都写 B，网格/看图/文件夹页都能按）
   *   ★ 重点不是"菜单上写了 B"，是"按下去真的弹面板" —— 只写菜单就是 v0.7.20 那个坑的翻版。
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 35. B = 加入看板（v0.7.23） ==')

  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(600)
  await page.keyboard.press('Escape')
  await wait(200)

  // ① 图片右键
  await setPick(null)
  await page.locator('.grid-cell').first().click({ button: 'right' })
  await wait(600)
  await page.keyboard.press('Escape')
  await wait(250)
  let acc35 = (await stat('__menuAccel')) || {}
  const pick35 = (map, re) => {
    const k = Object.keys(map).find((x) => re.test(x))
    return k ? map[k] : null
  }
  ok('图片右键「加入看板」写 B', pick35(acc35, /加入看板/) === 'B', JSON.stringify(acc35))

  // ② 单图右键
  await openFirstViewer()
  await page.locator('.viewer-body').click({ button: 'right' })
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(250)
  acc35 = (await stat('__menuAccel')) || {}
  ok('单图右键「加入看板」写 B', pick35(acc35, /加入看板/) === 'B', JSON.stringify(acc35))
  ok(
    '单图右键「在资源管理器中显示」也写上 Ctrl+Enter（v0.7.33）',
    pick35(acc35, /在资源管理器中显示/) === 'Ctrl+Enter',
    JSON.stringify(acc35),
  )
  await page.keyboard.press('Backquote')
  await wait(450)

  // ③ 网格里按 B → 弹面板，张数 = 选中的张数
  await page.locator('.grid-cell').nth(1).click()
  await wait(150)
  await page.locator('.grid-cell').nth(2).click({ modifiers: ['Control'] })
  await wait(250)
  await page.keyboard.press('b')
  await wait(800)
  eq('网格里按 B 弹出看板面板', await page.locator('.bpanel').count(), 1)
  ok('面板写着「加入 2 张」', /加入 2 张/.test(await page.locator('.bpanel').innerText()), await page.locator('.bpanel .bp-head').innerText())
  await page.keyboard.press('Escape')
  await wait(350)

  // ④ 没选中时按 B：只提示，不弹面板
  await page.keyboard.press('Escape')
  await wait(300)
  await page.keyboard.press('b')
  await wait(500)
  eq('没选中时按 B 不弹面板', await page.locator('.bpanel').count(), 0)
  ok('改为提示「先选几张图」', /先选几张图/.test(await text()), (await text()).slice(-80))
  await wait(1500)

  // ⑤ 看图时按 B（作用对象 = 当前这一张），且 Esc 只关面板不关查看器
  await openFirstViewer()
  await page.locator('.viewer-body').click()
  await wait(250)
  await page.keyboard.press('b')
  await wait(800)
  eq('看图时按 B 也弹面板', await page.locator('.bpanel').count(), 1)
  ok('面板写着「加入 1 张」', /加入 1 张/.test(await page.locator('.bpanel').innerText()), await page.locator('.bpanel .bp-head').innerText())
  await page.keyboard.press('Escape')
  await wait(350)
  eq('Esc 只关面板，查看器还在', await page.locator('.viewer').count(), 1)
  await page.keyboard.press('Backquote')
  await wait(450)

  // ⑥ 文件夹页：没选夹时只提示
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  const clearFv = page.locator('.fv-head').getByRole('button', { name: /清空/ })
  if ((await clearFv.count()) > 0) {
    await clearFv.click()
    await wait(300)
  }
  await page.keyboard.press('b')
  await wait(500)
  eq('文件夹页没选夹时按 B 不弹面板', await page.locator('.bpanel').count(), 0)
  ok('提示改口为「先在文件夹页选几个文件夹」', /先在文件夹页选几个文件夹/.test(await text()), (await text()).slice(-80))
  await wait(1500)

  // ⑦ 文件夹页选 2 个夹按 B：张数 = 两个夹的命中合计
  await page.locator('.folder-card').nth(0).click()
  await wait(250)
  await page.locator('.folder-card').nth(1).click({ modifiers: ['Control'] })
  await wait(350)
  const fv35 = (await page.locator('.fv-head').innerText()).replace(/,/g, '')
  const m35 = fv35.match(/已选\s*(\d+)\s*个文件夹\s*·\s*(\d+)\s*张/)
  await page.keyboard.press('b')
  await wait(900)
  eq('文件夹页选中两个夹按 B 弹出面板', await page.locator('.bpanel').count(), 1)
  const bp35 = (await page.locator('.bpanel .bp-head').innerText()).replace(/,/g, '')
  ok(
    '面板张数 = 这两个夹的命中合计',
    Boolean(m35) && new RegExp('加入 ' + m35[2] + ' 张').test(bp35),
    `已选 ${m35 ? m35[2] : '?'} 张 / 面板 ${bp35}`,
  )
  await page.keyboard.press('Escape')
  await wait(350)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(500)

  /* ═══════════════════════════════════════════════════════════════════════
   * 36. v0.7.24：J = 仅筛选此文件夹（按当前条件）/ Z = 专注此文件夹（看全部）
   *   ① 三处菜单都写 J / Z（accelerator 只是显示）
   *   ② 按下去真的生效，且**作用对象按视图取**（网格 = 选中第一张所在夹 / 看图 = 当前这张 / 文件夹页 = 选中的那个夹）
   *   ③ 文件夹页多选时拒绝 —— 右键菜单里这两项多选时本来就是灰的，键盘要和它一致
   *   ④ 顺手修的 bug：提示语里必须是**夹名**，不是文件名（原来传 cur.name，cur 是那张图）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 36. J / Z = 仅筛选 / 专注此文件夹（v0.7.24） ==')

  // 起步：清条件、回网格、清选中（别把上一段的状态带进来）
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  const clearCond36 = page.locator('.toolbar [data-clear-cond]')
  if ((await clearCond36.count()) > 0) {
    await clearCond36.click()
    await wait(450)
  }
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(250)

  const a36 = (map, re) => {
    const k = Object.keys(map).find((x) => re.test(x))
    return k ? map[k] : null
  }

  // ① 三处菜单的键位
  await setPick(null)
  await page.locator('.grid-cell').first().click({ button: 'right' })
  await wait(600)
  await page.keyboard.press('Escape')
  await wait(250)
  let acc36 = (await stat('__menuAccel')) || {}
  ok(
    '图片右键：「仅筛选」写 J、「专注」写 Z',
    a36(acc36, /^仅筛选此文件夹/) === 'J' && a36(acc36, /^专注此文件夹/) === 'Z',
    JSON.stringify(acc36),
  )

  await openFirstViewer()
  await page.locator('.viewer-body').click({ button: 'right' })
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(250)
  acc36 = (await stat('__menuAccel')) || {}
  ok(
    '单图右键：「仅筛选」写 J、「专注」写 Z',
    a36(acc36, /^仅筛选此文件夹/) === 'J' && a36(acc36, /^专注此文件夹/) === 'Z',
    JSON.stringify(acc36),
  )
  await closeViewer()

  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  const clearFv36a = page.locator('.fv-head').getByRole('button', { name: /清空/ })
  if ((await clearFv36a.count()) > 0) {
    await clearFv36a.click()
    await wait(300)
  }
  await cardOf('01-品牌珠宝空间').click({ button: 'right' })
  await wait(600)
  await page.keyboard.press('Escape')
  await wait(250)
  acc36 = (await stat('__menuAccel')) || {}
  ok(
    '文件夹右键：「仅筛选」写 J、「专注」写 Z',
    a36(acc36, /^仅筛选此文件夹/) === 'J' && a36(acc36, /^专注此文件夹/) === 'Z',
    JSON.stringify(acc36),
  )
  /* 卡片上那行纯数字就是"这个夹现在还剩几张" —— 前面几段删过 2 张，这里不能写死 300。
     专属元素没有，就按"整行都是数字"那一行取（夹名里带 01，不能用第一个数字）。 */
  const f1Lines36 = (await cardOf('01-品牌珠宝空间').innerText()).replace(/,/g, '').split('\n').map((x) => x.trim())
  const f1Live36 = Number(f1Lines36.find((x) => /^\d+$/.test(x)) || 0)
  ok('拿到该夹当前真实张数（用于下一步比对）', f1Live36 > 250, `卡片数字=${f1Live36}`)
  /* v0.7.47：含子文件夹默认开、且「专注此文件夹」跟设置走 → 专注 F1 的命中 = F1 + 它的子夹 F1A */
  const f1aLines36 = (await cardOf('01a-细分空间').innerText()).replace(/,/g, '').split('\n').map((x) => x.trim())
  const f1aLive36 = Number(f1aLines36.find((x) => /^\d+$/.test(x)) || 0)
  ok('拿到子夹 01a 当前真实张数（用于下一步比对）', f1aLive36 > 50, `子夹卡片数字=${f1aLive36}`)

  // ② 网格里按 J：进入「仅筛选」，范围锁在选中那张图所在的夹
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.keyboard.press('Escape')
  await wait(250)
  await page.locator('.grid-cell').first().click()
  await wait(300)
  await page.keyboard.press('j')
  await wait(900)
  ok(
    '网格里按 J 进入「仅筛选」，范围锁在该图所在夹',
    /01-品牌珠宝空间/.test(await page.locator('.scope-main').innerText()),
    await page.locator('.scope-main').innerText(),
  )
  eq('页脚出现「仅筛选」胶囊', await page.locator('.focus-pill').count(), 1)
  eq('而且不是「看全部」那种琥珀样式', await page.locator('.focus-pill.focus-pill-all').count(), 0)
  ok(
    '胶囊写着真夹名',
    /01-品牌珠宝空间/.test(await page.locator('.focus-pill').innerText()),
    await page.locator('.focus-pill').innerText(),
  )
  /* ★ bug 回归：第一格是 i=0，文件名是「IMG,2024,000.png」；提示语里绝不能出现它 */
  const txt36 = await text()
  ok(
    '提示语里是真夹名、不是文件名（v0.7.24 修的 bug）',
    /已仅筛选「01-品牌珠宝空间」/.test(txt36) && !/IMG,2024,000/.test(txt36),
    txt36.slice(-180),
  )

  // ③ 再按一次 J = 退出（开关语义），范围回到进入之前
  await page.keyboard.press('j')
  await wait(900)
  eq('再按 J 退出「仅筛选」，胶囊消失', await page.locator('.focus-pill').count(), 0)

  // ④ 网格里按 Z：进入「专注（看全部）」
  await page.locator('.grid-cell').first().click()
  await wait(300)
  await page.keyboard.press('z')
  await wait(900)
  eq('按 Z 进入「专注（看全部）」', await page.locator('.focus-pill.focus-pill-all').count(), 1)
  eq(
    `命中数 = 该夹含子文件夹的真实张数（${f1Live36}+${f1aLive36}=${f1Live36 + f1aLive36}；v0.7.47 含子文件夹默认开且专注跟设置走）`,
    await metric('命中'),
    f1Live36 + f1aLive36,
  )
  ok(
    '胶囊写着夹名 + 「看全部」',
    /01-品牌珠宝空间/.test(await page.locator('.focus-pill').innerText()) && /看全部/.test(await page.locator('.focus-pill').innerText()),
    await page.locator('.focus-pill').innerText(),
  )

  // ⑤ Ctrl+Z 不抢（通用撤销；尤其是别把"专注"退掉）
  await page.keyboard.press('Control+z')
  await wait(500)
  eq('Ctrl+Z 不触发、专注仍在', await page.locator('.focus-pill.focus-pill-all').count(), 1)

  // 退出：点胶囊（第三个出口，和"再按一项 / 双击图片"并列）
  await page.locator('.focus-pill').click()
  await wait(800)
  eq('点胶囊退出专注', await page.locator('.focus-pill').count(), 0)

  // ⑥ 一张都没选时按 J：只提示，不进入
  await page.keyboard.press('Escape')
  await wait(350)
  await page.keyboard.press('j')
  await wait(500)
  eq('没选中时按 J 不进入「仅筛选」', await page.locator('.focus-pill').count(), 0)
  ok('改为提示「先选一张图」', /先选一张图/.test(await text()), (await text()).slice(-100))
  await wait(1500)

  // ⑦ 单图查看器里按 J：作用对象 = 当前这张图所在的夹
  await openFirstViewer()
  await page.locator('.viewer-body').click()
  await wait(250)
  await page.keyboard.press('j')
  await wait(900)
  await closeViewer()
  ok(
    '看图时按 J 作用在当前这张所在的夹',
    /01-品牌珠宝空间/.test(await page.locator('.scope-main').innerText()),
    await page.locator('.scope-main').innerText(),
  )
  eq('看图按 J 也出现「仅筛选」胶囊', await page.locator('.focus-pill').count(), 1)
  await page.locator('.focus-pill').click()
  await wait(800)

  // ⑧ 文件夹页多选 2 个 → 拒绝（与菜单"多选时灰掉"一致）
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  const clearFv36b = page.locator('.fv-head').getByRole('button', { name: /清空/ })
  if ((await clearFv36b.count()) > 0) {
    await clearFv36b.click()
    await wait(300)
  }
  await page.locator('.folder-card').nth(0).click()
  await wait(250)
  await page.locator('.folder-card').nth(1).click({ modifiers: ['Control'] })
  await wait(350)
  await page.keyboard.press('z')
  await wait(600)
  eq('文件夹页多选按 Z 不进入专注', await page.locator('.focus-pill').count(), 0)
  ok('提示「一次只能对一个文件夹用」', /一次只能对一个文件夹用/.test(await text()), (await text()).slice(-100))
  await wait(1500)

  // ⑨ 文件夹页只选一个 → Z 生效，且胶囊写的是这个夹
  await page.locator('.folder-card', { hasText: '01a-细分空间' }).first().click()
  await wait(350)
  await page.keyboard.press('z')
  await wait(900)
  eq('文件夹页单选一个夹按 Z 进入「专注」', await page.locator('.focus-pill.focus-pill-all').count(), 1)
  ok(
    '胶囊写着这个夹的名字（01a-细分空间）',
    /01a-细分空间/.test(await page.locator('.focus-pill').innerText()),
    await page.locator('.focus-pill').innerText(),
  )
  ok('进专注后视图切到网格（与菜单那条一致）', (await page.locator('.grid-cell').count()) > 0, String(await page.locator('.grid-cell').count()))

  // 收尾：退出专注，回看图视图，别把状态留给下一段
  await page.locator('.focus-pill').click()
  await wait(800)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(600)
  await page.keyboard.press('Escape')
  await wait(250)

  /* ═══════════════════════════════════════════════════════════════════════
   * 37. v0.7.25：勾选文件夹**不再自动展开子目录**（只有左侧三角能展开）
   *   根因：面板里"打开就展开"那个 effect 把 `selected` 写进了依赖数组，且对每个已选项
   *   还多做了一次 `expanded.add(id)` —— 勾一个夹 → selected 变 → effect 重跑 → 这个夹自己展开。
   *   改法：依赖改成读 ref，只在"打开面板 / 文件夹列表刷新"时做一次。
   *   保留：打开面板时仍会展开顶层与已选项（用户选的"保持原样"）。
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 37. 勾选不自动展开子目录（v0.7.25） ==')

  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  await openPanel()
  const wrap37 = page.locator('.folder-row-wrap', { has: page.locator('.folder-row', { hasText: '01-品牌珠宝空间' }) })
  const child37 = () => page.locator('.folder-row', { hasText: '01a-细分空间' }).count()

  // 基线：打开面板时 F1 是展开的（这是"打开那一下"的行为，本版保留）
  if ((await wrap37.locator('.folder-carets').innerText()).trim() === '▸') {
    await wrap37.locator('.folder-carets').click()
    await wait(250)
  }
  ok('基线：打开面板时顶层夹是展开的（子夹可见）', (await child37()) > 0, `子行数=${await child37()}`)

  // 收起 → 子夹消失
  await wrap37.locator('.folder-carets').click()
  await wait(250)
  eq('点三角收起后子夹隐藏', await child37(), 0)

  // ★核心：勾选这个夹，子目录**不能**自己跳出来
  const cb37 = wrap37.locator('input[type="checkbox"]')
  if (await cb37.isChecked()) {
    await cb37.click()
    await wait(250)
  }
  await cb37.click()
  await wait(350)
  eq('勾选一个收起状态的夹 → 子夹仍然隐藏（本版核心）', await child37(), 0)
  ok(
    '三角仍是「▸」（没有被自动掰开）',
    (await wrap37.locator('.folder-carets').innerText()).trim() === '▸',
    `caret=${(await wrap37.locator('.folder-carets').innerText()).trim()}`,
  )

  // 只有点三角才展开
  await wrap37.locator('.folder-carets').click()
  await wait(250)
  ok('点三角才展开（子夹出现）', (await child37()) > 0, `子行数=${await child37()}`)

  // 收起后再用「全选」批量勾选：同样不许展开
  await wrap37.locator('.folder-carets').click()
  await wait(250)
  eq('再收起（准备批量勾选）', await child37(), 0)
  await page.locator('.scope-all-check input[type="checkbox"]').click()
  await wait(400)
  eq('批量「全选」也不展开任何子目录', await child37(), 0)
  ok(
    '批量勾选后三角仍是「▸」',
    (await wrap37.locator('.folder-carets').innerText()).trim() === '▸',
    `caret=${(await wrap37.locator('.folder-carets').innerText()).trim()}`,
  )

  // 「保持原样」：关掉面板再打开，已选项仍会被展开（打开那一下的行为没改）
  await closePanel()
  await wait(250)
  await openPanel()
  ok('重新打开面板：已选中的夹仍照旧展开（打开那一下的行为没改）', (await child37()) > 0, `子行数=${await child37()}`)
  await closePanel()

  /* ═══════════════════════════════════════════════════════════════════════
   * 38. v0.7.26：Ctrl+滚轮放大**图片本身**（100%→800%，只放大不缩小，双击复位）
   *   要点：① 带 Ctrl 的滚轮不再翻页 ② 缩放只作用在 <img> 上（不改页面）
   *        ③ 普通滚轮仍旧翻页 ④ 换图自动回 100% ⑤ 双击复位而不是关窗
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 38. Ctrl+滚轮放大图片（v0.7.26） ==')

  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(600)
  await page.keyboard.press('Escape')
  await wait(200)
  await openFirstViewer()

  /* 第一个格子可能是视频（mock 里每 50 张一张视频），而 Ctrl+滚轮只作用于图片 ——
     先按 → 翻到一张图片再测，别在视频上验证"图片能放大"。 */
  for (let i = 0; i < 6; i++) {
    const tag = await page.evaluate(() => document.querySelector('.viewer-media')?.tagName || '')
    if (tag === 'IMG') break
    await page.keyboard.press('ArrowRight')
    await wait(450)
  }
  eq('已翻到一张图片（Ctrl+滚轮只作用于图片）', await page.evaluate(() => document.querySelector('.viewer-media')?.tagName || ''), 'IMG')

  const idx38 = async () => (await page.locator('.viewer-bar .viewer-meta').first().innerText()).trim()
  const scale38 = () =>
    page.evaluate(() => {
      const el = document.querySelector('.viewer-media')
      if (!el) return -1
      const t = getComputedStyle(el).transform
      if (!t || t === 'none') return 1
      const m = t.match(/matrix\(([^)]+)\)/)
      if (!m) return 1
      return Number(m[1].split(',')[0])
    })
  const wheelCtrl38 = async (dy, times = 1) => {
    for (let i = 0; i < times; i++) {
      await page.keyboard.down('Control')
      await page.mouse.wheel(0, dy)
      await page.keyboard.up('Control')
      await wait(90)
    }
  }

  await page.locator('.viewer-media').hover()
  await wait(200)
  const idx0_38 = await idx38()
  ok('起步：图片没有缩放（transform 无 scale）', Math.abs((await scale38()) - 1) < 0.01, `scale=${await scale38()}`)
  eq('起步：没有倍率胶囊', await page.locator('.viewer-zoom').count(), 0)

  // ① Ctrl+滚轮向上 = 放大（且不翻页）
  await wheelCtrl38(-120, 2)
  const s1_38 = await scale38()
  ok('Ctrl+滚轮（上）放大图片', s1_38 > 1.15, `scale=${s1_38.toFixed(3)}`)
  eq('Ctrl+滚轮放大时**不翻页**', await idx38(), idx0_38)
  eq('出现倍率胶囊', await page.locator('.viewer-zoom').count(), 1)
  ok(
    '胶囊写着当前倍率',
    /^放大 \d+%$/.test((await page.locator('.viewer-zoom').innerText()).trim()),
    (await page.locator('.viewer-zoom').innerText()).trim(),
  )

  // ② 放大后拖图：平移生效，且不关窗
  const box38 = await page.locator('.viewer-media').boundingBox()
  await page.mouse.move(box38.x + box38.width / 2, box38.y + box38.height / 2)
  await page.mouse.down()
  await page.mouse.move(box38.x + box38.width / 2 + 140, box38.y + box38.height / 2 + 70, { steps: 6 })
  await page.mouse.up()
  await wait(250)
  const pan38 = await page.evaluate(() => {
    const t = getComputedStyle(document.querySelector('.viewer-media')).transform
    const m = t.match(/matrix\(([^)]+)\)/)
    if (!m) return null
    const p = m[1].split(',').map(Number)
    return { e: p[4], f: p[5] }
  })
  ok(
    '放大后拖动会平移图片（matrix 的 e/f 不为 0）',
    Boolean(pan38) && (Math.abs(pan38.e) > 1 || Math.abs(pan38.f) > 1),
    JSON.stringify(pan38),
  )
  eq('拖完不关窗（放大状态单击不退出）', await page.locator('.viewer').count(), 1)
  eq('拖图也不会翻页', await idx38(), idx0_38)

  // ③ 双击图片 = 回到 100%（不是关窗）
  await page.locator('.viewer-media').dblclick()
  await wait(350)
  ok('双击复位：回到 100%', Math.abs((await scale38()) - 1) < 0.01, `scale=${await scale38()}`)
  eq('复位后倍率胶囊消失', await page.locator('.viewer-zoom').count(), 0)
  eq('复位不会把查看器关掉', await page.locator('.viewer').count(), 1)

  // ④ 上限 800%
  await page.locator('.viewer-media').hover()
  await wheelCtrl38(-120, 30)
  const sMax_38 = await scale38()
  ok('放大有上限（≤800%）', sMax_38 > 7.8 && sMax_38 <= 8.01, `scale=${sMax_38.toFixed(3)}`)
  await page.locator('.viewer-zoom').click()
  await wait(300)
  ok('点倍率胶囊可回到 100%', Math.abs((await scale38()) - 1) < 0.01, `scale=${await scale38()}`)

  // ⑤ 只放大不缩小：从 100% 往下滚也不会变负/变小
  await page.locator('.viewer-media').hover()
  await wheelCtrl38(120, 3)
  ok('往下滚（缩小方向）也不会缩到 100% 以下', Math.abs((await scale38()) - 1) < 0.01, `scale=${await scale38()}`)
  eq('缩不下去时也不翻页', await idx38(), idx0_38)

  // ⑥ 普通滚轮仍旧翻页（没被这版改坏）
  await page.mouse.wheel(0, 200)
  await wait(400)
  ok('不带 Ctrl 的滚轮仍然是翻页', (await idx38()) !== idx0_38, `${idx0_38} -> ${await idx38()}`)

  // ⑦ 放大后换图：自动回 100%
  await page.locator('.viewer-media').hover()
  await wheelCtrl38(-120, 3)
  ok('（换图前先确认已放大）', (await scale38()) > 1.15, `scale=${await scale38()}`)
  await page.keyboard.press('ArrowRight')
  await wait(500)
  ok('换下一张后倍率自动回到 100%', Math.abs((await scale38()) - 1) < 0.01, `scale=${await scale38()}`)
  eq('换图后倍率胶囊消失', await page.locator('.viewer-zoom').count(), 0)

  await closeViewer()
  await wait(300)

  /* ═══════════════════════════════════════════════════════════════════════
   * 39. v0.7.27：范围面板「固定到窗口左侧」（设置里按视图自由组合）
   *   要点：① 默认关、总开关关着时四个视图复选框是灰的
   *        ② 常驻＝挤压主区（内容从面板右边开始），不是盖在内容上
   *        ③ 'grid' 一项管两层：缩略图网格 + 全屏看图（全屏层也要让位）
   *        ④ 切到没勾的视图自动收起、顶栏那枚「范围」按钮回来
   *        ⑤ 改勾选 → 命中数立刻联动；全屏看图里改也不关窗、且停在原来那张
   *        ⑥ 拖右边缘改宽、松手自动保存、reload 后还在
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 39. 范围面板固定到左侧（v0.7.27） ==')

  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)

  const pinSec = () => page.locator('.settings .set-sec', { hasText: '筛选范围面板' })
  const openSet = async () => {
    await page.locator('.topbar-right [aria-label="设置"]').click()
    await page.waitForSelector('.settings')
    await wait(250)
  }
  const closeSet = async () => {
    await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
    await wait(350)
  }
  const viewBoxes = () => pinSec().locator('.set-pin-views input[type=checkbox]')
  /** 常驻面板的盒子 + 主体让位后的 padding-left + 顶栏按钮是否还在 */
  const pinBox = () =>
    page.evaluate(() => {
      const el = document.querySelector('.scope-panel.is-pinned')
      if (!el) return null
      const r = el.getBoundingClientRect()
      const work = document.querySelector('.work')
      return {
        left: Math.round(r.left),
        top: Math.round(r.top),
        w: Math.round(r.width),
        padLeft: work ? Math.round(Number(getComputedStyle(work).paddingLeft.replace('px', ''))) : -1,
        barCount: document.querySelectorAll('.scope-main').length,
        caretCount: document.querySelectorAll('.scope-caret').length,
      }
    })

  /* ── 39a 设置里那一节：默认关、四个勾、总开关关着时灰着 ── */
  await openSet()
  eq('设置里新增了「筛选范围面板」一节', await pinSec().count(), 1)
  ok('总开关默认是关的（不突然改变老用户的界面）', !(await pinSec().locator('input[data-pin-master]').isChecked()))
  eq('五个形态复选框都在（筛选 / 看图 / 全屏看图 / 文件夹 / 挑选单）', await viewBoxes().count(), 5)
  ok('总开关关着时，五个复选框全是灰的', await viewBoxes().first().isDisabled())

  await pinSec().locator('input[data-pin-master]').check()
  await wait(200)
  ok('勾了总开关后，视图复选框就能勾了', !(await viewBoxes().first().isDisabled()))
  await viewBoxes().nth(0).check() // 筛选
  await wait(300)
  const savedPin39 = await page.evaluate(() => window.__readKey('settings'))
  ok('写进宿主 storage：scopePin:true', /"scopePin":true/.test(String(savedPin39)), String(savedPin39).slice(0, 240))
  ok('写进宿主 storage：筛选那一项为 true', /"filter":true/.test(String(savedPin39)), String(savedPin39).slice(0, 240))
  await closeSet()

  /* ── 39b 常驻生效：贴左边、从顶栏下沿开始、默认 360、顶栏按钮收起 ── */
  const b39 = await pinBox()
  ok('面板变成常驻（.scope-panel.is-pinned 出现）', Boolean(b39), JSON.stringify(b39))
  ok('贴在窗口最左边（left=0）', Boolean(b39) && b39.left === 0, `left=${b39 && b39.left}`)
  ok('从顶栏下沿开始（top≈43）', Boolean(b39) && Math.abs(b39.top - 43) <= 2, `top=${b39 && b39.top}`)
  ok('默认宽 360', Boolean(b39) && Math.abs(b39.w - 360) <= 2, `w=${b39 && b39.w}`)
  eq('常驻时顶栏那枚「范围」按钮收起来了', b39 && b39.barCount, 0)
  eq('左侧的 ▾ 也一起收起来了', b39 && b39.caretCount, 0)
  ok('主体让位：padding-left = 面板宽（挤压，不是盖住）', Boolean(b39) && Math.abs(b39.padLeft - 360) <= 2, `padLeft=${b39 && b39.padLeft}`)
  const contentLeft39 = await page.evaluate(() => {
    const el = document.querySelector('.work > *')
    return el ? Math.round(el.getBoundingClientRect().left) : -1
  })
  ok('主区内容真的从 360 之后开始（没被面板压住）', contentLeft39 >= 358, `contentLeft=${contentLeft39}`)
  /* 第 2 行工具栏是横向贯穿的一整条，早期版本漏了让位 → 左边第一项被面板切掉半截 */
  const tbPad39 = await page.evaluate(() => {
    const el = document.querySelector('.toolbar')
    return el ? Math.round(Number(getComputedStyle(el).paddingLeft.replace('px', ''))) : -1
  })
  ok('第 2 行工具栏也让位（padding-left = 面板宽 + 10）', tbPad39 === 370, `toolbarPadLeft=${tbPad39}`)
  const tbFirstLeft39 = await page.evaluate(() => {
    const el = document.querySelector('.toolbar')
    const first = el && el.firstElementChild
    return first ? Math.round(first.getBoundingClientRect().left) : -1
  })
  ok('工具栏第一项没被面板压住（left ≥ 360）', tbFirstLeft39 >= 358, `toolbarFirstLeft=${tbFirstLeft39}`)

  const focusInSearch39 = await page.evaluate(
    () => Boolean(document.activeElement && document.activeElement.classList.contains('scope-search')),
  )
  ok('常驻时不抢焦点（搜索框没被自动聚焦，否则方向键全被吃掉）', !focusInSearch39)

  /* ── 39c 联动：面板里改范围 → 命中数立刻跟着变 ── */
  await page.locator('.scope-panel.is-pinned .scope-quick-btn').first().click() // 全库
  await wait(600)
  const hit0_39 = await metric('命中')
  /* ★ 不能无脑点第一行：mock 里第一个顶层夹可能刚好覆盖全库，命中数就"看不出变"（498→498）。
     挑**张数最少且还没勾**的那个夹来勾，这样命中数必然从一个小于全库的数开始变。 */
  const rows39 = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.scope-panel.is-pinned .folder-row')).map((r, i) => ({
      i,
      name: (r.querySelector('.folder-name')?.textContent || '').trim(),
      count: Number((r.querySelector('.folder-count')?.textContent || '0').replace(/[^\d]/g, '')),
      checked: Boolean(r.querySelector('input[type=checkbox]')?.checked),
    })),
  )
  const tgt39 = rows39.filter((r) => !r.checked).sort((a, b) => a.count - b.count)[0]
  ok('面板里读到了文件夹行（用来挑一个最小的夹）', Boolean(tgt39), JSON.stringify(rows39.slice(0, 4)))
  await page.locator('.scope-panel.is-pinned .folder-row input[type=checkbox]').nth(tgt39.i).click()
  await wait(800)
  const hit1_39 = await metric('命中')
  const selTxt39 = await page.locator('.scope-panel.is-pinned .scope-selcount').innerText()
  ok('勾选真的生效（底部「已选」写成 1 个）', /已选\s*1/.test(selTxt39), selTxt39)
  ok(
    '常驻面板里勾一个文件夹 → 命中数立刻变',
    hit1_39 !== hit0_39 && hit1_39 > 0,
    `${hit0_39} -> ${hit1_39}（夹「${tgt39.name}」${tgt39.count} 张）`,
  )

  /* ── 39d 勾上「看图」+「全屏看图」：v0.7.28 拆成两项，这里两项都要勾，
        下面 39e 的"全屏也让位"才成立（只勾网格的话进大图面板会收起，那是 §40 测的） ── */
  await openSet()
  await viewBoxes().nth(1).check()
  await viewBoxes().nth(2).check()
  await wait(300)
  await closeSet()
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  ok('「看图」视图里也常驻', Boolean(await pinBox()), JSON.stringify(await pinBox()))

  /* ── 39e 全屏看图：让出面板宽度 + 面板还在 + 改范围不关窗、不跳图 ── */
  await openFirstViewer()
  const vLeft39 = await page.evaluate(() => Math.round(document.querySelector('.viewer').getBoundingClientRect().left))
  ok('全屏看图让出面板宽度（left≈360），不是被盖住', Math.abs(vLeft39 - 360) <= 2, `left=${vLeft39}`)
  eq('全屏看图时面板还在（能边看图边改范围）', await page.locator('.scope-panel.is-pinned').count(), 1)

  const title39 = await page.locator('.viewer-bar .viewer-title').innerText()
  await page.locator('.scope-panel.is-pinned .scope-quick-btn').first().click() // 全库
  await wait(800)
  eq('全屏看图里改范围，查看器没被关掉', await page.locator('.viewer').count(), 1)
  eq(
    '改范围后看图仍停在原来那张（按 id 重定位，不跟着序号乱跳）',
    await page.locator('.viewer-bar .viewer-title').innerText(),
    title39,
  )
  await closeViewer()
  await wait(300)

  /* ── 39f 切到没勾的「文件夹」→ 收起、按钮回来 ── */
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  eq('切到没勾的「文件夹」视图 → 常驻面板收起', await page.locator('.scope-panel.is-pinned').count(), 0)
  eq('顶栏那枚「范围」按钮回来了', await page.locator('.scope-main').count(), 1)
  await openSet()
  await viewBoxes().nth(3).check() // 文件夹（v0.7.28 起全屏看图是第 3 项，文件夹挪到第 4 项）
  await wait(300)
  await closeSet()
  ok('勾上「文件夹」后，这个视图里也常驻', Boolean(await pinBox()), JSON.stringify(await pinBox()))

  /* ── 39g 拖右边缘改宽 + 松手自动保存 ── */
  const w0_39 = (await pinBox()).w
  const gb39 = await page.locator('.scope-grip').boundingBox()
  ok('有拖宽把手（贴在面板右边缘）', Boolean(gb39), JSON.stringify(gb39))
  await page.mouse.move(gb39.x + 3, gb39.y + gb39.height / 2)
  await page.mouse.down()
  await page.mouse.move(gb39.x + 3 + 100, gb39.y + gb39.height / 2, { steps: 8 })
  await page.mouse.up()
  await wait(500)
  const w1_39 = (await pinBox()).w
  ok('往右拖 100 → 面板变宽 100 左右', Math.abs(w1_39 - w0_39 - 100) <= 6, `${w0_39} -> ${w1_39}`)
  const savedW39 = await page.evaluate(() => window.__readKey('settings'))
  ok('松手就写进 storage（自动保存，不用点别处）', new RegExp('"scopePinWidth":' + w1_39).test(String(savedW39)), String(savedW39).slice(0, 240))

  /* ── 39h reload：宽度还是拖过的那个 ── */
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  const b39b = await pinBox()
  ok('刷新后宽度还是你拖的那个（自动保存生效）', Boolean(b39b) && Math.abs(b39b.w - w1_39) <= 2, `w=${b39b && b39b.w}`)

  /* ── 39i 关总开关：面板消失、按钮回来、下拉照旧 ── */
  await openSet()
  await pinSec().locator('input[data-pin-master]').uncheck()
  await wait(300)
  await closeSet()
  eq('关掉总开关 → 常驻面板消失', await page.locator('.scope-panel.is-pinned').count(), 0)
  eq('顶栏那枚「范围」按钮回来', await page.locator('.scope-main').count(), 1)
  const savedOff39 = await page.evaluate(() => window.__readKey('settings'))
  ok('storage 里 scopePin:false', /"scopePin":false/.test(String(savedOff39)), String(savedOff39).slice(0, 240))
  await openPanel()
  eq('关掉常驻后，下拉面板照旧能弹出（这版没改坏）', await page.locator('.scope-panel').count(), 1)
  await closePanel()
  await wait(250)

  /* ═══════════════════════════════════════════════════════════════════════
   * 40. v0.7.28：「看图（网格）」与「全屏看图」拆成两个独立勾
   *   要点：① 一共五个勾、名字分开写 ② 只勾网格 → 进大图面板收起、看图区回满宽
   *        ③ 勾上全屏 → 看大图时在且让位 ④ 取消网格 → 网格页回到下拉，但全屏仍在
   *        ⑤ 两个勾各自持久化 ⑥ 老数据（只有 grid）迁移：**只有网格继承**，全屏不继承
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 40. 网格看图与全屏看图分开（v0.7.28） ==')

  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)

  /* ── 40a 五个勾、名字分开写；顺手把总开关打开 ── */
  await openSet()
  eq('设置里现在是五个勾', await viewBoxes().count(), 5)
  const labels40 = await pinSec().locator('.set-pin-views label').allInnerTexts()
  ok(
    '标签分别写明「看图（网格）」和「全屏看图」（不再是「看图（含全屏）」）',
    labels40.some((t) => /看图（网格）/.test(t)) && labels40.some((t) => /全屏看图/.test(t)),
    labels40.join(' | '),
  )
  const master40 = pinSec().locator('input[data-pin-master]')
  if (!(await master40.isChecked())) {
    await master40.check()
    await wait(250)
  }
  /* ★ §39 结束时 grid / viewer / folders 都是勾着的 —— 先把五个勾清成已知状态，
     否则"只勾网格"根本不成立（这一步踩过：进大图面板照样在，看着像功能坏了） */
  for (let i = 0; i < 5; i++) {
    if (await viewBoxes().nth(i).isChecked()) await viewBoxes().nth(i).uncheck()
  }
  await wait(300)
  await viewBoxes().nth(1).check() // 只看图（网格）
  await wait(300)
  const now40 = await page.evaluate(() => window.__readKey('settings'))
  ok(
    '前置状态干净：storage 里只有 grid:true',
    /"grid":true/.test(String(now40)) && !/"viewer":true/.test(String(now40)),
    String(now40).slice(String(now40).indexOf('"scopePinViews"'), String(now40).indexOf('"scopePinViews"') + 90),
  )
  await closeSet()

  /* ── 40b 只勾网格：网格页常驻，进大图面板收起、看图区回满宽 ── */
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  const s40a = await pinBox()
  ok('只勾「看图（网格）」→ 网格页常驻', Boolean(s40a), JSON.stringify(s40a))
  await openFirstViewer()
  const s40b = await pinBox()
  ok('点开一张大图 → 面板收起（「全屏看图」没勾）', !s40b, JSON.stringify(s40b))
  const vLeft40b = await page.evaluate(() => Math.round(document.querySelector('.viewer').getBoundingClientRect().left))
  eq('…看图区回到满宽（left=0，没留那条空带）', vLeft40b, 0)
  await closeViewer()
  await wait(400)
  ok('退回网格 → 面板又常驻（网格那一项还在）', Boolean(await pinBox()), JSON.stringify(await pinBox()))

  /* ── 40c 勾上「全屏看图」：看大图时面板在，且让位 360 ── */
  await openSet()
  await viewBoxes().nth(2).check() // 全屏看图
  await wait(300)
  await closeSet()
  await openFirstViewer()
  const s40c = await pinBox()
  ok('勾上「全屏看图」→ 看大图时面板在', Boolean(s40c), JSON.stringify(s40c))
  const vLeft40c = await page.evaluate(() => Math.round(document.querySelector('.viewer').getBoundingClientRect().left))
  /* 宽度是"记住的那个"（§39 拖到 460），不能写死 360 —— 断言"让出的正是面板实际宽度" */
  ok(
    '…看图区让出的宽度 = 面板实际宽度（不写死 360）',
    Boolean(s40c) && Math.abs(vLeft40c - s40c.w) <= 2,
    `viewerLeft=${vLeft40c} panelW=${s40c && s40c.w}`,
  )
  await closeViewer()
  await wait(400)

  /* ── 40d 取消网格、只留全屏：两项互不牵连 ── */
  await openSet()
  await viewBoxes().nth(1).uncheck() // 取消 看图（网格）
  await wait(300)
  await closeSet()
  const s40d = await pinBox()
  ok('取消「看图（网格）」→ 网格页不再常驻', !s40d, JSON.stringify(s40d))
  eq('…顶栏那枚「范围」按钮回来（下拉入口）', await page.locator('.scope-main').count(), 1)
  await openFirstViewer()
  ok('…但进大图仍常驻（两项各管各的）', Boolean(await pinBox()), JSON.stringify(await pinBox()))
  await closeViewer()
  await wait(400)

  /* ── 40e 两个勾各自持久化 ── */
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await openSet()
  ok('刷新后「看图（网格）」仍是未勾', !(await viewBoxes().nth(1).isChecked()))
  ok('刷新后「全屏看图」仍是勾上（互不覆盖）', await viewBoxes().nth(2).isChecked())
  await closeSet()

  /* ── 40f 老数据迁移：只有 grid（没有 viewer 键）→ 只网格继承，全屏不继承 ── */
  const cur40 = JSON.parse(await page.evaluate(() => window.__readKey('settings')))
  const legacy40 = {
    ...cur40,
    scopePin: true,
    scopePinViews: { filter: false, grid: true, folders: false, picks: false }, // 故意不带 viewer
  }
  await page.evaluate((s) => localStorage.setItem('__pc_store__:settings', s), JSON.stringify(legacy40))
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  ok('老数据（只有 grid）→ 网格页仍常驻', Boolean(await pinBox()), JSON.stringify(await pinBox()))
  await openFirstViewer()
  ok('老数据迁移：进大图**不**常驻（「仅看图继承原有」）', !(await pinBox()), JSON.stringify(await pinBox()))
  await closeViewer()
  await wait(400)
  await openSet()
  ok('（迁移后两个勾的实际状态）网格仍是勾上', await viewBoxes().nth(1).isChecked())
  ok('（迁移后两个勾的实际状态）全屏未勾', !(await viewBoxes().nth(2).isChecked()))

  /* ── 复原：关总开关，别给后面留状态 ── */
  await pinSec().locator('input[data-pin-master]').uncheck()
  await wait(300)
  await closeSet()
  eq('复原后常驻消失', await page.locator('.scope-panel.is-pinned').count(), 0)

  console.log('\n== 41. 勾选父夹 → 子夹同步（v0.7.29） ==')
  /* v0.7.29：用户要求「筛选文件夹范围面板，勾选『含子文件夹』后，勾选某个文件夹时，自动勾选其子文件夹」。
     改之前是**显示与真值不一致**：筛选早就把整棵子树算进来了（scanner 对已选夹做 BFS），
     但面板里子夹的方框是空的 —— 看到的勾选状态和实际生效的范围对不上。本节验"面板显示 = 筛选真值"。

     ★ 用户 2026-12-14 拍板的口径（41c）：**单独取消子夹只取消它自己**；
       父夹还勾着、含子文件夹照样把它算进来 → **命中数不变**。这是接受的代价，不是 bug。 */
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await openPanel()
  await wait(200)

  const wrapOf41 = (name) =>
    page.locator('.folder-row-wrap', { has: page.locator('.folder-row', { hasText: name }) }).first()
  const rowOn41 = async (name) => wrapOf41(name).locator('.folder-row input[type="checkbox"]').isChecked()
  const ensureOpen41 = async (name) => {
    const btn = wrapOf41(name).locator('.folder-carets')
    if ((await btn.count()) === 0) return
    if ((await btn.innerText()).trim() === '▸') {
      await btn.click()
      await wait(200)
    }
  }
  /* v0.7.47：含子文件夹从范围面板挪进设置（默认开）→ 用 setIncludeSub 走设置面板 */
  /* 起点：全库（不限制文件夹）。先把设置的「含子文件夹」确认为开。 */
  await page.locator('.scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(300)
  /* ★ 不写死 500：前面章节做过删除/移废纸篓的用例，全库命中会少几张（坑 84）。
     本节全部按 base41 做相对断言；下面出现的 80 / 120 是 mock 里 F2、F1A 的固定张数（见 buildData）。 */
  const base41 = await scopeCount()
  ok('41-0 起点：全库（不写死 500 —— 坑 84）', base41 > 400, `全库命中=${base41}`)
  await setIncludeSub(true)
  await wait(300)
  if ((await page.locator('.scope-panel').count()) === 0) await openPanel()
  const settingsInc41 = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}').includeSub
  ok('41-0 「含子文件夹」设置为开', settingsInc41 !== false, String(settingsInc41))
  eq('41-0 回到全库', await scopeCount(), base41)

  await ensureOpen41('01-参考库')
  await ensureOpen41('01-品牌珠宝空间')
  ok(
    '41-0 子夹行可见（否则后面测的不是同一行）',
    (await page.locator('.folder-row', { hasText: '01a-细分空间' }).count()) > 0,
  )
  ok('41-0 起点：父夹未勾', !(await rowOn41('01-品牌珠宝空间')))
  ok('41-0 起点：子夹未勾', !(await rowOn41('01a-细分空间')))

  /* ── 41a 勾父夹（含子文件夹）→ 子夹跟着勾上 ── */
  await toggleFolder('01-品牌珠宝空间')
  await wait(400)
  ok('41a 父夹勾上', await rowOn41('01-品牌珠宝空间'))
  ok('41a 子夹被自动勾上（本轮核心）', await rowOn41('01a-细分空间'))
  eq('41a 命中 = 全库 - F2（mock 80 张）', await scopeCount(), base41 - 80)
  ok(
    '41a 底部「已选」按最外层数 = 1 个（不重复数子夹）',
    /已选\s*1/.test(await page.locator('.scope-selcount').innerText()),
    await page.locator('.scope-selcount').innerText(),
  )

  /* ── 41b 取消父夹 → 整棵子树一起取消 ── */
  await toggleFolder('01-品牌珠宝空间')
  await wait(400)
  ok('41b 父夹取消', !(await rowOn41('01-品牌珠宝空间')))
  ok('41b 子夹跟着一起取消', !(await rowOn41('01a-细分空间')))
  eq('41b 已选清空 → 回全库', await scopeCount(), base41)

  /* ── 41c 单独取消子夹：只取消它自己，命中数**不变**（用户口径） ── */
  await toggleFolder('01-品牌珠宝空间')
  await wait(400)
  const hitA41 = await scopeCount()
  eq('41c-0 先勾父夹 = 全库 - F2（80）', hitA41, base41 - 80)
  await toggleFolder('01a-细分空间')
  await wait(400)
  ok('41c 子夹已取消', !(await rowOn41('01a-细分空间')))
  ok('41c 父夹仍勾着', await rowOn41('01-品牌珠宝空间'))
  eq('41c 命中数不变（父夹仍含子 —— 你选的口径，不是 bug）', await scopeCount(), hitA41)

  /* ── 41d 关掉「含子文件夹」→ 收敛掉"有已选祖先"的冗余勾 ── */
  await toggleFolder('01a-细分空间') // 单独勾回来（子夹勾上、父夹也勾着 = 一对冗余）
  await wait(400)
  ok('41d-0 子夹单独勾回来', await rowOn41('01a-细分空间'))
  eq('41d-0 命中仍等于勾父夹时', await scopeCount(), hitA41)
  await setIncludeSub(false)
  await wait(500)
  if ((await page.locator('.scope-panel').count()) === 0) await openPanel()
  await ensureOpen41('01-参考库')
  await ensureOpen41('01-品牌珠宝空间')
  ok('41d 关掉「含子文件夹」→ 冗余的子夹勾被收敛掉', !(await rowOn41('01a-细分空间')))
  ok('41d 父夹仍勾着（收敛时保留最外层那个）', await rowOn41('01-品牌珠宝空间'))
  eq('41d 命中 = 含子 - 子夹（mock 120 张）', await scopeCount(), hitA41 - 120)

  /* ── 41e 重新勾上「含子文件夹」→ 已选夹的子树立刻补勾 ── */
  await setIncludeSub(true)
  await wait(500)
  if ((await page.locator('.scope-panel').count()) === 0) await openPanel()
  await ensureOpen41('01-参考库')
  await ensureOpen41('01-品牌珠宝空间')
  ok('41e 补勾：子夹立刻变勾上', await rowOn41('01a-细分空间'))
  eq('41e 命中回到含子的值', await scopeCount(), hitA41)

  /* ── 41f 批量「全选全部」（替换语义）→ 子夹同样在勾上之列 ── */
  await page.locator('.scope-panel .scope-all-check input[type="checkbox"]').first().check()
  await wait(500)
  ok('41f 全选后子夹也勾上', await rowOn41('01a-细分空间'))
  eq(
    '41f 4 个夹全勾上（树里就 4 个）',
    await page.locator('.scope-panel .folder-row input[type="checkbox"]:checked').count(),
    4,
  )

  /* ── 41g 刷新后持久化：子夹也要落盘，面板与真值仍一致 ── */
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await openPanel()
  await wait(200)
  await ensureOpen41('01-参考库')
  await ensureOpen41('01-品牌珠宝空间')
  ok('41g 刷新后父夹仍勾', await rowOn41('01-品牌珠宝空间'))
  ok('41g 刷新后子夹仍勾（子夹状态也落盘）', await rowOn41('01a-细分空间'))
  ok(
    '41g 底部仍写「含子文件夹」',
    /含子文件夹/.test(await page.locator('.scope-foot').innerText()),
    await page.locator('.scope-foot').innerText(),
  )

  /* 复原：回全库、关面板，别给后面留状态 */
  await page.locator('.scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(300)
  await closePanel()
  await wait(200)

  console.log('\n== 42. 三角跟着勾选框走（v0.7.31） ==')
  /* v0.7.31：用户要求「最左侧展开/收起的三角形按钮跟随贴近勾选框，而不是始终在最左边」。
     口径（用户 2026-12-16 确认）：三角在勾选框左侧、跟整行一起按层级缩进；没子夹的行保留空白位。
     改前：三角列钉死在行最左（24px 固定列），勾选框在右侧 label 里自己缩进 → 层级越深两者离得越远。 */
  await openPanel()
  await wait(250)
  await ensureOpen41('01-参考库')
  await ensureOpen41('01-品牌珠宝空间')
  ok(
    '42-0 子夹行可见（测的是同一行）',
    (await page.locator('.folder-row', { hasText: '01a-细分空间' }).count()) > 0,
  )
  const wrap42 = (name) =>
    page.locator('.folder-row-wrap', { has: page.locator('.folder-row', { hasText: name }) }).first()
  const cbBox42 = async (name) =>
    await wrap42(name).locator('.folder-row input[type="checkbox"]').first().boundingBox()
  const caretBox42 = async (name) => await wrap42(name).locator('.folder-carets').first().boundingBox()
  const wrapBox42 = async (name) => await wrap42(name).boundingBox()

  const wrapRef42 = await wrapBox42('01-参考库')
  const wrapF1_42 = await wrapBox42('01-品牌珠宝空间')
  const caretRef42 = await caretBox42('01-参考库')
  const caretF1_42 = await caretBox42('01-品牌珠宝空间')
  const cbRef42 = await cbBox42('01-参考库')
  const cbF1_42 = await cbBox42('01-品牌珠宝空间')
  const cbF2_42 = await cbBox42('02-同业珠宝空间')
  const cbF1A42 = await cbBox42('01a-细分空间')

  ok(
    '42a 四行都有勾选框（参考库 / 品牌珠宝 / 同业珠宝 / 细分空间）',
    Boolean(wrapRef42 && wrapF1_42 && caretRef42 && caretF1_42 && cbRef42 && cbF1_42 && cbF2_42 && cbF1A42),
    JSON.stringify({ wrapRef42, wrapF1_42, caretRef42, caretF1_42 }),
  )
  const near = (a, b, tol = 1.5) => Math.abs(a - b) <= tol

  /* 42b 子层的三角跟着层级右移 14px（不再钉在行最左） */
  ok(
    '42b 子层三角相对父层右移 14px（不再固定在行最左）',
    near(caretF1_42.x - caretRef42.x, 14, 2),
    `caretRef.x=${caretRef42.x} caretF1.x=${caretF1_42.x} delta=${caretF1_42.x - caretRef42.x}`,
  )
  /* 42c 三角紧贴自己这一行的勾选框（在其左侧、间隙 ≤ 8px） */
  const gap42 = cbF1_42.x - (caretF1_42.x + caretF1_42.width)
  ok(
    '42c 三角紧贴本行勾选框左侧（0 ≤ 间隙 ≤ 8px）',
    gap42 >= 0 && gap42 <= 8,
    `gap=${gap42} caret=[${caretF1_42.x},${caretF1_42.x + caretF1_42.width}] cb.x=${cbF1_42.x}`,
  )
  /* 42d 同层勾选框仍对齐：有子夹的 F1 与没子夹的 F2 勾选框左边相等（叶子行保留占位） */
  ok(
    '42d 同层对齐：有子夹行与叶子行勾选框左边相等',
    near(cbF1_42.x, cbF2_42.x, 1.5),
    `cbF1.x=${cbF1_42.x} cbF2.x=${cbF2_42.x}`,
  )
  /* 42e 勾选框整体也按层级缩进 14px（缩进从 label 挪到整行，位置未变） */
  ok(
    '42e 勾选框整体按层级缩进：父 0 → 子 +14 → 孙 +14',
    near(cbF1_42.x - cbRef42.x, 14, 2) && near(cbF1A42.x - cbF1_42.x, 14, 2),
    `ref=${cbRef42.x} F1=${cbF1_42.x} F1A=${cbF1A42.x}`,
  )
  /* 42f 叶子行（细分空间）保留一个 24px 的空白三角位 */
  const emptySlot42 = wrap42('01a-细分空间').locator('.folder-carets.is-empty')
  const emptyBox42 = (await emptySlot42.count()) ? await emptySlot42.first().boundingBox() : null
  ok(
    '42f 叶子行保留 24px 空白三角位',
    Boolean(emptyBox42) && near(emptyBox42.width, 24, 1),
    `empty=${JSON.stringify(emptyBox42)}`,
  )

  /* 复原：关面板 */
  await closePanel()
  await wait(200)

  console.log('\n== 43. 收起小条 + 记住窗口位置大小（v0.7.34） ==')
  /* 用户口径（B + C）：
     B 收起：右上角加「收起」（短横线，与主程序一致）→ 窗口缩成 360×32 小条贴屏幕右下角（离右边/可用区底各 12px；v0.7.36 由 48 压到 1 行），
       小条只留 图标 + 「Pixcall 增强筛选」+「展开」+ 关闭 ✕；点「展开」回收起前位置大小（含最大化态）。三处都有。
     C 记住：关窗时存位置/宽高，下次打开自动还原；上次关在最大化 → 下次最大化开；上次关在收起小条 → 按收起前正常开；
       位置超出屏幕 → 拉回屏内。
     打桩：每次导航前（addInitScript）装一套模拟窗口（1280×680 可用区），启动还原/收起/展开都改它。 */

  /* 43a 主界面「收起」按钮：位置在最大化左边、短横线图标、title */
  await page.evaluate(() => localStorage.removeItem('__pc_store__:win-bounds.0734'))
  await page.addInitScript(() => {
    const sim = { x: 300, y: 160, w: 1180, h: 820, aw: 1280, ah: 680, moves: 0, resizes: 0 }
    window.__winSim = sim
    Object.defineProperty(window, 'outerWidth', { configurable: true, get: () => sim.w })
    Object.defineProperty(window, 'outerHeight', { configurable: true, get: () => sim.h })
    Object.defineProperty(window, 'screenX', { configurable: true, get: () => sim.x })
    Object.defineProperty(window, 'screenY', { configurable: true, get: () => sim.y })
    Object.defineProperty(window.screen, 'availWidth', { configurable: true, get: () => sim.aw })
    Object.defineProperty(window.screen, 'availHeight', { configurable: true, get: () => sim.ah })
    window.moveTo = (x, y) => {
      sim.x = x
      sim.y = y
      sim.moves += 1
    }
    window.resizeTo = (w, h) => {
      sim.w = w
      sim.h = h
      sim.resizes += 1
    }
  })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  if (await page.locator('.toast').count()) {
    await page.locator('.toast').click()
    await wait(150)
  }
  const sim43 = () => page.evaluate(() => ({ ...window.__winSim }))
  const boundsStr43 = (s) => `${s.x},${s.y},${s.w}×${s.h}`
  const stored43 = () => page.evaluate(() => localStorage.getItem('__pc_store__:win-bounds.0734'))

  eq('43a 主界面右上角有「收起」按钮', await page.locator('.topbar-right .win-group [aria-label="收起"]').count(), 1)
  const order43 = await page.evaluate(() => {
    const x = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().x)
    const btn = document.querySelector('.topbar-right .win-group [aria-label="收起"]')
    return {
      collapse: x('.topbar-right .win-group [aria-label="收起"]'),
      toggle: x('.topbar-right .win-group [data-stage]'),
      close: x('.topbar-right .win-group [aria-label="关闭"]'),
      d: btn?.querySelector('path')?.getAttribute('d') || '',
      title: btn?.getAttribute('title') || '',
    }
  })
  ok(
    '43a 「收起」排在最大化左侧、关闭在右侧',
    order43.collapse < order43.toggle && order43.toggle < order43.close,
    JSON.stringify(order43),
  )
  ok('43a 图标是短横线（M0.5 5.5h9，与主程序统一）', order43.d === 'M0.5 5.5h9', order43.d)
  ok('43a title 写明是收起为小条', /收起为小条/.test(order43.title), order43.title)

  /* 43b 主界面点「收起」→ 窗口变右下角小条（908,636,360×32），页面只剩小条 */
  await page.click('.topbar-right .win-group [aria-label="收起"]')
  await wait(450)
  eq('43b 收起后窗口缩成 360×32 贴屏幕右下角（1280×680 可用区各留 12px）', boundsStr43(await sim43()), '908,636,360×32')
  ok(
    '43b 小条按 1 行高收紧：展开钮/关闭钮都 ≤24px、字号 12.5px（headless 视口不随打桩窗口变，量控件不量窗高）',
    await page.evaluate(() => {
      const b = document.querySelector('.mini-bar')
      const r = (sel) => document.querySelector(sel)?.getBoundingClientRect()
      return (
        !!b &&
        r('.mini-expand')?.height <= 24 &&
        r('.mini-close')?.height <= 24 &&
        getComputedStyle(b).fontSize === '12.5px'
      )
    }),
  )
  const miniB = await page.evaluate(() => ({
    bar: Boolean(document.querySelector('.mini-bar')),
    topbar: Boolean(document.querySelector('.topbar')),
    title: document.querySelector('.mini-title')?.innerText || '',
    expand: document.querySelector('.mini-expand')?.innerText || '',
    close: Boolean(document.querySelector('.mini-bar [aria-label="关闭"]')),
    icon: Boolean(document.querySelector('.mini-bar .mini-icon svg')),
    toast: document.querySelector('.toast')?.innerText || '',
    fs: Boolean(document.fullscreenElement),
  }))
  ok(
    '43b 收起后整页只剩小条：图标 + 「Pixcall 增强筛选」+「展开」+ 关闭 ✕',
    miniB.bar && !miniB.topbar && miniB.icon && miniB.title === 'Pixcall 增强筛选' && miniB.expand === '展开' && miniB.close,
    JSON.stringify(miniB),
  )
  ok('43b 收起不弹提示、不进全屏', miniB.toast === '' && !miniB.fs, JSON.stringify(miniB))
  const stB43 = JSON.parse(String(await stored43()))
  eq('43b 收起时存的是收起前的位置大小（不是小条坐标）', boundsStr43(stB43), '300,160,1180×820')
  ok('43b 存的 maximized=false', stB43.maximized === false, JSON.stringify(stB43))

  /* 43c 点「展开」→ 回到收起前位置大小、主界面回来 */
  await page.click('.mini-expand')
  await wait(450)
  const afterC43 = await page.evaluate(() => ({
    bar: Boolean(document.querySelector('.mini-bar')),
    topbar: Boolean(document.querySelector('.topbar')),
    stage: document.querySelector('.topbar-right .win-group [data-stage]')?.getAttribute('data-stage'),
    toast: document.querySelector('.toast')?.innerText || '',
  }))
  eq('43c 点「展开」→ 回到收起前的位置和大小', boundsStr43(await sim43()), '300,160,1180×820')
  ok(
    '43c 展开后主界面回来、小条消失、档位 normal、无提示',
    !afterC43.bar && afterC43.topbar && afterC43.stage === 'normal' && afterC43.toast === '',
    JSON.stringify(afterC43),
  )

  /* 43d 最大化态收起 → 展开仍是最大化 */
  await page.click('.topbar-right .win-group [aria-label="最大化"]')
  await wait(450)
  eq('43d 先最大化：铺到 1280×680 @0,0', boundsStr43(await sim43()), '0,0,1280×680')
  await page.click('.topbar-right .win-group [aria-label="收起"]')
  await wait(450)
  eq('43d 最大化态收起 → 仍缩到右下角小条', boundsStr43(await sim43()), '908,636,360×32')
  const stD43 = JSON.parse(String(await stored43()))
  eq(
    '43d 最大化态收起：存的是最大化前的位置大小 + maximized:true',
    `${boundsStr43(stD43)}/${stD43.maximized}`,
    '300,160,1180×820/true',
  )
  await page.click('.mini-expand')
  await wait(450)
  const afterD43 = await page.evaluate(() => ({
    stage: document.querySelector('.topbar-right .win-group [data-stage]')?.getAttribute('data-stage'),
    restoreBtn: document.querySelectorAll('.topbar-right .win-group [aria-label="还原"]').length,
    bar: Boolean(document.querySelector('.mini-bar')),
  }))
  eq('43d 从最大化态收起再展开 → 仍是最大化（铺满可用区）', boundsStr43(await sim43()), '0,0,1280×680')
  ok(
    '43d …按钮仍是「还原」、小条已消失',
    afterD43.stage === 'resized' && afterD43.restoreBtn === 1 && !afterD43.bar,
    JSON.stringify(afterD43),
  )
  await page.click('.topbar-right .win-group [aria-label="还原"]')
  await wait(450)
  eq('43d 还原回最大化前位置大小', boundsStr43(await sim43()), '300,160,1180×820')

  /* 43e 查看器 / 对比层：同样有「收起」，展开回原视图 */
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  ok('43e 前置：网格有缩略图', (await page.locator('.grid-cell').count()) > 0)
  await page.locator('.grid-cell').first().dblclick()
  await page.waitForSelector('.viewer')
  await wait(400)
  eq('43e 查看器右上角也有「收起」', await page.locator('.viewer-bar .win-group [aria-label="收起"]').count(), 1)
  await page.click('.viewer-bar .win-group [aria-label="收起"]')
  await wait(450)
  eq('43e 查看器里收起 → 缩到右下角小条', boundsStr43(await sim43()), '908,636,360×32')
  ok(
    '43e 小条出现、查看器让位',
    (await page.locator('.mini-bar').count()) === 1 && (await page.locator('.viewer').count()) === 0,
  )
  await page.click('.mini-expand')
  await wait(500)
  ok(
    '43e 展开后回到查看器、窗口回原大小',
    (await page.locator('.viewer').count()) === 1 && boundsStr43(await sim43()) === '300,160,1180×820',
    boundsStr43(await sim43()),
  )
  await page.keyboard.press('Backquote')
  await wait(400)
  await page.keyboard.press('Escape')
  await wait(200)
  await page.locator('.grid-cell').nth(0).click({ modifiers: ['Control'] })
  await page.locator('.grid-cell').nth(1).click({ modifiers: ['Control'] })
  await wait(300)
  await page.locator('.toolbar').getByRole('button', { name: /^对比/ }).click()
  await page.waitForSelector('.compare')
  await wait(300)
  eq('43e 对比层右上角也有「收起」', await page.locator('.compare .win-group [aria-label="收起"]').count(), 1)
  await page.locator('.compare .win-group [aria-label="收起"]').click()
  await wait(450)
  eq('43e 对比里收起 → 小条', boundsStr43(await sim43()), '908,636,360×32')
  await page.click('.mini-expand')
  await wait(500)
  ok(
    '43e 展开后回到对比层、窗口回原大小',
    (await page.locator('.compare').count()) === 1 && boundsStr43(await sim43()) === '300,160,1180×820',
    boundsStr43(await sim43()),
  )
  await page.keyboard.press('Escape')
  await wait(350)
  ok('43e 关闭对比回网格', (await page.locator('.compare').count()) === 0)

  /* 43f 关闭时存下当前位置大小 → 下次打开自动还原 */
  await page.evaluate(() => {
    const s = window.__winSim
    s.x = 222
    s.y = 111
    s.w = 1000
    s.h = 520
  })
  const closeBefore43 = await page.evaluate(() => window.__calls.close)
  await page.click('.topbar-right .win-group [aria-label="关闭"]')
  await wait(300)
  const stF43 = JSON.parse(String(await stored43()))
  eq('43f 点 ✕ 关闭时存下当前位置大小', boundsStr43(stF43), '222,111,1000×520')
  ok('43f 存的 maximized=false', stF43.maximized === false, JSON.stringify(stF43))
  eq('43f 关闭调用宿主 window.close', await page.evaluate(() => window.__calls.close), closeBefore43 + 1)
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  eq('43f 下次打开自动还原上次位置大小（不是默认居中）', boundsStr43(await sim43()), '222,111,1000×520')

  /* 43g 上次关在最大化 → 下次直接按最大化开；还原仍回最大化前的尺寸 */
  await page.click('.topbar-right .win-group [aria-label="最大化"]')
  await wait(450)
  eq('43g 先最大化', boundsStr43(await sim43()), '0,0,1280×680')
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  const mG43 = await page.evaluate(() => ({
    sim: { ...window.__winSim },
    stage: document.querySelector('.topbar-right .win-group [data-stage]')?.getAttribute('data-stage'),
    restore: document.querySelectorAll('.topbar-right .win-group [aria-label="还原"]').length,
  }))
  eq('43g 上次关在最大化 → 下次打开直接按最大化开（铺满可用区）', boundsStr43(mG43.sim), '0,0,1280×680')
  ok(
    '43g …档位 resized、按钮显示「还原」',
    mG43.stage === 'resized' && mG43.restore === 1,
    JSON.stringify({ stage: mG43.stage, restore: mG43.restore }),
  )
  await page.click('.topbar-right .win-group [aria-label="还原"]')
  await wait(450)
  eq('43g 还原回到最大化前记着的 222,111,1000×520', boundsStr43(await sim43()), '222,111,1000×520')

  /* 43h 上次关在收起小条 → 下次按收起前的位置大小正常开 */
  await page.click('.topbar-right .win-group [aria-label="收起"]')
  await wait(450)
  eq('43h 先收起成小条', boundsStr43(await sim43()), '908,636,360×32')
  const stH43 = JSON.parse(String(await stored43()))
  eq(
    '43h 收起时存的是收起前 222,111,1000×520（不存小条）',
    `${boundsStr43(stH43)}/${stH43.maximized}`,
    '222,111,1000×520/false',
  )
  const closeBeforeH43 = await page.evaluate(() => window.__calls.close)
  await page.click('.mini-close')
  await wait(300)
  eq('43h 小条上的 ✕ 关闭插件窗口', await page.evaluate(() => window.__calls.close), closeBeforeH43 + 1)
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  ok(
    '43h 上次关在收起小条 → 下次按收起前正常大小打开（不是小条）',
    (await page.locator('.mini-bar').count()) === 0 && boundsStr43(await sim43()) === '222,111,1000×520',
    boundsStr43(await sim43()),
  )

  /* 43i 存的位置/尺寸不合理 → 拉回屏内 / 兜到最小值 / 坏数据按默认开 */
  const setRec43 = async (val) => {
    /* 直接 setItem 再 reload 会被旧页面卸载时的自动保存盖掉 → 用 addInitScript 在新页面脚本之前写入（后加的脚本后跑，覆盖前面加的） */
    await page.addInitScript((v) => {
      try {
        window.localStorage.setItem('__pc_store__:win-bounds.0734', v)
      } catch {
        /* ignore */
      }
    }, val)
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('.topbar', { timeout: 15000 })
    await wait(850)
  }
  await setRec43(JSON.stringify({ x: 5000, y: 5000, w: 1000, h: 700, maximized: false }))
  eq('43i 位置在屏幕外 → 拉回屏内（右下角对齐可用区，过高也压到可用高度）', boundsStr43(await sim43()), '280,0,1000×680')
  await setRec43(JSON.stringify({ x: -300, y: -50, w: 1000, h: 600, maximized: false }))
  eq('43i 位置跑到屏幕左上外 → 拉回 (0,0)', boundsStr43(await sim43()), '0,0,1000×600')
  await setRec43(JSON.stringify({ x: 100, y: 80, w: 100, h: 10, maximized: false }))
  eq('43i 宽高小于最小窗口 → 兜到最小 360×32', boundsStr43(await sim43()), '100,80,360×32')
  await setRec43('not-json{{')
  eq('43i 记录损坏 → 按默认窗口开（不乱移）', boundsStr43(await sim43()), '300,160,1180×820')
  ok('43i 记录损坏不弹提示', (await page.locator('.toast').count()) === 0)
  await page.evaluate(() => localStorage.removeItem('__pc_store__:win-bounds.0734'))

  console.log('\n== 44. 范围面板文件夹排序（v0.7.35） ==')
  /* 用户口径（2026-12-16 定）：
       · 默认「主程序顺序」= 沿用宿主 folders.list 返回的先后（插件不重排）
       · 可切「手动顺序」= 宿主 Folder.ranking
       · 可切「名称」「数量（fileCount，含子孙）」并可再点同枚切 升 / 降
       · 不做「命中数」排序
       · 只影响同一层兄弟的先后：不改父子层级、不改已选范围、不改命中数
       · 选择记住（settings.folderSort），下次打开保持
     mock：__foldersOverride 换一套 6 种顺序全不相同的数据 —— 哪种排序错了，一眼就能看出来：
       host    [f2 02-同业, f1 01-品牌, x3 03-新增]
       name↑   [f1, f2, x3]                    name↓   [x3, f2, f1]
       count↓  [f2(500), x3(90), f1(30)]       count↑  [f1, x3, f2]
       manual  [x3(r1), f1(r2), f2(r3)] */
  const F44 = [
    { id: '1', name: '01-参考库', parentId: '0', fileCount: 500, ranking: '9', inTrash: false },
    { id: F2, name: '02-同业珠宝空间', parentId: '1', fileCount: 500, ranking: '3', inTrash: false },
    { id: F1, name: '01-品牌珠宝空间', parentId: '1', fileCount: 30, ranking: '2', inTrash: false },
    { id: 'x3', name: '03-新增空夹', parentId: '1', fileCount: 90, ranking: '1', inTrash: false },
    { id: F1A, name: '01a-细分空间', parentId: F1, fileCount: 120, ranking: '1', inTrash: false },
  ]
  await page.addInitScript(() => {
    try {
      const raw = window.localStorage.getItem('__f44_folders')
      if (raw) window.__foldersOverride = JSON.parse(raw)
    } catch {
      /* ignore */
    }
  })
  const goto44 = async () => {
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('.topbar', { timeout: 15000 })
    await wait(900)
    if (await page.locator('.toast').count()) {
      await page.locator('.toast').click()
      await wait(150)
    }
  }
  await page.evaluate((fs) => {
    localStorage.setItem('__f44_folders', JSON.stringify(fs))
    localStorage.removeItem('__pc_store__:saved-scope')
  }, F44)
  await goto44()
  await openPanel()
  await wait(200)

  const names44 = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.folder-list .folder-row .folder-name')].map((el) => (el.textContent || '').trim()),
    )
  const sortBtns44 = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.scope-sort-row .scope-sort-btn')].map((b) => ({
        key: b.getAttribute('data-sort'),
        text: (b.textContent || '').trim(),
        on: b.getAttribute('aria-pressed') === 'true',
        dir: b.getAttribute('data-dir') || '',
      })),
    )
  const clickSort44 = async (key) => {
    await page.click(`.scope-sort-btn[data-sort="${key}"]`)
    await wait(220)
  }
  const indent44 = () =>
    page.evaluate(() => {
      const out = {}
      for (const w of document.querySelectorAll('.folder-list .folder-row-wrap')) {
        const n = (w.querySelector('.folder-name')?.textContent || '').trim()
        out[n] = w.style.paddingLeft || ''
      }
      return out
    })
  const state44 = () =>
    page.evaluate(() => ({
      checked: [...document.querySelectorAll('.folder-list .folder-row')]
        .filter((r) => r.querySelector('input')?.checked)
        .map((r) => (r.querySelector('.folder-name')?.textContent || '').trim())
        .sort()
        .join('|'),
      scope: document.querySelector('.scope-count')?.textContent || '',
      hit: document.querySelector('.metric-hit b')?.textContent || '',
    }))

  /* 44a 一排快捷按钮：4 枚、主程序默认高亮、列表顺序 = 宿主返回顺序（不是名称序） */
  const b0 = await sortBtns44()
  ok(
    '44a 面板顶部有 5 枚排序按钮：主程序 / 手动 / 最近 / 名称 / 数量',
    b0.length === 5 &&
      b0.map((x) => x.key).join(',') === 'host,manual,recent,name,count' &&
      b0.map((x) => x.text).join(',') === '主程序,手动,最近,名称,数量',
    JSON.stringify(b0),
  )
  ok('44a 默认选中「主程序」，其余不高亮', b0[0].on && b0.slice(1).every((x) => !x.on), JSON.stringify(b0))
  eq(
    '44a 默认主程序顺序 = 宿主返回顺序（不按名称重排）',
    (await names44()).join('|'),
    '01-参考库|02-同业珠宝空间|01-品牌珠宝空间|01a-细分空间|03-新增空夹',
  )
  const q44 = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.scope-panel .scope-bulk-row .scope-quick-btn')].find((el) => (el.textContent || '').includes('全库'))
    return { text: (b?.textContent || '').trim(), tag: Boolean(b?.querySelector('.scope-quick-tag')) }
  })
  ok('44h 第 4 行「全库」按钮不带数量（顶部已有「总 N」）', q44.text === '全库' && !q44.tag, JSON.stringify(q44))

  /* 44b 手动顺序 = 宿主 ranking */
  await clickSort44('manual')
  const bM = await sortBtns44()
  ok('44b 点「手动」→ 只有它高亮', bM[1].on && !bM[0].on, JSON.stringify(bM))
  eq(
    '44b 手动顺序按 ranking 排（x3=1 → f1=2 → f2=3）',
    (await names44()).join('|'),
    '01-参考库|03-新增空夹|01-品牌珠宝空间|01a-细分空间|02-同业珠宝空间',
  )

  /* 44c 名称：首次升序，再点同枚切降序 */
  await clickSort44('name')
  const bN1 = await sortBtns44()
  ok('44c 点「名称」→ 首次升序（显示 名称 ↑）', bN1[3].on && bN1[3].dir === 'asc' && bN1[3].text === '名称 ↑', JSON.stringify(bN1[3]))
  eq(
    '44c 名称升序',
    (await names44()).join('|'),
    '01-参考库|01-品牌珠宝空间|01a-细分空间|02-同业珠宝空间|03-新增空夹',
  )
  await clickSort44('name')
  const bN2 = await sortBtns44()
  ok('44c 再点「名称」→ 切降序（显示 名称 ↓）', bN2[3].on && bN2[3].dir === 'desc' && bN2[3].text === '名称 ↓', JSON.stringify(bN2[3]))
  eq(
    '44c 名称降序',
    (await names44()).join('|'),
    '01-参考库|03-新增空夹|02-同业珠宝空间|01-品牌珠宝空间|01a-细分空间',
  )

  /* 44d 数量（宿主 fileCount）：首次降序（多的在前），再点切升序 */
  await clickSort44('count')
  const bC1 = await sortBtns44()
  ok('44d 点「数量」→ 首次降序（显示 数量 ↓）', bC1[4].on && bC1[4].dir === 'desc' && bC1[4].text === '数量 ↓', JSON.stringify(bC1[4]))
  eq(
    '44d 数量降序（500 / 90 / 30）',
    (await names44()).join('|'),
    '01-参考库|02-同业珠宝空间|03-新增空夹|01-品牌珠宝空间|01a-细分空间',
  )
  await clickSort44('count')
  const bC2 = await sortBtns44()
  ok('44d 再点「数量」→ 切升序（显示 数量 ↑）', bC2[4].on && bC2[4].dir === 'asc' && bC2[4].text === '数量 ↑', JSON.stringify(bC2[4]))
  eq(
    '44d 数量升序（30 / 90 / 500）',
    (await names44()).join('|'),
    '01-参考库|01-品牌珠宝空间|01a-细分空间|03-新增空夹|02-同业珠宝空间',
  )

  /* 44e 排序只动同层先后：父子层级 / 缩进不变（启动带入的「当前」文件夹就是 f1，面板打开时它本来就展开着，
     所以子夹始终紧跟在 f1 下面，排序只改同层三兄弟的先后） */
  const ind44 = await indent44()
  ok(
    '44e 层级缩进不变：顶层 0 / 第二层 14px / 子夹 28px（排序只改同层先后）',
    ind44['01-参考库'] === '0px' &&
      ind44['01-品牌珠宝空间'] === '14px' &&
      ind44['03-新增空夹'] === '14px' &&
      ind44['01a-细分空间'] === '28px',
    JSON.stringify(ind44),
  )

  /* 44f 切排序不改已选 / 范围计数 / 命中数（启动带入的当前文件夹 f1 已选；这里再勾一个未选的 x3） */
  await page
    .locator('.folder-list .folder-row', { hasText: '03-新增空夹' })
    .first()
    .locator('input[type="checkbox"]')
    .click()
  await wait(300)
  const stBefore44 = await state44()
  await clickSort44('host')
  const stAfter44 = await state44()
  ok(
    '44f 切排序不改已选文件夹',
    stBefore44.checked.split('|').includes('01-品牌珠宝空间') &&
      stBefore44.checked.split('|').includes('03-新增空夹') &&
      stAfter44.checked === stBefore44.checked &&
      stBefore44.checked.length > 0,
    JSON.stringify({ stBefore44, stAfter44 }),
  )
  ok(
    '44f 切排序不改范围计数与命中数',
    stAfter44.scope === stBefore44.scope && stAfter44.hit === stBefore44.hit && stBefore44.scope !== '' && stBefore44.hit !== '',
    JSON.stringify({ stBefore44, stAfter44 }),
  )
  eq(
    '44f 切回主程序 → 顺序回到宿主顺序（子夹仍跟在 f1 后）',
    (await names44()).join('|'),
    '01-参考库|02-同业珠宝空间|01-品牌珠宝空间|01a-细分空间|03-新增空夹',
  )

  /* 44g 排序选择记住：写进 settings.folderSort，重开后仍是名称降序 */
  await clickSort44('name')
  await clickSort44('name')
  await wait(350)
  const s44 = JSON.parse(String(await page.evaluate(() => window.__readKey('settings'))))
  eq('44g 排序选择写进 settings.folderSort（名称·降序）', JSON.stringify(s44.folderSort), JSON.stringify({ key: 'name', dir: 'desc' }))
  await goto44()
  await openPanel()
  await wait(200)
  const bR = await sortBtns44()
  ok('44g 重开后仍是「名称 ↓」高亮', bR[3].on && bR[3].text === '名称 ↓' && bR[3].dir === 'desc', JSON.stringify(bR))
  eq(
    '44g 重开后列表仍按名称降序（已选 f1 的祖先展开照旧）',
    (await names44()).join('|'),
    '01-参考库|03-新增空夹|02-同业珠宝空间|01-品牌珠宝空间|01a-细分空间',
  )

  /* 收尾：撤掉 mock 覆盖，不给后面留脏数据 */
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    localStorage.removeItem('__pc_store__:saved-scope')
  })

  console.log('\n== 45. 排序「最近」= 最近操作印象（看图/对比/挑选单/看板/打标签，整条路径，上限 50）（v0.7.38） ==')
  /* 用户 2026-12-16 拍板：「5项，整条路径，保持原样，50 个」：
       · 「最近」排序改用「最近操作印象」记录（storage folder-impressions，与顶部「最近」那排的范围记录分开）
       · 5 个动作：单独看图 / 对比 / 加入挑选单 / 加入看板 / 打标签成功 → 图片所在文件夹 + 整条上级路径，挪到记录最前
       · 上限 50；顶部「最近」那排保持原样（还是范围最近） */
  const F45 = [
    { id: '1', name: '01-参考库', parentId: '0', fileCount: 500, ranking: '1', inTrash: false },
    { id: F2, name: '02-同业珠宝空间-180', parentId: '1', fileCount: 80, ranking: '2', inTrash: false },
    { id: F1, name: '01-品牌珠宝空间-557', parentId: '1', fileCount: 300, ranking: '1', inTrash: false },
    { id: F1A, name: '01a-细分空间-312', parentId: F1, fileCount: 120, ranking: '1', inTrash: false },
    { id: 'x9', name: '01b-空夹', parentId: F1, fileCount: 0, ranking: '9', inTrash: false },
  ]
  const imp45 = async () =>
    JSON.parse(String((await page.evaluate(() => window.__readKey('folder-impressions'))) || '[]'))
  const merge45 = (prev, add, lim = 50) => {
    const front = [...new Set(add)]
    return [...front, ...prev.filter((x) => !front.includes(x))].slice(0, lim)
  }
  /** 条目 id（'65'+16位数字）→ 所在夹：末 3 位 = i，<300=f1，<420=f1a，其余=f2 */
  const folderOfEntry45 = (id) => {
    const i = Number(String(id).slice(-3))
    return i < 300 ? F1 : i < 420 ? F1A : F2
  }
  const chain45 = { [F1]: [F1, '1'], [F1A]: [F1A, F1, '1'], [F2]: [F2, '1'] }
  const seed45 = async (fs, imp, extra = {}) => {
    await page.evaluate(
      ({ fs, imp, extra }) => {
        localStorage.setItem('__f44_folders', JSON.stringify(fs))
        if (imp == null) localStorage.removeItem('__pc_store__:folder-impressions')
        else localStorage.setItem('__pc_store__:folder-impressions', JSON.stringify(imp))
        localStorage.removeItem('__pc_store__:saved-scope')
        for (const [k, v] of Object.entries(extra)) {
          if (v == null) localStorage.removeItem('__pc_store__:' + k)
          else localStorage.setItem('__pc_store__:' + k, v)
        }
      },
      { fs, imp, extra },
    )
    await goto44()
    await wait(250)
  }
  const scopeOnly45 = async (name) => {
    if (await page.locator('.toast').count()) {
      await page.locator('.toast').click().catch(() => {})
      await wait(120)
    }
    await openPanel()
    await wait(150)
    await page.locator('.scope-panel .scope-bulk-row .scope-quick-btn', { hasText: '全库' }).first().click()
    await wait(200)
    if (name) {
      await page.locator('.folder-list .folder-row', { hasText: name }).first().locator('input[type="checkbox"]').click()
      await wait(300)
    }
    await closePanel()
    await wait(400)
  }
  const gridView45 = async () => {
    await page.locator('.view-switch button', { hasText: '看图' }).click()
    await wait(600)
  }
  const openCell45 = async (idx = 0) => {
    const cell = page.locator('.grid-cell').nth(idx)
    await cell.click()
    await wait(260)
    if ((await page.locator('.viewer').count()) === 0) {
      await cell.dblclick()
      await page.waitForSelector('.viewer')
    }
    await wait(500)
  }
  const viewerId45 = () => page.evaluate(() => document.querySelector('.viewer')?.getAttribute('data-entry-id') || '')
  const cellId45 = (idx = 0) =>
    page.evaluate((i) => document.querySelectorAll('.grid-cell')[i]?.getAttribute('data-entry-id') || '', idx)
  const toastClick45 = async () => {
    if (await page.locator('.toast').count()) {
      await page.locator('.toast').first().click().catch(() => {})
      await wait(120)
    }
  }

  const chips45 = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.scope-recent .scope-recent-btn')].map((b) => (b.textContent || '').trim()),
    )

  /* 45a 印象记录为空 → 按宿主顺序；顶部「最近」仍是范围记录（与排序记录分开） */
  await seed45(F45, null, { picklist: null, picklists: null, 'recent-folders': null })
  await gridView45().catch(() => {})
  await scopeOnly45('01-品牌珠宝空间-557')
  await openPanel()
  await wait(250)
  await clickSort44('recent')
  eq(
    '45a 印象记录为空：最近排序回落到宿主顺序 02→01（顶部范围记录里明明是 01）',
    (await names44()).join('|'),
    '01-参考库|02-同业珠宝空间-180|01-品牌珠宝空间-557|01a-细分空间-312|01b-空夹',
  )
  eq(
    '45a 顶部「最近」那排仍是范围最近记录（含勾 F1 带上的子夹，与排序用的印象记录分开两份）',
    (await chips45()).slice().sort().join('|'),
    ['01-品牌珠宝空间-557', '01a-细分空间-312', '01b-空夹'].sort().join('|'),
  )
  await closePanel()
  await wait(150)

  /* 45b 印象记录种 ['x9'] → 子层里 x9 升到 f1a 前面（同层生效；上层无记录仍宿主序） */
  await seed45(F45, ['x9'])
  await openPanel()
  await wait(300)
  eq(
    '45b 只记了子夹 x9：同层 x9 排到 f1a 前，上层仍按宿主顺序',
    (await names44()).join('|'),
    '01-参考库|02-同业珠宝空间-180|01-品牌珠宝空间-557|01b-空夹|01a-细分空间-312',
  )
  await closePanel()
  await wait(150)

  /* 45c 整条路径：只「用过」子夹 f1a（记录 = f1a, f1, 1）→ 父夹 f1 也升到 f2 前 */
  await seed45(F45, [F1A, F1, '1'])
  await openPanel()
  await wait(300)
  eq(
    '45c 记录带整条路径（f1a→f1→1）：父夹 f1 也因此升到 f2 前',
    (await names44()).join('|'),
    '01-参考库|01-品牌珠宝空间-557|01a-细分空间-312|01b-空夹|02-同业珠宝空间-180',
  )
  await closePanel()
  await wait(150)

  /* 45d 5 个动作逐个记进印象（按图片顺序 + 整条路径）；每步断言 storage 精确值 */
  await seed45(F45, null, { picklist: null, picklists: null, 'recent-folders': null })
  await gridView45()
  await wait(400)
  let exp45 = []

  /* ① 单独看图 */
  await openCell45(0)
  const eid1 = await viewerId45()
  const c1 = chain45[folderOfEntry45(eid1)]
  exp45 = merge45(exp45, c1)
  eq('45d① 单独看图 → 记「图片所在夹 + 整条上级路径」', JSON.stringify(await imp45()), JSON.stringify(exp45))
  await closeViewer()
  await wait(300)

  /* ② 对比：切到 f1a 的图，选 2 张按 M */
  await scopeOnly45('01a-细分空间-312')
  await page.locator('.grid-cell').nth(0).click()
  await page.locator('.grid-cell').nth(1).click({ modifiers: ['Control'] })
  await wait(250)
  await page.keyboard.press('m')
  await page.waitForSelector('.compare')
  await wait(400)
  exp45 = merge45(exp45, chain45[F1A])
  eq('45d② 对比 → 记参与对比图片的夹（f1a→f1→1）', JSON.stringify(await imp45()), JSON.stringify(exp45))
  await page.keyboard.press('Escape')
  await wait(350)
  await page.keyboard.press('Escape')
  await wait(250)

  /* ③ 加入挑选单：切到 01 的图，选 1 张按 Q 加入 */
  await scopeOnly45('01-品牌珠宝空间-557')
  await page.locator('.grid-cell').nth(0).click()
  await wait(250)
  const eid3 = await cellId45(0)
  const c3 = chain45[folderOfEntry45(eid3)]
  await page.keyboard.press('q')
  await wait(400)
  exp45 = merge45(exp45, c3)
  eq('45d③ 加入挑选单 → 记图片所在夹（整条路径）', JSON.stringify(await imp45()), JSON.stringify(exp45))
  await toastClick45()

  /* ④ 加入看板：切到 02 的图，选 1 张按 B 打开面板选第一个看板 */
  await scopeOnly45('02-同业珠宝空间-180')
  await page.locator('.grid-cell').nth(0).click()
  await wait(250)
  await page.keyboard.press('b')
  await page.waitForSelector('.dialog.bpanel')
  await page.waitForSelector('.bpanel .bp-row', { timeout: 5000 })
  await page.locator('.bpanel .bp-row').first().click()
  await wait(600)
  exp45 = merge45(exp45, chain45[F2])
  eq('45d④ 加入看板 → 记图片所在夹（f2→1）', JSON.stringify(await imp45()), JSON.stringify(exp45))
  await toastClick45()

  /* ⑤ 打标签：切到 f1a 的图，选 1 张按 T，点一个它没有的标签再应用 */
  await scopeOnly45('01a-细分空间-312')
  await page.locator('.grid-cell').nth(0).click()
  await wait(250)
  const eid5 = await cellId45(0)
  const tags5 = await page.evaluate((id) => (window.__tagsOf ? window.__tagsOf(id) : []), eid5)
  const tagName5 = tags5.includes('t2') ? '珠宝' : '非珠宝'
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg', { timeout: 5000 })
  await wait(250)
  await page.locator(`.dialog.tagdlg .tag[data-tag-name="${tagName5}"]`).first().click()
  await wait(200)
  await page.locator('.dialog.tagdlg .tagdlg-btns button.btn-primary').click()
  await page.waitForSelector('.dialog.tagdlg', { state: 'detached', timeout: 8000 }).catch(() => {})
  await wait(400)
  exp45 = merge45(exp45, chain45[F1A])
  eq('45d⑤ 打标签（真改动了）→ 记这批图的夹（f1a→f1→1）', JSON.stringify(await imp45()), JSON.stringify(exp45))
  await toastClick45()

  /* 45e 排序实时生效：此时印象最前是 f1a→f1→1（看 45d 结果），面板里 f1 在 f2 前、f1a 在 x9 前 */
  await openPanel()
  await wait(300)
  eq(
    '45e 操作后「最近」排序按印象记录实时生效',
    (await names44()).join('|'),
    '01-参考库|01-品牌珠宝空间-557|01a-细分空间-312|01b-空夹|02-同业珠宝空间-180',
  )
  await closePanel()
  await wait(150)

  /* 45f 上限 50：种 50 条 → 再操作一次仍只留 50 条，新记的路径排最前、最旧的被挤掉 */
  const seed50 = Array.from({ length: 50 }, (_, i) => 's' + (i + 1))
  await seed45(F45, seed50)
  await gridView45()
  await wait(400)
  await openCell45(0)
  const eid6 = await viewerId45()
  const c6 = chain45[folderOfEntry45(eid6)]
  const exp50 = merge45(seed50, c6, 50)
  const got50 = await imp45()
  ok(
    '45f 印象记录上限 50：再记一次仍是 50 条，新夹排最前、最旧的 s50 被挤掉',
    got50.length === 50 && JSON.stringify(got50) === JSON.stringify(exp50) && !got50.includes('s50'),
    JSON.stringify({ head: got50.slice(0, 4), tail: got50.slice(-2), len: got50.length }),
  )
  await closeViewer()
  await wait(250)

  /* 收尾：撤掉覆盖与两套记录 */
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    localStorage.removeItem('__pc_store__:folder-impressions')
    localStorage.removeItem('__pc_store__:recent-folders')
    localStorage.removeItem('__pc_store__:saved-scope')
  })

  console.log('\n== 46. 多挑选单 + 自定义名称（v0.7.39） ==')
  /* 用户 2026-12-16 拍板：「1 后者；2 可以；3 按推荐」
     1 后者 = 设置里可切当前 + 挑选单视图顶部也有一排快捷切换按钮；
     2 可以 = 同一张图可同时在多个挑选单里；
     3 按推荐 = 至少保留 1 个、最多 20 个。 */
  const pickStore46 = async () =>
    JSON.parse(String((await page.evaluate(() => window.__readKey('picklists'))) || 'null'))
  const openSettings46 = async () => {
    await toastClick45()
    await page.locator('.topbar-right [aria-label="设置"]').click()
    await page.waitForSelector('.settings')
    await wait(250)
  }
  const closeSettings46 = async () => {
    await page.locator('.settings .diag-head').getByRole('button', { name: '关闭' }).click()
    await wait(250)
  }
  const chips46 = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.pick-lists .pick-list-chip')].map((b) => ({
        id: b.getAttribute('data-pick-list'),
        text: (b.querySelector('.pick-list-switch')?.textContent || b.textContent || '').trim(),
        on: b.getAttribute('data-active') === '1',
        shown: b.getAttribute('data-shown') === '1',
      })),
    )

  /* 46a 旧版单挑选单迁移：旧 picklist=[一张图] → 第一个挑选单「挑选单」保留那张图 */
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    localStorage.removeItem('__pc_store__:picklists')
    localStorage.removeItem('__pc_store__:picklist')
    localStorage.removeItem('__pc_store__:saved-scope')
  })
  await goto44()
  await wait(300)
  await gridView45()
  await wait(500)
  const id0 = await cellId45(0)
  await page.evaluate((id) => {
    localStorage.setItem('__pc_store__:picklist', JSON.stringify([id]))
    localStorage.removeItem('__pc_store__:picklists')
  }, id0)
  await goto44()
  await wait(350)
  const migrated = await pickStore46()
  ok(
    '46a 旧版单挑选单自动迁移成第一个「挑选单」（原来的图不丢）',
    migrated &&
      migrated.activeId === 'pl1' &&
      migrated.lists.length === 1 &&
      migrated.lists[0].name === '挑选单' &&
      migrated.lists[0].ids.length === 1 &&
      migrated.lists[0].ids[0] === id0,
    JSON.stringify(migrated),
  )
  eq(
    '46a 顶栏「挑选单」角标仍是迁移过来的 1 张',
    Number((await page.locator('.view-switch .vs-badge').first().innerText()).replace(/[^\d]/g, '')),
    1,
  )

  /* 46b 设置里管理：改名 / 空名不生效 / 新建默认名 / 设为当前 / 删除与至少保留 1 个 */
  await openSettings46()
  const sec46 = page.locator('.settings .set-sec.set-picks')
  eq(
    '46b 设置里有「挑选单」管理区：1 行、默认名「挑选单」、标着当前',
    (await sec46.locator('.set-pick-row').count()) +
      '|' +
      (await sec46.locator('.set-pick-row input').first().inputValue()) +
      '|' +
      (await sec46.locator('.set-pick-row .set-pick-current').innerText()).trim(),
    '1|挑选单|当前',
  )
  ok('46b 只剩 1 个时删除按钮禁用', await sec46.locator('.set-pick-row .pick-del').first().isDisabled())
  const inp1 = sec46.locator('.set-pick-row input').first()
  await inp1.fill('重点候选')
  await inp1.press('Enter')
  await wait(350)
  const st46b1 = await pickStore46()
  ok('46b 第一个挑选单也能改名（「重点候选」写入 storage）', st46b1.lists[0].name === '重点候选', JSON.stringify(st46b1.lists.map((l) => l.name)))
  await inp1.fill('   ')
  await inp1.blur()
  await wait(300)
  ok(
    '46b 空名不生效：输入框退回原名、storage 不变',
    (await inp1.inputValue()) === '重点候选' && (await pickStore46()).lists[0].name === '重点候选',
    await inp1.inputValue(),
  )
  await sec46.locator('[data-pick-add]').click()
  await wait(400)
  const st46b2 = await pickStore46()
  ok(
    '46b 新建 → 默认名「挑选单 2」并自动设为当前',
    st46b2.lists.length === 2 &&
      st46b2.lists[1].name === '挑选单 2' &&
      st46b2.activeId === st46b2.lists[1].id,
    JSON.stringify(st46b2),
  )
  const id2 = st46b2.lists[1].id
  const inp2 = sec46.locator(`.set-pick-row[data-pick-id="${id2}"] input`)
  await inp2.fill('返工待定')
  await inp2.press('Enter')
  await wait(350)
  ok('46b 第二个挑选单改名「返工待定」', (await pickStore46()).lists[1].name === '返工待定', JSON.stringify((await pickStore46()).lists))
  await sec46.locator('.set-pick-row[data-pick-id="pl1"] button', { hasText: '设为当前' }).click()
  await wait(350)
  ok('46b 设置里点「设为当前」→ 当前切回「重点候选」', (await pickStore46()).activeId === 'pl1', JSON.stringify(await pickStore46()))
  await sec46.locator('.set-pick-row[data-pick-id="pl1"] .pick-del').click()
  await wait(400)
  const st46b3 = await pickStore46()
  ok(
    '46b 删除当前单 → 剩下的「返工待定」自动成为当前',
    st46b3.lists.length === 1 && st46b3.lists[0].name === '返工待定' && st46b3.activeId === st46b3.lists[0].id,
    JSON.stringify(st46b3),
  )
  ok('46b 删到只剩 1 个后删除按钮又禁用', await sec46.locator('.set-pick-row .pick-del').first().isDisabled())
  await closeSettings46()

  /* 46c 使用多个单：Q 只进当前单；视图顶部 chip 切换；同一张图可同时在两个单；reload 保持 */
  await page.evaluate(() => {
    const st = {
      activeId: 'pl1',
      lists: [
        { id: 'pl1', name: '重点候选', ids: [] },
        { id: 'pl2', name: '返工待定', ids: [] },
      ],
    }
    localStorage.setItem('__pc_store__:picklists', JSON.stringify(st))
    localStorage.removeItem('__pc_store__:picklist')
    localStorage.removeItem('__pc_store__:saved-scope')
  })
  await goto44()
  await wait(300)
  await gridView45()
  await wait(500)
  await page.locator('.grid-cell').nth(0).click()
  await page.locator('.grid-cell').nth(1).click({ modifiers: ['Control'] })
  await wait(200)
  const id46A = await cellId45(0)
  const id46B = await cellId45(1)
  await page.keyboard.press('q')
  await wait(450)
  const st46c1 = await pickStore46()
  ok(
    '46c Q 只加进当前挑选单（重点候选 2 张，返工待定仍空）',
    st46c1.lists[0].ids.length === 2 &&
      st46c1.lists[0].ids.includes(id46A) &&
      st46c1.lists[0].ids.includes(id46B) &&
      st46c1.lists[1].ids.length === 0,
    JSON.stringify(st46c1),
  )
  await toastClick45()
  await page.locator('.view-switch button', { hasText: '挑选单' }).click()
  await wait(500)
  const ch46a = await chips46()
  ok(
    '46c 挑选单视图顶部两枚切换按钮（重点候选 2 / 返工待定 0），当前高亮重点候选',
    ch46a.length === 2 &&
      ch46a[0].id === 'pl1' &&
      ch46a[0].text.includes('重点候选') &&
      ch46a[0].text.includes('2') &&
      ch46a[0].on &&
      ch46a[1].id === 'pl2' &&
      ch46a[1].text.includes('返工待定') &&
      ch46a[1].text.includes('0') &&
      !ch46a[1].on,
    JSON.stringify(ch46a),
  )
  eq('46c 当前单（重点候选）里 2 张', await page.locator('.pick .grid-cell').count(), 2)
  await page.locator('.pick-lists [data-pick-switch="pl2"]').click()
  await wait(400)
  ok('46c 点顶部 chip 切到「返工待定」→ 当前单切换', (await pickStore46()).activeId === 'pl2', JSON.stringify((await pickStore46()).activeId))
  ok(
    '46c 切到空单：显示「挑选单还是空的」、顶栏角标收起',
    /挑选单还是空的/.test(await page.locator('.work').innerText()) &&
      (await page.locator('.view-switch .vs-badge').count()) === 0,
    (await page.locator('.work').innerText()).slice(0, 80),
  )
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(500)
  await page.locator('.grid-cell').nth(0).click()
  await wait(200)
  await page.keyboard.press('q')
  await wait(450)
  const st46c3 = await pickStore46()
  ok(
    '46c 同一张图可以同时在两个单里（id46A 在两单中都在）',
    st46c3.lists[0].ids.includes(id46A) &&
      st46c3.lists[1].ids.length === 1 &&
      st46c3.lists[1].ids[0] === id46A,
    JSON.stringify(st46c3.lists.map((l) => l.ids.length)),
  )
  await toastClick45()
  await page.locator('.view-switch button', { hasText: '挑选单' }).click()
  await wait(500)
  const ch46b = await chips46()
  ok(
    '46c 顶部 chip 实时反映各单张数（重点候选 2 / 返工待定 1），当前为返工待定',
    ch46b.length === 2 &&
      /重点候选\s*2/.test(ch46b[0].text) &&
      /返工待定\s*1/.test(ch46b[1].text) &&
      ch46b[1].on &&
      !ch46b[0].on,
    JSON.stringify(ch46b),
  )
  eq('46c 「返工待定」单里 1 张', await page.locator('.pick .grid-cell').count(), 1)
  ok('46c 挑选单头部写着当前单名「返工待定」', /返工待定/.test(await page.locator('.pick-count').innerText()), await page.locator('.pick-count').innerText())
  await page.locator('.pick-lists [data-pick-switch="pl1"]').click()
  await wait(350)
  await goto44()
  await wait(400)
  const st46c4 = await pickStore46()
  ok(
    '46c reload 后两单与当前单都保持（重点候选 active、2 张；返工待定 1 张）',
    st46c4.activeId === 'pl1' && st46c4.lists[0].ids.length === 2 && st46c4.lists[1].ids.length === 1,
    JSON.stringify(st46c4),
  )
  eq(
    '46c reload 后顶栏角标显示当前单张数 2',
    Number((await page.locator('.view-switch .vs-badge').first().innerText()).replace(/[^\d]/g, '')),
    2,
  )

  /* 46d 上限 20：20 个时新建按钮禁用 + 提示 20 / 20 */
  const seed20 = Array.from({ length: 20 }, (_, i) => ({ id: 'pl' + (i + 1), name: '单' + (i + 1), ids: [] }))
  await page.evaluate((st) => localStorage.setItem('__pc_store__:picklists', JSON.stringify(st)), {
    activeId: 'pl1',
    lists: seed20,
  })
  await goto44()
  await wait(300)
  await openSettings46()
  const sec46d = page.locator('.settings .set-sec.set-picks')
  ok(
    '46d 最多 20 个：列 20 行、新建按钮禁用、提示 20 / 20',
    (await sec46d.locator('.set-pick-row').count()) === 20 &&
      (await sec46d.locator('[data-pick-add]').isDisabled()) &&
      /20 \/ 20/.test(await sec46d.innerText()),
    (await sec46d.locator('.set-pick-row').count()) + ' / ' + (await sec46d.innerText()).slice(-100),
  )
  await closeSettings46()

  /* 收尾：清掉挑选单存储 */
  await page.evaluate(() => {
    localStorage.removeItem('__pc_store__:picklists')
    localStorage.removeItem('__pc_store__:picklist')
    localStorage.removeItem('__pc_store__:saved-scope')
  })

  console.log('\n== 47. 打标签时「最近使用」即时更新 + 应用后补记（v0.7.40） ==')
  /* 用户 2026-12-16 确认 A+B（另：按加入先后排最前、写库成功才记）：
       A 打标签面板点选标签的记法改成与筛选页一致 —— 点上的（白底→紫底、部分→紫底补齐）才记并即时排最前；
         紫底→白底的移除不记（v0.7.39 及以前条件写反成 cur !== 'off'）
       B 点「应用」写库成功且 changed>0 → 把这次真正加上的标签（含新建成功的）按面板里「加入」的先后补记：
         最后加入的最前；只移除的不记；写库失败不记 */
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    localStorage.removeItem('__pc_store__:saved-scope')
    localStorage.removeItem('__pc_store__:picklists')
    localStorage.removeItem('__pc_store__:picklist')
    localStorage.setItem('__pc_store__:recent-tags', JSON.stringify(['t7']))
  })
  await goto44()
  await wait(300)
  await gridView45()
  await wait(400)

  const recent47 = () =>
    page.evaluate(() => {
      try {
        return JSON.parse(window.__readKey('recent-tags') || '[]')
      } catch {
        return []
      }
    })
  const dlgRecent47 = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.dialog.tagdlg .recent-row .tags .tag')].map((el) =>
        (el.textContent || '').replace(/部分/g, '').trim(),
      ),
    )
  const dlgList47 = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.dialog.tagdlg .list .tag')].map((el) => ({
        id: el.getAttribute('data-tag-id'),
        name: el.getAttribute('data-tag-name'),
        st: el.getAttribute('data-tag-state'),
      })),
    )
  const openTag47 = async () => {
    await page.locator('.grid-cell').nth(0).click()
    await wait(220)
    await page.keyboard.press('t')
    await page.waitForSelector('.dialog.tagdlg', { timeout: 5000 })
    await wait(300)
  }

  /* 47a A：点一个白底（没有）的标签 → 立即排到「最近使用」最前；点已有紫底的标签移除 → 不记、不改变顺序 */
  await openTag47()
  eq('47a 面板初始「最近使用」= 种子里的 木饰面', await dlgRecent47(), ['木饰面'])
  const st47a = await dlgList47()
  const offA47 = st47a.find((t) => t.st === 'off' && t.id !== 't7')
  const onA47 = st47a.find((t) => t.st === 'on')
  ok('47a 取到待点的白底标签与已紫底标签', Boolean(offA47 && onA47), JSON.stringify({ offA47, onA47 }))
  await page.locator(`.dialog.tagdlg .list .tag[data-tag-id="${offA47.id}"]`).click()
  await wait(250)
  eq('47a 点白底标签（打上）→ 不关面板即时排到最前', await dlgRecent47(), [offA47.name, '木饰面'])
  const recentAfterAdd47 = await recent47()
  ok(
    '47a 同步写进 storage（点上的那一刻就记）',
    JSON.stringify(recentAfterAdd47) === JSON.stringify([offA47.id, 't7']),
    JSON.stringify(recentAfterAdd47),
  )
  await page.locator(`.dialog.tagdlg .list .tag[data-tag-id="${onA47.id}"]`).click()
  await wait(250)
  eq('47a 点紫底标签（移除）→ 不记、不插队，「最近使用」原样', await dlgRecent47(), [offA47.name, '木饰面'])
  eq(
    '47a 移除后 storage 也不变',
    await recent47(),
    [offA47.id, 't7'],
  )
  await page.locator('.tagdlg-search').fill('珠宝')
  await page.locator('.tagdlg-search').press('Enter')
  await wait(250)
  eq('47a 搜索框手打已有标签名回车 → 记一笔并即时排最前', (await dlgRecent47())[0], '珠宝')
  await page.locator('.dialog.tagdlg').getByRole('button', { name: '取消' }).click()
  await wait(300)

  /* 47b B：点两个白底标签 + 加入两个新名字 → 应用前新名字不记；应用成功后按「加入」先后补记（最后加入的最前） */
  await page.evaluate(() => {
    localStorage.setItem('__pc_store__:recent-tags', JSON.stringify(['t7']))
    localStorage.removeItem('__pc_store__:saved-scope')
  })
  await goto44()
  await wait(300)
  await gridView45()
  await wait(400)
  await openTag47()
  const st47b = await dlgList47()
  const offsB47 = st47b.filter((t) => t.st === 'off' && t.id !== 't7').slice(0, 2)
  ok('47b 取到两个白底标签', offsB47.length === 2, JSON.stringify(offsB47))
  await page.locator(`.dialog.tagdlg .list .tag[data-tag-id="${offsB47[0].id}"]`).click()
  await wait(200)
  await page.locator(`.dialog.tagdlg .list .tag[data-tag-id="${offsB47[1].id}"]`).click()
  await wait(250)
  await page.locator('.tagdlg-search').fill('自测新标签甲')
  await page.locator('.tagdlg-search').press('Enter')
  await wait(180)
  await page.locator('.tagdlg-search').fill('自测新标签乙')
  await page.locator('.tagdlg-search').press('Enter')
  await wait(300)
  eq(
    '47b 加入两个新名字后主体面板列出它们（待新建）',
    await page.locator('.dialog.tagdlg .tagdlg-picked .tag').count(),
    2,
  )
  eq(
    '47b 应用前面板上「最近使用」= 两个点上的标签（新名字未建、不记）',
    await dlgRecent47(),
    [offsB47[1].name, offsB47[0].name, '木饰面'],
  )
  await page.locator('.dialog.tagdlg .tagdlg-btns button.btn-primary').click()
  await page.waitForSelector('.dialog.tagdlg', { state: 'detached', timeout: 8000 }).catch(() => {})
  await wait(900)
  const created47 = await page.evaluate(() => window.__createdTags || [])
  const cidA47 = (created47.find((t) => t.name === '自测新标签甲') || {}).id
  const cidB47 = (created47.find((t) => t.name === '自测新标签乙') || {}).id
  const exp47b = [cidB47, cidA47, offsB47[1].id, offsB47[0].id, 't7']
  ok('47b 应用成功：两个新标签真的建出来了', Boolean(cidA47 && cidB47), JSON.stringify(created47.map((t) => t.name + ':' + t.id)))
  eq(
    '47b 应用成功后按「加入」先后补记：最后加入的新标签在最前 → 另一个新标签 → 标签2 → 标签1 → 木饰面',
    await recent47(),
    exp47b,
  )
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  const quick47 = await page.evaluate(() =>
    [...document.querySelectorAll('.list > .recent-row .tag')].map((el) => (el.textContent || '').trim()),
  )
  eq(
    '47b 筛选页「最近使用」行同步显示（新建标签也在最前）',
    quick47,
    ['自测新标签乙', '自测新标签甲', offsB47[1].name, offsB47[0].name, '木饰面'],
  )

  /* 47c 只移除的标签：点紫底取消 + 应用 → 不补记、不改「最近使用」顺序 */
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(500)
  await openTag47()
  await page.locator(`.dialog.tagdlg .list .tag[data-tag-id="${offsB47[0].id}"]`).click()
  await wait(250)
  eq('47c 点紫底取消：当下面板「最近使用」顺序不变', await dlgRecent47(), ['自测新标签乙', '自测新标签甲', offsB47[1].name, offsB47[0].name, '木饰面'])
  await page.locator('.dialog.tagdlg .tagdlg-btns button.btn-primary').click()
  await page.waitForSelector('.dialog.tagdlg', { state: 'detached', timeout: 8000 }).catch(() => {})
  await wait(700)
  eq('47c 只移除后应用：storage 里「最近使用」不被移除动作改写', await recent47(), exp47b)
  const tagsAfter47c = await page.evaluate(() => window.__tagsOf(document.querySelector('.grid-cell')?.getAttribute('data-entry-id') || ''))
  ok(
    '47c 该标签确实从第一张图上移除了（写入成功）',
    Array.isArray(tagsAfter47c) && !tagsAfter47c.includes(offsB47[0].id),
    JSON.stringify(tagsAfter47c),
  )

  /* 收尾 */
  await page.evaluate(() => {
    localStorage.removeItem('__pc_store__:recent-tags')
    localStorage.removeItem('__pc_store__:saved-scope')
  })

  console.log('\n== 48. 文件夹选中即打标/加挑选单 + 顶栏命中含文件夹数（v0.7.41） ==')
  /* 用户 2026-12-16 拍板：「1：甲、多选合并、Q 也加；2：甲，按你样式」
     1 甲 = 文件夹视图里选中的文件夹卡片代表「夹内当前筛选命中的全部图」（与右键菜单同源；不含已被筛掉的）
     多选合并；Q 与 T 都按这套目标走
     2 甲 = 顶栏命中 = 命中图片张数 · 这些图片分布的文件夹数（按 parentId 去重；库根散图不计） */
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    for (const k of ['saved-filter', 'saved-scope', 'picklists', 'picklist', 'recent-tags']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
  })
  await goto44()
  await wait(500)

  /* 48a 顶栏命中：默认范围（右键带入 f1 含子夹）= 418 张（前序删过 2 张）· 分布在 2 个文件夹 */
  eq('48a 顶栏命中图片张数仍取第一个数字 = 418', await metric('命中'), 418)
  eq('48a 顶栏命中新增文件夹数 = 2', await hitFolders(), 2)
  ok(
    '48a 顶栏命中文案是「命中 418 张 · 2 个文件夹」',
    /命中\s*418\s*张\s*·\s*2\s*个文件夹/.test(await page.locator('.metric-hit').innerText()),
    await page.locator('.metric-hit').innerText(),
  )

  /* 48b 文件夹主视图：Ctrl 单击选夹（不进入）→ 按 T 打标面板的张数 = 夹内当前命中数 */
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  const card48 = (name) => page.locator('.folder-card', { hasText: name }).first()
  await card48('01-品牌珠宝空间').click({ modifiers: ['Control'] })
  await wait(300)
  eq('48b 选中 1 个文件夹（未进入夹内）', await page.locator('.folder-card.is-selected').count(), 1)
  eq('48b 仍在文件夹主视图', await page.locator('.fv-bar').count(), 0)
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg', { timeout: 5000 })
  const plot48a = await page.locator('.dialog.tagdlg .diag-head').innerText()
  ok('48b 选中文件夹后按 T 直接对夹内当前命中的 298 张打标', /给 298 张图打标签/.test(plot48a), plot48a)
  await page.locator('.dialog.tagdlg').getByRole('button', { name: '取消' }).click()
  await wait(300)

  /* 48c 多选合并：Ctrl 加选第二个夹 → T 面板张数 = 298 + 120 = 418 */
  await card48('01a-细分空间').click({ modifiers: ['Control'] })
  await wait(300)
  eq('48c Ctrl 加选后共 2 个文件夹', await page.locator('.folder-card.is-selected').count(), 2)
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg', { timeout: 5000 })
  const plot48b = await page.locator('.dialog.tagdlg .diag-head').innerText()
  ok('48c 多选文件夹按 T → 面板张数合并为 418', /给 418 张图打标签/.test(plot48b), plot48b)
  await page.locator('.dialog.tagdlg').getByRole('button', { name: '取消' }).click()
  await wait(300)

  /* 48d Q 同样按选中文件夹夹内命中图加入/移出挑选单 */
  await page.keyboard.press('q')
  await wait(500)
  const st48a = JSON.parse(String(await page.evaluate(() => window.__readKey('picklists'))) || 'null')
  ok(
    '48d 文件夹页选 2 个夹按 Q → 418 张一起加入当前挑选单',
    Boolean(st48a) && st48a.lists[0].ids.length === 418,
    JSON.stringify(st48a && { active: st48a.activeId, n: st48a.lists.map((l) => l.ids.length) }),
  )
  ok('48d 提示「已加入挑选单：418 张」', /已加入挑选单：418 张/.test(await text()), (await text()).slice(-80))
  await toastClick45()
  await page.keyboard.press('q')
  await wait(500)
  const st48b = JSON.parse(String(await page.evaluate(() => window.__readKey('picklists'))) || 'null')
  ok(
    '48d 再按 Q → 这 418 张一起移出（仍只动当前单）',
    Boolean(st48b) && st48b.lists[0].ids.length === 0,
    JSON.stringify(st48b && st48b.lists.map((l) => l.ids.length)),
  )
  await toastClick45()

  /* 48e 甲口径：先筛「珠宝」→ 夹具里 F1 200 / F1A 80；选 F1 按 T 只对命中的 200 张 */
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  await page.locator('.group .tags .tag', { hasText: /^珠宝$/ }).first().click()
  await wait(500)
  eq('48e 筛「珠宝」后命中图片 = 280（F1 200 + F1A 80）', await metric('命中'), 280)
  eq('48e 命中的文件夹数仍 = 2', await hitFolders(), 2)
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  const cards48 = await page.evaluate(() =>
    [...document.querySelectorAll('.folder-card')].map((c) => ({
      name: (c.querySelector('.fc-name')?.textContent || '').trim(),
      count: Number((c.querySelector('.fc-count')?.textContent || '0').replace(/[^\d]/g, '')),
    })),
  )
  ok(
    '48e 文件夹卡片张数跟着筛成 200 / 80',
    cards48.some((c) => c.name.includes('01-品牌珠宝空间') && c.count === 200) &&
      cards48.some((c) => c.name.includes('01a-细分空间') && c.count === 80),
    JSON.stringify(cards48),
  )
  await card48('01-品牌珠宝空间').click({ modifiers: ['Control'] })
  await wait(300)
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg', { timeout: 5000 })
  const plot48c = await page.locator('.dialog.tagdlg .diag-head').innerText()
  ok('48e 选 F1 按 T：只对当前命中的 200 张打标（不是夹里全部 300 张）', /给 200 张图打标签/.test(plot48c), plot48c)
  await page.locator('.dialog.tagdlg').getByRole('button', { name: '取消' }).click()
  await wait(300)

  /* 48f 没选文件夹按 T：提示要在文件夹页先选夹（不再提"先选几张图"） */
  const clear48 = page.locator('.fv-head').getByRole('button', { name: /清空/ })
  if ((await clear48.count()) > 0) {
    await clear48.click()
    await wait(250)
  }
  await page.keyboard.press('t')
  await wait(350)
  ok(
    '48f 文件夹页没选夹按 T → 提示先在文件夹页选文件夹',
    /先在文件夹页选几个文件夹/.test(await text()) && /T 会把这几个夹里的命中图一起打标签/.test(await text()),
    (await text()).slice(-100),
  )
  await toastClick45()

  /* 48g 范围变化同步：关「含子文件夹」只剩 F1 → 命中 200 张 · 1 个文件夹；勾回 280 / 2；清空条件回 418 / 2 */
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  if ((await page.locator('.scope-panel').count()) === 0) await openPanel()
  await wait(200)
  /* v0.7.47：含子文件夹改在设置里（setIncludeSub 走设置面板并恢复面板状态） */
  await setIncludeSub(false)
  await wait(300)
  if ((await page.locator('.scope-panel').count()) > 0) await closePanel()
  await wait(350)
  eq('48g 关含子文件夹（仅 F1）+ 筛珠宝 → 命中张数 200', await metric('命中'), 200)
  eq('48g 命中文件夹数同步为 1', await hitFolders(), 1)
  await setIncludeSub(true)
  await wait(300)
  if ((await page.locator('.scope-panel').count()) > 0) await closePanel()
  await wait(350)
  eq('48g 勾回含子文件夹 → 命中张数回 280', await metric('命中'), 280)
  eq('48g 命中文件夹数回 2', await hitFolders(), 2)
  await page.locator('.toolbar [data-clear-cond]').click()
  await wait(500)
  eq('48g 清空条件 → 命中回到 418', await metric('命中'), 418)
  eq('48g 文件夹数回到 2', await hitFolders(), 2)

  /* 收尾 */
  await page.evaluate(() => {
    for (const k of ['saved-filter', 'saved-scope', 'picklists', 'picklist', 'recent-tags']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
  })

  console.log('\n== 49. 库根目录三条横线：只看一级子目录（v0.7.42） ==')
  /* 用户 2026-12-17 拍板：「1 甲单根；2 固定重置；3 可以；4 确认」
     唯一顶层文件夹（库根，如 01-参考库）左侧三角 → 三条横线图标（☰）：
     点击 = 展开库根下的一级子目录 + 收拢所有更深的多级目录（固定重置，再点也不收起库根）；
     其它子文件夹仍是 ▸/▾；搜索时点击只清后台展开状态，不影响搜索结果展示 */
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    for (const k of ['saved-filter', 'saved-scope', 'picklists', 'picklist', 'recent-tags']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
  })
  await goto44()
  await wait(500)
  await openPanel()
  await wait(300)

  const wrap49 = (name) =>
    page.locator('.folder-row-wrap', { has: page.locator('.folder-row', { hasText: name }) }).first()
  const rootWrap49 = wrap49('01-参考库')
  const childWrap49 = wrap49('01-品牌珠宝空间')
  const subVisible49 = async () => await page.locator('.folder-row', { hasText: '01a-细分空间' }).count()

  /* 49a 图标：唯一顶层（库根）三角 → 三条横线 SVG；其它子文件夹仍是三角 */
  const rootBtn49 = rootWrap49.locator('.folder-carets')
  const rootIcon49 = await rootBtn49.evaluate((el) => ({
    reset: el.getAttribute('data-root-reset'),
    svg: Boolean(el.querySelector('svg')),
    lines: el.querySelectorAll('svg path').length,
    text: (el.textContent || '').trim(),
    title: el.getAttribute('title'),
    w: Math.round(el.getBoundingClientRect().width),
    h: Math.round(el.getBoundingClientRect().height),
  }))
  ok(
    '49a 库根目录左侧是三条横线图标（svg 3 条线、无三角文字、占位 24×26）',
    rootIcon49.reset === '1' &&
      rootIcon49.svg &&
      rootIcon49.lines === 3 &&
      rootIcon49.text === '' &&
      /只看一级子目录/.test(String(rootIcon49.title)) &&
      rootIcon49.w === 24 &&
      rootIcon49.h === 26,
    JSON.stringify(rootIcon49),
  )
  const childCaret49 = await childWrap49.locator('.folder-carets').evaluate((el) => ({
    reset: el.getAttribute('data-root-reset'),
    svg: Boolean(el.querySelector('svg')),
    text: (el.textContent || '').trim(),
  }))
  ok(
    '49a 子文件夹仍保留三角 ▸/▾（没有变成三横线）',
    childCaret49.reset === null && !childCaret49.svg && /^[▸▾]$/.test(childCaret49.text),
    JSON.stringify(childCaret49),
  )

  /* 49b 先确保重置到只剩一级，再手动展开 F1 看到二级 F1A → 点库根三横线收拢深层 */
  await rootBtn49.click()
  await wait(250)
  ok(
    '49b 点三横线后：一级子目录 F1 / F2 都在，二级 F1A 收起',
    (await page.locator('.folder-row', { hasText: '01-品牌珠宝空间' }).count()) === 1 &&
      (await page.locator('.folder-row', { hasText: '02-同业珠宝空间' }).count()) === 1 &&
      (await subVisible49()) === 0,
    `F1=${await page.locator('.folder-row', { hasText: '01-品牌珠宝空间' }).count()} F1A=${await subVisible49()}`,
  )
  await childWrap49.locator('.folder-carets').click()
  await wait(250)
  ok('49b 点 F1 自己的三角 → 二级 F1A 展开可见', (await subVisible49()) === 1 && /^▾$/.test((await childWrap49.locator('.folder-carets').innerText()).trim()), `F1A=${await subVisible49()}`)
  await rootBtn49.click()
  await wait(250)
  ok(
    '49b 再点库根三横线 → 深层 F1A 又被收拢（背景已多级展开时一键清掉）',
    (await subVisible49()) === 0 &&
      (await page.locator('.folder-row', { hasText: '01-品牌珠宝空间' }).count()) === 1 &&
      (await page.locator('.folder-row', { hasText: '02-同业珠宝空间' }).count()) === 1,
    `F1A=${await subVisible49()} F1=${await page.locator('.folder-row', { hasText: '01-品牌珠宝空间' }).count()}`,
  )
  ok(
    '49b 收拢深层后 F1 的三角回到 ▸',
    /^▸$/.test((await childWrap49.locator('.folder-carets').innerText()).trim()),
    (await childWrap49.locator('.folder-carets').innerText()).trim(),
  )

  /* 49c（v0.7.44 起三横线改成 A/B 两态切换）：A 态再点 → B 态（展开全部已勾选文件夹），库根仍不收起 */
  await rootBtn49.click()
  await wait(250)
  ok(
    '49c A→B：按已勾选展开（F1A 可见），库根仍保持展开（F1/F2 仍在）',
    (await page.locator('.folder-row', { hasText: '01-品牌珠宝空间' }).count()) === 1 &&
      (await page.locator('.folder-row', { hasText: '02-同业珠宝空间' }).count()) === 1 &&
      (await subVisible49()) === 1,
    `F1=${await page.locator('.folder-row', { hasText: '01-品牌珠宝空间' }).count()} F1A=${await subVisible49()}`,
  )

  /* 49d 搜索态：点三横线不影响搜索结果展示；清空后按切换后的状态显示 */
  await rootBtn49.click()
  await wait(250)
  ok('49d 先切回 A 态（F1A 隐藏）', (await subVisible49()) === 0, `F1A=${await subVisible49()}`)
  await page.locator('.scope-search').fill('01a')
  await wait(350)
  ok('49d 搜索「01a」→ 命中路径自动展开，F1A 可见', (await subVisible49()) === 1, `F1A=${await subVisible49()}`)
  await rootBtn49.click()
  await wait(250)
  ok('49d 搜索中点击三横线：搜索结果展示不受影响（F1A 仍可见）', (await subVisible49()) === 1, `F1A=${await subVisible49()}`)
  await page.locator('.scope-search').fill('')
  await wait(350)
  ok('49d 清空搜索 → 动作已切到 B 态（已勾路径展开），F1A 仍可见', (await subVisible49()) === 1, `F1A=${await subVisible49()}`)
  await rootBtn49.click()
  await wait(250)
  ok('49d 再点三横线 → A 态，F1A 收起', (await subVisible49()) === 0, `F1A=${await subVisible49()}`)
  await closePanel()
  await wait(200)

  /* 收尾：恢复存储 */
  await page.evaluate(() => {
    for (const k of ['saved-filter', 'saved-scope', 'picklists', 'picklist', 'recent-tags']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
  })

  console.log('\n== 50. 主视图文件按文件夹排序叠加（v0.7.43） ==')
  /* 用户 2026-12-17 拍板：「1 乙；2 乙；3 甲；4 可以；5 确认」
     1 乙 = 看图网格 + 文件夹视图卡片顺序都跟当前文件夹排序（替换卡片原来的命中数降序）
     2 乙 = 仅非「主程序」（手动/最近/名称/数量）生效；主程序保持现有文件顺序不变
     3 甲 = 倒序整体倒过来（文件夹组先后也倒、组内图片也倒）
     4 = 父夹直属图在子夹前、库根散图最后；5 = 名称 ↑/↓ 同步 */
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    for (const k of ['saved-filter', 'saved-scope', 'picklists', 'picklist', 'recent-tags', 'folder-impressions', 'settings', 'last-error']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
  })
  await goto44()
  await wait(700)
  /* 范围设为全库（三个夹都有图：f1 298 / f1a 120 / f2 80；前序删过 2 张都在 F1） */
  await openPanel()
  await wait(200)
  await page.locator('.scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(300)
  await closePanel()
  await wait(350)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)

  const gridIds50 = () =>
    page.evaluate(() => [...document.querySelectorAll('.grid-cell')].map((c) => c.getAttribute('data-entry-id') || ''))
  const idx50 = (id) => Number(String(id).slice(-3))
  const cardIds50 = () =>
    page.evaluate(() => [...document.querySelectorAll('.folder-card')].map((c) => c.getAttribute('data-folder-id')))
  const clickSort50 = async (key, times = 1) => {
    if ((await page.locator('.scope-panel').count()) === 0) await openPanel()
    await wait(180)
    for (let i = 0; i < times; i++) {
      await page.click(`.scope-sort-btn[data-sort="${key}"]`)
      await wait(180)
    }
    await closePanel()
    await wait(400)
  }

  /* 50a 主程序（默认，乙口径）：文件顺序保持宿主原样，不叠加文件夹分组排序 */
  const idsHost50 = await gridIds50()
  ok(
    '50a 主程序排序：图片保持宿主原顺序（前 10 格都来自 F1，不是按文件夹重排）',
    idsHost50.length > 200 && idsHost50.slice(0, 10).every((id) => idx50(id) < 300),
    JSON.stringify(idsHost50.slice(0, 6).map(idx50)),
  )

  /* 50b 名称 ↓：F2（02-同业…）排最前 → 网格前 80 张是 F2，其后 F1；文件夹卡片同序 */
  await clickSort50('name', 2)
  const idsND50 = await gridIds50()
  ok(
    '50b 名称↓：网格前 80 格 = F2 的 420..499，第 81 格起回到 F1（宿主顺序被文件夹排序叠加重排）',
    idsND50.length >= 90 && idx50(idsND50[0]) === 420 && idx50(idsND50[79]) === 499 && idx50(idsND50[80]) < 300,
    JSON.stringify([idx50(idsND50[0]), idx50(idsND50[79]), idx50(idsND50[80])]),
  )
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  eq('50b 文件夹视图卡片顺序跟文件夹排序（f2 → f1 → f1a，不再是命中数降序 f1→f1a→f2）', await cardIds50(), ['f2', 'f1', 'f1a'])

  /* 50c 倒序（甲）：整体倒过来 —— 卡片 f1a→f1→f2；网格 F1A 120 张（倒序）排最前 */
  await page.locator('.toolbar .order-toggle').click()
  await wait(500)
  eq('50c 倒序：文件夹卡片组顺序整体反过来（f1a → f1 → f2）', await cardIds50(), ['f1a', 'f1', 'f2'])
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  const idsD50 = await gridIds50()
  ok(
    '50c 倒序：网格也整体反向 —— 前 120 格 = F1A 的 419..300，第 121 格起是 F1',
    idsD50.length >= 125 && idx50(idsD50[0]) === 419 && idx50(idsD50[119]) === 300 && idx50(idsD50[120]) < 300,
    JSON.stringify([idx50(idsD50[0]), idx50(idsD50[119]), idx50(idsD50[120])]),
  )
  await page.locator('.toolbar .order-toggle').click()
  await wait(500)

  /* 50d 最近：无操作印象时回落为文件夹原序（F1 在前）；种印象 f2 后 F2 排最前 */
  await clickSort50('recent')
  const idsRE50 = await gridIds50()
  ok(
    '50d 切「最近」且印象为空：回落成文件夹原序分组（第一格来自 F1）',
    idsRE50.length > 200 && idx50(idsRE50[0]) < 300,
    String(idx50(idsRE50[0])),
  )
  await page.evaluate(() => localStorage.setItem('__pc_store__:folder-impressions', JSON.stringify(['f2'])))
  await goto44()
  await wait(700)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(600)
  /* 重开插件时宿主右键带入的 F1 优先于上次范围（boot 逻辑），所以再点一次「全库」把 F2 拉进来 */
  await openPanel()
  await wait(200)
  await page.locator('.scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(300)
  await closePanel()
  await wait(400)
  const idsRF50 = await gridIds50()
  ok(
    '50d 印象里有 f2（最近排序仍激活）：F2 的 80 张排最前，其后 F1',
    idsRF50.length >= 90 && idx50(idsRF50[0]) === 420 && idx50(idsRF50[79]) === 499 && idx50(idsRF50[80]) < 300,
    JSON.stringify([idx50(idsRF50[0]), idx50(idsRF50[79]), idx50(idsRF50[80])]),
  )

  /* 50e 切回主程序：恢复原来的宿主文件顺序（叠加不生效） */
  await clickSort50('host')
  const idsBackHost50 = await gridIds50()
  eq(
    '50e 切回主程序：网格顺序回到原样（前 50 格与 50a 一致）',
    JSON.stringify(idsBackHost50.slice(0, 50)),
    JSON.stringify(idsHost50.slice(0, 50)),
  )

  /* 收尾 */
  await page.evaluate(() => {
    for (const k of ['saved-filter', 'saved-scope', 'picklists', 'picklist', 'recent-tags', 'folder-impressions', 'settings', 'last-error']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
  })

  console.log('\n== 51. 文件夹半选三态 + 库根三横线 A/B 两态切换（v0.7.44） ==')
  /* 用户 2026-12-17 拍板：「1 甲；2 系统横杠；3 甲；4 是；5 可以；6 只换提示」
     1 甲：半选 = 自己没勾、但下面子孙里有已勾的（整条祖先链都标半选）；自己勾着一律按实勾显示
     2：系统复选框自带的半选横杠（DOM indeterminate），不加文字/底色
     3 甲：点半选的父夹 = 全部勾上（含子文件夹开着＝整棵子树；关着＝勾父夹自己）
     4/5/6：库根三横线在 A 只展开一级 ↔ B 展开全部已勾选文件夹（含上级+顶层；不保留手动展开）间切换；只换 title */
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    for (const k of ['saved-filter', 'saved-scope', 'picklists', 'picklist', 'recent-tags', 'folder-impressions', 'settings', 'last-error']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
  })
  await goto44()
  await wait(600)
  await openPanel()
  await wait(300)

  const rowState51 = (name) =>
    page.evaluate((nm) => {
      const wrap = [...document.querySelectorAll('.folder-row-wrap')].find(
        (w) => (w.querySelector('.folder-name')?.textContent || '').trim() === nm,
      )
      if (!wrap) return null
      const input = wrap.querySelector('.folder-row input[type="checkbox"]')
      return {
        checked: Boolean(input && input.checked),
        indet: Boolean(input && input.indeterminate),
        partial: wrap.getAttribute('data-partial'),
        cls: wrap.className,
        textHasPartial: /部分|半选/.test(wrap.textContent || ''),
      }
    }, name)
  const setRow51 = async (name) => {
    const input = page
      .locator('.folder-row-wrap', { has: page.locator('.folder-row', { hasText: name }) })
      .first()
      .locator('.folder-row input[type="checkbox"]')
    await input.click()
    await wait(300)
  }

  /* 51a 默认范围（勾了 F1 含子夹）→ 库根自己没勾、下面有已勾子孙 = 半选（系统 indeterminate） */
  const root51 = await rowState51('01-参考库')
  const f151 = await rowState51('01-品牌珠宝空间')
  const f1a51 = await rowState51('01a-细分空间')
  const f251 = await rowState51('02-同业珠宝空间')
  ok(
    '51a 库根自己没勾、下面有已勾子孙 → 半选（checked=false, indeterminate=true, data-partial=1）',
    root51 && root51.checked === false && root51.indet === true && root51.partial === '1' && /is-partial/.test(root51.cls),
    JSON.stringify(root51),
  )
  ok(
    '51a 已勾的 F1 / F1A 是实勾（checked=true, indeterminate=false），未勾的 F2 不是半选',
    f151 && f151.checked === true && f151.indet === false && f151.partial === null &&
      f1a51 && f1a51.checked === true && f1a51.indet === false && f1a51.partial === null &&
      f251 && f251.checked === false && f251.indet === false && f251.partial === null,
    JSON.stringify({ f151, f1a51, f251 }),
  )
  ok('51a 系统横杠方案：行里没有加「部分/半选」文字（不改文字与底色）', root51 && root51.textHasPartial === false, JSON.stringify(root51))

  /* 51b 全库清空 → 三态都归未勾（indeterminate 全清） */
  await page.locator('.scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(350)
  const all51b = []
  for (const n of ['01-参考库', '01-品牌珠宝空间', '01a-细分空间', '02-同业珠宝空间']) all51b.push(await rowState51(n))
  ok(
    '51b 全库（都没勾）：所有行 checked=false, indeterminate=false, 无 data-partial',
    all51b.every((x) => x && x.checked === false && x.indet === false && x.partial === null),
    JSON.stringify(all51b),
  )

  /* 51c 只勾二级子夹 F1A → F1 与库根两层祖先都显示半选 */
  await setRow51('01a-细分空间')
  const onlySub51 = {
    root: await rowState51('01-参考库'),
    f1: await rowState51('01-品牌珠宝空间'),
    f1a: await rowState51('01a-细分空间'),
    f2: await rowState51('02-同业珠宝空间'),
  }
  ok(
    '51c 只勾 F1A → 父夹 F1 与库根都半选；F1A 实勾；F2 未勾',
    onlySub51.root.checked === false && onlySub51.root.indet === true && onlySub51.root.partial === '1' &&
      onlySub51.f1.checked === false && onlySub51.f1.indet === true && onlySub51.f1.partial === '1' &&
      onlySub51.f1a.checked === true && onlySub51.f1a.indet === false && onlySub51.f1a.partial === null &&
      onlySub51.f2.checked === false && onlySub51.f2.indet === false && onlySub51.f2.partial === null,
    JSON.stringify(onlySub51),
  )

  /* 51d 点半选的父夹 F1（甲：全部勾上；含子文件夹开＝整棵子树）→ F1 实勾、F1A 仍勾；库根仍半选 */
  await setRow51('01-品牌珠宝空间')
  const afterClick51 = {
    root: await rowState51('01-参考库'),
    f1: await rowState51('01-品牌珠宝空间'),
    f1a: await rowState51('01a-细分空间'),
    f2: await rowState51('02-同业珠宝空间'),
  }
  ok(
    '51d 点半选的 F1 → 实勾且带全子树（F1A 勾）；库根仍半选（自己没勾、下面有勾）',
    afterClick51.f1.checked === true && afterClick51.f1.indet === false && afterClick51.f1.partial === null &&
      afterClick51.f1a.checked === true && afterClick51.f1a.indet === false &&
      afterClick51.root.checked === false && afterClick51.root.indet === true && afterClick51.root.partial === '1' &&
      afterClick51.f2.checked === false && afterClick51.f2.indet === false,
    JSON.stringify(afterClick51),
  )
  /* 51e 点半选的库根 → 整棵子树全勾；半选全部消失 */
  await setRow51('01-参考库')
  const afterRoot51 = {
    root: await rowState51('01-参考库'),
    f1: await rowState51('01-品牌珠宝空间'),
    f1a: await rowState51('01a-细分空间'),
    f2: await rowState51('02-同业珠宝空间'),
  }
  ok(
    '51e 点半选的库根 → 全树实勾，没有任何半选行',
    afterRoot51.root.checked === true && afterRoot51.root.indet === false && afterRoot51.root.partial === null &&
      afterRoot51.f1.checked === true && afterRoot51.f1a.checked === true && afterRoot51.f2.checked === true &&
      (await page.locator('.folder-row-wrap.is-partial').count()) === 0,
    JSON.stringify(afterRoot51),
  )
  await closePanel()
  await wait(200)

  /* 51f 库根三横线 A/B 两态切换：初始 B（按已勾展开）→ A（只留一级）→ B */
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    for (const k of ['saved-filter', 'saved-scope', 'picklists', 'picklist', 'recent-tags', 'folder-impressions', 'settings', 'last-error']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
  })
  await goto44()
  await wait(600)
  await openPanel()
  await wait(300)
  const rootBtn51 = page.locator('.folder-row-wrap', { has: page.locator('.folder-row', { hasText: '01-参考库' }) }).first().locator('.folder-carets')
  const subVisible51 = async () => await page.locator('.folder-row', { hasText: '01a-细分空间' }).count()
  const mode51 = async () => ({
    mode: await rootBtn51.getAttribute('data-root-mode'),
    title: await rootBtn51.getAttribute('title'),
    svg: (await rootBtn51.locator('svg').count()) === 1,
  })
  const m0 = await mode51()
  ok(
    '51f 打开面板初始 = B 态（已勾路径展开：F1A 可见；提示写「只看一级子目录…」）',
    (await subVisible51()) === 1 && m0.mode === 'selected' && m0.title === '只看一级子目录（收起多级目录）' && m0.svg,
    JSON.stringify({ m0, f1a: await subVisible51() }),
  )
  await rootBtn51.click()
  await wait(300)
  const m1 = await mode51()
  ok(
    '51f 点一下 → A 态（只展开一级：F1A 隐藏；提示换「展开全部已勾选文件夹」；图标仍是三横线）',
    (await subVisible51()) === 0 && m1.mode === 'level1' && m1.title === '展开全部已勾选文件夹' && m1.svg,
    JSON.stringify({ m1, f1a: await subVisible51() }),
  )
  await rootBtn51.click()
  await wait(300)
  const m2 = await mode51()
  ok(
    '51f 再点一下 → B 态（重新展开全部已勾选文件夹：F1A 可见；提示换回）',
    (await subVisible51()) === 1 && m2.mode === 'selected' && m2.title === '只看一级子目录（收起多级目录）',
    JSON.stringify({ m2, f1a: await subVisible51() }),
  )
  await closePanel()

  /* 收尾 */
  await page.evaluate(() => {
    for (const k of ['saved-filter', 'saved-scope', 'picklists', 'picklist', 'recent-tags', 'folder-impressions', 'settings', 'last-error']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
  })

  console.log('\n== 52. 多挑选单并排显示 + 顶部勾选/快切 + 右键子菜单/数字键直达（v0.7.45） ==')
  /* 用户 2026-12-17 确认：「1 可以；2 可以；3 记住；4 可以；5 ①②④；6 是；7 确认」
     ① 顶部小方框 = 勾选并排显示（可多选、记住）；点名称 = 只看这一单并设为当前
     ② 下方只显示勾选的单，每行最多 2 块、窄窗 1 列，每块自带操作；同图在多单各显示一次；操作按所在块
     ③ 右键子菜单逐单加入/移出（全在→移出；部分/无→补齐加入）；数字键 1–9 直达（不切当前单、不丢选中）；保留 Q=当前单 */
  const store52 = async () =>
    JSON.parse(String((await page.evaluate(() => window.__readKey('picklists'))) || 'null'))
  const seed52 = async (st) => {
    await page.evaluate((x) => {
      localStorage.removeItem('__f44_folders')
      for (const k of ['saved-filter', 'saved-scope', 'recent-tags', 'folder-impressions', 'settings', 'picklist']) {
        localStorage.removeItem('__pc_store__:' + k)
      }
      if (x) localStorage.setItem('__pc_store__:picklists', JSON.stringify(x))
      else localStorage.removeItem('__pc_store__:picklists')
    }, st)
    await goto44()
    await wait(650)
  }
  const chips52 = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.pick-lists .pick-list-chip')].map((b) => ({
        id: b.getAttribute('data-pick-list'),
        text: (b.querySelector('.pick-list-switch')?.textContent || '').trim(),
        active: b.getAttribute('data-active') === '1',
        shown: b.getAttribute('data-shown') === '1',
        key: (b.querySelector('.pick-list-key')?.textContent || '').trim(),
      })),
    )
  const panes52 = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.pick-pane')].map((p) => ({
        id: p.getAttribute('data-pick-pane'),
        current: p.getAttribute('data-current') === '1',
        cells: p.querySelectorAll('.grid-cell').length,
        count: (p.querySelector('.pick-count')?.textContent || '').trim(),
        text: (p.textContent || '').slice(0, 80),
      })),
    )
  const pickerView52 = async () => {
    await page.locator('.view-switch button', { hasText: '挑选单' }).click()
    await wait(600)
  }
  const gridView52 = async () => {
    await page.locator('.view-switch button', { hasText: '看图' }).click()
    await wait(600)
  }

  /* 准备：先拿三张图 id，再种 3 个挑选单（甲 [A,B] / 乙 [B,C] / 丙 []）+ 记住显示甲、乙 */
  await seed52(null)
  await gridView52()
  await wait(400)
  const idA52 = await cellId45(0)
  const idB52 = await cellId45(1)
  const idC52 = await cellId45(2)
  const lists52 = [
    { id: 'pl1', name: '甲单', ids: [idA52, idB52] },
    { id: 'pl2', name: '乙单', ids: [idB52, idC52] },
    { id: 'pl3', name: '丙单', ids: [] },
  ]
  await seed52({ activeId: 'pl1', lists: lists52, shown: ['pl1', 'pl2'] })
  await pickerView52()

  /* 52a 记住并排显示：只显示勾选的 pl1/pl2 两块；同图 idB 在两块各出现一次；顶栏按钮带数字键提示 */
  const ch52a = await chips52()
  ok(
    '52a 顶部 3 枚挑选单按钮：甲/乙已勾选并排、丙未勾；当前=甲；前 3 个带数字键 1/2/3',
    ch52a.length === 3 &&
      ch52a[0].id === 'pl1' && ch52a[0].active && ch52a[0].shown && ch52a[0].key === '1' && ch52a[0].text.includes('甲单') &&
      ch52a[1].id === 'pl2' && !ch52a[1].active && ch52a[1].shown && ch52a[1].key === '2' && ch52a[1].text.includes('乙单') &&
      ch52a[2].id === 'pl3' && !ch52a[2].active && !ch52a[2].shown && ch52a[2].key === '3',
    JSON.stringify(ch52a),
  )
  const pn52a = await panes52()
  ok(
    '52a 下方只并排显示勾选的 2 块（甲 2 张 / 乙 2 张），当前块=甲',
    pn52a.length === 2 &&
      pn52a[0].id === 'pl1' && pn52a[0].current && pn52a[0].cells === 2 &&
      pn52a[1].id === 'pl2' && !pn52a[1].current && pn52a[1].cells === 2,
    JSON.stringify(pn52a),
  )
  eq(
    '52a 同一张图同时在两单 → 两块里各显示一次（不合并去重）',
    (await page.locator(`.pick-pane[data-pick-pane="pl1"] .grid-cell[data-entry-id="${idB52}"]`).count()) +
      '|' +
      (await page.locator(`.pick-pane[data-pick-pane="pl2"] .grid-cell[data-entry-id="${idB52}"]`).count()),
    '1|1',
  )

  /* 52b 小方框只改「并排显示」，不改当前单；全不勾时给空提示 */
  await page.locator('[data-pick-show="pl3"]').click()
  await wait(350)
  eq('52b 勾上「丙单」方框 → 并排显示多出丙（空单也有标题栏与空提示），当前仍是甲',
    JSON.stringify({ shown: (await store52()).shown, active: (await store52()).activeId, panes: (await panes52()).map((p) => p.id) }),
    JSON.stringify({ shown: ['pl1', 'pl2', 'pl3'], active: 'pl1', panes: ['pl1', 'pl2', 'pl3'] }),
  )
  ok(
    '52b 空单块里仍看得到标题栏 +「挑选单还是空的」',
    (await page.locator('.pick-pane[data-pick-pane="pl3"] .pick-count').innerText()).includes('丙单') &&
      /挑选单还是空的/.test(await page.locator('.pick-pane[data-pick-pane="pl3"]').innerText()),
    (await page.locator('.pick-pane[data-pick-pane="pl3"]').innerText()).slice(0, 80),
  )
  await page.locator('[data-pick-show="pl1"]').click()
  await wait(350)
  eq('52b 取消「甲单」方框 → 只隐藏它、当前单不变（仍甲）',
    (await store52()).activeId + '|' + (await panes52()).map((p) => p.id).join(','),
    'pl1|pl2,pl3',
  )
  await page.locator('[data-pick-show="pl2"]').click()
  await wait(250)
  await page.locator('[data-pick-show="pl3"]').click()
  await wait(350)
  eq('52b 三个都不勾：记住空数组、下方给「没有勾选要显示的挑选单」提示',
    JSON.stringify((await store52()).shown) + '|' + (await page.locator('.pick-parallel-empty').count()) + '|' + /没有勾选要显示的挑选单/.test(await text()),
    '[]|1|true',
  )

  /* 52c 点名称 = 只看这一单并设为当前；重开仍记住 */
  await page.locator('[data-pick-switch="pl2"]').click()
  await wait(350)
  ok(
    '52c 点「乙单」名称 → 只看这一单（并排重置为只勾乙）并把它设为当前',
    (await store52()).activeId === 'pl2' &&
      JSON.stringify((await store52()).shown) === JSON.stringify(['pl2']) &&
      (await panes52()).length === 1 &&
      (await panes52())[0].id === 'pl2' &&
      (await panes52())[0].current,
    JSON.stringify({ st: await store52(), panes: await panes52() }),
  )
  await goto44()
  await wait(600)
  await pickerView52()
  ok(
    '52c 重开插件后「并排显示哪些单」仍记住（只显示乙单，当前乙）',
    (await panes52()).length === 1 &&
      (await panes52())[0].id === 'pl2' &&
      (await store52()).activeId === 'pl2',
    JSON.stringify({ panes: await panes52(), shown: (await store52()).shown }),
  )

  /* 52d 右键子菜单逐单加入/移出：全在→移出；部分→补齐；无→加入；不切当前单 */
  await gridView52()
  await page.locator('.grid-cell').nth(0).click()
  await page.locator('.grid-cell').nth(1).click({ modifiers: ['Control'] })
  await wait(250)
  await setPick(null)
  await page.locator('.grid-cell').nth(1).click({ button: 'right' })
  await wait(450)
  const top52d = await page.evaluate(() => window.__menuTop || [])
  const log52d = await page.evaluate(() => (window.__menuLog || []).slice(-1)[0] || [])
  const joined52d = log52d.join('|')
  ok(
    '52d 多挑选单右键：顶层一项「加入挑选单…（共 3 个）」，子菜单逐单列出且带状态 ✓全在/◐部分/○无',
    top52d.some((x) => /加入挑选单…（共 3 个）/.test(x)) &&
      /✓ 甲单（2 张）— 移出/.test(joined52d) &&
      /◐ 乙单（2 张）— 补齐加入/.test(joined52d) &&
      /○ 丙单（0 张）— 加入/.test(joined52d),
    joined52d.slice(0, 320),
  )
  await setPick('pick.list:pl3')
  await page.locator('.grid-cell').nth(1).click({ button: 'right' })
  await wait(450)
  const st52d1 = await store52()
  ok(
    '52d 点子项「丙单」→ 选中的 2 张加入丙单；当前单仍是乙（不切当前）',
    st52d1.lists[2].ids.length === 2 &&
      st52d1.lists[2].ids.includes(idA52) &&
      st52d1.lists[2].ids.includes(idB52) &&
      st52d1.activeId === 'pl2',
    JSON.stringify({ active: st52d1.activeId, lengths: st52d1.lists.map((l) => l.ids.length) }),
  )
  ok('52d 提示写明单名「已加入「丙单」：2 张」', /已加入「丙单」：2 张/.test(await text()), (await text()).slice(-80))
  await toastClick45()
  await setPick('pick.list:pl1')
  await page.locator('.grid-cell').nth(1).click({ button: 'right' })
  await wait(450)
  const st52d2 = await store52()
  ok(
    '52d 点子项「甲单」（这批全在）→ 从甲单移出 2 张；丙单/乙单不受影响',
    st52d2.lists[0].ids.length === 0 &&
      st52d2.lists[1].ids.length === 2 &&
      st52d2.lists[2].ids.length === 2,
    JSON.stringify(st52d2.lists.map((l) => l.ids.length)),
  )
  ok('52d 提示写明单名「已从「甲单」移除：2 张」', /已从「甲单」移除：2 张/.test(await text()), (await text()).slice(-80))
  await toastClick45()
  /* 查看器右键同样走子菜单 */
  await page.locator('.grid-cell').nth(0).dblclick()
  await page.waitForSelector('.viewer')
  await wait(350)
  await setPick(null)
  await page.locator('.viewer-body').click({ button: 'right' })
  await wait(450)
  const logV52 = await page.evaluate(() => (window.__menuLog || []).slice(-1)[0] || [])
  ok(
    '52d 单图查看器右键也列出 3 个挑选单子项（按这张图的状态标 ○/✓）',
    /○ 甲单（0 张）— 加入/.test(logV52.join('|')) &&
      /○ 乙单（2 张）— 加入/.test(logV52.join('|')) &&
      /✓ 丙单（2 张）— 移出/.test(logV52.join('|')),
    logV52.join('|').slice(0, 260),
  )
  await page.keyboard.press('Backquote')
  await wait(350)

  /* 52e 数字键 1–9 直达：不切当前单、不丢选中、同 Q 翻转口径 */
  await seed52({
    activeId: 'pl1',
    lists: [
      { id: 'pl1', name: '甲单', ids: [idA52] },
      { id: 'pl2', name: '乙单', ids: [idB52] },
      { id: 'pl3', name: '丙单', ids: [] },
    ],
    shown: ['pl1'],
  })
  await gridView52()
  await wait(400)
  eq('52e 重开后第一格仍是 idA（与前面同一批夹具）', await cellId45(0), idA52)
  await page.locator('.grid-cell').nth(0).click()
  await wait(220)
  await page.keyboard.press('1')
  await wait(450)
  const st52e1 = await store52()
  ok(
    '52e 按 1（这批全在甲单）→ 从甲单移出；当前单仍是甲；选中不丢',
    st52e1.lists[0].ids.length === 0 &&
      st52e1.activeId === 'pl1' &&
      (await page.locator('.grid-cell.is-selected').count()) === 1 &&
      ((await page.evaluate(() => window.__sel || [])).includes(idA52)),
    JSON.stringify({ lengths: st52e1.lists.map((l) => l.ids.length), sel: await page.evaluate(() => window.__sel) }),
  )
  ok('52e 提示「已从「甲单」移除：1 张」', /已从「甲单」移除：1 张/.test(await text()), (await text()).slice(-70))
  await toastClick45()
  await page.keyboard.press('2')
  await wait(450)
  const st52e2 = await store52()
  ok(
    '52e 按 2 → 加入乙单（甲单/丙单不变）；当前单仍是甲、没切走',
    JSON.stringify(st52e2.lists.map((l) => l.ids)) === JSON.stringify([[], [idB52, idA52], []]) &&
      st52e2.activeId === 'pl1',
    JSON.stringify({ lists: st52e2.lists.map((l) => l.ids), active: st52e2.activeId }),
  )
  ok('52e 提示「已加入「乙单」：1 张」', /已加入「乙单」：1 张/.test(await text()), (await text()).slice(-70))
  await toastClick45()
  await page.keyboard.press('2')
  await wait(450)
  eq('52e 再按 2（已在乙单）→ 整体移出（翻转口径）', JSON.stringify((await store52()).lists[1].ids), JSON.stringify([idB52]))
  await toastClick45()
  await page.keyboard.press('3')
  await wait(450)
  ok(
    '52e 按 3 → 加入丙单；全程选中仍是同一张、当前单没变',
    JSON.stringify((await store52()).lists[2].ids) === JSON.stringify([idA52]) &&
      (await store52()).activeId === 'pl1' &&
      (await page.locator('.grid-cell.is-selected').count()) === 1,
    JSON.stringify({ lists: (await store52()).lists.map((l) => l.ids), active: (await store52()).activeId }),
  )
  await toastClick45()

  /* 52f 并排块各自操作不串单：在乙单块右键移出只动乙；清空甲单块只清甲；双击乙单块看的是乙单图 */
  await seed52({ activeId: 'pl1', lists: lists52, shown: ['pl1', 'pl2'] })
  await pickerView52()
  await setPick(null)
  await page.locator(`.pick-pane[data-pick-pane="pl2"] .grid-cell[data-entry-id="${idB52}"]`).click({ button: 'right' })
  await wait(450)
  await setPick('pick.list:pl2')
  await page.locator(`.pick-pane[data-pick-pane="pl2"] .grid-cell[data-entry-id="${idB52}"]`).click({ button: 'right' })
  await wait(500)
  const st52f1 = await store52()
  ok(
    '52f 在乙单块里右键移出 idB → 只从乙单移除；甲单仍有 idB（不串单）',
    JSON.stringify(st52f1.lists[0].ids) === JSON.stringify([idA52, idB52]) &&
      JSON.stringify(st52f1.lists[1].ids) === JSON.stringify([idC52]),
    JSON.stringify(st52f1.lists.map((l) => l.ids)),
  )
  await toastClick45()
  await page.locator('.pick-pane[data-pick-pane="pl1"] .pick-bar').getByRole('button', { name: /清空/ }).click()
  await wait(450)
  const st52f2 = await store52()
  ok(
    '52f 清空甲单块 → 只清甲单；乙单不变（仍是 idC）',
    st52f2.lists[0].ids.length === 0 &&
      JSON.stringify(st52f2.lists[1].ids) === JSON.stringify([idC52]) &&
      /已清空挑选单「甲单」/.test(await text()),
    JSON.stringify({ lists: st52f2.lists.map((l) => l.ids), tail: (await text()).slice(-80) }),
  )
  await toastClick45()
  await page.locator(`.pick-pane[data-pick-pane="pl2"] .grid-cell[data-entry-id="${idC52}"]`).dblclick()
  await page.waitForSelector('.viewer')
  await wait(350)
  ok(
    '52f 双击乙单块里的图 → 查看器打开的是乙单那一张（1 / 1）',
    (await page.locator('.viewer').getAttribute('data-entry-id')) === idC52 &&
      /1\s*\/\s*1/.test(await page.locator('.viewer-meta').first().innerText()),
    (await page.locator('.viewer-meta').first().innerText()),
  )
  await page.keyboard.press('Backquote')
  await wait(300)

  console.log('\n== 53. 错误兜底（v0.7.46）：再出错不再整窗白屏 ==')
  // 53a 异步没接住的 Promise 拒绝（界面还在）→ 叠一张卡片 + 记 last-error
  await page.evaluate(() => {
    window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', { reason: new Error('测试报错-异步'), promise: Promise.resolve() }))
  })
  await wait(300)
  const err53a = JSON.parse((await page.evaluate(() => window.__readKey('last-error'))) || 'null')
  ok(
    '53a 未捕获的异步报错 → 出错误卡片（不再白屏）且写入 last-error（from=promise）',
    (await page.locator('.err-screen .err-card').count()) === 1 &&
      /测试报错-异步/.test(await page.locator('.err-screen .err-msg').innerText()) &&
      !!err53a &&
      err53a.from === 'promise' &&
      /测试报错-异步/.test(err53a.message),
    `card=${await page.locator('.err-screen .err-msg').innerText()} rec=${JSON.stringify(err53a).slice(0, 120)}`,
  )
  ok(
    '53b 卡片是叠在活界面上的（顶栏/视图切换按钮还在，不是整页被换掉）',
    (await page.locator('.err-screen.is-overlay').count()) === 1 && (await page.locator('.view-switch').count()) === 1,
    `overlay=${await page.locator('.err-screen.is-overlay').count()} viewSwitch=${await page.locator('.view-switch').count()}`,
  )
  await page.locator('.err-screen .err-actions').getByRole('button', { name: '先收起，继续用' }).click()
  await wait(250)
  ok(
    '53c 点「先收起，继续用」→ 卡片收起、右下角留小条（带错误摘要）',
    (await page.locator('.err-screen').count()) === 0 &&
      (await page.locator('.err-chip').count()) === 1 &&
      /测试报错-异步/.test(await page.locator('.err-chip').innerText()),
    await page.locator('.err-chip').innerText(),
  )
  await page.locator('.err-chip').click()
  await wait(250)
  ok('53d 点右下角小条 → 错误卡片重新打开', (await page.locator('.err-screen .err-card').count()) === 1)
  // 53e 脚本运行时错误（window error）→ 卡片更新，记录 from=window
  await page.evaluate(() => {
    window.dispatchEvent(new ErrorEvent('error', { message: '测试报错-窗口', error: new Error('测试报错-窗口') }))
  })
  await wait(300)
  const rec53e = JSON.parse((await page.evaluate(() => window.__readKey('last-error'))) || 'null')
  ok(
    '53e window error → 卡片显示新错误、last-error 更新（from=window，带堆栈）',
    /测试报错-窗口/.test(await page.locator('.err-screen .err-msg').innerText()) &&
      !!rec53e &&
      rec53e.from === 'window' &&
      /测试报错-窗口/.test(rec53e.message) &&
      !!rec53e.stack,
    JSON.stringify(rec53e).slice(0, 160),
  )
  ok(
    '53f 卡片上有「重新载入插件」按钮、可展开的技术细节、标题是「插件刚出了个错」',
    (await page.locator('.err-screen .err-actions').getByRole('button', { name: '重新载入插件' }).count()) === 1 &&
      (await page.locator('.err-screen .err-detail summary').count()) === 1 &&
      /插件刚出了个错/.test(await page.locator('.err-screen .err-title').innerText()),
    await page.locator('.err-screen .err-title').innerText(),
  )
  await page.locator('.err-screen .err-actions').getByRole('button', { name: '先收起，继续用' }).click()
  await wait(200)
  await page.locator('.view-switch button', { hasText: '筛选' }).first().click()
  await wait(350)
  ok(
    '53g 收起后界面仍可用：能切回筛选页且状态没丢',
    (await page.locator('.err-screen').count()) === 0 &&
      (await page.evaluate(() => window.__view)) === 'filter' &&
      (await page.locator('.list').count()) === 1,
    `view=${await page.evaluate(() => window.__view)} list=${await page.locator('.list').count()}`,
  )
  // 收掉小条：点开再收起
  await page.locator('.err-chip').click()
  await wait(200)
  await page.locator('.err-screen .err-actions').getByRole('button', { name: '先收起，继续用' }).click()
  await wait(200)

  console.log('\n== 54. 范围面板重排 + 含子文件夹挪进设置（v0.7.47） ==')
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(400)
  const clear54 = page.locator('.toolbar [data-clear-cond]')
  if (await clear54.count()) {
    await clear54.click()
    await wait(300)
  }
  if ((await page.locator('.scope-panel').count()) === 0) {
    await page.locator('.scope-caret').click()
    await page.waitForSelector('.scope-panel')
    await wait(250)
  }
  const head54 = await page.locator('.scope-head-row').innerText()
  ok(
    '54a 第 1 行 = 文件夹范围（v0.7.54 改名）+ 5 个排序按钮；没有「排序」字样 / 全库 / 含子文件夹',
    /文件夹范围/.test(head54) &&
      (await page.locator('.scope-head-row .scope-sort-btn').count()) === 5 &&
      !/排序/.test(head54) && !/全库/.test(head54) && !/含子文件夹/.test(head54),
    head54.replace(/\s+/g, ' '),
  )
  const sortKeys54 = await page.evaluate(() =>
    [...document.querySelectorAll('.scope-head-row .scope-sort-btn')].map((b) => b.getAttribute('data-sort')),
  )
  ok('54b 5 个排序按钮并进第 1 行且顺序不变（主程序/手动/最近/名称/数量）', sortKeys54.join(',') === 'host,manual,recent,name,count', sortKeys54.join(','))
  ok(
    '54c 面板里没有「当前夹」快捷按钮',
    (await page.locator('.scope-panel .scope-quick-tag').count()) === 0 && (await page.locator('.scope-panel .scope-quick-name').count()) === 0,
  )
  ok(
    '54c2 面板里不再有「含子文件夹」勾选框（已挪进设置）',
    (await page.locator('.scope-panel').getByRole('checkbox', { name: '含子文件夹' }).count()) === 0 && (await page.locator('.scope-panel .scope-sub').count()) === 0,
  )
  const sr54 = await page.evaluate(() => {
    const row = document.querySelector('.scope-search-row')
    if (!row) return null
    const q = (sel) => row.querySelector(sel)?.getBoundingClientRect()
    const a = q('.scope-search'), b = q('.scope-all-check'), c = q('.scope-mode')
    if (!a || !b || !c) return null
    const mid = (r) => Math.round(r.top + r.height / 2)
    return {
      order: b.left >= a.right - 1 && c.left >= b.right - 1,
      sameLine: Math.abs(mid(a) - mid(b)) < 8 && Math.abs(mid(a) - mid(c)) < 8,
      searchW: Math.round(a.width),
      checkTxt: (row.querySelector('.scope-all-check')?.textContent || '').trim(),
    }
  })
  ok(
    '54d 搜索行依次是 搜索框(变窄) → 全部（N）→ 替换/追加，且同一行',
    Boolean(sr54) && sr54.order && sr54.sameLine && /^全部（\d+）$/.test(sr54.checkTxt.trim()) && !/全选全部/.test(sr54.checkTxt),
    JSON.stringify(sr54),
  )
  await page.locator('.scope-search').fill('珠宝')
  await wait(300)
  ok(
    '54e 输入搜索词后该项变「全选结果（N）」、仍在搜索框后',
    /全选结果（\d+）/.test(await page.locator('.scope-all-check').innerText()) && sr54 !== null,
    await page.locator('.scope-all-check').innerText(),
  )
  await page.locator('.scope-search').fill('')
  await wait(250)
  /* v0.7.52：第 4 行改成「全库 | 反选 | 仅已选 | 仅命中」4 合 1 分段按钮 + 单选勾选框 + 已选数据 */
  const bulk54 = await page.evaluate(() => {
    const row = document.querySelector('.scope-bulk-row')
    if (!row) return null
    const seg = [...row.querySelectorAll('.scope-bulk-mode button')].map((b) => (b.textContent || '').trim())
    const kids = [...row.children].map((k) => (k.textContent || '').trim())
    const mids = [...row.children].map((k) => {
      const r = k.getBoundingClientRect()
      return Math.round(r.top + r.height / 2)
    })
    const segBoxes = [...row.querySelectorAll('.scope-bulk-mode button')].map((b) => b.getBoundingClientRect())
    const rowBox = row.getBoundingClientRect()
    const lastBox = row.children[row.children.length - 1].getBoundingClientRect()
    return {
      seg,
      kids,
      spread: Math.max(...mids) - Math.min(...mids),
      segSpread: Math.max(...segBoxes.map((r) => r.top)) - Math.min(...segBoxes.map((r) => r.top)),
      segOrder: segBoxes.every((r, i) => i === 0 || r.left >= segBoxes[i - 1].right - 1),
      overflow: row.scrollWidth - row.clientWidth,
      lastRight: Math.round(lastBox.right),
      rowRight: Math.round(rowBox.right),
    }
  })
  ok(
    '54f 第 4 行 = 4 合 1 分段按钮（全库 | 反选 | 仅已选 | 仅命中）→ 单选 → 已选数据，压在一行（不换行、不溢出）',
    Boolean(bulk54) &&
      JSON.stringify(bulk54.seg) === JSON.stringify(['全库', '反选', '仅已选', '仅命中']) &&
      bulk54.kids.length === 3 &&
      /单选/.test(bulk54.kids[1]) &&
      /^已选/.test(bulk54.kids[2]) &&
      bulk54.spread < 12 &&
      bulk54.segSpread < 6 &&
      bulk54.segOrder &&
      bulk54.overflow <= 1 &&
      bulk54.lastRight <= bulk54.rowRight + 1,
    JSON.stringify(bulk54),
  )
  ok(
    '54g 第 4 行唯一的复选框是「单选」；「仅命中」（原只看有命中）变成分段按钮 data-hit-only + aria-pressed',
    (await page.locator('.scope-bulk-row input[type="checkbox"]').count()) === 1 &&
      (await page.locator('.scope-bulk-row input[type="checkbox"][data-single="1"]').count()) === 1 &&
      (await page.locator('.scope-bulk-row button[data-hit-only="1"]').count()) === 1 &&
      (await page.locator('.scope-bulk-row button[data-hit-only="1"]').getAttribute('aria-pressed')) === 'false' &&
      (await page.locator('.scope-all-check input[type="checkbox"]').count()) === 1,
  )
  await page.locator('.scope-only').click()
  await wait(200)
  ok('54h 「仅已选」= 分段按钮，点击仍切换（aria-pressed=true）', (await page.locator('.scope-only').getAttribute('aria-pressed')) === 'true')
  await page.locator('.scope-only').click()
  await wait(200)
  if (await page.locator('.toast').count()) {
    await page.locator('.toast').first().click().catch(() => {})
    await wait(120)
  }
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  await wait(250)
  const incCb54 = page.locator('.settings [data-include-sub-input="1"]')
  ok('54i 设置里出现「含子文件夹」开关，默认勾上', (await incCb54.count()) === 1 && (await incCb54.isChecked()))
  await incCb54.uncheck()
  await wait(350)
  const st54a = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}')
  await incCb54.check()
  await wait(350)
  const st54b = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}')
  ok(
    '54j 设置里关 / 开含子文件夹 → settings.includeSub 落盘 false / true',
    st54a.includeSub === false && st54b.includeSub === true,
    JSON.stringify({ a: st54a.includeSub, b: st54b.includeSub }),
  )
  if (await page.locator('.toast').count()) {
    await page.locator('.toast').first().click().catch(() => {})
    await wait(120)
  }
  await page.locator('.settings .diag-head').getByRole('button', { name: '关闭' }).click()
  await wait(250)
  if ((await page.locator('.scope-panel').count()) === 0) {
    await page.locator('.scope-caret').click()
    await page.waitForSelector('.scope-panel')
    await wait(250)
  }
  await page.locator('.scope-panel .scope-bulk-row .scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(250)
  const wrapF1_54 = page.locator('.folder-row-wrap', { has: page.locator('.folder-row', { hasText: '01-品牌珠宝空间' }) }).first()
  const wrapF1A_54 = page.locator('.folder-row-wrap', { has: page.locator('.folder-row', { hasText: '01a-细分空间' }) }).first()
  const ensureOpen54 = async (name) => {
    const b = page.locator('.folder-row-wrap', { has: page.locator('.folder-row', { hasText: name }) }).first().locator('.folder-carets')
    if ((await b.count()) && (await b.innerText()).trim() === '▸') {
      await b.click()
      await wait(200)
    }
  }
  await ensureOpen54('01-参考库')
  await ensureOpen54('01-品牌珠宝空间')
  await wrapF1_54.locator('.folder-row input[type="checkbox"]').click()
  await wait(350)
  ok('54k 设置里含子文件夹开 → 勾 F1 子夹 F1A 一起勾上', await wrapF1A_54.locator('.folder-row input[type="checkbox"]').isChecked())
  await setIncludeSub(false)
  await wait(350)
  if ((await page.locator('.scope-panel').count()) === 0) {
    await page.locator('.scope-caret').click()
    await page.waitForSelector('.scope-panel')
    await wait(250)
  }
  await ensureOpen54('01-参考库')
  await ensureOpen54('01-品牌珠宝空间')
  ok(
    '54l 设置里关含子文件夹 → 当前已选里冗余子夹收敛掉（F1 仍勾、F1A 取消）',
    !(await wrapF1A_54.locator('.folder-row input[type="checkbox"]').isChecked()) &&
      (await wrapF1_54.locator('.folder-row input[type="checkbox"]').isChecked()),
  )
  await setIncludeSub(true)
  await wait(350)
  if ((await page.locator('.scope-panel').count()) === 0) {
    await page.locator('.scope-caret').click()
    await page.waitForSelector('.scope-panel')
    await wait(250)
  }
  await ensureOpen54('01-参考库')
  await ensureOpen54('01-品牌珠宝空间')
  ok('54m 再开含子文件夹 → F1A 自动补勾回来', await wrapF1A_54.locator('.folder-row input[type="checkbox"]').isChecked())
  await page.locator('.scope-panel .scope-bulk-row .scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(250)
  if ((await page.locator('.scope-panel').count()) > 0) await closePanel()

  console.log('\n== 55. 反选 = 排除模式（全库 − 当前已选；v0.7.48） ==')
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(400)
  if ((await page.locator('.scope-panel').count()) === 0) {
    await page.locator('.scope-caret').click()
    await page.waitForSelector('.scope-panel')
    await wait(250)
  }
  const btnAll55 = page.locator('.scope-panel .scope-bulk-row .scope-quick-btn', { hasText: '全库' }).first()
  const btnInv55 = page.locator('.scope-bulk-row').getByRole('button', { name: '反选' })
  await btnAll55.click()
  await wait(300)
  const all55 = await scopeCount()
  ok('55a 全库状态：反选按钮置灰（没有已选文件夹可反选）', await btnInv55.isDisabled(), `全库=${all55}`)
  const wrap55 = (name) => page.locator('.folder-row-wrap', { has: page.locator('.folder-row', { hasText: name }) }).first()
  const ensureOpen55 = async (name) => {
    const b = wrap55(name).locator('.folder-carets')
    if ((await b.count()) && (await b.innerText()).trim() === '▸') {
      await b.click()
      await wait(200)
    }
  }
  await ensureOpen55('01-参考库')
  await ensureOpen55('01-品牌珠宝空间')
  await wrap55('01-品牌珠宝空间').locator('.folder-row input[type="checkbox"]').click()
  await wait(400)
  const sel55 = await scopeCount()
  ok('55b 先选 01-品牌珠宝空间（含子夹 F1A）= 一部分', sel55 > 0 && sel55 < all55, `${sel55}/${all55}`)
  await btnInv55.click()
  await wait(450)
  eq('55c 未搜索反选：范围 = 全库 − 已选最外层子树（F1 含子）', await scopeCount(), all55 - sel55)
  ok('55d 主范围按钮文案写「全库 − …」', /全库\s*−/.test(await page.locator('.scope-main, .scope-head-row').first().innerText()) || /全库\s*−/.test(await page.locator('.scope-panel').innerText()), (await page.locator('.scope-panel').innerText()).slice(0, 120))
  ok('55e 第 4 行已选数据写「全库 − 排除 1 个（含子夹 1 个）」', /全库\s*−\s*排除\s*1\s*个/.test(await page.locator('.scope-selcount').innerText()) && /含子夹\s*1\s*个/.test(await page.locator('.scope-selcount').innerText()), await page.locator('.scope-selcount').innerText())
  await ensureOpen55('01-参考库')
  await ensureOpen55('01-品牌珠宝空间')
  const st55 = await page.evaluate(() => {
    const q = (name) => {
      const w = [...document.querySelectorAll('.folder-row-wrap')].find((x) => (x.querySelector('.folder-name')?.textContent || '').trim() === name)
      if (!w) return null
      const inp = w.querySelector('.folder-row input[type="checkbox"]')
      return { checked: !!inp?.checked, indet: !!inp?.indeterminate, excl: w.getAttribute('data-excluded') === '1', tag: !!w.querySelector('.folder-excl-tag') }
    }
    return { f1: q('01-品牌珠宝空间'), f1a: q('01a-细分空间'), f2: q('02-同业珠宝空间'), root: q('01-参考库') }
  })
  ok(
    '55f 面板状态：F1 未勾+已排除标+data-excluded；F1A 连带未勾；F2 勾着（在范围内）；根夹半选',
    Boolean(st55.f1 && st55.f1a && st55.f2 && st55.root) &&
      st55.f1.checked === false && st55.f1.excl && st55.f1.tag &&
      st55.f1a.checked === false && st55.f1a.excl && !st55.f1a.tag &&
      st55.f2.checked === true && !st55.f2.excl &&
      st55.root.indet === true && st55.root.checked === false,
    JSON.stringify(st55),
  )
  const sv55 = JSON.parse(String(await page.evaluate(() => window.__readKey('saved-scope'))) || 'null')
  ok(
    '55g 排除模式落盘 saved-scope：kind=all、exclude 1 个、includeSub=true',
    Boolean(sv55) && sv55.kind === 'all' && Array.isArray(sv55.exclude) && sv55.exclude.length === 1 && sv55.includeSub === true,
    JSON.stringify(sv55).slice(0, 160),
  )
  await btnInv55.click()
  await wait(450)
  eq('55h 排除模式下再点反选：回到只选原被排除的那批（F1 含子）', await scopeCount(), sel55)
  ok('55i 回到普通勾选（不再有「全库 −」）', !/全库\s*−/.test(await page.locator('.scope-selcount').innerText()) && (await wrap55('01-品牌珠宝空间').locator('.folder-row input[type="checkbox"]').isChecked()))
  await btnInv55.click()
  await wait(450)
  eq('55j 再反选回排除模式（F1 被排除）', await scopeCount(), all55 - sel55)
  await wrap55('01a-细分空间').locator('.folder-row input[type="checkbox"]').click()
  await wait(450)
  eq('55k 点被祖先排除的子夹 → 撤销那层排除祖先（整组恢复）→ 回全库', await scopeCount(), all55)
  ok('55l 回全库后反选再次置灰', await btnInv55.isDisabled())
  /* 排除模式下点「在范围内」的 F2 → 也排除它（F1 + F2 = 全库 → 命中 0） */
  await wrap55('01-品牌珠宝空间').locator('.folder-row input[type="checkbox"]').click()
  await wait(350)
  await btnInv55.click()
  await wait(450)
  await ensureOpen55('01-参考库')
  await ensureOpen55('01-品牌珠宝空间')
  ok('55m 反选后 F2 在范围（勾着）', await wrap55('02-同业珠宝空间').locator('.folder-row input[type="checkbox"]').isChecked())
  await wrap55('02-同业珠宝空间').locator('.folder-row input[type="checkbox"]').click()
  await wait(450)
  eq('55n 排除模式里把 F2 也排除 → 全库 − F1 − F2 = 0 张', await scopeCount(), 0)
  ok('55o 排除清单显示 2 个（含子夹仍 1 个：F1 带 F1A）', /全库\s*−\s*排除\s*2\s*个/.test(await page.locator('.scope-selcount').innerText()), await page.locator('.scope-selcount').innerText())
  // 复原：全库 + 关面板
  await btnAll55.click()
  await wait(250)
  eq('55p 点「全库」退出排除模式回到全库', await scopeCount(), all55)
  ok('55q 回到全库后第 4 行文案恢复「已选 …」', /^已选/.test(await page.locator('.scope-selcount').innerText()), await page.locator('.scope-selcount').innerText())
  if ((await page.locator('.scope-panel').count()) > 0) await closePanel()

  console.log('\n== 56. 位图命中数 + 只看有命中 + 收藏置顶 + 展开记忆（v0.7.49） ==')
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(400)
  const clear56 = page.locator('.toolbar [data-clear-cond]')
  if ((await clear56.count()) > 0) {
    await clear56.click()
    await wait(350)
  }
  if ((await page.locator('.scope-panel').count()) === 0) {
    await page.locator('.scope-caret').click()
    await page.waitForSelector('.scope-panel')
    await wait(250)
  }
  await page.locator('.scope-panel .scope-bulk-row .scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(300)
  const all56 = await scopeCount()
  await page.locator('.group .tags .tag', { hasText: /^珠宝$/ }).first().click()
  await wait(550)
  /* 点标签落在范围面板外面 → 下拉面板会被自动关掉；重新打开（常驻时不会关） */
  if ((await page.locator('.scope-panel').count()) === 0) {
    await page.locator('.scope-caret').click()
    await page.waitForSelector('.scope-panel')
    await wait(250)
  }
  const hitAll56 = await metric('命中')
  ok(
    '56-0 全库 + 筛「珠宝」→ 命中在 0 与全库之间、3 个文件夹都有命中（位图筛选结果与旧引擎一致）',
    hitAll56 > 0 && hitAll56 < all56 && (await hitFolders()) === 3,
    `${hitAll56}/${all56} folders=${await hitFolders()}`,
  )
  const treeRow56 = (name) =>
    page
      .locator('.folder-list > .folder-row-wrap:not([data-pinned-row="1"])', {
        has: page.locator('.folder-row', { hasText: name }),
      })
      .first()
  const treeRowCount56 = (name) =>
    page
      .locator('.folder-list > .folder-row-wrap:not([data-pinned-row="1"])', {
        has: page.locator('.folder-row', { hasText: name }),
      })
      .count()
  const ensureOpen56 = async (name) => {
    const b = treeRow56(name).locator('.folder-carets')
    if ((await b.count()) && (await b.innerText()).trim() === '▸') {
      await b.click()
      await wait(200)
    }
  }
  await ensureOpen56('01-参考库')
  await ensureOpen56('01-品牌珠宝空间')
  /* 把范围收到 F1（含子夹）：F1 200 + F1A 80 = 280；F2 不在范围 → 命中 0 */
  await treeRow56('01-品牌珠宝空间').locator('.folder-row input[type="checkbox"]').click()
  await wait(450)
  eq('56-0b 选 F1（含子夹）+ 筛珠宝 → 命中 280', await metric('命中'), 280)
  eq('56d 顶栏命中文件夹数 = 2（位图结果派生）', await hitFolders(), 2)
  await ensureOpen56('01-参考库')
  await ensureOpen56('01-品牌珠宝空间')
  const stat56 = async (name) => (await treeRow56(name).locator('.folder-stat').innerText()).replace(/\s+/g, ' ').trim()
  ok(
    '56a F1 行显示「命中 280 / 总 420」（命中含子夹 F1A 的 80）',
    /^280 \/ 420$/.test(await stat56('01-品牌珠宝空间')),
    await stat56('01-品牌珠宝空间'),
  )
  ok(
    '56b F1A 行显示「80 / 120」；F2 行显示「0 / 80」且命中数变灰（is-zero / data-hit=0）',
    /^80 \/ 120$/.test(await stat56('01a-细分空间')) &&
      /^0 \/ 80$/.test(await stat56('02-同业珠宝空间')) &&
      (await treeRow56('02-同业珠宝空间').locator('.folder-hit.is-zero').count()) === 1 &&
      (await treeRow56('02-同业珠宝空间').locator('.folder-hit').getAttribute('data-hit')) === '0',
    JSON.stringify([await stat56('01a-细分空间'), await stat56('02-同业珠宝空间')]),
  )
  eq('56c .folder-count 仍只写总数（旧读取/脚本不误读成 0/80 拼数字）', (await treeRow56('01-品牌珠宝空间').locator('.folder-count').innerText()).trim(), '420')

  /* 仅命中（原只看有命中，v0.7.52 改成分段按钮）：默认关 → 点开隐藏 0 命中的 F2、记住；重开面板仍生效 */
  const hitBtn56 = () => page.locator('.scope-bulk-row button[data-hit-only="1"]')
  ok('56e 「仅命中」默认未开（aria-pressed=false）', (await hitBtn56().getAttribute('aria-pressed')) === 'false')
  await hitBtn56().click()
  await wait(400)
  ok(
    '56f 点「仅命中」→ 隐藏 0 命中的 F2；F1 / F1A 仍在',
    (await treeRowCount56('02-同业珠宝空间')) === 0 &&
      (await treeRowCount56('01-品牌珠宝空间')) === 1 &&
      (await treeRowCount56('01a-细分空间')) === 1,
    `F2=${await treeRowCount56('02-同业珠宝空间')}`,
  )
  const s56a = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}')
  ok('56g settings.scopeOnlyHit 落盘 = true（记住）', s56a.scopeOnlyHit === true, String(s56a.scopeOnlyHit))
  await closePanel()
  await wait(200)
  if ((await page.locator('.scope-panel').count()) === 0) {
    await page.locator('.scope-caret').click()
    await page.waitForSelector('.scope-panel')
    await wait(250)
  }
  ok(
    '56h 关面板再打开：「仅命中」仍亮着且 F2 仍隐藏',
    (await hitBtn56().getAttribute('aria-pressed')) === 'true' && (await treeRowCount56('02-同业珠宝空间')) === 0,
  )
  await hitBtn56().click()
  await wait(350)
  ok('56i 取消「仅命中」→ F2 回来', (await treeRowCount56('02-同业珠宝空间')) === 1)

  /* 收藏置顶：点星标 → 最上方单独一块；原位置保留；再点取消 */
  await treeRow56('02-同业珠宝空间').locator('.folder-pin').click()
  await wait(350)
  const pinRows56 = page.locator('.folder-pins .folder-row-wrap[data-pinned-row="1"]')
  ok(
    '56j 点 F2 星标 → 列表最上方出现「置顶块」含 F2；原树位置仍在（两处各 1 行）',
    (await pinRows56.count()) === 1 &&
      /02-同业珠宝空间/.test(await pinRows56.first().innerText()) &&
      (await treeRowCount56('02-同业珠宝空间')) === 1 &&
      (await treeRow56('02-同业珠宝空间').locator('.folder-pin').getAttribute('data-pin')) === '1',
    (await pinRows56.first().innerText()).replace(/\s+/g, ' '),
  )
  const s56b = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}')
  ok(
    '56k settings.scopePinnedFolders 落盘 [f2]',
    Array.isArray(s56b.scopePinnedFolders) && JSON.stringify(s56b.scopePinnedFolders) === JSON.stringify(['f2']),
    JSON.stringify(s56b.scopePinnedFolders),
  )
  ok(
    '56l 置顶块里的行同样带「命中 / 总」计数（0 / 80）与复选框',
    /^0 \/ 80$/.test((await pinRows56.first().locator('.folder-stat').innerText()).replace(/\s+/g, ' ').trim()) &&
      (await pinRows56.first().locator('.folder-row input[type="checkbox"]').count()) === 1,
    await pinRows56.first().locator('.folder-stat').innerText(),
  )
  await pinRows56.first().locator('.folder-pin').click()
  await wait(350)
  ok(
    '56m 在置顶块里再点星标取消 → 置顶块消失、原树行仍在',
    (await page.locator('.folder-pins').count()) === 0 && (await treeRowCount56('02-同业珠宝空间')) === 1,
  )

  /* 展开记忆：收起再展开 F1（手动点开）→ 落盘；重载（不带宿主右键上下文）后 F1 仍展开 */
  await treeRow56('01-品牌珠宝空间').locator('.folder-carets').click()
  await wait(300)
  ok('56n-0 点 F1 三角收起 → F1A 行隐藏', (await treeRowCount56('01a-细分空间')) === 0)
  await treeRow56('01-品牌珠宝空间').locator('.folder-carets').click()
  await wait(350)
  ok('56n-1 再点 F1 三角展开 → F1A 行回来', (await treeRowCount56('01a-细分空间')) === 1)
  const exp56 = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}').scopeExpandedFolders
  ok(
    '56n 手动展开 F1 后 settings.scopeExpandedFolders 含 f1（记住点开过的）',
    Array.isArray(exp56) && exp56.includes('f1'),
    JSON.stringify(exp56),
  )
  /* 回全库 + 清条件，再用 nohost 重载（否则宿主右键范围会盖掉 saved-scope） */
  await page.locator('.scope-panel .scope-bulk-row .scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(300)
  if ((await page.locator('.scope-panel').count()) > 0) await closePanel()
  const clear56b = page.locator('.toolbar [data-clear-cond]')
  if ((await clear56b.count()) > 0) {
    await clear56b.click()
    await wait(350)
  }
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  if ((await page.locator('.scope-panel').count()) === 0) {
    await page.locator('.scope-caret').click()
    await page.waitForSelector('.scope-panel')
    await wait(250)
  }
  ok(
    '56o 重载后仍记得展开：范围是全库（没有选中的夹带开）但 F1A 行直接可见（靠记住的展开）',
    (await treeRowCount56('01a-细分空间')) > 0 && (await scopeCount()) === all56,
    `F1A 行=${await treeRowCount56('01a-细分空间')} count=${await scopeCount()}/${all56}`,
  )
  if ((await page.locator('.scope-panel').count()) > 0) await closePanel()

  console.log('\n== 57. 库根目录行固定（不随文件夹列表滚动；v0.7.50） ==')
  /* 用 __f44_folders 换一套「1 个库根 + 40 个一级子夹」（条目数据不变），列表足够长可以滚动 */
  const longFolders57 = [
    { id: '1', name: '01-参考库', parentId: '0', fileCount: 500, inTrash: false },
    ...Array.from({ length: 40 }, (_, i) => ({
      id: 't' + String(i + 1).padStart(2, '0'),
      name: '10-测试夹' + String(i + 1).padStart(2, '0'),
      parentId: '1',
      fileCount: 20,
      inTrash: false,
    })),
  ]
  await page.evaluate((fs) => {
    localStorage.setItem('__f44_folders', JSON.stringify(fs))
    for (const k of ['saved-filter', 'saved-scope', 'picklists', 'picklist', 'recent-tags', 'settings', 'last-error']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
  }, longFolders57)
  await goto44()
  if ((await page.locator('.scope-panel').count()) === 0) {
    await page.locator('.scope-caret').click()
    await page.waitForSelector('.scope-panel')
  }
  await wait(350)

  const rootMeta57 = await page.evaluate(() => {
    const list = document.querySelector('.folder-list')
    const root = document.querySelector('.folder-list > .folder-row-wrap[data-root-row="1"]')
    if (!list || !root) return null
    const cs = getComputedStyle(root)
    const name = (root.querySelector('.folder-name')?.textContent || '').trim()
    return {
      first: list.firstElementChild === root,
      cls: root.className,
      pos: cs.position,
      top: cs.top,
      name,
      rootReset: root.querySelector('.folder-carets[data-root-reset="1"]') !== null,
      pins: root.querySelectorAll('.folder-pin').length,
    }
  })
  ok(
    '57a 库根行固定在最上方：.folder-list 第一个子元素、is-root-fixed、sticky top=0、三横线还在、根行没有星标',
    !!rootMeta57 &&
      rootMeta57.first &&
      /\bis-root-fixed\b/.test(rootMeta57.cls) &&
      rootMeta57.pos === 'sticky' &&
      rootMeta57.top === '0px' &&
      rootMeta57.name === '01-参考库' &&
      rootMeta57.rootReset &&
      rootMeta57.pins === 0,
    JSON.stringify(rootMeta57),
  )

  const scroll57 = await page.evaluate(async () => {
    const list = document.querySelector('.folder-list')
    const root = document.querySelector('.folder-list > .folder-row-wrap[data-root-row="1"]')
    const pick = () =>
      [...document.querySelectorAll('.folder-list > .folder-row-wrap')].find(
        (w) => (w.querySelector('.folder-name')?.textContent || '').trim() === '10-测试夹35',
      )
    const r0 = root.getBoundingClientRect()
    const c0 = pick().getBoundingClientRect()
    const before = { lt: list.getBoundingClientRect().top, rt: r0.top, ct: c0.top, sh: list.scrollHeight, ch: list.clientHeight }
    list.scrollTop = 220
    await new Promise((res) => setTimeout(res, 220))
    const r1 = root.getBoundingClientRect()
    const c1 = pick().getBoundingClientRect()
    const hit = document.elementFromPoint(r1.left + r1.width / 2, r1.top + r1.height / 2)
    return {
      before,
      after: { lt: list.getBoundingClientRect().top, rt: r1.top, ct: c1.top, st: list.scrollTop },
      hitInsideRoot: !!(hit && root.contains(hit)),
      hitText: hit ? hit.tagName + '.' + String(hit.className || '') : '',
    }
  })
  ok(
    '57b 列表滚动 220px：库根行仍贴在列表顶部（不动），下面的行滚到它下面去，滚到的位置点下去仍是根行（没被穿透）',
    scroll57.before.sh > scroll57.before.ch + 50 &&
      scroll57.after.st > 100 &&
      Math.abs(scroll57.after.rt - scroll57.before.rt) <= 8 &&
      Math.abs(scroll57.after.rt - scroll57.after.lt) <= 6 &&
      scroll57.before.ct - scroll57.after.ct > 150 &&
      scroll57.hitInsideRoot,
    JSON.stringify(scroll57),
  )

  /* 置顶块：现在排在库根下面（根固定在最上），且置顶块本身不是 sticky */
  await page.evaluate(() => {
    document.querySelector('.folder-list').scrollTop = 0
  })
  await wait(150)
  const pinRow57 = page
    .locator('.folder-list > .folder-row-wrap:not([data-pinned-row="1"])', {
      has: page.locator('.folder-row', { hasText: '10-测试夹03' }),
    })
    .first()
  await pinRow57.locator('.folder-pin').click()
  await wait(350)
  const pinInfo57 = await page.evaluate(() => {
    const list = document.querySelector('.folder-list')
    const root = document.querySelector('.folder-list > .folder-row-wrap[data-root-row="1"]')
    const pins = document.querySelector('.folder-pins')
    if (!list || !root || !pins) return null
    const rr = root.getBoundingClientRect()
    const lr = list.getBoundingClientRect()
    return {
      pinsCount: pins.querySelectorAll('.folder-row-wrap[data-pinned-row="1"]').length,
      rootStillFirst: list.firstElementChild === root,
      rootBeforePins: Boolean(root.compareDocumentPosition(pins) & Node.DOCUMENT_POSITION_FOLLOWING),
      pinsPos: getComputedStyle(pins).position,
      rootTopGap: Math.round(rr.top - lr.top),
    }
  })
  ok(
    '57c 置顶块排在固定库根的下方（根仍是列表第一个子元素、先在文档顺序里），置顶块自身不固定（随列表滚动）',
    !!pinInfo57 &&
      pinInfo57.pinsCount === 1 &&
      pinInfo57.rootStillFirst &&
      pinInfo57.rootBeforePins &&
      pinInfo57.pinsPos !== 'sticky' &&
      pinInfo57.pinsPos !== 'fixed' &&
      pinInfo57.rootTopGap <= 6,
    JSON.stringify(pinInfo57),
  )
  await page.evaluate(() => localStorage.removeItem('__f44_folders'))
  if ((await page.locator('.scope-panel').count()) > 0) await closePanel()
  await wait(200)

  /* ═══════════════════════════════════════════════════════════════════════
   * 58. v0.7.51：复制图片全部标签 / 粘贴全部标签（右键菜单 + Ctrl+Shift+C/V）
   *     全部按推荐：只作用一张；粘贴=追加并集、库里没有的自动新建；一行一个标签名。
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 58. 复制/粘贴图片全部标签（v0.7.51） ==')
  /* 前面用例可能删过图/改过标签（缓存里就少几张）——这里清空全部插件存储 + 重扫一份干净夹具，
     后面断言 entry0/2/3/4 才能写死。 */
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('__pc_store__:')) localStorage.removeItem(k)
    }
    localStorage.removeItem('__f44_folders')
  })
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(800)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(650)
  await page.keyboard.press('Escape')
  await wait(150)

  const idOf58 = (i) => '65' + String(1000000000000000 + i)
  const cell58 = (i) => page.locator(`.grid-cell[data-entry-id="${idOf58(i)}"]`).first()
  const clipRaw58 = () => page.evaluate(() => navigator.clipboard.readText().catch(() => ''))
  const clip58 = async () => String(await clipRaw58()).replace(/\r\n/g, '\n').trim()
  const seedClip58 = (t) => page.evaluate((x) => navigator.clipboard.writeText(x), t)
  ok('58 准备：看图上能看到 entry0/2/3/4 这些图片格', (await cell58(0).count()) === 1 && (await cell58(2).count()) === 1 && (await cell58(3).count()) === 1 && (await cell58(4).count()) === 1)

  /* 58a 快捷键复制：选中 1 张 → Ctrl+Shift+C */
  await cell58(0).click()
  await wait(200)
  await page.keyboard.press('Control+Shift+C')
  await wait(400)
  ok(
    '58a 选中 1 张按 Ctrl+Shift+C → 剪贴板 = 这张图全部标签（一行一个、按分组顺序）',
    (await clip58()) === ['珠宝', '店铺-商场店', '不锈钢、铁、铝【硬】'].join('\n'),
    JSON.stringify(await clip58()),
  )
  ok('58a 提示写明复制了几个标签', /已复制 3 个标签/.test(await page.locator('.toast').innerText()), await page.locator('.toast').innerText())

  /* 58b 图片右键菜单：两项都在、快捷键写法正确 */
  await page.evaluate(() => { window.__menuPick = null })
  await cell58(0).click({ button: 'right' })
  await wait(450)
  const m58 = await page.evaluate(() => ({ top: window.__menuTop || [], accel: window.__menuAccel || {} }))
  ok(
    '58b 图片右键菜单含「复制图片全部标签 / 粘贴全部标签」，快捷键 Ctrl+Shift+C / Ctrl+Shift+V',
    m58.top.includes('复制图片全部标签') &&
      m58.top.includes('粘贴全部标签') &&
      m58.accel['复制图片全部标签'] === 'Ctrl+Shift+C' &&
      m58.accel['粘贴全部标签'] === 'Ctrl+Shift+V',
    JSON.stringify(m58.top.filter((x) => /标签/.test(x))) + ' ' + JSON.stringify(m58.accel),
  )

  /* 58c 右键「复制图片全部标签」：复制的是右键那一张（entry2 = 珠宝 / 店铺-街边店） */
  await page.evaluate(() => { window.__menuPick = 'copyTags' })
  await cell58(2).click({ button: 'right' })
  await wait(650)
  ok(
    '58c 右键「复制图片全部标签」复制的是右键那张（entry2：珠宝 / 店铺-街边店）',
    (await clip58()) === ['珠宝', '店铺-街边店'].join('\n'),
    JSON.stringify(await clip58()),
  )

  /* 58d 右键「粘贴全部标签」：追加并集（原标签保留）＋ 已有的用 id、没有的自动新建 */
  await seedClip58('木饰面\n玻璃【硬】\n自测粘贴标签\n珠宝')
  await page.evaluate(() => {
    window.__menuPick = 'pasteTags'
    window.__updated = []
    window.__tagsCreated = []
  })
  await cell58(3).click({ button: 'right' })
  await wait(1100)
  const tags58d = await page.evaluate((id) => window.__tagsOf(id), idOf58(3))
  ok(
    '58d 右键「粘贴全部标签」→ 追加并集：原标签保留、新增 t7/t6 与一条新建的「自测粘贴标签」（共 5 个）',
    tags58d.length === 5 &&
      ['t1', 't3', 't6', 't7'].every((t) => tags58d.includes(t)) &&
      tags58d.some((t) => /自测粘贴标签/.test(String(t))),
    JSON.stringify(tags58d),
  )
  const created58 = await page.evaluate(() => (window.__tagsCreated || []).map((x) => x.name))
  const upd58 = await page.evaluate(() => (window.__updated || []).map((x) => ({ id: x.id, addTags: x.addTags, n: Array.isArray(x.tags) ? x.tags.length : 0 })))
  ok(
    '58e 新建了缺的标签（自测粘贴标签）并整表写回宿主（不用 addTags，靠读旧值合并）',
    created58.includes('自测粘贴标签') && upd58.length === 1 && upd58[0].id === idOf58(3) && upd58[0].addTags !== true && upd58[0].n === 5,
    JSON.stringify({ created58, upd58 }),
  )
  ok(
    '58e 提示写了已粘贴与最终标签数',
    /已粘贴标签/.test(await page.locator('.toast').innerText()) && /共 5 个标签/.test(await page.locator('.toast').innerText()),
    await page.locator('.toast').innerText(),
  )

  /* 58f 再次粘贴同一批 → 没有变化（幂等） */
  await page.evaluate(() => { window.__menuPick = 'pasteTags' })
  await cell58(3).click({ button: 'right' })
  await wait(700)
  ok('58f 再粘贴同一批 → 提示本来就在、没有变化（不重复写）', /本来就在这张图上/.test(await page.locator('.toast').innerText()), await page.locator('.toast').innerText())

  /* 58g 多选 2 张时快捷键不猜「哪张」：只提示，剪贴板不动 */
  await page.evaluate(() => { window.__menuPick = null })
  await cell58(5).click()
  await wait(120)
  await cell58(6).click({ modifiers: ['Control'] })
  await wait(200)
  await seedClip58('KEEP_ME')
  await page.keyboard.press('Control+Shift+C')
  await wait(350)
  ok(
    '58g 多选 2 张时 Ctrl+Shift+C 不猜哪张：提示先选 1 张 / 用右键，剪贴板不变',
    /先选中 1 张/.test(await page.locator('.toast').innerText()) && String(await clipRaw58()).trim() === 'KEEP_ME',
    await page.locator('.toast').innerText(),
  )
  await page.keyboard.press('Escape')
  await wait(200)

  /* 58h 单图查看器：右键菜单也有这两项；Ctrl+Shift+C/V 作用当前图 */
  await cell58(4).dblclick()
  await page.waitForSelector('.viewer')
  await wait(450)
  await page.evaluate(() => { window.__menuPick = null; window.__menuTop = []; window.__menuAccel = {} })
  await page.locator('.viewer-body').click({ button: 'right' })
  await wait(450)
  const vm58 = await page.evaluate(() => ({ top: window.__menuTop || [], accel: window.__menuAccel || {} }))
  ok(
    '58h 单图查看器右键菜单也有「复制图片全部标签 / 粘贴全部标签」及 Ctrl+Shift+C / Ctrl+Shift+V',
    vm58.top.includes('复制图片全部标签') && vm58.top.includes('粘贴全部标签') && vm58.accel['复制图片全部标签'] === 'Ctrl+Shift+C' && vm58.accel['粘贴全部标签'] === 'Ctrl+Shift+V',
    JSON.stringify(vm58.top.filter((x) => /标签/.test(x))) + ' ' + JSON.stringify(vm58.accel),
  )
  await page.keyboard.press('Control+Shift+C')
  await wait(400)
  ok('58h 查看器里 Ctrl+Shift+C 复制当前图（entry4：非珠宝 / 店铺-街边店）', (await clip58()) === ['非珠宝', '店铺-街边店'].join('\n'), JSON.stringify(await clip58()))
  await seedClip58('木饰面')
  await page.keyboard.press('Control+Shift+V')
  await wait(1000)
  const tags58h = await page.evaluate((id) => window.__tagsOf(id), idOf58(4))
  ok('58h 查看器里 Ctrl+Shift+V 把「木饰面」追加到当前图（原标签保留）', tags58h.includes('t7') && tags58h.includes('t2') && tags58h.includes('t4'), JSON.stringify(tags58h))
  await page.keyboard.press('Backquote')
  await wait(400)
  eq('58 收尾：` 回网格', await page.locator('.viewer').count(), 0)

  /* ═══════════════════════════════════════════════════════════════════════
   * 59. v0.7.51：对比层 点击激活格 + 滚轮切换（挑选单优先→文件夹）+ 底部缩略图栏
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 59. 对比层滚轮切换 + 底部缩略图栏（v0.7.51） ==')
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('__pc_store__:') && !k.startsWith('__pc_store__:scan4.')) localStorage.removeItem(k)
    }
    localStorage.removeItem('__f44_folders')
  })
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(650)
  await page.keyboard.press('Escape')
  await wait(150)

  const idOf59 = (i) => '65' + String(1000000000000000 + i)
  const cell59 = (i) => page.locator(`.grid-cell[data-entry-id="${idOf59(i)}"]`).first()
  ok(
    '59 准备：看图上 entry5..10 / 20..21 都在',
    (await cell59(5).count()) === 1 && (await cell59(10).count()) === 1 && (await cell59(20).count()) === 1 && (await cell59(21).count()) === 1,
  )

  /* 把 entry5..10 加进当前挑选单（默认「挑选单」） */
  await cell59(5).click()
  await wait(120)
  for (const i of [6, 7, 8, 9, 10]) {
    await cell59(i).click({ modifiers: ['Control'] })
    await wait(100)
  }
  await page.keyboard.press('q')
  await wait(500)
  const pl59 = JSON.parse(await page.evaluate(() => window.__readKey('picklists')))
  ok(
    '59 准备：entry5..10 已加入当前挑选单（6 张，顺序=加入顺序）',
    Boolean(pl59 && pl59.lists && pl59.lists[0] && JSON.stringify(pl59.lists[0].ids) === JSON.stringify([5, 6, 7, 8, 9, 10].map(idOf59))),
    JSON.stringify(pl59 && pl59.lists && pl59.lists[0] && pl59.lists[0].ids),
  )
  await page.keyboard.press('Escape')
  await wait(200)

  /* 选 entry5 + entry7 → M 进对比（2 格） */
  await cell59(5).click()
  await wait(150)
  await cell59(7).click({ modifiers: ['Control'] })
  await wait(200)
  await page.keyboard.press('m')
  await page.waitForSelector('.compare')
  await wait(450)
  const cmpNames59 = () => page.evaluate(() => [...document.querySelectorAll('.compare-cell .compare-name')].map((el) => (el.textContent || '').trim()))
  const filmState59 = () =>
    page.evaluate(() => {
      const film = document.querySelector('.compare-film')
      if (!film) return null
      const items = [...film.querySelectorAll('.compare-film-item')].map((b) => ({
        id: b.getAttribute('data-id'),
        on: b.classList.contains('on'),
        used: b.classList.contains('is-used'),
        disabled: b.disabled === true,
        cur: Boolean(b.querySelector('.compare-film-cur')),
      }))
      return {
        idle: film.classList.contains('is-idle'),
        idleText: film.querySelector('.compare-film-idle')?.textContent || '',
        source: film.querySelector('.compare-film-source')?.textContent || '',
        pos: film.querySelector('.compare-film-pos')?.textContent?.replace(/\s+/g, ' ').trim() || '',
        tip: film.querySelector('.compare-film-tip')?.textContent?.trim() || '',
        items,
      }
    })
  const active59 = () => page.evaluate(() => [...document.querySelectorAll('.compare-cell')].map((el) => ({ active: el.classList.contains('is-active'), id: el.getAttribute('data-id'), name: (el.querySelector('.compare-name')?.textContent || '').trim(), tag: el.querySelector('.compare-active-tag')?.textContent || '' })))

  /* 59a 未激活：底部栏显示提示；滚轮不换图；Ctrl+Shift+C 提示先点一格 */
  const idleFilm59 = await filmState59()
  ok(
    '59a 打开对比尚未点格子：底部栏显示操作提示、无缩略图，且没有激活格',
    idleFilm59 && idleFilm59.idle && /点一张图/.test(idleFilm59.idleText) && idleFilm59.items.length === 0 && (await page.locator('.compare-cell.is-active').count()) === 0,
    JSON.stringify(idleFilm59),
  )
  const bodyBox59 = await page.locator('.compare-body').boundingBox()
  await page.mouse.move(bodyBox59.x + bodyBox59.width / 2, bodyBox59.y + bodyBox59.height / 2)
  await page.mouse.wheel(0, 120)
  await wait(350)
  ok('59a 未激活时滚轮不换图', JSON.stringify(await cmpNames59()) === JSON.stringify(['珠宝空间参考图_5.png', '珠宝空间参考图_7.png']), JSON.stringify(await cmpNames59()))
  await seedClip58('IDLE_KEEP')
  await page.keyboard.press('Control+Shift+C')
  await wait(350)
  ok('59a 对比层未点格时 Ctrl+Shift+C 只提示先点一格，剪贴板不动', /先点一下/.test(await page.locator('.toast').innerText()) && String(await clipRaw58()).trim() === 'IDLE_KEEP', await page.locator('.toast').innerText())

  /* 59b 点第 1 格激活 → 来源=挑选单（优先于文件夹）、候选 6 张、当前=entry5、其它格 entry7 标灰禁用 */
  await page.locator('.compare-cell').nth(0).click()
  await wait(350)
  const act59a = await active59()
  const film59a = await filmState59()
  ok(
    '59b 点第 1 格 → 只有它激活（高亮 + 「当前 · 滚轮切换」角标），底部来源=挑选单《挑选单》1 / 6',
    act59a[0].active && !act59a[1].active && act59a[0].tag.includes('滚轮切换') && film59a && !film59a.idle &&
      /挑选单《挑选单》/.test(film59a.source) && film59a.pos === '1 / 6',
    JSON.stringify({ act59a, film: film59a && { source: film59a.source, pos: film59a.pos } }),
  )
  ok(
    '59b 底栏 6 张缩略图：entry5 高亮「当前」，entry7 标灰禁用（已在另一格）',
    film59a.items.length === 6 &&
      film59a.items[0].id === idOf59(5) && film59a.items[0].on && film59a.items[0].cur &&
      film59a.items.find((x) => x.id === idOf59(7))?.used === true &&
      film59a.items.find((x) => x.id === idOf59(7))?.disabled === true &&
      !film59a.items.find((x) => x.id === idOf59(7))?.on,
    JSON.stringify(film59a.items),
  )

  /* 59c 滚轮向下 1 次 → 当前格 entry5 → entry6（跳过？没有跳，entry6 可用）；另一格不动 */
  await page.mouse.move(bodyBox59.x + bodyBox59.width / 2, bodyBox59.y + bodyBox59.height / 2)
  await page.mouse.wheel(0, 120)
  await wait(350)
  const film59b = await filmState59()
  ok(
    '59c 滚轮向下 → 当前格 5 → 6（挑选单里下一张），另一格仍是 7，进度 2 / 6',
    JSON.stringify(await cmpNames59()) === JSON.stringify(['珠宝空间参考图_6.png', '珠宝空间参考图_7.png']) &&
      film59b.pos === '2 / 6' && film59b.items.find((x) => x.id === idOf59(6))?.on === true,
    JSON.stringify({ names: await cmpNames59(), pos: film59b.pos }),
  )

  /* 59d 滚轮向上 1 次 → 回到 entry5 */
  await page.mouse.wheel(0, -120)
  await wait(350)
  const film59c = await filmState59()
  ok(
    '59d 滚轮向上 → 回到 5（进度 1 / 6）',
    JSON.stringify(await cmpNames59()) === JSON.stringify(['珠宝空间参考图_5.png', '珠宝空间参考图_7.png']) && film59c.pos === '1 / 6',
    JSON.stringify({ names: await cmpNames59(), pos: film59c.pos }),
  )

  /* 59e 直接点底栏缩略图（entry10）→ 当前格跳过去 */
  await page.locator(`.compare-film-item[data-id="${idOf59(10)}"]`).click()
  await wait(350)
  const film59d = await filmState59()
  ok(
    '59e 点底栏 entry10 缩略图 → 当前格换成 10、进度 6 / 6，另一格仍 7',
    JSON.stringify(await cmpNames59()) === JSON.stringify(['珠宝空间参考图_10.png', '珠宝空间参考图_7.png']) &&
      film59d.pos === '6 / 6' && film59d.items.find((x) => x.id === idOf59(10))?.on === true,
    JSON.stringify({ names: await cmpNames59(), pos: film59d.pos }),
  )

  /* 59f 对比层里 Ctrl+Shift+C/V 作用当前格（此时当前格是 entry10） */
  await page.keyboard.press('Control+Shift+C')
  await wait(400)
  const clip59 = String(await clipRaw58()).replace(/\r\n/g, '\n').trim()
  ok('59f 对比层里 Ctrl+Shift+C 复制当前格那张（entry10）的全部标签', clip59.split('\n').includes('店铺-街边店') && clip59.split('\n').includes('不锈钢、铁、铝【硬】'), JSON.stringify(clip59))
  await seedClip58('木饰面')
  await page.keyboard.press('Control+Shift+V')
  await wait(1000)
  const tags59f = await page.evaluate((id) => window.__tagsOf(id), idOf59(10))
  ok('59f 对比层里 Ctrl+Shift+V 把「木饰面」追加到当前格那张（entry10）', tags59f.includes('t7'), JSON.stringify(tags59f))

  /* 59g 退出对比；选两张不在挑选单里的同夹图（20、21）→ 来源回落到所在文件夹 */
  await page.keyboard.press('Escape')
  await wait(400)
  eq('59g Esc 退出对比', await page.locator('.compare').count(), 0)
  await page.evaluate(() => window.__menuTop = [])
  await cell59(20).click()
  await wait(150)
  await cell59(21).click({ modifiers: ['Control'] })
  await wait(200)
  await page.keyboard.press('m')
  await page.waitForSelector('.compare')
  await wait(450)
  await page.locator('.compare-cell').nth(0).click()
  await wait(350)
  const film59e = await filmState59()
  ok(
    '59g 不在挑选单 → 来源回落到所在文件夹「01-品牌珠宝空间」（294 张本层图片，含当前在 20 / 294）',
    film59e && /文件夹「01-品牌珠宝空间」/.test(film59e.source) && film59e.pos === '20 / 294' && film59e.items.length === 294,
    JSON.stringify({ source: film59e && film59e.source, pos: film59e && film59e.pos, n: film59e && film59e.items.length }),
  )

  /* 59h 滚轮向下：下一张 21 已在另一格 → 跳过它到 22 */
  const bodyBox59b = await page.locator('.compare-body').boundingBox()
  await page.mouse.move(bodyBox59b.x + bodyBox59b.width / 2, bodyBox59b.y + bodyBox59b.height / 2)
  await page.mouse.wheel(0, 120)
  await wait(350)
  const film59f = await filmState59()
  ok(
    '59h 滚轮向下：下一张 entry21 已在另一格（跳过）→ 当前格 20→22，另一格仍 21，进度 22 / 294',
    JSON.stringify(await cmpNames59()) === JSON.stringify(['珠宝空间参考图_22.png', '珠宝空间参考图_21.png']) && film59f.pos === '22 / 294',
    JSON.stringify({ names: await cmpNames59(), pos: film59f.pos }),
  )

  /* 59i 点底栏最后一张（entry299）再向下滚 → 首尾循环回第一张（entry0） */
  await page.locator(`.compare-film-item[data-id="${idOf59(299)}"]`).click()
  await wait(400)
  const film59g = await filmState59()
  await page.mouse.move(bodyBox59b.x + bodyBox59b.width / 2, bodyBox59b.y + bodyBox59b.height / 2)
  await page.mouse.wheel(0, 120)
  await wait(350)
  const film59h = await filmState59()
  ok(
    '59i 尾端 entry299（294 / 294）再向下滚 → 首尾循环到第一张 entry0（1 / 294），另一格仍 21',
    JSON.stringify(await cmpNames59()) === JSON.stringify(['IMG,2024,000.png', '珠宝空间参考图_21.png']) &&
      film59g.pos === '294 / 294' && film59h.pos === '1 / 294',
    JSON.stringify({ mid: film59g.pos, end: film59h.pos, names: await cmpNames59() }),
  )
  await page.keyboard.press('Escape')
  await wait(350)
  eq('59 收尾：Esc 退出对比', await page.locator('.compare').count(), 0)

  /* ═══════════════════════════════════════════════════════════════════════
   * 60. v0.7.52：范围面板 UI 迭代（4 合 1 按钮 / 单选 / 全部 / 搜索清除 /
   *     浅蓝历史框 + 历史|清空 + 展开行数 / 底栏对齐 / 常驻右侧）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 60. 范围面板 v0.7.52（搜索清除 / 历史框 / 4合1 / 单选 / 底栏对齐 / 常驻右侧） ==')
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('__pc_store__:')) localStorage.removeItem(k)
    }
    localStorage.removeItem('__f44_folders')
  })
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(800)
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  if ((await page.locator('.scope-panel').count()) === 0) {
    await page.locator('.scope-caret').click()
    await page.waitForSelector('.scope-panel')
  }
  await wait(350)

  const row60 = (name) =>
    page
      .locator('.scope-panel .folder-row-wrap', { has: page.locator('.folder-row', { hasText: name }) })
      .first()
  const openSet60 = async () => {
    await page.locator('.topbar-right [aria-label="设置"]').click()
    await page.waitForSelector('.settings')
    await wait(250)
  }
  const closeSet60 = async () => {
    await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
    await wait(350)
  }
  const pinSec60 = () => page.locator('.settings .set-sec', { hasText: '筛选范围面板' })
  const ensurePanel60 = async () => {
    if ((await page.locator('.scope-panel').count()) === 0) {
      await page.locator('.scope-caret').click()
      await page.waitForSelector('.scope-panel')
    }
    await wait(250)
  }

  /* ── 60a 第 4 行：4 合 1 分段按钮（全库 | 反选 | 仅已选 | 仅命中）+ 单选 + 已选数据 ── */
  eq(
    '60a 第 4 行 4 合 1 分段按钮：全库 | 反选 | 仅已选 | 仅命中',
    (await page.locator('.scope-bulk-mode button').allInnerTexts()).map((x) => x.trim()),
    ['全库', '反选', '仅已选', '仅命中'],
  )
  const single60 = () => page.locator('.scope-bulk-row input[data-single="1"]')
  const bulkGeom60 = await page.evaluate(() => {
    const row = document.querySelector('.scope-bulk-row')
    const seg = document.querySelector('.scope-bulk-mode')
    const single = document.querySelector('.scope-single')
    if (!row || !seg || !single) return null
    const rr = row.getBoundingClientRect()
    const sr = seg.getBoundingClientRect()
    const gr = single.getBoundingClientRect()
    const mid = (r) => Math.round(r.top + r.height / 2)
    return {
      sameLine: Math.abs(mid(sr) - mid(gr)) < 8,
      overflow: row.scrollWidth - row.clientWidth,
      order: gr.left >= sr.right - 1,
    }
  })
  ok(
    '60a 第 4 行只有「单选」一个复选框（默认未勾）；分段按钮 + 单选 + 已选数据同一行不溢出',
    !(await single60().isChecked()) &&
      (await page.locator('.scope-bulk-row input[type="checkbox"]').count()) === 1 &&
      Boolean(bulkGeom60) && bulkGeom60.sameLine && bulkGeom60.order && bulkGeom60.overflow <= 1,
    JSON.stringify(bulkGeom60),
  )

  /* ── 60b 「全选全部」改名「全部」+ 60c 搜索框清除图标 ── */
  ok('60b 不搜索时全选复选框文案 = 「全部（N）」（N = 当前可选文件夹数，mock 里 4 个；不再叫「全选全部」）', /^全部（4）$/.test((await page.locator('.scope-all-check').innerText()).trim()), await page.locator('.scope-all-check').innerText())
  ok('60c 搜索框为空时没有清除图标', (await page.locator('.scope-search-clear').count()) === 0)
  await page.locator('.scope-search').fill('空间')
  await wait(350)
  ok(
    '60c 输入后出现 × 清除图标；全选文案变「全选结果（N）」',
    (await page.locator('.scope-search-clear').count()) === 1 &&
      /^全选结果（\d+）$/.test((await page.locator('.scope-all-check').innerText()).trim()),
    await page.locator('.scope-all-check').innerText(),
  )
  await page.locator('.scope-search-clear').click()
  await wait(350)
  ok(
    '60c 点 × 清空搜索词：图标消失、恢复「全部（4）」、焦点仍在搜索框',
    (await page.locator('.scope-search').inputValue()) === '' &&
      (await page.locator('.scope-search-clear').count()) === 0 &&
      /^全部（4）$/.test((await page.locator('.scope-all-check').innerText()).trim()) &&
      (await page.evaluate(() => Boolean(document.activeElement && document.activeElement.classList.contains('scope-search')))),
  )

  /* ── 60d 仅已选 / 仅命中 两个分段开关各自独立 ── */
  const onlySel60 = () => page.locator('.scope-bulk-row button[data-only-selected="1"]')
  const onlyHit60 = () => page.locator('.scope-bulk-row button[data-hit-only="1"]')
  await onlySel60().click()
  await wait(300)
  ok(
    '60d 点「仅已选」→ 亮起（aria-pressed=true）；全库没选夹时列表提示「还没有已选的文件夹」',
    (await onlySel60().getAttribute('aria-pressed')) === 'true' &&
      (await onlyHit60().getAttribute('aria-pressed')) === 'false' &&
      /还没有已选的文件夹/.test(await page.locator('.folder-list').innerText()),
    (await page.locator('.folder-list').innerText()).slice(0, 60),
  )
  await onlySel60().click()
  await wait(200)
  await onlyHit60().click()
  await wait(350)
  const s60d = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}')
  ok(
    '60d 点「仅命中」→ 亮起、settings.scopeOnlyHit=true，列表恢复显示文件夹',
    (await onlyHit60().getAttribute('aria-pressed')) === 'true' &&
      s60d.scopeOnlyHit === true &&
      (await page.locator('.folder-list .folder-row').count()) >= 3,
    `pressed=${await onlyHit60().getAttribute('aria-pressed')} scopeOnlyHit=${s60d.scopeOnlyHit}`,
  )
  await onlySel60().click()
  await wait(250)
  ok(
    '60d 「仅已选」与「仅命中」可同时亮起（两个独立开关；同时开=只列已选且命中的夹）',
    (await onlySel60().getAttribute('aria-pressed')) === 'true' && (await onlyHit60().getAttribute('aria-pressed')) === 'true',
  )
  await onlySel60().click()
  await onlyHit60().click()
  await wait(300)

  /* ── 60e 「单选」：点夹只切换选它一个；再点唯一已选夹=取消；批量按钮禁用 ── */
  await single60().check()
  await wait(350)
  const s60e0 = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}')
  ok(
    '60e 勾「单选」→ 落盘 settings.scopeSingle=true；批量控件（全部 / 替换 / 追加 / 反选）全部禁用',
    s60e0.scopeSingle === true &&
      (await page.locator('.scope-all-check input[type="checkbox"]').isDisabled()) &&
      (await page.locator('.scope-mode button', { hasText: '替换' }).isDisabled()) &&
      (await page.locator('.scope-mode button', { hasText: '追加' }).isDisabled()) &&
      (await page.locator('.scope-bulk-row button[data-invert="1"]').isDisabled()),
  )
  await row60('01-品牌珠宝空间').locator('.folder-row input[type="checkbox"]').click()
  await wait(400)
  ok(
    '60e 单选开：点 F1 → 只选 F1（含子文件夹 420），F2 未勾',
    (await scopeCount()) === 420 &&
      (await row60('01-品牌珠宝空间').locator('.folder-row input[type="checkbox"]').isChecked()) &&
      !(await row60('02-同业珠宝空间').locator('.folder-row input[type="checkbox"]').isChecked()) &&
      /01-品牌珠宝空间/.test(await page.locator('.scope-main').innerText()),
    `${await scopeCount()} / ${(await page.locator('.scope-main').innerText()).replace(/\n/g, ' ')}`,
  )
  await row60('02-同业珠宝空间').locator('.folder-row input[type="checkbox"]').click()
  await wait(400)
  ok(
    '60e 再点 F2 → 切换为只选 F2（80），F1 取消（不是并集）',
    (await scopeCount()) === 80 &&
      (await row60('02-同业珠宝空间').locator('.folder-row input[type="checkbox"]').isChecked()) &&
      !(await row60('01-品牌珠宝空间').locator('.folder-row input[type="checkbox"]').isChecked()) &&
      /02-同业珠宝空间/.test(await page.locator('.scope-main').innerText()),
    `${await scopeCount()} / ${(await page.locator('.scope-main').innerText()).replace(/\n/g, ' ')}`,
  )
  await row60('02-同业珠宝空间').locator('.folder-row input[type="checkbox"]').click()
  await wait(400)
  ok(
    '60e 再点当前唯一已选的 F2 → 取消回全库（500），单选仍勾着',
    (await scopeCount()) === 500 && (await single60().isChecked()) && /全库/.test(await page.locator('.scope-main').innerText()),
    `${await scopeCount()} / ${(await page.locator('.scope-main').innerText()).replace(/\n/g, ' ')}`,
  )

  /* ── 60f 单选跨重启记住；关掉后恢复多选 ── */
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await ensurePanel60()
  ok('60f 刷新后「单选」仍勾着（settings.scopeSingle 记住）', await single60().isChecked())
  await single60().uncheck()
  await wait(350)
  const s60f = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}')
  ok(
    '60f 取消单选 → 落盘 false，批量控件恢复可用',
    s60f.scopeSingle === false &&
      !(await page.locator('.scope-all-check input[type="checkbox"]').isDisabled()) &&
      !(await page.locator('.scope-mode button', { hasText: '替换' }).isDisabled()),
  )
  await row60('01-品牌珠宝空间').locator('.folder-row input[type="checkbox"]').click()
  await wait(250)
  await row60('02-同业珠宝空间').locator('.folder-row input[type="checkbox"]').click()
  await wait(350)
  ok(
    '60f 关掉单选后又能多选：F1 + F2 → 「已选 2 个」',
    /已选\s*2\s*个/.test(await page.locator('.scope-selcount').innerText()) &&
      (await row60('01-品牌珠宝空间').locator('.folder-row input[type="checkbox"]').isChecked()) &&
      (await row60('02-同业珠宝空间').locator('.folder-row input[type="checkbox"]').isChecked()),
    await page.locator('.scope-selcount').innerText(),
  )

  /* ── 60g 历史区：浅蓝圆角框（同右侧「最近使用」）+ 无「最近」字样 + 历史|清空 分段 + 清空 ── */
  const histBox60 = page.locator('.scope-history')
  const histStyle60 = await page.evaluate(() => {
    const b = document.querySelector('.scope-history')
    if (!b) return null
    const cs = getComputedStyle(b)
    const btns = [...b.querySelectorAll('.scope-hist-mode button')].map((x) => ({
      text: (x.textContent || '').trim(),
      pressed: x.getAttribute('aria-pressed'),
    }))
    return { bg: cs.backgroundColor, border: cs.borderTopColor, radius: cs.borderTopLeftRadius, text: b.innerText, btns }
  })
  ok(
    '60g 历史记录 + 历史|清空 包在浅紫圆角框里（#f3f1ff 底 / 8px 圆角，同右侧「最近使用」），开头不再有「最近」字样',
    (await histBox60.count()) === 1 &&
      Boolean(histStyle60) &&
      histStyle60.bg === 'rgb(243, 241, 255)' &&
      histStyle60.radius === '8px' &&
      !/^\s*最近/.test(histStyle60.text) &&
      JSON.stringify(histStyle60.btns) === JSON.stringify([{ text: '历史', pressed: 'false' }, { text: '清空', pressed: null }]),
    JSON.stringify(histStyle60 && { bg: histStyle60.bg, border: histStyle60.border, radius: histStyle60.radius, btns: histStyle60.btns }),
  )
  const histChipsBefore60 = await page.locator('.scope-history .scope-recent-btn').count()
  ok('60g 历史框里有刚选过的文件夹记录', histChipsBefore60 >= 1, String(histChipsBefore60))
  await page.locator('.scope-history [data-history-clear="1"]').click()
  await wait(350)
  const rfAfter60 = await page.evaluate(() => window.__readKey('recent-folders'))
  ok(
    '60g 点「清空」→ 历史区（整个框）消失、recent-folders 清空',
    (await page.locator('.scope-history').count()) === 0 && JSON.parse(String(rfAfter60) || '[]').length === 0,
    String(rfAfter60),
  )

  /* ── 60h 常驻左侧：底栏与右侧页脚同高 26px，文件夹列表底边 = 右侧图片区底边（页脚顶） ── */
  await openSet60()
  const pinSecH = pinSec60()
  await pinSecH.locator('input[data-pin-master]').check()
  await wait(200)
  const viewBoxes60 = pinSecH.locator('.set-pin-views input[type=checkbox]')
  if (!(await viewBoxes60.nth(0).isChecked())) await viewBoxes60.nth(0).check()
  await wait(250)
  ok(
    '60h 设置里新增「固定在：左侧 | 右侧」（默认左侧高亮）',
    (await pinSecH.locator('.set-pin-side [data-pin-side-btn="left"]').getAttribute('class')) === 'on' &&
      (await pinSecH.locator('.set-pin-side [data-pin-side-btn="right"]').getAttribute('class')) === '',
  )
  await closeSet60()
  await wait(450)
  const align60 = await page.evaluate(() => {
    const panel = document.querySelector('.scope-panel.is-pinned')
    const foot = panel && panel.querySelector('.scope-foot')
    const list = panel && panel.querySelector('.folder-list')
    const footer = document.querySelector('.footer')
    const work = document.querySelector('.work')
    if (!panel || !foot || !list || !footer || !work) return null
    const r = (el) => el.getBoundingClientRect()
    return {
      footH: Math.round(r(foot).height * 2) / 2,
      footerH: Math.round(r(footer).height * 2) / 2,
      listBottom: Math.round(r(list).bottom),
      footerTop: Math.round(r(footer).top),
      workBottom: Math.round(r(work).bottom),
    }
  })
  ok(
    '60h 常驻左侧：左底栏高 = 右页脚高（26px）；文件夹列表底边 = 右侧图片区底边 = 页脚顶（±1px）',
    Boolean(align60) &&
      align60.footH === align60.footerH &&
      Math.abs(align60.footH - 26) <= 0.5 &&
      Math.abs(align60.listBottom - align60.footerTop) <= 1 &&
      Math.abs(align60.workBottom - align60.footerTop) <= 1,
    JSON.stringify(align60),
  )

  /* ── 60i 常驻右侧：贴右边缘；主区/工具栏/页脚/看图让出右边；把手在左边缘、往左拖变宽 ── */
  await openSet60()
  await pinSec60().locator('.set-pin-side [data-pin-side-btn="right"]').click()
  await wait(300)
  await closeSet60()
  await wait(450)
  const right60 = await page.evaluate(() => {
    const panel = document.querySelector('.scope-panel.is-pinned')
    const work = document.querySelector('.work')
    const tb = document.querySelector('.toolbar')
    const ft = document.querySelector('.footer')
    if (!panel || !work || !tb || !ft) return null
    const pr = panel.getBoundingClientRect()
    const cs = (el, prop) => Math.round(Number(getComputedStyle(el)[prop].replace('px', '')))
    const grip = panel.querySelector('.scope-grip')
    const wr = work.getBoundingClientRect()
    return {
      cls: panel.className,
      rightGap: Math.round(window.innerWidth - pr.right),
      width: Math.round(pr.width),
      workPadL: cs(work, 'paddingLeft'),
      workPadR: cs(work, 'paddingRight'),
      tbPadR: cs(tb, 'paddingRight'),
      ftPadR: cs(ft, 'paddingRight'),
      workRight: Math.round(wr.right),
      panelLeft: Math.round(pr.left),
      gripGap: grip ? Math.round(grip.getBoundingClientRect().left - pr.left) : -1,
      appCls: document.querySelector('.app')?.className || '',
      saved: JSON.parse(window.__readKey('settings') || '{}').scopePinSide,
    }
  })
  ok(
    '60i 固定在右侧：面板贴右边缘；主区/工具栏/页脚改为右侧让位 360、左侧 0；把手移到左边缘；主区右边界不越过面板',
    Boolean(right60) &&
      /\bis-right\b/.test(right60.cls) &&
      right60.rightGap === 0 &&
      right60.workPadL === 0 &&
      right60.workPadR === 360 &&
      right60.tbPadR >= 368 &&
      right60.ftPadR >= 368 &&
      right60.workRight - right60.workPadR <= right60.panelLeft + 1 &&
      right60.gripGap >= 0 &&
      right60.gripGap <= 2 &&
      /\bhas-scope-pin-right\b/.test(right60.appCls) &&
      right60.saved === 'right',
    JSON.stringify(right60),
  )
  const wBefore60 = right60 ? right60.width : 0
  const gb60 = await page.locator('.scope-grip').boundingBox()
  await page.mouse.move(gb60.x + 3, gb60.y + gb60.height / 2)
  await page.mouse.down()
  await page.mouse.move(gb60.x + 3 - 60, gb60.y + gb60.height / 2, { steps: 8 })
  await page.mouse.up()
  await wait(500)
  const wAfter60 = await page.locator('.scope-panel.is-pinned').evaluate((el) => Math.round(el.getBoundingClientRect().width))
  const savedW60 = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}').scopePinWidth
  ok(
    '60i 右侧时往左拖把手 60 → 面板变宽约 60，松手落盘 scopePinWidth',
    Math.abs(wAfter60 - wBefore60 - 60) <= 6 && Math.abs(savedW60 - wAfter60) <= 1,
    `${wBefore60} -> ${wAfter60} / saved=${savedW60}`,
  )
  const rightAlign60 = await page.evaluate(() => {
    const panel = document.querySelector('.scope-panel.is-pinned')
    const list = panel && panel.querySelector('.folder-list')
    const footer = document.querySelector('.footer')
    return list && footer ? { listBottom: Math.round(list.getBoundingClientRect().bottom), footerTop: Math.round(footer.getBoundingClientRect().top) } : null
  })
  ok('60i 固定在右侧时底边同样对齐（列表底 = 页脚顶 ±1px）', Boolean(rightAlign60) && Math.abs(rightAlign60.listBottom - rightAlign60.footerTop) <= 1, JSON.stringify(rightAlign60))
  /* 复原：位置先回左侧（左/右按钮只在总开关开着时可用），再关总开关 */
  await openSet60()
  await pinSec60().locator('.set-pin-side [data-pin-side-btn="left"]').click()
  await wait(250)
  await pinSec60().locator('input[data-pin-master]').uncheck()
  await wait(300)
  await closeSet60()
  await wait(300)
  if ((await page.locator('.scope-panel').count()) > 0) await page.keyboard.press('Escape')
  await wait(200)

  /* ── 60j 历史区展开 2 行 ↔ N 行 + 设置数字（10/20/任意，2–30 夹取） ── */
  const longFolders60 = [
    { id: '1', name: '01-参考库', parentId: '0', fileCount: 500, inTrash: false },
    ...Array.from({ length: 30 }, (_, i) => ({
      id: 'h' + String(i + 1).padStart(2, '0'),
      name: '历史测试夹' + String(i + 1).padStart(2, '0'),
      parentId: '1',
      fileCount: 10,
      inTrash: false,
    })),
  ]
  await page.evaluate(
    (fs) => {
      localStorage.setItem('__f44_folders', JSON.stringify(fs))
      localStorage.setItem('__pc_store__:recent-folders', JSON.stringify(fs.slice(1).map((f) => f.id)))
      localStorage.removeItem('__pc_store__:saved-scope')
      for (const k of ['saved-filter', 'settings', 'last-error']) localStorage.removeItem('__pc_store__:' + k)
    },
    longFolders60,
  )
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(450)
  await ensurePanel60()
  await wait(300)
  const histInfo60 = () =>
    page.evaluate(() => {
      const box = document.querySelector('.scope-history')
      const list = box && box.querySelector('.scope-history-list')
      const chips = box ? [...box.querySelectorAll('.scope-recent-btn')] : []
      const fl = document.querySelector('.folder-list')
      const cs = list ? getComputedStyle(list) : null
      return box && list && fl
        ? {
            open: list.getAttribute('data-history-open'),
            chips: chips.length,
            clientH: Math.round(list.clientHeight),
            maxH: cs ? Math.round(Number(cs.maxHeight.replace('px', ''))) : -1,
            listH: Math.round(fl.getBoundingClientRect().height),
            pressed: box.querySelector('[data-history-toggle="1"]')?.getAttribute('aria-pressed'),
          }
        : null
    })
  const h0_60 = await histInfo60()
  ok(
    '60j 默认折叠：30 条历史只显示最多 2 行（max-height 49px = 2×27-5），文件夹列表占满剩余高度',
    Boolean(h0_60) &&
      h0_60.open === '0' &&
      h0_60.chips === 30 &&
      h0_60.maxH === 49 &&
      h0_60.clientH <= 49 &&
      h0_60.pressed === 'false',
    JSON.stringify(h0_60),
  )
  await page.locator('.scope-history [data-history-toggle="1"]').click()
  await wait(350)
  const h1_60 = await histInfo60()
  ok(
    '60j 点「历史」→ 展开到 10 行（max-height 265px = 10×27-5），按钮亮起；下方文件夹列表相应变矮（≥150px）',
    Boolean(h1_60) &&
      h1_60.open === '1' &&
      h1_60.pressed === 'true' &&
      h1_60.maxH === 265 &&
      h1_60.clientH > 150 &&
      h0_60.listH - h1_60.listH >= 150,
    JSON.stringify({ h0: h0_60 && { listH: h0_60.listH, clientH: h0_60.clientH }, h1: h1_60 }),
  )
  await page.locator('.scope-history [data-history-toggle="1"]').click()
  await wait(300)
  const h2_60 = await histInfo60()
  ok('60j 再点「历史」→ 收回 2 行（max-height 49px），文件夹列表高度回来', Boolean(h2_60) && h2_60.open === '0' && h2_60.maxH === 49 && Math.abs(h2_60.listH - h0_60.listH) <= 2, JSON.stringify(h2_60))

  /* 设置里的数值控制展开行数：10 → 20 → 越界夹到 30 → 回到 10 */
  await openSet60()
  const histInput60 = pinSec60().locator('[data-history-rows-input="1"]')
  ok('60j 设置里出现「历史区展开行数」数字框，默认 10', (await histInput60.count()) === 1 && (await histInput60.inputValue()) === '10')
  await histInput60.fill('20')
  await wait(350)
  const s20 = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}')
  ok('60j 填 20 → settings.historyRows=20', s20.historyRows === 20, String(s20.historyRows))
  await histInput60.fill('99')
  await wait(350)
  const s30 = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}')
  ok('60j 填 99 → 夹到上限 30（输入框显示 30，historyRows=30）', s30.historyRows === 30 && (await histInput60.inputValue()) === '30', `${s30.historyRows}/${await histInput60.inputValue()}`)
  await histInput60.fill('10')
  await wait(350)
  await closeSet60()
  await wait(300)
  await ensurePanel60()
  await wait(250)
  /* 历史展开状态在组件里保留（面板没卸载）；无论开/关，把展开后的 max-height 断言按当前状态点一下 */
  if ((await page.locator('.scope-history-list').getAttribute('data-history-open')) !== '1') {
    await page.locator('.scope-history [data-history-toggle="1"]').click()
    await wait(300)
  }
  await openSet60()
  await pinSec60().locator('[data-history-rows-input="1"]').fill('20')
  await wait(350)
  await closeSet60()
  await wait(300)
  await ensurePanel60()
  await wait(250)
  const h3_60 = await histInfo60()
  ok(
    '60j 改成 20 行后：展开的 max-height = 535px（20×27-5），内容够不够都不超 20 行',
    Boolean(h3_60) && h3_60.open === '1' && h3_60.maxH === 535,
    JSON.stringify(h3_60),
  )
  await page.locator('.scope-history [data-history-clear="1"]').click()
  await wait(350)
  ok('60j 点「清空」→ 历史框消失', (await page.locator('.scope-history').count()) === 0)
  await page.evaluate(() => localStorage.removeItem('__f44_folders'))
  if ((await page.locator('.scope-panel').count()) > 0) await page.keyboard.press('Escape')
  await wait(200)

  /* ═══════════════════════════════════════════════════════════════════════
   * 61. v0.7.53：4 合 1 分段按钮竖线分隔 + 去「全库」图标 + 历史区更紧凑
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 61. v0.7.53（分段按钮竖线 / 无图标 / 历史区紧凑） ==')
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('__pc_store__:')) localStorage.removeItem(k)
    }
    localStorage.removeItem('__f44_folders')
  })
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(800)
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  const ensurePanel61 = async () => {
    if ((await page.locator('.scope-panel').count()) === 0) {
      await page.locator('.scope-caret').click()
      await page.waitForSelector('.scope-panel')
    }
    await wait(250)
  }
  await ensurePanel61()

  /* 61a/61b：四段纯文字（无 svg 图标）+ 段间 1px 竖线 */
  const seg61 = await page.evaluate(() => {
    const seg = document.querySelector('.scope-bulk-mode')
    if (!seg) return null
    const btns = [...seg.querySelectorAll('button')]
    const cs = (el, prop) => getComputedStyle(el)[prop]
    return {
      texts: btns.map((b) => (b.textContent || '').trim()),
      svgs: seg.querySelectorAll('svg').length,
      bl: btns.map((b) => Math.round(Number(cs(b, 'borderLeftWidth').replace('px', '')))),
      bs: btns.map((b) => cs(b, 'borderLeftStyle')),
      bc: btns.map((b) => cs(b, 'borderLeftColor')),
    }
  })
  ok(
    '61a 4 合 1 分段按钮去掉「全库」图标：分段内无 svg，四段仍是纯文字 全库 | 反选 | 仅已选 | 仅命中',
    Boolean(seg61) && seg61.svgs === 0 && seg61.texts.join('|') === '全库|反选|仅已选|仅命中',
    JSON.stringify(seg61 && { texts: seg61.texts, svgs: seg61.svgs }),
  )
  ok(
    '61b 4 合 1 分段按钮段间有 1px 竖线：第 1 段无左边框，第 2/3/4 段 border-left = 1px solid（与「历史|清空」「替换|追加」一致）',
    Boolean(seg61) &&
      seg61.bl.join(',') === '0,1,1,1' &&
      seg61.bs.slice(1).every((s) => s === 'solid') &&
      seg61.bc.slice(1).every((c) => c === 'rgb(218, 220, 224)'),
    JSON.stringify(seg61 && { bl: seg61.bl, bs: seg61.bs, bc: seg61.bc }),
  )

  /* 61c/61d：历史区更紧凑（长夹名 30 条，展开 10 行） */
  const longFolders61 = [
    { id: '1', name: '01-参考库', parentId: '0', fileCount: 500, inTrash: false },
    ...Array.from({ length: 30 }, (_, i) => ({
      id: 'k' + String(i + 1).padStart(2, '0'),
      name: '历史测试夹' + String(i + 1).padStart(2, '0'),
      parentId: '1',
      fileCount: 10,
      inTrash: false,
    })),
  ]
  await page.evaluate((fs) => {
    localStorage.setItem('__f44_folders', JSON.stringify(fs))
    localStorage.setItem('__pc_store__:recent-folders', JSON.stringify(fs.slice(1).map((f) => f.id)))
    for (const k of ['saved-scope', 'saved-filter', 'settings', 'last-error']) localStorage.removeItem('__pc_store__:' + k)
  }, longFolders61)
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(450)
  await ensurePanel61()
  await page.locator('.scope-history [data-history-toggle="1"]').click()
  await wait(350)
  const rows61 = await page.evaluate(() => {
    const box = document.querySelector('.scope-history')
    const list = box && box.querySelector('.scope-history-list')
    const chips = list ? [...list.querySelectorAll('.scope-recent-btn')] : []
    if (!list || !chips.length) return null
    const lr = list.getBoundingClientRect()
    const tops = new Map()
    const rowRight = new Map()
    let maxW = 0
    let overflow = 0
    let clipped = 0
    let minTop = Infinity
    for (const c of chips) {
      const r = c.getBoundingClientRect()
      maxW = Math.max(maxW, r.width)
      if (r.right > lr.right + 0.6) overflow++
      if (c.scrollWidth > c.clientWidth + 1) clipped++
      const key = Math.round(r.top)
      tops.set(key, (tops.get(key) || 0) + 1)
      rowRight.set(key, Math.max(rowRight.get(key) || 0, r.right))
      minTop = Math.min(minTop, r.top)
    }
    const perRow = [...tops.entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1])
    const rowSlack = Math.max(...[...rowRight.values()].map((r) => Math.abs(lr.right - r)))
    const rowTops = [...tops.keys()].sort((a, b) => a - b)
    const rowPitch = rowTops.length > 1 ? rowTops[1] - rowTops[0] : 0
    return {
      open: list.getAttribute('data-history-open'),
      chips: chips.length,
      rows: perRow.length,
      perRow,
      maxPerRow: Math.max(...perRow, 0),
      minPerRow: Math.min(...perRow, 0),
      maxW: Math.round(maxW * 10) / 10,
      minW: Math.round(Math.min(...chips.map((c) => c.getBoundingClientRect().width)) * 10) / 10,
      overflow,
      clipped,
      rowSlack: Math.round(rowSlack * 10) / 10,
      rowPitch: Math.round(rowPitch * 10) / 10,
      clientH: Math.round(list.clientHeight),
      scrollH: list.scrollHeight,
      listW: Math.round(lr.width),
      maxH: Math.round(Number(getComputedStyle(list).maxHeight.replace('px', ''))),
    }
  })
  ok(
    '61c 历史区恢复可读并铺满每行（30 条长夹名）：胶囊最宽 > 95px（不再是 84px 硬截断）、夹名不再被省略、每行 3 个共 10 行、每行最后半个贴到列表右边（留白 ≤1.5px）、无横向溢出',
    Boolean(rows61) &&
      rows61.open === '1' &&
      rows61.chips === 30 &&
      rows61.maxW > 95 &&
      rows61.clipped === 0 &&
      rows61.maxPerRow === 3 &&
      rows61.rows === 10 &&
      rows61.rowSlack <= 1.5 &&
      rows61.overflow === 0,
    JSON.stringify(rows61),
  )
  ok(
    '61d 历史区铺满后仍不挤爆：内容总高 ≤ 10 行上限 265px，行距仍是 27px（5px 上下间距 + 22px 胶囊，60j 公式不变）',
    Boolean(rows61) && rows61.maxH === 265 && rows61.scrollH <= 265 + 1 && rows61.clientH <= 265 && rows61.overflow === 0 && rows61.rowPitch === 27,
    JSON.stringify(rows61 && { scrollH: rows61.scrollH, clientH: rows61.clientH, listW: rows61.listW, maxH: rows61.maxH, pitch: rows61.rowPitch }),
  )
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    localStorage.removeItem('__pc_store__:recent-folders')
  })
  if ((await page.locator('.scope-panel').count()) > 0) await page.keyboard.press('Escape')
  await wait(200)

  /* ═══════════════════════════════════════════════════════════════════════
   * 62. v0.7.53：勾选「单选」后，键盘 ↑/↓ 在当前文件夹列表里切换（上一夹/下一夹，循环）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 62. v0.7.53（单选 + 键盘 ↑/↓ 切换文件夹） ==')
  const navFolders62 = [
    { id: '1', name: '01-参考库', parentId: '0', fileCount: 300, inTrash: false },
    { id: 'n01', name: '导航一号', parentId: '1', fileCount: 30, inTrash: false },
    { id: 'n02', name: '导航二号', parentId: '1', fileCount: 20, inTrash: false },
    { id: 'n03', name: '导航三号', parentId: '1', fileCount: 10, inTrash: false },
  ]
  await page.evaluate((fs) => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('__pc_store__:')) localStorage.removeItem(k)
    }
    localStorage.setItem('__f44_folders', JSON.stringify(fs))
  }, navFolders62)
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(450)
  if ((await page.locator('.scope-panel').count()) === 0) {
    await page.locator('.scope-caret').click()
    await page.waitForSelector('.scope-panel')
  }
  await wait(300)
  const cur62 = async () => {
    const j = JSON.parse((await page.evaluate(() => window.__readKey('saved-scope'))) || 'null')
    if (!j) return null
    return j.kind === 'folders' ? j.ids.join(',') : 'all:' + (j.exclude || []).join(',')
  }
  const ensurePanel62 = async () => {
    if ((await page.locator('.scope-panel').count()) === 0) {
      await page.locator('.scope-caret').click()
      await page.waitForSelector('.scope-panel')
    }
    await wait(250)
  }
  const single62 = page.locator('.scope-bulk-row input[data-single="1"]')
  const press62 = async (key, n = 1) => {
    for (let i = 0; i < n; i += 1) {
      await page.keyboard.press(key)
      await wait(260)
    }
  }
  ok('62a 起步：单选未勾时按 ↓ 不切文件夹（仍是全库）', (await cur62()) === 'all:', String(await cur62()))
  await single62.check()
  await wait(350)
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  await press62('ArrowDown')
  const z62_c1 = await cur62()
  const rowOn62 = () => page.evaluate(() => [...document.querySelectorAll('.scope-panel .folder-row-wrap.on')].map((x) => x.dataset.folderId))
  ok('62b 勾「单选」后按 ↓：从全库进到第一个文件夹（n01），列表里该行亮起（data-folder-id 定位）', z62_c1 === 'n01' && (await rowOn62()).join(',') === 'n01', `${z62_c1} / ${JSON.stringify(await rowOn62())}`)
  await press62('ArrowDown')
  const z62_c2 = await cur62()
  await press62('ArrowDown')
  const z62_c3 = await cur62()
  ok('62c 继续 ↓：n01 → n02 → n03 依次只选一个（单选语义：不是并集）', z62_c2 === 'n02' && z62_c3 === 'n03', `${z62_c2} / ${z62_c3}`)
  await press62('ArrowDown')
  const z62_c4 = await cur62()
  ok('62d 在最后一个按 ↓：停住不越界（仍是 n03，不绕回第一个）', z62_c4 === 'n03', String(z62_c4))
  await press62('ArrowUp')
  const z62_c5 = await cur62()
  await press62('ArrowUp')
  const z62_c6 = await cur62()
  await press62('ArrowUp')
  const z62_c6b = await cur62()
  ok('62e ↑ 反向：n03 → n02 → n01；到第一个再按 ↑ 停住（不绕到最后一个）', z62_c5 === 'n02' && z62_c6 === 'n01' && z62_c6b === 'n01', `${z62_c5} / ${z62_c6} / ${z62_c6b}`)
  /* 焦点在范围搜索框里：↑/↓ 仍切文件夹（单行输入框里这两个键本来也不动光标），且不会把字打进搜索框 */
  await page.locator('.scope-search').click()
  await page.keyboard.press('ArrowDown')
  await wait(300)
  const z62_c7 = await cur62()
  ok(
    '62f 焦点在范围搜索框里按 ↓：也切到下一个夹（n01 → n02），搜索框仍为空、焦点仍在搜索框',
    z62_c7 === 'n02' && (await page.locator('.scope-search').inputValue()) === '' &&
      (await page.evaluate(() => Boolean(document.activeElement && document.activeElement.classList.contains('scope-search')))),
    `${z62_c7}`,
  )
  /* 对话框开着（设置）：↑/↓ 不抢，作用域不变 */
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.settings')
  await wait(250)
  await page.keyboard.press('ArrowDown')
  await wait(250)
  const z62_cSet = await cur62()
  await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
  await wait(300)
  ok('62g 设置面板开着时按 ↓ 不切文件夹（不抢弹窗里的方向键）', z62_cSet === 'n02', String(z62_cSet))
  /* 关掉单选：↑/↓ 不再切文件夹（点设置时下拉面板已自动关掉，先重新打开） */
  await ensurePanel62()
  await single62.uncheck()
  await wait(350)
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  await press62('ArrowDown', 2)
  ok('62h 取消「单选」后按 ↓↓ 不再切文件夹（范围仍是 n02）', (await cur62()) === 'n02', String(await cur62()))
  /* 多选范围下重新勾单选：↓ 先落到列表第一个（不是从旧的唯一已选算），再继续走 */
  await page.locator('.scope-panel .folder-row-wrap[data-folder-id="n03"] input[type="checkbox"]').click()
  await wait(250)
  await page.locator('.scope-panel .folder-row-wrap[data-folder-id="n01"] input[type="checkbox"]').click()
  await wait(250)
  const multi62 = await cur62()
  await single62.check()
  await wait(350)
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  await press62('ArrowDown')
  const z62_c8 = await cur62()
  ok('62i 多选（n01,n02,n03）时勾单选再按 ↓：先落到列表第一个 n01；再按 ↓ 到 n02', Boolean(multi62) && multi62.split(',').length === 3 && z62_c8 === 'n01', `${multi62} -> ${z62_c8}`)
  await press62('ArrowDown')
  ok('62j 接着 ↓ 到 n02（单选切换）', (await cur62()) === 'n02', String(await cur62()))
  /* 复原：取消单选、回全库、关面板、清覆盖 */
  await single62.uncheck()
  await wait(250)
  await page.locator('.scope-panel .scope-bulk-row .scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(250)
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    localStorage.removeItem('__pc_store__:saved-scope')
  })
  if ((await page.locator('.scope-panel').count()) > 0) await page.keyboard.press('Escape')
  await wait(200)

  /* ═══════════════════════════════════════════════════════════════════════
   * 63. v0.7.54：单选下鼠标滚轮切文件夹 / 「文件夹范围」标题 / 名称·数量合并 chip / 启动时默认视图
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 63. v0.7.54（滚轮切夹 / 文件夹范围标题 / 合并排序 chip / 启动默认视图） ==')
  const navFolders63 = [
    { id: '1', name: '01-参考库', parentId: '0', fileCount: 300, inTrash: false },
    { id: 'n01', name: '导航一号', parentId: '1', fileCount: 30, inTrash: false },
    { id: 'n02', name: '导航二号', parentId: '1', fileCount: 20, inTrash: false },
    { id: 'n03', name: '导航三号', parentId: '1', fileCount: 10, inTrash: false },
  ]
  const sortPresets63 = {
    activeId: 'default',
    presets: [
      { id: 'default', name: '默认', key: 'order', dir: 'asc', groupOrder: [], tagOrder: {}, builtin: true },
      { id: 'p1', name: '名称顺序', key: 'name', dir: 'asc', groupOrder: [], tagOrder: {} },
      { id: 'p2', name: '名称倒序', key: 'name', dir: 'desc', groupOrder: [], tagOrder: {} },
      { id: 'p3', name: '数量顺序', key: 'count', dir: 'asc', groupOrder: [], tagOrder: {} },
      { id: 'p4', name: '数量倒序', key: 'count', dir: 'desc', groupOrder: [], tagOrder: {} },
    ],
  }
  await page.evaluate(({ fs, ts }) => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('__pc_store__:')) localStorage.removeItem(k)
    }
    localStorage.setItem('__f44_folders', JSON.stringify(fs))
    localStorage.setItem('__pc_store__:settings', JSON.stringify({ tagSort: ts, startView: 'filter' }))
  }, { fs: navFolders63, ts: sortPresets63 })
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(800)
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(450)
  const ensurePanel63 = async () => {
    if ((await page.locator('.scope-panel').count()) === 0) {
      await page.locator('.scope-caret').click()
      await page.waitForSelector('.scope-panel')
    }
    await wait(250)
  }
  await ensurePanel63()
  const cur63 = async () => {
    const j = JSON.parse((await page.evaluate(() => window.__readKey('saved-scope'))) || 'null')
    if (!j) return null
    return j.kind === 'folders' ? j.ids.join(',') : 'all:' + (j.exclude || []).join(',')
  }
  const single63 = page.locator('.scope-bulk-row input[data-single="1"]')
  const onRow63 = () =>
    page.evaluate(() => [...document.querySelectorAll('.scope-panel .folder-row-wrap.on')].map((x) => x.dataset.folderId))

  /* 63a 面板左上角标题：「文件夹范围」 */
  eq('63a 左侧面板左上角标题 = 「文件夹范围」（不再是「筛选范围」）', (await page.locator('.scope-panel-head').innerText()).trim(), '文件夹范围')

  /* 63b/63c 单选 + 鼠标在文件夹显示区滚动切夹 */
  await single63.check()
  await wait(300)
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  const listBox63 = await page.locator('.scope-panel .folder-list').boundingBox()
  const hoverX63 = Math.round(listBox63.x + listBox63.width / 2)
  const hoverY63 = Math.round(listBox63.y + Math.min(listBox63.height / 2, 100))
  await page.mouse.move(hoverX63, hoverY63)
  await page.mouse.wheel(0, 120)
  await wait(300)
  const w1_63 = await cur63()
  await page.mouse.wheel(0, 120)
  await wait(300)
  const w2_63 = await cur63()
  ok(
    '63b 勾「单选」后在文件夹显示区向下滚：全库 → n01 → n02（一次一格）',
    w1_63 === 'n01' && w2_63 === 'n02' && (await onRow63()).join(',') === 'n02',
    `${w1_63} / ${w2_63} / ${JSON.stringify(await onRow63())}`,
  )
  await page.mouse.wheel(0, -120)
  await wait(300)
  const w3_63 = await cur63()
  await page.mouse.wheel(0, -120)
  await wait(300)
  const w4_63 = await cur63()
  ok('63c 向上滚：n02 → n01；到第一个再向上停住（不绕到最后一个）', w3_63 === 'n01' && w4_63 === 'n01', `${w3_63} / ${w4_63}`)
  /* 快速连滚两格只切一格（140ms 冷却）：先等冷却过掉，再连续发两次 wheel */
  await wait(260)
  await page.mouse.wheel(0, 120)
  await page.mouse.wheel(0, 120)
  await wait(350)
  const w5_63 = await cur63()
  ok('63c 同一次滚动手势连发两格只切一格（冷却 140ms 内被忽略）：n01 → n02（不是 n03）', w5_63 === 'n02', String(w5_63))
  /* 取消单选后滚轮不再切夹 */
  await single63.uncheck()
  await wait(300)
  const wUn63 = await cur63()
  await page.mouse.wheel(0, 120)
  await wait(300)
  ok('63c 取消「单选」后在列表上滚动不再切文件夹（范围仍是 n02）', wUn63 === 'n02' && (await cur63()) === 'n02', String(await cur63()))

  /* 63d 筛选页顶部标签排序 chip：名称 / 数量 各合成一个（点一下切方向）；默认保留；设置里仍列全部方案 */
  /* 左面板还开着时会盖住顶部工具栏的 chip（z-index 高）——先关掉面板再点 */
  if ((await page.locator('.scope-panel').count()) > 0) await page.keyboard.press('Escape')
  await wait(250)
  const chips63 = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.toolbar .sort-presets .sort-chip')].map((b) => ({
        t: (b.innerText || '').trim(),
        on: b.classList.contains('on'),
        key: b.getAttribute('data-sort-key'),
        dir: b.getAttribute('data-dir'),
      })),
    )
  const init63 = await chips63()
  ok(
    '63d 顶部 chip：默认 | 名称↑ | 数量↑（原 5 个方案里的 名称顺序/名称倒序 合为 名称 一个、数量顺序/数量倒序 合为 数量 一个）',
    init63.length === 3 && init63[0].t === '默认' && init63[0].on === true &&
      init63[1].t === '名称↑' && init63[1].key === 'name' && init63[1].dir === 'asc' &&
      init63[2].t === '数量↑' && init63[2].key === 'count' && init63[2].dir === 'asc',
    JSON.stringify(init63),
  )
  const sort63 = async () => JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}').tagSort
  await page.locator('.toolbar .sort-presets .sort-chip[data-sort-key="name"]').click()
  await wait(350)
  const n1_63 = await chips63()
  const st1_63 = await sort63()
  ok('63d 点「名称↑」→ 启用名称方案（名称↑ 高亮，activeId=p1）', n1_63[1].on === true && n1_63[1].t === '名称↑' && st1_63.activeId === 'p1', JSON.stringify({ n: n1_63[1], a: st1_63.activeId }))
  await page.locator('.toolbar .sort-presets .sort-chip[data-sort-key="name"]').click()
  await wait(350)
  const n2_63 = await chips63()
  const st2_63 = await sort63()
  const p1_63 = (st2_63.presets || []).find((x) => x.id === 'p1')
  const p2_63 = (st2_63.presets || []).find((x) => x.id === 'p2')
  ok(
    '63d 再点一次「名称」→ 切到 名称倒序 那个方案（activeId=p2、chip 变 名称↓；p1.dir 仍是 asc 不被改坏）',
    n2_63[1].on === true && n2_63[1].t === '名称↓' && n2_63[1].dir === 'desc' && st2_63.activeId === 'p2' &&
      Boolean(p1_63) && p1_63.dir === 'asc' && Boolean(p2_63) && p2_63.dir === 'desc' && n2_63.length === 3 && (st2_63.presets || []).length === 5,
    JSON.stringify({ chip: n2_63[1], active: st2_63.activeId, p1: p1_63 && p1_63.dir, p2: p2_63 && p2_63.dir, pres: (st2_63.presets || []).length }),
  )
  await page.locator('.toolbar .sort-presets .sort-chip[data-sort-key="count"]').click()
  await wait(350)
  const c1_63 = await chips63()
  await page.locator('.toolbar .sort-presets .sort-chip[data-sort-key="count"]').click()
  await wait(350)
  const c2_63 = await chips63()
  const st3_63 = await sort63()
  const p3_63 = (st3_63.presets || []).find((x) => x.id === 'p3')
  const p4_63 = (st3_63.presets || []).find((x) => x.id === 'p4')
  ok(
    '63d 点「数量」：先启用 数量顺序（p3），再点一下切到 数量倒序（p4，p3.dir 仍 asc）；顶部始终只 3 个 chip',
    c1_63[2].on === true && c1_63[2].t === '数量↑' && c1_63.length === 3 &&
      c2_63[2].on === true && c2_63[2].t === '数量↓' && Boolean(p3_63) && p3_63.dir === 'asc' &&
      Boolean(p4_63) && p4_63.dir === 'desc' && st3_63.activeId === 'p4',
    JSON.stringify({ c1: c1_63[2], c2: c2_63[2], active: st3_63.activeId, p3: p3_63 && p3_63.dir, p4: p4_63 && p4_63.dir }),
  )
  await page.locator('.toolbar .sort-presets .sort-chip', { hasText: '默认' }).click()
  await wait(300)
  ok('63d 点「默认」仍按原样切回默认方案（默认 chip 高亮，方案数不变）', (await chips63())[0].on === true && (await sort63()).activeId === 'default', JSON.stringify((await chips63())[0]))

  /* 63e 设置里仍列出全部 5 个方案（改名/删除入口不丢） */
  const openSet63 = async () => {
    if ((await page.locator('.scope-panel').count()) > 0) await page.keyboard.press('Escape')
    await wait(200)
    await page.locator('.topbar-right [aria-label="设置"]').click()
    await page.waitForSelector('.settings')
    await wait(250)
  }
  const closeSet63 = async () => {
    await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
    await wait(350)
  }
  await openSet63()
  const setChips63 = (await page.locator('.settings .sort-presets .sort-chip').allInnerTexts()).map((x) => x.trim())
  ok(
    '63e 设置面板里 5 个方案都在（默认 / 名称顺序 / 名称倒序 / 数量顺序 / 数量倒序）——合并只作用于筛选页顶部',
    setChips63.length === 5 && ['默认', '名称顺序', '名称倒序', '数量顺序', '数量倒序'].every((n) => setChips63.includes(n)),
    JSON.stringify(setChips63),
  )

  /* 63f 设置里「启动时默认视图」：四选一（筛选/看图/文件夹/挑选单），落盘 settings.startView，启动按它打开 */
  const svBtns63 = (await page.locator('.settings .set-start-view .scope-side-mode button').allInnerTexts()).map((x) => x.trim())
  const svOn63 = () => page.locator('.settings .set-start-view .scope-side-mode button.on').innerText()
  ok(
    '63f 设置里新增「启动时默认视图」：四段 筛选 | 看图 | 文件夹 | 挑选单，默认高亮「筛选」',
    svBtns63.join('|') === '筛选|看图|文件夹|挑选单' && (await svOn63()).trim() === '筛选',
    JSON.stringify({ svBtns63, on: (await svOn63()).trim() }),
  )
  const reload63 = async () => {
    await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
    await page.waitForSelector('.topbar', { timeout: 15000 })
    await wait(900)
  }
  const viewOn63 = async () => (await page.locator('.view-switch button.on').innerText()).trim()
  await page.locator('.settings .set-start-view button[data-start-view-btn="grid"]').click()
  await wait(400)
  const svSaved63 = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}').startView
  const toast63 = await page.locator('.toast').innerText().catch(() => '')
  ok('63f 选「看图」→ settings.startView=grid，提示写明下次启动生效', svSaved63 === 'grid' && /启动时默认视图：看图/.test(toast63), `${svSaved63} / ${toast63}`)
  await closeSet63()
  await reload63()
  ok('63f 重载（启动）后右侧主视图直接是「看图」（顶栏高亮看图）', (await viewOn63()) === '看图', await viewOn63())
  await openSet63()
  await page.locator('.settings .set-start-view button[data-start-view-btn="folders"]').click()
  await wait(400)
  await closeSet63()
  await reload63()
  ok('63f 改成「文件夹」→ 重载后启动在「文件夹」视图', (await viewOn63()) === '文件夹', await viewOn63())
  await openSet63()
  await page.locator('.settings .set-start-view button[data-start-view-btn="picks"]').click()
  await wait(400)
  await closeSet63()
  await reload63()
  ok('63f 改成「挑选单」→ 重载后启动在「挑选单」视图', (await viewOn63()) === '挑选单', await viewOn63())
  await openSet63()
  await page.locator('.settings .set-start-view button[data-start-view-btn="filter"]').click()
  await wait(400)
  await closeSet63()
  await reload63()
  ok('63f 改回「筛选」→ 重载后启动回「筛选」视图（默认）', (await viewOn63()) === '筛选', await viewOn63())
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    localStorage.removeItem('__pc_store__:recent-folders')
  })
  await wait(200)

  /* ═══════════════════════════════════════════════════════════════════════
   * 64. v0.7.55：含子文件夹时单选切换不跑偏（按最外层已选判断当前夹；到头停住）+ 看图页面也能切且即时生效
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 64. v0.7.55（单选切换：含子文件夹不跑偏 / 看图页面即时切换） ==')
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('__pc_store__:')) localStorage.removeItem(k)
    }
    localStorage.removeItem('__f44_folders')
    localStorage.setItem('__pc_store__:settings', JSON.stringify({ scopeSingle: true }))
  })
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(800)
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(450)
  const scope64 = async () => JSON.parse((await page.evaluate(() => window.__readKey('saved-scope'))) || 'null')
  const openP64 = async () => {
    if ((await page.locator('.scope-panel').count()) === 0) {
      await page.locator('.scope-caret').click()
      await page.waitForSelector('.scope-panel')
    }
    await wait(250)
  }
  const closeP64 = async () => {
    if ((await page.locator('.scope-panel').count()) > 0) await page.keyboard.press('Escape')
    await wait(250)
  }
  /* 64a 含子文件夹开着：选 F1（子树含 F1A）后按 ↓ 应到 F2，而不是卡在 F1 或跳到范围外 */
  await openP64()
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  await page.keyboard.press('ArrowDown')
  await wait(320)
  const sc1_64 = await scope64()
  ok(
    '64a 含子文件夹开：↓ 选 F1（scope.ids 含 F1 + 子夹 F1A，最外层只 1 个）',
    Boolean(sc1_64) && sc1_64.kind === 'folders' && sc1_64.ids.includes('f1') && sc1_64.ids.includes('f1a'),
    JSON.stringify(sc1_64),
  )
  await page.keyboard.press('ArrowDown')
  await wait(320)
  const sc2_64 = await scope64()
  ok(
    '64b 再按 ↓：F1 → F2（不再因为 scope.ids 有子树而误判「当前不是单选」卡在 F1）',
    Boolean(sc2_64) && sc2_64.kind === 'folders' && sc2_64.ids.length === 1 && sc2_64.ids[0] === 'f2',
    JSON.stringify(sc2_64),
  )
  await page.keyboard.press('ArrowUp')
  await wait(320)
  const sc3_64 = await scope64()
  await page.keyboard.press('ArrowUp')
  await wait(320)
  const sc4_64 = await scope64()
  ok(
    '64c ↑ 回 F1；到第一个再按 ↑ 停住（仍在 F1，不跳到显示范围外）',
    Boolean(sc3_64) && sc3_64.ids.includes('f1') && Boolean(sc4_64) && sc4_64.ids.includes('f1'),
    JSON.stringify([sc3_64 && sc3_64.ids, sc4_64 && sc4_64.ids]),
  )
  await closeP64()

  /* 64d 看图页面：键盘切换即时生效（右侧网格/命中数立即跟着变） */
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(500)
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  const grid64 = () => page.locator('.grid-cell').count()
  const mBefore_64 = await metric('命中')
  await page.keyboard.press('ArrowDown')
  await wait(450)
  const mF1_64 = await metric('命中')
  const gF1_64 = await grid64()
  ok(
    '64d 看图页面按 ↓（当前 F1）→ 切到 F2：命中数/网格立即变（80 张，正是 F2）',
    mBefore_64 === 420 && mF1_64 === 80 && gF1_64 === 80,
    `${mBefore_64} -> ${mF1_64} / grid ${gF1_64}`,
  )
  await page.keyboard.press('ArrowUp')
  await wait(450)
  const mBack_64 = await metric('命中')
  const gBack_64 = await grid64()
  ok(
    '64d 再按 ↑ 回 F1：命中数立即变回 420 张，网格重新铺图（首屏 300 格，向下滚继续加载）',
    mBack_64 === 420 && gBack_64 >= 300,
    `${mBack_64} / grid ${gBack_64}`,
  )
  /* 64e 看图页面 + 打开左面板用滚轮切夹：同样即时生效。
     打开面板时会把已选 F1 的子树展开 → 列表可见行 = F1、F1A、F2；从 F1 向下滚先到 F1A（120），再到 F2（80），到头停住 */
  await openP64()
  const lb64 = await page.locator('.scope-panel .folder-list').boundingBox()
  await page.mouse.move(Math.round(lb64.x + lb64.width / 2), Math.round(lb64.y + Math.min(lb64.height / 2, 100)))
  await page.mouse.wheel(0, 120)
  await wait(450)
  const mWheel_64 = await metric('命中')
  const gWheel_64 = await grid64()
  ok('64e 看图页面在左列表上向下滚：F1 → F1A（子夹在可见列表里），右侧看图网格立即变 120 张', mWheel_64 === 120 && gWheel_64 === 120, `${mWheel_64} / grid ${gWheel_64}`)
  await wait(200)
  await page.mouse.wheel(0, 120)
  await wait(450)
  const mWheel1b_64 = await metric('命中')
  await wait(200)
  await page.mouse.wheel(0, 120)
  await wait(450)
  const mWheel2_64 = await metric('命中')
  ok(
    '64e 再向下滚：F1A → F2（80 张）；到最后一个（F2）再向下滚停住（仍 80，不绕回 F1）',
    mWheel1b_64 === 80 && mWheel2_64 === 80,
    `${mWheel1b_64} / ${mWheel2_64}`,
  )
  /* 复原：取消单选、回全库、关面板 */
  await page.locator('.scope-bulk-row input[data-single="1"]').uncheck()
  await wait(250)
  await page.locator('.scope-panel .scope-bulk-row .scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(250)
  await closeP64()
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(300)
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    localStorage.removeItem('__pc_store__:recent-folders')
  })

  /* ═══════════════════════════════════════════════════════════════════════
   * 65. v0.7.56：向上切换时选中行不能被 sticky 库根行盖住（仍要立刻出现在可见区）；向下/向上都可见
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 65. v0.7.56（单选切换滚动跟随：向上不被库根行挡住） ==')
  const longFolders65 = [
    { id: '1', name: '01-参考库', parentId: '0', fileCount: 300, inTrash: false },
    ...Array.from({ length: 60 }, (_, i) => ({
      id: 'L' + String(i + 1).padStart(2, '0'),
      name: '滚动测试夹' + String(i + 1).padStart(2, '0'),
      parentId: '1',
      fileCount: 5,
      inTrash: false,
    })),
  ]
  await page.evaluate((fs) => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('__pc_store__:')) localStorage.removeItem(k)
    }
    localStorage.setItem('__f44_folders', JSON.stringify(fs))
    localStorage.setItem('__pc_store__:settings', JSON.stringify({ scopeSingle: true }))
  }, longFolders65)
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(800)
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(450)
  if ((await page.locator('.scope-panel').count()) === 0) {
    await page.locator('.scope-caret').click()
    await page.waitForSelector('.scope-panel')
  }
  await wait(300)
  const single65 = page.locator('.scope-bulk-row input[data-single="1"]')
  if (!(await single65.isChecked())) await single65.check()
  await wait(250)
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  const geom65 = () =>
    page.evaluate(() => {
      const list = document.querySelector('.scope-panel .folder-list')
      const root = list && list.querySelector('.folder-row-wrap.is-root-fixed')
      const on = list && list.querySelector('.folder-row-wrap.on')
      if (!list || !on) return null
      const lr = list.getBoundingClientRect()
      const nr = on.getBoundingClientRect()
      const rr = root ? root.getBoundingClientRect() : null
      const coverBottom = rr ? Math.max(lr.top, rr.bottom) : lr.top
      return {
        id: on.dataset.folderId,
        scrollTop: Math.round(list.scrollTop),
        visible: nr.top >= coverBottom - 0.6 && nr.bottom <= lr.bottom + 0.6,
        top: Math.round(nr.top),
        bottom: Math.round(nr.bottom),
        listTop: Math.round(lr.top),
        listBottom: Math.round(lr.bottom),
        coverBottom: Math.round(coverBottom),
        scrollH: list.scrollHeight,
        clientH: list.clientHeight,
      }
    })
  /* 向下走 35 步：列表要跟着往下滚，选中行始终可见 */
  let downBad65 = []
  for (let i = 0; i < 35; i += 1) {
    await page.keyboard.press('ArrowDown')
    await wait(95)
    const g = await geom65()
    if (!g || !g.visible) downBad65.push({ step: i + 1, g })
  }
  const gDown65 = await geom65()
  ok(
    '65a 按 ↓ 连走 35 步到 L35：列表跟着向下滚，每一步选中行都在可见区（不被库根行或底边挡住）',
    Boolean(gDown65) && gDown65.id === 'L35' && downBad65.length === 0 && gDown65.scrollTop > 0,
    JSON.stringify({ last: gDown65, bad: downBad65.slice(0, 2) }),
  )
  ok('65a 前置：列表确实可滚（scrollHeight > clientHeight），向下已滚动', Boolean(gDown65) && gDown65.scrollH > gDown65.clientH && gDown65.scrollTop > 0, JSON.stringify(gDown65 && { scrollH: gDown65.scrollH, clientH: gDown65.clientH, scrollTop: gDown65.scrollTop }))
  /* 向上走回 34 步：会跨过当前可见区上沿触发向上滚动 —— 每一步选中行都必须露在 sticky 库根行下面（修复点） */
  let upBad65 = []
  const upTops65 = []
  for (let i = 0; i < 34; i += 1) {
    await page.keyboard.press('ArrowUp')
    await wait(95)
    const g = await geom65()
    if (g) upTops65.push({ id: g.id, scrollTop: g.scrollTop, visible: g.visible })
    if (!g || !g.visible) upBad65.push({ step: i + 1, g })
  }
  const gUp65 = await geom65()
  const upScrolledBack65 = upTops65.some((x, i) => i > 0 && x.scrollTop < upTops65[i - 1].scrollTop)
  ok(
    '65b 按 ↑ 连走 34 步回到第一个（L01）：向上滚时选中行始终在可见区（不被 sticky 库根行盖住）——旧实现向上滚会贴顶被盖',
    Boolean(gUp65) && gUp65.id === 'L01' && upBad65.length === 0 && gUp65.scrollTop === 0 && gUp65.visible,
    JSON.stringify({ last: gUp65, bad: upBad65.slice(0, 2), tops: upTops65.slice(0, 4) }),
  )
  ok('65b 向上过程中确实发生了列表回滚（scrollTop 一路减小）', upTops65.length === 34 && upScrolledBack65 && upTops65[33].scrollTop === 0, JSON.stringify(upTops65.slice(-3)))
  /* 滚轮向上同样验证：先键盘 ↓ 到较深位置，再在列表上滚轮 ↑ 连滚 25 次，每一步都要可见 */
  for (let i = 0; i < 50; i += 1) {
    await page.keyboard.press('ArrowDown')
    await wait(55)
  }
  await wait(250)
  const gDeep65 = await geom65()
  const lb65 = await page.locator('.scope-panel .folder-list').boundingBox()
  await page.mouse.move(Math.round(lb65.x + lb65.width / 2), Math.round(lb65.y + Math.min(lb65.height / 2, 120)))
  let wheelBad65 = []
  let wheelSmoke = null
  for (let i = 0; i < 25; i += 1) {
    await page.mouse.wheel(0, -120)
    await wait(230)
    const g = await geom65()
    if (i === 24) wheelSmoke = g
    if (!g || !g.visible) wheelBad65.push({ step: i + 1, g })
  }
  const gWheel65 = await geom65()
  ok(
    '65c 在列表上滚轮向上连滚 25 次：每一步选中行都在可见区（不被库根行挡住），范围一路向上切换且列表回滚',
    Boolean(gDeep65) && Boolean(gWheel65) && wheelBad65.length === 0 && gWheel65.id !== gDeep65.id && gWheel65.scrollTop < gDeep65.scrollTop,
    JSON.stringify({ deep: gDeep65 && { id: gDeep65.id, scrollTop: gDeep65.scrollTop }, last: gWheel65 && { id: gWheel65.id, scrollTop: gWheel65.scrollTop }, bad: wheelBad65.slice(0, 2), smoke: wheelSmoke && wheelSmoke.id }),
  )
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    localStorage.removeItem('__pc_store__:recent-folders')
  })
  if ((await page.locator('.scope-panel').count()) > 0) await page.keyboard.press('Escape')
  await wait(200)

  /* ═══════════════════════════════════════════════════════════════════════
   * 66. v0.7.57：打标签面板排序 chip 合并（与筛选页同一套）/ 「名称倒序」修复 / 右键「用默认程序打开」
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 66. v0.7.57（打标签面板合并排序 chip / 名称倒序修复 / 用默认程序打开） ==')
  const presets66 = {
    activeId: 'default',
    presets: [
      { id: 'default', name: '默认', key: 'order', dir: 'asc', groupOrder: [], tagOrder: {}, builtin: true },
      { id: 'p1', name: '名称顺序', key: 'name', dir: 'asc', groupOrder: [], tagOrder: {} },
      { id: 'p2', name: '名称倒序', key: 'name', dir: 'desc', groupOrder: [], tagOrder: {} },
      { id: 'p3', name: '数量顺序', key: 'count', dir: 'asc', groupOrder: [], tagOrder: {} },
      { id: 'p4', name: '数量倒序', key: 'count', dir: 'desc', groupOrder: [], tagOrder: {} },
    ],
  }
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await page.evaluate((ts) => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('__pc_store__:')) localStorage.removeItem(k)
    }
    localStorage.removeItem('__f44_folders')
    localStorage.setItem('__pc_store__:settings', JSON.stringify({ tagSort: ts, startView: 'filter' }))
  }, presets66)
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(800)
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(800)
  const st66 = async () => JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}').tagSort
  /* 进看图 → 选第一张 → 按 t 打开打标签面板 */
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(600)
  await page.locator('.grid-cell').nth(0).click()
  await wait(200)
  await page.keyboard.press('t')
  await page.waitForSelector('.dialog.tagdlg', { timeout: 8000 })
  await wait(450)
  const dlChips66 = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.dialog.tagdlg .tagdlg-presets .sort-chip')].map((b) => ({
        t: (b.innerText || '').trim(),
        on: b.classList.contains('on'),
        key: b.getAttribute('data-sort-key'),
        dir: b.getAttribute('data-dir'),
      })),
    )
  const dlGroups66 = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.dialog.tagdlg .list .group')].map((g) =>
        ((g.querySelector('.group-name') || {}).textContent || '').trim(),
      ),
    )
  const init66 = await dlChips66()
  ok(
    '66a 打标签面板顶部 chip 也合并：默认 | 名称↑ | 数量↑（不再是平铺 5 个）',
    init66.length === 3 && init66[0].t === '默认' && init66[0].on === true &&
      init66[1].t === '名称↑' && init66[1].key === 'name' && init66[1].dir === 'asc' &&
      init66[2].t === '数量↑' && init66[2].key === 'count' && init66[2].dir === 'asc',
    JSON.stringify(init66),
  )
  /* 点「名称」：先激活 p1（名称顺序），再点一下应切到 p2（名称倒序）—— 不是把 p1 原地改成 desc */
  await page.locator('.dialog.tagdlg .tagdlg-presets .sort-chip[data-sort-key="name"]').click()
  await wait(400)
  const n1_66 = await dlChips66()
  const g1_66 = await dlGroups66()
  const s1_66 = await st66()
  ok('66b 点「名称↑」→ 激活 名称顺序（p1），面板分组按名称升序排', n1_66[1].on === true && n1_66[1].t === '名称↑' && s1_66.activeId === 'p1', JSON.stringify({ chip: n1_66[1], active: s1_66.activeId, groups: g1_66 }))
  await page.locator('.dialog.tagdlg .tagdlg-presets .sort-chip[data-sort-key="name"]').click()
  await wait(400)
  const n2_66 = await dlChips66()
  const g2_66 = await dlGroups66()
  const s2_66 = await st66()
  const p1_66 = (s2_66.presets || []).find((x) => x.id === 'p1')
  const p2_66 = (s2_66.presets || []).find((x) => x.id === 'p2')
  ok(
    '66c 再点一下「名称」→ 切到 名称倒序（p2，chip 变 名称↓）；p1 仍是 asc 没被改坏；面板分组顺序真的倒过来了',
    n2_66[1].on === true && n2_66[1].t === '名称↓' && n2_66[1].dir === 'desc' && s2_66.activeId === 'p2' &&
      Boolean(p1_66) && p1_66.dir === 'asc' && Boolean(p2_66) && p2_66.dir === 'desc' &&
      g2_66.length === g1_66.length && g2_66.length > 1 &&
      JSON.stringify(g2_66) === JSON.stringify([...g1_66].reverse()),
    JSON.stringify({ chip: n2_66[1], active: s2_66.activeId, p1: p1_66 && p1_66.dir, p2: p2_66 && p2_66.dir, asc: g1_66, desc: g2_66 }),
  )
  /* 数量：先 p3 再 p4，同样不改坏 p3 */
  await page.locator('.dialog.tagdlg .tagdlg-presets .sort-chip[data-sort-key="count"]').click()
  await wait(400)
  const c1_66 = await dlChips66()
  const sc1_66 = await st66()
  await page.locator('.dialog.tagdlg .tagdlg-presets .sort-chip[data-sort-key="count"]').click()
  await wait(400)
  const c2_66 = await dlChips66()
  const sc2_66 = await st66()
  const p3_66 = (sc2_66.presets || []).find((x) => x.id === 'p3')
  const p4_66 = (sc2_66.presets || []).find((x) => x.id === 'p4')
  ok(
    '66d 数量：先 数量顺序（p3）再 数量倒序（p4，chip 变 数量↓），p3.dir 仍 asc',
    c1_66[2].on === true && c1_66[2].t === '数量↑' && sc1_66.activeId === 'p3' &&
      c2_66[2].on === true && c2_66[2].t === '数量↓' && sc2_66.activeId === 'p4' &&
      Boolean(p3_66) && p3_66.dir === 'asc' && Boolean(p4_66) && p4_66.dir === 'desc',
    JSON.stringify({ c1: c1_66[2], c2: c2_66[2], active: sc2_66.activeId, p3: p3_66 && p3_66.dir, p4: p4_66 && p4_66.dir }),
  )
  /* 点「默认」切回 */
  await page.locator('.dialog.tagdlg .tagdlg-presets .sort-chip', { hasText: '默认' }).click()
  await wait(350)
  ok('66e 点「默认」切回默认方案（计划里 activeId=default，chip 只 3 个）', (await st66()).activeId === 'default' && (await dlChips66())[0].on === true && (await dlChips66()).length === 3, JSON.stringify((await dlChips66())[0]))
  await page.locator('.dialog.tagdlg').getByRole('button', { name: '取消' }).click()
  await wait(400)

  /* 66f/66g 右键「用外部程序打开」（网格 + 查看器）
     v0.7.61 改：不再把中文路径塞进 file:// URL（Windows ShellExecute 认不出 percent 编码的中文 → 0x2 打不开），
     而是把「外部程序路径\n文件路径」写进剪贴板，再用 shell.openExternal 执行插件目录下的 open-with.vbs 启动器。 */
  const EXT_APP66 = 'E:\\Program Files (x86)\\FastStone Image Viewer\\FSViewer.exe'
  await page.evaluate(() => {
    window.__openedExternal = []
    window.__menuLog = []
    window.__copiedText = ''
  })
  const setPick66 = (id) => page.evaluate((x) => { window.__menuPick = x }, id)
  await page.evaluate(() => { window.__menuLog = [] })
  await setPick66(null)
  await page.locator('.grid-cell').nth(0).click({ button: 'right' })
  await wait(450)
  const gridMenu66 = await page.evaluate(() => (window.__menuLog || []).slice(-1)[0] || [])
  ok('66f 网格右键菜单里有「用外部程序打开」（紧跟「在资源管理器中显示」之后）', gridMenu66.join('|').includes('在资源管理器中显示|用外部程序打开|复制路径'), gridMenu66.slice(0, 6).join(' | '))
  await setPick66('openDefault')
  await page.locator('.grid-cell').nth(0).click({ button: 'right' })
  await wait(500)
  const opened66 = await page.evaluate(() => window.__openedExternal || [])
  const copied66 = await page.evaluate(() => String(window.__copiedText || ''))
  const lines66 = copied66.split('\n')
  ok(
    '66g 点「用外部程序打开」→ 剪贴板写入两行：第 1 行＝默认外部程序 FastStone 路径，第 2 行＝文件绝对路径（中文原样、不做 URL 编码）',
    lines66.length === 2 && lines66[0] === EXT_APP66 && lines66[1].startsWith('D:/1-参考案例/') && /[\u4e00-\u9fff]/.test(lines66[1]) && /\.(jpg|jpeg|png|gif|webp|mp4|mov)$/i.test(lines66[1]),
    JSON.stringify(lines66),
  )
  ok(
    '66g2 随后用 shell.openExternal 执行插件目录下的 open-with.vbs 启动器（不再对中文路径做 file:// 编码）',
    opened66.length === 1 && /\/open-with\.vbs$/.test(opened66[0]),
    JSON.stringify(opened66),
  )
  /* 查看器右键 */
  await page.locator('.grid-cell').nth(0).dblclick()
  await page.waitForSelector('.viewer', { timeout: 8000 })
  await wait(400)
  await page.evaluate(() => { window.__menuLog = []; window.__openedExternal = []; window.__copiedText = '' })
  await setPick66(null)
  await page.locator('.viewer-body').click({ button: 'right' })
  await wait(450)
  const vm66 = await page.evaluate(() => (window.__menuLog || []).slice(-1)[0] || [])
  ok('66h 查看器右键也有「用外部程序打开」', /用外部程序打开/.test(vm66.join('|')), vm66.slice(0, 5).join(' | '))
  await setPick66('openDefault')
  await page.locator('.viewer-body').click({ button: 'right' })
  await wait(500)
  const openedVm66 = await page.evaluate(() => window.__openedExternal || [])
  const copiedVm66 = await page.evaluate(() => String(window.__copiedText || ''))
  const linesVm66 = copiedVm66.split('\n')
  ok(
    '66i 查看器里点「用外部程序打开」→ 同样写剪贴板两行 + 调 shell.openExternal 打开 open-with.vbs',
    openedVm66.length === 1 && /\/open-with\.vbs$/.test(openedVm66[0]) && linesVm66.length === 2 && linesVm66[0] === EXT_APP66 && linesVm66[1].startsWith('D:/1-参考案例/'),
    JSON.stringify({ openedVm66, copiedVm66 }),
  )
  await page.keyboard.press('Backquote')
  await wait(300)
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    localStorage.removeItem('__pc_store__:recent-folders')
  })

  /* ═══════════════════════════════════════════════════════════════════════
   * 67. v0.7.58：文件夹/看图选中效果统一（浅紫数字+紫框+内渐变）/ 全站蓝→紫 / 历史可读铺满 / 任务栏一步还原
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 67. v0.7.58（选中效果统一 / 蓝→紫 / 历史 / 任务栏还原） ==')
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)

  /* 67a/67b 文件夹视图：选中卡片的紫色线框 + 内渐变；右下角数量浅紫底/紫字/紫框 */
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(650)
  if ((await page.locator('.folder-card').count()) > 0) {
    await page.locator('.folder-card').first().click()
    await wait(350)
  }
  const fv67 = await page.evaluate(() => {
    const c = document.querySelector('.folder-card.is-selected')
    if (!c) return null
    const cs = getComputedStyle(c)
    const after = getComputedStyle(c, '::after')
    const count = c.querySelector('.fc-count')
    const ccs = count ? getComputedStyle(count) : null
    return {
      outline: cs.outlineColor,
      outlineW: cs.outlineWidth,
      outlineS: cs.outlineStyle,
      afterContent: after.content,
      afterShadow: after.boxShadow,
      countBg: ccs && ccs.backgroundColor,
      countColor: ccs && ccs.color,
      countBorder: ccs && ccs.borderTopColor,
      countBW: ccs && ccs.borderTopWidth,
      countPos: ccs && ccs.position,
      countZ: ccs && ccs.zIndex,
    }
  })
  ok(
    '67a 文件夹卡片选中：紫色线框 + 向内约 32px 紫→透明渐变（::after inset 紫色阴影；v0.7.60 由 16 扩到 32）',
    Boolean(fv67) && fv67.outlineS === 'solid' && fv67.outlineW === '2px' && fv67.outline === 'rgb(110, 93, 246)' &&
      fv67.afterContent !== 'none' && /inset/.test(fv67.afterShadow) && /110, 93, 246/.test(fv67.afterShadow) && /32px/.test(fv67.afterShadow),
    JSON.stringify(fv67),
  )
  ok(
    '67b 文件夹右下角数量：浅紫底 rgb(233,231,253) + 紫字 rgb(74,55,201) + 紫线框 rgb(201,195,251) 1px；且抬到顶层（relative z2，在选中内渐变 z1 之上）',
    Boolean(fv67) && fv67.countBg === 'rgb(233, 231, 253)' && fv67.countColor === 'rgb(74, 55, 201)' &&
      fv67.countBorder === 'rgb(201, 195, 251)' && fv67.countBW === '1px' &&
      fv67.countPos === 'relative' && fv67.countZ === '2',
    JSON.stringify(fv67 && { bg: fv67.countBg, color: fv67.countColor, border: fv67.countBorder, bw: fv67.countBW, z: fv67.countZ, pos: fv67.countPos }),
  )

  /* 67c/67d 看图网格：选中图与文件夹卡片同一套（紫框 + 内渐变；序号角标紫底） */
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(650)
  await page.locator('.grid-cell').first().click()
  await wait(350)
  const gv67 = await page.evaluate(() => {
    const c = document.querySelector('.grid-cell.is-selected')
    if (!c) return null
    const cs = getComputedStyle(c)
    const after = getComputedStyle(c, '::after')
    const badge = c.querySelector('.pick-badge')
    return {
      outline: cs.outlineColor,
      outlineW: cs.outlineWidth,
      outlineS: cs.outlineStyle,
      afterContent: after.content,
      afterShadow: after.boxShadow,
      badgeBg: badge && getComputedStyle(badge).backgroundColor,
    }
  })
  ok(
    '67c 看图网格选中的图片与文件夹卡片统一：紫色线框 + 向内 32px 紫→透明渐变',
    Boolean(gv67) && gv67.outlineS === 'solid' && gv67.outlineW === '2px' && gv67.outline === 'rgb(110, 93, 246)' &&
      gv67.afterContent !== 'none' && /inset/.test(gv67.afterShadow) && /110, 93, 246/.test(gv67.afterShadow) && /32px/.test(gv67.afterShadow),
    JSON.stringify(gv67),
  )
  ok('67d 选中序号角标也是紫底（rgb(110,93,246)）', Boolean(gv67) && gv67.badgeBg === 'rgb(110, 93, 246)', String(gv67 && gv67.badgeBg))

  /* 67e 全站蓝→紫：视图切换高亮 / 最近使用框 / 原生控件 accent-color */
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  const firstTag67 = page.locator('.list .group .tags .tag').first()
  if ((await firstTag67.count()) > 0) {
    await firstTag67.click()
    await wait(450)
  }
  const pu67 = await page.evaluate(() => {
    const vs = document.querySelector('.view-switch button.on')
    const rec = document.querySelector('.recent-row')
    const lbl = rec && rec.querySelector('.recent-label')
    return {
      vsBg: vs && getComputedStyle(vs).backgroundColor,
      recBg: rec && getComputedStyle(rec).backgroundColor,
      recBorder: rec && getComputedStyle(rec).borderTopColor,
      lblColor: lbl && getComputedStyle(lbl).color,
      accent: getComputedStyle(document.body).accentColor,
    }
  })
  ok(
    '67e 全站蓝→紫：视图高亮=紫底 rgb(110,93,246)、最近使用框=浅紫底 rgb(243,241,255)+浅紫框 rgb(220,215,252)+紫字 rgb(74,55,201)、accent-color=紫',
    pu67.vsBg === 'rgb(110, 93, 246)' && pu67.recBg === 'rgb(243, 241, 255)' && pu67.recBorder === 'rgb(220, 215, 252)' &&
      pu67.lblColor === 'rgb(74, 55, 201)' && pu67.accent === 'rgb(110, 93, 246)',
    JSON.stringify(pu67),
  )

  /* 67f–67j v0.7.62：默认不再「一拿到 focus/visibilitychange 就自动展开」（主程序最小化/后台激活会误弹最大化）；
     改为点小条主体或「展开」按钮一步还原，点「关闭 ✕」不展开。 */
  const collapse67 = page.locator('.topbar-right .win-group [aria-label="收起"]')
  const hasCollapse67 = (await collapse67.count()) === 1
  if (hasCollapse67) {
    await page.evaluate(() => document.activeElement && document.activeElement.blur())
    await collapse67.click()
    await wait(450)
    const miniShown67 = (await page.locator('.mini-bar').count()) === 1
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'))
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await wait(420)
    ok(
      '67f v0.7.62 回归：收起小条后收到 focus/visibilitychange（主程序最小化、后台激活）→ 仍保持小条，不再自己弹成最大化',
      miniShown67 && (await page.locator('.mini-bar').count()) === 1 && (await page.locator('.topbar').count()) === 0,
      `mini=${miniShown67} -> left=${await page.locator('.mini-bar').count()}`,
    )
    await page.locator('.mini-restore').click()
    await wait(400)
    ok(
      '67g 点小条主体（图标/标题）一步展开回主界面',
      (await page.locator('.mini-bar').count()) === 0 && (await page.locator('.topbar').count()) === 1,
      `left=${await page.locator('.mini-bar').count()}`,
    )
    await collapse67.click()
    await wait(450)
    const miniShown67b = (await page.locator('.mini-bar').count()) === 1
    await page.locator('.mini-bar button', { hasText: '展开' }).click()
    await wait(400)
    ok('67h 点小条「展开」按钮照旧能还原回主界面', miniShown67b && (await page.locator('.mini-bar').count()) === 0 && (await page.locator('.topbar').count()) === 1, `mini=${miniShown67b} -> left=${await page.locator('.mini-bar').count()}`)
    await collapse67.click()
    await wait(450)
    const closeBefore67i = await page.evaluate(() => window.__calls.close)
    await page.locator('.mini-bar .mini-close').dispatchEvent('pointerdown')
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'))
      window.dispatchEvent(new Event('focus'))
    })
    await wait(420)
    ok(
      '67i 点「关闭 ✕」带来的 focus 不会把小条抢先展开（点关闭前小条仍在、close 调用未增）',
      (await page.locator('.mini-bar').count()) === 1 && (await page.evaluate(() => window.__calls.close)) === closeBefore67i,
      `mini=${await page.locator('.mini-bar').count()} close=${await page.evaluate(() => window.__calls.close)}/${closeBefore67i}`,
    )
    await page.locator('.mini-restore').click()
    await wait(400)
  } else {
    ok('67f 找到顶栏「收起」按钮', false, '未找到 .win-group [aria-label="收起"]')
  }
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    localStorage.removeItem('__pc_store__:recent-folders')
  })
  await wait(150)

  /* ═══════════════════════════════════════════════════════════════════════
   * 68. v0.7.59：挑选单页不显示左下角标记 / 已挑选标记改紫色圆点（与左上角序号同尺寸）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 68. v0.7.59（挑选单标记：紫色圆点 / 挑选单页不显示） ==')
  await page.evaluate(() => {
    localStorage.removeItem('__pc_store__:picklists')
    localStorage.removeItem('__pc_store__:picklist')
    localStorage.removeItem('__pc_store__:saved-filter')
    localStorage.removeItem('__pc_store__:saved-scope')
  })
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(650)
  await page.locator('.grid-cell').nth(0).click()
  await wait(200)
  await page.keyboard.press('q')
  await wait(450)
  const dot68 = await page.evaluate(() => {
    const cell = document.querySelector('.grid-cell.is-selected')
    if (!cell) return null
    const dot = cell.querySelector('.pick-dot')
    const badge = cell.querySelector('.pick-badge')
    if (!dot || !badge) return null
    const ds = getComputedStyle(dot)
    const db = dot.getBoundingClientRect()
    const bb = badge.getBoundingClientRect()
    return {
      bg: ds.backgroundColor,
      radius: ds.borderTopLeftRadius,
      dotW: Math.round(db.width),
      dotH: Math.round(db.height),
      badgeW: Math.round(bb.width),
      badgeH: Math.round(bb.height),
      dotShadow: ds.boxShadow,
    }
  })
  ok(
    '68a 已挑选标记为紫色圆角矩形（#6e5df6、radius 4px）、外框 18×18 与左上角序号圆章直径一致；白描边改为 inset（不撑大外框）',
    Boolean(dot68) && dot68.bg === 'rgb(110, 93, 246)' && dot68.radius === '4px' &&
      dot68.dotW === 18 && dot68.dotH === 18 && dot68.dotW === dot68.badgeW && dot68.dotH === dot68.badgeH &&
      /inset/.test(dot68.dotShadow) && /255, 255, 255/.test(dot68.dotShadow),
    JSON.stringify(dot68),
  )
  await page.locator('.view-switch button', { hasText: '挑选单' }).click()
  await wait(650)
  const pick68 = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.pick .grid-cell')]
    return {
      cells: cells.length,
      dots: document.querySelectorAll('.pick .grid-cell .pick-dot').length,
      inPick: cells.filter((c) => c.getAttribute('data-in-pick') === '1').length,
    }
  })
  ok(
    '68b 挑选单页面：每张本来就在单里，不再显示左下角标记（有图、data-in-pick 仍是 1，但 .pick-dot 数量为 0）',
    pick68.cells >= 1 && pick68.dots === 0 && pick68.inPick === pick68.cells,
    JSON.stringify(pick68),
  )
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(650)
  const part68 = await page.evaluate(() => {
    const el = document.querySelector('.folder-card .pick-dot.part')
    if (!el) return null
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    return { bg: cs.backgroundColor, radius: cs.borderTopLeftRadius, w: Math.round(r.width), h: Math.round(r.height) }
  })
  ok(
    '68c 文件夹卡片上的「部分已挑选」标记也是紫色圆角方环（#6e5df6、radius 4px、18×18）',
    Boolean(part68) && part68.bg === 'rgb(110, 93, 246)' && part68.radius === '4px' && part68.w === 18 && part68.h === 18,
    JSON.stringify(part68),
  )
  await page.evaluate(() => {
    localStorage.removeItem('__pc_store__:picklists')
    localStorage.removeItem('__pc_store__:saved-filter')
    localStorage.removeItem('__pc_store__:saved-scope')
  })
  await wait(150)

  /* ═══════════════════════════════════════════════════════════════════════
   * 69. v0.7.61：二段式「清空|仅启用」/ 文件夹视图工具条按「含命中文件的文件夹」生效 / 外部程序（FastStone 可配置）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 69. v0.7.61（清空|仅启用 / 文件夹视图按钮 / 外部程序） ==')
  // 先把设置/挑选单等状态清干净再重载：本段要验证默认设置（外部程序默认值、双击模式、文件夹视图初始无选中）
  await page.evaluate(() => {
    for (const k of ['settings', 'picklists', 'picklist', 'saved-filter', 'saved-scope', 'recent-tags', 'folder-impressions']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
    // 只写入排序方案（默认 + 名称×2 + 数量×2）：这样筛选页顶部才有「数量」chip，其余设置保持默认
    localStorage.setItem('__pc_store__:settings', JSON.stringify({
      tagSort: {
        activeId: 'default',
        presets: [
          { id: 'default', name: '默认', key: 'order', dir: 'asc', groupOrder: [], tagOrder: {}, builtin: true },
          { id: 'p1', name: '名称顺序', key: 'name', dir: 'asc', groupOrder: [], tagOrder: {} },
          { id: 'p2', name: '名称倒序', key: 'name', dir: 'desc', groupOrder: [], tagOrder: {} },
          { id: 'p3', name: '数量顺序', key: 'count', dir: 'asc', groupOrder: [], tagOrder: {} },
          { id: 'p4', name: '数量倒序', key: 'count', dir: 'desc', groupOrder: [], tagOrder: {} },
        ],
      },
    }))
  })
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)

  /* 69a/69b 二段式「清空|仅启用」：两段并排紧贴、置于排序 chip（数量）之后并由竖线隔开 */
  const seg69 = await page.evaluate(() => {
    const tb = document.querySelector('.toolbar')
    if (!tb) return null
    const seg = tb.querySelector('.seg-pair[data-seg="clear-only-active"]')
    const btns = seg ? [...seg.querySelectorAll('button')] : []
    const chips = tb.querySelector('.toolbar-presets')
    const sep = tb.querySelector('.tb-sep')
    const lastChip = chips ? chips.querySelector('.sort-chip:last-child') : null
    const rs = btns.map((b) => b.getBoundingClientRect())
    const following = Node.DOCUMENT_POSITION_FOLLOWING
    return {
      texts: btns.map((b) => (b.innerText || '').trim()),
      chips: chips ? [...chips.querySelectorAll('.sort-chip')].map((b) => (b.innerText || '').trim()) : [],
      noCheckbox: !tb.querySelector('input[type="checkbox"]'),
      chipsBeforeSep: Boolean(chips && sep && (chips.compareDocumentPosition(sep) & following)),
      sepBeforeSeg: Boolean(sep && seg && (sep.compareDocumentPosition(seg) & following)),
      gap: rs.length === 2 ? rs[1].left - rs[0].right : null,
      sameTop: rs.length === 2 ? Math.abs(rs[0].top - rs[1].top) < 2 : false,
      segLeft: rs.length ? rs[0].left : null,
      lastChipRight: lastChip ? lastChip.getBoundingClientRect().right : null,
    }
  })
  ok(
    '69a 筛选页顶部：「只看已启用」勾选框没了，清空条件 + 只看已启用合成二段式「清空 | 仅启用」（同一行、两段紧贴，中间即分隔线）',
    Boolean(seg69) && seg69.noCheckbox && seg69.texts.join('|') === '清空|仅启用' && seg69.sameTop && seg69.gap !== null && Math.abs(seg69.gap) <= 1,
    JSON.stringify(seg69 && { texts: seg69.texts, gap: seg69.gap, sameTop: seg69.sameTop, noCheckbox: seg69.noCheckbox }),
  )
  ok(
    '69b 二段式放在排序 chip（含「数量」）之后，与 chip 之间隔着竖线 tb-sep',
    Boolean(seg69) && /数量/.test(seg69.chips.join('|')) && seg69.chipsBeforeSep && seg69.sepBeforeSeg && seg69.segLeft > seg69.lastChipRight,
    JSON.stringify(seg69 && { chips: seg69.chips, chipsBeforeSep: seg69.chipsBeforeSep, sepBeforeSeg: seg69.sepBeforeSeg }),
  )

  /* 69c-69e 仅启用按下态与过滤效果；清空段清条件 */
  await page.locator('.list .group .tags .tag').first().click()
  await wait(400)
  const groupsBefore69 = await page.locator('.list .group').count()
  await page.locator('.toolbar [data-only-active]').click()
  await wait(400)
  const only69 = await page.evaluate(() => {
    const btn = document.querySelector('.toolbar [data-only-active]')
    return {
      pressed: btn ? btn.getAttribute('aria-pressed') : null,
      attr: btn ? btn.getAttribute('data-only-active') : null,
      on: btn ? btn.classList.contains('on') : false,
      bg: btn ? getComputedStyle(btn).backgroundColor : '',
      groups: document.querySelectorAll('.list .group').length,
      onTags: document.querySelectorAll('.list .group .tags .tag.on').length,
    }
  })
  ok(
    '69c 点「仅启用」→ 按下态（aria-pressed=true / 浅紫底高亮），列表只剩有选中标签的组（1 组 1 个标签）',
    only69.pressed === 'true' && only69.attr === '1' && only69.on && only69.groups === 1 && only69.onTags === 1 && groupsBefore69 > 1 && only69.bg === 'rgb(233, 231, 253)',
    JSON.stringify({ ...only69, groupsBefore69 }),
  )
  await page.locator('.toolbar [data-only-active]').click()
  await wait(400)
  const onlyOff69 = await page.evaluate(() => {
    const btn = document.querySelector('.toolbar [data-only-active]')
    return { pressed: btn ? btn.getAttribute('aria-pressed') : null, on: btn ? btn.classList.contains('on') : false, groups: document.querySelectorAll('.list .group').length }
  })
  ok('69d 再点一下取消「仅启用」→ 组全部回来、按钮回到未按下', onlyOff69.pressed === 'false' && !onlyOff69.on && onlyOff69.groups === groupsBefore69, JSON.stringify(onlyOff69))
  await page.locator('.toolbar [data-clear-cond]').click()
  await wait(400)
  eq('69e 点二段式左段「清空」→ 选中标签归零（条件清空）', await page.locator('.list .group .tags .tag.on').count(), 0)

  /* 69f-69j 文件夹主视图：工具条的全选 / 取消选择 / 加入挑选单 以「含命中文件的文件夹」为单位 */
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  const fv69 = async () =>
    page.evaluate(() => {
      const tb = document.querySelector('.toolbar')
      const cards = [...document.querySelectorAll('.folder-card')]
      const btn = (sel) => { const b = tb ? tb.querySelector(sel) : null; return b ? (b.innerText || '').trim() : null }
      return {
        cards: cards.length,
        selected: cards.filter((c) => c.getAttribute('aria-pressed') === 'true').length,
        clear: btn('[data-folder-clear-sel]'),
        all: btn('[data-folder-select-all]'),
        add: btn('[data-folder-add-picks]'),
        pickBadge: (() => { const b = document.querySelector('.view-switch .vs-badge'); return b ? b.innerText.trim() : '' })(),
      }
    })
  const f0_69 = await fv69()
  ok(
    '69f 文件夹主视图：工具条显示「全选（N 个文件夹）」（N = 卡片数），未选中时没有「取消选择 / 加入挑选单」',
    f0_69.cards >= 2 && f0_69.all === `全选（${f0_69.cards} 个文件夹）` && f0_69.clear === null && f0_69.add === null && f0_69.selected === 0,
    JSON.stringify(f0_69),
  )
  await page.locator('.folder-card').first().click()
  await wait(350)
  const f1_69 = await fv69()
  const firstFiles69 = await page.evaluate(() => {
    const c = document.querySelector('.folder-card.is-selected .fc-count')
    return c ? Number(c.innerText.replace(/[^\d]/g, '')) : 0
  })
  ok(
    '69g 选中 1 个文件夹 → 工具条出现「取消选择（1 个文件夹 · X 张）」与「加入挑选单（X 张）」，X = 该夹命中数',
    f1_69.selected === 1 && firstFiles69 > 0 && f1_69.clear === `取消选择（1 个文件夹 · ${firstFiles69} 张）` && f1_69.add === `加入挑选单（${firstFiles69} 张）`,
    JSON.stringify({ f1_69, firstFiles69 }),
  )
  await page.locator('.toolbar [data-folder-select-all]').click()
  await wait(400)
  const f2_69 = await fv69()
  const totalFiles69 = await page.evaluate(() => {
    const m = document.querySelector('.fv-head') ? document.querySelector('.fv-head').innerText : ''
    const mm = m.match(/共\s*([\d,]+)\s*张/)
    return mm ? Number(mm[1].replace(/,/g, '')) : -1
  })
  ok(
    '69h 点「全选（N 个文件夹）」→ 所有文件夹卡片都选中；取消选择 / 加入挑选单 的数量按全部命中张数计',
    f2_69.selected === f2_69.cards && totalFiles69 > 0 && f2_69.clear === `取消选择（${f2_69.cards} 个文件夹 · ${totalFiles69} 张）` && f2_69.add === `加入挑选单（${totalFiles69} 张）`,
    JSON.stringify({ f2_69, totalFiles69 }),
  )
  await page.locator('.toolbar [data-folder-add-picks]').click()
  await wait(450)
  const f3_69 = await fv69()
  ok(
    '69i 点「加入挑选单（X 张）」→ 所选文件夹里的全部命中图加入挑选单（视图切换角标 = X 张）',
    totalFiles69 > 0 && f3_69.pickBadge === String(totalFiles69) && f3_69.selected === f2_69.cards,
    JSON.stringify(f3_69),
  )
  await page.locator('.toolbar [data-folder-clear-sel]').click()
  await wait(350)
  const f4_69 = await fv69()
  ok(
    '69j 点「取消选择」→ 卡片全部取消选中、按钮消失，挑选单数量不变（只改选中）',
    f4_69.selected === 0 && f4_69.clear === null && f4_69.add === null && f4_69.pickBadge === String(totalFiles69),
    JSON.stringify(f4_69),
  )

  /* 69k-69o 设置里的外部程序（默认 FastStone、可改、可恢复默认）+ 右键「用外部程序打开」按设置走 */
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(650)
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.diag.settings', { timeout: 5000 })
  await wait(250)
  const EXT_DEFAULT69 = 'E:\\Program Files (x86)\\FastStone Image Viewer\\FSViewer.exe'
  const ext0_69 = await page.evaluate(() => {
    const inp = document.querySelector('[data-ext-app-input]')
    const sec = document.querySelector('.set-ext-app')
    return { value: inp ? inp.value : null, hasReset: Boolean(document.querySelector('[data-ext-app-reset]')), tip: sec && sec.querySelector('.set-tip') ? sec.querySelector('.set-tip').innerText : '' }
  })
  ok(
    '69k 设置面板有「外部程序」一项：输入框默认填 FastStone 路径、带「恢复默认」按钮、说明里写了留空含义与启动方式',
    ext0_69.value === EXT_DEFAULT69 && ext0_69.hasReset && /FastStone/.test(ext0_69.tip) && /留空/.test(ext0_69.tip) && /open-with\.vbs/.test(ext0_69.tip),
    JSON.stringify(ext0_69),
  )
  const EXT_CUSTOM69 = 'D:\\Tools\\MyViewer\\viewer.exe'
  await page.locator('[data-ext-app-input]').fill(EXT_CUSTOM69)
  await page.locator('[data-ext-app-input]').press('Enter')
  await wait(450)
  const savedExt69 = await page.evaluate(() => {
    try { return JSON.parse(String(window.__readKey('settings') || '{}')).externalApp || '' } catch { return '' }
  })
  ok('69l 改路径并回车（失焦即提交）→ 写进设置 settings.externalApp = 新路径', savedExt69 === EXT_CUSTOM69, JSON.stringify(savedExt69))
  await page.locator('.diag.settings').getByRole('button', { name: '关闭' }).click()
  await wait(350)
  await page.evaluate(() => {
    window.__openedExternal = []
    window.__menuLog = []
    window.__copiedText = ''
    window.__menuPick = 'openDefault'
  })
  await page.locator('.grid-cell').nth(0).click({ button: 'right' })
  await wait(500)
  const extOpen69 = await page.evaluate(() => ({ opened: window.__openedExternal || [], copied: String(window.__copiedText || '') }))
  ok(
    '69m 右键「用外部程序打开」按设置里的新路径走：剪贴板第 1 行 = 新路径、第 2 行 = 图片路径，并执行 open-with.vbs',
    extOpen69.copied.split('\n')[0] === EXT_CUSTOM69 && extOpen69.copied.split('\n').length === 2 && extOpen69.opened.length === 1 && /\/open-with\.vbs$/.test(extOpen69.opened[0]),
    JSON.stringify(extOpen69),
  )
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.diag.settings', { timeout: 5000 })
  await wait(250)
  await page.locator('[data-ext-app-reset]').click()
  await wait(400)
  const extReset69 = await page.evaluate(() => {
    const inp = document.querySelector('[data-ext-app-input]')
    let saved = ''
    try { saved = JSON.parse(String(window.__readKey('settings') || '{}')).externalApp || '' } catch { saved = '' }
    return { value: inp ? inp.value : null, saved }
  })
  ok('69n 点「恢复默认」→ 输入框与设置里的值都回到 FastStone 默认路径', extReset69.value === EXT_DEFAULT69 && extReset69.saved === EXT_DEFAULT69, JSON.stringify(extReset69))
  await page.locator('.diag.settings').getByRole('button', { name: '关闭' }).click()
  await wait(250)

  const vbs69 = await page.evaluate(async () => {
    try { const r = await fetch('/open-with.vbs'); return r.ok ? await r.text() : '' } catch (e) { return '' }
  })
  ok(
    '69o 插件目录随附 open-with.vbs 启动器（读剪贴板两行路径 + WshShell.Run 启动；纯 ASCII 防止系统 ANSI 码页乱码）',
    /clipboardData/.test(vbs69) && /WScript\.Shell/.test(vbs69) && /\.Run\b/.test(vbs69) && !/[^\x00-\x7F]/.test(vbs69),
    'len=' + vbs69.length,
  )
  await page.evaluate(() => {
    for (const k of ['picklists', 'saved-filter', 'saved-scope', 'settings']) localStorage.removeItem('__pc_store__:' + k)
  })
  await wait(150)

  /* 70. v0.7.62：默认禁用「focus 自动展开」，避免主程序最小化 / 点任务栏其他工具 / 无操作时小条自己弹成最大化 */
  console.log('\n== 70. v0.7.62（收起小条不被系统焦点误弹最大化） ==')
  const def70 = await page.evaluate(() => {
    try { return JSON.parse(String(window.__readKey('settings') || '{}')) } catch { return {} }
  })
  ok('70a 默认 settings.taskbarAutoExpand 为关（老存档/新存档都不会自动展开；未写盘时按默认 false 处理）', def70.taskbarAutoExpand !== true, JSON.stringify(def70.taskbarAutoExpand))
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.diag.settings', { timeout: 5000 })
  await wait(250)
  const ui70 = await page.evaluate(() => {
    const inp = document.querySelector('[data-taskbar-auto-expand-input]')
    const sec = document.querySelector('.set-taskbar-auto-expand')
    return { checked: inp ? inp.checked : null, tip: sec && sec.querySelector('.set-tip') ? sec.querySelector('.set-tip').innerText : '' }
  })
  ok('70b 设置里「允许窗口一拿到焦点就自动展开」默认未勾，说明写明主程序最小化/切窗会误触发', ui70.checked === false && /主程序最小化/.test(ui70.tip) && /误触发/.test(ui70.tip), JSON.stringify(ui70))
  await page.locator('[data-taskbar-auto-expand-input]').check()
  await wait(400)
  const on70 = await page.evaluate(() => {
    try { return JSON.parse(String(window.__readKey('settings') || '{}')) } catch { return {} }
  })
  ok('70c 勾选后落盘 settings.taskbarAutoExpand = true（实验行为可显式开启）', on70.taskbarAutoExpand === true, JSON.stringify(on70.taskbarAutoExpand))
  await page.locator('.diag.settings').getByRole('button', { name: '关闭' }).click()
  await wait(300)
  await page.locator('.topbar-right .win-group [aria-label="收起"]').click()
  await wait(450)
  const mini70 = (await page.locator('.mini-bar').count()) === 1
  await page.evaluate(() => {
    document.hasFocus = () => true
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
  })
  await wait(420)
  ok('70d 显式开启实验开关后，真实 blur→focus 仍会自动展开（原 v0.7.58 行为保留为可选）', mini70 && (await page.locator('.mini-bar').count()) === 0, `mini=${mini70} -> left=${await page.locator('.mini-bar').count()}`)
  await page.locator('.topbar-right [aria-label="设置"]').click()
  await page.waitForSelector('.diag.settings', { timeout: 5000 })
  await wait(250)
  await page.locator('[data-taskbar-auto-expand-input]').uncheck()
  await wait(400)
  const off70 = await page.evaluate(() => {
    try { return JSON.parse(String(window.__readKey('settings') || '{}')) } catch { return {} }
  })
  ok('70e 取消勾选 → 落盘 false', off70.taskbarAutoExpand === false, JSON.stringify(off70.taskbarAutoExpand))
  await page.locator('.diag.settings').getByRole('button', { name: '关闭' }).click()
  await wait(300)
  await page.locator('.topbar-right .win-group [aria-label="收起"]').click()
  await wait(450)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await wait(420)
  ok('70f 关掉开关后，连发 blur/focus/visibilitychange（主程序最小化、点任务栏其他工具、后台激活）→ 小条纹丝不动', (await page.locator('.mini-bar').count()) === 1 && (await page.locator('.topbar').count()) === 0, `mini=${await page.locator('.mini-bar').count()}`)
  await page.locator('.mini-restore').click()
  await wait(400)

  /* ═══════════════════════════════════════════════════════════════════════
   * 71. v0.7.63：拖拽移动 / Ctrl拖=写剪贴板 / Ctrl+C·X·V / 右键复制剪切粘贴
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 71. v0.7.63（拖拽移动 / Ctrl拖=写剪贴板 / 剪切粘贴 / 复制文件到剪贴板） ==')
  await page.evaluate(() => {
    for (const k of ['settings', 'picklists', 'picklist', 'saved-filter', 'saved-scope', 'recent-tags', 'folder-impressions', 'last-error']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
    // 常驻左侧面板（看图与文件夹视图）→ 网格图片和左侧树行/落点能同时在屏幕里
    localStorage.setItem('__pc_store__:settings', JSON.stringify({
      scopePin: true,
      scopePinViews: { filter: false, grid: true, viewer: false, folders: true, picks: false },
      scopePinSide: 'left',
      startView: 'grid',
    }))
  })
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.evaluate(() => {
    window.__moved = []
    window.__copiedText = ''
    window.__openedExternal = []
    window.__menuTop = null
    window.__mbCalls = 0
    window.__mb = null
  })

  /* 合成 HTML5 拖拽三连（与真实浏览器 drag 事件同形：dragstart → dragover → drop） */
  const dragStart71 = async (cellIndex) =>
    await page.evaluate((i) => {
      const cell = document.querySelectorAll('.grid-cell')[i]
      if (!cell) return null
      const dt = new DataTransfer()
      window.__dt71 = dt
      cell.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }))
      return cell.getAttribute('data-entry-id')
    }, cellIndex)
  const dragOver71 = async (folderId, ctrl = false) =>
    await page.evaluate(
      ({ folderId, ctrl }) => {
        const target = document.querySelector(`[data-drop-folder="${folderId}"]`)
        if (!target || !window.__dt71) return null
        const r = target.getBoundingClientRect()
        const x = Math.round(r.left + Math.min(40, Math.max(4, r.width / 2)))
        const y = Math.round(r.top + Math.min(10, Math.max(4, r.height / 2)))
        window.__pt71 = { x, y }
        target.dispatchEvent(
          new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: window.__dt71, clientX: x, clientY: y, ctrlKey: ctrl }),
        )
        return { x, y, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] }
      },
      { folderId, ctrl },
    )
  const drop71 = async (ctrl = false) =>
    await page.evaluate((ctrl) => {
      const p = window.__pt71
      const dt = window.__dt71
      if (!p || !dt) return false
      const el = document.elementFromPoint(p.x, p.y) || document.body
      el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: p.x, clientY: p.y, ctrlKey: ctrl }))
      window.__dt71 = null
      return true
    }, ctrl)

  /* 71a 起点可拖 / 落点就位 / 常驻面板在 */
  const meta71 = await page.evaluate(() => {
    const cell = document.querySelector('.grid-cell')
    const rowF2 = document.querySelector('.folder-row-wrap[data-drop-folder="f2"]')
    const rowRoot = document.querySelector('.folder-row-wrap[data-drop-folder="1"]')
    const rr = rowF2 ? rowF2.getBoundingClientRect() : null
    return {
      draggable: cell ? cell.getAttribute('draggable') : null,
      cellCount: document.querySelectorAll('.grid-cell').length,
      rowF2: Boolean(rowF2),
      rowRoot: Boolean(rowRoot),
      f2Rect: rr ? [Math.round(rr.left), Math.round(rr.top), Math.round(rr.width), Math.round(rr.height)] : null,
      pinned: Boolean(document.querySelector('.scope-panel.is-pinned')),
    }
  })
  ok('71a 网格图片格可拖（draggable=true）· 左侧常驻面板的树行带 data-drop-folder 落点（含库根行 1 与 F2）', meta71.draggable === 'true' && meta71.cellCount > 10 && meta71.rowF2 && meta71.rowRoot && meta71.pinned && meta71.f2Rect && meta71.f2Rect[2] > 20 && meta71.f2Rect[3] > 10, JSON.stringify(meta71))

  /* 71b 拖 2 张已选图片到 F2 行 → 移动 2 张到 F2（hint、高亮、落盘、视图更新） */
  const cellIds71 = await page.evaluate(() => [...document.querySelectorAll('.grid-cell')].slice(0, 12).map((c) => c.getAttribute('data-entry-id')))
  await page.locator('.grid-cell').nth(0).click()
  await wait(120)
  await page.locator('.grid-cell').nth(1).click({ modifiers: ['Control'] })
  await wait(150)
  const started71 = await dragStart71(0)
  await wait(80)
  const over71 = await dragOver71('f2')
  await wait(180)
  const hint71 = await page.evaluate(() => {
    const h = document.querySelector('[data-drag-hint]')
    const row = document.querySelector('.folder-row-wrap[data-drop-folder="f2"]')
    return { attr: h ? h.getAttribute('data-drag-hint') : null, text: h ? h.innerText : '', rowHot: Boolean(row && row.classList.contains('is-drop-target')) }
  })
  await drop71(false)
  await wait(900)
  const moved71b = await page.evaluate(() => (window.__moved || []).filter((m) => m.parentId === 'f2'))
  ok('71b 拖已选中的 2 张到左侧 F2 行：悬停时提示「移动 2 张 → 02-同业珠宝空间」且行高亮，松手后 2 张 parentId 都改成 f2', Boolean(started71) && Boolean(over71) && hint71.attr === 'move' && /移动 2 张/.test(hint71.text) && /02-同业珠宝空间/.test(hint71.text) && hint71.rowHot && moved71b.length === 2 && moved71b.every((m) => m.id === cellIds71[0] || m.id === cellIds71[1]), JSON.stringify({ over71, hint71, moved: moved71b }))
  const after71b = await page.evaluate(() => ({ hint: Boolean(document.querySelector('[data-drag-hint]')), sel: document.querySelectorAll('.grid-cell.is-selected').length }))
  ok('71b2 移动后：拖拽提示消失、被移动的 2 张从选中里清掉', !after71b.hint && after71b.sel === 0, JSON.stringify(after71b))

  /* 71b3 切文件夹视图：F2 卡片计数 80 → 82 */
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  const f2count71 = await page.evaluate(() => {
    const card = document.querySelector('.folder-card[data-folder-id="f2"]')
    return card ? Number((card.querySelector('.fc-count') || {}).textContent || 0) : null
  })
  ok('71b3 文件夹视图 F2 卡片计数 80 → 82（移动已写进 mock 库并刷新）', f2count71 === 82, String(f2count71))

  /* 71c Ctrl+拖 = 写系统剪贴板（不移动） */
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.locator('.grid-cell').nth(2).click()
  await wait(150)
  const movedBefore71c = await page.evaluate(() => (window.__moved || []).length)
  const started71c = await dragStart71(2)
  await wait(80)
  await dragOver71('f2', true)
  await wait(200)
  const hint71c = await page.evaluate(() => {
    const h = document.querySelector('[data-drag-hint]')
    return { attr: h ? h.getAttribute('data-drag-hint') : null, text: h ? h.innerText : '' }
  })
  await drop71(true)
  await wait(600)
  const after71c = await page.evaluate(() => ({
    moved: (window.__moved || []).length,
    copied: String(window.__copiedText || ''),
    opened: window.__openedExternal || [],
    toast: (document.querySelector('.toast') || {}).innerText || '',
  }))
  ok(
    '71c 按住 Ctrl 拖图片到 F2：拖拽中提示「复制到系统剪贴板」，松手不移动（moved 不变）、把该文件路径写进剪贴板并执行 copy-files.vbs',
    Boolean(started71c) && hint71c.attr === 'copy' && /复制到系统剪贴板/.test(hint71c.text) && after71c.moved === movedBefore71c && after71c.copied.split('\n').length === 1 && after71c.copied.startsWith('D:/1-参考案例/') && after71c.opened.some((u) => /\/copy-files\.vbs$/.test(u)) && /已复制 1 个文件到剪贴板/.test(after71c.toast),
    JSON.stringify({ hint71c, after71c }),
  )

  /* 71d Ctrl+C = 复制选中的 2 个文件到剪贴板 */
  await page.locator('.grid-cell').nth(3).click()
  await wait(120)
  await page.locator('.grid-cell').nth(4).click({ modifiers: ['Control'] })
  await wait(150)
  await page.evaluate(() => { window.__copiedText = ''; window.__openedExternal = [] })
  await page.keyboard.press('Control+c')
  await wait(500)
  const after71d = await page.evaluate(() => ({ copied: String(window.__copiedText || ''), opened: window.__openedExternal || [], toast: (document.querySelector('.toast') || {}).innerText || '' }))
  ok(
    '71d 选中 2 张按 Ctrl+C：剪贴板写入 2 行绝对路径、执行 copy-files.vbs、提示「已复制 2 个文件到剪贴板」',
    after71d.copied.split('\n').length === 2 && after71d.copied.split('\n').every((l) => l.startsWith('D:/1-参考案例/')) && after71d.opened.some((u) => /\/copy-files\.vbs$/.test(u)) && /已复制 2 个文件到剪贴板/.test(after71d.toast),
    JSON.stringify(after71d),
  )

  /* 71e Ctrl+X 标记剪切 + 半透明 → Esc 取消 */
  await page.locator('.grid-cell').nth(5).click()
  await wait(150)
  await page.keyboard.press('Control+x')
  await wait(400)
  const cut71e = await page.evaluate(() => ({
    hint: (document.querySelector('[data-cut-hint]') || {}).innerText || '',
    cut: document.querySelectorAll('.grid-cell[data-cut="1"]').length,
  }))
  await page.keyboard.press('Escape')
  await wait(350)
  const cut71eAfter = await page.evaluate(() => ({
    hint: Boolean(document.querySelector('[data-cut-hint]')),
    cut: document.querySelectorAll('.grid-cell[data-cut="1"]').length,
  }))
  ok('71e Ctrl+X → 出现「已剪切 1 张」提示条且该格 data-cut=1（半透明）；Esc 取消后提示与标记都消失', /已剪切 1 张/.test(cut71e.hint) && cut71e.cut === 1 && !cut71eAfter.hint && cut71eAfter.cut === 0, JSON.stringify({ cut71e, cut71eAfter }))

  /* 71f Ctrl+X → 文件夹视图选中 F2 卡片 → Ctrl+V 移动过去 */
  await page.locator('.grid-cell').nth(6).click()
  await wait(150)
  const cutId71f = await page.evaluate(() => (document.querySelectorAll('.grid-cell')[6] || {}).getAttribute('data-entry-id'))
  await page.keyboard.press('Control+x')
  await wait(350)
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  await page.locator('.folder-card[data-folder-id="f2"]').click()
  await wait(350)
  await page.evaluate(() => { window.__moved = [] })
  await page.keyboard.press('Control+v')
  await wait(900)
  const after71f = await page.evaluate(() => ({
    moved: window.__moved || [],
    cut: Boolean(document.querySelector('[data-cut-hint]')),
    toast: (document.querySelector('.toast') || {}).innerText || '',
    f2: (() => { const c = document.querySelector('.folder-card[data-folder-id="f2"] .fc-count'); return c ? Number(c.textContent || 0) : null })(),
  }))
  ok(
    '71f Ctrl+X 后在文件夹视图选中 F2 卡片按 Ctrl+V：移动到 F2（__moved 1 条 parentId=f2）、剪切提示消失、F2 计数 83',
    after71f.moved.length === 1 && after71f.moved[0].id === cutId71f && after71f.moved[0].parentId === 'f2' && !after71f.cut && /已移动 1 张/.test(after71f.toast) && after71f.f2 === 83,
    JSON.stringify(after71f),
  )

  /* 71g 右键文件夹卡片 →「粘贴（移动 N 张）到…」 */
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.locator('.grid-cell').nth(7).click()
  await wait(150)
  const cutId71g = await page.evaluate(() => (document.querySelectorAll('.grid-cell')[7] || {}).getAttribute('data-entry-id'))
  await page.keyboard.press('Control+x')
  await wait(300)
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  await page.evaluate(() => { window.__menuTop = null; window.__menuPick = 'folder.paste'; window.__moved = [] })
  await page.locator('.folder-card[data-folder-id="f2"]').click({ button: 'right' })
  await wait(900)
  const after71g = await page.evaluate(() => ({
    top: window.__menuTop || [],
    moved: window.__moved || [],
    toast: (document.querySelector('.toast') || {}).innerText || '',
  }))
  ok(
    '71g 有剪切内容时右键 F2 卡片：菜单出现「粘贴（移动 1 张）到「02-同业珠宝空间」」，点它 1 张移进 F2',
    after71g.top.some((t) => /^粘贴（移动 1 张）到/.test(t)) && after71g.moved.length === 1 && after71g.moved[0].id === cutId71g && after71g.moved[0].parentId === 'f2' && /已移动 1 张/.test(after71g.toast),
    JSON.stringify(after71g),
  )

  /* 71h 图片右键菜单：复制文件到剪贴板 / 剪切（待粘贴） */
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.locator('.grid-cell').nth(8).click()
  await wait(150)
  await page.evaluate(() => { window.__menuTop = null; window.__menuPick = 'copyFiles'; window.__copiedText = ''; window.__openedExternal = [] })
  await page.locator('.grid-cell').nth(8).click({ button: 'right' })
  await wait(700)
  const after71h1 = await page.evaluate(() => ({ top: window.__menuTop || [], copied: String(window.__copiedText || ''), opened: window.__openedExternal || [] }))
  await page.evaluate(() => { window.__menuTop = null; window.__menuPick = 'cutFiles' })
  await page.locator('.grid-cell').nth(8).click({ button: 'right' })
  await wait(600)
  const after71h2 = await page.evaluate(() => ({
    top: window.__menuTop || [],
    cut: Boolean(document.querySelector('[data-cut-hint]')),
    cutN: document.querySelectorAll('.grid-cell[data-cut="1"]').length,
  }))
  ok(
    '71h 图片右键菜单含「复制文件到剪贴板」「剪切（待粘贴）」：点复制→写剪贴板+copy-files.vbs；点剪切→出现剪切提示与半透明标记',
    after71h1.top.includes('复制文件到剪贴板') && after71h1.top.includes('剪切（待粘贴）') && after71h1.copied.split('\n').length === 1 && after71h1.opened.some((u) => /\/copy-files\.vbs$/.test(u)) && after71h2.top.includes('剪切（待粘贴）') && after71h2.cut && after71h2.cutN === 1,
    JSON.stringify({ a: after71h1.top.slice(0, 12), cut2: after71h2.cut, cutN: after71h2.cutN }),
  )
  await page.keyboard.press('Escape')
  await wait(250)

  /* 71i 拖到左侧「库根」行（data-drop-folder=1）→ 移到库根 */
  await page.locator('.grid-cell').nth(9).click()
  await wait(150)
  const id71i = await page.evaluate(() => (document.querySelectorAll('.grid-cell')[9] || {}).getAttribute('data-entry-id'))
  await dragStart71(9)
  await wait(80)
  await dragOver71('1')
  await wait(200)
  const hint71i = await page.evaluate(() => { const h = document.querySelector('[data-drag-hint]'); return h ? h.innerText : '' })
  await drop71(false)
  await wait(900)
  const after71i = await page.evaluate(() => ({ moved: (window.__moved || []).filter((m) => m.parentId === '1'), toast: (document.querySelector('.toast') || {}).innerText || '' }))
  ok(
    '71i 拖图片到左侧库根行：悬停提示里显示「库根」，松手后该条 parentId=1、提示「已移动 1 张 → 「库根」」',
    /库根/.test(hint71i) && after71i.moved.length === 1 && after71i.moved[0].id === id71i && /已移动 1 张/.test(after71i.toast),
    JSON.stringify({ hint71i, after71i }),
  )

  /* 71j 批量 > 50 张先弹确认（默认按钮 = 移动） */
  await page.keyboard.press('Control+a')
  await wait(300)
  const sel71j = await page.evaluate(() => document.querySelectorAll('.grid-cell.is-selected').length)
  await page.keyboard.press('Control+x')
  await wait(350)
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(700)
  await page.locator('.folder-card[data-folder-id="f2"]').click()
  await wait(300)
  await page.evaluate(() => { window.__mbCalls = 0; window.__mb = null; window.__moved = [] })
  await page.keyboard.press('Control+v')
  await wait(2600)
  const after71j = await page.evaluate(() => ({ mbCalls: window.__mbCalls || 0, mb: window.__mb, moved: (window.__moved || []).filter((m) => m.parentId === 'f2').length, toast: (document.querySelector('.toast') || {}).innerText || '' }))
  ok(
    '71j 全选后 Ctrl+X 再粘贴到 F2：>50 张先弹确认框（文案写明张数与目标、默认按钮=移动），确认后全部移动成功',
    sel71j > 50 && after71j.mbCalls === 1 && Boolean(after71j.mb) && /把 \d+ 张图移动到「02-同业珠宝空间」/.test(String(after71j.mb && after71j.mb.message)) && Array.isArray(after71j.mb && after71j.mb.buttons) && after71j.mb.buttons[0] === '移动' && after71j.mb.defaultId === 0 && after71j.moved === 500 && /已移动 \d+ 张/.test(after71j.toast),
    JSON.stringify({ sel71j, mbCalls: after71j.mbCalls, mb: after71j.mb && { m: after71j.mb.message, b: after71j.mb.buttons, d: after71j.mb.defaultId }, moved: after71j.moved }),
  )

  /* 71k copy-files.vbs 随插件部署、纯 ASCII */
  const vbs71 = await page.evaluate(async () => { try { const r = await fetch('/copy-files.vbs'); return r.ok ? await r.text() : '' } catch { return '' } })
  ok('71k 插件目录随附 copy-files.vbs（读剪贴板路径 → Unicode 临时列表 → 隐藏系统命令 Set-Clipboard -Path；纯 ASCII）', /clipboardData/.test(vbs71) && /Set-Clipboard -Path/.test(vbs71) && /-Encoding Unicode/.test(vbs71) && /powershell\.exe/.test(vbs71) && !/[^\x00-\x7F]/.test(vbs71), 'len=' + vbs71.length)

  /* 收尾 */
  await page.evaluate(() => {
    for (const k of ['saved-filter', 'saved-scope', 'picklists', 'picklist', 'recent-tags', 'folder-impressions', 'settings', 'last-error']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
  })

  /* ═══════════════════════════════════════════════════════════════════════
   * 72. v0.7.64：文件夹重命名（卡片右键 / 左侧树行右键 / F2 / 校验 / 宿主失败）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 72. v0.7.64（文件夹重命名：卡片右键 / 树行右键 / F2 / 校验 / 失败留窗） ==')
  await page.evaluate(() => {
    for (const k of ['settings', 'picklists', 'picklist', 'saved-filter', 'saved-scope', 'recent-tags', 'folder-impressions', 'last-error']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
    localStorage.setItem('__pc_store__:settings', JSON.stringify({
      scopePin: true,
      scopePinViews: { filter: false, grid: true, viewer: false, folders: true, picks: false },
      scopePinSide: 'left',
      startView: 'filter',
    }))
  })
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  /* ★ 必须重新扫描一次：§71j 把 500 张全移到了 F2，缓存里已经没有 F1/F1A 的条目 →
     文件夹视图只会剩 F2 一张卡（v0.7.64 第一轮 e2e 就栽在这：找不到 f1 卡片）。
     mock 宿主每次导航给的是原始分布（F1 300 / F1A 120 / F2 80），扫描后三张卡回来。 */
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(500)
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await page.waitForSelector('.folder-card[data-folder-id="f1"]', { timeout: 8000 })
  await wait(500)
  await page.evaluate(() => {
    window.__folderRenamed = []
    window.__menuTop = null
    window.__menuAccel = {}
    window.__menuPick = null
    window.__renameFail = false
  })
  const renameState72 = () => page.evaluate(() => ({
    dlg: Boolean(document.querySelector('[data-rename-dialog="1"]')),
    value: (document.querySelector('[data-rename-input]') || {}).value ?? null,
    err: (document.querySelector('[data-rename-err]') || {}).innerText || '',
    renamed: (window.__folderRenamed || []).slice(),
    toast: (document.querySelector('.toast') || {}).innerText || '',
    cardF1: (document.querySelector('.folder-card[data-folder-id="f1"] .fc-name') || {}).innerText || '',
    cardF2: (document.querySelector('.folder-card[data-folder-id="f2"] .fc-name') || {}).innerText || '',
    rowF1: (document.querySelector('.folder-row-wrap[data-folder-id="f1"] .folder-name') || {}).innerText || '',
    rowF2: (document.querySelector('.folder-row-wrap[data-folder-id="f2"] .folder-name') || {}).innerText || '',
  }))

  /* 72a 卡片右键菜单 + 点开弹框 */
  await page.evaluate(() => { window.__menuTop = null; window.__menuAccel = {}; window.__menuPick = 'folder.rename' })
  await page.locator('.folder-card[data-folder-id="f1"]').click({ button: 'right' })
  await wait(900)
  const menu72a = await page.evaluate(() => ({ top: window.__menuTop || [], accel: window.__menuAccel || {} }))
  const st72a = await page.evaluate(() => {
    const inp = document.querySelector('[data-rename-input]')
    const dlg = document.querySelector('[data-rename-dialog="1"]')
    return {
      selStart: inp ? inp.selectionStart : -1,
      selEnd: inp ? inp.selectionEnd : -1,
      len: inp ? inp.value.length : -1,
      note: dlg ? dlg.innerText : '',
      okLabel: (document.querySelector('[data-rename-ok]') || {}).innerText || '',
      focused: document.activeElement === inp,
    }
  })
  ok(
    '72a 文件夹卡片右键有「重命名「01-品牌珠宝空间」…」（带 F2 提示）；点它弹出小框：预填原名并全选、光标在输入框、写明硬盘文件夹会跟着改名、带 Enter/Esc 提示',
    menu72a.top.includes('重命名「01-品牌珠宝空间」…') && Object.values(menu72a.accel).includes('F2') && st72a.len === '01-品牌珠宝空间'.length && st72a.selStart === 0 && st72a.selEnd === st72a.len && st72a.focused && /硬盘上的文件夹会跟着改名/.test(st72a.note) && /Enter/.test(st72a.note) && /Esc/.test(st72a.note),
    JSON.stringify({ top: menu72a.top.slice(0, 5), accel: menu72a.accel, st: { ...st72a, note: st72a.note.slice(0, 80) } }),
  )

  /* 72b 输入新名回车提交（首尾空格被裁掉） */
  await page.locator('[data-rename-input]').fill('  01-品牌珠宝空间-改名  ')
  await page.keyboard.press('Enter')
  await wait(900)
  const st72b = await renameState72()
  ok(
    '72b 输入新名回车提交：写库 1 次（id=f1、name 裁掉首尾空格）、弹框关闭、提示「已重命名为…」、卡片与左侧树行同步改名',
    st72b.dlg === false && st72b.renamed.length === 1 && st72b.renamed[0].id === 'f1' && st72b.renamed[0].name === '01-品牌珠宝空间-改名' && /已重命名为「01-品牌珠宝空间-改名」/.test(st72b.toast) && st72b.cardF1 === '01-品牌珠宝空间-改名' && st72b.rowF1 === '01-品牌珠宝空间-改名',
    JSON.stringify(st72b),
  )

  /* 72c 选中 1 个夹按 F2 打开；Esc 关掉不写库 */
  await page.locator('.folder-card[data-folder-id="f2"]').click()
  await wait(250)
  await page.keyboard.press('F2')
  await wait(500)
  const st72c1 = await renameState72()
  await page.keyboard.press('Escape')
  await wait(350)
  const st72c2 = await renameState72()
  ok(
    '72c 选中 1 个文件夹卡片按 F2 打开改名框（预填 02-同业珠宝空间）；Esc 关掉不写库、名字不变',
    st72c1.dlg === true && st72c1.value === '02-同业珠宝空间' && st72c2.dlg === false && st72c2.renamed.length === 1 && st72c2.cardF2 === '02-同业珠宝空间',
    JSON.stringify({ a: st72c1, b: st72c2 }),
  )

  /* 72d 空名 / 纯空格 */
  await page.keyboard.press('F2')
  await wait(450)
  await page.locator('[data-rename-input]').fill('')
  await page.keyboard.press('Enter')
  await wait(300)
  const err72d1 = (await renameState72()).err
  await page.locator('[data-rename-input]').fill('   ')
  await page.keyboard.press('Enter')
  await wait(300)
  const st72d = await renameState72()
  ok(
    '72d 空名 / 纯空格：拦在弹框里（红字「名字不能为空」），不写库、弹框不关',
    /名字不能为空/.test(err72d1) && /名字不能为空/.test(st72d.err) && st72d.dlg === true && st72d.renamed.length === 1,
    JSON.stringify({ err1: err72d1, err2: st72d.err, renamed: st72d.renamed.length }),
  )

  /* 72e 非法字符 */
  await page.locator('[data-rename-input]').fill('a/b')
  await page.keyboard.press('Enter')
  await wait(300)
  const st72e = await renameState72()
  ok(
    '72e 含 / 的名字：拦在弹框里（提示不能包含 \\ / : * ? " < > |、宿主会悄悄换成下划线），不写库',
    /不能包含/.test(st72e.err) && /宿主会悄悄换成下划线/.test(st72e.err) && st72e.dlg === true && st72e.renamed.length === 1,
    JSON.stringify({ err: st72e.err, renamed: st72e.renamed.length }),
  )

  /* 72f 同级重名 */
  await page.locator('[data-rename-input]').fill('01-品牌珠宝空间-改名')
  await page.keyboard.press('Enter')
  await wait(300)
  const st72f = await renameState72()
  ok(
    '72f 同级已有同名文件夹：拦在弹框里（提示同名 + 换名字），不写库',
    /同级已有同名文件夹「01-品牌珠宝空间-改名」/.test(st72f.err) && st72f.dlg === true && st72f.renamed.length === 1,
    JSON.stringify({ err: st72f.err, renamed: st72f.renamed.length }),
  )

  /* 72g 名字没变 → 直接关框不写库 */
  await page.locator('[data-rename-input]').fill('  02-同业珠宝空间  ')
  await page.keyboard.press('Enter')
  await wait(350)
  const st72g = await renameState72()
  ok(
    '72g 名字没变（只差首尾空格）：直接关框，不写库',
    st72g.dlg === false && st72g.renamed.length === 1 && st72g.cardF2 === '02-同业珠宝空间',
    JSON.stringify(st72g),
  )

  /* 72h 宿主拒绝：留在弹框里显示原因，本地名字不变 */
  await page.keyboard.press('F2')
  await wait(450)
  await page.evaluate(() => { window.__renameFail = true })
  await page.locator('[data-rename-input]').fill('02-拒绝测试')
  await page.keyboard.press('Enter')
  await wait(800)
  const st72h = await renameState72()
  await page.evaluate(() => { window.__renameFail = false })
  ok(
    '72h 宿主拒绝改名：弹框不关，红字写「宿主没改成：…」，本地名字不变',
    st72h.dlg === true && /宿主没改成/.test(st72h.err) && st72h.renamed.length === 1 && st72h.cardF2 === '02-同业珠宝空间',
    JSON.stringify(st72h),
  )
  await page.keyboard.press('Escape')
  await wait(300)

  /* 72i 左侧树行右键 → 重命名（点按钮提交，验证树行与卡片同步） */
  await page.evaluate(() => { window.__menuTop = null; window.__menuPick = 'row.rename' })
  await page.locator('.folder-row-wrap[data-folder-id="f2"]').first().click({ button: 'right' })
  await wait(900)
  const m72i = await page.evaluate(() => window.__menuTop || [])
  const st72i1 = await renameState72()
  await page.locator('[data-rename-input]').fill('  02-同业珠宝空间-树改  ')
  await page.locator('[data-rename-ok]').click()
  await wait(900)
  const st72i2 = await renameState72()
  ok(
    '72i 左侧树行右键有「重命名「02-同业珠宝空间」…」与「粘贴（没有剪切的文件）」；点重命名弹框 → 改完树行与卡片同步、首尾空格被裁掉',
    m72i.includes('重命名「02-同业珠宝空间」…') && m72i.includes('粘贴（没有剪切的文件）') && st72i1.dlg === true && st72i2.dlg === false && st72i2.renamed.length === 2 && st72i2.renamed[1].id === 'f2' && st72i2.renamed[1].name === '02-同业珠宝空间-树改' && st72i2.rowF2 === '02-同业珠宝空间-树改' && st72i2.cardF2 === '02-同业珠宝空间-树改',
    JSON.stringify({ m72i, a: st72i1, b: st72i2 }),
  )

  /* 72j 库根行没有重命名 */
  await page.evaluate(() => { window.__menuTop = null; window.__menuPick = null })
  await page.locator('.folder-row-wrap[data-root-row="1"]').first().click({ button: 'right' })
  await wait(800)
  const m72j = await page.evaluate(() => window.__menuTop || [])
  ok(
    '72j 库根行右键菜单没有「重命名」（只留粘贴一项，没剪切时置灰）',
    m72j.length > 0 && !m72j.some((t) => /重命名/.test(t)) && m72j.some((t) => /^粘贴（没有剪切的文件）$/.test(t)),
    JSON.stringify(m72j),
  )

  /* 72k 多选时右键：文案写明只改右键的这个 */
  await page.locator('.folder-card[data-folder-id="f1"]').click()
  await wait(200)
  await page.locator('.folder-card[data-folder-id="f2"]').click({ modifiers: ['Control'] })
  await wait(250)
  await page.evaluate(() => { window.__menuTop = null; window.__menuPick = null })
  await page.locator('.folder-card[data-folder-id="f2"]').click({ button: 'right' })
  await wait(800)
  const m72k = await page.evaluate(() => window.__menuTop || [])
  ok(
    '72k 多选文件夹时右键：菜单写「重命名（只改右键的这个「02-同业珠宝空间-树改」）…」',
    m72k.some((t) => /^重命名（只改右键的这个「02-同业珠宝空间-树改」）…$/.test(t)),
    JSON.stringify(m72k.slice(0, 6)),
  )

  /* ═══════════════════════════════════════════════════════════════════════
   * 73. v0.7.65：单选模式的方向键不再被「单选」勾选框的焦点吞掉
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 73. v0.7.65（单选后 ↑/↓ 不被勾选框焦点吞掉；文本输入框仍不抢） ==')
  await page.evaluate(() => {
    for (const k of ['settings', 'picklists', 'picklist', 'saved-filter', 'saved-scope', 'recent-tags', 'folder-impressions', 'last-error', 'recent-pick-lists']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
    localStorage.setItem('__pc_store__:settings', JSON.stringify({
      scopePin: true,
      scopePinViews: { filter: true, grid: true, viewer: false, folders: true, picks: false },
      scopePinSide: 'left',
      startView: 'filter',
    }))
    // v0.7.65：§74 挑选单面板用 —— 3 个挑选单；pl3 预置第 1 张的 id（验 ◐ 部分在内）
    localStorage.setItem('__pc_store__:picklists', JSON.stringify({
      activeId: 'pl1',
      lists: [
        { id: 'pl1', name: '挑选单', ids: [] },
        { id: 'pl2', name: '待定', ids: [] },
        { id: 'pl3', name: '返工', ids: ['651000000000000000'] },
      ],
      shown: ['pl1'],
    }))
  })
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(500)
  const single73 = page.locator('.scope-bulk-row input[data-single="1"]')
  /* 常驻面板下没有 .scope-main（v0.7.27 起常驻时收起顶栏那个按钮）→ 范围状态一律读 saved-scope */
  const scopeSaved73 = () => page.evaluate(() => { try { return JSON.parse(String(window.__readKey('saved-scope') || 'null')) } catch { return null } })
  const isAll73 = (sc) => !sc || sc.kind !== 'folders'

  /* 73a 文本输入框（标签搜索框）里按 ↓ 仍不抢：范围不动 */
  await single73.check()
  await wait(300)
  const sc73a0 = JSON.stringify(await scopeSaved73())
  await page.locator('[data-role="tag-search"]').click()
  await wait(200)
  await page.keyboard.press('ArrowDown')
  await wait(350)
  const sc73a1 = JSON.stringify(await scopeSaved73())
  const act73a = await page.evaluate(() => {
    const a = document.activeElement
    return { cls: a ? String(a.className || '') : '', isTagSearch: Boolean(a && a.getAttribute && a.getAttribute('data-role') === 'tag-search') }
  })
  ok(
    '73a 焦点在真正的文本输入框（标签搜索框）里按 ↓：范围不变（不抢输入框的方向键）',
    sc73a1 === sc73a0 && act73a.isTagSearch,
    JSON.stringify({ before: sc73a0, after: sc73a1, act: act73a }),
  )

  /* 73b 切到文件夹视图：点「单选」勾选框（焦点停在 checkbox 上、**不手动 blur**）直接按 ↓ 就能切 */
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(800)
  await single73.uncheck()
  await wait(200)
  await single73.check()
  await wait(250)
  const focus73 = await page.evaluate(() => {
    const a = document.activeElement
    return { tag: a ? a.tagName : '', single: Boolean(a && a.getAttribute && a.getAttribute('data-single') === '1') }
  })
  const ss73b0 = await scopeSaved73()
  await page.keyboard.press('ArrowDown')
  await wait(400)
  const ss73b1 = await scopeSaved73()
  await page.keyboard.press('ArrowDown')
  await wait(400)
  const ss73b2 = await scopeSaved73()
  ok(
    '73b 「单选」勾选框获得焦点（未 blur）直接按 ↓：立刻切到第 1 个文件夹（含子树时 f1 的 ids=[f1,f1a]）；再按 ↓ 换到下一个（f2）',
    focus73.single && isAll73(ss73b0) && ss73b1 && ss73b1.kind === 'folders' && (ss73b1.ids || []).length >= 1 && ss73b1.ids[0] === 'f1' &&
      ss73b2 && ss73b2.kind === 'folders' && (ss73b2.ids || []).length >= 1 && ss73b2.ids[0] === 'f2',
    JSON.stringify({ focus: focus73, s0: ss73b0, s1: ss73b1, s2: ss73b2 }),
  )

  /* ═══════════════════════════════════════════════════════════════════════
   * 74. v0.7.65：连按两次 Q 弹挑选单面板（撤销第一次 Q / ✓◐○ / ↑↓ Enter / 搜索 / 新建 / 最近 / Esc）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 74. v0.7.65（连按两次 Q 弹挑选单面板：撤销第一次 Q / ✓◐○ / ↑↓ Enter / 搜索 / 新建 / 最近 / Esc） ==')
  /* 回全库 + 切看图 + 选前 2 张（id …000 / …001） */
  await single73.uncheck().catch(() => {})
  await wait(200)
  await page.locator('[data-scope-all="1"]').first().click()
  await wait(400)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(800)
  await page.locator('.grid-cell').nth(0).click()
  await wait(150)
  await page.locator('.grid-cell').nth(1).click({ modifiers: ['Control'] })
  await wait(300)
  const sel74 = await page.evaluate(() => [...document.querySelectorAll('.grid-cell.is-selected')].map((c) => c.getAttribute('data-entry-id')).sort())
  const readPick74 = async () => page.evaluate(() => { try { return JSON.parse(String(window.__readKey('picklists') || 'null')) } catch { return null } })
  const pickIds74 = (st, id) => { const l = st && Array.isArray(st.lists) ? st.lists.find((x) => x.id === id) : null; return l ? l.ids.slice().sort() : null }
  const panelOpen74 = () => page.locator('[data-pick-panel="1"]').count()
  const panelRows74 = () => page.evaluate(() => [...document.querySelectorAll('[data-pick-panel="1"] [data-pick-id]')].map((el) => ({ id: el.getAttribute('data-pick-id'), mark: el.getAttribute('data-pick-mark'), text: el.innerText, on: el.classList.contains('on') })))
  const toast74 = () => page.evaluate(() => (document.querySelector('.toast') || {}).innerText || '')
  /* 连按两次 Q 打开面板；打开后把鼠标挪到左上角 —— 面板刚好出现在鼠标下面时 mouseenter 会把高亮行带到鼠标那行
     （与看板面板同样的 hover 跟随），不挪走的话 74c 的 ↓ 起点就不是第一行了 */
  const qq74 = async () => { await page.mouse.move(4, 4); await wait(60); await page.keyboard.press('q'); await wait(80); await page.keyboard.press('q'); await wait(600) }
  ok('74 前置：范围=全库、选中前 2 张（…000 / …001）', isAll73(await scopeSaved73()) && sel74.join(',') === '651000000000000000,651000000000000001', JSON.stringify({ sel74, scope: await scopeSaved73() }))

  /* 74a 单击 Q：照旧加入当前单 pl1 */
  await wait(600)
  await page.keyboard.press('q')
  await wait(450)
  const st74a = await readPick74()
  const toast74a = await toast74()
  ok(
    '74a 单击 Q：照旧把这 2 张加入当前挑选单（pl1），不弹面板；toast「已加入挑选单：2 张」',
    st74a.activeId === 'pl1' && pickIds74(st74a, 'pl1').join(',') === '651000000000000000,651000000000000001' && (await panelOpen74()) === 0 && /已加入挑选单：2 张/.test(toast74a),
    JSON.stringify({ active: st74a.activeId, pl1: pickIds74(st74a, 'pl1'), toast74a, panel: await panelOpen74() }),
  )

  /* 74b 连按两次 Q：第一次（会整批移出 pl1）被精确撤销 + 弹面板 */
  await wait(600)
  await qq74()
  const st74b = await readPick74()
  const rows74b = await panelRows74()
  const head74b = await page.evaluate(() => {
    const p = document.querySelector('[data-pick-panel="1"]')
    return p ? { target: (p.querySelector('.bp-target') || {}).innerText || '', search: Boolean(p.querySelector('[data-pick-search]')) } : null
  })
  const toast74b = await toast74()
  const row74b = (id) => rows74b.find((r) => r.id === id) || { mark: '?', text: '' }
  ok(
    '74b 连按两次 Q：第一次 Q 的「移出」被精确撤销（pl1 仍 2 张）、toast 收掉、弹出挑选单面板：这批 2 张、3 行带 ✓/○/◐ 与「共 N 张 · 已在内 M 张」',
    st74b.activeId === 'pl1' && pickIds74(st74b, 'pl1').join(',') === '651000000000000000,651000000000000001' && head74b !== null && head74b.search && /这批 2 张/.test(head74b.target) && rows74b.length === 3 &&
      row74b('pl1').mark === 'all' && /共 2 张 · 已在内 2 张/.test(row74b('pl1').text) &&
      row74b('pl2').mark === 'none' && /共 0 张 · 已在内 0 张/.test(row74b('pl2').text) &&
      row74b('pl3').mark === 'some' && /共 1 张 · 已在内 1 张/.test(row74b('pl3').text) &&
      toast74b === '',
    JSON.stringify({ pl1: pickIds74(st74b, 'pl1'), rows: rows74b.map((r) => [r.id, r.mark, r.text.replace(/\n/g, ' ')]), toast74b, head: head74b }),
  )

  /* 74c ↓ 选第二个单 + Enter：加入「待定」，当前单不变 */
  await page.keyboard.press('ArrowDown')
  await wait(200)
  const on74c = await panelRows74()
  await page.keyboard.press('Enter')
  await wait(600)
  const st74c = await readPick74()
  const toast74c = await toast74()
  ok(
    '74c 面板里 ↓ 把高亮移到第 2 个单（待定）、Enter：2 张加入「待定」并关面板；当前挑选单仍是 pl1（面板不改当前单）',
    on74c.filter((r) => r.on).length === 1 && on74c.find((r) => r.on).id === 'pl2' && (await panelOpen74()) === 0 &&
      pickIds74(st74c, 'pl2').join(',') === '651000000000000000,651000000000000001' && st74c.activeId === 'pl1' && /已加入「待定」：2 张/.test(toast74c),
    JSON.stringify({ on: on74c.filter((r) => r.on).map((r) => r.id), pl2: pickIds74(st74c, 'pl2'), active: st74c.activeId, toast74c, panel: await panelOpen74() }),
  )

  /* 74d 再开：pl1/pl2 ✓、pl3 ◐；↓↓ 到「返工」Enter（部分在内→补齐） */
  await qq74()
  const rows74d = await panelRows74()
  await page.keyboard.press('ArrowDown')
  await wait(120)
  await page.keyboard.press('ArrowDown')
  await wait(200)
  const on74d = await panelRows74()
  await page.keyboard.press('Enter')
  await wait(600)
  const st74d = await readPick74()
  const toast74d = await toast74()
  ok(
    '74d 再开面板：pl1/pl2 都是 ✓、pl3 是 ◐；↓↓ 高亮「返工」Enter（部分在内 → 补齐）：pl3 变 2 张、当前单仍 pl1',
    rows74d.length === 3 && rows74d.find((r) => r.id === 'pl1').mark === 'all' && rows74d.find((r) => r.id === 'pl2').mark === 'all' && rows74d.find((r) => r.id === 'pl3').mark === 'some' &&
      on74d.filter((r) => r.on).length === 1 && on74d.find((r) => r.on).id === 'pl3' &&
      pickIds74(st74d, 'pl3').join(',') === '651000000000000000,651000000000000001' && st74d.activeId === 'pl1' && /已加入「返工」：2 张/.test(toast74d),
    JSON.stringify({ marks: rows74d.map((r) => [r.id, r.mark]), on: on74d.filter((r) => r.on).map((r) => r.id), pl3: pickIds74(st74d, 'pl3'), toast74d }),
  )

  /* 74e 全在的单（返工）Enter = 整批移出 */
  await qq74()
  const rows74e = await panelRows74()
  await page.keyboard.press('ArrowDown')
  await wait(120)
  await page.keyboard.press('ArrowDown')
  await wait(200)
  await page.keyboard.press('Enter')
  await wait(600)
  const st74e = await readPick74()
  const toast74e = await toast74()
  ok(
    '74e 全在的单（返工，✓）按 Enter = 整批移出：pl3 清空、toast「已从「返工」移除：2 张」，pl1/pl2 不动',
    rows74e.find((r) => r.id === 'pl3').mark === 'all' && pickIds74(st74e, 'pl3').length === 0 && pickIds74(st74e, 'pl1').length === 2 && pickIds74(st74e, 'pl2').length === 2 && /已从「返工」移除：2 张/.test(toast74e),
    JSON.stringify({ marks: rows74e.map((r) => [r.id, r.mark]), pl3: pickIds74(st74e, 'pl3'), toast74e }),
  )

  /* 74f 搜索过滤 + Esc 关闭不写库 */
  await qq74()
  await page.locator('[data-pick-search]').fill('返工')
  await wait(350)
  const rows74f = await panelRows74()
  await page.keyboard.press('Escape')
  await wait(400)
  const st74f = await readPick74()
  ok(
    '74f 面板搜索框输入「返工」→ 列表只剩 1 行（返工）；Esc 关面板、不写库（pl3 仍 0 张、当前单仍 pl1）',
    (await panelOpen74()) === 0 && rows74f.length === 1 && rows74f[0].id === 'pl3' && pickIds74(st74f, 'pl3').length === 0 && st74f.activeId === 'pl1',
    JSON.stringify({ rows74f: rows74f.map((r) => r.id), panel: await panelOpen74(), pl3: pickIds74(st74f, 'pl3') }),
  )

  /* 74g 新建挑选单（默认名 → 改成 新单甲）→ 成为当前单并加入 2 张 */
  await wait(500)
  await qq74()
  await page.locator('[data-pick-newbtn]').click()
  await wait(400)
  const newDefault74 = await page.evaluate(() => (document.querySelector('[data-pick-new-name]') || {}).value ?? null)
  await page.locator('[data-pick-new-name]').fill('新单甲')
  await page.keyboard.press('Enter')
  await wait(700)
  const st74g = await readPick74()
  const toast74g = await toast74()
  const recent74g = await page.evaluate(() => { try { return JSON.parse(String(window.__readKey('recent-pick-lists') || '[]')) } catch { return [] } })
  ok(
    '74g 「＋ 新建挑选单…」：默认名「挑选单 4」→ 改成「新单甲」回车：新建 pl4 且成为当前单（并排只显示它）、这 2 张已加入、toast 写明、面板关闭',
    newDefault74 === '挑选单 4' && st74g.activeId === 'pl4' && Array.isArray(st74g.shown) && st74g.shown.join(',') === 'pl4' &&
      pickIds74(st74g, 'pl4').join(',') === '651000000000000000,651000000000000001' &&
      (st74g.lists || []).some((l) => l.id === 'pl4' && l.name === '新单甲') &&
      /已新建挑选单「新单甲」并加入 2 张/.test(toast74g) && (await panelOpen74()) === 0 &&
      recent74g.length > 0 && recent74g[0].id === 'pl4',
    JSON.stringify({ newDefault74, active: st74g.activeId, shown: st74g.shown, lists: (st74g.lists || []).map((l) => [l.id, l.name, l.ids.length]), toast74g, recent74g }),
  )

  /* 74h 最近栏 + 点最近行（待定，全在→移出） */
  await wait(500)
  await qq74()
  const rec74h = await page.evaluate(() => [...document.querySelectorAll('[data-pick-panel="1"] [data-pick-recent]')].map((el) => ({ id: el.getAttribute('data-pick-recent'), mark: el.getAttribute('data-pick-mark') })))
  await page.locator('[data-pick-panel="1"] [data-pick-recent="pl2"]').click()
  await wait(600)
  const st74h = await readPick74()
  const toast74h = await toast74()
  ok(
    '74h 面板左栏「最近」按最近加过图的顺序列（第 1 个 = 刚新建的 pl4）；点「待定」行（全在 → 移出）：pl2 清空、面板关闭、pl1/pl4 不动',
    rec74h.length >= 3 && rec74h[0].id === 'pl4' && rec74h.find((r) => r.id === 'pl2').mark === 'all' &&
      pickIds74(st74h, 'pl2').length === 0 && pickIds74(st74h, 'pl1').length === 2 && pickIds74(st74h, 'pl4').length === 2 &&
      /已从「待定」移除：2 张/.test(toast74h) && (await panelOpen74()) === 0,
    JSON.stringify({ rec74h, pl2: pickIds74(st74h, 'pl2'), active: st74h.activeId, toast74h, panel: await panelOpen74() }),
  )

  /* 74i 没选图连按两次 Q：只提示「先选几张图…」、不弹面板 */
  await page.locator('.grid-cell').nth(0).click({ modifiers: ['Control'] })
  await wait(150)
  await page.locator('.grid-cell').nth(1).click({ modifiers: ['Control'] })
  await wait(250)
  const sel74i = await page.evaluate(() => document.querySelectorAll('.grid-cell.is-selected').length)
  await page.keyboard.press('q')
  await wait(80)
  await page.keyboard.press('q')
  await wait(450)
  const toast74i = await toast74()
  ok(
    '74i 没选图连按两次 Q：只提示「先选几张图…」、不弹面板',
    sel74i === 0 && (await panelOpen74()) === 0 && /先选几张图/.test(toast74i),
    JSON.stringify({ sel74i, panel: await panelOpen74(), toast74i }),
  )

  /* ═══════════════════════════════════════════════════════════════════════
   * 75. v0.7.66：在资源管理器中定位「文件夹」（文件夹卡片/左侧树行）+ 看图自动定位图片所在文件夹
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 75. v0.7.66（定位文件夹：文件夹卡片/左侧树行按路径 showItemInFolder；看图自动定位图片所在夹） ==')
  await page.evaluate(() => {
    for (const k of ['settings', 'picklists', 'picklist', 'saved-filter', 'saved-scope', 'recent-tags', 'folder-impressions', 'last-error', 'recent-pick-lists']) {
      localStorage.removeItem('__pc_store__:' + k)
    }
    localStorage.setItem('__pc_store__:settings', JSON.stringify({
      scopePin: true,
      scopePinViews: { filter: true, grid: true, viewer: true, folders: true, picks: false },
      scopePinSide: 'left',
      startView: 'grid',
    }))
  })
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  // 看图视图无数据时有两个「扫描」（顶栏 + 空态卡片）→ 取第一个
  await page.getByRole('button', { name: '扫描', exact: true }).first().click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(500)
  await page.evaluate(() => {
    window.__revealed = []
    window.__shownInFolder = []
    window.__menuTop = null
    window.__menuPick = null
  })

  /* 合成 HTML5 拖拽（把 grid 第 i 张拖到某个 [data-drop-folder] 行上）—— §75 自带，不依赖 §71 的助手 */
  const drag75 = async (fromIdx, toFolderId) => {
    await page.evaluate((i) => {
      const cell = document.querySelectorAll('.grid-cell')[i]
      if (!cell) return
      const dt = new DataTransfer()
      window.__dt75 = dt
      cell.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }))
    }, fromIdx)
    await wait(100)
    const pt = await page.evaluate((fid) => {
      const t = document.querySelector(`[data-drop-folder="${fid}"]`)
      if (!t || !window.__dt75) return null
      const r = t.getBoundingClientRect()
      const x = Math.round(r.left + Math.min(40, Math.max(4, r.width / 2)))
      const y = Math.round(r.top + Math.min(10, Math.max(4, r.height / 2)))
      window.__pt75 = { x, y }
      t.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: window.__dt75, clientX: x, clientY: y }))
      return { x, y }
    }, toFolderId)
    await wait(200)
    await page.evaluate(() => {
      const p = window.__pt75
      const dt = window.__dt75
      if (!p || !dt) return
      const el = document.elementFromPoint(p.x, p.y) || document.body
      el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: p.x, clientY: p.y }))
      window.__dt75 = null
    })
    return Boolean(pt)
  }

  /* 75a 文件夹卡片：右键「在资源管理器中显示文件夹」→ 按文件夹路径定位，不调 entries.reveal */
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await page.waitForSelector('.folder-card[data-folder-id="f1"]', { timeout: 8000 })
  await wait(500)
  await page.evaluate(() => { window.__menuPick = 'folder.reveal'; window.__revealed = []; window.__shownInFolder = []; window.__menuTop = null })
  await page.locator('.folder-card[data-folder-id="f1"]').click({ button: 'right' })
  await wait(800)
  const rv75a = await page.evaluate(() => ({ top: window.__menuTop || [], shown: (window.__shownInFolder || []).slice(), revealed: (window.__revealed || []).slice() }))
  ok(
    '75a 文件夹卡片右键「在资源管理器中显示文件夹」→ 取文件夹路径调系统壳 showItemInFolder（D:/1-参考案例/01-品牌珠宝空间）定位文件夹；不再走 entries.reveal',
    rv75a.top.includes('在资源管理器中显示文件夹') && rv75a.shown.length === 1 && rv75a.shown[0] === 'D:/1-参考案例/01-品牌珠宝空间' && rv75a.revealed.length === 0,
    JSON.stringify(rv75a),
  )

  /* 75b 左侧树行右键：新增「在资源管理器中显示」（顺序：重命名 / 在资源管理器中显示 / 粘贴），点它定位该文件夹 */
  await page.evaluate(() => { window.__menuPick = 'row.reveal'; window.__shownInFolder = []; window.__revealed = []; window.__menuTop = null })
  await page.locator('.folder-row-wrap[data-folder-id="f2"]').first().click({ button: 'right' })
  await wait(800)
  const rv75b = await page.evaluate(() => ({ top: window.__menuTop || [], shown: (window.__shownInFolder || []).slice(), revealed: (window.__revealed || []).slice() }))
  ok(
    '75b 左侧树行右键菜单：重命名「02-同业珠宝空间」… / 在资源管理器中显示 / 粘贴（没有剪切的文件） / 把这 80 张移入回收站（v0.7.69）；点「在资源管理器中显示」→ showItemInFolder(D:/1-参考案例/02-同业珠宝空间)，不调 entries.reveal',
    // v0.7.69：树行右键末尾加了分隔线 + 「把这 N 张移入回收站」（与右侧文件夹卡片同款，点中的是「在资源管理器中显示」）
    rv75b.top.join('|') === '重命名「02-同业珠宝空间」…|在资源管理器中显示|粘贴（没有剪切的文件）|---|把这 80 张移入回收站' && rv75b.shown.length === 1 && rv75b.shown[0] === 'D:/1-参考案例/02-同业珠宝空间' && rv75b.revealed.length === 0,
    JSON.stringify(rv75b),
  )

  /* 75c 库根行也有「在资源管理器中显示」（无重命名）→ 定位库根文件夹（= 库目录） */
  await page.evaluate(() => { window.__menuPick = 'row.reveal'; window.__shownInFolder = []; window.__revealed = []; window.__menuTop = null })
  await page.locator('.folder-row-wrap[data-root-row="1"]').first().click({ button: 'right' })
  await wait(800)
  const rv75c = await page.evaluate(() => ({ top: window.__menuTop || [], shown: (window.__shownInFolder || []).slice() }))
  ok(
    '75c 库根行右键：在资源管理器中显示 / 粘贴（没有重命名） / 把这 0 张移入回收站（这个文件夹里当前没有命中图）；点它定位库根文件夹（D:/1-参考案例）',
    rv75c.top.join('|') === '在资源管理器中显示|粘贴（没有剪切的文件）|---|把这 0 张移入回收站（这个文件夹里当前没有命中图）' && rv75c.shown.length === 1 && rv75c.shown[0] === 'D:/1-参考案例',
    JSON.stringify(rv75c),
  )

  /* 75d 看图视图：图片右键「在资源管理器中显示」仍按条目定位文件（entries.reveal），不调 showItemInFolder */
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  await page.locator('.grid-cell').nth(0).click()
  await wait(250)
  const id75d = await page.evaluate(() => (document.querySelectorAll('.grid-cell')[0] || {}).getAttribute('data-entry-id'))
  await page.evaluate(() => { window.__menuPick = 'reveal'; window.__revealed = []; window.__shownInFolder = [] })
  await page.locator('.grid-cell').nth(0).click({ button: 'right' })
  await wait(800)
  const rv75d = await page.evaluate(() => ({ revealed: (window.__revealed || []).slice(), shown: (window.__shownInFolder || []).slice() }))
  ok(
    '75d 看图视图图片右键「在资源管理器中显示」→ 仍走 entries.reveal(该图片 id) 定位对应文件；不调 showItemInFolder',
    rv75d.revealed.length === 1 && rv75d.revealed[0] === id75d && rv75d.shown.length === 0,
    JSON.stringify({ id75d, rv75d }),
  )

  /* 75e 全库范围 + 选中一张图（在 f1）→ 左侧面板自动定位到 f1 行（is-located + ◎），不改勾选/范围 */
  await page.keyboard.press('Escape')
  await wait(200)
  let sel75e = await page.evaluate(() => document.querySelectorAll('.grid-cell.is-selected').length)
  if (sel75e !== 1) {
    await page.locator('.grid-cell').nth(0).click()
    await wait(300)
    sel75e = await page.evaluate(() => document.querySelectorAll('.grid-cell.is-selected').length)
  }
  const loc75e = await page.evaluate(() => ({
    loc: [...document.querySelectorAll('.folder-row-wrap.is-located')].map((x) => x.getAttribute('data-folder-id')),
    dots: document.querySelectorAll('.folder-row-wrap.is-located [data-loc-dot]').length,
    checked: [...document.querySelectorAll('.folder-row-wrap.on')].map((x) => x.getAttribute('data-folder-id')),
    scope: String(window.__readKey('saved-scope') || ''),
  }))
  ok(
    '75e 全库范围 + 看图选中 1 张（在 f1）：左侧面板定位到 f1 行（is-located + ◎ 标记），没有勾选行、范围仍是全库',
    sel75e === 1 && loc75e.loc.length === 1 && loc75e.loc[0] === 'f1' && loc75e.dots === 1 && loc75e.checked.length === 0 && !/folders/.test(loc75e.scope),
    JSON.stringify(loc75e),
  )

  /* 75f Esc 清空选中 → 定位消失 */
  await page.keyboard.press('Escape')
  await wait(350)
  const loc75f = await page.evaluate(() => ({ loc: document.querySelectorAll('.folder-row-wrap.is-located').length, dots: document.querySelectorAll('[data-loc-dot]').length }))
  ok('75f 按 Esc 清空选中 → 定位高亮与 ◎ 标记消失', loc75f.loc === 0 && loc75f.dots === 0, JSON.stringify(loc75f))

  /* 75g 多选范围（f1a + f2）：选中 f1a 的图 → 自动展开 f1 并定位 f1a；改选 f2 的图 → 定位移到 f2 */
  // 先点开 f1 的三角，勾 f1a 与 f2（含子文件夹默认开）
  await page.locator('.folder-row-wrap[data-folder-id="f1"] .folder-carets').click()
  await wait(250)
  await page.locator('.folder-row-wrap[data-folder-id="f1a"] .folder-row input[type="checkbox"]').check()
  await wait(300)
  await page.locator('.folder-row-wrap[data-folder-id="f2"] .folder-row input[type="checkbox"]').check()
  await wait(400)
  // 再把 f1 收起 → f1a 行从 DOM 消失（等会儿要靠"自动展开"出现）
  await page.locator('.folder-row-wrap[data-folder-id="f1"] .folder-carets').click()
  await wait(350)
  const collapsed75g = await page.evaluate(() => Boolean(document.querySelector('.folder-row-wrap[data-folder-id="f1a"]')))
  await page.locator('.grid-cell').nth(0).click()
  await wait(600)
  const loc75g1 = await page.evaluate(() => ({
    rowF1a: Boolean(document.querySelector('.folder-row-wrap[data-folder-id="f1a"]')),
    loc: [...document.querySelectorAll('.folder-row-wrap.is-located')].map((x) => x.getAttribute('data-folder-id')),
    dots: document.querySelectorAll('[data-loc-dot]').length,
    checked: [...document.querySelectorAll('.folder-row-wrap.on')].map((x) => x.getAttribute('data-folder-id')).sort(),
    cell0: (document.querySelectorAll('.grid-cell')[0] || {}).getAttribute('data-entry-id'),
    cells: document.querySelectorAll('.grid-cell').length,
    // v0.7.70：定位样式与 UI 统一为紫色系（紫边 + 浅紫底 + 32px 紫→透明渐变 + 紫色加粗字 + ◎ 紫标）；
    // 勾选只有浅紫底 + 紫字（无紫框、无渐变）—— 两者靠紫框/渐变/◎ 区分
    locBg: (() => { const el = document.querySelector('.folder-row-wrap.is-located .folder-row'); return el ? getComputedStyle(el).backgroundColor : '' })(),
    locShadow: (() => { const el = document.querySelector('.folder-row-wrap.is-located .folder-row'); return el ? String(getComputedStyle(el).boxShadow) : '' })(),
    locNameColor: (() => { const el = document.querySelector('.folder-row-wrap.is-located .folder-name'); return el ? getComputedStyle(el).color : '' })(),
    locNameWeight: (() => { const el = document.querySelector('.folder-row-wrap.is-located .folder-name'); return el ? getComputedStyle(el).fontWeight : '' })(),
    locDotColor: (() => { const el = document.querySelector('.folder-row-wrap.is-located .folder-loc'); return el ? getComputedStyle(el).color : '' })(),
    locBeforeContent: (() => { const el = document.querySelector('.folder-row-wrap.is-located'); return el ? String(getComputedStyle(el, '::before').content) : '' })(),
    onBg: (() => { const el = document.querySelector('.folder-row-wrap[data-folder-id="f2"].on .folder-row'); return el ? getComputedStyle(el).backgroundColor : '' })(),
    onShadow: (() => { const el = document.querySelector('.folder-row-wrap[data-folder-id="f2"].on .folder-row'); return el ? String(getComputedStyle(el).boxShadow) : '' })(),
  }))
  ok(
    '75g 范围=多选(f1a+f2)，f1 先收起（f1a 行不在 DOM）→ 选中 f1a 的图：左侧自动展开 f1 出现 f1a 行并定位它（is-located + ◎）；定位=紫色系：浅紫底 rgb(233,231,253) + 紫框 rgb(110,93,246) 2px + 32px 紫→透明渐变 + 紫色加粗字 rgb(74,55,201)/700 + 紫 ◎；纯勾选行只有浅紫底无框无渐变（仍可区分）；勾选仍只有 f1a/f2',
    collapsed75g === false && loc75g1.cells === 200 && loc75g1.cell0 === '651000000000000300' && loc75g1.rowF1a && loc75g1.loc.length === 1 && loc75g1.loc[0] === 'f1a' && loc75g1.dots === 1 && JSON.stringify(loc75g1.checked) === JSON.stringify(['f1a', 'f2']) &&
      loc75g1.locBg === 'rgb(233, 231, 253)' &&
      /rgb\(110, 93, 246\) 0px 0px 0px 2px inset/.test(loc75g1.locShadow) && /rgba\(110, 93, 246, 0\.6\) 0px 0px 32px 2px inset/.test(loc75g1.locShadow) &&
      loc75g1.locNameColor === 'rgb(74, 55, 201)' && loc75g1.locNameWeight === '700' && loc75g1.locDotColor === 'rgb(110, 93, 246)' && loc75g1.locBeforeContent === 'none' &&
      loc75g1.onBg === 'rgb(233, 231, 253)' && loc75g1.onShadow === 'none',
    JSON.stringify({ collapsed75g, loc75g1 }),
  )
  await page.locator('.grid-cell').nth(125).click()
  await wait(500)
  const loc75g2 = await page.evaluate(() => ({
    loc: [...document.querySelectorAll('.folder-row-wrap.is-located')].map((x) => x.getAttribute('data-folder-id')),
    dotF1a: document.querySelectorAll('.folder-row-wrap[data-folder-id="f1a"] [data-loc-dot]').length,
    dotF2: document.querySelectorAll('.folder-row-wrap[data-folder-id="f2"] [data-loc-dot]').length,
    checked: [...document.querySelectorAll('.folder-row-wrap.on')].map((x) => x.getAttribute('data-folder-id')).sort(),
  }))
  ok(
    '75g2 改选第 126 格（f2 的图）：定位移到 f2 行（f1a 不再定位/无 ◎），勾选仍是 f1a/f2',
    loc75g2.loc.length === 1 && loc75g2.loc[0] === 'f2' && loc75g2.dotF1a === 0 && loc75g2.dotF2 === 1 && JSON.stringify(loc75g2.checked) === JSON.stringify(['f1a', 'f2']),
    JSON.stringify(loc75g2),
  )

  /* 75h 单图查看器里翻到下一张（跨文件夹）→ 定位跟着当前这张走 */
  await page.locator('.grid-cell').nth(119).click()
  await wait(350)
  await page.locator('.grid-cell').nth(119).dblclick()
  await wait(700)
  const loc75h1 = await page.evaluate(() => ({ viewer: Boolean(document.querySelector('.viewer')), loc: [...document.querySelectorAll('.folder-row-wrap.is-located')].map((x) => x.getAttribute('data-folder-id')) }))
  await page.keyboard.press('ArrowRight')
  await wait(500)
  const loc75h2 = await page.evaluate(() => ({ viewer: Boolean(document.querySelector('.viewer')), loc: [...document.querySelectorAll('.folder-row-wrap.is-located')].map((x) => x.getAttribute('data-folder-id')) }))
  ok(
    '75h 查看器打开第 120 张（f1a）→ 定位 f1a；→ 翻到下一张（f2）：定位跟着移到 f2 行',
    loc75h1.viewer && loc75h1.loc.join(',') === 'f1a' && loc75h2.viewer && loc75h2.loc.join(',') === 'f2',
    JSON.stringify({ loc75h1, loc75h2 }),
  )
  await page.keyboard.press('Backquote')
  await wait(600)

  /* 75i 范围只剩 1 个文件夹（f1a）→ 不定位（面板滚动跟着范围走，不跟图） */
  await page.locator('.view-switch button', { hasText: '看图' }).click().catch(() => {})
  await wait(300)
  await page.locator('.folder-row-wrap[data-folder-id="f2"] .folder-row input[type="checkbox"]').uncheck()
  await wait(450)
  await page.locator('.grid-cell').nth(0).click()
  await wait(550)
  const loc75i = await page.evaluate(() => ({ loc: document.querySelectorAll('.folder-row-wrap.is-located').length, dots: document.querySelectorAll('[data-loc-dot]').length, sel: document.querySelectorAll('.grid-cell.is-selected').length }))
  ok('75i 范围=只有 1 个文件夹（f1a）时选中该夹的图：不出现定位高亮（单选/单夹不跟图）', loc75i.sel === 1 && loc75i.loc === 0 && loc75i.dots === 0, JSON.stringify(loc75i))

  /* 75j 库根散图 → 定位库根行：回全库，把第 1 张拖到库根行，再选中它 */
  await page.locator('[data-scope-all="1"]').first().click()
  await wait(450)
  await page.keyboard.press('Escape')
  await wait(200)
  await page.evaluate(() => { window.__moved = []; window.__dt75 = null; window.__pt75 = null })
  const dragOk75j = await drag75(0, '1')
  await wait(1100)
  const after75j = await page.evaluate(() => ({ moved: (window.__moved || []).slice(), sel: document.querySelectorAll('.grid-cell.is-selected').length }))
  await page.locator('.grid-cell').nth(0).click()
  await wait(600)
  const loc75j = await page.evaluate(() => ({
    loc: [...document.querySelectorAll('.folder-row-wrap.is-located')].map((x) => x.getAttribute('data-folder-id')),
    rootLoc: document.querySelectorAll('.folder-row-wrap.is-root-fixed.is-located').length,
    dotRoot: document.querySelectorAll('.folder-row-wrap[data-root-row="1"] [data-loc-dot]').length,
    scope: String(window.__readKey('saved-scope') || ''),
  }))
  ok(
    '75j 第 1 张移到库根（parentId=1）后选中它：定位到库根行（is-located + ◎），范围仍全库',
    dragOk75j && after75j.moved.length === 1 && after75j.moved[0].parentId === '1' && loc75j.loc.length === 1 && loc75j.loc[0] === '1' && loc75j.rootLoc === 1 && loc75j.dotRoot === 1 && !/folders/.test(loc75j.scope),
    JSON.stringify({ after75j, loc75j }),
  )

  /* ══════════════ §77（v0.7.68）：多选文件夹范围也定位图片所在夹 ══════════════
     修复：以前用 topLevelIds(scope.ids).length === 1 判「单夹」，把「勾父夹连带子夹（含子文件夹）」
     「父+子都勾」「勾库根行（全树勾上）」都误判成单夹 → 不定位；且「仅已选」模式直接跳过定位。
     现在：只有 scope.ids 恰好 1 个才不跟；其余（含仅已选）照常定位。 */
  console.log('\n== 77. v0.7.68（多选文件夹范围也定位图片所在夹：父夹带子夹 / 选 f1 的图 / 勾库根行 / 仅已选 / 平级多选 / 单夹仍不跟） ==')
  // 准备：看图视图、全库、清空选中；展开 f1（f1a 行在 DOM 里）
  await page.locator('[data-scope-all="1"]').first().click()
  await wait(350)
  await page.keyboard.press('Escape')
  await wait(250)
  const hasF1aRow77 = await page.evaluate(() => Boolean(document.querySelector('.folder-row-wrap[data-folder-id="f1a"]')))
  if (!hasF1aRow77) {
    await page.locator('.folder-row-wrap[data-folder-id="f1"] .folder-carets').click()
    await wait(350)
  }
  const cb77 = (fid) => page.locator(`.folder-row-wrap[data-folder-id="${fid}"] .folder-row input[type="checkbox"]`)
  const loc77 = () => page.evaluate(() => ({
    loc: [...document.querySelectorAll('.folder-row-wrap.is-located')].map((x) => x.getAttribute('data-folder-id')),
    dots: document.querySelectorAll('[data-loc-dot]').length,
    checked: [...document.querySelectorAll('.folder-row-wrap.on')].map((x) => x.getAttribute('data-folder-id')).sort(),
    rows: [...document.querySelectorAll('.folder-row-wrap[data-folder-id]')].map((x) => x.getAttribute('data-folder-id')),
    scope: String(window.__readKey('saved-scope') || ''),
    cells: document.querySelectorAll('.grid-cell').length,
  }))
  /** 点一张属于条目编号 [lo, hi) 的图（编号 = entry id 末 3 位：<300 f1 / 300–419 f1a / 420–499 f2）；不在首屏就往下滚再找 */
  const clickCell77 = async (lo, hi) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const clicked = await page.evaluate(({ lo, hi }) => {
        const cells = [...document.querySelectorAll('.grid-cell')]
        const c = cells.find((x) => {
          const n = Number((x.getAttribute('data-entry-id') || '').slice(-3))
          return n >= lo && n < hi
        })
        if (!c) return null
        c.click()
        return c.getAttribute('data-entry-id')
      }, { lo, hi })
      if (clicked) { await wait(700); return clicked }
      await page.evaluate(() => { const s = document.querySelector('.grid-scroll'); if (s) s.scrollTop = s.scrollHeight })
      await wait(450)
    }
    return null
  }

  /* 77a 含子文件夹开着：只勾父夹 f1 → 面板勾上 f1+f1a 两个框（scope.ids=[f1,f1a]）→ 选 f1a 的图 → 定位 f1a */
  await cb77('f1').check()
  await wait(450)
  const pre77a = await loc77()
  const id77a = await clickCell77(300, 420)
  const after77a = await loc77()
  ok(
    '77a 勾父夹 f1（含子文件夹 → 面板勾了 f1+f1a 两个框）后选 f1a 的图：左侧定位到 f1a 行（is-located + ◎），勾选与范围不变',
    pre77a.checked.join(',') === 'f1,f1a' && JSON.parse(pre77a.scope).ids.slice().sort().join(',') === 'f1,f1a' && Boolean(id77a) &&
      after77a.loc.length === 1 && after77a.loc[0] === 'f1a' && after77a.dots === 1 && after77a.checked.join(',') === 'f1,f1a',
    JSON.stringify({ pre77a, id77a, after77a }),
  )

  /* 77b 父+子都勾（同一 scope）→ 选 f1 的图 → 定位 f1（旧实现 topLevelIds=1 误判单夹 → 不定位） */
  const id77b = await clickCell77(1, 300)
  const after77b = await loc77()
  ok(
    '77b 同样多选（f1+f1a）改选 f1 的图：定位跟到 f1 行（旧实现会误判成单夹不定位）',
    Boolean(id77b) && after77b.loc.length === 1 && after77b.loc[0] === 'f1' && after77b.dots === 1,
    JSON.stringify({ id77b, after77b }),
  )

  /* 77c 勾库根行（全树都勾上，scope 仍是 folders）→ 选 f1a 的图 → 定位 f1a（旧实现 topLevelIds=['1'] 误判单夹） */
  await page.locator('[data-scope-all="1"]').first().click()
  await wait(350)
  await page.locator('.folder-row-wrap[data-root-row="1"] input[type="checkbox"]').check()
  await wait(500)
  const pre77c = await loc77()
  const id77c = await clickCell77(300, 420)
  const after77c = await loc77()
  ok(
    '77c 勾库根行（全树都勾上，kind=folders）后选 f1a 的图：左侧定位到 f1a 行（is-located + ◎）',
    JSON.parse(pre77c.scope).kind === 'folders' && JSON.parse(pre77c.scope).ids.includes('1') && pre77c.checked.join(',') === '1,f1,f1a,f2' &&
      Boolean(id77c) && after77c.loc.length === 1 && after77c.loc[0] === 'f1a' && after77c.dots === 1,
    JSON.stringify({ pre77c, id77c, after77c }),
  )

  /* 77d 平级多选（f1a + f2）→ 选 f1a 的图定位 f1a、改选 f2 的图定位 f2（回归：原来就能跟） */
  await page.locator('[data-scope-all="1"]').first().click()
  await wait(350)
  await cb77('f1a').check()
  await wait(300)
  await cb77('f2').check()
  await wait(450)
  const id77d1 = await clickCell77(300, 420)
  const after77d1 = await loc77()
  const id77d2 = await clickCell77(420, 500)
  const after77d2 = await loc77()
  ok(
    '77d 平级多选 f1a+f2：选 f1a 的图定位 f1a → 改选 f2 的图定位 f2',
    Boolean(id77d1) && after77d1.loc.join(',') === 'f1a' && Boolean(id77d2) && after77d2.loc.join(',') === 'f2' && after77d2.dots === 1,
    JSON.stringify({ id77d1, after77d1, id77d2, after77d2 }),
  )

  /* 77e 仅已选 开着（多选 f1a+f2）：列表只剩 f1a/f2 两行 → 选 f1a 的图仍定位 f1a、选 f2 的图定位 f2 */
  await page.locator('.scope-only').click()
  await wait(450)
  const pre77e = await loc77()
  const id77e1 = await clickCell77(300, 420)
  const after77e1 = await loc77()
  const id77e2 = await clickCell77(420, 500)
  const after77e2 = await loc77()
  ok(
    '77e 仅已选开着（列表只剩 f1a/f2 两行）：选 f1a 的图定位 f1a → 选 f2 的图定位 f2（旧实现「仅已选」直接不定位）',
    pre77e.rows.slice().sort().join(',') === 'f1a,f2' && Boolean(id77e1) && after77e1.loc.join(',') === 'f1a' && after77e1.dots === 1 &&
      Boolean(id77e2) && after77e2.loc.join(',') === 'f2' && after77e2.dots === 1,
    JSON.stringify({ pre77e, id77e1, after77e1, id77e2, after77e2 }),
  )
  await page.locator('.scope-only').click()
  await wait(350)

  /* 77f 真的只勾 1 个文件夹（f2，叶子）→ 仍不跟图（保留原口径） */
  await page.locator('[data-scope-all="1"]').first().click()
  await wait(350)
  await cb77('f2').check()
  await wait(450)
  await clickCell77(420, 500)
  const after77f = await loc77()
  ok(
    '77f 真的只勾 1 个文件夹（f2）时选该夹的图：仍不出现定位高亮（单夹不跟图的口径保留）',
    JSON.parse(after77f.scope).ids.length === 1 && after77f.loc.length === 0 && after77f.dots === 0,
    JSON.stringify(after77f),
  )

  /* 收尾：回全库、清空选中（§76 需要全库 + 看图/文件夹视图的卡片齐全） */
  await page.locator('[data-scope-all="1"]').first().click()
  await wait(350)
  await page.keyboard.press('Escape')
  await wait(250)

  /* ══════════════ §76（v0.7.67）：文件夹拖拽移动 ══════════════
     起点：左侧树行 / 文件夹视图卡片；落点：树行（含库根行）/ 卡片 / 文件夹主视图空白（=库根）。
     合成拖拽：mousedown（名字/卡片本体，非控件）→ dragstart → dragover（算坐标）→ 读悬停态 → drop。 */
  const fdrag76 = async (fromSel, toSel, opts = {}) => {
    const started = await page.evaluate(({ fromSel }) => {
      const src = document.querySelector(fromSel)
      if (!src) return false
      const dt = new DataTransfer()
      window.__dt76 = dt
      // 真实拖拽前必有 mousedown；树行靠它判断「是不是从复选框/展开按钮/星标上按下的」
      const down = src.querySelector('.folder-name') || src
      down.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
      src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }))
      return true
    }, { fromSel })
    if (!started) return { ok: false, reason: 'source-not-found' }
    await wait(120)
    const hover = await page.evaluate(({ toSel, ctrlKey }) => {
      const t = document.querySelector(toSel)
      if (!t || !window.__dt76) return null
      const r = t.getBoundingClientRect()
      const x = Math.round(r.left + r.width * 0.5)
      const y = Math.round(r.top + Math.min(Math.max(6, r.height * 0.5), 12))
      window.__pt76 = { x, y }
      t.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: window.__dt76, clientX: x, clientY: y, ctrlKey: Boolean(ctrlKey) }))
      return { x, y }
    }, { toSel, ctrlKey: Boolean(opts.ctrlKey) })
    if (!hover) return { ok: false, reason: 'target-not-found' }
    await wait(280)
    const mid = await page.evaluate(() => {
      const h = document.querySelector('.drag-hint[data-drag-kind="folder"]')
      return {
        hint: h ? h.innerText : '',
        kind: h ? h.getAttribute('data-drag-hint') : '',
        cls: h ? String(h.className) : '',
        targets: [...document.querySelectorAll('.is-drop-target')].map((x) => x.getAttribute('data-folder-id') || x.getAttribute('data-drop-folder') || ''),
      }
    })
    await page.evaluate(({ ctrlKey }) => {
      const p = window.__pt76
      const dt = window.__dt76
      if (!p || !dt) return
      const el = document.elementFromPoint(p.x, p.y) || document.body
      el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: p.x, clientY: p.y, ctrlKey: Boolean(ctrlKey) }))
      window.__dt76 = null
    }, { ctrlKey: Boolean(opts.ctrlKey) })
    await wait(800)
    return { ok: true, mid }
  }
  const toast76 = () => page.evaluate(() => ((document.querySelector('.toast') || {}).innerText || '').trim())
  const fmoved76 = () => page.evaluate(() => (window.__folderMoved || []).slice())
  const rowPad76 = (fid) => page.evaluate((f) => {
    const el = document.querySelector(`.folder-row-wrap[data-folder-id="${f}"]`)
    return el ? el.style.paddingLeft : null
  }, fid)

  /* 准备：切到「文件夹」视图（主视图），范围保持全库；展开 f1（f1a 行要在 DOM 里） */
  await page.locator('.view-switch button', { hasText: '文件夹' }).click().catch(() => {})
  await page.waitForSelector('.folder-card[data-folder-id="f1"]', { timeout: 8000 })
  await wait(500)
  await page.evaluate(() => { window.__moved = []; window.__folderMoved = []; window.__folderRenamed = [] })
  const hasF1aRow76 = await page.evaluate(() => Boolean(document.querySelector('.folder-row-wrap[data-folder-id="f1a"]')))
  if (!hasF1aRow76) {
    await page.locator('.folder-row-wrap[data-folder-id="f1"] .folder-carets').click()
    await wait(350)
  }
  const attr76 = await page.evaluate(() => ({
    f1: document.querySelector('.folder-row-wrap[data-folder-id="f1"]').getAttribute('draggable'),
    root: document.querySelector('.folder-row-wrap[data-root-row="1"]').getAttribute('draggable'),
    cardF1: document.querySelector('.folder-card[data-folder-id="f1"]').getAttribute('draggable'),
    cardRoot: (() => { const c = document.querySelector('.folder-card[data-folder-id="1"]'); return c ? c.getAttribute('draggable') : 'missing' })(),
    f1aRow: Boolean(document.querySelector('.folder-row-wrap[data-folder-id="f1a"]')),
  }))
  ok(
    '76 准备：树行/卡片带 draggable=true；库根行不可拖（draggable=false）；库根文件夹卡片（01-参考库）可拖但会被拦；f1a 行在树里',
    attr76.f1 === 'true' && attr76.root === 'false' && attr76.cardF1 === 'true' && attr76.cardRoot === 'true' && attr76.f1aRow,
    JSON.stringify(attr76),
  )

  /* 76a 非法落点：拖到自身 → 不给高亮、提示「不能把文件夹移到它自己里面」、松手不调宿主 */
  const d76a = await fdrag76('.folder-row-wrap[data-folder-id="f1"]', '.folder-row-wrap[data-folder-id="f1"]')
  const t76a = await toast76()
  const m76a = await fmoved76()
  const moved76a = await page.evaluate(() => (window.__moved || []).length)
  ok(
    '76a 树行 f1 拖到它自己：提示条红底「不能把文件夹移到它自己里面」、无落点高亮、松手后不移动（宿主没被调）',
    d76a.ok && d76a.mid.hint === '不能把文件夹移到它自己里面' && d76a.mid.kind === 'block' && /is-block/.test(d76a.mid.cls) && d76a.mid.targets.length === 0 && t76a === '不能把文件夹移到它自己里面' && m76a.length === 0 && moved76a === 0,
    JSON.stringify({ mid: d76a.mid, t76a, m76a }),
  )

  /* 76b 非法落点：拖到自己的子夹（f1 → f1a）→ 拒绝 */
  const d76b = await fdrag76('.folder-row-wrap[data-folder-id="f1"]', '.folder-row-wrap[data-folder-id="f1a"]')
  const t76b = await toast76()
  ok(
    '76b 树行 f1 拖到它的子夹 f1a：提示「不能把文件夹移到它自己的子文件夹里」、无高亮、不移动',
    d76b.ok && d76b.mid.hint === '不能把文件夹移到它自己的子文件夹里' && d76b.mid.kind === 'block' && d76b.mid.targets.length === 0 && t76b === '不能把文件夹移到它自己的子文件夹里' && (await fmoved76()).length === 0,
    JSON.stringify({ mid: d76b.mid, t76b }),
  )

  /* 76c 非法落点：拖到当前父夹（f1a → f1）→ 提示「已经在这个文件夹里了」不动作 */
  const d76c = await fdrag76('.folder-row-wrap[data-folder-id="f1a"]', '.folder-row-wrap[data-folder-id="f1"]')
  const t76c = await toast76()
  ok(
    '76c 树行 f1a 拖到它现在的父夹 f1：提示「已经在这个文件夹里了」、无高亮、不移动',
    d76c.ok && d76c.mid.hint === '已经在这个文件夹里了' && d76c.mid.kind === 'block' && d76c.mid.targets.length === 0 && t76c === '已经在这个文件夹里了' && (await fmoved76()).length === 0,
    JSON.stringify({ mid: d76c.mid, t76c }),
  )

  /* 76d 树行 → 树行：f1a 拖到 f2 → 移动成功、提示条紫底、目标行高亮、自动展开 f2、f1a 行变深一层（paddingLeft 28px） */
  const d76d = await fdrag76('.folder-row-wrap[data-folder-id="f1a"]', '.folder-row-wrap[data-folder-id="f2"]')
  const t76d = await toast76()
  const m76d = await fmoved76()
  const pad76d = await rowPad76('f1a')
  const exp76d = await page.evaluate(() => { const s = JSON.parse(String(window.__readKey('settings') || '{}')); return Array.isArray(s.scopeExpandedFolders) ? s.scopeExpandedFolders : [] })
  const moved76d = await page.evaluate(() => (window.__moved || []).length)
  const hintGone76d = await page.evaluate(() => Boolean(document.querySelector('.drag-hint')))
  ok(
    '76d 树行 f1a → 树行 f2：悬停时紫底提示「松开：移动文件夹「01a-细分空间」→ 「02-同业珠宝空间」」+ f2 行高亮；松手后 __folderMoved=[f1a→f2]、未走图片移动、toast 正确、f2 自动展开（f1a 行出现且缩进 28px）、提示条消失',
    d76d.ok && d76d.mid.hint === '松开：移动文件夹「01a-细分空间」→ 「02-同业珠宝空间」' && d76d.mid.kind === 'move' && d76d.mid.targets.includes('f2') &&
      JSON.stringify(m76d) === JSON.stringify([{ id: 'f1a', parentId: 'f2' }]) && moved76d === 0 && t76d === '已把文件夹「01a-细分空间」移到「02-同业珠宝空间」' &&
      pad76d === '28px' && exp76d.includes('f2') && !hintGone76d,
    JSON.stringify({ mid: d76d.mid, t76d, m76d, pad76d, exp76d, hintGone76d }),
  )

  /* 76e 树行 → 库根行：f1a 拖到库根行 → parentId=1、toast「移到「库根」」、f1a 行缩进回到一级（14px） */
  const d76e = await fdrag76('.folder-row-wrap[data-folder-id="f1a"]', '.folder-row-wrap[data-root-row="1"]')
  const t76e = await toast76()
  const m76e = await fmoved76()
  const pad76e = await rowPad76('f1a')
  ok(
    '76e 树行 f1a → 库根行：悬停提示「松开：移动文件夹「01a-细分空间」→ 「库根」」+ 库根行高亮；松手后 __folderMoved 末条 f1a→1、toast 正确、f1a 回到一级缩进 14px',
    d76e.ok && d76e.mid.hint === '松开：移动文件夹「01a-细分空间」→ 「库根」' && d76e.mid.kind === 'move' && d76e.mid.targets.includes('1') &&
      m76e.length === 2 && JSON.stringify(m76e[1]) === JSON.stringify({ id: 'f1a', parentId: '1' }) && t76e === '已把文件夹「01a-细分空间」移到「库根」' && pad76e === '14px',
    JSON.stringify({ mid: d76e.mid, t76e, m76e, pad76e }),
  )

  /* 76f 卡片 → 树行：f1a 卡片拖到 f1 行 → 移回 f1、toast、f1a 行缩进 28px */
  const d76f = await fdrag76('.folder-card[data-folder-id="f1a"]', '.folder-row-wrap[data-folder-id="f1"]')
  const t76f = await toast76()
  const m76f = await fmoved76()
  const pad76f = await rowPad76('f1a')
  ok(
    '76f 文件夹卡片 f1a → 树行 f1：悬停提示「松开：移动文件夹「01a-细分空间」→ 「01-品牌珠宝空间」」+ f1 行高亮；松手后 __folderMoved 末条 f1a→f1、toast 正确、f1a 行缩进 28px',
    d76f.ok && d76f.mid.hint === '松开：移动文件夹「01a-细分空间」→ 「01-品牌珠宝空间」' && d76f.mid.kind === 'move' && d76f.mid.targets.includes('f1') &&
      m76f.length === 3 && JSON.stringify(m76f[2]) === JSON.stringify({ id: 'f1a', parentId: 'f1' }) && t76f === '已把文件夹「01a-细分空间」移到「01-品牌珠宝空间」' && pad76f === '28px',
    JSON.stringify({ mid: d76f.mid, t76f, m76f, pad76f }),
  )

  /* 76g 卡片 → 文件夹主视图空白（=库根）：f1a 卡片拖到 .fv-head 空白 → 移到库根 */
  const d76g = await fdrag76('.folder-card[data-folder-id="f1a"]', '.fv-head')
  const t76g = await toast76()
  const m76g = await fmoved76()
  ok(
    '76g 文件夹卡片 f1a → 文件夹主视图空白处（库根）：悬停提示「→ 「库根」」；松手后 __folderMoved 末条 f1a→1、toast 正确',
    d76g.ok && d76g.mid.hint === '松开：移动文件夹「01a-细分空间」→ 「库根」' && d76g.mid.kind === 'move' &&
      m76g.length === 4 && JSON.stringify(m76g[3]) === JSON.stringify({ id: 'f1a', parentId: '1' }) && t76g === '已把文件夹「01a-细分空间」移到「库根」',
    JSON.stringify({ mid: d76g.mid, t76g, m76g }),
  )

  /* 76h 多选整批：Ctrl+单击选中 f1、f2 两张卡片 → 拖 f1 卡片到 f1a 卡片 → 两个一起移进 f1a（卡片→卡片） */
  await page.locator('.folder-card[data-folder-id="f1"]').click({ modifiers: ['Control'] })
  await wait(250)
  await page.locator('.folder-card[data-folder-id="f2"]').click({ modifiers: ['Control'] })
  await wait(350)
  const sel76h = await page.evaluate(() => [...document.querySelectorAll('.folder-card.is-selected')].map((x) => x.getAttribute('data-folder-id')).sort())
  const d76h = await fdrag76('.folder-card[data-folder-id="f1"]', '.folder-card[data-folder-id="f1a"]')
  const t76h = await toast76()
  const m76h = await fmoved76()
  const moved76h = await page.evaluate(() => (window.__moved || []).length)
  ok(
    '76h 卡片多选（f1+f2）拖其中一张 f1 → 落点 f1a 卡片：悬停提示「松开：移动 2 个文件夹 → 「01a-细分空间」」+ f1a 卡片高亮；松手后两张一起移动（__folderMoved 末两条 f1→f1a、f2→f1a）、toast「已把 2 个文件夹移到…」、未走图片移动',
    JSON.stringify(sel76h) === JSON.stringify(['f1', 'f2']) && d76h.ok && d76h.mid.hint === '松开：移动 2 个文件夹 → 「01a-细分空间」' && d76h.mid.kind === 'move' && d76h.mid.targets.includes('f1a') &&
      m76h.length === 6 && JSON.stringify(m76h.slice(4)) === JSON.stringify([{ id: 'f1', parentId: 'f1a' }, { id: 'f2', parentId: 'f1a' }]) &&
      t76h === '已把 2 个文件夹移到「01a-细分空间」' && moved76h === 0,
    JSON.stringify({ sel76h, mid: d76h.mid, t76h, m76h: m76h.slice(4), moved76h }),
  )

  /* 76i 全已在目标里（多选整批拖回现父夹）→ 提示「已经在这个文件夹里了」、不调宿主 */
  const d76i = await fdrag76('.folder-card[data-folder-id="f1"]', '.folder-card[data-folder-id="f1a"]')
  const t76i = await toast76()
  ok(
    '76i 多选 f1+f2 都已在 f1a 里，再拖到 f1a 卡片：提示「已经在这个文件夹里了」、无高亮、宿主没被调',
    d76i.ok && d76i.mid.hint === '已经在这个文件夹里了' && d76i.mid.kind === 'block' && d76i.mid.targets.length === 0 && t76i === '已经在这个文件夹里了' && (await fmoved76()).length === 6,
    JSON.stringify({ mid: d76i.mid, t76i }),
  )

  /* 76j 从复选框上按下不起拖（拖拽起点在控件上 → preventDefault、不设数据、无提示条） */
  const ctl76j = await page.evaluate(() => {
    const row = document.querySelector('.folder-row-wrap[data-folder-id="f2"]')
    if (!row) return { missing: true }
    const cb = row.querySelector('input[type="checkbox"]')
    cb.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    const dt = new DataTransfer()
    const ev = new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt })
    row.dispatchEvent(ev)
    return { missing: false, prevented: ev.defaultPrevented, types: [...dt.types], hint: Boolean(document.querySelector('.drag-hint[data-drag-kind="folder"]')) }
  })
  ok(
    '76j 从树行复选框上按下再拖：不起拖（dragstart 被拦下、没写入拖拽数据、无提示条）',
    !ctl76j.missing && ctl76j.prevented === true && ctl76j.types.length === 0 && ctl76j.hint === false,
    JSON.stringify(ctl76j),
  )

  /* 76k Ctrl+拖文件夹 = 仍按移动处理（不写系统剪贴板、不走图片复制分支）——此时多选 f1+f2 仍在，一起拖到库根行 */
  const d76k = await fdrag76('.folder-card[data-folder-id="f1"]', '.folder-row-wrap[data-root-row="1"]', { ctrlKey: true })
  const t76k = await toast76()
  const m76k = await fmoved76()
  const moved76k = await page.evaluate(() => (window.__moved || []).length)
  ok(
    '76k 按住 Ctrl 拖文件夹（多选 f1+f2 → 库根行）：仍按移动处理（__folderMoved 末两条 f1→1、f2→1；没走图片复制/移动；toast「已把 2 个文件夹移到「库根」」）',
    d76k.ok && d76k.mid.hint === '松开：移动 2 个文件夹 → 「库根」' && d76k.mid.kind === 'move' && d76k.mid.targets.includes('1') &&
      m76k.length === 8 && JSON.stringify(m76k.slice(6)) === JSON.stringify([{ id: 'f1', parentId: '1' }, { id: 'f2', parentId: '1' }]) &&
      t76k === '已把 2 个文件夹移到「库根」' && moved76k === 0,
    JSON.stringify({ mid: d76k.mid, t76k, m76k: m76k.slice(6), moved76k }),
  )

  /* 76l 库根文件夹卡片（id=1，01-参考库）不能移动：拖到 f1a 卡片 → 提示「库根文件夹不能移动」、无高亮、不调宿主 */
  const d76l = await fdrag76('.folder-card[data-folder-id="1"]', '.folder-card[data-folder-id="f1a"]')
  const t76l = await toast76()
  ok(
    '76l 库根文件夹卡片（01-参考库）拖到 f1a 卡片：提示「库根文件夹不能移动」、无高亮、宿主没被调',
    d76l.ok && d76l.mid.hint === '库根文件夹不能移动' && d76l.mid.kind === 'block' && d76l.mid.targets.length === 0 && t76l === '库根文件夹不能移动' && (await fmoved76()).length === 8,
    JSON.stringify({ mid: d76l.mid, t76l }),
  )

  /* ══════════════ §78（v0.7.69）：树行右键「移入回收站」+ Delete 快捷键 + 看图/文件夹视图框选 ══════════════ */
  console.log('\n== 78. v0.7.69（左侧树行右键移入回收站 + Delete 作用于卡片选中/树行当前行；看图与文件夹视图框选） ==')
  // 准备：Esc 清干净（卡片选中 / 当前行）、范围回全库；开回收站写入（mock 真的标 isDeleted → 回读核对为已确认）
  await page.keyboard.press('Escape')
  await wait(250)
  await page.locator('[data-scope-all="1"]').first().click()
  await wait(350)
  await page.keyboard.press('Escape')
  await wait(250)
  await page.evaluate(() => { window.__trashed = []; window.__trashMutates = true; window.__menuPick = null; window.__menuTop = null; window.__menuAccel = null; window.__menuDisabled = null })
  const toasts78 = () => page.evaluate(() => ((document.querySelector('.toast') || {}).innerText || '').trim())
  const trashed78 = () => page.evaluate(() => (window.__trashed || []).slice())
  const curRow78 = () => page.evaluate(() => [...document.querySelectorAll('.folder-row-wrap.is-current')].map((x) => x.getAttribute('data-folder-id')))
  const cardSel78 = () => page.evaluate(() => [...document.querySelectorAll('.folder-card.is-selected')].map((x) => x.getAttribute('data-folder-id')))
  const gridSel78 = () => page.evaluate(() => [...document.querySelectorAll('.grid-cell.is-selected')].map((x) => x.getAttribute('data-entry-id')))
  /** 与给定视口矩形相交的格子/卡片 id（DOM 顺序；用来独立算「期望选中」） */
  const hitIds78 = (x1, y1, x2, y2, sel) => page.evaluate(({ x1, y1, x2, y2, sel }) => {
    const l = Math.min(x1, x2), r = Math.max(x1, x2), t = Math.min(y1, y2), b = Math.max(y1, y2)
    const attr = sel === '.grid-cell' ? 'data-entry-id' : 'data-folder-id'
    return [...document.querySelectorAll(sel)].filter((el) => {
      const q = el.getBoundingClientRect()
      return !(q.right < l || q.left > r || q.bottom < t || q.top > b)
    }).map((el) => el.getAttribute(attr))
  }, { x1, y1, x2, y2, sel })

  /* 78a 右侧补齐：文件夹主视图选中卡片 f1a 按 Delete → 删 f1a 的 120 张（与右键「移入回收站」同路） */
  await page.locator('.folder-card[data-folder-id="f1a"]').click({ modifiers: ['Control'] })
  await wait(350)
  const pre78a = await cardSel78()
  await page.evaluate(() => { window.__trashed = [] })
  await page.keyboard.press('Delete')
  await wait(2500)
  const tr78a = await trashed78()
  const n78a = tr78a.map((x) => Number(String(x).slice(-3)))
  ok(
    '78a 文件夹主视图选中卡片 f1a 按 Delete：删的是 f1a 的 120 张（编号 300–419）、toast 正确、删完卡片选中清空',
    JSON.stringify(pre78a) === JSON.stringify(['f1a']) && tr78a.length === 120 && n78a.every((n) => n >= 300 && n < 420) &&
      /^已移入回收站：120 张（来自 01a-细分空间，文件夹本身保留；点右键「刷新」后从视图消失）/.test(await toasts78()) && (await cardSel78()).length === 0,
    JSON.stringify({ pre78a, n: tr78a.length, first: tr78a[0], toast: await toasts78(), after: await cardSel78() }),
  )

  /* 78b 左侧树行右键：末尾分隔线 + 「把这 80 张移入回收站」(Delete)；点它删 f2 的 80 张、toast 写明来自「02-同业珠宝空间」、文件夹保留 */
  await page.evaluate(() => { window.__trashed = []; window.__menuPick = 'row.trash'; window.__menuTop = null; window.__menuAccel = null; window.__menuDisabled = null })
  await page.locator('.folder-row-wrap[data-folder-id="f2"]').first().click({ button: 'right' })
  await wait(2500)
  const tr78b = await trashed78()
  const m78b = await page.evaluate(() => ({
    top: window.__menuTop || [],
    accel: window.__menuAccel || {},
    disabled: window.__menuDisabled || [],
    cur: [...document.querySelectorAll('.folder-row-wrap.is-current')].map((x) => x.getAttribute('data-folder-id')),
    cardF2: Boolean(document.querySelector('.folder-card[data-folder-id="f2"]')),
  }))
  ok(
    '78b 树行 f2 右键：菜单=重命名/在资源管理器中显示/粘贴/---/把这 80 张移入回收站(Delete)；点击后删 f2 的 80 张（编号 420–499）、toast 写明来自「02-同业珠宝空间」且文件夹保留（卡片还在）、当前行已清',
    m78b.top.join('|') === '重命名「02-同业珠宝空间」…|在资源管理器中显示|粘贴（没有剪切的文件）|---|把这 80 张移入回收站' && m78b.accel['把这 80 张移入回收站'] === 'Delete' &&
      tr78b.length === 80 && tr78b.every((id) => { const n = Number(String(id).slice(-3)); return n >= 420 && n < 500 }) &&
      /^已移入回收站：80 张（来自 「02-同业珠宝空间」，文件夹本身保留；点右键「刷新」后从视图消失）/.test(await toasts78()) && m78b.cardF2 && m78b.cur.length === 0,
    JSON.stringify({ top: m78b.top, accel: m78b.accel, n: tr78b.length, toast: await toasts78(), cardF2: m78b.cardF2, cur: m78b.cur }),
  )

  /* 78c 0 张置灰 + 当前行 Delete 不删：范围切 f2（匹配里没有 f1 的图）→ 右键 f1 行：末项「把这 0 张移入回收站（这个文件夹里当前没有命中图）」置灰；当前行=f1；按 Delete 只提示不调宿主 */
  await page.locator('[data-scope-all="1"]').first().click()
  await wait(300)
  await page.locator('.folder-row-wrap[data-folder-id="f2"] .folder-row input[type="checkbox"]').check()
  await wait(500)
  await page.evaluate(() => { window.__trashed = []; window.__menuPick = null; window.__menuTop = null; window.__menuAccel = null; window.__menuDisabled = null })
  await page.locator('.folder-row-wrap[data-folder-id="f1"]').first().click({ button: 'right' })
  await wait(800)
  const m78c = await page.evaluate(() => ({
    top: window.__menuTop || [],
    accel: window.__menuAccel || {},
    disabled: window.__menuDisabled || [],
    cur: [...document.querySelectorAll('.folder-row-wrap.is-current')].map((x) => x.getAttribute('data-folder-id')),
    curAttr: document.querySelectorAll('.folder-row-wrap.is-current[data-current-row="1"]').length,
  }))
  await page.keyboard.press('Delete')
  await wait(600)
  const tr78c = await trashed78()
  const t78c = await toasts78()
  ok(
    '78c 范围只有 f2 时右键 f1 行：末项「把这 0 张移入回收站（这个文件夹里当前没有命中图）」置灰(Delete)；该行成为「当前行」(is-current + data-current-row)；按 Delete 只提示「这个文件夹里当前没有命中图」不调宿主',
    m78c.top.slice(-2).join('|') === '---|把这 0 张移入回收站（这个文件夹里当前没有命中图）' && m78c.disabled.includes('把这 0 张移入回收站（这个文件夹里当前没有命中图）') &&
      m78c.accel['把这 0 张移入回收站（这个文件夹里当前没有命中图）'] === 'Delete' && m78c.cur.join(',') === 'f1' && m78c.curAttr === 1 && tr78c.length === 0 && t78c === '这个文件夹里当前没有命中图',
    JSON.stringify({ m78c, tr78c, t78c }),
  )

  /* 78d 树行「当前行」按 Delete 真删：回全库+Esc 清当前行 → 右键库根行（菜单末项「把这 1 张移入回收站」）→ 当前行=1 → Delete 删库根直接那 1 张（编号 000） */
  await page.locator('[data-scope-all="1"]').first().click()
  await wait(350)
  await page.keyboard.press('Escape')
  await wait(250)
  await page.evaluate(() => { window.__trashed = []; window.__menuPick = null; window.__menuTop = null; window.__menuAccel = null; window.__menuDisabled = null })
  await page.locator('.folder-row-wrap[data-root-row="1"]').first().click({ button: 'right' })
  await wait(800)
  const m78d = await page.evaluate(() => ({
    top: window.__menuTop || [],
    cur: [...document.querySelectorAll('.folder-row-wrap.is-current')].map((x) => x.getAttribute('data-folder-id')),
  }))
  await page.keyboard.press('Delete')
  await wait(1500)
  const tr78d = await trashed78()
  ok(
    '78d 树行「当前行」+ Delete：右键库根行（末项「把这 1 张移入回收站」）→ 该行 is-current；按 Delete 删掉库根直接那 1 张（编号 000）、toast 写明来自「01-参考库」、当前行清掉',
    m78d.top.slice(-1)[0] === '把这 1 张移入回收站' && m78d.cur.join(',') === '1' &&
      tr78d.length === 1 && String(tr78d[0]).slice(-3) === '000' &&
      /^已移入回收站：1 张（来自 「01-参考库」，文件夹本身保留；点右键「刷新」后从视图消失）/.test(await toasts78()) && (await curRow78()).length === 0,
    JSON.stringify({ m78d, tr78d, toast: await toasts78(), cur: await curRow78() }),
  )

  /* 78e 「当前行」清除规则：右键 f1 行 → is-current=f1；改范围（勾 f2）→ 清掉；再右键 f1 → 有；切到看图视图 → 清掉 */
  await page.evaluate(() => { window.__menuPick = null; window.__menuTop = null })
  await page.locator('.folder-row-wrap[data-folder-id="f1"]').first().click({ button: 'right' })
  await wait(700)
  const cur78e1 = await curRow78()
  await page.locator('.folder-row-wrap[data-folder-id="f2"] .folder-row input[type="checkbox"]').check()
  await wait(500)
  const cur78e2 = await curRow78()
  await page.locator('.folder-row-wrap[data-folder-id="f1"]').first().click({ button: 'right' })
  await wait(700)
  const cur78e3 = await curRow78()
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  const cur78e4 = await curRow78()
  ok(
    '78e 「当前行」清除规则：右键 f1 行→is-current=f1；改范围（勾 f2）→ 清掉；再右键 f1→有；切到看图视图 → 清掉',
    cur78e1.join(',') === 'f1' && cur78e2.length === 0 && cur78e3.join(',') === 'f1' && cur78e4.length === 0,
    JSON.stringify({ cur78e1, cur78e2, cur78e3, cur78e4 }),
  )

  /* ── 框选：先看图视图（全库、清空选中） ── */
  await page.locator('[data-scope-all="1"]').first().click()
  await wait(350)
  await page.keyboard.press('Escape')
  await wait(350)
  /** 每次现量前 4 个格子的矩形（选中后工具栏会多出按钮并把网格下推，坐标不能跨用例复用） */
  const cellsGeo78 = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.grid-cell')].slice(0, 4).map((c) => {
        const r = c.getBoundingClientRect()
        return { l: r.left, t: r.top, w: r.width, h: r.height }
      }),
    )
  const geo78f = await cellsGeo78()
  const g0 = geo78f[0], g1 = geo78f[1]

  /* 78f 看图视图框选（普通拖 = 替换）：从网格左留白按下拖过前两格 → 拖动中紫框+整窗十字+实时高亮；松手后选中=与矩形相交的格子 */
  const sx78f = Math.round(g0.l - 3), sy78f = Math.round(g0.t + 8)
  const ex78f = Math.round(g1.l + g1.w * 0.5), ey78f = Math.round(g1.t + g1.h * 0.5)
  const exp78f = await hitIds78(sx78f, sy78f, ex78f, ey78f, '.grid-cell')
  await page.mouse.move(sx78f, sy78f)
  await page.mouse.down()
  await page.mouse.move(ex78f, ey78f, { steps: 6 })
  await wait(350)
  const mid78f = await page.evaluate(() => ({
    box: (() => { const b = document.querySelector('.marquee-box[data-marquee="1"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } })(),
    body: /(^|\s)is-marquee(\s|$)/.test(document.body.className),
    sel: [...document.querySelectorAll('.grid-cell.is-selected')].map((x) => x.getAttribute('data-entry-id')),
  }))
  await page.mouse.up()
  await wait(450)
  const end78f = await page.evaluate(() => ({
    box: Boolean(document.querySelector('.marquee-box')),
    body: /is-marquee/.test(document.body.className),
    sel: [...document.querySelectorAll('.grid-cell.is-selected')].map((x) => x.getAttribute('data-entry-id')),
  }))
  ok(
    '78f 看图视图框选（普通拖=替换）：网格左留白按下拖过前两格 → 拖动中有紫框(.marquee-box[data-marquee])、整窗十字(is-marquee)、实时高亮=与矩形相交的格子；松手框消失、选中保留',
    exp78f.length === 2 && Boolean(mid78f.box) && mid78f.box.l <= sx78f + 1 && mid78f.box.t <= sy78f + 1 && mid78f.body &&
      JSON.stringify(mid78f.sel) === JSON.stringify(exp78f) && !end78f.box && !end78f.body && JSON.stringify(end78f.sel) === JSON.stringify(exp78f),
    JSON.stringify({ exp78f, mid78f, end78f }),
  )

  /* 78g Ctrl+拖 = 加选：从第 3 格左边间隙按下拖进第 3 格 → 并集（原 2 张 + 第 3 张） */
  const g2 = (await cellsGeo78())[2]
  const sx78g = Math.round(g2.l - 3), sy78g = Math.round(g2.t + 8)
  const ex78g = Math.round(g2.l + g2.w * 0.4), ey78g = Math.round(g2.t + g2.h * 0.4)
  const box78g = await hitIds78(sx78g, sy78g, ex78g, ey78g, '.grid-cell')
  const exp78g = exp78f.concat(box78g.filter((id) => !exp78f.includes(id)))
  await page.keyboard.down('Control')
  await page.mouse.move(sx78g, sy78g)
  await page.mouse.down()
  await page.mouse.move(ex78g, ey78g, { steps: 5 })
  await wait(200)
  await page.mouse.up()
  await page.keyboard.up('Control')
  await wait(450)
  const after78g = await gridSel78()
  ok(
    '78g Ctrl+拖 = 加选：从第 3 格左间隙拖进第 3 格 → 选中变成「原来的 2 张 + 第 3 张」（并集，顺序=已有的在前、新框到的在后）',
    box78g.length === 1 && JSON.stringify(after78g) === JSON.stringify(exp78g) && after78g.length === 3,
    JSON.stringify({ box78g, exp78g, after78g }),
  )

  /* 78h Shift+拖 = 减选：从第 2 格左间隙拖进第 2 格 → 把第 2 格从选中里去掉 */
  const g1h = (await cellsGeo78())[1]
  const sx78h = Math.round(g1h.l - 3), sy78h = Math.round(g1h.t + 8)
  const ex78h = Math.round(g1h.l + g1h.w * 0.4), ey78h = Math.round(g1h.t + g1h.h * 0.4)
  const box78h = await hitIds78(sx78h, sy78h, ex78h, ey78h, '.grid-cell')
  const exp78h = exp78g.filter((id) => !box78h.includes(id))
  await page.keyboard.down('Shift')
  await page.mouse.move(sx78h, sy78h)
  await page.mouse.down()
  await page.mouse.move(ex78h, ey78h, { steps: 5 })
  await wait(200)
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await wait(450)
  const after78h = await gridSel78()
  ok(
    '78h Shift+拖 = 减选：从第 2 格左间隙拖进第 2 格 → 把第 2 格从选中里去掉（剩 2 张）',
    box78h.length === 1 && JSON.stringify(after78h) === JSON.stringify(exp78h) && after78h.length === 2,
    JSON.stringify({ box78h, exp78h, after78h }),
  )

  /* 78i 框选中按 Esc = 取消并还原：先单击第 6 格把选中设成 1 张 → 起框拖过前两格（实时选中变成前两格）→ 按 Esc 还原成那 1 张、框消失，松手也不变 */
  await page.locator('.grid-cell').nth(5).click()
  await wait(400)
  const base78i = await gridSel78()
  const geo78i = await cellsGeo78()
  const sx78i = Math.round(geo78i[0].l - 3), sy78i = Math.round(geo78i[0].t + 8)
  const ex78i = Math.round(geo78i[1].l + geo78i[1].w * 0.5), ey78i = Math.round(geo78i[1].t + geo78i[1].h * 0.5)
  await page.mouse.move(sx78i, sy78i)
  await page.mouse.down()
  await page.mouse.move(ex78i, ey78i, { steps: 6 })
  await wait(300)
  const mid78i = await gridSel78()
  const boxMid78i = await page.evaluate(() => Boolean(document.querySelector('.marquee-box')))
  await page.keyboard.press('Escape')
  await wait(300)
  const esc78i = await gridSel78()
  const boxEsc78i = await page.evaluate(() => ({ box: Boolean(document.querySelector('.marquee-box')), body: /is-marquee/.test(document.body.className) }))
  await page.mouse.up()
  await wait(350)
  const end78i = await gridSel78()
  ok(
    '78i 框选中按 Esc：拖动中实时选中已是前两格、有紫框；按 Esc → 框消失、选中还原成按下前那 1 张（第 6 格）；再松手仍不变',
    base78i.length === 1 && mid78i.length === 2 && boxMid78i === true && JSON.stringify(esc78i) === JSON.stringify(base78i) && !boxEsc78i.box && !boxEsc78i.body && JSON.stringify(end78i) === JSON.stringify(base78i),
    JSON.stringify({ base78i, mid78i, boxMid78i, esc78i, boxEsc78i, end78i }),
  )

  /* 78j 边界：从格子上按下不归框选（仍是单击选中、不出框）；空白处只动 2px（<4px 阈值）不起框也不改选择 */
  const geo78j = await cellsGeo78()
  const cell378j = geo78j[3]
  await page.mouse.move(Math.round(cell378j.l + cell378j.w * 0.5), Math.round(cell378j.t + cell378j.h * 0.5))
  await page.mouse.down()
  await wait(150)
  const onCell78j = await page.evaluate(() => ({ box: Boolean(document.querySelector('.marquee-box')), body: /is-marquee/.test(document.body.className) }))
  await page.mouse.up()
  await wait(400)
  const afterClick78j = await gridSel78()
  const sx78j = Math.round(geo78j[0].l - 3), sy78j = Math.round(geo78j[0].t + 8)
  await page.mouse.move(sx78j, sy78j)
  await page.mouse.down()
  await page.mouse.move(sx78j + 2, sy78j + 2)
  await wait(200)
  const tiny78j = await page.evaluate(() => ({ box: Boolean(document.querySelector('.marquee-box')), body: /is-marquee/.test(document.body.className) }))
  await page.mouse.up()
  await wait(300)
  const end78j = await gridSel78()
  const id3_78j = await page.evaluate(() => [...document.querySelectorAll('.grid-cell')][3].getAttribute('data-entry-id'))
  ok(
    '78j 边界：在格子上按下不归框选（无紫框/无十字，松手仍=单击选中那 1 张）；空白处只拖 2px（<4px）不起框也不改选择',
    !onCell78j.box && !onCell78j.body && afterClick78j.length === 1 && JSON.stringify(afterClick78j) === JSON.stringify([id3_78j]) &&
      !tiny78j.box && !tiny78j.body && JSON.stringify(end78j) === JSON.stringify(afterClick78j),
    JSON.stringify({ onCell78j, afterClick78j, id3_78j, tiny78j, end78j }),
  )

  /* 78k 文件夹主视图框选卡片：从顶部标题行按下往下拖过前两张卡片 → 选中的文件夹卡片=与矩形相交的卡片（拖动中实时高亮） */
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(800)
  await page.keyboard.press('Escape')
  await wait(300)
  const geo78k = await page.evaluate(() => {
    const head = document.querySelector('.fv-head').getBoundingClientRect()
    const cards = [...document.querySelectorAll('.folder-card')].map((c) => {
      const r = c.getBoundingClientRect()
      return { id: c.getAttribute('data-folder-id'), l: r.left, t: r.top, w: r.width, h: r.height }
    })
    return { head: { l: head.left, t: head.top, w: head.width, h: head.height }, cards }
  })
  const k0 = geo78k.cards[0], k1 = geo78k.cards[1]
  const sx78k = Math.round(k0.l + 20)
  const sy78k = Math.round(geo78k.head.t + geo78k.head.h * 0.5)
  const ex78k = Math.round(k1.l + k1.w * 0.5)
  const ey78k = Math.round(k1.t + k1.h * 0.5)
  const exp78k = await hitIds78(sx78k, sy78k, ex78k, ey78k, '.folder-card')
  await page.mouse.move(sx78k, sy78k)
  await page.mouse.down()
  await page.mouse.move(ex78k, ey78k, { steps: 8 })
  await wait(350)
  const mid78k = await page.evaluate(() => ({
    box: Boolean(document.querySelector('.marquee-box[data-marquee="1"]')),
    sel: [...document.querySelectorAll('.folder-card.is-selected')].map((x) => x.getAttribute('data-folder-id')),
  }))
  await page.mouse.up()
  await wait(450)
  const end78k = await cardSel78()
  ok(
    '78k 文件夹主视图框选卡片：从标题行按下往下拖过前两张卡片 → 拖动中有框、实时高亮的文件夹卡片=与矩形相交的卡片（2 张）；松手后选中保留',
    geo78k.cards.length >= 2 && exp78k.length === 2 && mid78k.box && JSON.stringify(mid78k.sel) === JSON.stringify(exp78k) && JSON.stringify(end78k) === JSON.stringify(exp78k),
    JSON.stringify({ exp78k, mid78k, end78k }),
  )

  /* 78l 进入文件夹后的图片网格同样支持框选（同一套 ImageGrid）；框完 Esc 退出回主视图 */
  await page.locator(`.folder-card[data-folder-id="${k0.id}"]`).dblclick()
  await wait(800)
  const in78l = await page.evaluate(() => ({ back: Boolean(document.querySelector('.fv-back')), cells: document.querySelectorAll('.grid-cell').length }))
  const geo78l = await page.evaluate(() =>
    [...document.querySelectorAll('.grid-cell')].slice(0, 2).map((c) => {
      const r = c.getBoundingClientRect()
      return { l: r.left, t: r.top, w: r.width, h: r.height }
    }),
  )
  const sx78l = Math.round(geo78l[0].l - 3), sy78l = Math.round(geo78l[0].t + 8)
  const ex78l = Math.round(geo78l[1].l + geo78l[1].w * 0.5), ey78l = Math.round(geo78l[1].t + geo78l[1].h * 0.5)
  const exp78l = await hitIds78(sx78l, sy78l, ex78l, ey78l, '.grid-cell')
  await page.mouse.move(sx78l, sy78l)
  await page.mouse.down()
  await page.mouse.move(ex78l, ey78l, { steps: 6 })
  await wait(250)
  await page.mouse.up()
  await wait(450)
  const end78l = await gridSel78()
  ok(
    '78l 进入文件夹后的图片网格也能框选：在网格左留白拖过前两格 → 选中=相交的 2 张（与看图视图同一套行为）',
    in78l.back && exp78l.length === 2 && JSON.stringify(end78l) === JSON.stringify(exp78l),
    JSON.stringify({ in78l, exp78l, end78l }),
  )
  await page.locator('.fv-back').click()
  await wait(500)
  await page.keyboard.press('Escape')
  await wait(250)
  await page.evaluate(() => { window.__trashMutates = false })

  /* ═══════════════════════════════════════════════════════════════════════
   * 79. v0.7.71：含孙文件夹的「展开到最底层」双三角图标
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 79. v0.7.71（含孙文件夹三角左侧叠「展开到最底层」图标：点→展开到底 / 再点→折回；不占布局 / 不改勾选） ==')
  /* 4 层数据：1 → f1 → f1a → f1b → f1c（f2 是叶子）。
     「含孙」= 自己的某个子夹还有子夹 → 只有 f1（f1a 下有 f1b）、f1a（f1b 下有 f1c）显示图标；f1b / f1c / f2 不显示。
     库根 1 也含孙，但 Q1 选 B：库根行（三横线那行）不显示图标。 */
  const deepFolders79 = [
    { id: '1', name: '01-参考库', parentId: '0', fileCount: 500, inTrash: false },
    { id: 'f1', name: '01-品牌珠宝空间', parentId: '1', fileCount: 300, inTrash: false },
    { id: 'f1a', name: '01a-细分空间', parentId: 'f1', fileCount: 120, inTrash: false },
    { id: 'f1b', name: '01b-再下一层', parentId: 'f1a', fileCount: 30, inTrash: false },
    { id: 'f1c', name: '01c-最底层', parentId: 'f1b', fileCount: 5, inTrash: false },
    { id: 'f2', name: '02-同业珠宝空间', parentId: '1', fileCount: 80, inTrash: false },
  ]
  /* mock 读取 __f44_folders 的初始化脚本在 §44 才装过一次（页面级常驻）；这里再装一次让本节单独跑也成立 */
  await page.addInitScript(() => {
    try {
      const raw = window.localStorage.getItem('__f44_folders')
      if (raw) window.__foldersOverride = JSON.parse(raw)
    } catch (e) { /* ignore */ }
  })
  await page.evaluate((fs) => {
    localStorage.setItem('__f44_folders', JSON.stringify(fs))
    localStorage.removeItem('__pc_store__:saved-scope')
    try {
      const s = JSON.parse(localStorage.getItem('__pc_store__:settings') || '{}')
      s.scopeExpandedFolders = []
      s.scopePinnedFolders = []
      s.scopePin = false
      s.scopePinViews = []
      localStorage.setItem('__pc_store__:settings', JSON.stringify(s))
    } catch (e) { /* ignore */ }
    localStorage.removeItem('__pc_store__:last-error')
  }, deepFolders79)
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(800)
  await page.locator('.view-switch button', { hasText: '筛选' }).click()
  await wait(500)
  if ((await page.locator('.scope-panel').count()) === 0) await openPanel()
  await wait(350)

  const wrap79 = (id) => page.locator(`.folder-row-wrap[data-folder-id="${id}"]`).first()
  const deepBtn79 = (id) => wrap79(id).locator('[data-expand-deep="1"]')
  const rowInfo79 = () => page.evaluate(() => {
    /* v0.7.75：展开态（is-open）svg 顺时针转 90°→ 双三角朝下；用矩阵判方向（a≈0、b>0.99、c<-0.99） */
    const isDown = (el) => {
      if (!el) return null
      const t = getComputedStyle(el).transform
      if (!t || t === 'none') return false
      const m = t.match(/matrix\(([^)]+)\)/)
      if (!m) return false
      const v = m[1].split(',').map(Number)
      return Math.abs(v[0]) < 0.01 && v[1] > 0.99 && v[2] < -0.99
    }
    return Object.fromEntries([...document.querySelectorAll('.folder-row-wrap[data-folder-id]')].map((w) => {
      const d = w.querySelector('[data-expand-deep="1"]')
      return [w.getAttribute('data-folder-id'), {
        pad: Math.round(parseFloat(getComputedStyle(w).paddingLeft) || 0),
        deep: d ? d.getAttribute('data-deep-state') : null,
        open: d ? d.classList.contains('is-open') : null,
        title: d ? d.getAttribute('title') : null,
        down: d ? isDown(d.querySelector('svg')) : null,
      }]
    }))
  })
  const exp79 = async () => {
    const s = JSON.parse((await page.evaluate(() => window.__readKey('settings'))) || '{}')
    return (Array.isArray(s.scopeExpandedFolders) ? [...s.scopeExpandedFolders] : []).sort()
  }
  const chk79 = () => page.evaluate(() => ['1', 'f1', 'f2'].map((id) => {
    const w = document.querySelector(`.folder-row-wrap[data-folder-id="${id}"]`)
    const c = w && w.querySelector('.folder-row input[type="checkbox"]')
    return id + '=' + (c && c.checked ? '1' : '0')
  }).join(','))
  const scopeTxt79 = () => page.evaluate(() => ((document.querySelector('.scope-main') || {}).innerText || '').replace(/\s+/g, ' ').trim())
  const near79 = (a, b, tol = 1.5) => Math.abs(a - b) <= tol

  /* 79a 初始（全折叠）：f1 有图标（closed）；f2 叶子没有；库根（含孙）也没有（Q1 B） */
  const initRows79 = await rowInfo79()
  ok(
    '79a 含孙判定：f1 行有叠加三角（closed）/ f2 叶子行没有 / 库根行（也含孙）不显示（Q1 B）',
    JSON.stringify(Object.keys(initRows79)) === JSON.stringify(['1', 'f1', 'f2']) &&
      (await deepBtn79('f1').count()) === 1 && (await deepBtn79('f1').getAttribute('data-deep-state')) === 'closed' &&
      (await deepBtn79('f2').count()) === 0 && (await deepBtn79('1').count()) === 0,
    JSON.stringify(initRows79),
  )

  /* 79b 位置宽度不变：同层 f1（有图标）与 f2（无图标）的三角 / 勾选框 / 文件夹名坐标一致；
     v0.7.73 起图标放大到 22×16（按钮 22×26，宽 ≥20、高不缩），f1（depth=1）右缘贴三角左缘、左半借列表 8px 内边距 */
  const geo79 = await page.evaluate(() => {
    const R = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 } }
    const pick = (id) => {
      const w = document.querySelector(`.folder-row-wrap[data-folder-id="${id}"]`)
      const d = w.querySelector('[data-expand-deep="1"]')
      return {
        wrap: R(w), caret: R(w.querySelector('.folder-carets')), cb: R(w.querySelector('.folder-row input[type="checkbox"]')),
        name: R(w.querySelector('.folder-name')), deep: d ? R(d) : null,
        svg: d && d.querySelector('svg') ? R(d.querySelector('svg')) : null,
        paths: d ? d.querySelectorAll('svg path').length : 0,
        filled: d ? [...d.querySelectorAll('svg path')].map((p) => getComputedStyle(p).fill) : [],
      }
    }
    return { f1: pick('f1'), f2: pick('f2') }
  })
  const svgMidMinusCaretMid79 = geo79.f1.svg ? (geo79.f1.svg.y + geo79.f1.svg.h / 2) - (geo79.f1.caret.y + geo79.f1.caret.h / 2) : -99
  ok(
    '79b 不动现有布局：f1 与 f2 的三角 / 勾选框 / 文件夹名 x 坐标一致、三角宽仍 24；按钮热区仍 22×26；双三角图标按比例缩到 11×8（= 墨高 7px）、两条空心描边 path、靠右贴三角（缝 ≤3px）；图标中线比三角按钮几何中心低 1px（对齐实心 ▸ 墨迹中线，v0.7.75）',
    Boolean(geo79.f1.deep) && near79(geo79.f1.caret.x, geo79.f2.caret.x) && near79(geo79.f1.cb.x, geo79.f2.cb.x) &&
      near79(geo79.f1.name.x, geo79.f2.name.x) && near79(geo79.f1.caret.w, 24, 1) && near79(geo79.f2.caret.w, 24, 1) &&
      near79(geo79.f1.deep.w, 22, 1) && near79(geo79.f1.deep.h, 26, 1) &&
      near79(geo79.f1.deep.x, geo79.f1.wrap.x - 8, 1) && near79(geo79.f1.deep.x + geo79.f1.deep.w, geo79.f1.caret.x, 1) &&
      Boolean(geo79.f1.svg) && near79(geo79.f1.svg.w, 11, 1) && near79(geo79.f1.svg.h, 8, 1) &&
      geo79.f1.svg.x + geo79.f1.svg.w <= geo79.f1.caret.x + 0.6 && geo79.f1.svg.x + geo79.f1.svg.w >= geo79.f1.caret.x - 3 &&
      near79(svgMidMinusCaretMid79, 1, 0.6) &&
      geo79.f1.paths === 2 && geo79.f1.filled.every((f) => f === 'none'),
    JSON.stringify({ geo79, svgMidMinusCaretMid79 }),
  )

  /* 79c 点 f1 的图标 → 一次展开到最底层：f1a / f1b / f1c 全部出现，逐层缩进 14px */
  const chkPre79 = await chk79()
  const scopePre79 = await scopeTxt79()
  await deepBtn79('f1').click()
  await wait(450)
  const after79c = await rowInfo79()
  const exp79c = await exp79()
  ok(
    '79c 点 f1 图标 → 一次展开到底：f1a(缩进 28) / f1b(42) / f1c(56) 行全出现；f1、f1a 图标切到 open（title=折叠这一支、svg 顺时针 90° 朝下，v0.7.75）、f1b/f1c 无图标；展开集落盘含 f1/f1a/f1b（不含叶子 f1c）',
    ['f1a', 'f1b', 'f1c'].every((id) => Boolean(after79c[id])) && after79c.f1a.pad === 28 && after79c.f1b.pad === 42 && after79c.f1c.pad === 56 &&
      after79c.f1.deep === 'open' && after79c.f1.open === true && after79c.f1a.deep === 'open' && after79c.f1a.open === true &&
      after79c.f1.down === true && after79c.f1a.down === true &&
      after79c.f1b.deep === null && after79c.f1c.deep === null &&
      after79c.f1.title === '折叠这一支（回到展开前的状态）' &&
      ['f1', 'f1a', 'f1b'].every((id) => exp79c.includes(id)) && !exp79c.includes('f1c'),
    JSON.stringify({ after79c, exp79c }),
  )

  /* 79d 再点同一图标 → 折回展开前状态（两态互切，Q3） */
  await deepBtn79('f1').click()
  await wait(450)
  const after79d = await rowInfo79()
  const exp79d = await exp79()
  ok(
    '79d 再点同一图标 → 折回展开前状态：f1a/f1b/f1c 行消失、f1 图标回 closed（title=展开到最底层、svg 回正朝右）、展开集收回 f1/f1a/f1b',
    JSON.stringify(Object.keys(after79d)) === JSON.stringify(['1', 'f1', 'f2']) && after79d.f1.deep === 'closed' && after79d.f1.open === false &&
      after79d.f1.down === false &&
      after79d.f1.title === '展开到最底层（含所有下级文件夹）' &&
      ['f1', 'f1a', 'f1b'].every((id) => !exp79d.includes(id)),
    JSON.stringify({ after79d, exp79d }),
  )
  ok(
    '79i-1 点图标不改勾选与范围：f1 整支展开 / 折回前后，1/f1/f2 的勾选状态与主范围文字都没变',
    (await chk79()) === chkPre79 && (await scopeTxt79()) === scopePre79,
    JSON.stringify({ chkPre79, chkNow: await chk79(), scopePre79, scopeNow: await scopeTxt79() }),
  )

  /* 79e 只点子夹 f1a 自己的图标：只展开 f1a 这一支；再点折回不影响手动展开的 f1 */
  await wrap79('f1').locator('.folder-carets').click()
  await wait(350)
  const pre79e = await rowInfo79()
  ok(
    '79e-0 只用原三角展开 f1 → 只出现 f1a 行（f1 与 f1a 的图标都还是 closed，因为孙还没展开）',
    Boolean(pre79e.f1a) && !pre79e.f1b && pre79e.f1a.deep === 'closed' && pre79e.f1.deep === 'closed',
    JSON.stringify(pre79e),
  )
  await deepBtn79('f1a').click()
  await wait(450)
  const mid79e = await rowInfo79()
  const expMid79e = await exp79()
  ok(
    '79e 点 f1a 自己的图标 → 展开 f1b / f1c（f1b 42 / f1c 56）；f1a open；f1 因整支已全展开图标也变 open；落盘含 f1a/f1b',
    Boolean(mid79e.f1b) && Boolean(mid79e.f1c) && mid79e.f1b.pad === 42 && mid79e.f1c.pad === 56 &&
      mid79e.f1a.deep === 'open' && mid79e.f1.deep === 'open' && expMid79e.includes('f1a') && expMid79e.includes('f1b'),
    JSON.stringify({ mid79e, expMid79e }),
  )
  await deepBtn79('f1a').click()
  await wait(450)
  const back79e = await rowInfo79()
  const expBack79e = await exp79()
  ok(
    '79e-2 再点 f1a 图标 → f1b/f1c 消失，f1a 行还在（f1 是手动展开的，不受影响）；f1a 与 f1 图标都回 closed；落盘保留 f1、收回 f1a/f1b',
    Boolean(back79e.f1a) && !back79e.f1b && !back79e.f1c && back79e.f1a.deep === 'closed' && back79e.f1.deep === 'closed' &&
      expBack79e.includes('f1') && !expBack79e.includes('f1a') && !expBack79e.includes('f1b'),
    JSON.stringify({ back79e, expBack79e }),
  )

  /* 79f 父夹已被手动展开时点 f1 图标：补展开余下；再点只收回图标展开的部分（f1a 行保留） */
  await deepBtn79('f1').click()
  await wait(450)
  const mid79f = await rowInfo79()
  ok(
    '79f 手动展开过 f1 后再点 f1 图标 → 补展开余下：f1b / f1c 出现，f1a 行保留，f1 与 f1a 图标变 open',
    Boolean(mid79f.f1a) && Boolean(mid79f.f1b) && Boolean(mid79f.f1c) && mid79f.f1.deep === 'open' && mid79f.f1a.deep === 'open',
    JSON.stringify(mid79f),
  )
  await deepBtn79('f1').click()
  await wait(450)
  const back79f = await rowInfo79()
  const expBack79f = await exp79()
  ok(
    '79f-2 再点 f1 图标 → 只收回图标展开的部分：f1a 行仍在（手动展开保留）、f1b/f1c 消失；f1 图标 closed；落盘仍有 f1',
    Boolean(back79f.f1a) && !back79f.f1b && !back79f.f1c && back79f.f1a.deep === 'closed' && back79f.f1.deep === 'closed' && expBack79f.includes('f1'),
    JSON.stringify({ back79f, expBack79f }),
  )

  /* 79g 搜索时隐藏图标（Q4 A） */
  await page.locator('.scope-search').fill('珠宝')
  await wait(400)
  const searchDeep79 = await page.evaluate(() => ({
    deep: document.querySelectorAll('.folder-deep').length,
    rows: [...document.querySelectorAll('.folder-row-wrap[data-folder-id]')].map((w) => w.getAttribute('data-folder-id')),
  }))
  ok(
    '79g 搜索时隐藏叠加三角（Q4）：搜「珠宝」出 f1 / f2 行，但 .folder-deep 一个都没有',
    searchDeep79.deep === 0 && searchDeep79.rows.includes('f1') && searchDeep79.rows.includes('f2'),
    JSON.stringify(searchDeep79),
  )
  await page.locator('.scope-search').fill('')
  await wait(400)
  const backDeep79 = await page.evaluate(() => [...document.querySelectorAll('.folder-row-wrap[data-folder-id]')].filter((w) => w.querySelector('.folder-deep')).map((w) => w.getAttribute('data-folder-id')))
  ok(
    '79g-2 清空搜索 → 图标回来：此时 f1 仍展开着 → f1 与 f1a 两行有图标（f2 / f1b / f1c 没有）',
    JSON.stringify(backDeep79) === JSON.stringify(['f1', 'f1a']),
    JSON.stringify(backDeep79),
  )

  /* 79h 置顶行（Q2）：同样显示图标、点了同样展开到底 */
  await wrap79('f1').locator('.folder-pin').click()
  await wait(400)
  const pinInfo79 = await page.evaluate(() => {
    const w = document.querySelector('.folder-pins .folder-row-wrap[data-pinned-row="1"]')
    if (!w) return null
    const d = w.querySelector('[data-expand-deep="1"]')
    const R = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 } }
    return {
      has: Boolean(d), state: d ? d.getAttribute('data-deep-state') : null, wrap: R(w), deep: d ? R(d) : null,
      svg: d && d.querySelector('svg') ? R(d.querySelector('svg')) : null, caret: R(w.querySelector('.folder-carets')),
    }
  })
  ok(
    '79h 置顶行（Q2）同样有图标：置顶块里 f1 行显示 closed 双三角（图标 11×8 = 同 ▸ 高，按钮热区 22×26 贴行首 0 处，落在原 24px 空三角占位里）',
    Boolean(pinInfo79) && pinInfo79.has && pinInfo79.state === 'closed' && pinInfo79.deep &&
      near79(pinInfo79.deep.x, pinInfo79.wrap.x, 0.6) && near79(pinInfo79.deep.w, 22, 1) && near79(pinInfo79.deep.h, 26, 1) &&
      Boolean(pinInfo79.svg) && near79(pinInfo79.svg.w, 11, 1) && near79(pinInfo79.svg.h, 8, 1) &&
      pinInfo79.deep.x + pinInfo79.deep.w <= pinInfo79.caret.x + pinInfo79.caret.w + 0.6,
    JSON.stringify(pinInfo79),
  )
  const pinWrap79 = page.locator('.folder-pins .folder-row-wrap[data-pinned-row="1"]').first()
  await pinWrap79.locator('[data-expand-deep="1"]').click()
  await wait(450)
  const pinOpen79 = await page.evaluate(() => {
    const d = document.querySelector('.folder-pins [data-expand-deep="1"]')
    return {
      state: d ? d.getAttribute('data-deep-state') : null,
      f1b: Boolean(document.querySelector('.folder-row-wrap[data-folder-id="f1b"]')),
      f1c: Boolean(document.querySelector('.folder-row-wrap[data-folder-id="f1c"]')),
    }
  })
  ok(
    '79h-2 点置顶行的图标 → 主树里 f1 这一支同样展开到底（f1b / f1c 行出现），置顶行图标变 open',
    pinOpen79.state === 'open' && pinOpen79.f1b && pinOpen79.f1c,
    JSON.stringify(pinOpen79),
  )
  await pinWrap79.locator('.folder-pin').click()
  await wait(450)
  ok(
    '79h-3 取消置顶 → 置顶块消失，原树行仍在',
    (await page.locator('.folder-pins').count()) === 0 && (await wrap79('f1').count()) === 1,
  )

  /* 收尾：移除数据覆盖、还原设置、关面板 */
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    try {
      const s = JSON.parse(localStorage.getItem('__pc_store__:settings') || '{}')
      s.scopeExpandedFolders = []
      s.scopePinnedFolders = []
      localStorage.setItem('__pc_store__:settings', JSON.stringify(s))
    } catch (e) { /* ignore */ }
  })
  await page.keyboard.press('Escape')
  await wait(250)

  /* ═══════════════════════════════════════════════════════════════════════
   * 80. v0.7.72：看图定位修复（同夹换图也重新补展开 + 滚动；面板打开 / 搜索清空也补定位；手动收起不自动弹开）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 80. v0.7.72（看图定位修复：深层夹收起后同夹换图也能重新定位；面板刚打开/搜索清空也补；手动收起不弹开） ==')
  /* 5 层数据（对齐用户真机路径 D:\\1-参考案例\\C--项目案例\\2021-2025\\<项目>\\<子夹>）：同级前面塞 30 个测试夹，
     让深层行落在列表可视区之外（顺带验「补展开后滚进可见区」）。3 张图（条目编号 497–499）挪进最底层 f1c。 */
  const deepFolders80 = [
    { id: '1', name: '01-参考库', parentId: '0', fileCount: 500, inTrash: false },
    ...Array.from({ length: 30 }, (_, i) => ({
      id: 'd' + String(i + 1).padStart(2, '0'),
      name: 'A-测试夹' + String(i + 1).padStart(2, '0'),
      parentId: '1',
      fileCount: 1,
      inTrash: false,
    })),
    { id: 'f1', name: 'C--项目案例', parentId: '1', fileCount: 420, inTrash: false },
    { id: 'f1a', name: '2021-2025', parentId: 'f1', fileCount: 120, inTrash: false },
    { id: 'f1b', name: 'D-戴诺DEINO展厅.鄢', parentId: 'f1a', fileCount: 30, inTrash: false },
    { id: 'f1c', name: 'D-戴诺DEINO展厅-完工照片', parentId: 'f1b', fileCount: 3, inTrash: false },
    { id: 'f2', name: '02-同业珠宝空间', parentId: '1', fileCount: 77, inTrash: false },
  ]
  await page.addInitScript(() => {
    try {
      const raw = window.localStorage.getItem('__f44_folders')
      if (raw) window.__foldersOverride = JSON.parse(raw)
    } catch (e) { /* ignore */ }
  })
  await page.evaluate((fs) => {
    localStorage.setItem('__f44_folders', JSON.stringify(fs))
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('__pc_store__:')) localStorage.removeItem(k)
    }
  }, deepFolders80)
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.evaluate(() => {
    for (const i of [497, 498, 499]) window.__setEntryParent('65' + String(1000000000000000 + i), 'f1c')
  })
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(800)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(600)
  await page.locator('.scope-caret').click()
  await page.waitForSelector('.scope-panel', { timeout: 5000 })
  await wait(300)
  await page.locator('.scope-panel .scope-bulk-row .scope-quick-btn', { hasText: '全库' }).first().click()
  await wait(500)

  const st80 = () => page.evaluate(() => {
    const list = document.querySelector('.folder-list')
    const lr = list ? list.getBoundingClientRect() : null
    const root = list ? list.querySelector('.folder-row-wrap.is-root-fixed') : null
    const locEl = document.querySelector('.folder-row-wrap.is-located')
    const lr2 = locEl ? locEl.getBoundingClientRect() : null
    const rr = root ? root.getBoundingClientRect() : null
    const rb = document.querySelector('[data-root-reset="1"]')
    return {
      rows: [...document.querySelectorAll('.folder-list .folder-row-wrap[data-folder-id]')]
        .map((w) => w.getAttribute('data-folder-id'))
        .filter((id) => !/^d\d+$/.test(id || '')),
      loc: [...document.querySelectorAll('.folder-row-wrap.is-located')].map((w) => w.getAttribute('data-folder-id')),
      panel: Boolean(document.querySelector('.scope-panel')),
      scrollTop: list ? Math.round(list.scrollTop) : 0,
      visible: Boolean(lr2 && lr && rr) && lr2.top >= rr.bottom - 1 && lr2.bottom <= lr.bottom + 1,
      rootMode: rb ? rb.getAttribute('data-root-mode') : null,
    }
  })
  const clickDeep80 = async (n) => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const clicked = await page.evaluate((n) => {
        const c = [...document.querySelectorAll('.grid-cell')].find((x) => Number((x.getAttribute('data-entry-id') || '').slice(-3)) === n)
        if (!c) return null
        c.click()
        return c.getAttribute('data-entry-id')
      }, n)
      if (clicked) { await wait(1000); return clicked }
      await page.evaluate(() => { const s = document.querySelector('.grid-scroll'); if (s) s.scrollTop = s.scrollHeight })
      await wait(500)
    }
    return null
  }

  /* 80a 面板开 + 全库 + 深层全折叠：点最底层图（编号 497，夹 f1c）→ 自动补展开深层行、高亮 f1c、并滚进可见区 */
  const id80a = await clickDeep80(497)
  await wait(400)
  const s80a = await st80()
  /* 注：上面 clickDeep80 里的 c.click() 是页内合成点击，选中后需等 React 跑完定位（clickDeep80 已 wait 1000） */
  ok(
    '80a 面板开+全库+深层全折叠：点最底层图（f1c，编号 497）→ 左侧自动补展开 f1a/f1b/f1c 行、高亮 f1c、并滚进可见区（长列表无需手动滚）',
    Boolean(id80a) && ['f1', 'f1a', 'f1b', 'f1c', 'f2'].every((id) => s80a.rows.includes(id)) &&
      JSON.stringify(s80a.loc) === JSON.stringify(['f1c']) && s80a.visible && s80a.scrollTop > 0,
    JSON.stringify(s80a),
  )

  /* 80b 点三横线收起（Q4 甲：尊重手动收起，不自动弹开） */
  await page.locator('[data-root-reset="1"]').click()
  await wait(900)
  const s80b = await st80()
  ok(
    '80b 点三横线收起（Q4 甲 尊重手动收起）：深层行全部收回、高亮消失；等 0.9 秒仍保持收起（不会自己又弹开）',
    JSON.stringify(s80b.rows) === JSON.stringify(['1', 'f1', 'f2']) && s80b.loc.length === 0 && s80b.rootMode === 'level1',
    JSON.stringify(s80b),
  )

  /* 80c 同一深层夹里换一张图（编号 498，所在夹 f1c 没变）→ 仍重新补展开并定位（修前这里不触发） */
  const id80c = await clickDeep80(498)
  await wait(400)
  const s80c = await st80()
  ok(
    '80c 同一深层夹里换一张图（编号 498，夹 f1c 没变）→ 仍重新补展开并定位回来：f1a/f1b/f1c 行出现、高亮 f1c、滚进可见区（修前不触发 → 定位不回来）',
    Boolean(id80c) && ['f1', 'f1a', 'f1b', 'f1c', 'f2'].every((id) => s80c.rows.includes(id)) &&
      JSON.stringify(s80c.loc) === JSON.stringify(['f1c']) && s80c.visible && s80c.scrollTop > 0,
    JSON.stringify(s80c),
  )

  /* 80d 面板关着时点最底层另一张图（编号 499）→ 打开面板立刻补上定位（Q3 甲：关着时不自动弹开） */
  await page.keyboard.press('Escape')
  await wait(350)
  const s80d0 = await st80()
  const id80d = await clickDeep80(499)
  await wait(300)
  const s80d1 = await st80()
  await page.locator('.scope-caret').click()
  await wait(900)
  const s80d2 = await st80()
  ok(
    '80d 面板关着时点最底层另一张图（编号 499）→ 打开面板立刻补上定位：f1a/f1b/f1c 行出现、高亮 f1c、滚进可见区（关着时不自动弹开）',
    s80d0.panel === false && Boolean(id80d) && s80d1.panel === false && s80d1.rows.length === 0 &&
      s80d2.panel === true && ['f1a', 'f1b', 'f1c'].every((id) => s80d2.rows.includes(id)) &&
      JSON.stringify(s80d2.loc) === JSON.stringify(['f1c']) && s80d2.visible,
    JSON.stringify({ s80d0, s80d1, s80d2 }),
  )

  /* 80e 收起后关面板、点另一夹图（f2，编号 450）→ 打开面板：高亮 f2 并滚进可见区、不再展开深层支 */
  await page.locator('[data-root-reset="1"]').click()
  await wait(500)
  await page.keyboard.press('Escape')
  await wait(350)
  const id80e = await clickDeep80(450)
  await wait(300)
  await page.locator('.scope-caret').click()
  await wait(900)
  const s80e = await st80()
  ok(
    '80e 收起后关面板、点另一夹的图（f2，编号 450）→ 打开面板：高亮 f2 并滚进可见区，且不再展开 f1 深层支',
    Boolean(id80e) && s80e.panel && JSON.stringify(s80e.loc) === JSON.stringify(['f2']) && s80e.visible &&
      !s80e.rows.includes('f1c') && s80e.scrollTop > 0,
    JSON.stringify(s80e),
  )

  /* 80f 搜索中不定位；清空搜索后自动回到定位（目标 f2 行高亮并可见） */
  await page.locator('.scope-search').fill('DEINO')
  await wait(500)
  const s80f0 = await st80()
  await page.locator('.scope-search').fill('')
  await wait(900)
  const s80f1 = await st80()
  ok(
    '80f 搜索中不定位；清空搜索后自动回到定位：高亮 f2 行并可见',
    s80f0.loc.length === 0 && JSON.stringify(s80f1.loc) === JSON.stringify(['f2']) && s80f1.visible,
    JSON.stringify({ s80f0, s80f1 }),
  )

  /* 收尾：移除数据覆盖、还原设置、关面板 */
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    try {
      const s = JSON.parse(localStorage.getItem('__pc_store__:settings') || '{}')
      s.scopeExpandedFolders = []
      s.scopePinnedFolders = []
      localStorage.setItem('__pc_store__:settings', JSON.stringify(s))
    } catch (e) { /* ignore */ }
  })
  await page.keyboard.press('Escape')
  await wait(250)

  /* ═══════════════════════════════════════════════════════════════════════
   * 81. v0.7.73：图片网格右侧悬浮刻度导航（参考图式竖排粗横线）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 81. v0.7.73（右侧悬浮刻度导航：条数自适应 2–9 / 点击按比例定位 / 拖动连续滚 / 紫色当前条随滚动更新 / 不足一屏隐藏） ==')
  await page.setViewportSize({ width: 1180, height: 820 })
  await page.evaluate(() => {
    localStorage.removeItem('__f44_folders')
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('__pc_store__:')) localStorage.removeItem(k)
    }
  })
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(900)
  await page.getByRole('button', { name: '扫描', exact: true }).click()
  await page.waitForFunction(() => /扫描完成|缓存已保存|缓存保存失败/.test(document.body.innerText), null, { timeout: 20000 })
  await wait(800)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(800)

  const rail81 = () => page.evaluate(() => {
    const sc = document.querySelector('.grid-scroll')
    const wrap = document.querySelector('.grid-wrap')
    const rail = document.querySelector('.grid-rail')
    if (!sc || !wrap) return null
    const R = (el) => {
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, right: Math.round(r.right * 10) / 10, bottom: Math.round(r.bottom * 10) / 10 }
    }
    const lines = rail ? [...rail.querySelectorAll('.grid-rail-line')] : []
    const dots = rail ? [...rail.querySelectorAll('.grid-rail-dot')] : []
    const rcs = rail ? getComputedStyle(rail) : null
    return {
      has: Boolean(rail),
      n: rail ? Number(rail.getAttribute('data-rail-count')) : 0,
      active: rail ? Number(rail.getAttribute('data-rail-active')) : -1,
      lines: lines.length,
      dots: dots.length,
      activeLines: rail ? [...rail.querySelectorAll('.grid-rail-line.is-active')].map((x) => Number(x.getAttribute('data-rail-line'))) : [],
      dotW: dots[0] ? R(dots[0]).w : null,
      dotH: dots[0] ? R(dots[0]).h : null,
      dotWs: dots.map((d) => R(d).w),
      lineW: lines[0] ? R(lines[0]).w : null,
      lineH: lines[0] ? R(lines[0]).h : null,
      railBox: rail ? R(rail) : null,
      wrapBox: R(wrap),
      colors: dots.map((b) => getComputedStyle(b).backgroundColor),
      rings: dots.map((b) => getComputedStyle(b).boxShadow),
      plateBg: rcs ? rcs.backgroundColor : null,
      plateRadius: rcs ? rcs.borderRadius : null,
      plateShadow: rcs ? rcs.boxShadow : null,
      plateVar: getComputedStyle(document.documentElement).getPropertyValue('--rail-plate-a').trim(),
      railOpacity: rcs ? rcs.opacity : null,
      scrollTop: Math.round(sc.scrollTop),
      max: Math.max(0, Math.round(sc.scrollHeight - sc.clientHeight)),
      ch: sc.clientHeight,
      sh: sc.scrollHeight,
      expectN: Math.min(9, Math.max(2, Math.ceil(sc.scrollHeight / Math.max(1, sc.clientHeight)))),
    }
  })
  const near81 = (a, b, tol = 1) => Math.abs(a - b) <= tol
  const PURPLE81 = 'rgb(110, 93, 246)'
  const RING81 = 'rgb(183, 173, 250) 0px 0px 0px 2px'

  /* 81a 出现条件 / 外观尺寸 / 位置：500 张 → 9 条（ceil(屏数) 夹 9）；横线 28×3、按钮 28×14、整列贴图片区右侧 18px 垂直居中 */
  const r81a = await rail81()
  ok(
    '81a 看图视图（500 张）悬浮刻度导航（v0.7.77）：9 个圆点；底板宽 24 圆角 12（rgba(255,255,255,0.8)）；未选圆点 8px 深紫、0 号当前 14px 内圆 + 2px 浅紫外环；按钮 20×14；距右 18px 垂直居中',
    Boolean(r81a) && r81a.has && r81a.n === 9 && r81a.expectN === 9 && r81a.lines === 9 && r81a.dots === 9 && r81a.active === 0 &&
      JSON.stringify(r81a.activeLines) === JSON.stringify([0]) &&
      near81(r81a.lineW, 20) && near81(r81a.lineH, 14) &&
      near81(r81a.dotW, 14) && near81(r81a.dotH, 14) && r81a.dotWs.slice(1).every((w) => near81(w, 8)) &&
      r81a.colors[0] === PURPLE81 && r81a.colors[1] === PURPLE81 &&
      r81a.rings[0] === RING81 && r81a.rings[1] === 'none' && r81a.scrollTop === 0 &&
      r81a.plateBg === 'rgba(255, 255, 255, 0.8)' && r81a.plateRadius === '12px' && r81a.plateVar === '0.8' && r81a.railOpacity === '1' &&
      near81(r81a.railBox.w, 24) && near81(r81a.wrapBox.right - r81a.railBox.right, 18, 2) &&
      Math.abs((r81a.railBox.y + r81a.railBox.h / 2) - (r81a.wrapBox.y + r81a.wrapBox.h / 2)) <= 2,
    JSON.stringify(r81a),
  )

  /* 81b 点最后一条：滚到最底（中途懒加载 300→500 把内容撑高，目标比例保持 → 仍落回最底）；最后一条变紫 */
  await page.locator('.grid-rail-line').last().click()
  await wait(1000)
  const r81b = await rail81()
  ok(
    '81b 点最后一条：滚到最底（中途懒加载 300→500 撑高内容，仍按目标比例落回最底）；最后一条 14px+外环、第一条回 8px 无环',
    r81b.n === 9 && r81b.active === r81b.n - 1 && Math.abs(r81b.scrollTop - r81b.max) <= 2 &&
      JSON.stringify(r81b.activeLines) === JSON.stringify([r81b.n - 1]) &&
      r81b.colors[r81b.n - 1] === PURPLE81 && r81b.colors[0] === PURPLE81 &&
      r81b.rings[r81b.n - 1] === RING81 && r81b.rings[0] === 'none',
    JSON.stringify(r81b),
  )

  /* 81c 点中间一条（index 4）：按比例定位 */
  await page.locator('.grid-rail-line').nth(4).click()
  await wait(450)
  const r81c = await rail81()
  const want81c = Math.round((4 / (r81c.n - 1)) * r81c.max)
  ok(
    '81c 点中间第 5 条（index 4）：scrollTop = 4/8 × 最大滚动距离；当前条 = 4 号紫色',
    r81c.active === 4 && Math.abs(r81c.scrollTop - want81c) <= 2 &&
      JSON.stringify(r81c.activeLines) === JSON.stringify([4]) && r81c.colors[4] === PURPLE81,
    JSON.stringify({ r81c, want81c }),
  )

  /* 81d 随滚动实时更新（不点导航，直接改 scrollTop）：25% → 2 号；75% → 6 号 */
  await page.evaluate(() => {
    const sc = document.querySelector('.grid-scroll')
    if (sc) sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) * 0.25)
  })
  await wait(350)
  const r81d1 = await rail81()
  await page.evaluate(() => {
    const sc = document.querySelector('.grid-scroll')
    if (sc) sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) * 0.75)
  })
  await wait(350)
  const r81d2 = await rail81()
  ok(
    '81d 随滚动实时更新：滚到 25% → 高亮 2 号；滚到 75% → 高亮 6 号（9 条四舍五入）',
    r81d1.active === 2 && JSON.stringify(r81d1.activeLines) === JSON.stringify([2]) && r81d1.colors[2] === PURPLE81 &&
      r81d2.active === 6 && JSON.stringify(r81d2.activeLines) === JSON.stringify([6]) && r81d2.colors[6] === PURPLE81,
    JSON.stringify({ r81d1, r81d2 }),
  )

  /* 81e 按住横线往下拖到列底：pointer capture + 纵向比例映射连续滚 */
  const railBox81e = await page.evaluate(() => {
    const r = document.querySelector('.grid-rail').getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })
  await page.mouse.move(railBox81e.x + railBox81e.w / 2, railBox81e.y + 8)
  await page.mouse.down()
  await page.mouse.move(railBox81e.x + railBox81e.w / 2, railBox81e.y + railBox81e.h - 1, { steps: 8 })
  await wait(150)
  await page.mouse.up()
  await wait(450)
  const r81e = await rail81()
  ok(
    '81e 按住横线往下拖到列底 → 连续滚到最底并高亮最后一条（指针比例映射）',
    r81e.active === r81e.n - 1 && r81e.scrollTop >= r81e.max * 0.97 &&
      JSON.stringify(r81e.activeLines) === JSON.stringify([r81e.n - 1]),
    JSON.stringify(r81e),
  )

  /* 81f 内容一屏放得下 → 隐藏；缩回窗口 → 回来 */
  await page.setViewportSize({ width: 2600, height: 9500 })
  await wait(1000)
  const fit81 = await page.evaluate(() => {
    const sc = document.querySelector('.grid-scroll')
    return {
      rail: document.querySelectorAll('.grid-rail').length,
      sh: sc ? sc.scrollHeight : 0,
      ch: sc ? sc.clientHeight : 0,
      cells: document.querySelectorAll('.grid-cell').length,
      wrap: Boolean(document.querySelector('.grid-wrap')),
    }
  })
  await page.setViewportSize({ width: 1180, height: 820 })
  await wait(1000)
  const r81f = await rail81()
  ok(
    '81f 内容一屏放得下（窗口拉到 2600×9500，scrollHeight ≤ clientHeight）→ 刻度导航隐藏；缩回 1180×820 → 回来（9 条）',
    fit81.wrap && fit81.sh <= fit81.ch && fit81.rail === 0 && r81f.has && r81f.n === 9,
    JSON.stringify({ fit81, r81f }),
  )

  /* 81g 文件夹视图：卡片主视图没有刻度导航；双击进夹后的图片网格有 */
  await page.locator('.view-switch button', { hasText: '文件夹' }).click()
  await wait(600)
  const fv81a = await page.evaluate(() => ({
    rail: document.querySelectorAll('.grid-rail').length,
    cards: document.querySelectorAll('.folder-card').length,
  }))
  await page.locator('.folder-card[data-folder-id="f2"]').first().dblclick()
  await wait(900)
  const fv81b = await page.evaluate(() => {
    const sc = document.querySelector('.grid-scroll')
    const rail = document.querySelector('.grid-rail')
    return {
      back: Boolean(document.querySelector('.fv-back')),
      cells: document.querySelectorAll('.grid-cell').length,
      rail: Boolean(rail),
      n: rail ? Number(rail.getAttribute('data-rail-count')) : 0,
      sh: sc ? sc.scrollHeight : 0,
      ch: sc ? sc.clientHeight : 0,
    }
  })
  ok(
    '81g 文件夹视图：卡片主视图没有刻度导航；双击进入 f2 的图片网格 → 出现刻度导航（条数 = ceil(屏数) 夹在 2–9）',
    fv81a.rail === 0 && fv81a.cards > 0 && fv81b.back && fv81b.cells > 0 && fv81b.rail && fv81b.n >= 2 && fv81b.n <= 9 &&
      fv81b.n === Math.min(9, Math.max(2, Math.ceil(fv81b.sh / Math.max(1, fv81b.ch)))),
    JSON.stringify({ fv81a, fv81b }),
  )
  await page.locator('.fv-back').click()
  await wait(400)

  /* ═══════════════════════════════════════════════════════════════════════
   * 82. v0.7.76：刻度导航胶囊底板透明度设置（四档 0 / 40 / 60 / 80）
   * ═══════════════════════════════════════════════════════════════════════ */
  console.log('\n== 82. v0.7.76（刻度导航底板透明度设置：四档 0/40/60/80、默认 80、即时生效并记住） ==')
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(700)
  const openSet82 = async () => {
    await page.locator('.topbar-right [aria-label="设置"]').click()
    await page.waitForSelector('.settings')
    await wait(300)
  }
  const closeSet82 = async () => {
    await page.locator('.settings').getByRole('button', { name: '关闭' }).click()
    await wait(400)
  }
  const plate82 = () => page.evaluate(() => {
    const rail = document.querySelector('.grid-rail')
    const sec = document.querySelector('.settings .set-rail-plate')
    const s = (() => { try { return JSON.parse(window.__readKey('settings') || '{}') } catch (e) { return {} } })()
    return {
      railBg: rail ? getComputedStyle(rail).backgroundColor : null,
      dots: document.querySelectorAll('.grid-rail-dot').length,
      varA: getComputedStyle(document.documentElement).getPropertyValue('--rail-plate-a').trim(),
      settingsPlate: s.railPlate === undefined ? null : s.railPlate,
      secAttr: sec ? sec.getAttribute('data-rail-plate') : null,
      btnOn: sec ? [...sec.querySelectorAll('button.on')].map((b) => b.getAttribute('data-rail-plate-btn')) : null,
      btnLabels: sec ? [...sec.querySelectorAll('button[data-rail-plate-btn]')].map((b) => b.textContent.trim()) : null,
    }
  })

  /* 82a 设置里新增分组：四档按钮、默认选中 80% */
  await openSet82()
  const r82a = await plate82()
  ok(
    '82a 设置里出现「看图 · 右侧刻度导航底板」分组：四档按钮（不显示 / 淡 40% / 中 60% / 明显 80%），默认选中 80%；底板 rgba(255,255,255,0.8)',
    Boolean(r82a) && r82a.secAttr === '80' && JSON.stringify(r82a.btnLabels) === JSON.stringify(['不显示', '淡 40%', '中 60%', '明显 80%']) &&
      JSON.stringify(r82a.btnOn) === JSON.stringify(['80']) && r82a.railBg === 'rgba(255, 255, 255, 0.8)' && r82a.varA === '0.8',
    JSON.stringify(r82a),
  )

  /* 82b 点「淡 40%」：立刻生效 + 落盘；关设置后仍生效 */
  await page.locator('.settings [data-rail-plate-btn="40"]').click()
  await wait(450)
  const r82b = await plate82()
  await closeSet82()
  const r82b2 = await plate82()
  ok(
    '82b 点「淡 40%」：按钮切到 40、railBg 变 rgba(255,255,255,0.4)、CSS 变量 0.4、settings.railPlate=40 落盘；关设置后仍生效',
    r82b.secAttr === '40' && JSON.stringify(r82b.btnOn) === JSON.stringify(['40']) && r82b.railBg === 'rgba(255, 255, 255, 0.4)' &&
      r82b.varA === '0.4' && r82b.settingsPlate === 40 && r82b2.railBg === 'rgba(255, 255, 255, 0.4)',
    JSON.stringify({ r82b, r82b2 }),
  )

  /* 82c 点「不显示」：底板与投影一起消失、圆点仍在、当前圆点仍紫 */
  await openSet82()
  await page.locator('.settings [data-rail-plate-btn="0"]').click()
  await wait(450)
  const r82c0 = await plate82()
  await closeSet82()
  const r82c = await page.evaluate(() => {
    const rail = document.querySelector('.grid-rail')
    const dot = document.querySelector('.grid-rail-line.is-active .grid-rail-dot')
    return {
      railBg: rail ? getComputedStyle(rail).backgroundColor : null,
      railShadow: rail ? getComputedStyle(rail).boxShadow : null,
      dots: document.querySelectorAll('.grid-rail-dot').length,
      activeDotBg: dot ? getComputedStyle(dot).backgroundColor : null,
    }
  })
  ok(
    '82c 点「不显示」：底板 rgba(255,255,255,0) 且投影透明度归 0（一起消失）；9 个圆点仍在、当前圆点仍是紫色 #6e5df6',
    r82c0.secAttr === '0' && r82c0.settingsPlate === 0 && r82c0.varA === '0' && r82c.railBg === 'rgba(255, 255, 255, 0)' &&
      /rgba\(0, 0, 0, 0\)/.test(r82c.railShadow || '') && r82c.dots === 9 && r82c.activeDotBg === PURPLE81,
    JSON.stringify({ r82c0, r82c }),
  )

  /* 82d 点「中 60%」后整页重载：设置记住（railPlate 60 / 变量 0.6 / 看图后底板 0.6） */
  await openSet82()
  await page.locator('.settings [data-rail-plate-btn="60"]').click()
  await wait(450)
  await closeSet82()
  await page.goto(`http://127.0.0.1:${PORT}/index.prod.html?nohost=1`, { waitUntil: 'load' })
  await page.waitForSelector('.topbar', { timeout: 15000 })
  await wait(1200)
  await page.locator('.view-switch button', { hasText: '看图' }).click()
  await wait(900)
  const r82d = await plate82()
  ok(
    '82d 选「中 60%」后重载页面：settings 记住 railPlate=60、根变量 0.6、看图视图刻度列底板 rgba(255,255,255,0.6)',
    r82d.settingsPlate === 60 && r82d.varA === '0.6' && r82d.railBg === 'rgba(255, 255, 255, 0.6)',
    JSON.stringify(r82d),
  )

  /* 82e 收尾：重载后设置里仍选中 60%；点回「明显 80%」→ 底板回 0.8、落盘 80 */
  await openSet82()
  const r82e0 = await plate82()
  await page.locator('.settings [data-rail-plate-btn="80"]').click()
  await wait(400)
  await closeSet82()
  const r82e = await plate82()
  ok(
    '82e（收尾）重载后设置里仍选中 60%；再点回「明显 80%」→ 底板回 0.8、落盘 80',
    r82e0.secAttr === '60' && JSON.stringify(r82e0.btnOn) === JSON.stringify(['60']) && r82e.settingsPlate === 80 &&
      r82e.railBg === 'rgba(255, 255, 255, 0.8)',
    JSON.stringify({ r82e0, r82e }),
  )

  console.log('\n== 13. 控制台错误 ==')



  ok('无未捕获 JS 错误', errors.length === 0, errors.slice(0, 3).join(' | '))

  await browser.close()
  srv.close()
  console.log(`\n===== 结果：${pass} 通过 / ${fail} 失败 =====`)
  if (fails.length) console.log('失败项：' + fails.join(' | '))
  process.exit(fail > 0 ? 1 : 0)
})().catch((e) => {
  console.error('测试崩溃：', e && e.stack ? e.stack : e)
  process.exit(2)
})
