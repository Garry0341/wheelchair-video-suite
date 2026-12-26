import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Toaster, toast } from 'sonner';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { Canvas, TOP_PADDING_PX, type NewCardDropPreview } from './components/Canvas';
import { BottomDock, type DockTemplate } from './components/BottomDock';
import { ZoomCapsule } from './components/ZoomCapsule';
import { NewProjectPage } from './components/pages/NewProjectPage';
import { AgentHubPage } from './components/pages/AgentHubPage';
import { SfxLibraryPage } from './components/pages/SfxLibraryPage';
import { ProjectSettingsPage } from './components/pages/ProjectSettingsPage';
import { TrashPage } from './components/pages/TrashPage';
import { GlobalSettingsPage } from './components/pages/GlobalSettingsPage';
import { useTimelineStore } from './store/useTimelineStore';
import { api } from './lib/api';
import { fitBlockIntoGap, hasNearbyMusicTransition } from './lib/layout';
import { formatSec, uid } from './lib/utils';
import type { Block, TrackName } from './types';

const OVERLAY_STYLES: Record<TrackName, { bg: string; border: string; text: string; badge: string }> = {
  a_roll: { bg: '#FFFFFF', border: '#1A73E8', text: '#1F1F1F', badge: 'A 轨 · 口播块' },
  b_roll: { bg: '#EFF6FF', border: '#60A5FA', text: '#1E40AF', badge: 'B 轨 · 画面镜头' },
  music: { bg: '#F5F3FF', border: '#7C3AED', text: '#3B0764', badge: 'M 轨 · 音乐段落' },
  sfx: { bg: '#FFF1F2', border: '#FECDD3', text: '#BE123C', badge: 'SFX · 音效卡' },
  notes: { bg: '#FEFCE8', border: '#FEF08A', text: '#854D0E', badge: 'Notes · 备注磁贴' },
};

interface ActiveDockDrag {
  tpl: DockTemplate;
  left: number;
  top: number;
  width: number;
  height: number;
  dropSec: number;
  overCancel: boolean;
}

