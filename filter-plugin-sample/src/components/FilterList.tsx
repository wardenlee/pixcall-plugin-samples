/*
 * 标签筛选列表（2026-10-23 适配批量标签输入；2026-12-03 v0.7.7 加「最近使用」与排序方案）
 *
 * 组间恒「且」；组内三模式：任意 / 全部 / 排除。
 * 标签列表的「过滤」现在支持多个 token（空格/逗号等分隔，OR 匹配名称或拼音）。
 *
 * v0.7.7（v0.7.6 第 2 条）：
 *   · 标签显示区**第 1 行**固定是「最近使用」—— 注意是排在标签显示区里面，
 *     不是钉在面板顶上（用户明确纠正过：不要在面板顶加一条常驻栏）。
 *   · 组的先后、组内标签的先后都跟着当前排序方案走（sortBuckets / sortBucketTags）。
 *     排序在 token 过滤**之后**做：手动顺序里"先 A 后 B"，过滤掉 B 之后 A 仍在前。
 */

import { MATCH_MODE_LABEL, type GroupBucket, type GroupFilter, type MatchMode } from '../lib/filterCore'
import { sortBucketTags, sortBuckets, type TagSortPreset } from '../lib/tagSort'
import type { RecentTagHit } from '../lib/recentTags'

export function FilterList({
  groups,
  filters,
  collapsed,
  tagTokens,
  onlyActive,
  sort,
  counts,
  recent,
  onToggleTag,
  onSetMode,
  onToggleCollapse,
}: {
  groups: GroupBucket[]
  filters: Record<string, GroupFilter>
  collapsed: Record<string, boolean>
  tagTokens: string[]
  onlyActive: boolean
  /** 当前生效的排序方案（筛选页与打标签面板共用） */
  sort: TagSortPreset
  /** 每个标签被多少张图用过 —— 按「数量」排序时才需要；没扫描过就是空表 */
  counts?: Map<string, number>
  /** 最近使用过的标签（已按组反查好，直接能点） */
  recent: RecentTagHit[]
  onToggleTag: (groupId: string, tagId: string) => void
  onSetMode: (groupId: string, mode: MatchMode) => void
  onToggleCollapse: (groupId: string) => void
}) {
  const tokens = tagTokens.map((t) => t.trim().toLowerCase()).filter(Boolean)
  const visible = onlyActive ? groups.filter((g) => (filters[g.id]?.tagIds.length ?? 0) > 0) : groups
  const ordered = sortBuckets(visible, sort)

  /*
   * v0.7.15：这一行是**唯一**的标签快捷行（用户：第 2 行的条件胶囊与第 3 行的「最近使用」是重复的两份，
   * 合并到第 3 行；选中的用紫底白字）。
   *
   * 所以它要一次说清两件事：
   *   ① 最近点过哪些 —— 按"最近在前"排，最多 12 个；
   *   ② 当前哪些正在生效 —— 紫底白字（`.tag.on`），点一下就取消；没生效的点一下就加入。
   *
   * 「已选但不在最近 12 个里」必须补在后面：胶囊撤掉之后，这里要是也看不见，
   * 那些条件就成了"取消了也没入口"的幽灵（选 20 个标签时一定遇到）。
   */
  const recentIds = new Set(recent.map((r) => r.tag.id))
  const extraSelected: RecentTagHit[] = []
  for (const g of groups) {
    const f = filters[g.id]
    if (!f) continue
    for (const id of f.tagIds) {
      if (recentIds.has(id)) continue
      const t = g.tags.find((x) => x.id === id)
      if (t) extraSelected.push({ tag: t, groupId: g.id })
    }
  }
  const quickRow: RecentTagHit[] = [...recent, ...extraSelected]
  const tagGroupLabel = new Map(groups.map((g) => [g.id, g.label || g.rawName]))

  if (groups.length === 0) {
    return (
      <div className="hint" style={{ padding: 12 }}>
        没有可用的标签组
      </div>
    )
  }

  return (
    <div className="list">
      {/* 最近使用：标签显示区第 1 行，也是**唯一**的标签快捷行（见 quickRow 的注释） */}
      {quickRow.length > 0 && (
        <div className="recent-row">
          <span className="recent-label" title="最近点过 / 正在生效的标签；紫底白字＝正在生效，点一下取消">
            最近使用
          </span>
          <div className="tags">
            {quickRow.map(({ tag, groupId }) => {
              const on = filters[groupId]?.tagIds.includes(tag.id) ?? false
              return (
                <button
                  type="button"
                  key={`r-${tag.id}`}
                  className={`tag${on ? ' on' : ''}`}
                  data-quick-tag={tag.name}
                  data-quick-on={on ? '1' : '0'}
                  onClick={() => onToggleTag(groupId, tag.id)}
                  title={`${tagGroupLabel.get(groupId) ?? ''}：${tag.name}${on ? '（正在生效，点一下取消）' : '（点一下加入筛选）'}`}
                >
                  {tag.name}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {ordered.length === 0 && (
        <div className="hint" style={{ padding: 12 }}>
          没有符合条件的标签组（取消「只看已启用」试试）
        </div>
      )}

      {ordered.map((g) => {
        const f = filters[g.id]
        const selected = f?.tagIds.length ?? 0
        const tags = sortBucketTags(
          g.tags.filter((t) => {
            if (tokens.length === 0) return true
            const name = t.name.toLowerCase()
            const pinyin = (t.pinyin ?? '').toLowerCase()
            return tokens.some((tok) => name.includes(tok) || pinyin.includes(tok))
          }),
          g.id,
          sort,
          counts,
        )
        const unmapped = g.id === '__unmapped__'
        return (
          <div key={g.id} className="group">
            <div className="group-head">
              <button
                type="button"
                className="fold"
                onClick={() => onToggleCollapse(g.id)}
                title={collapsed[g.id] ? '展开' : '收起'}
                aria-expanded={!collapsed[g.id]}
              >
                {collapsed[g.id] ? '▸' : '▾'}
              </button>
              <span className="group-name">{g.rawName}</span>
              {selected > 0 && <span className="badge">{selected}</span>}
              {unmapped && (
                <span className="hint" title="宿主没给出这些标签的组归属（组 id 对不上）；仍可按标签 id 参与筛选">
                  无组归属
                </span>
              )}
              <div className="modes">
                {(['any', 'all', 'exclude'] as MatchMode[]).map((m) => (
                  <button
                    type="button"
                    key={m}
                    className={`mode-btn${f?.mode === m ? ' on' : ''}`}
                    onClick={() => onSetMode(g.id, m)}
                    disabled={Boolean(g.cardinality?.single) && m !== 'any' && selected > 1}
                    title={
                      g.cardinality?.single && selected > 1
                        ? '这个组每图只能有一个标签，先减少选择再切换模式'
                        : undefined
                    }
                  >
                    {MATCH_MODE_LABEL[m]}
                  </button>
                ))}
              </div>
            </div>
            {!collapsed[g.id] && (
              <div className="tags">
                {tags.length === 0 && <span className="hint">没有匹配的标签</span>}
                {tags.map((t) => {
                  const on = f?.tagIds.includes(t.id) ?? false
                  return (
                    <button
                      type="button"
                      key={t.id}
                      className={`tag${on ? ' on' : ''}`}
                      onClick={() => onToggleTag(g.id, t.id)}
                      title={t.name}
                    >
                      {t.name}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
