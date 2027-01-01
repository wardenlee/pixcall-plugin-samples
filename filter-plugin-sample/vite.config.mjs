import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync as fsWriteFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * 构建输出策略（2026-10-22 修）
 *
 * 历史坑（踩了两次）：把 dist/index.html 复制回根目录会覆盖 Vite 的**构建入口**，
 * 下一次构建会把旧产物当源码解析（`transformed 4 modules` 而不是 20+），
 * 但 build 依然报成功 → 用户看到的还是旧代码。
 *
 * 现在的规则：
 *   · 根目录 index.html 永远是**源入口**（引用 /src/main.tsx），谁都不许覆盖；
 *   · 构建产物写到 dist/，再由 closeBundle 钩子同步成
 *       assets/*  +  index.prod.html（manifest 指向它）
 *   · 同步完做一次**产物特征校验**，缺新代码字符串就让构建失败。
 *
 * 另外：工作区在 C:\...\WorkBuddy（D:\WorkBuddyData\... 的 junction），
 * Vite 8（rolldown）在 junction 路径下会报
 * "fileName ... must be strings that are neither absolute nor relative paths"。
 * ⇒ 请在真实路径（D:\WorkBuddyData\...）下构建，脚本会自动识别并给出提示。
 */

// 2026-12-02 v0.7.4：加入查看器专属文案 「已移入回收站」「已在回收站」——
// 这两个串只在 buildViewerMenu / ImageViewer 里出现，专门用来抓「改了 src 但产物没更新」
// 2026-12-03 v0.7.7：再加「最近使用」「手动排序」—— 标签排序那一批新代码的特征串
// 2026-12-03 v0.7.8：再加「文件信息」「所在文件夹」—— 查看器右侧面板的特征串
// 2026-12-03 v0.7.11：再加「tagdlg-keys」—— 打标签面板底部快捷键提示的类名（只在本版新代码里出现）
// 2026-12-16 v0.7.32：去掉「满屏」（本版拆掉满屏这条路），换成「留出任务栏」（所有视图的最大化说明文案）
const REQUIRED_MARKERS = ['6e5df6', 'scan4.manifest', '视图切换', '返回网格', '留出任务栏', '挑选单', '能力探针', '导出到下载文件夹', '已移入回收站', '已在回收站', '废纸篓', '专注此文件夹', '仅筛选此文件夹', '最近使用', '手动排序', '文件信息', '所在文件夹', 'tagdlg-keys', 'mini-bar', 'win-bounds.0734', 'scope-sort-btn', '最近操作：按', 'folder-impressions', 'pick-lists', 'bumpOrder', 'nameIds', '会把这几个夹里的命中图', 'metric-folder-count', '只看一级子目录', 'folderRank', '展开全部已勾选文件夹', 'pick-parallel', 'pick.list:', '插件出了个错', 'last-error', '重新载入插件', '仅已选', 'scope-all-check', '全库 − 排除', 'folder-excl-tag', '仅命中', 'folder-pin', 'folder-hit', 'is-root-fixed', 'data-root-row', '复制图片全部标签', '粘贴全部标签', 'compare-film', '点图后滚轮切换', 'scope-history', 'scope-single', 'scope-bulk-mode', 'data-folder-id', 'set-start-view', 'data-sort-key', 'accent-color', 'open-with.vbs', '仅启用', 'data-folder-select-all', 'data-ext-app-input', 'data-taskbar-auto-expand-input', 'mini-restore', 'copy-files.vbs', 'data-drop-folder', 'is-drop-target', 'drag-hint', 'folder.rename', 'data-rename-dialog', 'rename-dlg', 'rename-input', 'row.rename', 'pickpanel', 'data-pick-panel', 'data-pick-id', 'pp-mark', 'recent-pick-lists', 'data-pick-newbtn', 'row.reveal', 'is-located', 'folder-loc', 'data-loc-dot', 'application/x-pixcall-folders', 'data-drag-kind', '不能把文件夹移到它自己的子文件夹里', '拖动文件夹', 'marquee-box', 'data-marquee', 'is-marquee', 'is-current', 'data-current-row', 'row.trash', 'folder-deep', 'data-expand-deep', 'data-deep-state', '展开到最底层', '折叠这一支', 'locateEntryId', 'grid-rail', 'grid-rail-dot', 'data-grid-rail', 'data-rail-line', 'grid-wrap', 'set-rail-plate', 'data-rail-plate', 'railPlate']

function syncToPluginRoot() {
  return {
    name: 'pixcall-sync-to-plugin-root',
    apply: 'build',
    closeBundle() {
      const root = process.cwd()
      // 安全护栏：绝不覆盖源入口
      const sourceEntry = join(root, 'index.html')
      if (!existsSync(sourceEntry) || !readFileSync(sourceEntry, 'utf8').includes('/src/main.tsx')) {
        throw new Error('[build] 根目录 index.html 不是源入口（缺少 /src/main.tsx）—— 拒绝继续，避免踩历史坑')
      }

      const dist = join(root, 'dist')
      const assets = join(dist, 'assets')
      if (!existsSync(assets)) throw new Error('[build] dist/assets 不存在，构建未产出')

      const target = join(root, 'assets')
      rmSync(target, { recursive: true, force: true })
      mkdirSync(target, { recursive: true })
      for (const f of readdirSync(assets)) copyFileSync(join(assets, f), join(target, f))

      copyFileSync(join(dist, 'index.html'), join(root, 'index.prod.html'))

      // 插件在宿主里可能以 file:// 加载：去掉样式表上的 crossorigin（模块脚本保持原样）
      const prodPath = join(root, 'index.prod.html')
      const prodRaw = readFileSync(prodPath, 'utf8')
      const stripped = prodRaw.replace(/<link[^>]*>/g, (tag) => tag.replace(/\s+crossorigin(?=[\s>])/g, ''))
      fsWriteFileSync(prodPath, stripped)

      // 产物特征校验（不止「build 成功」）
      const bundle = readdirSync(target).find((f) => f.endsWith('.js'))
      if (!bundle) throw new Error('[build] assets 里没有 js 产物')
      const allText = readdirSync(target)
        .map((f) => readFileSync(join(target, f), 'utf8'))
        .join('\n')
      const missing = REQUIRED_MARKERS.filter((m) => !allText.includes(m))
      if (missing.length) {
        throw new Error(`[build] 产物缺少新代码特征：${missing.join(' / ')} —— 很可能构建入口读错了`)
      }
      const prod = readFileSync(join(root, 'index.prod.html'), 'utf8')
      const m = prod.match(/assets\/(index-[A-Za-z0-9_-]+\.js)/)
      if (!m || m[1] !== bundle) {
        throw new Error(`[build] index.prod.html 引用的产物 (${m?.[1] ?? '无'}) 与实际 (${bundle}) 不一致`)
      }
      console.log(`[build] 产物已同步：assets/${bundle} + index.prod.html（特征校验通过）`)

      // 插件目录只保留运行所需文件，dist 属于构建中间物
      rmSync(dist, { recursive: true, force: true })
    },
  }
}

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [
    react(),
    viteStaticCopy({
      targets: [
        { src: 'manifest.json', dest: '.' },
        { src: 'icons/*.png', dest: 'icons', rename: { stripBase: true } },
        ...(command === 'build' ? [{ src: 'l10n/*', dest: 'l10n', rename: { stripBase: true } }] : []),
      ],
    }),
    syncToPluginRoot(),
  ],
  server: {
    strictPort: true,
    port: 5174,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome146',
  },
}))
