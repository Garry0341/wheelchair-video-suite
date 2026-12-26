import React, { useMemo, useState } from 'react'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  BookmarkPlus,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  CircleDot,
  FolderPlus,
  GripVertical,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import type {
  ClipItem,
  ProjectItem,
  ProjectTagStep,
  TagGroup,
  TagPreset,
} from '../../types'

interface ProjectConfigPageProps {
  mode: 'create' | 'edit'
  project: ProjectItem | null
  allGroups: TagGroup[]
  presets: TagPreset[]
  clips: ClipItem[]
  onCreateProject: (name: string, brief: string, steps: ProjectTagStep[]) => Promise<void>
  onUpdateProject: (pid: string, patch: Partial<Pick<ProjectItem, 'name' | 'brief' | 'tag_steps'>>) => Promise<void>
  onDeleteProject: (pid: string) => Promise<void>
  onSavePreset: (name: string, steps: ProjectTagStep[]) => Promise<void>
  onCreateGroup: (name: string) => Promise<TagGroup | null>
  onUpdateGroup: (gid: string, patch: Partial<TagGroup>) => Promise<void>
  onStartImportFolder: (pid: string) => void
  onTrashAllProjectWaste: (pid: string) => void
}

interface SortableStepCardProps {
  step: ProjectTagStep
  group: TagGroup
  expanded: boolean
  onToggleExpand: () => void
  onToggleMode: () => void
  onToggleInherit: () => void
  onRemove: () => void
  onUpdateGroup: (patch: Partial<TagGroup>) => void
}

