import React, { useEffect, useRef, useState } from 'react';
import { Music, Sparkles, Settings, Trash2, GitCompareArrows, X, Plus } from 'lucide-react';
import { toast } from 'sonner';
import type { Block, EmotionNode } from '../../types';
import { api } from '../../lib/api';
import { decodeAudioPeaks } from '../../lib/audio';
import { cn, formatSec, uid } from '../../lib/utils';
import { getLowerNeighborStartSec, getUpperNeighborEndSec } from '../../lib/layout';
import { useTimelineStore } from '../../store/useTimelineStore';
import { EdgeHandle } from '../EdgeHandle';
import { LockButton } from '../LockButton';
import { MusicSettingsModal } from '../dialogs/MusicSettingsModal';

interface MusicBlockProps {
  block: Block;
  slug: string;
  canvasSlug: string;
  pxPerSec: number;
  topPaddingPx: number;
  selected: boolean;
  isLifted?: boolean;
  onStartBatchDrag: (e: React.PointerEvent, block: Block) => void;
}

export const MusicBlock: React.FC<MusicBlockProps> = ({
  block,
  slug,
  canvasSlug,
  pxPerSec,
  topPaddingPx,
  selected,
  isLifted = false,
  onStartBatchDrag,
}) => {
  const { mutateDoc, toggleSelectId } = useTimelineStore();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [axisHoverY, setAxisHoverY] = useState<number | null>(null);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const isTransition = Boolean(block.payload?.is_transition);
  const dur = Math.max(0.5, block.end_sec - block.start_sec);
  const heightPx = Math.max(isTransition ? 38 : 112, dur * pxPerSec);
  const audioFilePath = String(block.payload?.audio_file_path || '');
  const nodes: EmotionNode[] = Array.isArray(block.payload?.emotion_nodes)
    ? [...block.payload.emotion_nodes].sort((a, b) => a.offset_sec - b.offset_sec)
    : [];

  useEffect(() => {
    if (!audioFilePath || isTransition) {
      setPeaks(null);
      return;
    }
    let cancelled = false;
    decodeAudioPeaks(api.audioStreamUrl(slug, canvasSlug, block.id), 120)
      .then((p) => {
        if (!cancelled) setPeaks(p);
      })
      .catch(() => {
        if (!cancelled) setPeaks(null);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, canvasSlug, block.id, audioFilePath, isTransition]);

  useEffect(() => {
    const cvs = canvasRef.current;
    if (!cvs || !peaks) return;
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    const w = cvs.width;
    const h = cvs.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(124, 58, 237, 0.14)';
    const barH = h / peaks.length;
    peaks.forEach((p, idx) => {
      const bw = p * (w * 0.65);
      ctx.fillRect((w - bw) / 2, idx * barH, bw, Math.max(1, barH - 0.8));
    });
  }, [peaks, heightPx]);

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
              Math.min(origEnd - 1.0, Math.round((origStart + dy / pxPerSec) * 10) / 10),
            );
          } else {
            t.end_sec = Math.min(
              maxAllowedEnd,
              Math.max(origStart + 1.0, Math.round((origEnd + dy / pxPerSec) * 10) / 10),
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

  const handleCopyAskAIPrompt = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await api.getMusicPrompt(slug, canvasSlug, block.id);
      await navigator.clipboard.writeText(res.prompt);
      toast.success(`已复制「问 AI 配乐」引导提示词（约 ${res.estimated_tokens} Tokens）`);
    } catch (err: any) {
      toast.error(`生成失败：${err.message}`);
    }
  };

  // 底部接缝转场块：居中规范胶囊，整齐跨接不互相压叠
  if (isTransition) {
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
          'selectable-block animate-card-drop absolute left-3 right-3 rounded-full border px-3 py-1.5 text-[11px] flex items-center gap-1.5 bg-white shadow-sm',
          selected ? 'z-30' : 'z-20',
        )}
        style={{
          top: `${topPaddingPx + block.start_sec * pxPerSec}px`,
          height: `${heightPx}px`,
          borderColor: selected ? '#1A73E8' : '#C4B5FD',
          borderStyle: isLifted ? 'dashed' : 'solid',
          opacity: isLifted ? 0.25 : 1,
          color: '#3B0764',
        }}
      >
        <GitCompareArrows className="w-3.5 h-3.5 shrink-0 text-[#7C3AED]" />
        <input
          value={block.text}
          disabled={block.locked}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => {
            const v = e.target.value;
            mutateDoc((d) => {
              const t = d.blocks.find((x) => x.id === block.id);
              if (t && !t.locked) t.text = v;
            });
          }}
          placeholder="转场效果"
          className="flex-1 bg-transparent outline-none text-[11px] min-w-0 font-medium placeholder:text-[#7C3AED]/45"
        />
        {!block.locked && (
          <button
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              mutateDoc((d) => {
                d.blocks = d.blocks.filter((x) => x.id !== block.id);
              });
            }}
            className="w-5 h-5 rounded-full flex items-center justify-center text-[#7C3AED]/70 hover:text-[#E11D48] hover:bg-[#FFF1F2] shrink-0 transition-colors"
            title="删除此转场"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
    );
  }

  const addNodeAtY = (y: number) => {
    if (block.locked) return;
    const offsetSec = Math.max(0, Math.min(dur, Math.round((y / pxPerSec) * 10) / 10));
    const nid = uid('en');
    mutateDoc((d) => {
      const t = d.blocks.find((x) => x.id === block.id);
      if (!t || t.locked) return;
      const list = Array.isArray(t.payload.emotion_nodes) ? t.payload.emotion_nodes : [];
      list.push({ id: nid, offset_sec: offsetSec, energy: 0.5, label: '', anchor_ref: null });
      list.sort((a: EmotionNode, b: EmotionNode) => a.offset_sec - b.offset_sec);
      t.payload.emotion_nodes = list;
    });
    setEditingNodeId(nid);
    setAxisHoverY(null);
  };

  const handleDragNode = (e: React.PointerEvent, node: EmotionNode) => {
    e.stopPropagation();
    if (block.locked) return;
    document.body.classList.add('select-none');
    const startY = e.clientY;
    const origOff = node.offset_sec;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      const nextOff = Math.max(0, Math.min(dur, Math.round((origOff + (ev.clientY - startY) / pxPerSec) * 10) / 10));
      mutateDoc(
        (d) => {
          const t = d.blocks.find((x) => x.id === block.id);
          const targetNode = t?.payload?.emotion_nodes?.find((n: EmotionNode) => n.id === node.id);
          if (targetNode) targetNode.offset_sec = nextOff;
        },
        { recordUndo: false, save: false },
      );
    };
    const onUp = () => {
      document.body.classList.remove('select-none');
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      useTimelineStore.getState().saveNow();
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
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
        onPointerDown={(e) => {
          e.stopPropagation();
          onStartBatchDrag(e, block);
        }}
        className={cn(
          'selectable-block animate-card-drop absolute left-2 right-2 rounded-2xl border flex flex-col group',
          selected ? 'z-20' : 'z-10',
        )}
        style={{
          top: `${topPaddingPx + block.start_sec * pxPerSec}px`,
          height: `${heightPx}px`,
          backgroundColor: '#F5F3FF',
          borderColor: selected ? '#1A73E8' : '#DDD6FE',
          borderStyle: isLifted ? 'dashed' : 'solid',
          opacity: isLifted ? 0.25 : 1,
          boxShadow: selected ? '0 0 0 3px rgba(26, 115, 232, 0.16), var(--card-hover-shadow)' : undefined,
          color: '#3B0764',
        }}
      >
        {!block.locked && (
          <>
            <EdgeHandle position="top" visible={selected} onPointerDown={makeResizeHandler('top')} />
            <EdgeHandle position="bottom" visible={selected} onPointerDown={makeResizeHandler('bottom')} />
          </>
        )}

        <div className="px-3 py-2 flex items-center justify-between gap-1 border-b border-[#DDD6FE] shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <Music className="w-3.5 h-3.5 shrink-0 text-[#7C3AED]" />
            <span
              className="text-xs font-semibold truncate"
              style={{ color: block.payload?.chapter_name ? undefined : 'rgba(59, 7, 100, 0.42)' }}
            >
              {block.payload?.chapter_name || '音乐章节'}
            </span>
          </div>

          <div className="flex items-center gap-0.5 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
            <button onClick={handleCopyAskAIPrompt} className="vts-icon-btn text-[#7C3AED]" title="复制「问 AI 配乐」引导提示词">
              <Sparkles className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => setSettingsOpen(true)} className="vts-icon-btn" title="音乐段落设置（挂载本地 MP3）">
              <Settings className="w-3.5 h-3.5" />
            </button>
            {!block.locked && (
              <button
                onClick={() =>
                  mutateDoc((d) => {
                    d.blocks = d.blocks.filter((x) => x.id !== block.id);
                  })
                }
                className="vts-icon-btn hover:!text-[#E11D48]"
                title="删除音乐段落"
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

        {/* 主体：仅鼠标靠近左侧垂直轴时跳出小 + 号，点 + 号才新增转折点（不点不新增） */}
        <div className="flex-1 relative overflow-hidden my-2">
          {peaks && (
            <canvas
              ref={canvasRef}
              width={120}
              height={Math.max(50, Math.round(heightPx - 56))}
              className="absolute inset-0 w-full h-full pointer-events-none"
            />
          )}

          {/* 垂直淡紫直线（严格收尾于内部容器上下边缘，绝不断裂出界） */}
          <div className="absolute top-2 bottom-2 left-5 w-0.5 rounded-full bg-[#7C3AED]/45 pointer-events-none" />

          {/* 仅沿左侧垂直轴的悬停感应热区（宽 36px），移上去才浮现小 + 号 */}
          {!block.locked && (
            <div
              data-block-interactive="true"
              className="absolute top-1 bottom-1 left-0.5 w-9 z-10 cursor-pointer"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const y = Math.max(12, Math.min(rect.height - 12, e.clientY - rect.top));
                setAxisHoverY(y);
              }}
              onMouseLeave={() => setAxisHoverY(null)}
              onClick={(e) => {
                e.stopPropagation();
              }}
            >
              {axisHoverY !== null && (
                <button
                  type="button"
                  data-block-interactive="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    addNodeAtY(axisHoverY);
                  }}
                  style={{ top: `${axisHoverY}px` }}
                  className="absolute left-[19px] -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-[#7C3AED] text-white flex items-center justify-center shadow-md hover:scale-110 transition-transform z-30"
                  title="点击在此处新增情绪转折点"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {nodes.map((node) => {
            const innerH = Math.max(40, heightPx - 64);
            const topPx = Math.max(12, Math.min(innerH - 12, node.offset_sec * pxPerSec));
            const isEditingNode = editingNodeId === node.id;
            return (
              <div
                key={node.id}
                data-block-interactive="true"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                style={{ top: `${topPx}px` }}
                className="absolute left-3.5 right-2 -translate-y-1/2 flex items-center gap-2 group/node z-20"
              >
                <div
                  onPointerDown={(e) => handleDragNode(e, node)}
                  className="w-3.5 h-3.5 rounded-full border-2 border-[#7C3AED] bg-white shrink-0 cursor-ns-resize shadow-xs transition-transform hover:scale-125"
                  title={`${formatSec(block.start_sec + node.offset_sec)}（上下拖动对齐）`}
                />
                <div className="flex-1 min-w-0 flex items-center gap-1 px-2 py-0.5 rounded-lg border border-[#DDD6FE] bg-white text-[11px] shadow-2xs">
                  {isEditingNode && !block.locked ? (
                    <input
                      autoFocus
                      value={node.label}
                      onChange={(e) => {
                        const v = e.target.value;
                        mutateDoc((d) => {
                          const t = d.blocks.find((x) => x.id === block.id);
                          const tn = t?.payload?.emotion_nodes?.find((x: EmotionNode) => x.id === node.id);
                          if (tn) tn.label = v;
                        });
                      }}
                      onBlur={() => setEditingNodeId(null)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === 'Escape') setEditingNodeId(null);
                      }}
                      placeholder="节点说明"
                      className="w-full bg-transparent outline-none text-[11px] font-medium placeholder:text-[#7C3AED]/45"
                    />
                  ) : (
                    <span
                      onClick={() => !block.locked && setEditingNodeId(node.id)}
                      className="truncate flex-1 cursor-text font-medium"
                      style={{ color: node.label ? undefined : 'rgba(59, 7, 100, 0.4)' }}
                    >
                      {node.label || '情绪点'}
                    </span>
                  )}

                  {!block.locked && (
                    <button
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() =>
                        mutateDoc((d) => {
                          const t = d.blocks.find((x) => x.id === block.id);
                          if (t) {
                            t.payload.emotion_nodes = (t.payload.emotion_nodes || []).filter(
                              (x: EmotionNode) => x.id !== node.id,
                            );
                          }
                        })
                      }
                      className="w-6 h-6 rounded-md flex items-center justify-center text-[#7C3AED]/65 hover:text-[#E11D48] hover:bg-[#FFF1F2] shrink-0 transition-colors"
                      title="删除此情绪节点"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <MusicSettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} slug={slug} canvasSlug={canvasSlug} block={block} />
    </>
  );
};
