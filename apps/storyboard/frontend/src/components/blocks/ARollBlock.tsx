import React, { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AlertTriangle, Trash2 } from 'lucide-react';
import type { Block, SpeechProfile } from '../../types';
import { calcCpm, calcDurationByCpm, countSpokenChars, formatSec, cn } from '../../lib/utils';
import { getLowerNeighborStartSec, getUpperNeighborEndSec } from '../../lib/layout';
import { useTimelineStore } from '../../store/useTimelineStore';
import { EdgeHandle } from '../EdgeHandle';
import { LockButton } from '../LockButton';

interface ARollBlockProps {
  block: Block;
  pxPerSec: number;
  topPaddingPx: number;
  speechProfile: SpeechProfile;
  selected: boolean;
  isLifted?: boolean;
  onStartBatchDrag: (e: React.PointerEvent, block: Block) => void;
}

export const ARollBlock: React.FC<ARollBlockProps> = ({
  block,
  pxPerSec,
  topPaddingPx,
  speechProfile,
  selected,
  isLifted = false,
  onStartBatchDrag,
}) => {
  const { editingBlockId, setEditingBlockId, mutateDoc, toggleSelectId } = useTimelineStore();
  const isEditing = editingBlockId === block.id;
  const [draftText, setDraftText] = useState(block.text);
  const [resizingCpm, setResizingCpm] = useState<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setDraftText(block.text);
  }, [block.text]);

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.selectionStart = textareaRef.current.value.length;
    }
  }, [isEditing]);

  const dur = Math.max(0.4, block.end_sec - block.start_sec);
  const heightPx = Math.max(58, dur * pxPerSec);
  const currentCpm = resizingCpm ?? calcCpm(block.text, dur);
  const chars = countSpokenChars(block.text);

  const fastHeightPx = ((chars / speechProfile.warn_max_cpm) * 60) * pxPerSec;
  const slowHeightPx = ((chars / speechProfile.warn_min_cpm) * 60) * pxPerSec;

  const commitEdit = () => {
    setEditingBlockId(null);
    if (draftText === block.text) return;
    mutateDoc((draft) => {
      const target = draft.blocks.find((b) => b.id === block.id);
      if (!target || target.locked) return;
      target.text = draftText;
      if (!target.payload?.manual_duration) {
        const cpm = Number(target.payload?.cpm || speechProfile.default_cpm || 335);
        const newDur = calcDurationByCpm(draftText, cpm);
        target.end_sec = Math.round((target.start_sec + newDur) * 100) / 100;
      }
    });
  };

  const handleTopResizeDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (block.locked) return;
    const beforeDoc = useTimelineStore.getState().doc
      ? JSON.parse(JSON.stringify(useTimelineStore.getState().doc))
      : null;
    let moved = false;
    document.body.classList.add('select-none');
    const startY = e.clientY;
    const origStart = block.start_sec;
    const origEnd = block.end_sec;
    const minAllowedStart = getUpperNeighborEndSec(useTimelineStore.getState().doc?.blocks || [], block);
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      if (!moved && Math.abs(dy) < 2) return;
      moved = true;
      const nextStart = Math.max(
        minAllowedStart,
        Math.min(origEnd - 0.5, Math.round((origStart + dy / pxPerSec) * 10) / 10),
      );
      const cpm = calcCpm(block.text, origEnd - nextStart);
      setResizingCpm(cpm);
      mutateDoc(
        (draft) => {
          const t = draft.blocks.find((b) => b.id === block.id);
          if (t && !t.locked) {
            t.start_sec = nextStart;
            t.payload = { ...t.payload, cpm, manual_duration: true };
          }
        },
        { recordUndo: false, save: false, skipResolve: true },
      );
    };
    const onUp = () => {
      document.body.classList.remove('select-none');
      setResizingCpm(null);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      if (moved) {
        if (beforeDoc) useTimelineStore.getState().commitUndoSnapshot(beforeDoc);
        useTimelineStore.getState().saveNow();
      }
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  const handleBottomResizeDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (block.locked) return;
    const beforeDoc = useTimelineStore.getState().doc
      ? JSON.parse(JSON.stringify(useTimelineStore.getState().doc))
      : null;
    let moved = false;
    document.body.classList.add('select-none');
    const startY = e.clientY;
    const origEnd = block.end_sec;
    const startSec = block.start_sec;
    const maxAllowedEnd = getLowerNeighborStartSec(useTimelineStore.getState().doc?.blocks || [], block);
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      if (!moved && Math.abs(dy) < 2) return;
      moved = true;
      let nextDur = Math.max(0.5, origEnd - startSec + dy / pxPerSec);
      let cpm = calcCpm(block.text, nextDur);

      if (!ev.altKey) {
        for (const preset of speechProfile.preset_cpm) {
          if (Math.abs(cpm - preset) <= 18) {
            cpm = preset;
            nextDur = Math.max(0.5, (chars / preset) * 60);
            break;
          }
        }
      }

      const nextEnd = Math.min(maxAllowedEnd, Math.round((startSec + nextDur) * 100) / 100);
      setResizingCpm(calcCpm(block.text, nextEnd - startSec));
      mutateDoc(
        (draft) => {
          const t = draft.blocks.find((b) => b.id === block.id);
          if (t && !t.locked) {
            t.end_sec = Math.max(startSec + 0.5, nextEnd);
            t.payload = { ...t.payload, cpm: calcCpm(block.text, t.end_sec - startSec), manual_duration: true };
          }
        },
        { recordUndo: false, save: false, skipResolve: true },
      );
    };

    const onUp = () => {
      document.body.classList.remove('select-none');
      setResizingCpm(null);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      if (moved) {
        if (beforeDoc) useTimelineStore.getState().commitUndoSnapshot(beforeDoc);
        useTimelineStore.getState().saveNow();
      }
    };

    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  const isTooFast = currentCpm > speechProfile.warn_max_cpm;
  const isTooSlow = currentCpm < speechProfile.warn_min_cpm;

  return (
    <div
      data-block-id={block.id}
      data-block-interactive="true"
      onClick={(e) => {
        e.stopPropagation();
        toggleSelectId(block.id, e.shiftKey || e.metaKey || e.ctrlKey);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (isEditing) return;
        onStartBatchDrag(e, block);
      }}
      className={cn(
        'selectable-block animate-card-drop absolute left-2.5 right-2.5 rounded-2xl border group flex flex-col px-4 py-3 bg-white',
        selected ? 'z-20' : 'z-10',
      )}
      style={{
        top: `${topPaddingPx + block.start_sec * pxPerSec}px`,
        height: `${heightPx}px`,
        borderColor: selected ? '#1A73E8' : '#DDE3EA',
        borderStyle: isLifted ? 'dashed' : 'solid',
        opacity: isLifted ? 0.25 : 1,
        boxShadow: selected ? '0 0 0 3px rgba(26, 115, 232, 0.16), var(--card-hover-shadow)' : undefined,
        color: '#1F1F1F',
      }}
    >
      {!block.locked && (
        <>
          <EdgeHandle position="top" visible={selected} onPointerDown={handleTopResizeDown} title="拖动调整开始时间" />
          <EdgeHandle position="bottom" visible={selected} onPointerDown={handleBottomResizeDown} title="拖动调节口播时长与语速" />
        </>
      )}

      <div className="flex items-center justify-between gap-2 pb-1.5 select-none shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-mono tabular-nums text-[#5F6368]">
            {formatSec(block.start_sec)} – {formatSec(block.end_sec)}
          </span>
          <span
            className="text-[11px] px-2 py-0.5 rounded-full tabular-nums font-medium"
            style={{
              backgroundColor: isTooFast ? '#FEE2E2' : isTooSlow ? '#DBEAFE' : '#F7F8FA',
              color: isTooFast ? '#B91C1C' : isTooSlow ? '#1D4ED8' : '#5F6368',
            }}
          >
            {currentCpm} 字/分
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
          {!block.locked && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                mutateDoc((draft) => {
                  draft.blocks = draft.blocks.filter((b) => b.id !== block.id);
                });
              }}
              className="vts-icon-btn hover:!text-[#E11D48]"
              title="删除口播块"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <LockButton
            locked={block.locked}
            onToggle={() =>
              mutateDoc((draft) => {
                const t = draft.blocks.find((b) => b.id === block.id);
                if (t) t.locked = !t.locked;
              })
            }
          />
        </div>
      </div>

      <div
        className="flex-1 overflow-y-auto text-[14px] leading-relaxed cursor-text"
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (!block.locked) setEditingBlockId(block.id);
        }}
        onClick={(e) => {
          if (!block.locked && !isEditing) {
            e.stopPropagation();
            toggleSelectId(block.id, false);
            setEditingBlockId(block.id);
          }
        }}
      >
        {isEditing ? (
          <textarea
            ref={textareaRef}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onBlur={commitEdit}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitEdit();
              } else if (e.key === 'Escape') {
                setDraftText(block.text);
                setEditingBlockId(null);
              }
            }}
            placeholder="口播文案"
            className="w-full h-full bg-transparent border-0 outline-none ring-0 shadow-none p-0 m-0 resize-none text-[14px] leading-relaxed text-[#1F1F1F]"
          />
        ) : (
          <div className="a-roll-md text-[14px] leading-relaxed text-[#1F1F1F]">
            {block.text ? (
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{block.text}</ReactMarkdown>
            ) : (
              <span className="text-[14px] leading-relaxed text-[#9CA3AF]">口播文案</span>
            )}
          </div>
        )}
      </div>

      {resizingCpm !== null && (
        <>
          <div
            className="absolute left-3 right-3 border-t border-dashed pointer-events-none z-30 flex justify-end"
            style={{ top: `${Math.max(20, fastHeightPx)}px`, borderColor: '#B91C1C' }}
          >
            <span className="text-[10px] font-medium px-2 py-0.5 -mt-3 rounded-full bg-[#FEE2E2] text-[#B91C1C] shadow-xs">
              475 字/分 · 极快
            </span>
          </div>
          <div
            className="absolute left-3 right-3 border-t border-dashed pointer-events-none z-30 flex justify-end"
            style={{ top: `${Math.max(36, slowHeightPx)}px`, borderColor: '#1D4ED8' }}
          >
            <span className="text-[10px] font-medium px-2 py-0.5 -mt-3 rounded-full bg-[#DBEAFE] text-[#1D4ED8] shadow-xs">
              216 字/分 · 极慢
            </span>
          </div>
        </>
      )}

      {resizingCpm !== null && (isTooFast || isTooSlow) && (
        <div
          className="absolute left-4 -bottom-9 z-40 px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap shadow-md"
          style={{
            backgroundColor: isTooFast ? '#FEE2E2' : '#DBEAFE',
            color: isTooFast ? '#B91C1C' : '#1D4ED8',
          }}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>{isTooFast ? `语速偏快（${resizingCpm} 字/分）` : `语速偏慢（${resizingCpm} 字/分）`}</span>
        </div>
      )}
    </div>
  );
};
