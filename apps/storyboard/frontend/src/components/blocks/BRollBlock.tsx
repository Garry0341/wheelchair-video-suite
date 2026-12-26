import React, { useState } from 'react';
import { Trash2, Plus, X, Film } from 'lucide-react';
import type { Block, BRollCategory, MediaLink, RenderMode, ShotKind } from '../../types';
import { formatSec, cn } from '../../lib/utils';
import { getLowerNeighborStartSec, getUpperNeighborEndSec } from '../../lib/layout';
import { useTimelineStore } from '../../store/useTimelineStore';
import { EdgeHandle } from '../EdgeHandle';
import { LockButton } from '../LockButton';
import { BRollLinkModal } from '../dialogs/BRollLinkModal';

interface BRollBlockProps {
  block: Block;
  pxPerSec: number;
  topPaddingPx: number;
  selected: boolean;
  isLifted?: boolean;
  onStartBatchDrag: (e: React.PointerEvent, block: Block) => void;
}

const SHOT_TABS: { label: string; category: BRollCategory; shot_kind: ShotKind }[] = [
  { label: '实拍', category: 'actual', shot_kind: 'live_action' },
  { label: '照片', category: 'actual', shot_kind: 'photo' },
  { label: '三维', category: 'virtual', shot_kind: 'cg_3d' },
  { label: '网页动效', category: 'virtual', shot_kind: 'web_motion' },
  { label: '全虚拟', category: 'virtual', shot_kind: 'full_virtual' },
];

const PHOTO_MODES: { label: string; value: RenderMode }[] = [
  { label: '静态', value: 'static' },
  { label: '微动效', value: 'ken_burns' },
  { label: '图生视频', value: 'i2v_diffusion' },
];

const VIRTUAL_MODES: { label: string; value: RenderMode }[] = [
  { label: '3D渲染', value: '3d_render' },
  { label: '扩散生视频', value: 'i2v_diffusion' },
  { label: '网页动效', value: 'web_anim' },
];