const SortableStepCard: React.FC<SortableStepCardProps> = ({
  step,
  group,
  expanded,
  onToggleExpand,
  onToggleMode,
  onToggleInherit,
  onRemove,
  onUpdateGroup,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: group.id })
  const [newOptName, setNewOptName] = useState('')
  const [newOptDesc, setNewOptDesc] = useState('')

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 30 : undefined,
  }

  const isSingle = group.selection_mode === 'single'

  const addOption = () => {
    const nm = newOptName.trim()
    if (!nm) return
    const nextItems = [
      ...group.items,
      { id: `t_${Date.now().toString(36)}`, name: nm, desc: newOptDesc.trim() },
    ]
    onUpdateGroup({ items: nextItems })
    setNewOptName('')
    setNewOptDesc('')
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`rounded-xl ui-surface border transition ${
        isDragging ? 'shadow-xl ring-2 ring-[var(--accent-primary)]/40' : ''
      }`}
    >
      <div className="px-3 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            {...attributes}
            {...listeners}
            className="cursor-grab ui-text-muted hover:ui-text shrink-0"
            title="按住拖动调整步骤顺序"
          >
            <GripVertical className="w-4 h-4" />
          </button>
          <span className="text-sm font-medium ui-text truncate">{group.name}</span>
          <span className="text-xs font-mono ui-text-muted shrink-0">
            {group.items.length}项
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={onToggleMode}
            className={`px-2 py-0.5 rounded-full text-[11px] font-medium border flex items-center gap-1 cursor-pointer ${
              isSingle
                ? 'bg-indigo-500/12 border-indigo-500/35 text-indigo-700 dark:text-indigo-200'
                : 'bg-amber-500/12 border-amber-500/35 text-amber-800 dark:text-amber-200'
            }`}
          >
            {isSingle ? <CircleDot className="w-3 h-3" /> : <CheckSquare className="w-3 h-3" />}
            {isSingle ? '单选' : '多选'}
          </button>

          <button
            onClick={onToggleInherit}
            className={`px-2 py-0.5 rounded-full text-[11px] border cursor-pointer ${
              step.inherit
                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                : 'ui-elevated ui-text-muted'
            }`}
          >
            继承 {step.inherit ? '开' : '关'}
          </button>

          <button
            onClick={onToggleExpand}
            className="h-7 px-2 rounded-md ui-elevated hover:bg-[var(--bg-hover)] text-xs ui-text-sec flex items-center gap-1 cursor-pointer"
          >
            编辑选项
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={onRemove}
            className="p-1 rounded-md ui-text-muted hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
            title="从本项目流程移除（不删除全局词典）"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {expanded && (
        <div className="px-4 pb-3 pt-2 border-t ui-border space-y-2 ui-elevated rounded-b-xl">
          <input
            value={group.desc}
            onChange={(e) => onUpdateGroup({ desc: e.target.value })}
            placeholder="本组维度说明（给 AI 与悬停提示阅读）"
            className="w-full h-8 px-2.5 rounded-lg ui-surface border text-xs ui-text outline-none"
          />

          <div className="space-y-1.5">
            {group.items.map((it, idx) => (
              <div key={it.id} className="flex items-center gap-2">
                <input
                  value={it.name}
                  onChange={(e) => {
                    const next = group.items.map((x, i) =>
                      i === idx ? { ...x, name: e.target.value } : x
                    )
                    onUpdateGroup({ items: next })
                  }}
                  className="w-32 h-7 px-2 rounded-md ui-surface border text-xs ui-text outline-none"
                />
                <input
                  value={it.desc}
                  onChange={(e) => {
                    const next = group.items.map((x, i) =>
                      i === idx ? { ...x, desc: e.target.value } : x
                    )
                    onUpdateGroup({ items: next })
                  }}
                  placeholder="含义说明 desc"
                  className="flex-1 h-7 px-2 rounded-md ui-surface border text-xs ui-text-sec outline-none"
                />
                <button
                  onClick={() =>
                    onUpdateGroup({ items: group.items.filter((_, i) => i !== idx) })
                  }
                  className="p-1 ui-text-muted hover:text-red-500 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              value={newOptName}
              onChange={(e) => setNewOptName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addOption()}
              placeholder="新增选项名"
              className="w-32 h-7 px-2 rounded-md ui-surface border text-xs ui-text outline-none"
            />
            <input
              value={newOptDesc}
              onChange={(e) => setNewOptDesc(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addOption()}
              placeholder="选项说明 desc"
              className="flex-1 h-7 px-2 rounded-md ui-surface border text-xs ui-text outline-none"
            />
            <button
              onClick={addOption}
              className="h-7 px-3 rounded-md bg-[var(--accent-primary)] text-white text-xs font-medium cursor-pointer"
            >
              添加
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export const ProjectConfigPage: React.FC<ProjectConfigPageProps> = ({
  mode,
  project,
  allGroups,
  presets,
  clips,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onSavePreset,
  onCreateGroup,
  onUpdateGroup,
  onStartImportFolder,
  onTrashAllProjectWaste,
}) => {
  const [name, setName] = useState(mode === 'create' ? '' : project?.name || '')
  const [brief, setBrief] = useState(mode === 'create' ? '' : project?.brief || '')
  const [steps, setSteps] = useState<ProjectTagStep[]>(
    mode === 'create'
      ? presets[0]?.steps.map((s) => ({ ...s })) || []
      : project?.tag_steps.map((s) => ({ ...s })) || []
  )
  const [expandedGid, setExpandedGid] = useState<string | null>(null)
  const [newGroupName, setNewGroupName] = useState('')
  const [presetNameDraft, setPresetNameDraft] = useState('')
  const [savingPreset, setSavingPreset] = useState(false)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  )

  const groupMap = useMemo(() => {
    const m = new Map<string, TagGroup>()
    for (const g of allGroups) m.set(g.id, g)
    return m
  }, [allGroups])

  const enabledSet = useMemo(() => new Set(steps.map((s) => s.group_id)), [steps])

  const wasteCount = useMemo(() => {
    if (!project) return 0
    return clips.filter(
      (c) => c.project_ids.includes(project.id) && c.tier === 'trash'
    ).length
  }, [clips, project])

  const toggleGroupInPool = (g: TagGroup) => {
    if (enabledSet.has(g.id)) {
      const next = steps.filter((s) => s.group_id !== g.id)
      setSteps(next)
      if (mode === 'edit' && project) void onUpdateProject(project.id, { tag_steps: next })
    } else {
      const next = [...steps, { group_id: g.id, inherit: g.default_inherit }]
      setSteps(next)
      if (mode === 'edit' && project) void onUpdateProject(project.id, { tag_steps: next })
    }
  }

  const syncSteps = (next: ProjectTagStep[]) => {
    setSteps(next)
    if (mode === 'edit' && project) void onUpdateProject(project.id, { tag_steps: next })
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const oldIdx = steps.findIndex((s) => s.group_id === String(active.id))
    const newIdx = steps.findIndex((s) => s.group_id === String(over.id))
    if (oldIdx === -1 || newIdx === -1) return
    syncSteps(arrayMove(steps, oldIdx, newIdx))
  }

  return (
    <div className="flex-1 h-full overflow-y-auto ui-app p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-start justify-between gap-4 border-b ui-border pb-4">
          <div>
            <h1 className="text-xl font-semibold ui-text">
              {mode === 'create' ? '新建项目' : `项目配置 · ${project?.name}`}
            </h1>
            <p className="text-xs ui-text-muted mt-1">
              {mode === 'create'
                ? '设置项目背景与专属标签流程，立项后即可导入或引用素材'
                : `创建时间：${project?.created_at ? new Date(project.created_at).toLocaleString('zh-CN') : '—'}`}
            </p>
          </div>

          {mode === 'edit' && project && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => onStartImportFolder(project.id)}
                className="h-8.5 px-3 rounded-lg ui-elevated hover:bg-[var(--bg-hover)] border text-xs ui-text flex items-center gap-1.5 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 text-indigo-500" />
                添加目录
              </button>
              {wasteCount > 0 && (
                <button
                  onClick={() => onTrashAllProjectWaste(project.id)}
                  className="h-8.5 px-3 rounded-lg bg-red-500/10 hover:bg-red-500/18 border border-red-500/30 text-xs text-red-600 dark:text-red-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  将本项目废片 ({wasteCount}) 移入待删原片
                </button>
              )}
            </div>
          )}
        </div>

        {/* 基本信息 */}
        <div className="grid grid-cols-1 gap-4 p-5 rounded-2xl ui-panel border">
          <label className="space-y-1.5">
            <span className="text-xs font-medium ui-text-sec">项目名称</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => {
                if (mode === 'edit' && project && name.trim() && name.trim() !== project.name) {
                  void onUpdateProject(project.id, { name: name.trim() })
                }
              }}
              placeholder="例如：2026国际科创营宣传片"
              className="w-full h-9 px-3 rounded-lg ui-surface border text-sm ui-text outline-none focus:border-[var(--accent-primary)]"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-medium ui-text-sec">
              项目 Brief（将注入 INDEX.md 供 AI 理解导演意图与风格基调）
            </span>
            <textarea
              rows={3}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              onBlur={() => {
                if (mode === 'edit' && project && brief !== project.brief) {
                  void onUpdateProject(project.id, { brief })
                }
              }}
              placeholder="例如：面向中学生家长的 2 分钟宣传片，节奏轻快有温度，强调真实动手调试与高光笑声…"
              className="w-full px-3 py-2 rounded-lg ui-surface border text-xs ui-text leading-relaxed outline-none focus:border-[var(--accent-primary)] resize-none"
            />
          </label>
        </div>

        {/* 上方：本项目启用的标签流程（镜像复选 + 拖拽排序） */}
        <section className="space-y-3 p-5 rounded-2xl ui-panel border">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="text-sm font-semibold ui-text">本项目启用的标签流程</h2>
              <p className="text-xs ui-text-muted">拖动手柄调整打标先后顺序；下方词典点击即点亮加入/移出</p>
            </div>

            <div className="flex items-center gap-2">
              <select
                defaultValue=""
                onChange={(e) => {
                  const pr = presets.find((x) => x.id === e.target.value)
                  if (pr) syncSteps(pr.steps.map((s) => ({ ...s })))
                  e.target.value = ''
                }}
                className="h-8 px-2.5 rounded-lg ui-surface border text-xs ui-text outline-none cursor-pointer"
              >
                <option value="">套用预设方案 ▾</option>
                {presets.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.name}（{pr.steps.length}步）
                  </option>
                ))}
              </select>

              {savingPreset ? (
                <div className="flex items-center gap-1">
                  <input
                    autoFocus
                    value={presetNameDraft}
                    onChange={(e) => setPresetNameDraft(e.target.value)}
                    placeholder="新预设名"
                    className="h-8 w-32 px-2 rounded-lg ui-surface border text-xs ui-text outline-none"
                  />
                  <button
                    onClick={async () => {
                      if (presetNameDraft.trim()) {
                        await onSavePreset(presetNameDraft.trim(), steps)
                      }
                      setPresetNameDraft('')
                      setSavingPreset(false)
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[var(--accent-primary)] text-white text-xs cursor-pointer"
                  >
                    保存
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setSavingPreset(true)}
                  className="h-8 px-2.5 rounded-lg ui-surface hover:bg-[var(--bg-hover)] border text-xs ui-text-sec flex items-center gap-1 cursor-pointer"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  存为预设
                </button>
              )}
            </div>
          </div>

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={steps.map((s) => s.group_id)}
              strategy={verticalListSortingStrategy}
            >
              <div className="space-y-2">
                {steps.length === 0 ? (
                  <div className="p-6 rounded-xl border border-dashed ui-border text-center text-xs ui-text-muted">
                    尚未启用任何标签组，请在下方「全局标签组词典池」点击点亮
                  </div>
                ) : (
                  steps.map((step) => {
                    const g = groupMap.get(step.group_id)
                    if (!g) return null
                    return (
                      <SortableStepCard
                        key={g.id}
                        step={step}
                        group={g}
                        expanded={expandedGid === g.id}
                        onToggleExpand={() =>
                          setExpandedGid((prev) => (prev === g.id ? null : g.id))
                        }
                        onToggleMode={() =>
                          void onUpdateGroup(g.id, {
                            selection_mode: g.selection_mode === 'single' ? 'multi' : 'single',
                          })
                        }
                        onToggleInherit={() =>
                          syncSteps(
                            steps.map((s) =>
                              s.group_id === g.id ? { ...s, inherit: !s.inherit } : s
                            )
                          )
                        }
                        onRemove={() =>
                          syncSteps(steps.filter((s) => s.group_id !== g.id))
                        }
                        onUpdateGroup={(patch) => void onUpdateGroup(g.id, patch)}
                      />
                    )
                  })
                )}
              </div>
            </SortableContext>
          </DndContext>
        </section>

        {/* 下方：固定全局标签组词典池（镜像点亮，原位绝不移动） */}
        <section className="space-y-3 p-5 rounded-2xl ui-panel border">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold ui-text">全局标签组词典池</h2>
            <span className="text-xs ui-text-muted">点击点亮/取消启用，位置固定不动</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {allGroups.map((g) => {
              const active = enabledSet.has(g.id)
              return (
                <button
                  key={g.id}
                  onClick={() => toggleGroupInPool(g)}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary)] ui-text'
                      : 'ui-surface ui-text-sec hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{g.name}</span>
                    {active && <Check className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />}
                  </div>
                  <div className="text-[11px] ui-text-muted mt-1 line-clamp-1">
                    {g.items.length} 项 · {g.selection_mode === 'single' ? '单选' : '多选'}
                  </div>
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={async (e) => {
                if (e.key === 'Enter' && newGroupName.trim()) {
                  const created = await onCreateGroup(newGroupName.trim())
                  if (created) {
                    syncSteps([...steps, { group_id: created.id, inherit: true }])
                    setExpandedGid(created.id)
                  }
                  setNewGroupName('')
                }
              }}
              placeholder="输入名称新建标签组并自动点亮加入本项目"
              className="flex-1 h-9 px-3 rounded-lg ui-surface border text-xs ui-text outline-none"
            />
            <button
              onClick={async () => {
                if (!newGroupName.trim()) return
                const created = await onCreateGroup(newGroupName.trim())
                if (created) {
                  syncSteps([...steps, { group_id: created.id, inherit: true }])
                  setExpandedGid(created.id)
                }
                setNewGroupName('')
              }}
              className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              新建标签组
            </button>
          </div>
        </section>

        {/* 底部操作栏 */}
        <div className="flex items-center justify-between pt-2">
          {mode === 'edit' && project ? (
            <button
              onClick={() => {
                if (window.confirm(`确定删除项目「${project.name}」吗？（不会删除任何视频文件）`)) {
                  void onDeleteProject(project.id)
                }
              }}
              className="h-9 px-3 rounded-lg text-xs text-red-600 hover:bg-red-500/10 cursor-pointer"
            >
              删除本项目
            </button>
          ) : (
            <div />
          )}

          {mode === 'create' && (
            <button
              disabled={!name.trim()}
              onClick={() => void onCreateProject(name.trim(), brief, steps)}
              className="h-9 px-5 rounded-lg bg-[var(--accent-primary)] hover:opacity-90 text-white text-sm font-medium cursor-pointer disabled:opacity-45"
            >
              创建项目并开始
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
