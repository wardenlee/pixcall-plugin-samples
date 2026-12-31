/*
 * 两个「要对库做写操作」的对话框（2026-11-27 v0.5.0 新增；2026-11-28 v0.6.0 重做打标签面板）
 *
 *  · TagDialog   —— 给选中的 N 张图打标签。
 *    ★ v0.6.0 按用户要求重做：**版面与「筛选」页统一** —— 用同一份 groups/tags（主程序里的真实分组），
 *      同一套 .group / .tags / .tag 样式，按分组纵向排列、点 chip 选中；顶部搜索（名称/拼音）；
 *      另有「新建标签」输入框：库里没有的名字回车即加入并选中，应用时一并创建。
 *      数据互通：面板打开前 App 强制重读一次标签（主界面改过归类立刻反映），应用后再重读一次。
 *  · BoardDialog —— 把选中的图推送到主程序看板。
 *    ★ v0.7.22 按用户截图重做成**命令面板**：顶部搜索（宿主端过滤）+ 左「最近」右「全部」两栏
 *      + ↑↓/Enter// Esc 键位 + 底部一行「＋ 新建看板…」。原来只列看板名、且新建是另一个模式。
 *
 * 都做成模态，是因为这两个动作会改库里的东西 —— 用户得先看到「要改什么、改几张」再点。
 */

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { BucketTag, GroupBucket } from '../lib/filterCore'
import type { BoardOption, TagBumpRef, TagPlan } from '../lib/caps'
import { normalizeTagName, type HygieneAction } from '../lib/tags'
import { sortBucketTags, sortBuckets, type SortChip, type TagSortPreset } from '../lib/tagSort'
import type { RecentTagHit } from '../lib/recentTags'
import { folderNameIssue } from '../lib/folders'

/* ══════════════ 打标签 ══════════════ */