export const BRollBlock: React.FC<BRollBlockProps> = ({
  block,
  pxPerSec,
  topPaddingPx,
  selected,
  isLifted = false,
  onStartBatchDrag,
}) => {
  const { mutateDoc, toggleSelectId, editingBlockId, setEditingBlockId } = useTimelineStore();
  const isEditing = editingBlockId === block.id;
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [editLinkIdx, setEditLinkIdx] = useState<number | null>(null);

  const dur = Math.max(0.4, block.end_sec - block.start_sec);
  const heightPx = Math.max(78, dur * pxPerSec);

  const shotKind = (block.payload?.shot_kind || 'live_action') as ShotKind;
  const renderMode = (block.payload?.render_mode ?? null) as RenderMode;
  const mediaLinks: MediaLink[] = Array.isArray(block.payload?.media_links) ? block.payload.media_links : [];
  const hasMediaLink = mediaLinks.length > 0;

  const updatePayload = (patch: Record<string, any>, extra?: Partial<Block>) => {
    mutateDoc((draft) => {
      const t = draft.blocks.find((b) => b.id === block.id);
      if (!t || t.locked) return;
      t.payload = { ...t.payload, ...patch };
      if (extra) Object.assign(t, extra);
    });
  };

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
        (draft) => {
          const t = draft.blocks.find((b) => b.id === block.id);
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

  const removeLinkAt = (idx: number) => {
    mutateDoc((d) => {
      const t = d.blocks.find((x) => x.id === block.id);
      if (!t || t.locked) return;
      const arr = Array.isArray(t.payload.media_links) ? [...t.payload.media_links] : [];
      arr.splice(idx, 1);
      t.payload = { ...t.payload, media_links: arr };
    });
  };

  return (
    <>
      <div
        data-block-id={block.id}
        data-block-interactive="true"
        onClick={(e) => {
          e.stopPropagation();
          toggleSelectId(block.id, e.shiftKey || e.metaKey || e.ctrlKey);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (!block.locked) setEditingBlockId(block.id);
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (isEditing) return;
          onStartBatchDrag(e, block);
        }}
        className={cn(
          'selectable-block animate-card-drop absolute left-2.5 right-2.5 rounded-2xl flex flex-col group px-4 py-3 border',
          selected ? 'z-20' : 'z-10',
        )}
        style={{
          top: `${topPaddingPx + block.start_sec * pxPerSec}px`,
          height: `${heightPx}px`,
          backgroundColor: '#EFF6FF',
          borderColor: selected ? '#1A73E8' : hasMediaLink ? '#60A5FA' : '#BFDBFE',
          borderStyle: isLifted ? 'dashed' : 'solid',
          opacity: isLifted ? 0.25 : 1,
          boxShadow: selected ? '0 0 0 3px rgba(26, 115, 232, 0.16), var(--card-hover-shadow)' : undefined,
          color: '#1E293B',
        }}
      >
        {!block.locked && (
          <>
            <EdgeHandle position="top" visible={selected} onPointerDown={makeResizeHandler('top')} title="拖动调整画面入点" />
            <EdgeHandle position="bottom" visible={selected} onPointerDown={makeResizeHandler('bottom')} title="拖动调整画面出点" />
          </>
        )}

        {/* 顶部：清爽类浏览器轻量标签页切换（零浮层乱飞）+ 右上角时间/删/锁 */}
        <div className="flex items-center justify-between gap-2 pb-1.5 shrink-0">
          <div className="flex items-center gap-1 flex-wrap min-w-0" onPointerDown={(e) => e.stopPropagation()}>
            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#DBEAFE]/70">
              {SHOT_TABS.map((tab) => {
                const active = tab.shot_kind === shotKind;
                return (
                  <button
                    key={tab.shot_kind}
                    disabled={block.locked}
                    onClick={() =>
                      updatePayload(
                        {
                          category: tab.category,
                          shot_kind: tab.shot_kind,
                          render_mode: tab.shot_kind === 'photo' ? 'static' : tab.shot_kind === 'full_virtual' ? 'i2v_diffusion' : null,
                        },
                        { tags: [tab.label] },
                      )
                    }
                    className={cn(
                      'px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors',
                      active ? 'bg-white text-[#1E40AF] shadow-2xs' : 'text-[#3B5998]/80 hover:text-[#1E40AF]',
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {(shotKind === 'photo' || shotKind === 'full_virtual') && (
              <div className="inline-flex items-center p-0.5 rounded-lg bg-white/80 border border-[#BFDBFE]">
                {(shotKind === 'photo' ? PHOTO_MODES : VIRTUAL_MODES).map((m) => {
                  const active = m.value === renderMode;
                  return (
                    <button
                      key={String(m.value)}
                      disabled={block.locked}
                      onClick={() => updatePayload({ render_mode: m.value })}
                      className={cn(
                        'px-1.5 py-0.5 rounded-md text-[10.5px] font-medium transition-colors',
                        active ? 'bg-[#1A73E8] text-white' : 'text-[#1E40AF]/80 hover:text-[#1E40AF]',
                      )}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
            <span className="text-[11px] font-mono tabular-nums text-[#5F6368] mr-1">{formatSec(block.start_sec)}</span>
            {!block.locked && (
              <>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditLinkIdx(null);
                    setLinkModalOpen(true);
                  }}
                  className="vts-icon-btn hover:!text-[#1A73E8]"
                  title="关联素材（Media Link）"
                >
                  <Plus className="w-4 h-4" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    mutateDoc((d) => {
                      d.blocks = d.blocks.filter((x) => x.id !== block.id);
                    });
                  }}
                  className="vts-icon-btn hover:!text-[#E11D48]"
                  title="删除画面块"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <LockButton
              locked={block.locked}
              onToggle={() =>
                mutateDoc((d) => {
                  const t = d.blocks.find((x) => x.id === block.id);
                  if (t) t.locked = !t.locked;
                })
              }
            />
          </div>
        </div>

        {/* 中间：Notion 式原位无缝透明编辑（零白框、零抖动） */}
        <div
          className="flex-1 overflow-y-auto text-[13px] leading-relaxed cursor-text"
          onClick={(e) => {
            if (!block.locked && !isEditing) {
              e.stopPropagation();
              toggleSelectId(block.id, false);
              setEditingBlockId(block.id);
            }
          }}
        >
          {isEditing && !block.locked ? (
            <textarea
              autoFocus
              value={block.text}
              onBlur={() => setEditingBlockId(null)}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => {
                const val = e.target.value;
                mutateDoc((d) => {
                  const t = d.blocks.find((x) => x.id === block.id);
                  if (t && !t.locked) t.text = val;
                });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  setEditingBlockId(null);
                } else if (e.key === 'Escape') {
                  setEditingBlockId(null);
                }
              }}
              placeholder="画面描述"
              className="w-full h-full bg-transparent border-0 outline-none ring-0 shadow-none p-0 m-0 resize-none text-[13px] leading-relaxed text-[#1E293B]"
            />
          ) : (
            <div className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[#1E293B]">
              {block.text || <span className="text-[13px] leading-relaxed text-[#9CA3AF]">画面描述</span>}
            </div>
          )}
        </div>

        {/* 底部仅在已挂载素材附件时渲染胶囊，编辑态零额外按钮挤压正文 */}
        {hasMediaLink && (
          <div
            className="mt-1.5 pt-1 flex items-center gap-1.5 flex-wrap shrink-0"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {mediaLinks.map((ml, idx) => (
              <div
                key={`${ml.asset_id}_${ml.file_path}_${idx}`}
                onClick={() => {
                  if (block.locked) return;
                  setEditLinkIdx(idx);
                  setLinkModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] bg-white border border-[#93C5FD] text-[#1A73E8] cursor-pointer hover:brightness-95"
                title={`${ml.file_path} (${ml.source_in} - ${ml.source_out})，点击编辑`}
              >
                <Film className="w-3 h-3 shrink-0" />
                <span className="truncate max-w-[160px] font-mono">{ml.file_path || ml.asset_id}</span>
                {!block.locked && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      removeLinkAt(idx);
                    }}
                    className="rounded-full p-0.5 hover:bg-slate-900/[0.06]"
                    title="移除此素材"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <BRollLinkModal open={linkModalOpen} onOpenChange={setLinkModalOpen} block={block} editIndex={editLinkIdx} />
    </>
  );
};