export default function App() {
  const {
    bootstrap,
    activeView,
    currentSlug,
    currentCanvasSlug,
    doc,
    mutateDoc,
    undo,
    redo,
    deleteSelected,
    duplicateSelected,
    handleExternalUpdate,
    playheadSec,
    setPlayheadSec,
    isPlaying,
    setPlaying,
  } = useTimelineStore();

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeBlockStartRef = useRef<number>(0);

  const [draggingExistingCount, setDraggingExistingCount] = useState(0);
  const [isDeleteHover, setIsDeleteHover] = useState(false);

  // 原生 Pointer Events 底部坞新卡片拖拽状态
  const [activeDockDrag, setActiveDockDrag] = useState<ActiveDockDrag | null>(null);
  const [newCardDropPreview, setNewCardDropPreview] = useState<NewCardDropPreview | null>(null);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  // 全局 window 层封杀 Ctrl/Meta + 滚轮缩放
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, []);

  // pywebview 外链防劫持
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest('a[href]') as HTMLAnchorElement | null;
      if (!a) return;
      const href = a.href;
      if ((href.startsWith('http://') || href.startsWith('https://')) && !href.startsWith(window.location.origin)) {
        const openExt = (window as any).pywebview?.api?.open_external;
        if (openExt) {
          e.preventDefault();
          openExt(href);
        }
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  // 全局快捷键（仅画布视图生效）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (useTimelineStore.getState().activeView.type !== 'canvas') return;
      const target = e.target as HTMLElement | null;
      const inInput = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelected();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (useTimelineStore.getState().selectedIds.length > 0) {
          e.preventDefault();
          deleteSelected();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, deleteSelected, duplicateSelected]);

  // 全局 WebSocket 监听
  useEffect(() => {
    const ws = new WebSocket(api.wsGlobalUrl());
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'timeline_updated') {
          handleExternalUpdate(msg);
        }
      } catch {
        // ignore
      }
    };
    return () => ws.close();
  }, [handleExternalUpdate]);

  const stopAudio = () => {
    if (audioRef.current) audioRef.current.pause();
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setPlaying(false, null);
  };

  const findMusicBlockAt = (sec: number): Block | undefined =>
    doc?.blocks.find(
      (b) =>
        b.track === 'music' &&
        !b.payload?.is_transition &&
        b.payload?.audio_file_path &&
        sec >= b.start_sec &&
        sec <= b.end_sec,
    );

  const handleTogglePlay = () => {
    if (isPlaying) {
      stopAudio();
      return;
    }
    if (!currentSlug || !currentCanvasSlug || !doc) return;
    const mBlock =
      findMusicBlockAt(playheadSec) ||
      doc.blocks.find((b) => b.track === 'music' && !b.payload?.is_transition && b.payload?.audio_file_path);

    if (!mBlock) {
      toast.info('当前画布尚未挂载本地 MP3/WAV 音频（点击 M 轨卡片齿轮挂载）');
      return;
    }

    const url = api.audioStreamUrl(currentSlug, currentCanvasSlug, mBlock.id);
    if (!audioRef.current) audioRef.current = new Audio();
    const audio = audioRef.current;
    if (!audio.src.endsWith(url)) audio.src = url;
    activeBlockStartRef.current = mBlock.start_sec;
    audio.currentTime = Math.max(0, playheadSec - mBlock.start_sec);
    audio
      .play()
      .then(() => {
        setPlaying(true, mBlock.id);
        const tick = () => {
          if (!audio.paused) {
            setPlayheadSec(Math.round((activeBlockStartRef.current + audio.currentTime) * 10) / 10);
            rafRef.current = requestAnimationFrame(tick);
          }
        };
        rafRef.current = requestAnimationFrame(tick);
      })
      .catch((err) => toast.error(`音频播放失败：${err.message}`));
  };

  const handleSeek = (sec: number) => {
    setPlayheadSec(sec);
    if (isPlaying && audioRef.current) {
      audioRef.current.currentTime = Math.max(0, sec - activeBlockStartRef.current);
    }
  };

  const handleStopPlay = () => {
    stopAudio();
    setPlayheadSec(0);
  };

  const createBlockFromTemplate = (tpl: DockTemplate, startSec: number, overrideTrack?: TrackName) => {
    const track = overrideTrack || tpl.track;
    const safeStart = Math.max(0, Math.round(startSec * 10) / 10);
    const curBlocks = useTimelineStore.getState().doc?.blocks || [];
    const isTr = track === 'music' && Boolean(tpl.payload?.is_transition);

    // 同一处音乐接缝最多只允许放 1 个转场块
    if (isTr && hasNearbyMusicTransition(curBlocks, safeStart, tpl.defaultDuration)) {
      toast.warning('此处接缝已有转场块，同一接缝只能放一个转场');
      return;
    }

    // 缝隙自动适配：拖进小缝隙时自动折短当前新卡片塞进去，绝不推开下面整条时间轴
    const fitted = fitBlockIntoGap(curBlocks, track, safeStart, tpl.defaultDuration, {
      isTransition: isTr,
      minDur: 0.5,
    });
    if (!fitted) {
      toast.warning('目标位置空间不足（小于 0.5s），请拖入空白处或更大缝隙');
      return;
    }

    const newBlock: Block = {
      id: uid(`blk_${track[0]}`),
      track,
      lane: 0,
      start_sec: fitted.start_sec,
      end_sec: fitted.end_sec,
      text: '',
      tags: tpl.tags ? [...tpl.tags] : [],
      locked: false,
      anchor: null,
      payload: tpl.payload ? JSON.parse(JSON.stringify(tpl.payload)) : {},
    };
    mutateDoc(
      (draft) => {
        draft.blocks.push(newBlock);
      },
      { skipResolve: true },
    );
    const shrunk = fitted.end_sec - fitted.start_sec < tpl.defaultDuration - 0.1;
    toast.success(
      shrunk
        ? `已自动折短至 ${(fitted.end_sec - fitted.start_sec).toFixed(1)}s 填入缝隙`
        : `已添加「${tpl.label}」至 ${fitted.start_sec.toFixed(1)}s`,
    );
  };

  // 统一原生 Pointer Events：从底部坞 7 个平级按钮拖出 1:1 全尺寸新卡片
  const handleStartDockDrag = (e: React.PointerEvent, tpl: DockTemplate) => {
    const currentDoc = useTimelineStore.getState().doc;
    if (!currentDoc) return;

    // 若目标辅轨当前处于折叠状态，先自动展开以便拖入
    const collapsed = currentDoc.project_meta.canvas_prefs.collapsed_tracks || [];
    if (collapsed.includes(tpl.track)) {
      useTimelineStore.getState().toggleTrackCollapsed(tpl.track);
    }

    const pxPerSec = currentDoc.project_meta.canvas_prefs.px_per_sec || 18;
    const uiZoom = currentDoc.project_meta.canvas_prefs.ui_zoom || 1.0;
    const grabOffsetY = 24;
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;

    const getTargetTrackEl = (cx: number, cy: number): { track: TrackName; el: HTMLElement } | null => {
      const scroller = scrollRef.current;
      if (scroller) {
        const sr = scroller.getBoundingClientRect();
        const inCanvasArea = cx >= sr.left && cx <= sr.right && cy >= sr.top && cy <= sr.bottom;
        if (!inCanvasArea) return null;
      }
      // 优先匹配 tpl.track 对应的真实轨道容器，保证 7 颗按钮都能稳稳落位
      const preferred = document.querySelector(`[data-track-body="${tpl.track}"]`) as HTMLElement | null;
      if (preferred) return { track: tpl.track, el: preferred };
      return null;
    };

    const isInsideDock = (cx: number, cy: number) => {
      const dock = dockRef.current;
      if (!dock) return false;
      const r = dock.getBoundingClientRect();
      return cx >= r.left - 20 && cx <= r.right + 20 && cy >= r.top - 20 && cy <= r.bottom + 20;
    };

    // 读取目标轨道真实像素宽与 1:1 真实高度
    const preferredEl = document.querySelector(`[data-track-body="${tpl.track}"]`) as HTMLElement | null;
    const colWidth = preferredEl ? Math.max(140, preferredEl.getBoundingClientRect().width - 20) : 240;
    const realHeight = Math.max(64, tpl.defaultDuration * pxPerSec * uiZoom);

    let lastDrop: { track: TrackName; dropSec: number } | null = null;
    let lastOverCancel = false;

    const onMove = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (!dragging && dist <= 6) return;
      if (!dragging) {
        dragging = true;
        document.body.classList.add('select-none');
      }

      const overCancel = isInsideDock(ev.clientX, ev.clientY);
      lastOverCancel = overCancel;

      if (overCancel) {
        lastDrop = null;
        setNewCardDropPreview(null);
        setActiveDockDrag({
          tpl,
          left: ev.clientX - colWidth / 2,
          top: ev.clientY - grabOffsetY,
          width: colWidth,
          height: realHeight,
          dropSec: 0,
          overCancel: true,
        });
        return;
      }

      const target = getTargetTrackEl(ev.clientX, ev.clientY);
      if (target) {
        const bodyRect = target.el.getBoundingClientRect();
        const dropSec = Math.max(
          0,
          Math.round((((ev.clientY - grabOffsetY - bodyRect.top - TOP_PADDING_PX) / uiZoom) / pxPerSec) * 10) / 10,
        );
        lastDrop = { track: target.track, dropSec };
        setNewCardDropPreview({
          track: target.track,
          startSec: dropSec,
          durationSec: tpl.defaultDuration,
          label: tpl.label,
        });
        setActiveDockDrag({
          tpl,
          left: ev.clientX - colWidth / 2,
          top: ev.clientY - grabOffsetY,
          width: colWidth,
          height: realHeight,
          dropSec,
          overCancel: false,
        });
      } else {
        lastDrop = null;
        setNewCardDropPreview(null);
        setActiveDockDrag({
          tpl,
          left: ev.clientX - colWidth / 2,
          top: ev.clientY - grabOffsetY,
          width: colWidth,
          height: realHeight,
          dropSec: 0,
          overCancel: false,
        });
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.classList.remove('select-none');
      setActiveDockDrag(null);
      setNewCardDropPreview(null);

      if (!dragging) {
        // 移动 <= 6px 视为普通单击快速插入
        createBlockFromTemplate(tpl, useTimelineStore.getState().playheadSec);
        return;
      }
      if (lastOverCancel) {
        toast.info('已取消添加');
        return;
      }
      if (lastDrop) {
        createBlockFromTemplate(tpl, lastDrop.dropSec, lastDrop.track);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <>
      {/* 左侧 100vh 通顶边栏 + 右侧全屏切页 */}
      <div className="h-screen w-screen flex overflow-hidden bg-white">
        <Sidebar />

        {activeView.type === 'canvas' && (
          <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden relative">
            <TopBar onTogglePlay={handleTogglePlay} onStopPlay={handleStopPlay} />
            <Canvas
              scrollRef={scrollRef}
              dockRef={dockRef}
              newCardDropPreview={newCardDropPreview}
              onSeek={handleSeek}
              onDragStateChange={(count, overDel) => {
                setDraggingExistingCount(count);
                setIsDeleteHover(overDel);
              }}
            />
            <BottomDock
              dockRef={dockRef}
              draggingExistingCount={draggingExistingCount}
              isDeleteHover={isDeleteHover}
              draggingNewTemplateId={activeDockDrag?.tpl.id ?? null}
              isCancelHover={Boolean(activeDockDrag?.overCancel)}
              onStartDockDrag={handleStartDockDrag}
            />
            <ZoomCapsule />
          </div>
        )}

        {activeView.type === 'new_project' && <NewProjectPage />}
        {activeView.type === 'agent_hub' && <AgentHubPage />}
        {activeView.type === 'sfx_library' && <SfxLibraryPage />}
        {activeView.type === 'project_settings' && <ProjectSettingsPage slug={activeView.slug} />}
        {activeView.type === 'trash' && <TrashPage />}
        {activeView.type === 'global_settings' && <GlobalSettingsPage />}

        <Toaster position="top-center" theme="light" richColors />
      </div>

      {/* 从底部坞拖出的 1:1 真实全尺寸实体卡片预览（Portal 挂载 document.body） */}
      {activeDockDrag &&
        createPortal(
          <div
            className="fixed z-50 pointer-events-none select-none rounded-2xl border-2 px-4 py-3 flex flex-col overflow-hidden"
            style={{
              left: `${activeDockDrag.left}px`,
              top: `${activeDockDrag.top}px`,
              width: `${activeDockDrag.width}px`,
              height: `${activeDockDrag.height}px`,
              backgroundColor: activeDockDrag.overCancel ? '#FFF1F2' : OVERLAY_STYLES[activeDockDrag.tpl.track].bg,
              borderColor: activeDockDrag.overCancel ? '#E11D48' : OVERLAY_STYLES[activeDockDrag.tpl.track].border,
              color: activeDockDrag.overCancel ? '#BE123C' : OVERLAY_STYLES[activeDockDrag.tpl.track].text,
              boxShadow: '0 18px 42px rgba(15, 23, 42, 0.18)',
            }}
          >
            <div className="flex items-center justify-between text-[11px] pb-1.5 shrink-0">
              <span className="font-semibold">
                {activeDockDrag.overCancel ? '松手取消添加' : OVERLAY_STYLES[activeDockDrag.tpl.track].badge}
              </span>
              {!activeDockDrag.overCancel && (
                <span className="font-mono tabular-nums opacity-75">
                  {formatSec(activeDockDrag.dropSec)} ({activeDockDrag.tpl.defaultDuration.toFixed(1)}s)
                </span>
              )}
            </div>
            <div className="text-[13px] font-medium opacity-85">
              {activeDockDrag.tpl.label}
            </div>
            <div className="text-xs opacity-55 mt-1">
              {activeDockDrag.overCancel ? '已进入底部取消区域' : '松手即可落位并自动保存'}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
