export type TrackName = 'a_roll' | 'b_roll' | 'music' | 'sfx' | 'notes';
export type ProjectStatus = 'draft' | 'review' | 'locked_final' | 'archived';
export type BRollCategory = 'actual' | 'virtual';
export type ShotKind = 'live_action' | 'photo' | 'cg_3d' | 'web_motion' | 'full_virtual';
export type RenderMode = null | 'static' | 'ken_burns' | 'i2v_diffusion' | '3d_render' | 'web_anim';
export type MusicSourceMode = 'existing_ost' | 'ai_gen';
export type NoteKind = 'intent' | 'review' | 'praise';

export type ActiveView =
  | { type: 'canvas'; slug: string; canvasSlug: string }
  | { type: 'new_project' }
  | { type: 'agent_hub' }
  | { type: 'sfx_library' }
  | { type: 'project_settings'; slug: string }
  | { type: 'trash' }
  | { type: 'global_settings' };

export interface AnchorRef {
  block_id: string;
  edge: 'start' | 'end';
  offset_sec: number;
}

export interface Anchor {
  mode: 'point' | 'span';
  start_ref: AnchorRef;
  end_ref: AnchorRef | null;
}

export interface MediaLink {
  asset_id: string;
  file_path: string;
  source_in: string;
  source_out: string;
  lock_level: 'strict' | 'suggest';
  status: 'ok' | 'missing' | 'unlinked';
}

export interface EmotionNode {
  id: string;
  offset_sec: number;
  energy: number;
  label: string;
  anchor_ref: AnchorRef | null;
}

export interface Block {
  id: string;
  track: TrackName;
  lane: number;
  start_sec: number;
  end_sec: number;
  text: string;
  tags: string[];
  locked: boolean;
  anchor: Anchor | null;
  payload: Record<string, any>;
}

export interface SpeechProfile {
  default_cpm: number;
  warn_min_cpm: number;
  warn_max_cpm: number;
  preset_cpm: number[];
}

export interface CanvasPrefs {
  a_roll_snap: boolean;
  px_per_sec: number;
  ui_zoom: number;
  collapsed_tracks: TrackName[];
}

export interface MediaLibraryRef {
  enabled: boolean;
  project_key: string;
  root_dir: string;
  media_db_path: string;
  transcripts_db_path: string;
  context_path: string;
  skill_path: string;
}

export interface ProjectMeta {
  id: string;
  slug: string;
  title: string;
  status: ProjectStatus;
  media_library_ref: MediaLibraryRef;
  global_style_note: string;
  speech_profile: SpeechProfile;
  canvas_prefs: CanvasPrefs;
}

export interface TimelineDoc {
  schema_version: string;
  canvas_slug: string;
  canvas_title: string;
  rev: number;
  last_writer: string;
  last_write_id: string;
  updated_at: string;
  _agent_guide?: Record<string, any>;
  project_meta: ProjectMeta;
  blocks: Block[];
}

export interface CanvasSummary {
  canvas_slug: string;
  title: string;
  block_count: number;
  rev: number;
  updated_at: string;
}

export interface ProjectSummary {
  slug: string;
  title: string;
  status: ProjectStatus;
  rev: number;
  updated_at: string;
  block_count: number;
  canvases: CanvasSummary[];
}

export interface SfxItem {
  id: string;
  short_label: string;
  ai_desc: string;
  sfx_file_path: string;
}

export interface SfxGroup {
  name: string;
  items: SfxItem[];
}

export interface SfxLibrary {
  schema_version: string;
  updated_at: string;
  groups: SfxGroup[];
}

export interface TrashItem {
  trash_id: string;
  kind: 'project' | 'canvas';
  slug: string;
  canvas_slug?: string;
  title: string;
}

export interface HistoryItem {
  filename: string;
  canvas_slug: string;
  canvas_title: string;
  rev: number;
  last_writer: string;
  updated_at: string;
  block_count: number;
}
