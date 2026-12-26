import React, { useState } from 'react'
import { CheckSquare, CircleDot, Plus, Trash2 } from 'lucide-react'
import type { TagGroup, TagPreset } from '../../types'

interface TagLibraryPageProps {
  groups: TagGroup[]
  presets: TagPreset[]
  onCreateGroup: (name: string) => Promise<TagGroup | null>
  onUpdateGroup: (gid: string, patch: Partial<TagGroup>) => Promise<void>
  onDeleteGroup: (gid: string) => Promise<void>
  onDeletePreset: (presetId: string) => Promise<void>
}

export const TagLibraryPage: React.FC<TagLibraryPageProps> = ({
  groups,
  presets,
  onCreateGroup,
  onUpdateGroup,
  onDeleteGroup,
  onDeletePreset,
}) => {
  const [newName, setNewName] = useState('')
  const [draftOpt, setDraftOpt] = useState<Record<string, { name: string; desc: string }>>({})

  return (
    <div className="flex-1 h-full overflow-y-auto p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between border-b ui-border pb-4">
          <div>
            <h1 className="text-xl font-semibold ui-text">标签方案库</h1>
            <p className="text-xs ui-text-muted mt-1">
              全局标签组词典与可复用预设模板（单项目微调不会污染其他项目）
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={async (e) => {
                if (e.key === 'Enter' && newName.trim()) {
                  await onCreateGroup(newName.trim())
                  setNewName('')
                }
              }}
              placeholder="新建标签组名称"
              className="h-8.5 w-44 px-3 rounded-lg ui-surface border text-xs ui-text outline-none"
            />
            <button
              onClick={async () => {
                if (!newName.trim()) return
                await onCreateGroup(newName.trim())
                setNewName('')
              }}
              className="h-8.5 px-3 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              新建
            </button>
          </div>
        </div>

        {/* 预设方案 */}
        {presets.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-sm font-semibold ui-text">预设方案模板</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {presets.map((pr) => (
                <div key={pr.id} className="p-4 rounded-xl ui-panel border flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold ui-text">{pr.name}</div>
                    <div className="text-xs ui-text-muted mt-1">{pr.desc || `${pr.steps.length} 个步骤`}</div>
                  </div>
                  <button
                    onClick={() => void onDeletePreset(pr.id)}
                    className="p-1 ui-text-muted hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 全局标签组词典 */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold ui-text">全局标签组词典 ({groups.length})</h2>
          <div className="space-y-3">
            {groups.map((g) => {
              const draft = draftOpt[g.id] || { name: '', desc: '' }
              const isSingle = g.selection_mode === 'single'
              return (
                <div key={g.id} className="p-4 rounded-2xl ui-panel border space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        value={g.name}
                        onChange={(e) => void onUpdateGroup(g.id, { name: e.target.value })}
                        className="h-8 px-2 rounded-md ui-surface border text-sm font-semibold ui-text outline-none w-40"
                      />
                      <button
                        onClick={() =>
                          void onUpdateGroup(g.id, {
                            selection_mode: isSingle ? 'multi' : 'single',
                          })
                        }
                        className={`px-2 py-0.5 rounded-full text-xs border flex items-center gap-1 cursor-pointer ${
                          isSingle
                            ? 'bg-indigo-500/12 border-indigo-500/35 text-indigo-700 dark:text-indigo-200'
                            : 'bg-amber-500/12 border-amber-500/35 text-amber-800 dark:text-amber-200'
                        }`}
                      >
                        {isSingle ? <CircleDot className="w-3 h-3" /> : <CheckSquare className="w-3 h-3" />}
                        {isSingle ? '单选互斥' : '多选叠加'}
                      </button>
                    </div>
                    <button
                      onClick={() => {
                        if (window.confirm(`确定删除全局标签组「${g.name}」吗？`)) {
                          void onDeleteGroup(g.id)
                        }
                      }}
                      className="p-1.5 rounded-md ui-text-muted hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {g.items.map((it) => (
                      <span
                        key={it.id}
                        title={it.desc}
                        className="px-2.5 py-1 rounded-full ui-surface border text-xs ui-text flex items-center gap-1"
                      >
                        <span>{it.name}</span>
                        <button
                          onClick={() =>
                            void onUpdateGroup(g.id, {
                              items: g.items.filter((x) => x.id !== it.id),
                            })
                          }
                          className="ui-text-muted hover:text-red-500 cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      value={draft.name}
                      onChange={(e) =>
                        setDraftOpt((p) => ({ ...p, [g.id]: { ...draft, name: e.target.value } }))
                      }
                      placeholder="新选项名"
                      className="w-32 h-8 px-2.5 rounded-lg ui-surface border text-xs ui-text outline-none"
                    />
                    <input
                      value={draft.desc}
                      onChange={(e) =>
                        setDraftOpt((p) => ({ ...p, [g.id]: { ...draft, desc: e.target.value } }))
                      }
                      placeholder="含义说明 desc"
                      className="flex-1 h-8 px-2.5 rounded-lg ui-surface border text-xs ui-text outline-none"
                    />
                    <button
                      onClick={() => {
                        if (!draft.name.trim()) return
                        void onUpdateGroup(g.id, {
                          items: [
                            ...g.items,
                            {
                              id: `t_${Date.now().toString(36)}`,
                              name: draft.name.trim(),
                              desc: draft.desc.trim(),
                            },
                          ],
                        })
                        setDraftOpt((p) => ({ ...p, [g.id]: { name: '', desc: '' } }))
                      }}
                      className="h-8 px-3 rounded-lg ui-elevated hover:bg-[var(--bg-hover)] border text-xs ui-text cursor-pointer"
                    >
                      + 添加
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>
    </div>
  )
}