export function TagDialog({
  count,
  groups,
  /**
   * 每个标签在这批图里出现过几次（tagId → 张数）。
   *
   * ★ v0.7.9（用户要求）：从"全都有才挂个「已有」角标"改成看**覆盖数** ——
   *   只有这样才能分出三种状态：全都有（紫底）/ 部分图有（紫底 + 「部分」角标）/ 都没有（白底）。
   *   原来的「已有」角标是"另一套标记"，和"点了要打"的紫底互不相干，用户看不出"这张已经打过了"。
   */
  coverage,
  busy,
  /** 标签库里有多少可整理的动作（同名重复 / 带冒号），面板顶部出提示条用 */
  hygiene,
  onOpenHygiene,
  /** 当前排序方案（与筛选页共用同一份，切换会同步两边） */
  sort,
  /** v0.7.57：与筛选页顶部**同一套**合并后的 chip（名称/数量各一枚，其余按方案名平铺） */
  sortChips,
  /** 每个标签用过多少张（按「数量」排序时才用得上） */
  counts,
  /** 最近使用过的标签（跨会话，和在筛选页点的是同一个池子） */
  recent,
  onSortChipClick,
  onBumpRecent,
  onApply,
  onCancel,
}: {
  count: number
  groups: GroupBucket[]
  /** tagId → 这批图里有几张带它（没出现过的标签不给 key，按 0 处理） */
  coverage: Map<string, number>
  busy: boolean
  hygiene?: { actions: number; colon: number }
  onOpenHygiene?: () => void
  sort: TagSortPreset
  sortChips: SortChip[]
  counts?: Map<string, number>
  recent: RecentTagHit[]
  onSortChipClick: (chip: SortChip) => void
  onBumpRecent: (tagId: string) => void
  /**
   * 2026-12-01：传「选中项本身」，不再只传名字 ——
   * 只传名字会让 App 拿名字回头查 id，查不到就新建，这正是同名标签被复制的根因。
   * 2026-12-03 v0.7.9：改成传"目标状态"（要 / 不要 / 待新建），因为现在能"减"了。
   */
  onApply: (plan: TagPlan) => void
  onCancel: () => void
}) {
  const [query, setQuery] = useState('')
  /**
   * 用户手动改过的标签目标态：tagId → 'on'（这批图都要有）/ 'off'（都不要）。
   * 没进这张表的标签，按**库里现状**推断：
   *   全都有 → on（紫底）；部分有 → partial（紫底 + 「部分」）；都没有 → off（白底）。
   *
   * ★ 为什么用「覆盖」而不是把三态存进 state：
   *   应用成功后这批图真的变了，如果 state 里存着"on"，用户再点一次同一个面板会看到假状态。
   *   存覆盖 + 现状推导 = 数据一变，没被手动改过的标签自动跟着走。
   */
  const [over, setOver] = useState<Record<string, 'on' | 'off'>>({})
  /** 待新建的名字（库里没有，应用时才建）。建好之前没有 id，只能单独存。 */
  const [newNames, setNewNames] = useState<string[]>([])
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  /**
   * v0.7.40：这次在面板里「点上」的先后顺序（点标签 / 手打已有名回车 / 加入新名字）。
   * 应用成功且真改动了之后交给 App，按这个顺序补记「最近使用」——最后加入的排最前。
   * 用 ref 是因为它不影响显示，只给 apply 读。
   */
  const bumpSeq = useRef<TagBumpRef[]>([])
  const recordBump = (ref: TagBumpRef) => {
    const key = ref.type === 'id' ? `id:${ref.id}` : `name:${ref.name}`
    bumpSeq.current = [
      ...bumpSeq.current.filter((x) => (x.type === 'id' ? `id:${x.id}` : `name:${x.name}`) !== key),
      ref,
    ]
  }

  const tokens = useMemo(
    () =>
      query
        .trim()
        .toLowerCase()
        .split(/[\s,，、;；/|]+/)
        .filter(Boolean),
    [query],
  )

  const visibleGroups = useMemo(() => {
    const filtered = groups
      .map((g) => ({
        group: g,
        tags: g.tags.filter((t) => {
          if (tokens.length === 0) return true
          const name = t.name.toLowerCase()
          const pinyin = (t.pinyin ?? '').toLowerCase()
          return tokens.some((tok) => name.includes(tok) || pinyin.includes(tok))
        }),
      }))
      .filter((x) => tokens.length === 0 || x.tags.length > 0)

    // 组序按方案走（sortBuckets 吃 GroupBucket，这里只要它的先后），组内标签再各自排
    const rank = new Map(sortBuckets(filtered.map((x) => x.group), sort).map((g, i) => [g.id, i]))
    return filtered
      .sort((a, b) => (rank.get(a.group.id) ?? 1e9) - (rank.get(b.group.id) ?? 1e9))
      .map((x) => ({ group: x.group, tags: sortBucketTags(x.tags, x.group.id, sort, counts) }))
  }, [groups, tokens, sort, counts])

  /** 某个标签现在"看起来"是什么状态 */
  const stateOf = (tagId: string): 'on' | 'partial' | 'off' => {
    const hit = over[tagId]
    if (hit) return hit
    const n = coverage.get(tagId) ?? 0
    if (n <= 0) return 'off'
    return n >= count ? 'on' : 'partial'
  }

  /**
   * 点一下怎么走（用户 2026-12-03 选定）：
   *   白底 → 紫底（打上）；部分 → 紫底（**先补齐**，补成这批图全都有）；紫底 → 白底（移除）。
   * 也就是说"部分"要连点两次才会真移除，减少误删。
   *
   * v0.7.40 修正「最近使用」的记法（与筛选页 toggleTag 口径统一）：
   *   点上的（白底→紫底 / 部分→紫底补齐）才记一笔并挪到最前；紫底→白底的移除**不记**
   *   （v0.7.39 及以前条件写反成 `cur !== 'off'`：要打的标签不记、反而"已有再点移除"才记）。
   */
  const toggleTag = (t: BucketTag) => {
    const cur = stateOf(t.id)
    if (cur !== 'on') {
      onBumpRecent(t.id)
      recordBump({ type: 'id', id: t.id })
    }
    setOver((prev) => ({ ...prev, [t.id]: cur === 'on' ? 'off' : 'on' }))
  }

  /** 要加 / 要去掉的标签（只有"真的有变化"的才算，按钮上的数字用这个） */
  const delta = useMemo(() => {
    const adds: string[] = []
    const offs: string[] = []
    const all = groups.flatMap((g) => g.tags)
    for (const t of all) {
      const st = stateOf(t.id)
      const n = coverage.get(t.id) ?? 0
      if (st === 'on' && n < count) adds.push(t.id)
      else if (st === 'off' && n > 0) offs.push(t.id)
    }
    return { adds, offs }
    // stateOf/coverage/count 都在依赖里体现
  }, [groups, over, coverage, count])

  const pickedCount = delta.adds.length + newNames.length

  /**
   * 「加入」= 把搜索框里现在打的字当成一个新标签放进待新建列表。
   *
   * v0.7.7（v0.7.6 第 4 条，用户选 B）：**取消**原来那个独立的新标签输入框和它下面那句
   * 「新标签：名字回车（「：」自动转「-」）」提示 —— 两行输入看着就乱，而且那句话是
   * 在解释自己。现在输入框只有一个（搜索框）：搜到就点、搜不到就打名字回车/点「加入」。
   * 冒号转短横线的规则**还在**（normalizeTagName），只是不再拿提示文字教用户。
   *
   * 与库里同名则直接当成"要打那个已有标签" —— 这仍然是「不打标时造重复标签」的唯一防线。
   */
  const commitNew = () => {
    const name = normalizeTagName(query)
    if (!name) return
    const exist = groups.flatMap((g) => g.tags).find((t) => t.name === name)
    if (exist) {
      setOver((prev) => ({ ...prev, [exist.id]: 'on' }))
      onBumpRecent(exist.id)
      recordBump({ type: 'id', id: exist.id })
    } else if (!newNames.includes(name)) {
      setNewNames((prev) => [...prev, name])
      recordBump({ type: 'name', name })
    }
    setQuery('')
  }

  /** 目标状态 → 交给 App 落库（v0.7.40：bumpOrder 只带这次还在"要加上"集合里的，取消掉的不算） */
  const apply =
    delta.adds.length > 0 || delta.offs.length > 0 || newNames.length > 0
      ? () =>
          onApply({
            onTagIds: delta.adds,
            offTagIds: delta.offs,
            names: newNames,
            bumpOrder: bumpSeq.current.filter((ref) =>
              ref.type === 'id' ? delta.adds.includes(ref.id) : newNames.includes(ref.name),
            ),
          })
      : null

  /**
   * 面板内的「应用」快捷键（2026-12-03 v0.7.12，用户改定为数字 5）。
   *
   * 键位沿革：v0.7.11 先用 Esc 正下方那个键（Backquote），用户实测后要求换成 **5** ——
   * 理由是「5 在主界面 T（开面板）的正上方，两个键同一个手指位，比 Backquote 近」。
   * 即 T→5 是一套连招：T 开面板、点几个标签、5 应用，手不用挪窝。
   *
   * ★ 5 是数字键，会撞正常输入（这就是 Backquote 与它的本质区别）：
   *   搜索框 `autoFocus`，而且**同时是「新建标签名」的输入口**（placeholder 写「搜索 / 新标签名」，
   *   回车即建）。所以 5 在那个框里完全合法 —— 要搜带数字的标签（「3D模型」「精致-（1）」），
   *   要新建「5号柜」这种名字，都得打 5。
   *   因此这里**只在"有改动"（apply 存在）时才把 5 当应用**：没改动时直接 return、不 preventDefault，
   *   5 照常打进搜索框。代价（已跟用户讲明并同意）：点过标签之后想在搜索框再补打个 5，会被当成应用。
   *
   * 只认主键盘的 5（`e.code === 'Digit5'`）—— 小键盘 5（Numpad5）不抢，那里输数字不受影响；
   * `e.key === '5'` 兜底少数布局下 code 缺失的情况，但用 `!e.code` 限住，避免把小键盘也算进来。
   */
  const onDialogKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    /*
     * Esc＝取消（v0.7.13 修）：原来 Esc 只挂在搜索框的 onKeyDown 上，于是**焦点不在搜索框时按 Esc 毫无反应** ——
     * 最典型的路径就是"点了几个标签 → 想放弃 → 按 Esc"，一点动静都没有（焦点在 chip 按钮上）。
     * App 那个全局 keydown 在"任何对话框开着"时直接 return，兜不住这里。所以挪到面板根节点，
     * 凡是面板内部冒泡上来的 Esc 都收。
     */
    if (e.key === 'Escape') {
      if (busy) return
      e.preventDefault()
      e.stopPropagation()
      onCancel()
      return
    }
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return
    if (e.nativeEvent.isComposing) return
    const isFive = e.code === 'Digit5' || (!e.code && e.key === '5')
    if (!isFive) return
    // 没改动 / 正在写库 → 让 5 走正常输入，不抢
    if (!apply || busy) return
    e.preventDefault()
    apply()
  }

  return (
    <div className="diag-mask" onClick={onCancel}>
      <div
        className="diag dialog tagdlg"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onDialogKeyDown}
        role="dialog"
        aria-label="打标签"
      >
        <div className="diag-head">
          <span>
            给 <b>{count}</b> 张图打标签
          </span>
        </div>

        {/* ═══ 第 1 行：输入 + 方案名 + 三个按钮（v0.7.6 第 3 条：全部收进这一行） ═══ */}
        <div className="tagdlg-bar">
          <input
            className="input tagdlg-search"
            autoFocus
            placeholder="搜索 / 新标签名"
            title="打字即筛；库里没有的名字按回车或点「加入」就当成新标签"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitNew()
              }
              // Escape 统一交给面板根节点（见 onDialogKeyDown）—— 只挂在这里的话，
              // 点过标签（焦点跑到 chip 按钮上）就按 Esc 永远关不掉面板。
            }}
          />
          <div
            className="sort-presets tagdlg-presets"
            title="标签排序方案（名称 / 数量 点一下在顺序/倒序间切换；新增/编辑在设置面板）"
          >
            {sortChips.map((c) => (
              <button
                type="button"
                key={c.id}
                className={`sort-chip${c.active ? ' on' : ''}`}
                aria-pressed={c.active}
                data-sort-key={c.group}
                data-dir={c.dir}
                onClick={() => onSortChipClick(c)}
                title={c.title}
              >
                {c.label}
              </button>
            ))}
          </div>
          <div className="tagdlg-btns">
            <button type="button" className="btn" onClick={commitNew} disabled={!query.trim() || busy}>
              加入
            </button>
            <button type="button" className="btn" onClick={onCancel}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={apply ?? undefined} disabled={!apply || busy}>
              {busy
                ? '写入中…'
                : apply
                  ? `应用（+${delta.adds.length + newNames.length}${delta.offs.length > 0 ? ` / -${delta.offs.length}` : ''}）`
                  : '应用'}
            </button>
          </div>
        </div>

        {/* ═══ 第 2 行：最近使用（与筛选页同一个池子） ═══ */}
        {recent.length > 0 && (
          <div className="recent-row">
            <span className="recent-label" title="最近打过 / 筛过的标签，点一下就加进待打列表">
              最近使用
            </span>
            <div className="tags">
              {recent.map(({ tag }) => {
                const st = stateOf(tag.id)
                const n = coverage.get(tag.id) ?? 0
                return (
                  <button
                    type="button"
                    key={`r-${tag.id}`}
                    className={`tag${st !== 'off' ? ' on' : ''}`}
                    onClick={() => toggleTag(tag)}
                    title={
                      n >= count && count > 0
                        ? `${tag.name}（这批图全都有，再点一下＝移除）`
                        : n > 0
                          ? `${tag.name}（${n}/${count} 张有，再点一下＝补齐）`
                          : `${tag.name}（最近用过）`
                    }
                  >
                    {tag.name}
                    {st === 'partial' && <span className="tagdlg-part">部分</span>}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* 2026-12-01：标签库体检提示 —— 有同名重复 / 带冒号的标签时才出现，不打扰正常打标 */}
        {hygiene && hygiene.actions > 0 && onOpenHygiene && (
          <div className="tagdlg-hygiene">
            <span>
              标签库有 <b>{hygiene.actions}</b> 处可整理
              {hygiene.colon > 0 ? (
                <>
                  （其中 <b>{hygiene.colon}</b> 处名字带「：」）
                </>
              ) : (
                '（同名重复）'
              )}
            </span>
            <button type="button" className="btn" onClick={onOpenHygiene}>
              整理…
            </button>
          </div>
        )}

        {/* 待新建的名字（库里没有的）；已有标签的状态直接看 chip 颜色，不再重复列一遍 */}
        {newNames.length > 0 && (
          <div className="tagdlg-picked">
            <span className="tagdlg-picked-label">将新建 {newNames.length} 个：</span>
            <div className="tags" style={{ padding: 0 }}>
              {newNames.map((name) => (
                <button
                  key={name}
                  type="button"
                  className="tag on"
                  title={`${name}（库里没有，应用时新建）`}
                  onClick={() => {
                    setNewNames((prev) => prev.filter((n) => n !== name))
                    // 撤掉的待新建名字也别再参与「最近使用」补记
                    bumpSeq.current = bumpSeq.current.filter((x) => !(x.type === 'name' && x.name === name))
                  }}
                >
                  {name}
                  <span className="tagdlg-fresh">新</span>
                  <span className="tagdlg-x">×</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="tagdlg-body">
          <div className="list">
            {visibleGroups.length === 0 && (
              <div className="hint" style={{ padding: 12 }}>
                没有匹配的标签 —— 换个关键词，或直接在上面搜索框里打名字后按回车 / 点「加入」
              </div>
            )}
            {visibleGroups.map(({ group, tags }) => {
              // badge 只算「本组这次会加上几个」，不是"已打几个" —— 已打的整片紫底，再挂数字只会满屏噪声
              const addCount = tags.filter((t) => stateOf(t.id) === 'on' && (coverage.get(t.id) ?? 0) < count).length
              const isCollapsed = Boolean(collapsed[group.id]) && tokens.length === 0
              return (
                <div key={group.id} className="group">
                  <div className="group-head">
                    <button
                      type="button"
                      className="fold"
                      onClick={() => setCollapsed((p) => ({ ...p, [group.id]: !p[group.id] }))}
                      title={isCollapsed ? '展开' : '收起'}
                      aria-expanded={!isCollapsed}
                    >
                      {isCollapsed ? '▸' : '▾'}
                    </button>
                    <span className="group-name">{group.rawName}</span>
                    {addCount > 0 && <span className="badge">{addCount}</span>}
                    <span className="hint" style={{ marginLeft: 'auto' }}>
                      {tags.length} 个
                    </span>
                  </div>
                  {!isCollapsed && (
                    <div className="tags">
                      {tags.map((t) => {
                        const st = stateOf(t.id)
                        const n = coverage.get(t.id) ?? 0
                        return (
                          <button
                            type="button"
                            key={t.id}
                            data-tag-name={t.name}
                            data-tag-id={t.id}
                            data-tag-state={st}
                            className={`tag${st !== 'off' ? ' on' : ''}`}
                            onClick={() => toggleTag(t)}
                            title={
                              n >= count && count > 0
                                ? `${t.name}（这批图全都有；再点一下＝从这批图上移除）`
                                : n > 0
                                  ? `${t.name}（${n}/${count} 张有；再点一下＝补齐，点两次＝移除）`
                                  : t.name
                            }
                          >
                            {t.name}
                            {st === 'partial' && <span className="tagdlg-part">部分</span>}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* 应用/取消已全部上移到第 1 行；这里只留一句结算语，不再放按钮（v0.7.6 第 3 条） */}
        <div className="diag-foot">
          <span className="hint">
            {pickedCount === 0 && delta.offs.length === 0 ? (
              <>点标签切换：白底＝没打，紫底＝要打；已在图上的标签是紫底，再点一下就移除</>
            ) : (
              <>
                将给 {count} 张图的标签做这些改动：
                {pickedCount > 0 && <> 加上 {pickedCount} 个</>}
                {newNames.length > 0 ? `（其中 ${newNames.length} 个要新建，归「未分组」）` : ''}
                {delta.offs.length > 0 && (
                  <>
                    {pickedCount > 0 ? '，' : ''}
                    <b className="tagdlg-minus">移除 {delta.offs.length} 个</b>
                  </>
                )}
                {delta.offs.length > 0 && <span className="tagdlg-warn">（移除后只能重新打，标签没有回收站）</span>}
              </>
            )}
          </span>
          {/* v0.7.12：快捷键提示。5 只在"有改动"时才当应用，所以括号里写明前提 */}
          <span
            className="tagdlg-keys"
            title="有改动时按数字 5 直接应用（没改动时 5 照常打进搜索框；小键盘 5 不算）"
          >
            <kbd>5</kbd> 应用（有改动时） · <kbd>Esc</kbd> 取消
          </span>
        </div>
      </div>
    </div>
  )
}

/* ══════════════ 标签整理（合并同名 / 冒号改名）2026-12-01 v0.7.1 → v0.7.2 ══════════════ */

/**
 * 为什么需要这个对话框：
 *   SDK 的 `pixcall.tags` 没有 update / delete，插件**改不了标签名、删不掉标签**。
 *   所以「合并同名」「把冒号改成短横线」只能这么做：新建规范名 → 把图逐条改挂过去 →
 *   旧标签变成 0 张的空壳（由用户在主程序里删）。
 * 因为这条链不可逆且会动几千张图，必须让用户看清「搬谁、搬多少、后果是什么」再点第二下。
 *
 * v0.7.2（用户：「改已有标签，冒号「：」→「-」，不然容易视觉混淆」）补三件事：
 *   ① 顶部加筛选（全部 / 只看带冒号 / 只看同名重复）—— 用户这轮只想清冒号，不想连带合并同名，
 *      一条条在长列表里找太费眼；而且「执行」只作用于筛选出来的那些，用户自己控范围。
 *   ② 执行完**不立刻关窗**，改成结算页：列出「哪些旧标签已经搬空、该去主程序删哪几个」。
 *      否则用户点完只看到一句 toast，回头还得自己猜该删谁 —— 旧标签名字照旧带冒号，症状一点没消。
 *   ③ 结算页给「复制清单」，方便照着在主程序里一个个找。
 */

/** 一次整理跑完的结算数据（App 持有，跑完置入；关闭对话框时清掉） */
export interface HygieneResult {
  /** 成功搬走的张数 */
  moved: number
  /** 没搬成的张数 */
  failed: number
  /** 这次新建了几个规范名标签 */
  created: number
  /** 整处跳过的次数（比如目标标签建不出来） */
  aborted: number
  /** 已搬空的旧标签 → 搬去的规范名，结算页「待删清单」就是它 */
  pairs: { from: string; to: string }[]
  /**
   * v0.7.10：出问题的原因（整处跳过 / 新建被宿主改名 / 个别图没搬成）。
   * 以前只 console.warn，用户在界面上只看到「N 处整处跳过」，不知道该去修什么。
   */
  reasons: string[]
}

type HygFilter = 'all' | 'colon' | 'dup'

export function TagHygieneDialog({
  actions,
  countsKnown,
  busy,
  progress,
  result,
  onRun,
  onCancel,
}: {
  actions: HygieneAction[]
  /** 本地是否统计到了每个标签的张数（没扫描过就是 false，张数会显示 0，得提前说明） */
  countsKnown: boolean
  busy: boolean
  progress: string
  /** 有值 = 已经跑完，展示结算页（待删清单）；为空 = 展示待整理清单 */
  result: HygieneResult | null
  /** 只把「当前筛选出来的」那些动作交出去，不替用户擅自扩大范围 */
  onRun: (picked: HygieneAction[]) => void
  onCancel: () => void
}) {
  const [confirmed, setConfirmed] = useState(false)
  const [filter, setFilter] = useState<HygFilter>('all')
  const [copied, setCopied] = useState(false)

  const colonCount = actions.filter((a) => a.kind === 'colon').length
  const dupCount = actions.length - colonCount
  const shown = actions.filter((a) => filter === 'all' || a.kind === filter)
  const files = shown.reduce((n, a) => n + a.totalCount, 0)
  const creates = shown.filter((a) => !a.targetId).length

  /* ── 结算页 ── */
  if (result) {
    const lines = result.pairs.map((p) => `${p.from} → ${p.to}`)
    const copy = () => {
      const text = lines.join('\n')
      const done = () => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1800)
      }
      // 沙箱 iframe 里 clipboard 可能被拒，失败就静默 —— 清单在屏幕上，手抄也行
      try {
        void navigator.clipboard?.writeText(text).then(done, () => undefined)
      } catch {
        /* 忽略 */
      }
    }
    return (
      <div className="diag-mask" onClick={() => (busy ? undefined : onCancel())}>
        <div className="diag dialog hyg" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="标签整理完成">
          <div className="diag-head">
            <span>
              整理完成 · 搬了 <b>{result.moved.toLocaleString()}</b> 张
            </span>
            <div className="diag-actions">
              <button type="button" className="btn" onClick={onCancel}>
                关闭
              </button>
            </div>
          </div>

          <div className="hyg-body">
            <div className="hyg-note">
              {result.created > 0 ? `新建了 ${result.created} 个规范名标签 · ` : ''}
              旧标签已搬空
              {result.failed > 0 ? ` · ${result.failed} 张没搬成（明细见控制台）` : ''}
              {result.aborted > 0 ? ` · ${result.aborted} 处整处跳过` : ''}
            </div>

            {/* v0.7.10：把跳过/失败的原因直接写在界面上 —— 只报数字等于让用户猜 */}
            {result.reasons.length > 0 && (
              <ul className="hyg-reasons" data-hyg-reasons={result.reasons.length}>
                {result.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}

            {result.pairs.length > 0 ? (
              <>
                <div className="hyg-warn">
                  <span className="hyg-warn-title">还差最后一步 —— 去主程序删掉这些旧标签：</span>
                  <ul>
                    <li>
                      插件<b>没有删除标签的权限</b>，它们现在是 0 张的空壳，仍然躺在标签库里，
                      名字照旧带「：」或重复 —— 不删就还是视觉混淆。
                    </li>
                    <li>
                      如果某个旧标签在主程序里显示还有张数，说明有插件没扫到的图带着它：
                      回插件点一次「扫描」，再整理一次即可补齐（不会丢数据）。
                    </li>
                  </ul>
                </div>

                <ol className="hyg-todo" data-hyg-todo={result.pairs.length}>
                  {result.pairs.map((p) => (
                    <li key={`${p.from}>${p.to}`}>
                      <s>{p.from}</s>
                      {p.from === p.to ? (
                        // 同名重复的旧标签：新旧名字一模一样，写成「珠宝 → 珠宝」会被当成bug
                        <span className="hyg-dupnote">（同名的另一个，图已并到保留的那个上）</span>
                      ) : (
                        <>
                          <span className="hyg-arrow">→</span>
                          <b>{p.to}</b>
                        </>
                      )}
                    </li>
                  ))}
                </ol>

                <div className="hyg-done-ops">
                  <button type="button" className="btn" onClick={copy}>
                    {copied ? '已复制' : '复制清单'}
                  </button>
                </div>
              </>
            ) : (
              <div className="hyg-note">
                {result.aborted > 0
                  ? '这次一处都没动成 —— 原因见上面那几条，修好再整理。'
                  : '没有旧标签需要清理 —— 这次是直接合并到已有的规范名上。'}
              </div>
            )}
          </div>

          <div className="diag-foot">
            <span className="hint">{result.pairs.length > 0 ? '待删旧标签 ' + result.pairs.length + ' 个' : '无需清理'}</span>
            <button type="button" className="btn-primary" onClick={onCancel}>
              知道了
            </button>
          </div>
        </div>
      </div>
    )
  }

  /* ── 待整理清单 ── */
  return (
    <div className="diag-mask" onClick={() => (busy || confirmed ? undefined : onCancel())}>
      <div className="diag dialog hyg" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="标签整理">
        <div className="diag-head">
          <span>
            标签整理 · <b>{actions.length}</b> 处
          </span>
          <div className="diag-actions">
            <button type="button" className="btn" onClick={onCancel} disabled={busy}>
              取消
            </button>
          </div>
        </div>

        <div className="hyg-body">
          <div className="hyg-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'all'}
              className={filter === 'all' ? 'on' : ''}
              data-hyg-filter="all"
              onClick={() => setFilter('all')}
            >
              全部 <b>{actions.length}</b>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'colon'}
              className={filter === 'colon' ? 'on' : ''}
              data-hyg-filter="colon"
              onClick={() => setFilter('colon')}
            >
              只看带冒号 <b>{colonCount}</b>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'dup'}
              className={filter === 'dup' ? 'on' : ''}
              data-hyg-filter="dup"
              onClick={() => setFilter('dup')}
            >
              只看同名重复 <b>{dupCount}</b>
            </button>
          </div>

          <div className="hyg-note">
            {filter === 'all'
              ? `同名重复 ${dupCount} 处 · 名字带「：」${colonCount} 处`
              : filter === 'colon'
                ? `只列名字带「：」的 ${colonCount} 处，执行时不会动同名重复那些`
                : `只列同名重复的 ${dupCount} 处，执行时不会动带冒号那些`}
            {creates > 0 ? ` · 其中 ${creates} 个要新建规范名标签` : ''}
            {!countsKnown && '（还没扫描过，下面的张数是估算的 0，先「扫描」一次才准）'}
          </div>

          {shown.length === 0 ? (
            <div className="hyg-note">这一类里没有要整理的标签。</div>
          ) : (
            <div className="hyg-list">
              {shown.map((a) => (
                <div className="hyg-row" key={`${a.kind}:${a.target}`} data-hyg-target={a.target}>
                  <span className={`hyg-kind ${a.kind}`}>{a.kind === 'dup' ? '同名重复' : '带冒号'}</span>
                  <span
                    className="hyg-name"
                    title={`目标组：${a.groupName || '未归类'}｜${a.movers.map((m) => m.name).join('、')} → ${a.target}`}
                  >
                    {a.movers.map((m) => m.name).join(' / ')}
                    <span className="hyg-arrow">→</span>
                    <b>{a.target}</b>
                    {a.targetId ? <span className="hyg-keep">保留</span> : <span className="hyg-new">新建</span>}
                    {/* v0.7.10：把"合并后落到哪个组"直接写出来 —— 用户最怕的是丢了归类 */}
                    <span className="hyg-group" data-hyg-group={a.groupId ?? ''}>
                      {a.groupName || '未归类'}
                    </span>
                  </span>
                  <span className="hyg-count">{a.totalCount.toLocaleString()} 张</span>
                </div>
              ))}
            </div>
          )}

          <div className="hyg-warn">
            <span className="hyg-warn-title">后果，请先看清：</span>
            <ul>
              <li>图会被逐条改挂到箭头右边的标签上；每条都先读该图最新的标签再写，不会抹掉它别的标签。</li>
              <li>
                旧标签<b>插件删不掉</b>（宿主没有删除接口），整理完它会变成 <b>0 张的空标签</b>，需要你回主程序手动删。
                跑完会给你一份<b>待删清单</b>。
              </li>
              <li>
                只处理「插件上次扫描到的图」。如果你后来在主程序给别的图打过这些标签，请先点「扫描」再整理，
                否则会漏搬 —— 漏搬<b>不丢数据</b>，可以再整理一次补齐。
              </li>
            </ul>
          </div>

          {confirmed && (
            <div className="hyg-confirm">
              确认要搬 <b>{files.toLocaleString()}</b> 张吗？这一步会真的改库里的标签，且旧标签需要你手动清理。
            </div>
          )}
        </div>

        <div className="diag-foot">
          <span className="hint">
            {busy
              ? progress || '整理中…'
              : filter === 'all'
                ? `合计 ${files.toLocaleString()} 张`
                : `本次只做筛选出的 ${shown.length} 处 · ${files.toLocaleString()} 张`}
          </span>
          {confirmed ? (
            <button type="button" className="btn-danger" onClick={() => onRun(shown)} disabled={busy || shown.length === 0}>
              {busy ? '整理中…' : `确认执行（${files.toLocaleString()} 张）`}
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary"
              onClick={() => setConfirmed(true)}
              disabled={busy || shown.length === 0}
            >
              开始整理…
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/* ══════════════ 推送到主程序看板 ══════════════ */

export function BoardDialog({
  count,
  boards,
  loading,
  query,
  recent,
  busy,
  mode,
  defaultName,
  onQuery,
  onPick,
  onNew,
  onCancel,
  onModeChange,
}: {
  count: number
  /** 已按 query 过滤后的看板（宿主端过滤，见 caps.listBoards） */
  boards: BoardOption[]
  loading: boolean
  query: string
  /** 插件自己记的「最近用过」，名字已由 App 从实时列表里反查好 */
  recent: { id: string; name: string; at: number }[]
  busy: boolean
  mode: 'pick' | 'new'
  defaultName: string
  onQuery: (q: string) => void
  onPick: (boardId: string) => void
  onNew: (name: string) => void
  onCancel: () => void
  onModeChange: (m: 'pick' | 'new') => void
}) {
  const [name, setName] = useState(defaultName)
  const [active, setActive] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  /* 键盘焦点跟着数据走：列表换了（搜索变/刚打开），原选中项若还在就留着，不在就落到第一个。 */
  useEffect(() => {
    setActive((prev) => (prev && boards.some((b) => b.id === prev) ? prev : (boards[0]?.id ?? null)))
  }, [boards])

  /**
   * 键盘（照主程序那个面板的键位）：
   *   ↑↓ 选择 · Enter 确定 · / 聚焦搜索 · Esc 关闭
   * ★ 事件挂在容器上而不是只挂列表上 —— 焦点通常在搜索框里（要能立刻打字），
   *   从输入框里按 ↑↓ 也得能动：所以这两个键在 INPUT 里也要 preventDefault，
   *   否则按↓只是把光标移到文字末尾，看着像"按了没反应"。
   */
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const tagName = (e.target as HTMLElement | null)?.tagName
    const inInput = tagName === 'INPUT' || tagName === 'TEXTAREA'
    if (e.key === 'Escape') {
      e.preventDefault()
      onCancel()
      return
    }
    if (mode === 'new') return // 新建态的 Enter/Esc 交给那个输入框自己
    if (e.key === '/' && !inInput) {
      e.preventDefault()
      listRef.current?.parentElement?.querySelector<HTMLInputElement>('.bp-search')?.focus()
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (boards.length === 0) return
      e.preventDefault()
      const i = boards.findIndex((b) => b.id === active)
      const n = e.key === 'ArrowDown' ? (i + 1) % boards.length : (i - 1 + boards.length) % boards.length
      const id = boards[n].id
      setActive(id)
      listRef.current?.querySelector<HTMLElement>(`[data-board-id="${id}"]`)?.scrollIntoView({ block: 'nearest' })
      return
    }
    if (e.key === 'Enter' && active) {
      e.preventDefault()
      onPick(active)
    }
  }

  const fmtAt = (t: number) => {
    const d = new Date(t)
    const p = (x: number) => String(x).padStart(2, '0')
    return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
  }

  const icon = (color?: string | null) => (
    <span className="bp-ico" style={{ color: color || '#6e5df6' }} aria-hidden="true">
      <svg viewBox="0 0 16 16" width="14" height="14">
        <path
          d="M2.5 3.2h11v9.6h-11z M2.5 6.4h11 M6 6.4v6.4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )

  return (
    <div className="diag-mask" onClick={onCancel}>
      <div
        className="diag dialog bpanel"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKey}
        role="dialog"
        aria-label="加入看板"
        tabIndex={-1}
      >
        <div className="bp-head">
          <input
            className="bp-search"
            placeholder="搜索看板"
            value={query}
            autoFocus
            onChange={(e) => onQuery(e.target.value)}
          />
          <span className="bp-target">加入 {count} 张</span>
        </div>

        {mode === 'pick' ? (
          <div className="bp-body">
            <div className="bp-col bp-recent">
              <div className="bp-col-title">最近</div>
              {recent.length === 0 ? (
                <div className="bp-empty">还没有用过 —— 加过一次就会出现在这儿</div>
              ) : (
                <div className="bp-recent-list">
                  {recent.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="bp-recent-row"
                      disabled={busy}
                      onClick={() => onPick(r.id)}
                      title={`看板 id ${r.id}`}
                    >
                      {icon(null)}
                      <span className="bp-name">{r.name}</span>
                      <span className="bp-when">{fmtAt(r.at)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="bp-col bp-all">
              <div className="bp-col-title">
                {query.trim() ? `搜索「${query.trim()}」` : '全部看板'}
                <span className="bp-n">{boards.length}</span>
              </div>
              <div className="bp-list" ref={listRef}>
                {loading ? (
                  <div className="bp-empty">读取中…</div>
                ) : boards.length === 0 ? (
                  <div className="bp-empty">
                    {query.trim() ? '没有名字匹配的看板 —— 换个词，或者新建一个' : '这个库里还没有看板'}
                  </div>
                ) : (
                  boards.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      data-board-id={b.id}
                      className={`bp-row${b.id === active ? ' on' : ''}`}
                      disabled={busy}
                      onMouseEnter={() => setActive(b.id)}
                      onClick={() => onPick(b.id)}
                      title={b.description || `看板 id ${b.id}`}
                    >
                      {icon(b.iconColor)}
                      <span className="bp-name">{b.name}</span>
                      <span className="bp-num">{b.count.toLocaleString()} 项</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="bp-new">
            <div className="dlg-sec-title">新建看板（挂在本库根目录下）</div>
            <input
              className="input"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && name.trim() && !busy) onNew(name.trim())
                if (e.key === 'Escape') onCancel()
              }}
            />
            <div className="dlg-note">
              新看板是「手动型」（过滤器为空），只装你这次推进去的图；在 Pixcall 主界面的看板列表里就能看到。
            </div>
            <div className="dlg-note warn">
              注意：宿主插件 API 没有「从看板移除条目」的方法 —— 推进去之后要删只能回主界面手动删。
            </div>
            <div className="bp-new-actions">
              <button type="button" className="btn" onClick={() => onModeChange('pick')}>
                返回列表
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!name.trim() || busy}
                onClick={() => onNew(name.trim())}
              >
                {busy ? '创建中…' : '创建并加入'}
              </button>
            </div>
          </div>
        )}

        <div className="bp-foot">
          <span className="bp-keys">
            <kbd>↑</kbd>
            <kbd>↓</kbd> 选择 · <kbd>Enter</kbd> 确定 · <kbd>/</kbd> 搜索 · <kbd>Esc</kbd> 关闭
          </span>
          {mode === 'pick' && (
            <button type="button" className="btn bp-newbtn" onClick={() => onModeChange('new')}>
              ＋ 新建看板…
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/* ══════════════ 挑选单面板（v0.7.65：连按两次 Q 弹出，形式照搬看板面板） ══════════════
 *
 * 用户要的：连按 2 次 Q 弹出一个挑选单面板，「面板形式与按 B 弹出的看板面板一样」，
 * 好在面板里快速自由选择要把这批图放进哪个挑选单（不改变「当前挑选单」）。
 *
 * 与 BoardDialog 的差别（三个，其余照搬）：
 *   · 数据全在本地（pickLists），没有 loading / 没有宿主端搜索 —— 过滤由 App 算好传 rows；
 *   · 每行前面有状态记号：✓ 全在（Enter = 移出）/ ◐ 部分在内（Enter = 补齐）/ ○ 不在（Enter = 加入），
 *     与右键「挑选单」子菜单、数字键 1–9 同一口径（v0.7.45 用户确认的"翻转"语义）；
 *   · 底部「＋ 新建挑选单…」→ 输入名字 → 新建（成为当前单）并把这批图加进去；满 20 个时置灰。
 * 注意：面板打开时 App 的全局快捷键都被挡住（见 App 的 keydown 守卫），Enter/Esc/↑↓ 只在本面板里生效。
 */

export interface PickPanelRow {
  id: string
  name: string
  /** 该挑选单总张数 */
  total: number
  /** 这批图里已在该单的张数 */
  inCount: number
}

/** 状态记号：全在 / 部分 / 不在（批次为空时一律算「不在」） */
export function pickPanelMark(r: { inCount: number }, count: number): 'all' | 'some' | 'none' {
  if (count > 0 && r.inCount >= count) return 'all'
  return r.inCount > 0 ? 'some' : 'none'
}

const MARK_CHAR: Record<'all' | 'some' | 'none', string> = { all: '✓', some: '◐', none: '○' }

export function PickPanelDialog({
  count,
  rows,
  recent,
  query,
  busy,
  mode,
  defaultName,
  canCreate,
  onQuery,
  onPick,
  onNew,
  onCancel,
  onModeChange,
}: {
  /** 这批图有几张（面板右上角与状态记号用） */
  count: number
  /** 全部挑选单（已按 query 过滤，App 算好） */
  rows: PickPanelRow[]
  /** 「最近」栏：最近往里面加过图的挑选单（行数据同 rows，顺序 = 最近优先；不过滤） */
  recent: PickPanelRow[]
  query: string
  busy: boolean
  mode: 'pick' | 'new'
  /** 新建态输入框的默认名（如「挑选单 4」） */
  defaultName: string
  /** 还能不能再建（< 20 个） */
  canCreate: boolean
  onQuery: (q: string) => void
  /** 点了某一行：翻转（全在→移出 / 否则加入），然后关面板（App 负责） */
  onPick: (listId: string) => void
  onNew: (name: string) => void
  onCancel: () => void
  onModeChange: (m: 'pick' | 'new') => void
}) {
  const [name, setName] = useState(defaultName)
  const [active, setActive] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  /* 焦点行跟着数据走：过滤后原选中还在就留，不在就落第一个（与看板面板一致） */
  useEffect(() => {
    setActive((prev) => (prev && rows.some((r) => r.id === prev) ? prev : (rows[0]?.id ?? null)))
  }, [rows])

  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const tagName = (e.target as HTMLElement | null)?.tagName
    const inInput = tagName === 'INPUT' || tagName === 'TEXTAREA'
    if (e.key === 'Escape') {
      e.preventDefault()
      onCancel()
      return
    }
    if (mode === 'new') return // 新建态的 Enter/Esc 交给输入框自己
    if (e.key === '/' && !inInput) {
      e.preventDefault()
      listRef.current?.parentElement?.querySelector<HTMLInputElement>('.bp-search')?.focus()
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (rows.length === 0) return
      e.preventDefault()
      const i = rows.findIndex((r) => r.id === active)
      const n = e.key === 'ArrowDown' ? (i + 1) % rows.length : (i - 1 + rows.length) % rows.length
      const id = rows[n].id
      setActive(id)
      listRef.current?.querySelector<HTMLElement>(`[data-pick-id="${id}"]`)?.scrollIntoView({ block: 'nearest' })
      return
    }
    if (e.key === 'Enter' && active) {
      e.preventDefault()
      onPick(active)
    }
  }

  const rowTip = (r: PickPanelRow) =>
    `共 ${r.total} 张 · 这批已在内 ${r.inCount} 张（Enter / 单击 = 切换：全在→移出，否则加入）`

  return (
    <div className="diag-mask" onClick={onCancel}>
      <div
        className="diag dialog bpanel pickpanel"
        data-pick-panel="1"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKey}
        role="dialog"
        aria-label="加入挑选单"
        tabIndex={-1}
      >
        <div className="bp-head">
          <input
            className="bp-search"
            data-pick-search="1"
            placeholder="搜索挑选单"
            value={query}
            autoFocus
            onChange={(e) => onQuery(e.target.value)}
          />
          <span className="bp-target">这批 {count} 张</span>
        </div>

        {mode === 'pick' ? (
          <div className="bp-body">
            <div className="bp-col bp-recent">
              <div className="bp-col-title">最近</div>
              {recent.length === 0 ? (
                <div className="bp-empty">还没有用过 —— 加过一次就会出现在这儿</div>
              ) : (
                <div className="bp-recent-list">
                  {recent.map((r) => {
                    const mk = pickPanelMark(r, count)
                    return (
                      <button
                        key={r.id}
                        type="button"
                        className="bp-recent-row pp-row"
                        data-pick-recent={r.id}
                        data-pick-mark={mk}
                        disabled={busy}
                        onClick={() => onPick(r.id)}
                        title={`挑选单 id ${r.id}`}
                      >
                        <span className="pp-mark">{MARK_CHAR[mk]}</span>
                        <span className="bp-name">{r.name}</span>
                        <span className="bp-num pp-nums">
                          {r.inCount}/{r.total}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="bp-col bp-all">
              <div className="bp-col-title">
                {query.trim() ? `搜索「${query.trim()}」` : '全部挑选单'}
                <span className="bp-n">{rows.length}</span>
              </div>
              <div className="bp-list" ref={listRef}>
                {rows.length === 0 ? (
                  <div className="bp-empty">
                    {query.trim() ? '没有名字匹配的挑选单 —— 换个词，或者新建一个' : '还没有挑选单 —— 点下面「＋ 新建挑选单…」'}
                  </div>
                ) : (
                  rows.map((r) => {
                    const mk = pickPanelMark(r, count)
                    return (
                      <button
                        key={r.id}
                        type="button"
                        data-pick-id={r.id}
                        data-pick-mark={mk}
                        className={`bp-row pp-row${r.id === active ? ' on' : ''}`}
                        disabled={busy}
                        onMouseEnter={() => setActive(r.id)}
                        onClick={() => onPick(r.id)}
                        title={rowTip(r)}
                      >
                        <span className="pp-mark">{MARK_CHAR[mk]}</span>
                        <span className="bp-name">{r.name}</span>
                        <span className="bp-num pp-nums">
                          共 {r.total} 张 · 已在内 {r.inCount} 张
                        </span>
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="bp-new">
            <div className="dlg-sec-title">新建挑选单（并把这 {count} 张加进去）</div>
            <input
              className="input"
              data-pick-new-name="1"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && name.trim() && !busy && canCreate) onNew(name.trim())
                if (e.key === 'Escape') onCancel()
              }}
            />
            <div className="dlg-note">
              新挑选单会成为「当前挑选单」（以后单按 Q 也能继续往它里加 / 移出）；不改变库里的文件。
            </div>
            <div className="bp-new-actions">
              <button type="button" className="btn" onClick={() => onModeChange('pick')}>
                返回列表
              </button>
              <button
                type="button"
                className="btn-primary"
                data-pick-new-ok="1"
                disabled={!name.trim() || busy || !canCreate}
                onClick={() => onNew(name.trim())}
              >
                {busy ? '创建中…' : '创建并加入'}
              </button>
            </div>
          </div>
        )}

        <div className="bp-foot">
          {mode === 'pick' ? (
            <span className="bp-keys">
              <kbd>↑</kbd>
              <kbd>↓</kbd> 选择 · <kbd>Enter</kbd> 切换（全在→移出） · <kbd>/</kbd> 搜索 · <kbd>Esc</kbd> 关闭
            </span>
          ) : (
            <span className="bp-keys">
              <kbd>Enter</kbd> 创建 · <kbd>Esc</kbd> 关闭
            </span>
          )}
          {mode === 'pick' && (
            <button
              type="button"
              className="btn bp-newbtn"
              data-pick-newbtn="1"
              disabled={!canCreate}
              onClick={() => onModeChange('new')}
              title={canCreate ? '新建一个挑选单并把这批图加进去' : '最多 20 个挑选单（先删一个再建）'}
            >
              ＋ 新建挑选单…
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/* ══════════════ 重命名文件夹（v0.7.64） ══════════════
 *
 * 入口：文件夹卡片右键 / 左侧文件夹行右键 / 文件夹主视图选中 1 个夹按 F2。
 * 为什么是弹框而不是卡片上就地编辑：卡片布局很紧（封皮 + 名字 + 张数 + 勾），
 * 就地改字会把卡片撑开抖动；统一弹个小框还能显示校验原因、把回车/Esc 说清楚。
 *
 * 校验放在弹框内（folderNameIssue）：
 *   宿主对非法名不报错，而是悄悄处理后落盘 —— 空名变「Untitled Entry」、`a/b` 变 `a_b`、
 *   同级重名变 `xxx-(1)`。这里先拦下来把原因写给用户，免得"看起来成功其实换了名字"。
 */
export function FolderRenameDialog({
  currentName,
  siblings,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  currentName: string
  /** 同级其它文件夹的名字（不含自己；重名校验用，Windows 不区分大小写） */
  siblings: string[]
  busy: boolean
  /** App 写库失败时的原因（宿主原文，弹框里红字显示，不关窗） */
  error: string
  onSubmit: (name: string) => void
  onCancel: () => void
}) {
  const [value, setValue] = useState(currentName)
  const [localErr, setLocalErr] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.focus()
    // 预填原名并全选：直接打字就替换，想微调就按方向键/End
    el.select()
  }, [])
  /* 保存时输入框会 disabled（丢焦点）→ 宿主失败后焦点掉到 body，Esc 与继续打字都不灵。
     所以失败原因一到就把焦点收回输入框（不重选，方便直接改）；弹框外层另有全局 Esc 兜底。 */
  useEffect(() => {
    if (busy || !error) return
    const el = inputRef.current
    if (el) el.focus()
  }, [busy, error])
  const msg = localErr || error
  const submit = () => {
    if (busy) return
    const nm = value.trim()
    const issue = folderNameIssue(nm, siblings)
    if (issue) {
      setLocalErr(issue)
      return
    }
    if (nm === currentName) {
      onCancel()
      return
    }
    setLocalErr('')
    onSubmit(nm)
  }
  return (
    <div className="diag-mask" onClick={() => (busy ? undefined : onCancel())}>
      <div
        className="diag dialog rename-dlg"
        role="dialog"
        aria-label="重命名文件夹"
        data-rename-dialog="1"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            if (!busy) onCancel()
          }
        }}
      >
        <div className="diag-head">
          <span>重命名文件夹</span>
          <span className="rename-old" title={currentName}>
            {currentName}
          </span>
        </div>
        <div className="rename-body">
          <input
            ref={inputRef}
            className="input rename-input"
            data-rename-input="1"
            value={value}
            disabled={busy}
            placeholder="新的文件夹名"
            onChange={(e) => {
              setValue(e.target.value)
              if (localErr) setLocalErr('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                submit()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                if (!busy) onCancel()
              }
              e.stopPropagation()
            }}
          />
          <div className="dlg-note">
            只改库里这个文件夹的名字 —— 它在硬盘上的文件夹会跟着改名，里面的图片内容和文件名都不动。
          </div>
          {msg && (
            <div className="dlg-note warn rename-err" data-rename-err="1">
              {msg}
            </div>
          )}
        </div>
        <div className="diag-foot rename-foot">
          <span className="rename-hint">
            <kbd>Enter</kbd> 确认 · <kbd>Esc</kbd> 取消
          </span>
          <span className="rename-actions">
            <button type="button" className="btn" onClick={onCancel} disabled={busy}>
              取消
            </button>
            <button type="button" className="btn-primary" data-rename-ok="1" onClick={submit} disabled={busy}>
              {busy ? '保存中…' : '重命名'}
            </button>
          </span>
        </div>
      </div>
    </div>
  )
}
