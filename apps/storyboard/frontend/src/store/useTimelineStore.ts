import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { toast } from 'sonner';
import type { ActiveView, Block, ProjectSummary, SfxLibrary, TimelineDoc, TrackName, TrashItem } from '../types';
import { api } from '../lib/api';
import { applyAnchorsFromARoll, resolveAllTracksMutualExclusion, snapARollTrack } from '../lib/layout';
import { uuidv4 } from '../lib/utils';

interface ExternalConflict {
  rev: number;
  summary: string;
}

interface TimelineState {
  projects: ProjectSummary[];
  trashItems: TrashItem[];
  activeView: ActiveView;
  currentSlug: string | null;
  currentCanvasSlug: string | null;
  doc: TimelineDoc | null;
  sfxLibrary: SfxLibrary | null;
  selectedIds: string[];
  editingBlockId: string | null;
  sidebarOpen: boolean;
  saving: boolean;
  lastSavedAt: string | null;

  undoStack: TimelineDoc[];
  redoStack: TimelineDoc[];
  stashedRedo: TimelineDoc | null;

  externalConflict: ExternalConflict | null;

  playheadSec: number;
  isPlaying: boolean;
  activeAudioBlockId: string | null;

  toggleSidebar: () => void;
  setActiveView: (view: ActiveView) => void;
  setSelectedIds: (ids: string[]) => void;
  toggleSelectId: (id: string, multi: boolean) => void;
  setEditingBlockId: (id: string | null) => void;
  setPlayheadSec: (sec: number) => void;
  setPlaying: (playing: boolean, blockId?: string | null) => void;

  bootstrap: () => Promise<void>;
  refreshProjects: () => Promise<void>;
  refreshTrash: () => Promise<void>;
  openCanvas: (slug: string, canvasSlug: string) => Promise<void>;
  createProject: (payload: { title: string; media_library_ref?: Record<string, any>; raw_script?: string }) => Promise<void>;
  deleteProject: (slug: string) => Promise<void>;
  createCanvas: (slug: string, title: string, cloneFrom?: string) => Promise<void>;
  renameCanvas: (slug: string, canvasSlug: string, title: string) => Promise<void>;
  deleteCanvas: (slug: string, canvasSlug: string) => Promise<void>;
  updateMeta: (slug: string, patch: Record<string, any>) => Promise<void>;

  mutateDoc: (
    recipe: (draft: TimelineDoc) => void,
    opts?: { recordUndo?: boolean; save?: boolean; activeIds?: string[]; skipResolve?: boolean },
  ) => void;
  commitUndoSnapshot: (beforeDoc: TimelineDoc) => void;
  undo: () => void;
  redo: () => void;
  swapWithStashedRedo: () => void;
  saveNow: () => Promise<void>;

  toggleTrackCollapsed: (track: TrackName) => void;
  collapseGapAt: (gapStartSec: number, gapDuration: number) => void;
  deleteSelected: () => void;
  duplicateSelected: () => void;

  handleExternalUpdate: (msg: {
    slug: string;
    canvas_slug?: string;
    rev: number;
    last_writer: string;
    last_write_id: string;
    summary: string;
  }) => Promise<void>;
  acceptExternalUpdate: () => Promise<void>;
  dismissExternalUpdate: () => void;

  setSfxLibrary: (lib: SfxLibrary) => void;
  addSfxItem: (group_name: string, short_label: string, ai_desc: string, sfx_file_path?: string) => Promise<any>;
  replaceDocFromServer: (doc: TimelineDoc, recordUndo?: boolean) => void;
}

const cloneDoc = (doc: TimelineDoc): TimelineDoc => JSON.parse(JSON.stringify(doc));
let saveTimer: number | null = null;
// 模块级防回环集合（彻底移出 Immer 管理的 Zustand state）
const sentWriteIds = new Set<string>();

