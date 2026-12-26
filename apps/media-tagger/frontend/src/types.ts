export type ClipStatus = 'pending' | 'tagged'
export type ClipTier = 'normal' | 'hero' | 'trash'
export type TranscriptStatus = 'pending' | 'processing' | 'done' | 'no_speech' | 'error'

export interface WatchRoot {
  id: string
  path: string
}

export interface ClipMeta {
  duration: number
  width: number
  height: number
  fps: number
  codec: string
  pix_fmt: string
  file_size: number
}

export interface HighlightItem {
  id: string
  start: number
  end: number
  note: string
}

export interface AIUsageRecord {
  clip_id: string
  deliverable: string
  used_range?: [number, number]
  role?: string
  note?: string
  ts?: string
}

export interface ClipItem {
  id: string
  root_id: string
  rel_path: string
  file_name: string
  project_ids: string[]
  status: ClipStatus
  tier: ClipTier
  missing: boolean
  meta: ClipMeta
  group_tags: Record<string, string[]>
  skipped_groups: string[]
  free_tags: string[]
  note: string
  highlights: HighlightItem[]
  transcript_status: TranscriptStatus
  transcript_lang: string
  transcript_path: string
  // 运行时附加
  has_sprite?: boolean
  has_thumb?: boolean
  has_proxy?: boolean
  tagged_by_project?: Record<string, boolean>
  ai_usage?: AIUsageRecord[]
}

export interface TagGroupItem {
  id: string
  name: string
  desc: string
}

export interface TagGroup {
  id: string
  name: string
  desc: string
  selection_mode: 'single' | 'multi'
  default_inherit: boolean
  items: TagGroupItem[]
}

export interface ProjectTagStep {
  group_id: string
  inherit: boolean
}

export interface TagPreset {
  id: string
  name: string
  desc: string
  steps: ProjectTagStep[]
}

export interface ProjectItem {
  id: string
  name: string
  brief: string
  created_at: number
  sort_ts: number
  tag_steps: ProjectTagStep[]
}

export interface TrashSummary {
  physical_count: number
  physical_bytes: number
  unlinked_count: number
  expired_count: number
  retention_days: number
}

export interface TrashItem {
  id: string
  clip_id: string
  file_name: string
  abs_path: string
  file_size: number
  trashed_at: number
  mode: 'physical_7d' | 'unlink_only'
  days_remaining?: number
  is_expired?: boolean
  has_sprite?: boolean
  has_thumb?: boolean
  clip_data?: ClipItem
}

export interface TrashSnapshot {
  retention_days: number
  auto_clean_after_overdue_days: number
  physical: TrashItem[]
  physical_bytes: number
  unlinked: TrashItem[]
}

export interface LibrarySnapshot {
  version: number
  data_dir: string
  watch_roots: WatchRoot[]
  projects: ProjectItem[]
  tag_groups: TagGroup[]
  tag_presets: TagPreset[]
  clips: ClipItem[]
  trash_summary: TrashSummary
}

export interface TranscriptSegment {
  id: number
  start: number
  end: number
  text: string
  zh: string
}

export interface TranscriptData {
  clip_id: string
  status: TranscriptStatus
  language: string
  segments: TranscriptSegment[]
}

export type KeyAction =
  | 'play_pause'
  | 'seek_forward_or_hold_fast'
  | 'seek_backward'
  | 'highlight_quick_o'
  | 'highlight_in'
  | 'highlight_precise'
  | 'highlight_edit_note'
  | 'cancel_or_blur'
  | 'tier_hero'
  | 'tier_trash'
  | 'next_clip'
  | 'prev_clip'
  | 'save_and_next'
  | 'undo'
  | 'toggle_library_grid'
  | 'toggle_transcript_panel'
  | 'toggle_filmstrip'
  | 'focus_note'
  | 'focus_tag_input'
  | 'flow_next_step'
  | 'flow_prev_step'
  | 'flow_skip_step'
  | 'open_settings'
  | 'open_cheatsheet'

export interface AppSettings {
  ui: {
    theme: 'light' | 'dark'
  }
  playback: {
    default_rate: number
    fast_forward_rate: number
    long_press_ms: number
    seek_step_sec: number
  }
  highlights: {
    quick_o_before_sec: number
    quick_o_after_sec: number
    in_compensation_sec: number
    auto_focus_note_and_pause: boolean
  }
  workflow: {
    auto_next_on_trash_in_pending: boolean
    inherit_tags_on_next: boolean
    autoplay_on_switch: boolean
    enable_digit_hotkeys: boolean
    last_clip_id: string
    last_project_id: string
  }
  trash: {
    retention_days: number
    auto_clean_after_overdue_days: number
  }
  keybindings: Record<KeyAction, string>
}

export type MainPage =
  | 'tagger'
  | 'new_project'
  | 'project_config'
  | 'vault'
  | 'agent_hub'
  | 'tag_library'
  | 'asr_queue'
  | 'roots'
  | 'trash'

export interface HealthInfo {
  ok: boolean
  data_dir: string
  asr: {
    model: string
    device: string
    compute_type: string
    active_clip: string | null
    queued_count: number
    paused?: boolean
    error: string
  }
}

export interface ASRQueueSnapshot {
  engine: HealthInfo['asr']
  paused: boolean
  active_clip_id: string | null
  active_elapsed_sec: number
  queued_ids: string[]
}

export interface AgentOverview {
  agents_md: string
  project_indexes: string[]
  stats_by_project: Record<
    string,
    {
      total: number
      tagged_valid: number
      hero: number
      normal: number
      highlights: number
      trash: number
      pending: number
    }
  >
  usage_rows: AIUsageRecord[]
}
