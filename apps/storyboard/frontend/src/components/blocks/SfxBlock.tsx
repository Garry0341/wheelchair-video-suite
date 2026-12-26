import React, { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Volume2, Trash2, ChevronDown } from 'lucide-react';
import type { Block } from '../../types';
import { cn } from '../../lib/utils';
import { getLowerNeighborStartSec, getUpperNeighborEndSec } from '../../lib/layout';
import { useTimelineStore } from '../../store/useTimelineStore';
import { EdgeHandle } from '../EdgeHandle';
import { LockButton } from '../LockButton';

interface SfxBlockProps {
  block: Block;
  pxPerSec: number;
  topPaddingPx: number;
  selected: boolean;
  isLifted?: boolean;
  onStartBatchDrag: (e: React.PointerEvent, block: Block) => void;
}

/**
 * SFX 音效轨：
 * - 已删除窄轨冗余时间戳，锁定态使用 compact 胶囊绝不溢出卡片右边界
 * - 音效预设使用 Popover 浮层（不挤占卡片内部高度，拖动时自动关闭不乱飞）
 * - 垃圾桶删除按钮常驻显示
 */
export const SfxBlock: React.FC<SfxBlockProps> = ({
  block,
  pxPerSec,
  topPaddingPx,
  selected,
  isLifted = false,
  onStartBatchDrag,
}) => {
  const { sfxLibrary, mutateDoc, toggleSelectId, setEditingBlockId } = useTimelineStore();
  const [presetOpen, setPresetOpen] = useState(false);

  const dur = Math.max(1.2, block.end_sec - block.start_sec);
  const heightPx = Math.max(76, dur * pxPerSec);
  const groups = sfxLibrary?.groups || [];

  const insertPreset = (shortLabel: string, aiDesc: string) => {
    if (block.locked) return;
    mutateDoc((d) => {
      const t = d.blocks.find((x) => x.id === block.id);
      if (!t || t.locked) return;
      const snippet = `${shortLabel}（${aiDesc}）`;
      t.text = t.text.trim() ? `${t.text.trim()}；${snippet}` : snippet;
      if (!t.tags.includes(shortLabel)) t.tags = [...t.tags, shortLabel];
    });
    setPresetOpen(false);
  };

  const makeResizeHandler = (edge: 'top' | 'bottom') => (e: React.PointerEvent) => {
    e.stopPropagation();
    if (block.locked) return;
    setPresetOpen(false);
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
        setPresetOpen(false);
        onStartBatchDrag(e, block);
      }}
      className={cn(
        'selectable-block animate-card-drop absolute left-2 right-2 rounded-2xl border px-3 py-2.5 flex flex-col group overflow-hidden',
        selected ? 'z-20' : 'z-10',
      )}
      style={{
        top: `${topPaddingPx + block.start_sec * pxPerSec}px`,
        height: `${heightPx}px`,
        backgroundColor: '#FFF1F2',
        borderColor: selected ? '#1A73E8' : '#FECDD3',
        borderStyle: isLifted ? 'dashed' : 'solid',
        opacity: isLifted ? 0.25 : 1,
        boxShadow: selected ? '0 0 0 3px rgba(26, 115, 232, 0.16), var(--card-hover-shadow)' : undefined,
        color: '#BE123C',
      }}
    >
      {!block.locked && (
        <>
          <EdgeHandle position="top" visible={selected} onPointerDown={makeResizeHandler('top')} />
          <EdgeHandle position="bottom" visible={selected} onPointerDown={makeResizeHandler('bottom')} />
        </>
      )}

      {/* 顶部：单行紧凑预设 Popover + 常驻删/紧凑锁（无多余时间戳，绝不溢出） */}
      <div className="flex items-center justify-between gap-1 pb-1.5 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
        <Popover.Root open={presetOpen} onOpenChange={setPresetOpen}>
          <Popover.Trigger asChild>
            <button
              disabled={block.locked}
              className="h-7 px-2 rounded-lg bg-white/90 border border-[#FECDD3] text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-white transition-colors whitespace-nowrap shrink-0"
              title="从音效库预设快速插入"
            >
              <Volume2 className="w-3 h-3 shrink-0" />
              <span>预设</span>
              <ChevronDown className={cn('w-3 h-3 shrink-0 transition-transform', presetOpen && 'rotate-180')} />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="bottom"
              align="start"
              sideOffset={6}
              onPointerDown={(e) => e.stopPropagation()}
              className="z-50 w-64 rounded-2xl border border-[#FECDD3] bg-white p-3 shadow-xl space-y-2 max-h-60 overflow-y-auto"
            >
              {groups.map((g) => (
                <div key={g.name} className="space-y-1">
                  <div className="text-[10px] font-semibold text-[#80868B]">{g.name}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {g.items.map((it) => (
                      <button
                        key={it.id}
                        onClick={() => insertPreset(it.short_label, it.ai_desc)}
                        className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#FFF1F2] text-[#BE123C] hover:bg-[#FECDD3]/60 transition-colors"
                        title={it.ai_desc}
                      >
                        + {it.short_label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        <div className="flex items-center gap-0.5 shrink-0">
          {!block.locked && (
            <button
              onClick={() =>
                mutateDoc((d) => {
                  d.blocks = d.blocks.filter((x) => x.id !== block.id);
                })
              }
              className="vts-icon-btn hover:!text-[#E11D48]"
              title="删除音效卡"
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

      {/* 主体：Notion 式原位无缝透明编辑 */}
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
        placeholder="音效描述"
        className="flex-1 bg-transparent border-0 outline-none ring-0 shadow-none p-0 m-0 resize-none text-xs leading-relaxed text-[#881337] placeholder:text-[#BE123C]/45"
      />
    </div>
  );
};
