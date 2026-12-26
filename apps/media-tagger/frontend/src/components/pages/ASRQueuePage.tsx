import React, { useEffect, useState } from 'react'
import { Cpu, Loader2, Pause, Play, RefreshCw, Zap } from 'lucide-react'
import type { ASRQueueSnapshot, ClipItem, ProjectItem } from '../../types'
import { api } from '../../api'

interface ASRQueuePageProps {
  clips: ClipItem[]
  projects: ProjectItem[]
  onOpenClip: (clipId: string) => void
}

export const ASRQueuePage: React.FC<ASRQueuePageProps> = ({
  clips,
  projects,
  onOpenClip,
}) => {
  const [snap, setSnap] = useState<ASRQueueSnapshot | null>(null)
  const [tab, setTab] = useState<'queued' | 'done' | 'no_speech' | 'error'>('queued')

  const refresh = async () => {
    try {
      setSnap(await api.getASRQueue())
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void refresh()
    const id = window.setInterval(() => void refresh(), 2500)
    return () => window.clearInterval(id)
  }, [])

  const clipMap = new Map(clips.map((c) => [c.id, c]))
  const projMap = new Map(projects.map((p) => [p.id, p.name]))
  const activeClip = snap?.active_clip_id ? clipMap.get(snap.active_clip_id) : null
  const queuedClips = (snap?.queued_ids || []).map((id) => clipMap.get(id)).filter((x): x is ClipItem => Boolean(x))
  const doneClips = clips.filter((c) => c.transcript_status === 'done')
  const noSpeechClips = clips.filter((c) => c.transcript_status === 'no_speech')
  const errorClips = clips.filter((c) => c.transcript_status === 'error')

  const isPaused = Boolean(snap?.paused)

  return (
    <div className="flex-1 h-full overflow-y-auto p-8">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* 顶部显卡状态监控条 */}
        <div className="p-5 rounded-2xl ui-panel border flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center">
              <Cpu className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <div className="text-sm font-semibold ui-text flex items-center gap-2">
                <span>本地显卡转写引擎</span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                  {snap?.engine.device === 'cuda' ? 'CUDA GPU' : snap?.engine.device || '待命'} · {snap?.engine.model || 'large-v3-turbo'}
                </span>
              </div>
              <div className="text-xs ui-text-muted mt-0.5">
                {isPaused
                  ? '已暂停转写'
                  : activeClip
                    ? `正在转写：${activeClip.file_name}（已耗时 ${snap?.active_elapsed_sec.toFixed(0)}s）`
                    : '空闲待命中'}
              </div>
            </div>
          </div>

          <button
            onClick={async () => {
              if (isPaused) await api.resumeASR()
              else await api.pauseASR()
              void refresh()
            }}
            className="h-9 px-4 rounded-lg ui-surface hover:bg-[var(--bg-hover)] border text-xs font-medium ui-text flex items-center gap-1.5 cursor-pointer"
          >
            {isPaused ? <Play className="w-4 h-4 text-emerald-500" /> : <Pause className="w-4 h-4 text-amber-500" />}
            {isPaused ? '继续转写' : '暂停转写'}
          </button>
        </div>

        {/* 正在转写卡片 */}
        {activeClip && !isPaused && (
          <div className="p-4 rounded-xl bg-[var(--accent-primary-soft)] border border-[var(--accent-primary)]/30 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Loader2 className="w-5 h-5 text-[var(--accent-primary)] animate-spin shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-mono font-medium ui-text truncate">{activeClip.file_name}</div>
                <div className="text-xs ui-text-muted">
                  {activeClip.project_ids.map((id) => projMap.get(id)).filter(Boolean).join(' / ')}
                </div>
              </div>
            </div>
            <span className="text-xs font-mono text-[var(--accent-primary)] shrink-0">
              {snap?.active_elapsed_sec.toFixed(1)}s
            </span>
          </div>
        )}

        {/* 状态切页 */}
        <div className="flex items-center gap-1.5 border-b ui-border pb-2">
          {[
            { k: 'queued' as const, label: `排队中 (${queuedClips.length})` },
            { k: 'done' as const, label: `已完成 (${doneClips.length})` },
            { k: 'no_speech' as const, label: `无人声 (${noSpeechClips.length})` },
            { k: 'error' as const, label: `失败 (${errorClips.length})` },
          ].map((t) => (
            <button
              key={t.k}
              onClick={() => setTab(t.k)}
              className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer transition ${
                tab === t.k ? 'bg-[var(--bg-active)] ui-text' : 'ui-text-muted hover:ui-text'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* 列表 */}
        <div className="space-y-1.5">
          {(tab === 'queued' ? queuedClips : tab === 'done' ? doneClips : tab === 'no_speech' ? noSpeechClips : errorClips).map((c) => (
            <div
              key={c.id}
              className="px-3.5 py-2.5 rounded-xl ui-panel border flex items-center justify-between gap-3 text-xs"
            >
              <button
                onClick={() => onOpenClip(c.id)}
                className="font-mono ui-text hover:text-[var(--accent-primary)] truncate text-left cursor-pointer"
              >
                {c.file_name}
              </button>
              <div className="flex items-center gap-2 shrink-0">
                <span className="ui-text-muted">
                  {c.project_ids.map((id) => projMap.get(id)).filter(Boolean).join(', ')}
                </span>
                {tab === 'queued' && (
                  <button
                    onClick={async () => {
                      await api.prioritizeClip(c.id)
                      void refresh()
                    }}
                    className="h-7 px-2.5 rounded-md bg-amber-500/14 hover:bg-amber-500/24 text-amber-700 dark:text-amber-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Zap className="w-3 h-3" />
                    插队置顶
                  </button>
                )}
                {tab === 'error' && (
                  <button
                    onClick={async () => {
                      await api.retranscribeClip(c.id)
                      void refresh()
                    }}
                    className="h-7 px-2.5 rounded-md ui-surface border hover:bg-[var(--bg-hover)] ui-text flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    重试
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
