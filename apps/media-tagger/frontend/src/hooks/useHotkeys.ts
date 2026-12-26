import { useEffect, useRef } from 'react'
import type { AppSettings, KeyAction } from '../types'
import {
  bindingMainCode,
  isEditableElement,
  matchKeybinding,
  numpadDigitToItemIndex,
} from '../utils/keybindings'

export interface HotkeyHandlers {
  onPlayPause: () => void
  onSeekStep: (deltaSec: number) => void
  onFastForwardStart: (rate: number) => void
  onFastForwardEnd: () => void
  onHighlightQuickO: () => void
  onHighlightIn: () => void
  onHighlightPrecise: () => void
  onHighlightEditNote: () => void
  onCancelPendingHighlight: () => boolean
  onTierHero: () => void
  onTierTrash: () => void
  onNextClip: () => void
  onPrevClip: () => void
  onSaveAndNext: () => void
  onUndo: () => void
  onToggleLibraryGrid: () => void
  onToggleTranscriptPanel: () => void
  onToggleFilmstrip: () => void
  onFocusNote: () => void
  onFocusTagInput: () => void
  onFlowNextStep: () => void
  onFlowPrevStep: () => void
  onFlowSkipStep: () => void
  onFlowDigitSelect: (slotIndex: number) => void
  onOpenSettings: () => void
  onOpenCheatsheet: () => void
  onCloseModals: () => boolean
}

