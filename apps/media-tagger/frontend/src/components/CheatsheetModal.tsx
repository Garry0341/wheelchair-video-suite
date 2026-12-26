import React from 'react'
import { X } from 'lucide-react'
import type { AppSettings } from '../types'
import { ACTION_META_LIST, formatBindingKeycaps } from '../utils/keybindings'

interface CheatsheetModalProps {
  settings: AppSettings
  onOpenSettings: () => void
  onClose: () => void
}

const GROUPS = [
  { key: 'playback', title: '播放与倍速' },
  { key: 'highlights', title: '高光打点' },
  { key: 'workflow', title: '评级与流转' },
  { key: 'view', title: '视图与焦点' },
] as const

export const CheatsheetModal: React.FC<CheatsheetModalProps> = ({
  settings,
  onOpenSettings,
  onClose,
}) => {
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl rounded-2xl ui-surface border shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b ui-border flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold ui-text">快捷键速查</h2>
            <span className="text-[11px] ui-text-muted">
              实时同步当前配置 · 倍速 {settings.playback.fast_forward_rate}x ·
              步进 ±{settings.playback.seek_step_sec}s
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                onClose()
                onOpenSettings()
              }}
              className="px-2.5 py-1 rounded-md ui-elevated hover:bg-[var(--bg-hover)] border text-[11px] text-[var(--accent-primary)] font-medium cursor-pointer"
            >
              自定义键位
            </button>
            <button
              onClick={onClose}
              className="p-1 rounded-md ui-text-muted hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
          {GROUPS.map((g) => {
            const items = ACTION_META_LIST.filter((m) => m.group === g.key)
            return (
              <div key={g.key} className="space-y-2">
                <div className="text-xs font-semibold text-[var(--accent-primary)] border-b ui-border pb-1">
                  {g.title}
                </div>
                <div className="space-y-1.5">
                  {items.map((item) => {
                    const caps = formatBindingKeycaps(
                      settings.keybindings[item.action]
                    )
                    return (
                      <div
                        key={item.action}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="ui-text-sec truncate">
                          {item.label}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {caps.map((c, idx) => (
                            <React.Fragment key={`${c}-${idx}`}>
                              {idx > 0 && (
                                <span className="ui-text-muted text-[10px]">
                                  +
                                </span>
                              )}
                              <kbd className="keycap">{c}</kbd>
                            </React.Fragment>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