export const useTimelineStore = create<TimelineState>()(
  immer((set, get) => ({
    projects: [],
    trashItems: [],
    activeView: { type: 'new_project' },
    currentSlug: null,
    currentCanvasSlug: null,
    doc: null,
    sfxLibrary: null,
    selectedIds: [],
    editingBlockId: null,
    sidebarOpen: true,
    saving: false,
    lastSavedAt: null,

    undoStack: [],
    redoStack: [],
    stashedRedo: null,

    externalConflict: null,

    playheadSec: 0,
    isPlaying: false,
    activeAudioBlockId: null,

    toggleSidebar: () => set((s) => { s.sidebarOpen = !s.sidebarOpen; }),
    setActiveView: (view) => set({ activeView: view, editingBlockId: null }),
    setSelectedIds: (ids) => set({ selectedIds: ids }),

    toggleSelectId: (id, multi) =>
      set((s) => {
        if (!multi) {
          s.selectedIds = [id];
        } else if (s.selectedIds.includes(id)) {
          s.selectedIds = s.selectedIds.filter((x) => x !== id);
        } else {
          s.selectedIds.push(id);
        }
      }),

    setEditingBlockId: (id) => set({ editingBlockId: id }),
    setPlayheadSec: (sec) => set({ playheadSec: Math.max(0, sec) }),
    setPlaying: (playing, blockId) =>
      set((s) => {
        s.isPlaying = playing;
        if (blockId !== undefined) s.activeAudioBlockId = blockId;
      }),

    bootstrap: async () => {
      try {
        const [{ projects }, sfx, { items: trashItems }] = await Promise.all([
          api.listProjects(),
          api.getSfxLibrary(),
          api.listTrash(),
        ]);
        set({ projects, sfxLibrary: sfx, trashItems });
        if (projects.length > 0 && projects[0].canvases.length > 0) {
          await get().openCanvas(projects[0].slug, projects[0].canvases[0].canvas_slug);
        } else {
          set({ activeView: { type: 'new_project' } });
        }
      } catch (e: any) {
        toast.error(`初始化失败：${e.message}`);
      }
    },

    refreshProjects: async () => {
      const { projects } = await api.listProjects();
      set({ projects });
    },

    refreshTrash: async () => {
      const { items } = await api.listTrash();
      set({ trashItems: items });
    },

    openCanvas: async (slug, canvasSlug) => {
      const doc = await api.getTimeline(slug, canvasSlug);
      resolveAllTracksMutualExclusion(doc.blocks);
      set({
        currentSlug: slug,
        currentCanvasSlug: canvasSlug,
        activeView: { type: 'canvas', slug, canvasSlug },
        doc,
        selectedIds: [],
        editingBlockId: null,
        undoStack: [],
        redoStack: [],
        stashedRedo: null,
        externalConflict: null,
        playheadSec: 0,
        isPlaying: false,
      });
    },

    createProject: async (payload) => {
      const doc = await api.createProject(payload);
      await get().refreshProjects();
      await get().openCanvas(doc.project_meta.slug, doc.canvas_slug);
      toast.success(`已创建项目「${payload.title}」`);
    },

    deleteProject: async (slug) => {
      await api.deleteProject(slug, 'trash');
      await Promise.all([get().refreshProjects(), get().refreshTrash()]);
      const rest = get().projects;
      if (get().currentSlug === slug) {
        if (rest.length > 0 && rest[0].canvases.length > 0) {
          await get().openCanvas(rest[0].slug, rest[0].canvases[0].canvas_slug);
        } else {
          set({ currentSlug: null, currentCanvasSlug: null, doc: null, activeView: { type: 'new_project' } });
        }
      }
      toast.success('项目已移入回收站');
    },

    createCanvas: async (slug, title, cloneFrom) => {
      const doc = await api.createCanvas(slug, { title, clone_from: cloneFrom });
      await get().refreshProjects();
      await get().openCanvas(slug, doc.canvas_slug);
      toast.success(`已新建画布「${doc.canvas_title}」`);
    },

    renameCanvas: async (slug, canvasSlug, title) => {
      const updated = await api.renameCanvas(slug, canvasSlug, title);
      await get().refreshProjects();
      set((s) => {
        if (s.doc && s.currentSlug === slug && s.currentCanvasSlug === canvasSlug) {
          s.doc.canvas_title = updated.canvas_title;
          s.doc.rev = updated.rev;
        }
      });
      toast.success(`已重命名为「${updated.canvas_title}」`);
    },

    deleteCanvas: async (slug, canvasSlug) => {
      await api.deleteCanvas(slug, canvasSlug);
      await Promise.all([get().refreshProjects(), get().refreshTrash()]);
      const proj = get().projects.find((p) => p.slug === slug);
      if (get().currentSlug === slug && get().currentCanvasSlug === canvasSlug) {
        if (proj && proj.canvases.length > 0) {
          await get().openCanvas(slug, proj.canvases[0].canvas_slug);
        } else {
          set({ doc: null, currentCanvasSlug: null, activeView: { type: 'project_settings', slug } });
        }
      }
      toast.success('画布已移入回收站');
    },

    updateMeta: async (slug, patch) => {
      const updated = await api.updateMeta(slug, patch);
      set((s) => {
        if (s.doc && s.currentSlug === slug) {
          s.doc.project_meta = updated.project_meta;
        }
      });
      await get().refreshProjects();
    },

    mutateDoc: (recipe, opts = {}) => {
      const { recordUndo = true, save = true, activeIds, skipResolve = false } = opts;
      const prevDoc = get().doc;
      if (!prevDoc) return;
      const snapshot = cloneDoc(prevDoc);

      set((s) => {
        if (!s.doc) return;
        if (recordUndo) {
          s.undoStack.push(snapshot);
          if (s.undoStack.length > 60) s.undoStack.shift();
          if (s.redoStack.length > 0) {
            s.stashedRedo = s.redoStack[0];
            s.redoStack = [];
          }
        }
        recipe(s.doc as TimelineDoc);
        if (s.doc.project_meta.canvas_prefs.a_roll_snap) {
          snapARollTrack(s.doc.blocks);
        }
        applyAnchorsFromARoll(s.doc.blocks);
        if (!skipResolve) {
          resolveAllTracksMutualExclusion(s.doc.blocks, activeIds);
        }
      });

      if (save) {
        if (saveTimer) window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => {
          get().saveNow();
        }, 320);
      }
    },

    commitUndoSnapshot: (beforeDoc) => {
      set((s) => {
        s.undoStack.push(cloneDoc(beforeDoc));
        if (s.undoStack.length > 60) s.undoStack.shift();
        if (s.redoStack.length > 0) {
          s.stashedRedo = s.redoStack[0];
          s.redoStack = [];
        }
      });
    },

    undo: () => {
      const { undoStack, doc } = get();
      if (!doc || undoStack.length === 0) return;
      const currentSnap = cloneDoc(doc);
      const prevSnap = undoStack[undoStack.length - 1];
      set((s) => {
        s.undoStack.pop();
        s.redoStack.push(currentSnap);
        s.doc = prevSnap;
      });
      get().saveNow();
    },

    redo: () => {
      const { redoStack, doc } = get();
      if (!doc || redoStack.length === 0) return;
      const currentSnap = cloneDoc(doc);
      const nextSnap = redoStack[redoStack.length - 1];
      set((s) => {
        s.redoStack.pop();
        s.undoStack.push(currentSnap);
        s.doc = nextSnap;
      });
      get().saveNow();
    },

    swapWithStashedRedo: () => {
      const { stashedRedo, doc } = get();
      if (!doc || !stashedRedo) return;
      const currentSnap = cloneDoc(doc);
      set((s) => {
        s.undoStack.push(currentSnap);
        s.stashedRedo = currentSnap;
        s.doc = cloneDoc(stashedRedo);
        s.redoStack = [];
      });
      toast.info('已切回被覆盖的上一版分支');
      get().saveNow();
    },

    saveNow: async () => {
      const { currentSlug, currentCanvasSlug, doc } = get();
      if (!currentSlug || !currentCanvasSlug || !doc) return;
      const writeId = uuidv4();
      const payload: TimelineDoc = {
        ...cloneDoc(doc),
        last_writer: 'ui',
        last_write_id: writeId,
      };
      sentWriteIds.add(writeId);
      if (sentWriteIds.size > 40) {
        const first = sentWriteIds.values().next().value;
        if (first) sentWriteIds.delete(first);
      }

      set({ saving: true });
      try {
        const saved = await api.putTimeline(currentSlug, currentCanvasSlug, payload);
        set((s) => {
          s.saving = false;
          s.lastSavedAt = new Date().toLocaleTimeString();
          if (s.doc && s.currentSlug === currentSlug && s.currentCanvasSlug === currentCanvasSlug) {
            s.doc.rev = saved.rev;
            s.doc.last_write_id = saved.last_write_id;
          }
        });
      } catch (e: any) {
        set({ saving: false });
        toast.error(`保存失败：${e.message}`);
      }
    },

    toggleTrackCollapsed: (track) => {
      get().mutateDoc((draft) => {
        const list = draft.project_meta.canvas_prefs.collapsed_tracks || [];
        if (list.includes(track)) {
          draft.project_meta.canvas_prefs.collapsed_tracks = list.filter((t) => t !== track);
        } else {
          draft.project_meta.canvas_prefs.collapsed_tracks = [...list, track];
        }
      });
    },

    collapseGapAt: (gapStartSec, gapDuration) => {
      get().mutateDoc((draft) => {
        for (const b of draft.blocks) {
          if (b.track === 'a_roll' && b.start_sec >= gapStartSec - 0.05) {
            b.start_sec = Math.max(0, Math.round((b.start_sec - gapDuration) * 100) / 100);
            b.end_sec = Math.max(b.start_sec + 0.4, Math.round((b.end_sec - gapDuration) * 100) / 100);
          }
        }
      });
      toast.success(`已合缝消除 ${gapDuration.toFixed(1)}s 空白`);
    },

    deleteSelected: () => {
      const { selectedIds, doc } = get();
      if (!doc || selectedIds.length === 0) return;
      const locked = doc.blocks.filter((b) => selectedIds.includes(b.id) && b.locked);
      if (locked.length > 0) {
        toast.warning(`已跳过 ${locked.length} 张「AI 禁改」锁定卡片`);
      }
      get().mutateDoc((draft) => {
        draft.blocks = draft.blocks.filter((b) => !selectedIds.includes(b.id) || b.locked);
      });
      set({ selectedIds: [] });
    },

    duplicateSelected: () => {
      const { selectedIds, doc } = get();
      if (!doc || selectedIds.length === 0) return;
      const newIds: string[] = [];
      get().mutateDoc((draft) => {
        const targets = draft.blocks.filter((b) => selectedIds.includes(b.id));
        for (const t of targets) {
          const nid = `blk_${t.track[0]}_${Math.random().toString(36).slice(2, 7)}`;
          newIds.push(nid);
          const copy: Block = JSON.parse(JSON.stringify(t));
          copy.id = nid;
          copy.locked = false;
          copy.anchor = null;
          copy.start_sec = Math.round((t.start_sec + 1.5) * 100) / 100;
          copy.end_sec = Math.round((t.end_sec + 1.5) * 100) / 100;
          draft.blocks.push(copy);
        }
      });
      set({ selectedIds: newIds });
      toast.success(`已复制 ${newIds.length} 张卡片`);
    },

    handleExternalUpdate: async (msg) => {
      if (msg.last_write_id && sentWriteIds.has(msg.last_write_id)) return;
      // 左侧树始终刷新（兼容外部 Agent 新建自定义画布）
      await get().refreshProjects();
      const { currentSlug, currentCanvasSlug, doc } = get();
      if (!doc || msg.slug !== currentSlug || (msg.canvas_slug && msg.canvas_slug !== currentCanvasSlug)) return;
      if (msg.rev <= doc.rev) return;

      if (get().editingBlockId) {
        set({ externalConflict: { rev: msg.rev, summary: msg.summary || '检测到外部更新' } });
        return;
      }
      await get().acceptExternalUpdate();
    },

    acceptExternalUpdate: async () => {
      const { currentSlug, currentCanvasSlug, doc: prev } = get();
      if (!currentSlug || !currentCanvasSlug || !prev) return;
      try {
        const fresh = await api.getTimeline(currentSlug, currentCanvasSlug);
        resolveAllTracksMutualExclusion(fresh.blocks);
        set((s) => {
          s.undoStack.push(cloneDoc(prev));
          if (s.undoStack.length > 60) s.undoStack.shift();
          s.doc = fresh;
          s.externalConflict = null;
        });
        toast.info('已静默热刷新外部更新（可撤回）');
      } catch (e: any) {
        toast.error(`刷新失败：${e.message}`);
      }
    },

    dismissExternalUpdate: () => set({ externalConflict: null }),
    setSfxLibrary: (lib) => set({ sfxLibrary: lib }),

    addSfxItem: async (group_name, short_label, ai_desc, sfx_file_path = '') => {
      const res = await api.addSfxItem({ group_name, short_label, ai_desc, sfx_file_path });
      set({ sfxLibrary: res.library });
      return res.item;
    },

    replaceDocFromServer: (doc, recordUndo = true) => {
      const prev = get().doc;
      resolveAllTracksMutualExclusion(doc.blocks);
      set((s) => {
        if (recordUndo && prev) s.undoStack.push(cloneDoc(prev));
        s.doc = doc;
      });
    },
  })),
);
