import React, { useEffect, useState } from 'react'
import { ArrowLeftRight, RotateCcw, X } from 'lucide-react'
import type { AppSettings, KeyAction } from '../types'
import {
  ACTION_LABEL_MAP,
  ACTION_META_LIST,
  DEFAULT_KEYBINDINGS,
  eventToBinding,
  findBindingConflict,
  formatBindingKeycaps,
} from '../utils/keybindings'

interface SettingsModalProps {
  settings: AppSettings
  onSave: (next: AppSettings) => void
  onResetAll: () => void
  onClose: () => void
}

interface ConflictState {
  action: KeyAction
  candidate: string
  conflictWith: KeyAction
}

const GROUPS: {
  key: 'playback' | 'highlights' | 'workflow' | 'view'
  title: string
  subtitle: string
}[] = [
  { key: 'playback', title: '播放与倍速', subtitle: '默认倍速、长按倍速与微调步进' },
  { key: 'highlights', title: '高光打点', subtitle: 'I / O / P 高光时间补偿与备注交互' },
  { key: 'workflow', title: '评级与流转', subtitle: '按步流程快捷键与自动跳转偏好' },
  { key: 'view', title: '视图与焦点', subtitle: '工作区布局切换与输入框快速聚焦' },
]

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onSave,
  onResetAll,
  onClose,
}) => {
  const [recordingAction, setRecordingAction] = useState<KeyAction | null>(null)
  const [conflict, setConflict] = useState<ConflictState | null>(null)

  useEffect(() => {
    if (!recordingAction) return

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()

      if (e.code === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        setRecordingAction(null)
        return
      }

      const binding = eventToBinding(e)
      if (!binding) return

      const conflictWith = findBindingConflict(
        settings.keybindings,
        recordingAction,
        binding
      )

      if (conflictWith) {
        setConflict({
          action: recordingAction,
          candidate: binding,
          conflictWith,
        })
        setRecordingAction(null)
        return
      }

      onSave({
        ...settings,
        keybindings: {
          ...settings.keybindings,
          [recordingAction]: binding,
        },
      })
      setConflict(null)
      setRecordingAction(null)
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [recordingAction, settings, onSave])

  const swapConflictBindings = () => {
    if (!conflict) return
    const prevSelf = settings.keybindings[conflict.action]
    onSave({
      ...settings,
      keybindings: {
        ...settings.keybindings,
        [conflict.action]: conflict.candidate,
        [conflict.conflictWith]: prevSelf,
      },
    })
    setConflict(null)
  }

  const resetSingleAction = (action: KeyAction) => {
    const def = DEFAULT_KEYBINDINGS[action]
    const conflictWith = findBindingConflict(settings.keybindings, action, def)
    if (conflictWith) {
      setConflict({ action, candidate: def, conflictWith })
      return
    }
    onSave({
      ...settings,
      keybindings: {
        ...settings.keybindings,
        [action]: def,
      },
    })
    setConflict(null)
  }

  const updatePlayback = (field: keyof AppSettings['playback'], val: number) =>
    onSave({ ...settings, playback: { ...settings.playback, [field]: val } })

  const updateHighlights = (field: keyof AppSettings['highlights'], val: number) =>
    onSave({ ...settings, highlights: { ...settings.highlights, [field]: val } })

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[86vh] rounded-2xl ui-surface border shadow-2xl flex flex-col overflow-hidden"
      >
        {/* 弹窗头部 */}
        <div className="px-5 py-3.5 border-b ui-border flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-semibold ui-text">系统设置与快捷键</h2>
            <p className="text-[11px] ui-text-muted mt-0.5">
              点击任意实体键帽即可录制新按键（Esc 取消）；所有更改即时写入 <code>settings.json</code>
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg ui-text-muted hover:bg-[var(--bg-hover)] transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体滚动区 */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-6">
          {/* 主题与回收站 */}
          <section className="space-y-2.5">
            <div className="flex items-baseline justify-between border-b ui-border pb-1.5">
              <h3 className="text-xs font-semibold text-[var(--accent-primary)] tracking-wide">
                外观与回收站
              </h3>
              <span className="text-[11px] ui-text-muted">外浅内黑，审片不刺眼</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <div className="p-2.5 rounded-xl ui-elevated border flex items-center justify-between">
                <span className="text-xs ui-text">界面主题</span>
                <div className="flex items-center p-0.5 rounded-lg ui-surface border">
                  <button
                    onClick={() => onSave({ ...settings, ui: { ...settings.ui, theme: 'light' } })}
                    className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                      (settings.ui?.theme || 'light') === 'light'
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'ui-text-muted'
                    }`}
                  >
                    浅色
                  </button>
                  <button
                    onClick={() => onSave({ ...settings, ui: { ...settings.ui, theme: 'dark' } })}
                    className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                      settings.ui?.theme === 'dark'
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'ui-text-muted'
                    }`}
                  >
                    深色
                  </button>
                </div>
              </div>

              <label className="p-2.5 rounded-xl ui-elevated border flex items-center justify-between">
                <span className="text-xs ui-text">回收站保留天数</span>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={settings.trash?.retention_days ?? 7}
                  onChange={(e) =>
                    onSave({
                      ...settings,
                      trash: {
                        ...settings.trash,
                        retention_days: Math.max(1, parseInt(e.target.value, 10) || 7),
                      },
                    })
                  }
                  className="w-16 h-7 px-2 rounded ui-surface border text-xs font-mono ui-text outline-none"
                />
              </label>

              <label className="p-2.5 rounded-xl ui-elevated border flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-xs ui-text">打高光自动入焦并暂停</span>
                <input
                  type="checkbox"
                  checked={settings.highlights?.auto_focus_note_and_pause ?? true}
                  onChange={(e) =>
                    onSave({
                      ...settings,
                      highlights: {
                        ...settings.highlights,
                        auto_focus_note_and_pause: e.target.checked,
                      },
                    })
                  }
                  className="w-4 h-4 accent-indigo-600 cursor-pointer"
                />
              </label>
            </div>
          </section>

          {GROUPS.map((group) => {
            const items = ACTION_META_LIST.filter((m) => m.group === group.key)
            return (
              <section key={group.key} className="space-y-2.5">
                <div className="flex items-baseline justify-between border-b ui-border pb-1.5">
                  <h3 className="text-xs font-semibold text-[var(--accent-primary)] tracking-wide">
                    {group.title}
                  </h3>
                  <span className="text-[11px] ui-text-muted">{group.subtitle}</span>
                </div>

                {group.key === 'playback' && (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 p-2.5 rounded-xl ui-elevated border">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] ui-text-sec">默认放映倍速</span>
                      <select
                        value={String(settings.playback.default_rate ?? 1.0)}
                        onChange={(e) => updatePlayback('default_rate', parseFloat(e.target.value))}
                        className="h-7 px-2 rounded-md ui-surface border text-xs font-mono ui-text outline-none cursor-pointer"
                      >
                        {[0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0, 4.0].map((r) => (
                          <option key={r} value={String(r)}>
                            {r.toFixed(r % 1 === 0 ? 1 : r === 0.75 || r === 1.25 ? 2 : 1)}x
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] ui-text-sec flex justify-between">
                        <span>长按倍速倍率</span>
                        <span className="font-mono text-[var(--accent-primary)]">
                          {settings.playback.fast_forward_rate.toFixed(1)}x
                        </span>
                      </span>
                      <input
                        type="range"
                        min={1.5}
                        max={6}
                        step={0.5}
                        value={settings.playback.fast_forward_rate}
                        onChange={(e) => updatePlayback('fast_forward_rate', parseFloat(e.target.value))}
                        className="accent-indigo-600 cursor-pointer"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] ui-text-sec flex justify-between">
                        <span>长按判定阈值</span>
                        <span className="font-mono text-[var(--accent-primary)]">
                          {settings.playback.long_press_ms}ms
                        </span>
                      </span>
                      <input
                        type="range"
                        min={120}
                        max={450}
                        step={20}
                        value={settings.playback.long_press_ms}
                        onChange={(e) => updatePlayback('long_press_ms', parseInt(e.target.value, 10))}
                        className="accent-indigo-600 cursor-pointer"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] ui-text-sec">单击步进 (秒)</span>
                      <input
                        type="number"
                        min={0.5}
                        max={30}
                        step={0.5}
                        value={settings.playback.seek_step_sec}
                        onChange={(e) =>
                          updatePlayback('seek_step_sec', Math.max(0.5, parseFloat(e.target.value) || 3))
                        }
                        className="h-7 px-2 rounded-md ui-surface border text-xs font-mono ui-text outline-none"
                      />
                    </label>
                  </div>
                )}

                {group.key === 'highlights' && (
                  <div className="grid grid-cols-3 gap-2.5 p-2.5 rounded-xl ui-elevated border">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] ui-text-sec">O 键向前延伸 (秒)</span>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        step={0.5}
                        value={settings.highlights.quick_o_before_sec}
                        onChange={(e) =>
                          updateHighlights('quick_o_before_sec', Math.max(0, parseFloat(e.target.value) || 0))
                        }
                        className="h-7 px-2 rounded-md ui-surface border text-xs font-mono ui-text outline-none"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] ui-text-sec">O 键向后延伸 (秒)</span>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        step={0.5}
                        value={settings.highlights.quick_o_after_sec}
                        onChange={(e) =>
                          updateHighlights('quick_o_after_sec', Math.max(0, parseFloat(e.target.value) || 0))
                        }
                        className="h-7 px-2 rounded-md ui-surface border text-xs font-mono ui-text outline-none"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] ui-text-sec">I 键回溯补偿 (秒)</span>
                      <input
                        type="number"
                        min={0}
                        max={15}
                        step={0.5}
                        value={settings.highlights.in_compensation_sec}
                        onChange={(e) =>
                          updateHighlights('in_compensation_sec', Math.max(0, parseFloat(e.target.value) || 0))
                        }
                        className="h-7 px-2 rounded-md ui-surface border text-xs font-mono ui-text outline-none"
                      />
                    </label>
                  </div>
                )}

                {group.key === 'workflow' && (
                  <div className="space-y-2">
                    <label className="flex items-center justify-between p-2.5 rounded-xl ui-elevated border cursor-pointer">
                      <div>
                        <div className="text-xs ui-text font-medium">切换素材时自动播放</div>
                        <div className="text-[11px] ui-text-muted">切到下一条视频自动按默认倍速开播</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.workflow.autoplay_on_switch ?? true}
                        onChange={(e) =>
                          onSave({
                            ...settings,
                            workflow: { ...settings.workflow, autoplay_on_switch: e.target.checked },
                          })
                        }
                        className="w-4 h-4 accent-indigo-600 cursor-pointer"
                      />
                    </label>
                    <label className="flex items-center justify-between p-2.5 rounded-xl ui-elevated border cursor-pointer">
                      <div>
                        <div className="text-xs ui-text font-medium">启用数字键 1~9, 0 快选前 10 个标签</div>
                        <div className="text-[11px] ui-text-muted">主键盘与小键盘均支持（1-9 对应前 9 项，0 对应第 10 项）</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.workflow.enable_digit_hotkeys ?? true}
                        onChange={(e) =>
                          onSave({
                            ...settings,
                            workflow: { ...settings.workflow, enable_digit_hotkeys: e.target.checked },
                          })
                        }
                        className="w-4 h-4 accent-indigo-600 cursor-pointer"
                      />
                    </label>
                    <label className="flex items-center justify-between p-2.5 rounded-xl ui-elevated border cursor-pointer">
                      <div>
                        <div className="text-xs ui-text font-medium">待标态标记废片后自动跳转下一条</div>
                        <div className="text-[11px] ui-text-muted">在待标队列按废片键实现秒过</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.workflow.auto_next_on_trash_in_pending}
                        onChange={(e) =>
                          onSave({
                            ...settings,
                            workflow: { ...settings.workflow, auto_next_on_trash_in_pending: e.target.checked },
                          })
                        }
                        className="w-4 h-4 accent-indigo-600 cursor-pointer"
                      />
                    </label>
                  </div>
                )}

                <div className="divide-y divide-[var(--border-subtle)] rounded-xl ui-panel border">
                  {items.map((item) => {
                    const bound = settings.keybindings[item.action]
                    const isRecording = recordingAction === item.action
                    const isDefault = bound === DEFAULT_KEYBINDINGS[item.action]
                    const rowConflict = conflict?.action === item.action ? conflict : null
                    const caps = formatBindingKeycaps(bound)

                    return (
                      <div key={item.action} className="group px-3 py-2 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-xs ui-text">{item.label}</div>
                            {item.hint && <div className="text-[10.5px] ui-text-muted">{item.hint}</div>}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {!isDefault && (
                              <button
                                onClick={() => resetSingleAction(item.action)}
                                className="opacity-0 group-hover:opacity-100 p-1 rounded ui-text-muted hover:bg-[var(--bg-hover)] transition cursor-pointer"
                                title="恢复默认"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              onClick={() => {
                                setConflict(null)
                                setRecordingAction(isRecording ? null : item.action)
                              }}
                              className="flex items-center gap-1 cursor-pointer"
                            >
                              {isRecording ? (
                                <span className="keycap keycap-recording px-3">请按下目标按键…</span>
                              ) : (
                                caps.map((c, idx) => (
                                  <React.Fragment key={`${c}-${idx}`}>
                                    {idx > 0 && <span className="ui-text-muted text-[10px]">+</span>}
                                    <kbd className="keycap hover:border-[var(--accent-primary)] transition">{c}</kbd>
                                  </React.Fragment>
                                ))
                              )}
                            </button>
                          </div>
                        </div>

                        {rowConflict && (
                          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-500/12 border border-amber-500/40 text-[11px] text-amber-800 dark:text-amber-200">
                            <span>
                              按键 <span className="font-mono font-semibold">{formatBindingKeycaps(rowConflict.candidate).join('+')}</span> 与「{ACTION_LABEL_MAP[rowConflict.conflictWith]}」冲突
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                onClick={swapConflictBindings}
                                className="px-2 py-0.5 rounded bg-amber-500 text-zinc-950 font-medium flex items-center gap-1 cursor-pointer"
                              >
                                <ArrowLeftRight className="w-3 h-3" />
                                一键互换
                              </button>
                              <button onClick={() => setConflict(null)} className="px-1.5 py-0.5 cursor-pointer">
                                忽略
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>

        {/* 底部 */}
        <div className="px-5 py-3 border-t ui-border ui-panel flex items-center justify-between shrink-0">
          <button
            onClick={() => {
              setConflict(null)
              setRecordingAction(null)
              onResetAll()
            }}
            className="px-3 py-1.5 rounded-lg ui-surface hover:bg-[var(--bg-hover)] border text-xs ui-text-sec flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            恢复全部默认
          </button>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[var(--accent-primary)] hover:opacity-90 text-white font-medium text-xs cursor-pointer"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  )
}
