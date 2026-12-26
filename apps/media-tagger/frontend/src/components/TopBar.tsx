import React, { useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  FileUp,
  FolderOpen,
  LayoutGrid,
  PanelLeftOpen,
  PanelRight,
  PlaySquare,
  Sparkles,
} from 'lucide-react'
import type { ClipItem, ProjectItem } from '../types'
import { formatFps, formatResolution } from '../utils/format'

interface TopBarProps {
  sidebarCollapsed: boolean
  onExpandSidebar: () => void
  viewMode: 'focus' | 'grid'
  onChangeView: (mode: 'focus' | 'grid') => void
  activeProject: ProjectItem | null
  activeFolderName: string
  currentClip: ClipItem | null
  queueIndex: number
  queueTotal: number
  showTranscript: boolean
  onToggleTranscript: () => void
  onRevealClip: () => void
  onCopyLocalPrompt: () => Promise<boolean>
  onCopyIndexFiles: () => Promise<boolean>
  onOpenRoots: () => void
}

export const TopBar: React.FC<TopBarProps> = ({
  sidebarCollapsed,
  onExpandSidebar,
  viewMode,
  onChangeView,
  activeProject,
  activeFolderName,
  currentClip,
  queueIndex,
  queueTotal,
  showTranscript,
  onToggleTranscript,
  onRevealClip,
  onCopyLocalPrompt,
  onCopyIndexFiles,
  onOpenRoots,
}) => {
  const [menuOpen, setMenuOpen] = useState(false)
  const [copiedFlag, setCopiedFlag] = useState<'none' | 'prompt' | 'files'>('none')

  const resBadge = currentClip
    ? formatResolution(currentClip.meta.width, currentClip.meta.height)
    : ''
  const fpsBadge = currentClip ? formatFps(currentClip.meta.fps) : ''

  return (
    <header
      className="h-12 shrink-0 border-b ui-panel px-3.5 flex items-center justify-between gap-3 select-none"
      onClick={() => setMenuOpen(false)}
    >
      {/* 左侧：侧栏展开 + 面包屑 + 当前文件名 + 紧贴的 📁 定位按钮 + 硬指标徽章 */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        {sidebarCollapsed && (
          <button
            onClick={onExpandSidebar}
            className="w-8 h-8 rounded-lg hover:bg-[var(--bg-hover)] ui-text-sec flex items-center justify-center shrink-0 cursor-pointer"
            title="展开左侧栏"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        <div className="flex items-center gap-1.5 min-w-0 text-[13px]">
          <span className="ui-text-muted truncate max-w-[140px]">
            {activeProject?.name || '默认项目'}
          </span>
          <span className="ui-text-muted opacity-50">/</span>
          <span className="ui-text-sec truncate max-w-[120px]">
            {activeFolderName || '全部素材'}
          </span>
        </div>

        {viewMode === 'focus' && currentClip && (
          <>
            <span className="ui-text-muted opacity-40">/</span>
            <span
              className="text-[13px] font-mono ui-text font-medium truncate max-w-[260px]"
              title={currentClip.rel_path}
            >
              {currentClip.file_name}
            </span>
            <button
              onClick={onRevealClip}
              className="w-7 h-7 rounded-md hover:bg-[var(--bg-hover)] ui-text-sec hover:ui-text flex items-center justify-center shrink-0 cursor-pointer transition"
              title="在系统文件资源管理器中打开并选中原视频"
            >
              <FolderOpen className="w-4 h-4" />
            </button>

            {resBadge && (
              <span className="px-2 py-0.5 text-[11px] font-mono rounded-md ui-elevated ui-text-sec border shrink-0">
                {resBadge}
                {fpsBadge ? ` · ${fpsBadge}` : ''}
              </span>
            )}

            {currentClip.meta.codec && (
              <span className="px-1.5 py-0.5 text-[11px] font-mono uppercase rounded-md ui-elevated ui-text-muted shrink-0 hidden xl:inline">
                {currentClip.meta.codec}
              </span>
            )}

            {currentClip.has_proxy && (
              <span
                className="px-1.5 py-0.5 text-[11px] font-mono rounded-md bg-sky-500/12 text-sky-600 dark:text-sky-300 border border-sky-500/25 shrink-0"
                title="已自动启用 H.264 流畅预览代理（数据库保留原片路径）"
              >
                PROXY
              </span>
            )}

            {currentClip.missing && (
              <button
                onClick={onOpenRoots}
                className="px-2 py-0.5 text-xs rounded-md bg-red-500/12 text-red-600 dark:text-red-300 border border-red-500/30 flex items-center gap-1 cursor-pointer shrink-0"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                离线·重连
              </button>
            )}
          </>
        )}
      </div>

      {/* 右侧：视图切换 + 进度 + 复制提示词▾ + 字幕栏开关 */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="flex items-center p-0.5 rounded-lg ui-elevated border">
          <button
            onClick={() => onChangeView('focus')}
            className={`h-7.5 px-2.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
              viewMode === 'focus'
                ? 'ui-surface ui-text shadow-xs border'
                : 'ui-text-muted hover:ui-text'
            }`}
          >
            <PlaySquare className="w-3.5 h-3.5" />
            打标
          </button>
          <button
            onClick={() => onChangeView('grid')}
            className={`h-7.5 px-2.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
              viewMode === 'grid'
                ? 'ui-surface ui-text shadow-xs border'
                : 'ui-text-muted hover:ui-text'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            回溯墙
          </button>
        </div>

        <span className="px-2.5 h-8 rounded-lg ui-elevated border text-xs font-mono ui-text-sec flex items-center">
          {queueTotal > 0 ? `${queueIndex + 1} / ${queueTotal}` : '0 / 0'}
        </span>

        {/* 同构双轨复制菜单 */}
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className={`h-8 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
              copiedFlag !== 'none'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary)]/30 text-[var(--accent-primary)] hover:opacity-90'
            }`}
          >
            {copiedFlag !== 'none' ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {copiedFlag === 'prompt'
                ? '已复制指令'
                : copiedFlag === 'files'
                  ? '已复制文件'
                  : '复制提示词'}
            </span>
            <ChevronDown className="w-3 h-3 opacity-70" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-full mt-1.5 z-50 w-60 rounded-xl ui-surface border shadow-xl p-1 text-xs">
              <button
                onClick={async () => {
                  setMenuOpen(false)
                  if (await onCopyLocalPrompt()) {
                    setCopiedFlag('prompt')
                    window.setTimeout(() => setCopiedFlag('none'), 1800)
                  }
                }}
                className="w-full px-3 py-2 rounded-lg text-left ui-text hover:bg-[var(--bg-hover)] flex items-start gap-2 cursor-pointer"
              >
                <Copy className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium">复制本地 Agent 指令</div>
                  <div className="text-[11px] ui-text-muted mt-0.5">
                    贴给 Codex / Claude Code 读盘协作
                  </div>
                </div>
              </button>
              <button
                onClick={async () => {
                  setMenuOpen(false)
                  if (await onCopyIndexFiles()) {
                    setCopiedFlag('files')
                    window.setTimeout(() => setCopiedFlag('none'), 1800)
                  }
                }}
                className="w-full px-3 py-2 rounded-lg text-left ui-text hover:bg-[var(--bg-hover)] flex items-start gap-2 cursor-pointer"
              >
                <FileUp className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium">复制索引文件（网页版粘贴）</div>
                  <div className="text-[11px] ui-text-muted mt-0.5">
                    将 AGENTS.md 与 INDEX.md 写入剪贴板
                  </div>
                </div>
              </button>
            </div>
          )}
        </div>

        {viewMode === 'focus' && (
          <button
            onClick={onToggleTranscript}
            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition cursor-pointer ${
              showTranscript
                ? 'bg-[var(--bg-active)] ui-text ui-border'
                : 'ui-elevated ui-text-muted hover:ui-text'
            }`}
            title="折叠 / 展开双语字幕栏 (C)"
          >
            <PanelRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </header>
  )
}
