import type {
  AgentOverview,
  AppSettings,
  ASRQueueSnapshot,
  ClipItem,
  HealthInfo,
  LibrarySnapshot,
  ProjectItem,
  ProjectTagStep,
  TagGroup,
  TagPreset,
  TranscriptData,
  TranscriptSegment,
  TrashSnapshot,
} from './types'

declare global {
  interface Window {
    pywebview?: {
      api?: {
        select_folder: () => Promise<string | null>
        select_files: () => Promise<string[]>
        pick_directory: (title?: string) => Promise<string | null>
      }
    }
  }
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  })
  if (!res.ok) {
    let msg = `HTTP ${res.status}`
    try {
      const data = await res.json()
      if (data?.detail) msg = String(data.detail)
    } catch {
      // ignore
    }
    throw new Error(msg)
  }
  return res.json()
}

export const api = {
  health: () => req<HealthInfo>('/api/health'),

  getLibrary: (verify = false) =>
    req<LibrarySnapshot>(`/api/library?verify=${verify ? 'true' : 'false'}`),

  importMedia: (paths: string[], target_project_id?: string | null, allow_ignored = true) =>
    req<{
      added: ClipItem[]
      added_count: number
      linked_existing: number
      skipped: number
      ignored_non_video: number
      target_project_id: string
    }>('/api/library/ingest', {
      method: 'POST',
      body: JSON.stringify({ paths, target_project_id, allow_ignored }),
    }),

  verifyLibrary: () =>
    req<{ checked: number; missing_count: number; missing_ids: string[] }>(
      '/api/library/verify',
      { method: 'POST' }
    ),

  relinkRoot: (root_id: string, new_path: string) =>
    req<{ root_id: string; new_path: string; restored: number; still_missing: number }>(
      '/api/library/relink/root',
      { method: 'POST', body: JSON.stringify({ root_id, new_path }) }
    ),

  relinkFingerprint: (scan_dir: string) =>
    req<{
      matched: number
      remaining_missing: number
      details: { clip_id: string; new_path: string }[]
    }>('/api/library/relink/fingerprint', {
      method: 'POST',
      body: JSON.stringify({ scan_dir }),
    }),

  removeWatchRoot: (root_id: string, remove_clips = false) =>
    req<{ root_id: string; removed_clips: number }>(
      `/api/library/roots/${encodeURIComponent(root_id)}?remove_clips=${remove_clips}`,
      { method: 'DELETE' }
    ),

  // 项目
  createProject: (name: string, brief = '', tag_steps?: ProjectTagStep[]) =>
    req<{ project: ProjectItem; projects: ProjectItem[] }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ name, brief, tag_steps }),
    }),

  patchProject: (projectId: string, patch: Partial<Pick<ProjectItem, 'name' | 'brief' | 'tag_steps'>>) =>
    req<{ project: ProjectItem; projects: ProjectItem[] }>(
      `/api/projects/${encodeURIComponent(projectId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  deleteProject: (projectId: string) =>
    req<{ deleted_project_id: string }>(
      `/api/projects/${encodeURIComponent(projectId)}`,
      { method: 'DELETE' }
    ),

  reorderProject: (projectId: string, prev_project_id: string | null, next_project_id: string | null) =>
    req<{ projects: ProjectItem[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/reorder`,
      {
        method: 'POST',
        body: JSON.stringify({ prev_project_id, next_project_id }),
      }
    ),

  // 全局标签组词典与预设
  getTagGroupsDoc: () =>
    req<{ version: number; groups: TagGroup[]; presets: TagPreset[] }>('/api/tag-groups'),

  createTagGroup: (payload: Partial<TagGroup>) =>
    req<{ group: TagGroup; groups: TagGroup[]; presets: TagPreset[] }>('/api/tag-groups', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  patchTagGroup: (groupId: string, patch: Partial<TagGroup>) =>
    req<{ group: TagGroup; groups: TagGroup[]; presets: TagPreset[] }>(
      `/api/tag-groups/${encodeURIComponent(groupId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  deleteTagGroup: (groupId: string) =>
    req<{ deleted_group_id: string; groups: TagGroup[]; presets: TagPreset[] }>(
      `/api/tag-groups/${encodeURIComponent(groupId)}`,
      { method: 'DELETE' }
    ),

  addGroupItem: (groupId: string, name: string, desc = '') =>
    req<{ group: TagGroup; groups: TagGroup[]; presets: TagPreset[] }>(
      `/api/tag-groups/${encodeURIComponent(groupId)}/items`,
      { method: 'POST', body: JSON.stringify({ name, desc }) }
    ),

  saveTagPreset: (name: string, steps: ProjectTagStep[], desc = '') =>
    req<{ preset: TagPreset; groups: TagGroup[]; presets: TagPreset[] }>('/api/tag-presets', {
      method: 'POST',
      body: JSON.stringify({ name, steps, desc }),
    }),

  deleteTagPreset: (presetId: string) =>
    req<{ deleted_preset_id: string; groups: TagGroup[]; presets: TagPreset[] }>(
      `/api/tag-presets/${encodeURIComponent(presetId)}`,
      { method: 'DELETE' }
    ),

  // 素材
  assignClipsProject: (
    clip_ids: string[],
    target_project_id: string,
    mode: 'reference' | 'move' | 'remove',
    source_project_id?: string
  ) =>
    req<{ updated: number }>('/api/clips/assign-project', {
      method: 'POST',
      body: JSON.stringify({ clip_ids, target_project_id, mode, source_project_id }),
    }),

  patchClip: (
    clipId: string,
    patch: Partial<
      Pick<ClipItem, 'tier' | 'group_tags' | 'skipped_groups' | 'free_tags' | 'note' | 'highlights'>
    > & { project_id?: string }
  ) =>
    req<{ clip: ClipItem; projects: ProjectItem[] }>(
      `/api/clips/${encodeURIComponent(clipId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  prioritizeClip: (clipId: string) =>
    req<{ ok: boolean }>(`/api/clips/${encodeURIComponent(clipId)}/prioritize`, { method: 'POST' }),

  retranscribeClip: (clipId: string) =>
    req<{ ok: boolean }>(`/api/clips/${encodeURIComponent(clipId)}/retranscribe`, { method: 'POST' }),

  revealClip: (clipId: string) =>
    req<{ ok: boolean; path: string }>(`/api/clips/${encodeURIComponent(clipId)}/reveal`, { method: 'POST' }),

  revealPath: (path: string) =>
    req<{ ok: boolean }>('/api/reveal', { method: 'POST', body: JSON.stringify({ path }) }),

  // 双轨回收站
  getTrash: () => req<TrashSnapshot>('/api/trash'),

  moveToTrash: (
    clip_ids: string[],
    mode: 'physical_7d' | 'unlink_only',
    source_project_id?: string
  ) =>
    req<{
      moved: string[]
      blocked: { clip_id: string; file_name: string; other_projects: string[] }[]
    }>('/api/trash/move', {
      method: 'POST',
      body: JSON.stringify({ clip_ids, mode, source_project_id }),
    }),

  restoreTrash: (trash_ids: string[], bucket: 'physical' | 'unlinked') =>
    req<{ restored: string[] }>('/api/trash/restore', {
      method: 'POST',
      body: JSON.stringify({ trash_ids, bucket }),
    }),

  deleteTrashPermanent: (trash_ids: string[]) =>
    req<{ deleted: string[]; freed_bytes: number; errors: { id: string; file_name: string; error: string }[] }>(
      '/api/trash/delete-permanent',
      { method: 'POST', body: JSON.stringify({ trash_ids }) }
    ),

  // 转写队列监控
  getASRQueue: () => req<ASRQueueSnapshot>('/api/asr/queue'),
  pauseASR: () => req<HealthInfo['asr']>('/api/asr/pause', { method: 'POST' }),
  resumeASR: () => req<HealthInfo['asr']>('/api/asr/resume', { method: 'POST' }),

  // Agent 渐进索引与同构双复制
  getAgentOverview: () => req<AgentOverview>('/api/agent/overview'),
  getAgentPrompt: (projectId: string) =>
    req<{ prompt: string; stats: AgentOverview['stats_by_project'][string] }>(
      `/api/agent/prompt/${encodeURIComponent(projectId)}`
    ),
  copyAgentFiles: (projectId: string) =>
    req<{ ok: boolean; message: string }>(
      `/api/agent/copy-files/${encodeURIComponent(projectId)}`,
      { method: 'POST' }
    ),

  // 字幕与设置
  getTranscript: (clipId: string) =>
    req<TranscriptData>(`/api/clips/${encodeURIComponent(clipId)}/transcript`),

  searchTranscripts: (q: string) =>
    req<{ query: string; matches: Record<string, TranscriptSegment[]> }>(
      `/api/transcripts/search?q=${encodeURIComponent(q)}`
    ),

  getSettings: () => req<AppSettings>('/api/settings'),
  putSettings: (settings: AppSettings) =>
    req<AppSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(settings) }),
  resetSettings: () =>
    req<AppSettings>('/api/settings/reset', { method: 'POST' }),

  videoUrl: (clipId: string, hasProxy?: boolean) =>
    `/api/clips/${encodeURIComponent(clipId)}/video${hasProxy ? '?p=1' : ''}`,
  thumbUrl: (clipId: string) => `/api/clips/${encodeURIComponent(clipId)}/thumb`,
  spriteUrl: (clipId: string) => `/api/clips/${encodeURIComponent(clipId)}/sprite`,

  // 原生对话框
  nativeSelectFolder: async (): Promise<string | null> =>
    window.pywebview?.api?.select_folder ? await window.pywebview.api.select_folder() : null,
  nativeSelectFiles: async (): Promise<string[]> =>
    window.pywebview?.api?.select_files ? (await window.pywebview.api.select_files()) || [] : [],
  nativePickDirectory: async (title?: string): Promise<string | null> =>
    window.pywebview?.api?.pick_directory ? await window.pywebview.api.pick_directory(title) : null,
}
