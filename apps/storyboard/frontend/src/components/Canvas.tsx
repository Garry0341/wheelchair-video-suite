import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Selecto from 'react-selecto';
import { Lock } from 'lucide-react';
import { toast } from 'sonner';
import { Ruler } from './Ruler';
import { ARollBlock } from './blocks/ARollBlock';
import { BRollBlock } from './blocks/BRollBlock';
import { MusicBlock } from './blocks/MusicBlock';
import { SfxBlock } from './blocks/SfxBlock';
import { NotesBlock } from './blocks/NotesBlock';
import { useTimelineStore } from '../store/useTimelineStore';
import { findARollGaps, fitBlockIntoGap, hasNearbyMusicTransition } from '../lib/layout';
import { formatSec } from '../lib/utils';
import type { Block, TrackName } from '../types';

export const TOP_PADDING_PX = 32; // 00:00 顶部柔性插入缓冲带

const DEFAULT_TRACK_WIDTHS: Record<TrackName, number> = {
  a_roll: 270,
  b_roll: 290,
  music: 185,
  sfx: 170,
  notes: 195,
};

const MIN_TRACK_WIDTHS: Record<TrackName, number> = {
  a_roll: 200,
  b_roll: 220,
  music: 160,
  sfx: 150,
  notes: 150,
};

const TRACK_WIDTHS_KEY = 'vts_track_widths_v2';

function loadTrackWidths(): Record<TrackName, number> {
  try {
    const raw = localStorage.getItem(TRACK_WIDTHS_KEY);
    if (!raw) return { ...DEFAULT_TRACK_WIDTHS };
    const parsed = JSON.parse(raw);
    return {
      a_roll: Math.max(MIN_TRACK_WIDTHS.a_roll, Number(parsed.a_roll) || DEFAULT_TRACK_WIDTHS.a_roll),
      b_roll: Math.max(MIN_TRACK_WIDTHS.b_roll, Number(parsed.b_roll) || DEFAULT_TRACK_WIDTHS.b_roll),
      music: Math.max(MIN_TRACK_WIDTHS.music, Number(parsed.music) || DEFAULT_TRACK_WIDTHS.music),
      sfx: Math.max(MIN_TRACK_WIDTHS.sfx, Number(parsed.sfx) || DEFAULT_TRACK_WIDTHS.sfx),
      notes: Math.max(MIN_TRACK_WIDTHS.notes, Number(parsed.notes) || DEFAULT_TRACK_WIDTHS.notes),
    };
  } catch {
    return { ...DEFAULT_TRACK_WIDTHS };
  }
}

export interface NewCardDropPreview {
  track: TrackName;
  startSec: number;
  durationSec: number;
  label: string;
}

const PREVIEW_STYLE: Record<TrackName, { bg: string; border: string; text: string }> = {
  a_roll: { bg: '#FFFFFF', border: '#1A73E8', text: '#1F1F1F' },
  b_roll: { bg: '#EFF6FF', border: '#60A5FA', text: '#1E40AF' },
  music: { bg: '#F5F3FF', border: '#7C3AED', text: '#3B0764' },
  sfx: { bg: '#FFF1F2', border: '#FECDD3', text: '#BE123C' },
  notes: { bg: '#FEFCE8', border: '#FEF08A', text: '#854D0E' },
};

interface TrackBodyColumnProps {
  track: TrackName;
  widthPx: number;
  heightPx: number;
  pxPerSec: number;
  altBg?: boolean;
  className?: string;
  dropPreview: NewCardDropPreview | null;
  onStartResizeWidth?: (e: React.PointerEvent, track: TrackName) => void;
  onResetWidth?: (track: TrackName) => void;
  children: React.ReactNode;
}

