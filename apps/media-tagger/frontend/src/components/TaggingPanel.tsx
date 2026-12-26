import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  Check,
  CheckCircle2,
  CheckSquare,
  Circle,
  CircleCheck,
  CircleDot,
  Eraser,
  Plus,
  Settings2,
  Sparkles,
  Square,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react'
import type {
  AppSettings,
  ClipItem,
  ProjectItem,
  ProjectTagStep,
  TagGroup,
  TagGroupItem,
  ClipTier,
} from '../types'
import { formatBindingInline, ITEM_INDEX_TO_NUMPAD_LABEL } from '../utils/keybindings'

interface TaggingPanelProps {
  clip: ClipItem | null
  project: ProjectItem | null
  allGroups: TagGroup[]
  settings: AppSettings
  width: number
  activeStepIndex: number
  previewTagsForStep: string[] | null // 当前步的逐层延迟继承待确认预览
  flowCompleted: boolean
  tagInputRef: React.RefObject<HTMLInputElement | null>
  noteTextareaRef: React.RefObject<HTMLTextAreaElement | null>
  saveStatus: 'idle' | 'saving' | 'saved'
  onChangeStepIndex: (index: number) => void
  onFlowNextStep: () => void
  onFlowSkipStep: () => void
  onClearAllGroupTags: () => void
  onSetTier: (tier: ClipTier) => void
  onSelectGroupTag: (group: TagGroup, tagName: string) => void
  onAddFreeTag: (tag: string) => void
  onRemoveFreeTag: (tag: string) => void
  onRemoveGroupTag: (groupId: string, tagName: string) => void
  onAddItemToGroup: (groupId: string, name: string, desc?: string) => Promise<void>
  onToggleGroupSelectionMode: (groupId: string) => void
  onRenameGroup: (groupId: string, newName: string) => void
  onReorderProjectSteps: (nextSteps: ProjectTagStep[]) => void
  onOpenTagLibrary: () => void
  onChangeNote: (note: string) => void
  onNoteEnterNextClip: () => void
}

interface SortableStepNodeProps {
  group: TagGroup
  index: number
  isActive: boolean
  status: 'todo' | 'done' | 'skipped'
  onClick: () => void
  onHoverEnter: (e: React.MouseEvent<HTMLButtonElement>, group: TagGroup, status: 'todo' | 'done' | 'skipped') => void
  onHoverLeave: () => void
}

const SortableStepNode: React.FC<SortableStepNodeProps> = ({
  group,
  index,
  isActive,
  status,
  onClick,
  onHoverEnter,
  onHoverLeave,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
  } = useSortable({ id: `step:${group.id}` })

  const isSingle = group.selection_mode === 'single'

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition: isDragging
      ? transition
      : 'max-width 200ms ease-out, padding 200ms ease-out, background-color 180ms ease-out, border-color 180ms ease-out',
    opacity: isDragging ? 0.35 : 1,
    zIndex: isDragging ? 40 : undefined,
  }

  let cls = ''
  let body: React.ReactNode
  if (isActive) {
    cls = isSingle
      ? 'bg-indigo-500/14 border-indigo-500 text-indigo-700 dark:text-indigo-100 px-3 max-w-[200px] shadow-xs'
      : 'bg-amber-500/16 border-amber-500 text-amber-800 dark:text-amber-100 px-3 max-w-[200px] shadow-xs'
    body = (
      <span className="flex items-center gap-1 whitespace-nowrap overflow-hidden">
        <span className="font-mono text-[11px] font-bold opacity-80">{index + 1} ·</span>
        <span className="truncate font-semibold">{group.name}</span>
      </span>
    )
  } else if (status === 'done') {
    cls =
      'w-[30px] max-w-[30px] px-0 bg-emerald-500/12 border-emerald-500/60 text-emerald-700 dark:text-emerald-300 justify-center'
    body = (
      <>
        <span className="font-mono text-xs font-semibold">{index + 1}</span>
        <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-emerald-500 text-white flex items-center justify-center ring-1 ring-[var(--bg-panel)]">
          <Check className="w-2.5 h-2.5 stroke-[3]" />
        </span>
      </>
    )
  } else if (status === 'skipped') {
    cls =
      'w-[30px] max-w-[30px] px-0 ui-elevated border-dashed border-[var(--border-strong)] ui-text-muted justify-center'
    body = <span className="font-mono text-xs">—</span>
  } else {
    cls =
      'w-[30px] max-w-[30px] px-0 ui-surface border-[var(--border-strong)] ui-text-muted hover:ui-text justify-center'
    body = <span className="font-mono text-xs">{index + 1}</span>
  }

  return (
    <button
      ref={setNodeRef}
      style={style}
      data-step-id={group.id}
      {...attributes}
      {...listeners}
      onClick={onClick}
      onMouseEnter={(e) => onHoverEnter(e, group, status)}
      onMouseLeave={onHoverLeave}
      className={`relative h-8 rounded-lg border text-xs flex items-center shrink-0 cursor-pointer select-none ${cls} ${
        isOver && !isDragging
          ? 'after:content-[""] after:absolute after:-left-[5px] after:top-0.5 after:bottom-0.5 after:w-[2.5px] after:rounded-full after:bg-indigo-500'
          : ''
      }`}
    >
      {body}
    </button>
  )
}

