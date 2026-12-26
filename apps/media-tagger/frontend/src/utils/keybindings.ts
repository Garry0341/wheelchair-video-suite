import type { AppSettings, KeyAction } from '../types'

export const DEFAULT_KEYBINDINGS: Record<KeyAction, string> = {
  play_pause: 'Space',
  seek_forward_or_hold_fast: 'ArrowRight',
  seek_backward: '',
  highlight_quick_o: 'KeyO',
  highlight_in: 'KeyI',
  highlight_precise: 'KeyP',
  highlight_edit_note: 'KeyM',
  cancel_or_blur: 'Escape',
  tier_hero: 'KeyY',
  tier_trash: 'KeyN',
  next_clip: 'ArrowDown',
  prev_clip: 'ArrowUp',
  save_and_next: 'Ctrl+Enter',
  undo: 'Ctrl+KeyZ',
  toggle_library_grid: 'KeyG',
  toggle_transcript_panel: 'KeyC',
  toggle_filmstrip: 'KeyF',
  focus_note: 'Slash',
  focus_tag_input: 'KeyT',
  flow_next_step: 'Enter',
  flow_prev_step: 'ArrowLeft',
  flow_skip_step: 'Tab',
  open_settings: 'Comma',
  open_cheatsheet: 'Shift+Slash',
}

export interface ActionMeta {
  action: KeyAction
  label: string
  hint?: string
  group: 'playback' | 'highlights' | 'workflow' | 'view'
}

export const ACTION_META_LIST: ActionMeta[] = [
  // 1. 播放与倍速
  { action: 'play_pause', label: '播放 / 暂停', group: 'playback' },
  {
    action: 'seek_forward_or_hold_fast',
    label: '快进 / 长按倍速快进',
    hint: '短按步进，长按切高倍速',
    group: 'playback',
  },
  { action: 'seek_backward', label: '快退步进', group: 'playback' },

  // 2. 高光打点
  {
    action: 'highlight_quick_o',
    label: '一键前后高光',
    hint: '不打断播放，自动取前后区间',
    group: 'highlights',
  },
  {
    action: 'highlight_in',
    label: '反应补偿起点',
    hint: '自动回溯补偿延迟开启高光',
    group: 'highlights',
  },
  {
    action: 'highlight_precise',
    label: '精准时间戳（开/闭）',
    hint: '有起点则闭合，无起点则开启',
    group: 'highlights',
  },
  {
    action: 'highlight_edit_note',
    label: '顺手补高光备注',
    hint: '暂停并聚焦最新高光备注框',
    group: 'highlights',
  },
  {
    action: 'cancel_or_blur',
    label: '取消未闭合 / 退出输入焦点',
    group: 'highlights',
  },

  // 3. 评级与流转
  { action: 'tier_hero', label: '标记 / 取消 超级好 ⭐', group: 'workflow' },
  { action: 'tier_trash', label: '标记 / 取消 废片 🗑️', group: 'workflow' },
  { action: 'next_clip', label: '标记已标并切下一条', group: 'workflow' },
  { action: 'prev_clip', label: '快速退回上一条', group: 'workflow' },
  { action: 'save_and_next', label: '保存并切下一条（输入框内也有效）', group: 'workflow' },
  { action: 'undo', label: '撤销上次打标/评级/删高光', group: 'workflow' },

  // 4. 视图与焦点
  { action: 'toggle_library_grid', label: '切换 打标态 / 回溯墙', group: 'view' },
  { action: 'toggle_transcript_panel', label: '折叠 / 展开 双语字幕栏', group: 'view' },
  { action: 'toggle_filmstrip', label: '折叠 / 展开 底部胶片条', group: 'view' },
  { action: 'focus_note', label: '聚焦整条自然语言备注框', group: 'view' },
  { action: 'focus_tag_input', label: '当前步新建标签（聚焦输入框）', group: 'view' },
  {
    action: 'flow_next_step',
    label: '确认当前步 / 下一步（最后一步进备注）',
    hint: '严禁自动跳步，由你确认后再推进',
    group: 'workflow',
  },
  {
    action: 'flow_prev_step',
    label: '上一步（流程回退）',
    hint: '回到上一个标签步骤修正',
    group: 'workflow',
  },
  {
    action: 'flow_skip_step',
    label: '跳过并清空本步标签',
    hint: '仅清空当前分组标签，不影响其他组',
    group: 'workflow',
  },
  { action: 'open_settings', label: '打开快捷键与参数设置', group: 'view' },
  { action: 'open_cheatsheet', label: '呼出快捷键速查浮层', group: 'view' },
]