const TrackBodyColumn: React.FC<TrackBodyColumnProps> = ({
  track,
  widthPx,
  heightPx,
  pxPerSec,
  altBg,
  className = '',
  dropPreview,
  onStartResizeWidth,
  onResetWidth,
  children,
}) => {
  const showPlaceholder = dropPreview && dropPreview.track === track;
  const st = PREVIEW_STYLE[track];
  return (
    <div
      data-track-body={track}
      className={`relative shrink-0 border-r border-dashed transition-colors ${className}`}
      style={{
        minWidth: `${widthPx}px`,
        width: className.includes('flex-1') ? undefined : `${widthPx}px`,
        height: `${heightPx}px`,
        borderColor: '#EDF1F7',
        backgroundColor: showPlaceholder ? 'rgba(235, 241, 253, 0.45)' : altBg ? '#F9FAFC' : '#FFFFFF',
      }}
    >
      {/* 1:1 等宽等高半透明虚线落点占位框 */}
      {showPlaceholder && (
        <div
          className="pointer-events-none absolute left-2.5 right-2.5 rounded-2xl border-2 border-dashed flex items-center justify-center text-xs font-semibold z-30"
          style={{
            top: `${TOP_PADDING_PX + dropPreview.startSec * pxPerSec}px`,
            height: `${Math.max(64, dropPreview.durationSec * pxPerSec)}px`,
            borderColor: st.border,
            backgroundColor: st.bg,
            opacity: 0.72,
            color: st.text,
          }}
        >
          {dropPreview.label} · {formatSec(dropPreview.startSec)}
        </div>
      )}
      {children}

      {/* 右侧隐形列宽调节条（悬停显现柔和蓝灰小棱条，双击复位默认宽） */}
      {onStartResizeWidth && (
        <div
          data-block-interactive="true"
          onPointerDown={(e) => onStartResizeWidth(e, track)}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onResetWidth?.(track);
          }}
          title="左右拖动调节该轨宽度（双击恢复默认）"
          className="absolute top-0 bottom-0 -right-1.5 w-3 cursor-col-resize z-30 group/resizer flex items-center justify-center"
        >
          <div className="w-[3px] h-full bg-transparent group-hover/resizer:bg-[#93C5FD]/60 transition-colors" />
        </div>
      )}
    </div>
  );
};

interface LiftedCardGhost {
  block: Block;
  left: number;
  top: number;
  width: number;
  height: number;
  count: number;
  overDelete: boolean;
}

interface CanvasProps {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  dockRef: React.RefObject<HTMLDivElement | null>;
  newCardDropPreview: NewCardDropPreview | null;
  onSeek: (sec: number) => void;
  onDragStateChange: (count: number, overDelete: boolean) => void;
}

