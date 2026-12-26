import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownCircle,
  Loader2,
  PanelRightClose,
  RefreshCw,
  Subtitles,
  VolumeX,
  Zap,
} from 'lucide-react'
import type { ClipItem, TranscriptData, TranscriptSegment } from '../types'
import { formatTime } from '../utils/format'

interface TranscriptPanelProps {
  clip: ClipItem | null
  transcript: TranscriptData | null
  currentTime: number
  width: number
  onSeek: (time: number) => void
  onCreateHighlightFromSegments: (
    start: number,
    end: number,
    note: string
  ) => void
  onRetranscribe: (clipId: string) => void
  onCollapse: () => void
}

export const TranscriptPanel: React.FC<TranscriptPanelProps> = ({
  clip,
  transcript,
  currentTime,
  width,
  onSeek,
  onCreateHighlightFromSegments,
  onRetranscribe,
  onCollapse,
}) => {
  const listRef = useRef<HTMLDivElement | null>(null)
  const itemRefs = useRef<Record<number, HTMLDivElement | null>>({})
  const autoScrollingRef = useRef(false)
  const [autoFollow, setAutoFollow] = useState(true)
  const [selectionRange, setSelectionRange] = useState<[number, number] | null>(
    null
  )
  const [anchorIdx, setAnchorIdx] = useState<number | null>(null)

  const segments = transcript?.segments || []
  const status = transcript?.status || clip?.transcript_status || 'pending'
  const lang = (transcript?.language || clip?.transcript_lang || '').toLowerCase()
  const isChineseSource = lang.startsWith('zh')

  // 切换素材时重置滚动跟随与选句状态
  useEffect(() => {
    setAutoFollow(true)
    setSelectionRange(null)
    setAnchorIdx(null)
    if (listRef.current) listRef.current.scrollTop = 0
  }, [clip?.id])

  // 当前播放时间命中的字幕索引（倒序优先匹配最新的已开始句子，彻底解决相邻字幕重叠或紧接时误高亮上一条的问题）
  const activeIndex = useMemo(() => {
    if (!segments.length) return -1
    for (let i = segments.length - 1; i >= 0; i--) {
      if (currentTime >= segments[i].start - 0.03) {
        return i
      }
    }
    return 0
  }, [segments, currentTime])

  // 自动跟随滚动（防抢滚：仅在 autoFollow 为 true 时滚动）
  useEffect(() => {
    if (!autoFollow || activeIndex < 0) return
    const el = itemRefs.current[activeIndex]
    const container = listRef.current
    if (!el || !container) return

    const elTop = el.offsetTop
    const elBottom = elTop + el.offsetHeight
    const viewTop = container.scrollTop
    const viewBottom = viewTop + container.clientHeight

    if (elTop < viewTop + 48 || elBottom > viewBottom - 56) {
      autoScrollingRef.current = true
      container.scrollTo({
        top: Math.max(0, elTop - container.clientHeight * 0.34),
        behavior: 'smooth',
      })
      window.setTimeout(() => {
        autoScrollingRef.current = false
      }, 360)
    }
  }, [activeIndex, autoFollow])

  const handleUserScroll = () => {
    if (autoScrollingRef.current) return
    setAutoFollow(false)
  }

  const jumpBackToCurrent = () => {
    setAutoFollow(true)
    if (activeIndex >= 0) {
      const el = itemRefs.current[activeIndex]
      const container = listRef.current
      if (el && container) {
        autoScrollingRef.current = true
        container.scrollTo({
          top: Math.max(0, el.offsetTop - container.clientHeight * 0.34),
          behavior: 'smooth',
        })
        window.setTimeout(() => {
          autoScrollingRef.current = false
        }, 360)
      }
    }
  }

  const handleSegmentClick = (idx: number, seg: TranscriptSegment, e: React.MouseEvent) => {
    if (e.shiftKey && anchorIdx !== null) {
      e.preventDefault()
      const a = Math.min(anchorIdx, idx)
      const b = Math.max(anchorIdx, idx)
      setSelectionRange([a, b])
      return
    }
    setAnchorIdx(idx)
    setSelectionRange(null)
    // 加 0.01s 微小安全偏移，确保视频 seek 后稳定落在本句 start 内而非上一句尾巴
    onSeek(Math.max(0, seg.start + 0.01))
  }

  const makeHighlightFromSingle = (seg: TranscriptSegment, e: React.MouseEvent) => {
    e.stopPropagation()
    const note = (seg.zh || seg.text || '').trim()
    onCreateHighlightFromSegments(seg.start, seg.end, note)
  }

  const makeHighlightFromSelection = (withNote: boolean) => {
    if (!selectionRange) return
    const [a, b] = selectionRange
    const slice = segments.slice(a, b + 1)
    if (!slice.length) return
    const start = slice[0].start
    const end = slice[slice.length - 1].end
    const note = withNote
      ? slice
          .map((s) => (s.zh || s.text || '').trim())
          .filter(Boolean)
          .join(' ')
          .slice(0, 140)
      : ''
    onCreateHighlightFromSegments(start, end, note)
    setSelectionRange(null)
  }

  const isSelected = (idx: number) =>
    selectionRange !== null && idx >= selectionRange[0] && idx <= selectionRange[1]

  return (
    <aside
      style={{ width }}
      className="shrink-0 ui-panel border-l flex flex-col overflow-hidden relative"
    >
      {/* 标题栏 */}
      <div className="h-9 shrink-0 px-3 border-b ui-border flex items-center justify-between select-none">
        <div className="flex items-center gap-1.5 min-w-0">
          <Subtitles className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
          <span className="text-xs font-medium ui-text truncate">
            双语字幕
          </span>
          {lang && (
            <span className="px-1.5 py-0.2 rounded ui-elevated text-[10px] font-mono uppercase ui-text-muted">
              {lang}
            </span>
          )}
          {segments.length > 0 && (
            <span className="text-[10px] font-mono ui-text-muted">
              {segments.length}句
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {clip && !clip.missing && (
            <button
              onClick={() => onRetranscribe(clip.id)}
              className="p-1 rounded text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.07] transition cursor-pointer"
              title="重新转写该视频字幕"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  status === 'processing' ? 'animate-spin text-amber-400' : ''
                }`}
              />
            </button>
          )}
          <button
            onClick={onCollapse}
            className="p-1 rounded text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.07] transition cursor-pointer"
            title="折叠字幕栏 (C)"
          >
            <PanelRightClose className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 内容区 */}
      <div
        ref={listRef}
        onScroll={handleUserScroll}
        className="flex-1 min-h-0 overflow-y-auto px-2 py-2 space-y-1 relative"
      >
        {!clip ? (
          <div className="h-full flex items-center justify-center text-xs text-zinc-600">
            未选择素材
          </div>
        ) : status === 'processing' || status === 'pending' ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-2.5">
            <Loader2 className="w-6 h-6 text-amber-400 animate-spin" />
            <div className="text-xs text-zinc-300 font-medium">
              {status === 'processing'
                ? '正在极速转写与翻译…'
                : '已插队至最高优先级，等待转写…'}
            </div>
            <div className="text-[11px] text-zinc-500 leading-relaxed">
              RTX 5070 后台离线识别，不影响当前播放与打标
            </div>
          </div>
        ) : status === 'no_speech' || (status === 'done' && segments.length === 0) ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-2.5">
            <VolumeX className="w-6 h-6 text-zinc-600" />
            <div className="text-xs text-zinc-400 font-medium">无人声</div>
            <p className="text-[11px] text-zinc-500">
              VAD 未检测到有效语音，可一键折叠侧栏扩大画面
            </p>
            <button
              onClick={onCollapse}
              className="mt-1 px-3 py-1 rounded-md bg-white/[0.07] hover:bg-white/[0.13] text-xs text-zinc-200 transition cursor-pointer"
            >
              折叠字幕栏 (C)
            </button>
          </div>
        ) : status === 'error' ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-2">
            <div className="text-xs text-red-300">转写出错</div>
            <button
              onClick={() => onRetranscribe(clip.id)}
              className="px-3 py-1 rounded-md bg-white/[0.08] hover:bg-white/[0.14] text-xs text-zinc-200 transition cursor-pointer"
            >
              点击重试
            </button>
          </div>
        ) : (
          segments.map((seg, idx) => {
            const isActive = idx === activeIndex
            const selected = isSelected(idx)
            const primaryText = seg.zh || seg.text
            const showOriginal =
              !isChineseSource &&
              Boolean(seg.text) &&
              Boolean(seg.zh) &&
              seg.text.trim() !== seg.zh.trim()

            return (
              <div
                key={`${seg.id}-${idx}`}
                ref={(el) => {
                  itemRefs.current[idx] = el
                }}
                onClick={(e) => handleSegmentClick(idx, seg, e)}
                className={`group relative rounded-md px-2.5 py-1.5 border transition cursor-pointer select-none ${
                  selected
                    ? 'bg-indigo-500/15 border-indigo-500/50'
                    : isActive
                      ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary)]/40 shadow-[inset_2px_0_0_var(--accent-primary)]'
                      : 'bg-transparent border-transparent hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <span
                    className={`text-[10px] font-mono ${
                      isActive ? 'text-[var(--accent-primary)] font-semibold' : 'ui-text-muted'
                    }`}
                  >
                    {formatTime(seg.start, false)}
                  </span>

                  <button
                    onClick={(e) => makeHighlightFromSingle(seg, e)}
                    className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-700 dark:text-amber-300 text-[10px] flex items-center gap-0.5 transition cursor-pointer"
                    title="将该句设为高光切片并带入台词备注"
                  >
                    <Zap className="w-2.5 h-2.5" />
                    设为高光
                  </button>
                </div>

                {/* 醒目中文译文（或中文原文） */}
                <div
                  className={`text-[12.5px] leading-snug ${
                    isActive ? 'ui-text font-medium' : 'ui-text-sec'
                  }`}
                >
                  {primaryText}
                </div>

                {/* 非中文原片时下方展示柔和英文原文 */}
                {showOriginal && (
                  <div className="text-[11px] leading-snug ui-text-muted mt-0.5">
                    {seg.text}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* 防抢滚：底部「回到当前」悬浮按钮 */}
      {!autoFollow && segments.length > 0 && !selectionRange && (
        <button
          onClick={jumpBackToCurrent}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full ui-surface hover:bg-[var(--bg-hover)] border border-[var(--accent-primary)]/40 text-[var(--accent-primary)] text-xs shadow-lg flex items-center gap-1.5 backdrop-blur-md transition cursor-pointer"
        >
          <ArrowDownCircle className="w-3.5 h-3.5" />
          回到当前
        </button>
      )}

      {/* Shift+多选连续字幕后的一键合并转高光操作条 */}
      {selectionRange && (
        <div className="shrink-0 p-2 ui-elevated border-t border-[var(--accent-primary)]/30 flex items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--accent-primary)] font-mono">
            已选 {selectionRange[1] - selectionRange[0] + 1} 句
          </span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => makeHighlightFromSelection(true)}
              className="px-2 py-1 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-medium text-[11px] flex items-center gap-1 cursor-pointer"
            >
              <Zap className="w-3 h-3" />
              转高光(带台词)
            </button>
            <button
              onClick={() => makeHighlightFromSelection(false)}
              className="px-2 py-1 rounded ui-surface hover:bg-[var(--bg-hover)] border ui-text-sec text-[11px] cursor-pointer"
            >
              仅时间段
            </button>
          </div>
        </div>
      )}

      {/* 底部极简提示 */}
      {segments.length > 0 && !selectionRange && (
        <div className="shrink-0 px-3 py-1 border-t border-white/[0.05] text-[10px] text-zinc-600 flex items-center justify-between select-none">
          <span>单击跳转 · Shift+点击多选转高光</span>
        </div>
      )}
    </aside>
  )
}
