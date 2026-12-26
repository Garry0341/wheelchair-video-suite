import React, { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Crosshair,
  FolderPlus,
  MessageSquarePlus,
  Pause,
  Play,
  Repeat,
  Scissors,
  SkipBack,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react'
import type { AppSettings, ClipItem, HighlightItem } from '../types'
import { api } from '../api'
import { formatTime, parseTimeInput } from '../utils/format'
import { formatBindingInline } from '../utils/keybindings'

export interface HudMessage {
  id: number
  text: string
  tone?: 'amber' | 'emerald' | 'red' | 'neutral'
  sticky?: boolean
}

interface VideoStageProps {
  clip: ClipItem | null
  keybindings: AppSettings['keybindings']
  videoRef: React.RefObject<HTMLVideoElement | null>
  currentTime: number
  duration: number
  isPlaying: boolean
  autoplayOnSwitch: boolean
  defaultRate: number
  playbackRate: number
  pendingIn: number | null
  hud: HudMessage | null
  loopHighlightId: string | null
  focusHighlightNoteId: string | null
  onClearFocusHighlightNote: () => void
  onTogglePlay: () => void
  onToggleAutoplay: () => void
  onChangeDefaultRate: (rate: number) => void
  onHighlightQuickO: () => void
  onHighlightIn: () => void
  onHighlightPrecise: () => void
  onHighlightEditNote: () => void
  onSeek: (time: number) => void
  onUpdateHighlights: (highlights: HighlightItem[]) => void
  onToggleLoopHighlight: (hl: HighlightItem) => void
  onCancelPendingIn: () => void
  onFinishHighlightNoteAndResume: () => void
  onAddFolder: () => void
  onOpenManage: () => void
  onTimeUpdate: (t: number) => void
  onDurationChange: (d: number) => void
  onPlayStateChange: (playing: boolean) => void
}

type DragMode =
  | { type: 'scrub' }
  | { type: 'hl-start'; id: string; origStart: number; origEnd: number }
  | { type: 'hl-end'; id: string; origStart: number; origEnd: number }

export const VideoStage: React.FC<VideoStageProps> = ({
  clip,
  keybindings,
  videoRef,
  currentTime,
  duration,
  isPlaying,
  autoplayOnSwitch,
  defaultRate,
  playbackRate,
  pendingIn,
  hud,
  loopHighlightId,
  focusHighlightNoteId,
  onClearFocusHighlightNote,
  onTogglePlay,
  onToggleAutoplay,
  onChangeDefaultRate,
  onHighlightQuickO,
  onHighlightIn,
  onHighlightPrecise,
  onHighlightEditNote,
  onSeek,
  onUpdateHighlights,
  onToggleLoopHighlight,
  onCancelPendingIn,
  onFinishHighlightNoteAndResume,
  onAddFolder,
  onOpenManage,
  onTimeUpdate,
  onDurationChange,
  onPlayStateChange,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null)
  const noteInputRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const [muted, setMuted] = useState(false)
  const [dragMode, setDragMode] = useState<DragMode | null>(null)
  const [editingTime, setEditingTime] = useState<{
    id: string
    field: 'start' | 'end'
    value: string
  } | null>(null)

  const effectiveDuration = Math.max(duration || clip?.meta?.duration || 0, 0.01)

  // M 键触发时自动聚焦对应高光的备注输入框
  useEffect(() => {
    if (!focusHighlightNoteId) return
    const input = noteInputRefs.current[focusHighlightNoteId]
    if (input) {
      input.focus()
      input.select()
    }
    onClearFocusHighlightNote()
  }, [focusHighlightNoteId, onClearFocusHighlightNote])

  const clientXToTime = (clientX: number): number => {
    const el = trackRef.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)))
    return ratio * effectiveDuration
  }

  // 全局 pointermove/pointerup 支持进度条拖动和高光左右边缘拖拽调整
  useEffect(() => {
    if (!dragMode || !clip) return

    const onMove = (e: PointerEvent) => {
      const t = clientXToTime(e.clientX)
      if (dragMode.type === 'scrub') {
        onSeek(t)
      } else if (dragMode.type === 'hl-start') {
        const clamped = Math.max(0, Math.min(t, dragMode.origEnd - 0.2))
        const next = clip.highlights.map((h) =>
          h.id === dragMode.id ? { ...h, start: Number(clamped.toFixed(3)) } : h
        )
        onUpdateHighlights(next)
        onSeek(clamped)
      } else if (dragMode.type === 'hl-end') {
        const clamped = Math.min(effectiveDuration, Math.max(t, dragMode.origStart + 0.2))
        const next = clip.highlights.map((h) =>
          h.id === dragMode.id ? { ...h, end: Number(clamped.toFixed(3)) } : h
        )
        onUpdateHighlights(next)
        onSeek(clamped)
      }
    }

    const onUp = () => {
      setDragMode(null)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [dragMode, clip, effectiveDuration, onSeek, onUpdateHighlights])

  const handleTrackWheel = (e: React.WheelEvent) => {
    if (!clip) return
    e.preventDefault()
    const step = e.shiftKey ? 1.0 : 0.2
    const delta = e.deltaY > 0 ? -step : step
    onSeek(Math.max(0, Math.min(effectiveDuration, currentTime + delta)))
  }

  const nudgeHighlight = (hl: HighlightItem, field: 'start' | 'end', delta: number) => {
    if (!clip) return
    const next = clip.highlights.map((h) => {
      if (h.id !== hl.id) return h
      let start = h.start
      let end = h.end
      if (field === 'start') {
        start = Math.max(0, Math.min(end - 0.2, start + delta))
      } else {
        end = Math.min(effectiveDuration, Math.max(start + 0.2, end + delta))
      }
      return {
        ...h,
        start: Number(start.toFixed(3)),
        end: Number(end.toFixed(3)),
      }
    })
    onUpdateHighlights(next)
  }

  const commitTimeEdit = () => {
    if (!editingTime || !clip) {
      setEditingTime(null)
      return
    }
    const parsed = parseTimeInput(editingTime.value)
    if (parsed !== null) {
      const next = clip.highlights.map((h) => {
        if (h.id !== editingTime.id) return h
        let start = h.start
        let end = h.end
        if (editingTime.field === 'start') {
          start = Math.max(0, Math.min(effectiveDuration, parsed))
        } else {
          end = Math.max(0, Math.min(effectiveDuration, parsed))
        }
        if (end < start) [start, end] = [end, start]
        return {
          ...h,
          start: Number(start.toFixed(3)),
          end: Number(end.toFixed(3)),
        }
      })
      onUpdateHighlights(next)
    }
    setEditingTime(null)
  }

  const updateHighlightNote = (id: string, note: string) => {
    if (!clip) return
    onUpdateHighlights(
      clip.highlights.map((h) => (h.id === id ? { ...h, note } : h))
    )
  }

  const deleteHighlight = (id: string) => {
    if (!clip) return
    onUpdateHighlights(clip.highlights.filter((h) => h.id !== id))
  }

  // 空库引导态（外浅内黑：真正空库时使用统一浅色/深色主题卡片，仅视频播放视口保留纯黑）
  if (!clip) {
    return (
      <div className="flex-1 min-w-0 ui-panel flex flex-col items-center justify-center p-8 text-center select-none">
        <div className="w-16 h-16 rounded-2xl ui-elevated border flex items-center justify-center mb-4">
          <FolderPlus className="w-8 h-8 text-[var(--accent-primary)] opacity-85" />
        </div>
        <h2 className="text-base font-medium ui-text mb-1.5">
          拖入视频文件或文件夹到窗口任意位置
        </h2>
        <p className="text-xs ui-text-muted max-w-md leading-relaxed mb-5">
          纯路径链接入库，绝不复制或改动原片。支持同目录新增视频自动静默入队，RTX 5070 后台极速生成雪碧图与双语字幕。
        </p>
        <button
          onClick={onAddFolder}
          className="px-4 py-2 rounded-lg bg-[var(--accent-primary)] hover:opacity-90 text-white font-medium text-xs transition cursor-pointer shadow-xs"
        >
          + 选择素材文件夹
        </button>
      </div>
    )
  }

  const progressPct = Math.max(0, Math.min(100, (currentTime / effectiveDuration) * 100))

  // 未闭合高光动态拖尾范围
  let pendingLeftPct = 0
  let pendingWidthPct = 0
  if (pendingIn !== null) {
    const a = Math.min(pendingIn, currentTime)
    const b = Math.max(pendingIn, currentTime)
    pendingLeftPct = (a / effectiveDuration) * 100
    pendingWidthPct = Math.max(0.6, ((b - a) / effectiveDuration) * 100)
  }

  const hudColor =
    hud?.tone === 'amber'
      ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
      : hud?.tone === 'emerald'
        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
        : hud?.tone === 'red'
          ? 'bg-red-500/20 border-red-400/40 text-red-200'
          : 'bg-black/70 border-white/15 text-zinc-100'

  const keyO = formatBindingInline(keybindings.highlight_quick_o)
  const keyI = formatBindingInline(keybindings.highlight_in)
  const keyP = formatBindingInline(keybindings.highlight_precise)
  const keyM = formatBindingInline(keybindings.highlight_edit_note)

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-[#070709] overflow-hidden">
      {/* 纯黑影院视频播放区 */}
      <div className="relative flex-1 min-h-0 bg-black flex items-center justify-center overflow-hidden">
        {clip.missing ? (
          <div className="flex flex-col items-center gap-3 text-center px-6">
            <AlertTriangle className="w-10 h-10 text-red-400" />
            <div className="text-sm text-zinc-200 font-medium">原视频文件已离线</div>
            <div className="text-xs font-mono text-zinc-500 max-w-lg break-all">
              {clip.rel_path}
            </div>
            <button
              onClick={onOpenManage}
              className="mt-1 px-3.5 py-1.5 rounded-md bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-200 text-xs transition cursor-pointer"
            >
              前往断链重连 (Relink)
            </button>
          </div>
        ) : (
          <video
            ref={videoRef}
            key={`${clip.id}-${clip.has_proxy ? 'p' : 'o'}`}
            src={api.videoUrl(clip.id, clip.has_proxy)}
            className="w-full h-full object-contain cursor-pointer"
            muted={muted}
            playsInline
            preload="auto"
            onClick={onTogglePlay}
            onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => onDurationChange(e.currentTarget.duration)}
            onPlay={() => onPlayStateChange(true)}
            onPause={() => onPlayStateChange(false)}
          />
        )}

        {/* 右上角轻量半透明 HUD 反馈 */}
        {hud && (
          <div
            key={hud.id}
            className={`hud-enter pointer-events-none absolute top-3.5 right-3.5 px-3 py-1.5 rounded-lg border backdrop-blur-md text-xs font-medium shadow-lg ${hudColor}`}
          >
            {hud.text}
          </div>
        )}

        {/* 左上角未闭合高光录制提示 */}
        {pendingIn !== null && (
          <div className="absolute top-3.5 left-3.5 px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/50 backdrop-blur-md flex items-center gap-2 text-xs text-amber-200">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
            <span className="font-mono">高光起点 {formatTime(pendingIn)}</span>
            <span className="text-amber-300/80">按 P 闭合</span>
            <button
              onClick={onCancelPendingIn}
              className="ml-1 text-[11px] text-amber-200/70 hover:text-white underline cursor-pointer"
            >
              取消
            </button>
          </div>
        )}

        {/* 左下角倍速微标 */}
        {playbackRate > 1.05 && (
          <div className="pointer-events-none absolute bottom-3 left-3 px-2.5 py-1 rounded-md bg-amber-500 text-zinc-950 font-mono text-xs font-bold shadow-lg">
            {playbackRate.toFixed(1)}x ▶▶
          </div>
        )}
      </div>

      {/* 进度条 + 可视化高光轨道 + 播放控制条（外浅内黑：仅视频视口保留纯黑） */}
      <div className="shrink-0 ui-panel border-t px-3.5 pt-2.5 pb-2 select-none">
        {/* 可视化进度条与高光色块轨道 */}
        <div
          ref={trackRef}
          onWheel={handleTrackWheel}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).dataset.hlHandle) return
            const t = clientXToTime(e.clientX)
            onSeek(t)
            setDragMode({ type: 'scrub' })
          }}
          className="relative h-7 flex items-center cursor-pointer group"
          title="点击或拖动跳转，滚轮微调（Shift+滚轮步进 1s）"
        >
          {/* 轨道底槽 */}
          <div className="relative w-full h-2.5 rounded-full bg-slate-500/25 overflow-visible">
            {/* 已播放进度 */}
            <div
              className="absolute inset-y-0 left-0 rounded-l-full bg-indigo-500/60 pointer-events-none"
              style={{ width: `${progressPct}%` }}
            />

            {/* 未闭合高光动态延伸拖尾 */}
            {pendingIn !== null && (
              <div
                className="absolute -inset-y-0.5 rounded bg-amber-400/45 border border-amber-300 border-dashed pointer-events-none"
                style={{
                  left: `${pendingLeftPct}%`,
                  width: `${pendingWidthPct}%`,
                }}
              />
            )}

            {/* 已保存高光色块 + 左右边缘直接拖拽抓手 */}
            {clip.highlights.map((hl) => {
              const leftPct = (hl.start / effectiveDuration) * 100
              const widthPct = Math.max(
                0.8,
                ((hl.end - hl.start) / effectiveDuration) * 100
              )
              const isLooping = loopHighlightId === hl.id
              return (
                <div
                  key={hl.id}
                  onClick={(e) => {
                    e.stopPropagation()
                    onSeek(hl.start)
                  }}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  className={`absolute -inset-y-0.5 rounded-[3px] transition-colors ${
                    isLooping
                      ? 'bg-amber-400/90 ring-1 ring-amber-200'
                      : 'bg-amber-500/75 hover:bg-amber-400/85'
                  }`}
                  title={`高光 ${formatTime(hl.start)} - ${formatTime(hl.end)}${
                    hl.note ? `\n${hl.note}` : ''
                  }`}
                >
                  {/* 左边缘拖拽柄 */}
                  <div
                    data-hl-handle="start"
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      setDragMode({
                        type: 'hl-start',
                        id: hl.id,
                        origStart: hl.start,
                        origEnd: hl.end,
                      })
                    }}
                    className="absolute -left-1 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/60 rounded-l"
                  />
                  {/* 右边缘拖拽柄 */}
                  <div
                    data-hl-handle="end"
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      setDragMode({
                        type: 'hl-end',
                        id: hl.id,
                        origStart: hl.start,
                        origEnd: hl.end,
                      })
                    }}
                    className="absolute -right-1 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/60 rounded-r"
                  />
                </div>
              )
            })}

            {/* 播放头指示器 */}
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-4 rounded-sm bg-white border border-slate-600/80 shadow-sm pointer-events-none"
              style={{ left: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* 播放基础控件行 + 默认倍速下拉框 + 高光 GUI 实体按钮 */}
        <div className="flex items-center justify-between gap-2 text-xs ui-text-sec mt-1 flex-wrap">
          <div className="flex items-center gap-2">
            <button
              onClick={onTogglePlay}
              className="w-8 h-8 rounded-md ui-surface hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] ui-text shadow-xs flex items-center justify-center transition cursor-pointer"
              title="播放 / 暂停 (Space)"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4 ml-0.5" />
              )}
            </button>

            <span className="font-mono ui-text font-medium text-xs">
              {formatTime(currentTime)}
              <span className="ui-text-muted mx-1">/</span>
              <span className="ui-text-sec font-normal">{formatTime(effectiveDuration)}</span>
            </span>

            {/* 默认放映倍速下拉框 */}
            <select
              value={String(defaultRate)}
              onChange={(e) => {
                onChangeDefaultRate(parseFloat(e.target.value))
                e.currentTarget.blur()
              }}
              className="h-7 px-2 rounded-md ui-surface hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-xs font-mono font-semibold text-indigo-700 dark:text-amber-300 shadow-xs outline-none cursor-pointer"
              title="默认视频放映速度（长按 → 倍速松开后自动回到该速度）"
            >
              {[0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0, 4.0].map((r) => (
                <option key={r} value={String(r)} className="ui-surface ui-text">
                  {r.toFixed(r % 1 === 0 ? 1 : r === 0.75 || r === 1.25 ? 2 : 1)}x
                </option>
              ))}
            </select>

            {/* 自动播放开关 */}
            <button
              onClick={onToggleAutoplay}
              className={`h-7 px-2 rounded-md border text-xs font-medium flex items-center gap-1 transition cursor-pointer shadow-xs ${
                autoplayOnSwitch
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-800 dark:text-emerald-200'
                  : 'ui-surface border-[var(--border-strong)] ui-text-sec hover:bg-[var(--bg-hover)] hover:ui-text'
              }`}
              title={autoplayOnSwitch ? '切换视频时自动播放（点击关闭）' : '切换视频时不自动播放（点击开启）'}
            >
              <Play className={`w-3 h-3 ${autoplayOnSwitch ? 'fill-emerald-600 text-emerald-600 dark:fill-emerald-300 dark:text-emerald-300' : ''}`} />
              <span>自动播</span>
            </button>

            <button
              onClick={() => setMuted((m) => !m)}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] ui-text-sec hover:ui-text transition cursor-pointer"
              title={muted ? '取消静音' : '静音'}
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-red-500" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* 高光打点 GUI 实体按钮组（与 I/O/P/M 快捷键完全同步） */}
          <div className="flex items-center gap-1.5">
            <button
              disabled={clip.missing}
              onClick={onHighlightQuickO}
              className="h-7 px-2.5 rounded-md bg-amber-100 hover:bg-amber-200 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 border border-amber-400 text-amber-950 dark:text-amber-200 text-xs font-semibold flex items-center gap-1 transition cursor-pointer shadow-xs disabled:opacity-40"
              title={`一键生成当前时间前后高光 (${keyO})`}
            >
              <Zap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300" />
              <span>一键高光</span>
              <kbd className="px-1 rounded bg-white/80 dark:bg-black/30 border border-amber-400/50 text-[10px] font-mono text-amber-900 dark:text-amber-100">{keyO}</kbd>
            </button>

            <button
              disabled={clip.missing}
              onClick={onHighlightIn}
              className="h-7 px-2.5 rounded-md ui-surface hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] ui-text text-xs font-medium flex items-center gap-1 transition cursor-pointer shadow-xs disabled:opacity-40"
              title={`反应补偿起点：回溯设定秒数开启高光 (${keyI})`}
            >
              <SkipBack className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300" />
              <span>补偿起点</span>
              <kbd className="px-1 rounded ui-elevated border border-[var(--border-strong)] text-[10px] font-mono ui-text-sec">{keyI}</kbd>
            </button>

            <button
              disabled={clip.missing}
              onClick={onHighlightPrecise}
              className={`h-7 px-2.5 rounded-md border text-xs flex items-center gap-1 transition cursor-pointer shadow-xs disabled:opacity-40 ${
                pendingIn !== null
                  ? 'bg-amber-500 hover:bg-amber-400 border-amber-500 text-zinc-950 font-semibold'
                  : 'ui-surface hover:bg-[var(--bg-hover)] border-[var(--border-strong)] ui-text font-medium'
              }`}
              title={pendingIn !== null ? `闭合当前未完成的高光区间 (${keyP})` : `标记精准起点，再点闭合 (${keyP})`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>{pendingIn !== null ? '闭合高光' : '精准打点'}</span>
              <kbd className={`px-1 rounded text-[10px] font-mono ${pendingIn !== null ? 'bg-black/15 text-zinc-950' : 'ui-elevated border border-[var(--border-strong)] ui-text-sec'}`}>{keyP}</kbd>
            </button>

            <button
              disabled={clip.missing || clip.highlights.length === 0}
              onClick={onHighlightEditNote}
              className="h-7 px-2 rounded-md ui-surface hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] ui-text text-xs font-medium flex items-center gap-1 transition cursor-pointer shadow-xs disabled:opacity-40"
              title={`暂停并补最新高光备注 (${keyM})`}
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">备注</span>
              <kbd className="px-1 rounded ui-elevated border border-[var(--border-strong)] text-[10px] font-mono ui-text-sec">{keyM}</kbd>
            </button>
          </div>
        </div>
      </div>

      {/* 高光切片紧凑列表（自动入焦强高亮提醒） */}
      <div className="shrink-0 max-h-40 min-h-[54px] overflow-y-auto ui-surface border-t px-3 py-1.5">
        {clip.highlights.length === 0 ? (
          <div className="h-9 flex items-center justify-between text-[11px] ui-text-muted px-1">
            <span className="flex items-center gap-1.5">
              <Scissors className="w-3.5 h-3.5 opacity-70" />
              暂无高光切片 — 播放时按 O 一键切高光，或按 I / P 精确框选
            </span>
            <span className="font-mono text-[10px] ui-text-muted">0 clips</span>
          </div>
        ) : (
          <div className="space-y-1">
            {clip.highlights.map((hl, idx) => {
              const isLoop = loopHighlightId === hl.id
              const dur = Math.max(0, hl.end - hl.start)
              return (
                <div
                  key={hl.id}
                  className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs transition ${
                    isLoop
                      ? 'bg-amber-500/12 border-amber-500/50'
                      : 'ui-elevated border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {/* 单段循环预览 */}
                  <button
                    onClick={() => onToggleLoopHighlight(hl)}
                    className={`h-6 px-1.5 rounded flex items-center gap-1 text-[11px] font-mono shrink-0 transition cursor-pointer ${
                      isLoop
                        ? 'bg-amber-500 text-zinc-950 font-semibold'
                        : 'ui-surface border border-amber-400/50 text-amber-800 dark:text-amber-300 hover:bg-amber-500/15'
                    }`}
                    title={isLoop ? '停止单段循环' : '单段循环预览'}
                  >
                    {isLoop ? (
                      <Repeat className="w-3 h-3 animate-spin" style={{ animationDuration: '4s' }} />
                    ) : (
                      <Play className="w-3 h-3" />
                    )}
                    <span>#{idx + 1}</span>
                  </button>

                  {/* 起点微调与直接点击编辑 */}
                  <div className="flex items-center gap-0.5 shrink-0 font-mono text-[11px]">
                    <button
                      onClick={() => nudgeHighlight(hl, 'start', -0.5)}
                      className="px-1 py-0.5 rounded ui-text-muted hover:ui-text hover:bg-[var(--bg-hover)] cursor-pointer"
                      title="起点 -0.5s"
                    >
                      -
                    </button>
                    {editingTime?.id === hl.id && editingTime.field === 'start' ? (
                      <input
                        autoFocus
                        value={editingTime.value}
                        onChange={(e) =>
                          setEditingTime({ ...editingTime, value: e.target.value })
                        }
                        onBlur={commitTimeEdit}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitTimeEdit()
                          if (e.key === 'Escape') setEditingTime(null)
                        }}
                        className="w-16 px-1 py-0.5 rounded ui-surface border border-amber-500 ui-text text-[11px] font-mono outline-none"
                      />
                    ) : (
                      <button
                        onClick={() =>
                          setEditingTime({
                            id: hl.id,
                            field: 'start',
                            value: formatTime(hl.start),
                          })
                        }
                        className="px-1 py-0.5 rounded hover:bg-[var(--bg-hover)] ui-text cursor-pointer"
                        title="点击编辑起始时间"
                      >
                        {formatTime(hl.start)}
                      </button>
                    )}
                    <button
                      onClick={() => nudgeHighlight(hl, 'start', 0.5)}
                      className="px-1 py-0.5 rounded ui-text-muted hover:ui-text hover:bg-[var(--bg-hover)] cursor-pointer"
                      title="起点 +0.5s"
                    >
                      +
                    </button>

                    <span className="ui-text-muted mx-0.5">→</span>

                    <button
                      onClick={() => nudgeHighlight(hl, 'end', -0.5)}
                      className="px-1 py-0.5 rounded ui-text-muted hover:ui-text hover:bg-[var(--bg-hover)] cursor-pointer"
                      title="终点 -0.5s"
                    >
                      -
                    </button>
                    {editingTime?.id === hl.id && editingTime.field === 'end' ? (
                      <input
                        autoFocus
                        value={editingTime.value}
                        onChange={(e) =>
                          setEditingTime({ ...editingTime, value: e.target.value })
                        }
                        onBlur={commitTimeEdit}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitTimeEdit()
                          if (e.key === 'Escape') setEditingTime(null)
                        }}
                        className="w-16 px-1 py-0.5 rounded ui-surface border border-amber-500 ui-text text-[11px] font-mono outline-none"
                      />
                    ) : (
                      <button
                        onClick={() =>
                          setEditingTime({
                            id: hl.id,
                            field: 'end',
                            value: formatTime(hl.end),
                          })
                        }
                        className="px-1 py-0.5 rounded hover:bg-[var(--bg-hover)] ui-text cursor-pointer"
                        title="点击编辑结束时间"
                      >
                        {formatTime(hl.end)}
                      </button>
                    )}
                    <button
                      onClick={() => nudgeHighlight(hl, 'end', 0.5)}
                      className="px-1 py-0.5 rounded ui-text-muted hover:ui-text hover:bg-[var(--bg-hover)] cursor-pointer"
                      title="终点 +0.5s"
                    >
                      +
                    </button>

                    <span className="text-[10px] ui-text-muted ml-1 w-9 text-right">
                      {dur.toFixed(1)}s
                    </span>
                  </div>

                  {/* 高光选填备注输入框（触发即入焦 + 强视觉高亮呼吸脉冲） */}
                  <input
                    ref={(el) => {
                      noteInputRefs.current[hl.id] = el
                    }}
                    type="text"
                    value={hl.note}
                    onChange={(e) => updateHighlightNote(hl.id, e.target.value)}
                    onFocus={(e) => {
                      e.currentTarget.classList.add('hl-note-focused')
                    }}
                    onBlur={(e) => {
                      e.currentTarget.classList.remove('hl-note-focused')
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                        e.preventDefault()
                        e.currentTarget.blur()
                        onFinishHighlightNoteAndResume()
                      } else if (e.key === 'Escape') {
                        e.preventDefault()
                        e.currentTarget.blur()
                        onFinishHighlightNoteAndResume()
                      }
                    }}
                    placeholder="输入高光备注（Enter 确认继续播放 · Esc 跳过）"
                    className="flex-1 min-w-0 h-7 px-2.5 rounded-md ui-elevated border text-xs ui-text placeholder:text-[var(--text-muted)] outline-none transition"
                  />

                  {/* 删除高光 */}
                  <button
                    onClick={() => deleteHighlight(hl.id)}
                    className="p-1 rounded text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition shrink-0 cursor-pointer"
                    title="删除该高光"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
