import type { HistoryItem, ProjectSummary, SfxLibrary, TimelineDoc, TrashItem } from '../types';

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      msg = typeof err.detail === 'string' ? err.detail : err.detail?.message || JSON.stringify(err.detail);
    } catch {
      // ignore
    }
    const e = new Error(msg) as Error & { status?: number };
    e.status = res.status;
    throw e;
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => req<{ ok: boolean; backend_port: number; workspace_dir: string; auth_enabled: boolean }>('/api/health'),

  // 项目与多画布
  listProjects: () => req<{ projects: ProjectSummary[] }>('/api/projects'),

  createProject: (payload: {
    title: string;
    slug?: string;
    clone_from?: string;
    media_library_ref?: Record<string, any>;
    raw_script?: string;
  }) =>
    req<TimelineDoc>('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  updateMeta: (slug: string, patch: Record<string, any>) =>
    req<{ project_meta: any }>(`/api/projects/${slug}/meta`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),

  deleteProject: (slug: string, mode: 'unlink' | 'trash' = 'trash') =>
    req<{ ok: boolean }>(`/api/projects/${slug}?mode=${mode}`, { method: 'DELETE' }),

  createCanvas: (slug: string, payload: { title: string; canvas_slug?: string; clone_from?: string }) =>
    req<TimelineDoc>(`/api/projects/${slug}/canvases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  renameCanvas: (slug: string, canvasSlug: string, title: string) =>
    req<TimelineDoc>(`/api/projects/${slug}/canvases/${canvasSlug}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    }),

  deleteCanvas: (slug: string, canvasSlug: string) =>
    req<{ ok: boolean }>(`/api/projects/${slug}/canvases/${canvasSlug}`, { method: 'DELETE' }),

  // 时间轴画布级读写
  getTimeline: (slug: string, canvasSlug: string) =>
    req<TimelineDoc>(`/api/projects/${slug}/canvases/${canvasSlug}/timeline`),

  putTimeline: (slug: string, canvasSlug: string, doc: TimelineDoc, expectedRev?: number) =>
    req<TimelineDoc>(`/api/projects/${slug}/canvases/${canvasSlug}/timeline`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(expectedRev != null ? { 'If-Match': String(expectedRev) } : {}),
      },
      body: JSON.stringify(doc),
    }),

  validateCanvas: (slug: string, canvasSlug: string) =>
    req<{ ok: boolean; block_count: number; issues: { level: string; block_id: string; message: string }[] }>(
      `/api/projects/${slug}/canvases/${canvasSlug}/validate`,
      { method: 'POST' },
    ),

  applyCloud: (slug: string, canvasSlug: string, raw_text: string, mode: 'merge' | 'new_canvas' = 'merge', new_canvas_title?: string) =>
    req<{
      rev: number;
      canvas_slug: string;
      added_count: number;
      updated_count: number;
      protected_locked_count: number;
      protected_locked_ids: string[];
      doc: TimelineDoc;
    }>(`/api/projects/${slug}/canvases/${canvasSlug}/apply-cloud`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw_text, mode, new_canvas_title }),
    }),

  // 原始文稿 & 历史
  getRawScript: (slug: string) => req<{ slug: string; content: string }>(`/api/projects/${slug}/raw-script`),
  putRawScript: (slug: string, content: string) =>
    req<{ ok: boolean }>(`/api/projects/${slug}/raw-script`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    }),

  listHistory: (slug: string) => req<{ items: HistoryItem[] }>(`/api/projects/${slug}/history`),
  restoreHistory: (slug: string, filename: string, canvasSlug?: string) =>
    req<TimelineDoc>(`/api/projects/${slug}/history/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, canvas_slug: canvasSlug }),
    }),

  // 回收站 & 全局设置
  listTrash: () => req<{ items: TrashItem[] }>('/api/trash'),
  restoreTrash: (trashId: string) => req<{ ok: boolean }>(`/api/trash/${encodeURIComponent(trashId)}/restore`, { method: 'POST' }),
  purgeTrash: (trashId: string) => req<{ ok: boolean }>(`/api/trash/${encodeURIComponent(trashId)}`, { method: 'DELETE' }),

  getWorkspaceConfig: () =>
    req<{ default_cpm: number; default_px_per_sec: number; workspace_dir: string; backend_port: number; auth_enabled: boolean }>(
      '/api/workspace/config',
    ),
  patchWorkspaceConfig: (patch: Record<string, any>) =>
    req<any>('/api/workspace/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),

  // 音效库
  getSfxLibrary: () => req<SfxLibrary>('/api/sfx-library'),
  saveSfxLibrary: (lib: SfxLibrary) =>
    req<SfxLibrary>('/api/sfx-library', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lib),
    }),
  addSfxItem: (payload: { group_name: string; short_label: string; ai_desc: string; sfx_file_path?: string }) =>
    req<{ item: any; library: SfxLibrary }>('/api/sfx-library/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  // 音频与提示词
  linkAudio: (slug: string, canvasSlug: string, block_id: string, file_path: string) =>
    req<{ ok: boolean; audio_file_path: string; rev: number }>(`/api/projects/${slug}/canvases/${canvasSlug}/audio-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ block_id, file_path }),
    }),

  getMusicPrompt: (slug: string, canvasSlug: string, block_id: string) =>
    req<{ prompt: string; estimated_tokens: number; duration_sec: number }>(
      `/api/projects/${slug}/canvases/${canvasSlug}/exports/music-prompt?block_id=${encodeURIComponent(block_id)}&target=llm`,
    ),

  getPromptBridge: (slug: string, canvasSlug: string, mode: 'local' | 'cloud', template: string, selectedIds: string[]) =>
    req<{
      mode: string;
      template: string;
      template_title: string;
      item_count: number;
      estimated_tokens: number;
      should_export_md: boolean;
      exported_md_path?: string;
      prompt: string;
    }>(
      `/api/projects/${slug}/canvases/${canvasSlug}/exports/prompt-bridge?mode=${mode}&template=${encodeURIComponent(template)}&selected_ids=${encodeURIComponent(selectedIds.join(','))}`,
    ),

  audioStreamUrl: (slug: string, canvasSlug: string, block_id: string) =>
    `/api/projects/${slug}/canvases/${canvasSlug}/audio-stream?block_id=${encodeURIComponent(block_id)}`,

  wsGlobalUrl: () => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/api/ws`;
  },
};