export const TaggingPanel: React.FC<TaggingPanelProps> = ({
  clip,
  project,
  allGroups,
  settings,
  width,
  activeStepIndex,
  previewTagsForStep,
  flowCompleted,
  tagInputRef,
  noteTextareaRef,
  saveStatus,
  onChangeStepIndex,
  onFlowNextStep,
  onFlowSkipStep,
  onClearAllGroupTags,
  onSetTier,
  onSelectGroupTag,
  onAddFreeTag,
  onRemoveFreeTag,
  onRemoveGroupTag,
  onAddItemToGroup,
  onToggleGroupSelectionMode,
  onRenameGroup,
  onReorderProjectSteps,
  onOpenTagLibrary,
  onChangeNote,
  onNoteEnterNextClip,
}) => {
  const [freeDraft, setFreeDraft] = useState('')
  const [noteDraft, setNoteDraft] = useState(clip?.note || '')
  const [noteFocused, setNoteFocused] = useState(false)
  const isNoteComposingRef = useRef(false)
  const [inlineNewOpen, setInlineNewOpen] = useState(false)
  const [inlineNewDraft, setInlineNewDraft] = useState('')
  const [inlineNewDesc, setInlineNewDesc] = useState('')
  const [renamingGroup, setRenamingGroup] = useState<{ id: string; value: string } | null>(null)
  const [draggingStepId, setDraggingStepId] = useState<string | null>(null)

  // 200ms 延迟 Tooltip（悬停大按钮显示 desc，悬停步骤方块显示 组名+说明+已选值）
  const [tooltip, setTooltip] = useState<{
    x: number
    y: number
    title: string
    body: string
  } | null>(null)
  const tipTimerRef = useRef<number | null>(null)
  const railRef = useRef<HTMLDivElement | null>(null)

  const scheduleTooltip = (
    e: React.MouseEvent<HTMLElement>,
    title: string,
    body: string,
    delayMs = 450
  ) => {
    if (tipTimerRef.current !== null) window.clearTimeout(tipTimerRef.current)
    const rect = e.currentTarget.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    const y = rect.top - 8
    tipTimerRef.current = window.setTimeout(() => {
      setTooltip({ x, y, title, body })
    }, delayMs)
  }

  const clearTooltip = () => {
    if (tipTimerRef.current !== null) {
      window.clearTimeout(tipTimerRef.current)
      tipTimerRef.current = null
    }
    setTooltip(null)
  }

  // 切换素材时才同步备注草稿，避免保存回写打断当前中文输入法合成
  useEffect(() => {
    setNoteDraft(clip?.note || '')
    isNoteComposingRef.current = false
  }, [clip?.id])

  // 切换步骤、切换素材、切换项目时立即收起悬停提示，避免残留挡住界面
  useEffect(() => {
    clearTooltip()
  }, [activeStepIndex, clip?.id, project?.id])

  // 按任意键或点击页面其他处、窗口失焦时立即收起悬停提示，减少操作干扰
  useEffect(() => {
    const dismiss = () => clearTooltip()
    window.addEventListener('keydown', dismiss)
    window.addEventListener('blur', dismiss)
    return () => {
      window.removeEventListener('keydown', dismiss)
      window.removeEventListener('blur', dismiss)
      clearTooltip()
    }
  }, [])

  const groupMap = useMemo(() => {
    const m = new Map<string, TagGroup>()
    for (const g of allGroups) m.set(g.id, g)
    return m
  }, [allGroups])

  const projectSteps = project?.tag_steps || []
  const stepGroups = useMemo(
    () =>
      projectSteps
        .map((s) => ({ step: s, group: groupMap.get(s.group_id) }))
        .filter((x): x is { step: ProjectTagStep; group: TagGroup } => Boolean(x.group)),
    [projectSteps, groupMap]
  )

  const safeIdx = Math.max(0, Math.min(activeStepIndex, Math.max(0, stepGroups.length - 1)))
  const currentEntry = stepGroups[safeIdx] || null
  const currentGroup = currentEntry?.group || null
  const isLastStep = safeIdx >= stepGroups.length - 1
  const isSingle = currentGroup?.selection_mode === 'single'

  // 当前步的生效选中项：若正在展示逐层延迟继承预览，则优先用预览态渲染
  const currentGroupSavedVals = currentGroup
    ? clip?.group_tags?.[currentGroup.id] || []
    : []
  const currentDisplayedVals =
    previewTagsForStep !== null ? previewTagsForStep : currentGroupSavedVals
  const currentDisplayedSet = new Set(currentDisplayedVals)

  useEffect(() => {
    if (!currentGroup || !railRef.current) return
    const btn = railRef.current.querySelector(
      `[data-step-id="${currentGroup.id}"]`
    ) as HTMLElement | null
    if (btn) btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
  }, [currentGroup?.id])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  )

  const handleStepDragStart = (event: DragStartEvent) => {
    setDraggingStepId(String(event.active.id).replace(/^step:/, ''))
    clearTooltip()
  }

  const handleStepDragEnd = (event: DragEndEvent) => {
    setDraggingStepId(null)
    const { active, over } = event
    if (!over || active.id === over.id) return
    const aid = String(active.id).replace(/^step:/, '')
    const oid = String(over.id).replace(/^step:/, '')
    const oldIdx = projectSteps.findIndex((s) => s.group_id === aid)
    const newIdx = projectSteps.findIndex((s) => s.group_id === oid)
    if (oldIdx === -1 || newIdx === -1) return
    const reordered = arrayMove(projectSteps, oldIdx, newIdx)
    onReorderProjectSteps(reordered)
    if (currentGroup) {
      const nextActive = reordered.findIndex((s) => s.group_id === currentGroup.id)
      if (nextActive >= 0) onChangeStepIndex(nextActive)
    }
  }

  const draggingGroup = draggingStepId ? groupMap.get(draggingStepId) || null : null

  const submitFreeDraft = () => {
    const s = freeDraft.trim()
    if (!s || !clip) return
    onAddFreeTag(s)
    setFreeDraft('')
  }

  const submitInlineNew = async () => {
    if (!currentGroup) return
    const s = inlineNewDraft.trim()
    if (!s) {
      setInlineNewOpen(false)
      return
    }
    await onAddItemToGroup(currentGroup.id, s, inlineNewDesc.trim())
    onSelectGroupTag(currentGroup, s)
    setInlineNewDraft('')
    setInlineNewDesc('')
    setInlineNewOpen(false)
  }

  // 汇总当前素材所有已选结构化标签供顶部「已选标签」查看
  const selectedGroupChips = useMemo(() => {
    if (!clip) return []
    const out: { groupId: string; groupName: string; tag: string }[] = []
    for (const { group } of stepGroups) {
      for (const t of clip.group_tags?.[group.id] || []) {
        out.push({ groupId: group.id, groupName: group.name, tag: t })
      }
    }
    return out
  }, [clip, stepGroups])

  const tier: ClipTier = clip?.tier || 'normal'
  const kb = settings.keybindings
  const heroKey = formatBindingInline(kb.tier_hero)
  const trashKey = formatBindingInline(kb.tier_trash)
  const nextStepKey = formatBindingInline(kb.flow_next_step || 'Enter')
  const skipStepKey = formatBindingInline(kb.flow_skip_step || 'Tab')
  const tagKey = formatBindingInline(kb.focus_tag_input || 'KeyT')
  const digitEnabled = settings.workflow.enable_digit_hotkeys ?? true

  const getDigitLabel = (idx: number): string | null => {
    if (!digitEnabled || idx >= 10) return null
    return ITEM_INDEX_TO_NUMPAD_LABEL[idx]
  }

  const handleItemHover = (e: React.MouseEvent<HTMLElement>, item: TagGroupItem) => {
    if (!item.desc) return
    scheduleTooltip(e, item.name, item.desc, 450)
  }

  const handleStepHover = (
    e: React.MouseEvent<HTMLButtonElement>,
    g: TagGroup,
    status: 'todo' | 'done' | 'skipped'
  ) => {
    if (draggingStepId) return
    const vals = clip?.group_tags?.[g.id] || []
    const chosenText =
      vals.length > 0
        ? `已选：${vals.join('、')}`
        : status === 'skipped'
          ? '已跳过'
          : '未选'
    scheduleTooltip(
      e,
      `${g.name}（${g.selection_mode === 'single' ? '单选' : '多选'}）`,
      [g.desc, chosenText].filter(Boolean).join(' · '),
      350
    )
  }

  return (
    <aside
      style={{ width }}
      className="shrink-0 ui-panel border-l flex flex-col overflow-hidden"
    >
      {/* 1. 素材评级三态按钮（补齐「常规」图标，三枚视觉完全齐平） */}
      <div className="p-2.5 border-b ui-border shrink-0 select-none">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-medium ui-text-muted uppercase tracking-wider">
            素材评级
          </span>
          {clip && (
            <span
              className={`text-[10.5px] px-1.5 py-0.5 rounded font-medium ${
                clip.tier === 'trash'
                  ? 'bg-red-500/12 text-red-600 dark:text-red-300'
                  : clip.tagged_by_project?.[project?.id || '']
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'ui-elevated ui-text-muted'
              }`}
            >
              {clip.tier === 'trash'
                ? '废片'
                : clip.tagged_by_project?.[project?.id || '']
                  ? '已打标'
                  : '未打标'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            disabled={!clip}
            onClick={() => onSetTier(tier === 'hero' ? 'normal' : 'hero')}
            className={`py-2 px-1.5 rounded-lg border text-xs font-medium flex flex-col items-center gap-0.5 transition cursor-pointer disabled:opacity-40 ${
              tier === 'hero'
                ? 'bg-amber-500/16 border-amber-500 text-amber-800 dark:text-amber-200'
                : 'ui-surface ui-text-sec hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Star className={`w-4 h-4 ${tier === 'hero' ? 'fill-amber-400 text-amber-500' : ''}`} />
            <span>超级好 ({heroKey})</span>
          </button>

          <button
            disabled={!clip}
            onClick={() => onSetTier('normal')}
            className={`py-2 px-1.5 rounded-lg border text-xs font-medium flex flex-col items-center gap-0.5 transition cursor-pointer disabled:opacity-40 ${
              tier === 'normal'
                ? 'bg-[var(--bg-active)] border-[var(--border-strong)] ui-text'
                : 'ui-surface ui-text-sec hover:bg-[var(--bg-hover)]'
            }`}
          >
            <CircleCheck className="w-4 h-4 opacity-80" />
            <span>常规</span>
          </button>

          <button
            disabled={!clip}
            onClick={() => onSetTier(tier === 'trash' ? 'normal' : 'trash')}
            className={`py-2 px-1.5 rounded-lg border text-xs font-medium flex flex-col items-center gap-0.5 transition cursor-pointer disabled:opacity-40 ${
              tier === 'trash'
                ? 'bg-red-500/15 border-red-500 text-red-700 dark:text-red-300'
                : 'ui-surface ui-text-sec hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Trash2 className="w-4 h-4" />
            <span>废片 ({trashKey})</span>
          </button>
        </div>
      </div>

      {/* 2. 已选标签 + 自由标签（人名/梗标，互不污染结构化步骤） */}
      <div className="p-2.5 border-b ui-border shrink-0">
        <div className="flex items-center justify-between gap-2 mb-1.5 select-none">
          <span className="text-xs font-medium ui-text flex items-center gap-1">
            <Tag className="w-3.5 h-3.5 text-indigo-500" />
            已选标签
            <span className="text-[11px] font-mono ui-text-muted">
              ({selectedGroupChips.length + (clip?.free_tags?.length || 0)})
            </span>
          </span>

          <button
            disabled={!clip || selectedGroupChips.length === 0}
            onClick={onClearAllGroupTags}
            className="h-6.5 px-2 rounded-md ui-elevated hover:bg-red-500/12 border text-[11px] ui-text-sec hover:text-red-600 flex items-center gap-1 cursor-pointer disabled:opacity-35"
            title="清空当前素材的全部结构化标签"
          >
            <Eraser className="w-3 h-3" />
            清空
          </button>
        </div>

        {/* 自由标签输入框 */}
        <div className="flex items-center ui-surface border rounded-lg px-2 mb-1.5 focus-within:border-[var(--accent-primary)] transition">
          <Plus className="w-3.5 h-3.5 ui-text-muted shrink-0 mr-1.5" />
          <input
            ref={tagInputRef}
            disabled={!clip}
            value={freeDraft}
            onChange={(e) => setFreeDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault()
                submitFreeDraft()
              }
            }}
            placeholder={`贴自由标签（人名/梗标）回车添加 (${tagKey})`}
            className="w-full h-7 bg-transparent text-xs ui-text placeholder:text-[var(--text-muted)] outline-none"
          />
        </div>

        <div className="min-h-[26px] max-h-20 overflow-y-auto flex flex-wrap gap-1.5 content-start">
          {!clip || (selectedGroupChips.length === 0 && (clip.free_tags || []).length === 0) ? (
            <span className="text-[11px] ui-text-muted">在下方按步骤确认标签，自由标可直接在上方输入</span>
          ) : (
            <>
              {selectedGroupChips.map((item) => (
                <span
                  key={`${item.groupId}-${item.tag}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/12 border border-indigo-500/30 text-indigo-700 dark:text-indigo-200 text-[11px]"
                >
                  <span>{item.tag}</span>
                  <button
                    onClick={() => onRemoveGroupTag(item.groupId, item.tag)}
                    className="opacity-60 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              {(clip.free_tags || []).map((ft) => (
                <span
                  key={`free-${ft}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/14 border border-amber-500/35 text-amber-800 dark:text-amber-200 text-[11px]"
                  title="自由标签（不参与步骤流程）"
                >
                  <span>#{ft}</span>
                  <button
                    onClick={() => onRemoveFreeTag(ft)}
                    className="opacity-60 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </>
          )}
        </div>
      </div>

      {/* 3. 核心区：弹性伸缩步骤轨 + 逐层延迟继承 + 大号按钮 + 双按钮流程推进栏 */}
      <div className="flex-1 min-h-0 flex flex-col p-2.5 border-b ui-border overflow-hidden">
        <div className="flex items-center justify-between gap-1.5 mb-2 shrink-0 select-none">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-semibold ui-text">步骤流程</span>
            {stepGroups.length > 0 &&
              (flowCompleted || clip?.tagged_by_project?.[project?.id || ''] ? (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/14 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[10.5px] font-medium flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  已完成
                </span>
              ) : (
                <span className="text-[11px] font-mono ui-text-muted">
                  {safeIdx + 1}/{stepGroups.length}
                </span>
              ))}
          </div>

          <button
            onClick={onOpenTagLibrary}
            className="h-6.5 px-2 rounded-md ui-elevated hover:bg-[var(--bg-hover)] border text-[11px] ui-text-sec flex items-center gap-1 cursor-pointer"
            title="打开全局标签方案库"
          >
            <Settings2 className="w-3 h-3" />
            管理词典
          </button>
        </div>

        {currentGroup ? (
          <>
            {/* 弹性伸缩步骤轨 */}
            <div className="relative mb-2 shrink-0">
              <div
                ref={railRef}
                onWheel={(e) => {
                  const el = railRef.current
                  if (!el) return
                  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY
                }}
                onScroll={clearTooltip}
                className="flex items-center gap-1.5 overflow-x-auto pt-1.5 pb-1 px-2 no-scrollbar"
              >
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragStart={handleStepDragStart}
                  onDragCancel={() => setDraggingStepId(null)}
                  onDragEnd={handleStepDragEnd}
                >
                  <SortableContext
                    items={stepGroups.map((s) => `step:${s.group.id}`)}
                    strategy={horizontalListSortingStrategy}
                  >
                    {stepGroups.map(({ group }, idx) => {
                      const hasSaved = (clip?.group_tags?.[group.id] || []).length > 0
                      const isSkipped = (clip?.skipped_groups || []).includes(group.id)
                      const status: 'todo' | 'done' | 'skipped' = hasSaved
                        ? 'done'
                        : isSkipped
                          ? 'skipped'
                          : 'todo'
                      return (
                        <SortableStepNode
                          key={group.id}
                          group={group}
                          index={idx}
                          isActive={idx === safeIdx}
                          status={status}
                          onClick={() => {
                            clearTooltip()
                            onChangeStepIndex(idx)
                          }}
                          onHoverEnter={handleStepHover}
                          onHoverLeave={clearTooltip}
                        />
                      )
                    })}
                  </SortableContext>

                  <DragOverlay dropAnimation={null}>
                    {draggingGroup ? (
                      <div
                        className={`h-8 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1 shadow-xl whitespace-nowrap ${
                          draggingGroup.selection_mode === 'single'
                            ? 'bg-indigo-600 border-indigo-400 text-white'
                            : 'bg-amber-500 border-amber-300 text-zinc-950'
                        }`}
                      >
                        <span className="font-mono text-[11px] opacity-80">
                          {stepGroups.findIndex((s) => s.group.id === draggingGroup.id) + 1} ·
                        </span>
                        <span>{draggingGroup.name}</span>
                      </div>
                    ) : null}
                  </DragOverlay>
                </DndContext>
              </div>
            </div>

            {/* 当前步属性条 + 延迟继承待确认徽章 */}
            <div
              className={`flex items-center justify-between gap-2 px-2 py-1.5 mb-2 rounded-lg ui-elevated border shrink-0 select-none ${
                previewTagsForStep && previewTagsForStep.length > 0 ? 'step-inherit-glow' : ''
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  onClick={() => onToggleGroupSelectionMode(currentGroup.id)}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-medium border flex items-center gap-1 cursor-pointer shrink-0 ${
                    isSingle
                      ? 'bg-indigo-500/14 border-indigo-500/40 text-indigo-700 dark:text-indigo-200'
                      : 'bg-amber-500/14 border-amber-500/40 text-amber-800 dark:text-amber-200'
                  }`}
                  title="点击切换「单选互斥」与「多选叠加」"
                >
                  {isSingle ? <CircleDot className="w-3 h-3" /> : <CheckSquare className="w-3 h-3" />}
                  {isSingle ? '单选 · 互斥' : '多选 · 叠加'}
                </button>

                {previewTagsForStep && previewTagsForStep.length > 0 && (
                  <span className="text-[10.5px] text-indigo-600 dark:text-indigo-300 flex items-center gap-0.5 truncate">
                    <Sparkles className="w-3 h-3 shrink-0" />
                    待确认继承
                  </span>
                )}
              </div>

              <button
                onClick={() => setRenamingGroup({ id: currentGroup.id, value: currentGroup.name })}
                className="px-1.5 py-0.5 rounded hover:bg-[var(--bg-hover)] text-xs ui-text-sec shrink-0 cursor-pointer"
              >
                改名
              </button>
            </div>

            {/* 大号标签按钮九宫格（标签按自然顺序排列，键帽按小键盘 7 8 9 / 4 5 6 / 1 2 3 / 0 物理对齐） */}
            <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
              <div className="grid grid-cols-3 gap-1.5">
                {currentGroup.items.map((item, idx) => {
                  const active = currentDisplayedSet.has(item.name)
                  const slot = getDigitLabel(idx)
                  const Icon = isSingle
                    ? active
                      ? CircleDot
                      : Circle
                    : active
                      ? CheckSquare
                      : Square

                  return (
                    <button
                      key={item.id}
                      disabled={!clip}
                      onClick={() => {
                        clearTooltip()
                        onSelectGroupTag(currentGroup, item.name)
                      }}
                      onMouseEnter={(e) => handleItemHover(e, item)}
                      onMouseLeave={clearTooltip}
                      className={`relative min-h-[48px] px-2 py-1.5 rounded-lg border text-left text-[12px] leading-tight flex items-center gap-1 transition select-none cursor-pointer disabled:opacity-40 ${
                        active
                          ? isSingle
                            ? 'bg-indigo-500/14 border-indigo-500 text-indigo-800 dark:text-indigo-100 font-semibold shadow-xs'
                            : 'bg-amber-500/16 border-amber-500 text-amber-900 dark:text-amber-100 font-semibold shadow-xs'
                          : 'ui-surface ui-text hover:bg-[var(--bg-hover)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active
                            ? isSingle
                              ? 'text-indigo-500'
                              : 'text-amber-500'
                            : 'ui-text-muted'
                        }`}
                      />
                      <span className="line-clamp-2 flex-1 pr-3.5">{item.name}</span>
                      {slot && (
                        <kbd className="absolute top-1 right-1 min-w-[16px] h-[16px] px-0.5 rounded ui-elevated border font-mono text-[9.5px] ui-text-muted flex items-center justify-center">
                          {slot}
                        </kbd>
                      )}
                    </button>
                  )
                })}

                {/* 末尾虚线「+ 新建选项」按钮 */}
                {inlineNewOpen ? (
                  <div className="col-span-3 p-2 rounded-lg ui-surface border border-[var(--accent-primary)] space-y-1.5">
                    <input
                      autoFocus
                      value={inlineNewDraft}
                      onChange={(e) => setInlineNewDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void submitInlineNew()
                        } else if (e.key === 'Escape') {
                          setInlineNewOpen(false)
                        }
                      }}
                      placeholder={`新选项名称（归入「${currentGroup.name}」）`}
                      className="w-full h-7 px-2 rounded ui-elevated border text-xs ui-text outline-none"
                    />
                    <div className="flex items-center gap-1.5">
                      <input
                        value={inlineNewDesc}
                        onChange={(e) => setInlineNewDesc(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void submitInlineNew()
                          }
                        }}
                        placeholder="选填说明 desc（供悬停提示与 AI 理解）"
                        className="flex-1 h-7 px-2 rounded ui-elevated border text-[11px] ui-text outline-none"
                      />
                      <button
                        onClick={() => void submitInlineNew()}
                        className="h-7 px-2.5 rounded bg-[var(--accent-primary)] text-white text-xs font-medium cursor-pointer"
                      >
                        添加
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    disabled={!clip}
                    onClick={() => setInlineNewOpen(true)}
                    className="min-h-[48px] px-1.5 py-1.5 rounded-lg border border-dashed border-[var(--border-strong)] hover:border-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)] ui-text-muted hover:ui-text text-[11.5px] flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>新建选项</span>
                  </button>
                )}
              </div>
            </div>

            {/* 底部双按钮流程推进栏 */}
            <div className="pt-2.5 mt-2 border-t ui-border flex items-center gap-2 shrink-0">
              <button
                disabled={!clip}
                onClick={() => {
                  clearTooltip()
                  onFlowSkipStep()
                }}
                className="w-[42%] h-9 px-2 rounded-lg ui-elevated hover:bg-[var(--bg-hover)] border ui-text-sec text-xs font-medium flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <span>跳过/清空</span>
                <kbd className="font-mono text-[10px] px-1 rounded ui-surface border ui-text-muted">
                  {skipStepKey}
                </kbd>
              </button>

              <button
                disabled={!clip}
                onClick={() => {
                  clearTooltip()
                  onFlowNextStep()
                }}
                className={`flex-1 h-9 px-3 rounded-lg text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40 whitespace-nowrap ${
                  isLastStep
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-indigo-600 hover:bg-indigo-500'
                }`}
              >
                <span>
                  {isLastStep ? (flowCompleted ? '下一条' : '完成并写备注') : '下一步'}
                </span>
                <kbd className="font-mono text-[10px] px-1 rounded bg-white/20 text-white">
                  {nextStepKey}
                </kbd>
              </button>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-xs ui-text-muted gap-2">
            <span>本项目尚未启用任何标签步骤</span>
            <button
              onClick={onOpenTagLibrary}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent-primary)] text-white cursor-pointer"
            >
              前往配置标签组
            </button>
          </div>
        )}
      </div>

      {/* 4. 整条自然语言备注框（Enter 下一条 · Shift+Enter 换行） */}
      <div className="p-2.5 shrink-0 flex flex-col">
        <div className="flex items-center justify-between mb-1 select-none">
          <span
            className={`text-[11px] font-medium transition ${
              noteFocused ? 'text-indigo-600 dark:text-indigo-300 font-semibold' : 'ui-text-sec'
            }`}
          >
            整条备注（供 AI 粗剪读取）
          </span>
          <span
            className={`text-[10px] font-mono transition ${
              noteFocused ? 'text-indigo-600 dark:text-indigo-300 font-medium' : 'ui-text-muted'
            }`}
          >
            {noteFocused
              ? '输入中 · Enter 下一条'
              : saveStatus === 'saving'
                ? '保存中…'
                : saveStatus === 'saved'
                  ? '已自动落盘'
                  : '/ 聚焦'}
          </span>
        </div>

        <textarea
          ref={noteTextareaRef}
          disabled={!clip}
          rows={3}
          value={noteDraft}
          onFocus={(e) => {
            setNoteFocused(true)
            e.currentTarget.classList.add('hl-note-focused')
          }}
          onBlur={(e) => {
            setNoteFocused(false)
            e.currentTarget.classList.remove('hl-note-focused')
          }}
          onCompositionStart={() => {
            isNoteComposingRef.current = true
          }}
          onCompositionEnd={(e) => {
            isNoteComposingRef.current = false
            const val = e.currentTarget.value
            setNoteDraft(val)
            onChangeNote(val)
          }}
          onChange={(e) => {
            const val = e.target.value
            setNoteDraft(val)
            // 中文拼音合成期间只更新本地显示，选词上屏后再同步保存，彻底杜绝回滚与卡顿
            if (!isNoteComposingRef.current) {
              onChangeNote(val)
            }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229 || isNoteComposingRef.current) return
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              onChangeNote(e.currentTarget.value)
              e.currentTarget.blur()
              onNoteEnterNextClip()
            }
          }}
          placeholder="记录画面内容、情绪价值与剪辑建议…"
          className="w-full rounded-lg ui-surface border px-2.5 py-2 text-xs ui-text placeholder:text-[var(--text-muted)] leading-relaxed resize-none outline-none transition"
        />
        <div className="mt-1 flex items-center justify-between text-[10.5px] ui-text-muted select-none">
          <span>Enter 下一条 · Shift+Enter 换行</span>
          <span>Esc 退出焦点</span>
        </div>
      </div>

      {/* 悬停 Tooltip（防裁切 fixed） */}
      {tooltip && !draggingStepId && (
        <div
          style={{ left: tooltip.x, top: tooltip.y }}
          className="pointer-events-none fixed z-[95] -translate-x-1/2 -translate-y-full px-2.5 py-1.5 rounded-lg bg-zinc-900 text-zinc-100 border border-white/15 shadow-xl text-[11px] max-w-[260px]"
        >
          <div className="font-semibold text-white">{tooltip.title}</div>
          <div className="text-zinc-300 mt-0.5 leading-snug">{tooltip.body}</div>
        </div>
      )}

      {/* 重命名分组小弹窗 */}
      {renamingGroup && (
        <div className="fixed inset-0 z-[90] bg-black/45 backdrop-blur-xs flex items-center justify-center">
          <div className="w-80 rounded-xl ui-surface border p-4 shadow-2xl">
            <h3 className="text-sm font-semibold ui-text mb-2">重命名标签组</h3>
            <input
              autoFocus
              value={renamingGroup.value}
              onChange={(e) => setRenamingGroup({ ...renamingGroup, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && renamingGroup.value.trim()) {
                  onRenameGroup(renamingGroup.id, renamingGroup.value.trim())
                  setRenamingGroup(null)
                }
                if (e.key === 'Escape') setRenamingGroup(null)
              }}
              className="w-full h-9 px-3 rounded-lg ui-elevated border text-xs ui-text outline-none mb-3"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setRenamingGroup(null)}
                className="px-3 py-1.5 rounded-md ui-elevated text-xs ui-text-sec cursor-pointer"
              >
                取消
              </button>
              <button
                onClick={() => {
                  if (renamingGroup.value.trim()) {
                    onRenameGroup(renamingGroup.id, renamingGroup.value.trim())
                  }
                  setRenamingGroup(null)
                }}
                className="px-3 py-1.5 rounded-md bg-[var(--accent-primary)] text-white text-xs font-medium cursor-pointer"
              >
                确认
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  )
}
