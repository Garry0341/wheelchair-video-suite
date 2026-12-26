import React, { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Film,
  FolderOpen,
  Star,
  Trash2,
  Zap,
} from 'lucide-react'
import type { ClipItem, ProjectItem } from '../types'
import { api } from '../api'
import { formatTime } from '../utils/format'

interface FilmstripProps {
  clips: ClipItem[]
  activeProjectId: string
  projects: ProjectItem[]
  currentClipId: string | null
  height: number
  onSelectClip: (clipId: string) => void
  onRevealClip: (clipId: string) => void
  onReferenceClip: (clipId: string, targetPid: string) => void
  onTrashClip: (clipId: string, mode: 'unlink_only' | 'physical_7d') => void
}

/** 底部横向胶片条：严格三态视觉区分（已打标实心翠绿 ✓ / 废片灰暗 🗑️ / 未打标无绿勾） */
export const Filmstrip: React.FC<FilmstripProps> = ({
  clips,
  activeProjectId,
  projects,
  currentClipId,
  height,
  onSelectClip,
  onRevealClip,
  onReferenceClip,
  onTrashClip,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; clip: ClipItem } | null>(null)

  const cardHeight = Math.max(46, height - 20)
  const cardWidth = Math.round((cardHeight * 16) / 9)

  // 缩放高度时按视口中心比例同步 scrollLeft，保持正在看的卡片位置不飘移
  const prevCardWidthRef = useRef(cardWidth)
  useEffect(() => {
    const el = containerRef.current
    const prevW = prevCardWidthRef.current
    if (!el || prevW === cardWidth || clips.length === 0) {
      prevCardWidthRef.current = cardWidth
      return
    }
    const gap = 8
    const padX = 24
    const centerInOld = el.scrollLeft + el.clientWidth / 2 - padX / 2
    const floatIdx = Math.max(0, centerInOld / Math.max(1, prevW + gap))
    el.scrollLeft = Math.max(0, floatIdx * (cardWidth + gap) + padX / 2 - el.clientWidth / 2)
    prevCardWidthRef.current = cardWidth
  }, [cardWidth, clips.length])

  useEffect(() => {
    if (!currentClipId) return
    const el = itemRefs.current[currentClipId]
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
    }
  }, [currentClipId])

  useEffect(() => {
    if (!ctxMenu) return
    const close = () => setCtxMenu(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [ctxMenu])

  return (
    <div
      style={{ height }}
      className="ui-panel border-t flex items-center shrink-0 select-none"
    >
      <div
        ref={containerRef}
        onWheel={(e) => {
          const el = containerRef.current
          if (!el) return
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY
        }}
        className="flex-1 h-full overflow-x-auto overflow-y-hidden flex items-center gap-2 px-3 py-1.5"
      >
        {clips.length === 0 ? (
          <div className="text-xs ui-text-muted flex items-center gap-1.5 px-2">
            <Film className="w-3.5 h-3.5" />
            当前范围暂无素材
          </div>
        ) : (
          clips.map((clip) => {
            const active = clip.id === currentClipId
            const isTrash = clip.tier === 'trash'
            const isHero = clip.tier === 'hero'
            const isTagged = !isTrash && Boolean(clip.tagged_by_project?.[activeProjectId])
            const usageCount = clip.ai_usage?.length || 0

            return (
              <button
                key={clip.id}
                ref={(el) => {
                  itemRefs.current[clip.id] = el
                }}
                style={{ height: cardHeight, width: cardWidth }}
                onClick={() => onSelectClip(clip.id)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  setCtxMenu({ x: e.clientX, y: e.clientY, clip })
                }}
                className={`group relative shrink-0 rounded-lg overflow-hidden border-2 transition cursor-pointer ${
                  active
                    ? 'border-indigo-500 ring-2 ring-indigo-500/35 scale-[1.02]'
                    : isHero
                      ? 'border-amber-400/90 hover:border-amber-300'
                      : 'border-transparent hover:border-[var(--border-strong)]'
                } ${isTrash ? 'opacity-45 grayscale' : ''}`}
                title={clip.rel_path}
              >
                {clip.has_thumb ? (
                  <img
                    src={api.thumbUrl(clip.id)}
                    alt={clip.file_name}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-zinc-900 flex items-center justify-center">
                    <Film className="w-4 h-4 text-zinc-700" />
                  </div>
                )}

                {/* 底部文件名与时长 */}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/88 via-black/40 to-transparent px-1.5 pt-3 pb-0.5 flex items-center justify-between gap-1">
                  <span className="text-[10px] text-zinc-100 truncate font-mono">
                    {clip.file_name}
                  </span>
                  {clip.meta.duration > 0 && (
                    <span className="text-[9px] font-mono text-zinc-300 shrink-0">
                      {formatTime(clip.meta.duration, false)}
                    </span>
                  )}
                </div>

                {/* 左上角严格三态角标：已标实心翠绿 ✓ / 废片 🗑️ / 未标无勾 */}
                <div className="absolute top-1 left-1 flex items-center gap-1">
                  {clip.missing ? (
                    <span className="p-0.5 rounded bg-red-600 text-white shadow">
                      <AlertTriangle className="w-3 h-3" />
                    </span>
                  ) : isTrash ? (
                    <span className="p-0.5 rounded bg-zinc-900/90 text-red-400 border border-red-400/40 shadow">
                      <Trash2 className="w-3 h-3" />
                    </span>
                  ) : isTagged ? (
                    <span
                      className="w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow"
                      title="已打标"
                    >
                      <Check className="w-3 h-3 stroke-[3]" />
                    </span>
                  ) : null}

                  {isHero && !isTrash && (
                    <span className="p-0.5 rounded bg-amber-400 text-zinc-950 shadow" title="超级好 (hero)">
                      <Star className="w-2.5 h-2.5 fill-current" />
                    </span>
                  )}
                </div>

                {/* 右上角高光数量 & AI 已用次数 */}
                <div className="absolute top-1 right-1 flex items-center gap-1">
                  {usageCount > 0 && (
                    <span
                      className="px-1 py-0.2 rounded bg-indigo-600/90 text-white text-[9px] font-medium shadow"
                      title={`AI 成片已引用 ${usageCount} 次`}
                    >
                      用{usageCount}
                    </span>
                  )}
                  {clip.highlights.length > 0 && (
                    <span className="px-1 py-0.2 rounded bg-black/75 border border-amber-400/50 text-amber-300 text-[9px] font-mono flex items-center gap-0.5">
                      <Zap className="w-2.5 h-2.5" />
                      {clip.highlights.length}
                    </span>
                  )}
                </div>
              </button>
            )
          })
        )}
      </div>

      {/* 胶片条右键菜单 */}
      {ctxMenu && (
        <div
          style={{
            left: Math.min(ctxMenu.x, window.innerWidth - 208),
            top: Math.max(8, Math.min(ctxMenu.y - 160, window.innerHeight - 210)),
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[85] w-50 rounded-xl ui-surface border shadow-2xl py-1 text-xs"
        >
          <div className="px-3 py-1 text-[10.5px] font-mono ui-text-muted truncate border-b ui-border">
            {ctxMenu.clip.file_name}
          </div>
          <button
            onClick={() => {
              onRevealClip(ctxMenu.clip.id)
              setCtxMenu(null)
            }}
            className="w-full px-3 py-1.5 text-left ui-text hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            在资源管理器中打开
          </button>

          {projects.filter((p) => p.id !== activeProjectId).length > 0 && (
            <>
              <div className="my-1 border-t ui-border" />
              <div className="px-3 py-0.5 text-[10px] ui-text-muted">引用到项目（零复制）：</div>
              {projects
                .filter((p) => p.id !== activeProjectId)
                .map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      onReferenceClip(ctxMenu.clip.id, p.id)
                      setCtxMenu(null)
                    }}
                    className="w-full px-4 py-1 text-left ui-text hover:bg-[var(--bg-hover)] truncate cursor-pointer"
                  >
                    + {p.name}
                  </button>
                ))}
            </>
          )}

          <div className="my-1 border-t ui-border" />
          <button
            onClick={() => {
              onTrashClip(ctxMenu.clip.id, 'unlink_only')
              setCtxMenu(null)
            }}
            className="w-full px-3 py-1.5 text-left ui-text-sec hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            取消链接（不删原视频）
          </button>
          <button
            onClick={() => {
              onTrashClip(ctxMenu.clip.id, 'physical_7d')
              setCtxMenu(null)
            }}
            className="w-full px-3 py-1.5 text-left text-red-600 dark:text-red-400 hover:bg-red-500/10 flex items-center gap-2 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            移入 7 天待删原片
          </button>
        </div>
      )}
    </div>
  )
}
