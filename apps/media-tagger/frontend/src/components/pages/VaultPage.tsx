import React, { useEffect, useMemo, useState } from 'react'
import { Check, Film, FolderOpen, Search, Star, Trash2, X, Zap } from 'lucide-react'
import type { ClipItem, ProjectItem, TranscriptSegment } from '../../types'
import { api } from '../../api'
import { formatTime } from '../../utils/format'

interface VaultPageProps {
  clips: ClipItem[]
  projects: ProjectItem[]
  activeProjectId: string
  scopeProjectOnly?: boolean
  onOpenClip: (clipId: string, projectId?: string, seekTime?: number) => void
  onReferenceClip: (clipId: string, targetPid: string) => void
  onRevealClip: (clipId: string) => void
}

const SPRITE_FRAMES = 12

export const VaultPage: React.FC<VaultPageProps> = ({
  clips,
  projects,
  activeProjectId,
  scopeProjectOnly = false,
  onOpenClip,
  onReferenceClip,
  onRevealClip,
}) => {
  const [projFilter, setProjFilter] = useState(scopeProjectOnly ? activeProjectId : '')
  const [statusFilter, setStatusFilter] = useState<'all' | 'tagged' | 'pending' | 'hero' | 'trash' | 'hl'>('all')
  const [search, setSearch] = useState('')
  const [transcriptHits, setTranscriptHits] = useState<Record<string, TranscriptSegment[]>>({})
  const [hoverMap, setHoverMap] = useState<Record<string, number>>({})
  const [ctx, setCtx] = useState<{ x: number; y: number; clip: ClipItem } | null>(null)

  useEffect(() => {
    setProjFilter(scopeProjectOnly ? activeProjectId : '')
  }, [scopeProjectOnly, activeProjectId])

  useEffect(() => {
    const q = search.trim()
    if (!q) {
      setTranscriptHits({})
      return
    }
    const id = window.setTimeout(() => {
      api.searchTranscripts(q).then((r) => setTranscriptHits(r.matches || {})).catch(() => {})
    }, 200)
    return () => window.clearTimeout(id)
  }, [search])

  useEffect(() => {
    if (!ctx) return
    const close = () => setCtx(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [ctx])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const checkPid = projFilter || activeProjectId
    return clips.filter((c) => {
      if (projFilter && !c.project_ids.includes(projFilter)) return false
      const tagged = Boolean(c.tagged_by_project?.[checkPid])
      if (statusFilter === 'tagged' && (!tagged || c.tier === 'trash')) return false
      if (statusFilter === 'pending' && (tagged || c.tier === 'trash')) return false
      if (statusFilter === 'hero' && c.tier !== 'hero') return false
      if (statusFilter === 'trash' && c.tier !== 'trash') return false
      if (statusFilter === 'hl' && c.highlights.length === 0) return false
      if (q) {
        const hitName = c.file_name.toLowerCase().includes(q) || c.rel_path.toLowerCase().includes(q)
        const hitNote = c.note.toLowerCase().includes(q)
        const hitHl = c.highlights.some((h) => h.note.toLowerCase().includes(q))
        const hitTags =
          (c.free_tags || []).some((t) => t.toLowerCase().includes(q)) ||
          Object.values(c.group_tags || {}).some((arr) =>
            arr.some((t) => t.toLowerCase().includes(q))
          )
        const hitTr = Boolean(transcriptHits[c.id]?.length)
        if (!hitName && !hitNote && !hitHl && !hitTags && !hitTr) return false
      }
      return true
    })
  }, [clips, projFilter, activeProjectId, statusFilter, search, transcriptHits])

  return (
    <div className="flex-1 h-full flex flex-col overflow-hidden">
      {/* 筛选栏 */}
      <div className="px-5 py-3 border-b ui-panel flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          {!scopeProjectOnly && (
            <select
              value={projFilter}
              onChange={(e) => setProjFilter(e.target.value)}
              className="h-8 px-2.5 rounded-lg ui-surface border text-xs ui-text outline-none cursor-pointer"
            >
              <option value="">全部项目</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          {[
            { k: 'all' as const, label: '全部' },
            { k: 'tagged' as const, label: '已打标' },
            { k: 'pending' as const, label: '未打标' },
            { k: 'hero' as const, label: '⭐精选' },
            { k: 'trash' as const, label: '废片' },
            { k: 'hl' as const, label: '含高光' },
          ].map((t) => (
            <button
              key={t.k}
              onClick={() => setStatusFilter(t.k)}
              className={`h-8 px-2.5 rounded-lg text-xs font-medium cursor-pointer transition ${
                statusFilter === t.k
                  ? 'bg-[var(--bg-active)] ui-text'
                  : 'ui-text-muted hover:ui-text'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative w-72">
          <Search className="w-3.5 h-3.5 ui-text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜文件名、标签、备注、双语字幕…"
            className="w-full h-8 pl-8 pr-7 rounded-lg ui-surface border text-xs ui-text outline-none focus:border-[var(--accent-primary)]"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 ui-text-muted cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 卡片网格 */}
      <div className="flex-1 overflow-y-auto p-5">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {filtered.map((clip) => {
            const ratio = hoverMap[clip.id]
            const dur = Math.max(clip.meta.duration || 0, 0.01)
            const frameIdx =
              ratio !== undefined ? Math.min(SPRITE_FRAMES - 1, Math.floor(ratio * SPRITE_FRAMES)) : 0
            const checkPid = projFilter || activeProjectId
            const isTagged = clip.tier !== 'trash' && Boolean(clip.tagged_by_project?.[checkPid])
            const usageCount = clip.ai_usage?.length || 0

            return (
              <div
                key={clip.id}
                onClick={() =>
                  onOpenClip(clip.id, checkPid, transcriptHits[clip.id]?.[0]?.start)
                }
                onContextMenu={(e) => {
                  e.preventDefault()
                  setCtx({ x: e.clientX, y: e.clientY, clip })
                }}
                className={`rounded-xl ui-surface border overflow-hidden cursor-pointer transition hover:shadow-md ${
                  clip.tier === 'hero'
                    ? 'border-amber-400'
                    : 'hover:border-[var(--border-strong)]'
                } ${clip.tier === 'trash' ? 'opacity-55' : ''}`}
              >
                <div
                  className="relative aspect-video bg-black overflow-hidden"
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect()
                    const r = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)))
                    setHoverMap((p) => ({ ...p, [clip.id]: r }))
                  }}
                  onMouseLeave={() =>
                    setHoverMap((p) => {
                      const next = { ...p }
                      delete next[clip.id]
                      return next
                    })
                  }
                >
                  {clip.has_sprite && ratio !== undefined ? (
                    <div
                      className="w-full h-full bg-no-repeat"
                      style={{
                        backgroundImage: `url("${api.spriteUrl(clip.id)}")`,
                        backgroundSize: `${SPRITE_FRAMES * 100}% 100%`,
                        backgroundPosition: `${(frameIdx / (SPRITE_FRAMES - 1)) * 100}% 0%`,
                      }}
                    />
                  ) : clip.has_thumb ? (
                    <img
                      src={api.thumbUrl(clip.id)}
                      alt={clip.file_name}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Film className="w-6 h-6 text-zinc-700" />
                    </div>
                  )}

                  <div className="absolute top-2 left-2 flex items-center gap-1">
                    {clip.tier === 'trash' ? (
                      <span className="p-1 rounded bg-zinc-900/90 text-red-400">
                        <Trash2 className="w-3 h-3" />
                      </span>
                    ) : isTagged ? (
                      <span className="w-4.5 h-4.5 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    ) : null}
                    {clip.tier === 'hero' && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-400 text-zinc-950 text-[10px] font-semibold flex items-center gap-0.5">
                        <Star className="w-2.5 h-2.5 fill-current" />
                        精选
                      </span>
                    )}
                  </div>

                  <div className="absolute top-2 right-2 flex items-center gap-1">
                    {usageCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-indigo-600/90 text-white text-[10px]">
                        已用{usageCount}次
                      </span>
                    )}
                    {clip.highlights.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-black/75 text-amber-300 text-[10px] font-mono flex items-center gap-0.5">
                        <Zap className="w-2.5 h-2.5" />
                        {clip.highlights.length}
                      </span>
                    )}
                    <span className="px-1.5 py-0.5 rounded bg-black/75 text-zinc-100 text-[10px] font-mono">
                      {formatTime(clip.meta.duration, false)}
                    </span>
                  </div>

                  <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
                    {clip.highlights.map((h) => (
                      <div
                        key={h.id}
                        className="absolute inset-y-0 bg-amber-400"
                        style={{
                          left: `${(h.start / dur) * 100}%`,
                          width: `${Math.max(2, ((h.end - h.start) / dur) * 100)}%`,
                        }}
                      />
                    ))}
                  </div>
                </div>

                <div className="p-2.5 space-y-1">
                  <div className="text-xs font-mono font-medium ui-text truncate">
                    {clip.file_name}
                  </div>
                  {clip.note && (
                    <div className="text-[11px] ui-text-sec line-clamp-2">{clip.note}</div>
                  )}
                  {transcriptHits[clip.id]?.[0] && (
                    <div className="text-[10.5px] text-indigo-600 dark:text-indigo-300 line-clamp-1 pt-0.5">
                      [{formatTime(transcriptHits[clip.id][0].start, false)}]{' '}
                      {transcriptHits[clip.id][0].zh || transcriptHits[clip.id][0].text}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {ctx && (
        <div
          style={{
            left: Math.min(ctx.x, window.innerWidth - 208),
            top: Math.min(ctx.y, window.innerHeight - 200),
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[85] w-48 rounded-xl ui-surface border shadow-xl py-1 text-xs"
        >
          <button
            onClick={() => {
              onRevealClip(ctx.clip.id)
              setCtx(null)
            }}
            className="w-full px-3 py-1.5 text-left ui-text hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            在资源管理器中打开
          </button>
          <div className="my-1 border-t ui-border" />
          <div className="px-3 py-0.5 text-[10px] ui-text-muted">引用到项目（零复制）：</div>
          {projects.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                onReferenceClip(ctx.clip.id, p.id)
                setCtx(null)
              }}
              className="w-full px-4 py-1 text-left ui-text hover:bg-[var(--bg-hover)] truncate cursor-pointer"
            >
              + {p.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