export const Canvas: React.FC<CanvasProps> = ({
  scrollRef,
  dockRef,
  newCardDropPreview,
  onSeek,
  onDragStateChange,
}) => {
  const {
    doc,
    currentSlug,
    currentCanvasSlug,
    selectedIds,
    setSelectedIds,
    mutateDoc,
    collapseGapAt,
    playheadSec,
  } = useTimelineStore();

  // 回调 ref 状态，确保首次进入画布 Selecto 容器即非 null
  const [innerEl, setInnerEl] = useState<HTMLDivElement | null>(null);
  const [trackWidths, setTrackWidths] = useState<Record<TrackName, number>>(loadTrackWidths);
  const [guideSec, setGuideSec] = useState<number | null>(null);
  const [liftedIds, setLiftedIds] = useState<string[]>([]);
  const [liftedGhost, setLiftedGhost] = useState<LiftedCardGhost | null>(null);
  const [isZooming, setIsZooming] = useState(false);
  const zoomEndTimerRef = useRef<number | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);

  // 左侧时间轴专属 Ctrl+滚轮缩放：以鼠标指向的时间点为锚点同步补偿 scrollTop，绝不乱窜
  const handleRulerWheelZoom = (deltaY: number, clientY: number) => {
    const curDoc = useTimelineStore.getState().doc;
    if (!curDoc) return;
    const oldPx = curDoc.project_meta.canvas_prefs.px_per_sec || 18;
    const zoom = curDoc.project_meta.canvas_prefs.ui_zoom || 1.0;

    // 比例缩放（放大 ×1.16 / 缩小 ÷1.16），范围 6 ~ 90 px/s
    const factor = deltaY < 0 ? 1.16 : 1 / 1.16;
    const nextPx = Math.max(6, Math.min(90, Math.round(oldPx * factor * 10) / 10));
    if (Math.abs(nextPx - oldPx) < 0.1) return;

    const scroller = scrollRef.current;
    const headerH = headerRef.current ? headerRef.current.getBoundingClientRect().height : 38;
    let anchorSec: number | null = null;
    let mouseOffsetInViewport = 0;

    if (scroller) {
      const sr = scroller.getBoundingClientRect();
      mouseOffsetInViewport = clientY - sr.top;
      anchorSec = Math.max(
        0,
        ((scroller.scrollTop + mouseOffsetInViewport - headerH) / zoom - TOP_PADDING_PX) / oldPx,
      );
    }

    // 缩放期间临时禁用卡片 top/height 过渡动画，保证卡片与标尺 100% 同帧同步不滞后
    setIsZooming(true);
    if (zoomEndTimerRef.current) window.clearTimeout(zoomEndTimerRef.current);
    zoomEndTimerRef.current = window.setTimeout(() => setIsZooming(false), 180);

    mutateDoc(
      (draft) => {
        draft.project_meta.canvas_prefs.px_per_sec = nextPx;
      },
      { recordUndo: false, save: true },
    );

    if (scroller && anchorSec !== null) {
      const targetScrollTop = Math.max(
        0,
        (TOP_PADDING_PX + anchorSec * nextPx) * zoom + headerH - mouseOffsetInViewport,
      );
      requestAnimationFrame(() => {
        scroller.scrollTop = targetScrollTop;
      });
    }
  };

  const persistWidths = (next: Record<TrackName, number>) => {
    try {
      localStorage.setItem(TRACK_WIDTHS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleStartResizeWidth = (e: React.PointerEvent, track: TrackName) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const origW = trackWidths[track];
    let latest = origW;
    document.body.classList.add('select-none');
    document.body.style.cursor = 'col-resize';

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / uiZoom;
      latest = Math.max(MIN_TRACK_WIDTHS[track], Math.min(720, Math.round(origW + dx)));
      setTrackWidths((prev) => ({ ...prev, [track]: latest }));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.classList.remove('select-none');
      document.body.style.cursor = '';
      setTrackWidths((prev) => {
        const next = { ...prev, [track]: latest };
        persistWidths(next);
        return next;
      });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleResetWidth = (track: TrackName) => {
    setTrackWidths((prev) => {
      const next = { ...prev, [track]: DEFAULT_TRACK_WIDTHS[track] };
      persistWidths(next);
      return next;
    });
  };

  const blocks = doc?.blocks || [];
  const pxPerSec = doc?.project_meta.canvas_prefs.px_per_sec || 18;
  const uiZoom = doc?.project_meta.canvas_prefs.ui_zoom || 1.0;
  const collapsed = doc?.project_meta.canvas_prefs.collapsed_tracks || [];
  const aRollSnap = doc?.project_meta.canvas_prefs.a_roll_snap ?? false;
  const speechProfile = doc?.project_meta.speech_profile || {
    default_cpm: 335,
    warn_min_cpm: 216,
    warn_max_cpm: 475,
    preset_cpm: [220, 275, 335, 460],
  };

  const totalSec = useMemo(() => {
    const maxEnd = blocks.reduce((acc, b) => Math.max(acc, b.end_sec), 0);
    return Math.max(60, Math.ceil(maxEnd + 35));
  }, [blocks]);

  const heightPx = Math.ceil(totalSec * pxPerSec) + TOP_PADDING_PX;

  const aBlocks = useMemo(() => blocks.filter((b) => b.track === 'a_roll'), [blocks]);
  const bBlocks = useMemo(() => blocks.filter((b) => b.track === 'b_roll'), [blocks]);
  const mBlocks = useMemo(() => blocks.filter((b) => b.track === 'music'), [blocks]);
  const sBlocks = useMemo(() => blocks.filter((b) => b.track === 'sfx'), [blocks]);
  const nBlocks = useMemo(() => blocks.filter((b) => b.track === 'notes'), [blocks]);

  const aGaps = useMemo(() => (aRollSnap ? [] : findARollGaps(blocks)), [blocks, aRollSnap]);

  // 已有卡片原生 Pointer 拖拽：支持 1:1 真实全尺寸拎出、拖回删除区删除、以及完整 Ctrl+Z 撤销记录
  const handleStartBatchDrag = (e: React.PointerEvent, anchorBlock: Block) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, input, textarea, select')) return;

    const dragIds = selectedIds.includes(anchorBlock.id) ? selectedIds : [anchorBlock.id];
    const origMap = new Map<string, { start: number; end: number; locked: boolean }>();
    const refEdges: number[] = [];
    for (const b of blocks) {
      if (dragIds.includes(b.id)) {
        origMap.set(b.id, { start: b.start_sec, end: b.end_sec, locked: b.locked });
      } else {
        refEdges.push(b.start_sec, b.end_sec);
      }
    }

    const unlockedCount = Array.from(origMap.values()).filter((x) => !x.locked).length;
    if (unlockedCount === 0) return;

    // 在按下瞬间记录撤销前快照 + 卡片真实物理尺寸与抓点偏移
    const beforeDoc = useTimelineStore.getState().doc
      ? JSON.parse(JSON.stringify(useTimelineStore.getState().doc))
      : null;
    const cardEl = (e.currentTarget as HTMLElement).closest('[data-block-id]') as HTMLElement | null;
    const cardRect = (cardEl || (e.currentTarget as HTMLElement)).getBoundingClientRect();
    const offsetX = e.clientX - cardRect.left;
    const offsetY = e.clientY - cardRect.top;

    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    let overDelete = false;
    let pushedAtTop = false;

    const isInsideDock = (cx: number, cy: number) => {
      const dock = dockRef.current;
      if (!dock) return false;
      const r = dock.getBoundingClientRect();
      return cx >= r.left - 20 && cx <= r.right + 20 && cy >= r.top - 20 && cy <= r.bottom + 20;
    };

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = (ev.clientY - startY) / uiZoom;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved) {
        moved = true;
        document.body.classList.add('select-none');
        onDragStateChange(unlockedCount, false);
      }

      const nowOverDelete = isInsideDock(ev.clientX, ev.clientY);
      if (nowOverDelete !== overDelete) {
        overDelete = nowOverDelete;
        onDragStateChange(unlockedCount, overDelete);
      }

      // 横向拎出 > 24px 或进入底部删除区：原位降为 0.25 虚线占位，Portal 严格 1:1 真实尺寸跟随
      if (Math.abs(dx) > 24 || nowOverDelete) {
        setLiftedIds(dragIds);
        setLiftedGhost({
          block: anchorBlock,
          left: ev.clientX - offsetX,
          top: ev.clientY - offsetY,
          width: cardRect.width,
          height: cardRect.height,
          count: unlockedCount,
          overDelete: nowOverDelete,
        });
      } else {
        setLiftedIds([]);
        setLiftedGhost(null);
      }

      const deltaSec = Math.round((dy / pxPerSec) * 10) / 10;
      const anchorOrig = origMap.get(anchorBlock.id);
      let matchedGuide: number | null = null;
      if (anchorOrig) {
        const candStart = Math.max(0, anchorOrig.start + deltaSec);
        for (const edge of refEdges) {
          if (Math.abs(candStart - edge) <= 0.35) {
            matchedGuide = edge;
            break;
          }
        }
      }
      setGuideSec(matchedGuide);

      mutateDoc(
        (draft) => {
          // 单卡拖动：严格「不推开任何其他卡片」；遇到小缝隙自动折短当前卡片塞进去
          if (dragIds.length === 1 && anchorOrig && !anchorOrig.locked) {
            const target = draft.blocks.find((b) => b.id === anchorBlock.id);
            if (!target) return;
            const desiredStart = Math.max(0, anchorOrig.start + deltaSec);
            const origDur = anchorOrig.end - anchorOrig.start;
            const fitted = fitBlockIntoGap(draft.blocks, target.track, desiredStart, origDur, {
              excludeIds: [target.id],
              isTransition: target.track === 'music' && Boolean(target.payload?.is_transition),
              minDur: 0.5,
            });
            if (fitted) {
              target.start_sec = fitted.start_sec;
              target.end_sec = fitted.end_sec;
            }
            return;
          }

          // 多选批量拖动：仅平移自身不撞穿，skipResolve 绝不顶飞别人
          for (const b of draft.blocks) {
            const orig = origMap.get(b.id);
            if (!orig || orig.locked) continue;
            const dur = orig.end - orig.start;
            const nextStart = Math.max(0, Math.round((orig.start + deltaSec) * 100) / 100);
            b.start_sec = nextStart;
            b.end_sec = Math.round((nextStart + dur) * 100) / 100;
          }
        },
        { recordUndo: false, save: false, skipResolve: true },
      );
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.classList.remove('select-none');
      setGuideSec(null);
      setLiftedIds([]);
      setLiftedGhost(null);
      onDragStateChange(0, false);

      if (moved && overDelete) {
        if (beforeDoc) useTimelineStore.getState().commitUndoSnapshot(beforeDoc);
        mutateDoc(
          (draft) => {
            draft.blocks = draft.blocks.filter((b) => !dragIds.includes(b.id) || b.locked);
          },
          { recordUndo: false, save: true },
        );
        setSelectedIds([]);
        toast.info(`已删除 ${unlockedCount} 张卡片（按 Ctrl+Z 可撤回）`);
      } else if (moved) {
        // 拖动转场块时，不允许叠进已经有转场的同一接缝
        if (anchorBlock.track === 'music' && Boolean(anchorBlock.payload?.is_transition)) {
          const curBlocks = useTimelineStore.getState().doc?.blocks || [];
          const movedAnchor = curBlocks.find((b) => b.id === anchorBlock.id);
          if (
            movedAnchor &&
            hasNearbyMusicTransition(
              curBlocks,
              movedAnchor.start_sec,
              movedAnchor.end_sec - movedAnchor.start_sec,
              movedAnchor.id,
            )
          ) {
            if (beforeDoc) {
              useTimelineStore.getState().replaceDocFromServer(beforeDoc, false);
            }
            toast.warning('此处接缝已有转场块，同一接缝只能放一个转场');
            return;
          }
        }
        if (beforeDoc) useTimelineStore.getState().commitUndoSnapshot(beforeDoc);
        useTimelineStore.getState().saveNow();
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  if (!doc || !currentSlug || !currentCanvasSlug) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-[#80868B] bg-white">
        请在左侧选择或新建一张画布
      </div>
    );
  }

  const mCollapsed = collapsed.includes('music');
  const sCollapsed = collapsed.includes('sfx');
  const nCollapsed = collapsed.includes('notes');

  return (
    <div
      ref={scrollRef}
      onClick={() => {
        setSelectedIds([]);
        useTimelineStore.getState().setEditingBlockId(null);
      }}
      className="flex-1 overflow-auto relative bg-white"
    >
      {/* 仅在 innerEl 挂载就绪后渲染 Selecto，彻底解决首次进入画布容器为 null */}
      {innerEl && (
        <Selecto
          container={innerEl}
          dragContainer={innerEl}
          selectableTargets={['.selectable-block']}
          hitRate={10}
          selectByClick={false}
          selectFromInside={false}
          toggleContinueSelect={['shift']}
          dragCondition={(e) => {
            const t = e.inputEvent?.target as HTMLElement | null;
            if (!t) return false;
            if (t.closest('[data-block-interactive="true"], button, input, textarea, select')) return false;
            return true;
          }}
          onSelect={(e) => {
            const ids = e.selected
              .map((el) => el.getAttribute('data-block-id'))
              .filter((x): x is string => Boolean(x));
            setSelectedIds(ids);
          }}
        />
      )}

      <div
        ref={setInnerEl}
        data-zooming={isZooming ? 'true' : 'false'}
        className="w-full min-w-fit flex flex-col pb-36"
        style={{ zoom: uiZoom }}
      >
        {/* 粘性轨道列头（z-40 + 微毛玻璃，严格压住下方滚动内容绝不被卡片/转场块遮挡） */}
        <div
          ref={headerRef}
          data-block-interactive="true"
          className="sticky top-0 z-40 flex border-b border-[#EAEEF4] bg-[#F7F8FA]/92 backdrop-blur-md text-xs font-medium select-none text-[#5F6368]"
        >
          <div
            className="w-[86px] shrink-0 px-2 py-2.5 text-right font-mono text-[11px] flex items-center justify-end gap-1"
            title="鼠标移到下方时间轴上按 Ctrl + 滚轮即可缩放时间密度"
          >
            <span>时间轴</span>
          </div>

          {(
            [
              { track: 'a_roll' as TrackName, label: 'A 轨 · 口播主干', color: '#1F1F1F', meta: `${aBlocks.length} 句` },
              { track: 'b_roll' as TrackName, label: 'B 轨 · 画面辅轨', color: '#1E40AF', meta: `${bBlocks.length} 镜` },
              ...(!mCollapsed
                ? [{ track: 'music' as TrackName, label: 'M 轨 · 音乐', color: '#7C3AED', meta: `${mBlocks.length}` }]
                : []),
              ...(!sCollapsed
                ? [{ track: 'sfx' as TrackName, label: 'SFX · 音效', color: '#BE123C', meta: `${sBlocks.length}` }]
                : []),
            ] as const
          ).map((col) => (
            <div
              key={col.track}
              style={{ width: `${trackWidths[col.track]}px` }}
              className="relative shrink-0 px-4 py-2.5 flex items-center justify-between border-r border-[#EAEEF4]"
            >
              <span className="font-semibold truncate" style={{ color: col.color }}>
                {col.label}
              </span>
              <span className="text-[11px] tabular-nums shrink-0">{col.meta}</span>
              <div
                data-block-interactive="true"
                onPointerDown={(e) => handleStartResizeWidth(e, col.track)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  handleResetWidth(col.track);
                }}
                title="左右拖动调节该轨宽度（双击恢复默认）"
                className="absolute top-0 bottom-0 -right-1.5 w-3 cursor-col-resize z-50 group/hresizer flex items-center justify-center"
              >
                <div className="w-[3px] h-5 rounded-full bg-transparent group-hover/hresizer:bg-[#1A73E8]/70 transition-colors" />
              </div>
            </div>
          ))}

          <div
            style={{ width: nCollapsed ? '48px' : undefined, minWidth: nCollapsed ? '48px' : `${trackWidths.notes}px` }}
            className="relative flex-1 shrink-0 px-3 py-2.5 flex items-center justify-between transition-[min-width]"
          >
            <span className="font-semibold text-[#854D0E] truncate">{nCollapsed ? '备' : 'Notes · 备注'}</span>
            {!nCollapsed && (
              <>
                <span className="text-[11px] tabular-nums shrink-0">{nBlocks.length}</span>
                <div
                  data-block-interactive="true"
                  onPointerDown={(e) => handleStartResizeWidth(e, 'notes')}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    handleResetWidth('notes');
                  }}
                  title="左右拖动调节备注轨宽度（双击恢复默认）"
                  className="absolute top-0 bottom-0 -right-1.5 w-3 cursor-col-resize z-50 group/hresizer flex items-center justify-center"
                >
                  <div className="w-[3px] h-5 rounded-full bg-transparent group-hover/hresizer:bg-[#1A73E8]/70 transition-colors" />
                </div>
              </>
            )}
          </div>
        </div>

        {/* 五轨内容区：创建独立层叠上下文 (isolate z-0)，确保内部任何转场块/选中卡/拉手绝不穿透遮挡上方列头 */}
        <div className="flex relative z-0 isolate">
          {guideSec !== null && (
            <div
              className="absolute left-[86px] right-0 border-t border-dashed border-[#1A73E8]/35 z-30 pointer-events-none"
              style={{ top: `${TOP_PADDING_PX + guideSec * pxPerSec}px` }}
            />
          )}

          <Ruler
            totalSec={totalSec}
            pxPerSec={pxPerSec}
            topPaddingPx={TOP_PADDING_PX}
            musicBlocks={mBlocks}
            playheadSec={playheadSec}
            onSeek={onSeek}
            onWheelZoom={handleRulerWheelZoom}
          />

          <TrackBodyColumn
            track="a_roll"
            widthPx={trackWidths.a_roll}
            heightPx={heightPx}
            pxPerSec={pxPerSec}
            dropPreview={newCardDropPreview}
            onStartResizeWidth={handleStartResizeWidth}
            onResetWidth={handleResetWidth}
          >
            {aGaps.map((gap) => (
              <div
                key={gap.id}
                data-block-interactive="true"
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  collapseGapAt(gap.endSec, gap.duration);
                }}
                title="空白即黑幕/纯画面；双击合缝消除此处间隙"
                className="absolute left-3 right-3 rounded-xl border border-dashed border-transparent hover:border-[#D8E0EA] hover:bg-slate-900/[0.02] flex items-center justify-center group cursor-pointer transition-colors"
                style={{
                  top: `${TOP_PADDING_PX + gap.startSec * pxPerSec}px`,
                  height: `${Math.max(18, gap.duration * pxPerSec)}px`,
                }}
              >
                <span className="text-[11px] opacity-0 group-hover:opacity-100 select-none px-2.5 py-0.5 rounded-full border border-[#EAEEF4] bg-white text-[#5F6368] shadow-xs">
                  黑幕留白 {gap.duration.toFixed(1)}s · 双击合缝
                </span>
              </div>
            ))}

            {aBlocks.map((b) => (
              <ARollBlock
                key={b.id}
                block={b}
                pxPerSec={pxPerSec}
                topPaddingPx={TOP_PADDING_PX}
                speechProfile={speechProfile}
                selected={selectedIds.includes(b.id)}
                isLifted={liftedIds.includes(b.id)}
                onStartBatchDrag={handleStartBatchDrag}
              />
            ))}
          </TrackBodyColumn>

          <TrackBodyColumn
            track="b_roll"
            widthPx={trackWidths.b_roll}
            heightPx={heightPx}
            pxPerSec={pxPerSec}
            altBg
            dropPreview={newCardDropPreview}
            onStartResizeWidth={handleStartResizeWidth}
            onResetWidth={handleResetWidth}
          >
            {bBlocks.map((b) => (
              <BRollBlock
                key={b.id}
                block={b}
                pxPerSec={pxPerSec}
                topPaddingPx={TOP_PADDING_PX}
                selected={selectedIds.includes(b.id)}
                isLifted={liftedIds.includes(b.id)}
                onStartBatchDrag={handleStartBatchDrag}
              />
            ))}
          </TrackBodyColumn>

          {!mCollapsed && (
            <TrackBodyColumn
              track="music"
              widthPx={trackWidths.music}
              heightPx={heightPx}
              pxPerSec={pxPerSec}
              dropPreview={newCardDropPreview}
              onStartResizeWidth={handleStartResizeWidth}
              onResetWidth={handleResetWidth}
            >
              {mBlocks.map((b) => (
                <MusicBlock
                  key={b.id}
                  block={b}
                  slug={currentSlug}
                  canvasSlug={currentCanvasSlug}
                  pxPerSec={pxPerSec}
                  topPaddingPx={TOP_PADDING_PX}
                  selected={selectedIds.includes(b.id)}
                  isLifted={liftedIds.includes(b.id)}
                  onStartBatchDrag={handleStartBatchDrag}
                />
              ))}
            </TrackBodyColumn>
          )}

          {!sCollapsed && (
            <TrackBodyColumn
              track="sfx"
              widthPx={trackWidths.sfx}
              heightPx={heightPx}
              pxPerSec={pxPerSec}
              altBg
              dropPreview={newCardDropPreview}
              onStartResizeWidth={handleStartResizeWidth}
              onResetWidth={handleResetWidth}
            >
              {sBlocks.map((b) => (
                <SfxBlock
                  key={b.id}
                  block={b}
                  pxPerSec={pxPerSec}
                  topPaddingPx={TOP_PADDING_PX}
                  selected={selectedIds.includes(b.id)}
                  isLifted={liftedIds.includes(b.id)}
                  onStartBatchDrag={handleStartBatchDrag}
                />
              ))}
            </TrackBodyColumn>
          )}

          <TrackBodyColumn
            track="notes"
            widthPx={nCollapsed ? 48 : trackWidths.notes}
            heightPx={heightPx}
            pxPerSec={pxPerSec}
            dropPreview={newCardDropPreview}
            onStartResizeWidth={nCollapsed ? undefined : handleStartResizeWidth}
            onResetWidth={handleResetWidth}
            className="border-r-0 flex-1"
          >
            {nBlocks.map((b) => (
              <NotesBlock
                key={b.id}
                block={b}
                pxPerSec={pxPerSec}
                topPaddingPx={TOP_PADDING_PX}
                collapsed={nCollapsed}
                selected={selectedIds.includes(b.id)}
                isLifted={liftedIds.includes(b.id)}
                onStartBatchDrag={handleStartBatchDrag}
              />
            ))}
          </TrackBodyColumn>
        </div>
      </div>

      {/* 已有卡片 1:1 真实全尺寸 Portal 悬浮预览（彻底替换 18 字迷你幽灵） */}
      {liftedGhost &&
        createPortal(
          <div
            className="fixed z-50 pointer-events-none rounded-2xl border-2 px-4 py-3 flex flex-col overflow-hidden"
            style={{
              left: `${liftedGhost.left}px`,
              top: `${liftedGhost.top}px`,
              width: `${liftedGhost.width}px`,
              height: `${liftedGhost.height}px`,
              backgroundColor: liftedGhost.overDelete ? '#FFF1F2' : PREVIEW_STYLE[liftedGhost.block.track].bg,
              borderColor: liftedGhost.overDelete ? '#E11D48' : PREVIEW_STYLE[liftedGhost.block.track].border,
              color: liftedGhost.overDelete ? '#BE123C' : PREVIEW_STYLE[liftedGhost.block.track].text,
              boxShadow: '0 18px 42px rgba(15, 23, 42, 0.2)',
            }}
          >
            <div className="flex items-center justify-between gap-2 pb-1.5 shrink-0 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-mono tabular-nums opacity-75">
                  {formatSec(liftedGhost.block.start_sec)} – {formatSec(liftedGhost.block.end_sec)}
                </span>
                {liftedGhost.block.tags.slice(0, 2).map((t) => (
                  <span key={t} className="px-2 py-0.5 rounded-full bg-white/80 font-medium truncate">
                    {t}
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {liftedGhost.block.locked && (
                  <span className="px-2 py-0.5 rounded-full bg-[#EBF1FD] text-[#1A73E8] font-semibold inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" /> AI 禁改
                  </span>
                )}
                {liftedGhost.count > 1 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#1A73E8] text-white font-semibold">
                    +{liftedGhost.count - 1}
                  </span>
                )}
              </div>
            </div>

            <div className="flex-1 text-[13px] leading-relaxed overflow-hidden whitespace-pre-wrap break-words">
              {liftedGhost.block.payload?.chapter_name || liftedGhost.block.text || '（空卡片）'}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