export const ACTION_LABEL_MAP: Record<KeyAction, string> = Object.fromEntries(
  ACTION_META_LIST.map((m) => [m.action, m.label])
) as Record<KeyAction, string>

const MODIFIER_CODES = new Set([
  'ControlLeft',
  'ControlRight',
  'ShiftLeft',
  'ShiftRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
])

/** 将键盘事件转换为标准绑定字符串，例如 "Space" / "Ctrl+Enter" / "Shift+Slash"。
 * 将小键盘 NumpadEnter 统一归一化为 Enter，确保大回车与小键盘回车手感完全一致。
 */
export function eventToBinding(e: KeyboardEvent): string | null {
  if (!e.code || MODIFIER_CODES.has(e.code)) {
    return null
  }
  const normalizedCode = e.code === 'NumpadEnter' ? 'Enter' : e.code
  const parts: string[] = []
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  parts.push(normalizedCode)
  return parts.join('+')
}

/** 仅提取主按键 code（供长按 keyup 匹配） */
export function bindingMainCode(binding: string): string {
  const parts = binding.split('+')
  return parts[parts.length - 1] || binding
}

const CODE_DISPLAY_MAP: Record<string, string> = {
  Space: 'Space',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Escape: 'Esc',
  Backspace: '⌫',
  Delete: 'Del',
  Tab: 'Tab',
  ArrowRight: '→',
  ArrowLeft: '←',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Slash: '/',
  Comma: ',',
  Period: '.',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
}

/** 将标准绑定字符串转换为实体键帽展示数组（例如 "Shift+Slash" -> ["?"] 或 "Ctrl+Enter" -> ["Ctrl", "Enter"]） */
export function formatBindingKeycaps(binding: string): string[] {
  if (!binding) return ['—']
  if (binding === 'Shift+Slash') return ['?']
  const parts = binding.split('+')
  return parts.map((p) => {
    if (p === 'Ctrl' || p === 'Alt' || p === 'Shift') return p
    if (CODE_DISPLAY_MAP[p]) return CODE_DISPLAY_MAP[p]
    if (p.startsWith('Key') && p.length === 4) return p.slice(3)
    if (p.startsWith('Digit') && p.length === 6) return p.slice(5)
    return p
  })
}

export function formatBindingInline(binding: string): string {
  return formatBindingKeycaps(binding).join(' + ')
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  return false
}

/** 匹配当前键盘事件对应的 Action */
export function matchKeybinding(
  e: KeyboardEvent,
  keybindings: AppSettings['keybindings']
): KeyAction | null {
  const pressed = eventToBinding(e)
  if (!pressed) return null
  const entries = Object.entries(keybindings) as [KeyAction, string][]
  for (const [action, bound] of entries) {
    if (bound === pressed) return action
  }
  return null
}

/** 小数字键盘九宫格映射：屏幕从左上到右下（7 8 9 / 4 5 6 / 1 2 3 / 0）对应 items[0..9] */
export const ITEM_INDEX_TO_NUMPAD_LABEL = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0'] as const

/** 按键数字（0~9）反查对应的标签数组下标 items[idx] */
export function numpadDigitToItemIndex(digit: number): number {
  return ITEM_INDEX_TO_NUMPAD_LABEL.indexOf(String(digit) as (typeof ITEM_INDEX_TO_NUMPAD_LABEL)[number])
}

/** 检测冲突：返回占用相同键位的其他 Action（排除自身） */
export function findBindingConflict(
  keybindings: Record<KeyAction, string>,
  targetAction: KeyAction,
  candidateBinding: string
): KeyAction | null {
  const entries = Object.entries(keybindings) as [KeyAction, string][]
  for (const [action, bound] of entries) {
    if (action !== targetAction && bound === candidateBinding) {
      return action
    }
  }
  return null
}
