import React from 'react';
import * as Popover from '@radix-ui/react-popover';
import { StickyNote, Trash2 } from 'lucide-react';
import type { Block, NoteKind } from '../../types';
import { cn, formatSec } from '../../lib/utils';
import { getLowerNeighborStartSec, getUpperNeighborEndSec } from '../../lib/layout';
import { useTimelineStore } from '../../store/useTimelineStore';
import { EdgeHandle } from '../EdgeHandle';
import { LockButton } from '../LockButton';

interface NotesBlockProps {
  block: Block;
  pxPerSec: number;
  topPaddingPx: number;
  collapsed: boolean;
  selected: boolean;
  isLifted?: boolean;
  onStartBatchDrag: (e: React.PointerEvent, block: Block) => void;
}

const NOTE_KINDS: { kind: NoteKind; shortLabel: string; label: string }[] = [
  { kind: 'intent', shortLabel: '意图', label: '创作意图' },
  { kind: 'review', shortLabel: '批注', label: '修改批注' },
  { kind: 'praise', shortLabel: '好评', label: '保留好评' },
];

export const NotesBlock: React.FC<NotesBlockProps> = ({
  block,
  pxPerSec,
  topPaddingPx,
  collapsed,
  selected,
  isLifted = false,
  onStartBatchDrag,
}) => {
  const { mutateDoc, toggleSelectId, setEditingBlockId } = useTimelineStore();

  const dur = Math.max(0.5, block.end_sec - block.start_sec);
  const heightPx = Math.max(74, dur * pxPerSec);
  const kind = (block.payload?.note_kind || 'intent') as NoteKind;
  const kindLabel = NOTE_KINDS.find((k) => k.kind === kind)?.label || '创作意图';

  const setKind = (next: { kind: NoteKind; label: string }) => {
    if (block.locked) return;
    mutateDoc((d) => {
      const t = d.blocks.find((x) => x.id === block.id);
      if (t && !t.locked) {
        t.payload = { ...t.payload, note_kind: next.kind };
        t.tags = [next.label];
      }
    });
  };

  if (collapsed) {
    return (
      <Popover.Root>
        <Popover.Trigger asChild>
          <button
            data-block-interactive="true"
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute left-1/2 -translate-x-1/2 w-8 h-8 rounded-xl border border-[#FEF08A] bg-[#FEFCE8] text-[#854D0E] flex items-center justify-center hover:scale-105 transition-transform shadow-xs"
            style={{ top: `${topPaddingPx + block.start_sec * pxPerSec}px` }}
            title={`${kindLabel}: ${block.text}`}
          >
            <StickyNote className="w-4 h-4" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="left"
            sideOffset={8}
            className="z-50 w-64 rounded-2xl border border-[#FEF08A] bg-white p-3.5 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between text-[11px] mb-1.5 text-[#5F6368]">
              <span className="px-2 py-0.5 rounded-full font-medium bg-[#FEF9C3] text-[#854D0E]">{kindLabel}</span>
              <span className="font-mono">{formatSec(block.start_sec)}</span>
            </div>
            <div className="leading-relaxed whitespace-pre-wrap text-[#1F1F1F]">{block.text || '（空备注）'}</div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    );
  }

  const makeResizeHandler = (edge: 'top' | 'bottom') => (e: React.PointerEvent) => {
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
    const minAllowedStart = edge === 'top' ? getUpperNeighborEndSec(useTimelineStore.getState().doc?.blocks || [], block) : 0;
    const maxAllowedEnd = edge === 'bottom' ? getLowerNeighborStartSec(useTimelineStore.getState().doc?.blocks || [], block) : Infinity;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const onMove = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      if (!moved && Math.abs(dy) < 2) return;
      moved = true;
      mutateDoc(
        (d) => {
          const t = d.blocks.find((x) => x.id === block.id);
          if (!t || t.locked) return;
          if (edge === 'top') {
            t.start_sec = Math.max(
              minAllowedStart,
              Math.min(origEnd - 0.5, Math.round((origStart + dy / pxPerSec) * 10) / 10),
            );
          } else {
            t.end_sec = Math.min(
              maxAllowedEnd,
              Math.max(origStart + 0.5, Math.round((origEnd + dy / pxPerSec) * 10) / 10),
            );
          }
        },
        { recordUndo: false, save: false, skipResolve: true },
      );
    };
    const onUp = () => {
      document.body.classList.remove('select-none');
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
        onStartBatchDrag(e, block);
      }}
      className={cn(
        'selectable-block animate-card-drop absolute left-2 right-2 rounded-2xl border flex flex-col px-3 py-2.5 group',
        selected ? 'z-20' : 'z-10',
      )}
      style={{
        top: `${topPaddingPx + block.start_sec * pxPerSec}px`,
        height: `${heightPx}px`,
        backgroundColor: '#FEFCE8',
        borderColor: selected ? '#1A73E8' : '#FEF08A',
        borderStyle: isLifted ? 'dashed' : 'solid',
        opacity: isLifted ? 0.25 : 1,
        boxShadow: selected ? '0 0 0 3px rgba(26, 115, 232, 0.16), var(--card-hover-shadow)' : undefined,
        color: '#422006',
      }}
    >
      {!block.locked && (
        <>
          <EdgeHandle position="top" visible={selected} onPointerDown={makeResizeHandler('top')} />
          <EdgeHandle position="bottom" visible={selected} onPointerDown={makeResizeHandler('bottom')} />
        </>
      )}

      {/* 顶部：清爽两字三段切换条（零截断）+ 常驻删/紧凑锁 */}
      <div className="flex items-center justify-between gap-1 pb-1.5 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
        <div className="inline-flex items-center p-0.5 rounded-lg bg-[#FEF08A]/60 shrink-0">
          {NOTE_KINDS.map((nk) => {
            const active = nk.kind === kind;
            return (
              <button
                key={nk.kind}
                disabled={block.locked}
                onClick={() => setKind(nk)}
                title={nk.label}
                className={cn(
                  'py-0.5 px-1.5 rounded-md text-[11px] font-semibold transition-all whitespace-nowrap',
                  active ? 'bg-white text-[#854D0E] shadow-2xs' : 'text-[#854D0E]/70 hover:text-[#854D0E]',
                )}
              >
                {nk.shortLabel}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {!block.locked && (
            <button
              onClick={() =>
                mutateDoc((d) => {
                  d.blocks = d.blocks.filter((x) => x.id !== block.id);
                })
              }
              className="vts-icon-btn hover:!text-[#E11D48]"
              title="删除备注"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <LockButton
            locked={block.locked}
            compact
            onToggle={() =>
              mutateDoc((d) => {
                const t = d.blocks.find((x) => x.id === block.id);
                if (t) t.locked = !t.locked;
              })
            }
          />
        </div>
      </div>

      <textarea
        value={block.text}
        disabled={block.locked}
        onFocus={() => setEditingBlockId(block.id)}
        onBlur={() => setEditingBlockId(null)}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            (e.currentTarget as HTMLTextAreaElement).blur();
          }
        }}
        onChange={(e) => {
          const val = e.target.value;
          mutateDoc((d) => {
            const t = d.blocks.find((x) => x.id === block.id);
            if (t && !t.locked) t.text = val;
          });
        }}
        placeholder="备注"
        className="flex-1 bg-transparent border-0 outline-none ring-0 shadow-none p-0 m-0 resize-none text-xs leading-relaxed"
      />
    </div>
  );
};