export function useHotkeys(
  settings: AppSettings,
  disabled: boolean,
  viewMode: 'focus' | 'grid',
  handlers: HotkeyHandlers
) {
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers

  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const viewRef = useRef(viewMode)
  viewRef.current = viewMode

  const holdStateRef = useRef<{
    active: boolean
    isFastForwarding: boolean
    timer: number | null
    code: string
  }>({
    active: false,
    isFastForwarding: false,
    timer: null,
    code: '',
  })

  useEffect(() => {
    const clearHold = (restoreRate: boolean) => {
      const hs = holdStateRef.current
      if (hs.timer !== null) {
        window.clearTimeout(hs.timer)
        hs.timer = null
      }
      const wasFF = hs.isFastForwarding
      hs.active = false
      hs.isFastForwarding = false
      hs.code = ''
      if (restoreRate && wasFF) {
        handlersRef.current.onFastForwardEnd()
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (disabled) return
      // 输入法合成中不拦截
      if (e.isComposing || e.keyCode === 229) return

      const cfg = settingsRef.current
      const h = handlersRef.current
      const editable = isEditableElement(e.target)
      const action = matchKeybinding(e, cfg.keybindings)

      // 严格焦点隔离：在输入框内仅放行 Esc（失焦）和 Ctrl+Enter（保存并下一条）
      if (editable) {
        if (action === 'cancel_or_blur' || e.code === 'Escape') {
          e.preventDefault()
          ;(e.target as HTMLElement).blur()
          return
        }
        if (action === 'save_and_next') {
          e.preventDefault()
          ;(e.target as HTMLElement).blur()
          h.onSaveAndNext()
          return
        }
        return
      }

      if (!action) {
        // 流程模式数字键 1~9, 0（同时支持主键盘 Digit 与小键盘 Numpad）快选当前步前 10 个标签
        if (
          viewRef.current === 'focus' &&
          !e.ctrlKey &&
          !e.altKey &&
          !e.metaKey &&
          !e.shiftKey
        ) {
          // 小键盘加号（+）与回车同效：方便按完 7/8/9 后直接顺手推进下一步
          if (e.code === 'NumpadAdd') {
            e.preventDefault()
            h.onFlowNextStep()
            return
          }
          if (
            (cfg.workflow.enable_digit_hotkeys ?? true) &&
            /^(Digit|Numpad)[0-9]$/.test(e.code)
          ) {
            const digit = Number(e.code.slice(-1))
            const slotIndex = numpadDigitToItemIndex(digit)
            if (slotIndex >= 0) {
              e.preventDefault()
              h.onFlowDigitSelect(slotIndex)
            }
          }
        }
        return
      }

      // Esc 优先关闭弹窗，再取消未闭合高光
      if (action === 'cancel_or_blur') {
        e.preventDefault()
        if (h.onCloseModals()) return
        h.onCancelPendingHighlight()
        return
      }

      // 全局视图/设置类快捷键在任意视图生效
      const globalActions: KeyAction[] = [
        'toggle_library_grid',
        'open_settings',
        'open_cheatsheet',
        'undo',
      ]
      if (viewRef.current === 'grid' && !globalActions.includes(action)) {
        return
      }

      // 处理长按快进 / 短按步进状态机（默认 →）
      if (action === 'seek_forward_or_hold_fast') {
        e.preventDefault()
        if (e.repeat) return
        const hs = holdStateRef.current
        if (hs.active) return

        hs.active = true
        hs.isFastForwarding = false
        hs.code = bindingMainCode(cfg.keybindings.seek_forward_or_hold_fast)
        hs.timer = window.setTimeout(() => {
          hs.timer = null
          if (hs.active) {
            hs.isFastForwarding = true
            handlersRef.current.onFastForwardStart(cfg.playback.fast_forward_rate)
          }
        }, Math.max(80, cfg.playback.long_press_ms))
        return
      }

      // 防止按住不放触发连发误操作（除了快退和上下切素材允许按住）
      if (
        e.repeat &&
        action !== 'seek_backward' &&
        action !== 'next_clip' &&
        action !== 'prev_clip'
      ) {
        e.preventDefault()
        return
      }

      e.preventDefault()

      switch (action) {
        case 'play_pause':
          h.onPlayPause()
          break
        case 'seek_backward':
          h.onSeekStep(-Math.abs(cfg.playback.seek_step_sec))
          break
        case 'highlight_quick_o':
          h.onHighlightQuickO()
          break
        case 'highlight_in':
          h.onHighlightIn()
          break
        case 'highlight_precise':
          h.onHighlightPrecise()
          break
        case 'highlight_edit_note':
          h.onHighlightEditNote()
          break
        case 'tier_hero':
          h.onTierHero()
          break
        case 'tier_trash':
          h.onTierTrash()
          break
        case 'next_clip':
          h.onNextClip()
          break
        case 'prev_clip':
          h.onPrevClip()
          break
        case 'save_and_next':
          h.onSaveAndNext()
          break
        case 'undo':
          h.onUndo()
          break
        case 'toggle_library_grid':
          h.onToggleLibraryGrid()
          break
        case 'toggle_transcript_panel':
          h.onToggleTranscriptPanel()
          break
        case 'toggle_filmstrip':
          h.onToggleFilmstrip()
          break
        case 'focus_note':
          h.onFocusNote()
          break
        case 'focus_tag_input':
          h.onFocusTagInput()
          break
        case 'flow_next_step':
          h.onFlowNextStep()
          break
        case 'flow_prev_step':
          h.onFlowPrevStep()
          break
        case 'flow_skip_step':
          h.onFlowSkipStep()
          break
        case 'open_settings':
          h.onOpenSettings()
          break
        case 'open_cheatsheet':
          h.onOpenCheatsheet()
          break
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      const hs = holdStateRef.current
      if (!hs.active) return
      if (e.code === hs.code || e.key === 'ArrowRight') {
        const wasFF = hs.isFastForwarding
        clearHold(false)
        if (wasFF) {
          handlersRef.current.onFastForwardEnd()
        } else {
          // 按下时间小于长按阈值，判定为单击快进步进
          handlersRef.current.onSeekStep(
            Math.abs(settingsRef.current.playback.seek_step_sec)
          )
        }
      }
    }

    const onBlur = () => {
      clearHold(true)
    }

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      clearHold(true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [disabled])
}
