import React from 'react';
import {
  MessageSquareText,
  StickyNote,
  Camera,
  Music,
  GitCompareArrows,
  Volume2,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { TrackName } from '../types';

export interface DockTemplate {
  id: string;
  label: string;
  track: TrackName;
  defaultDuration: number;
  tags?: string[];
  payload?: Record<string, any>;
}

const TRACK_CHIP_STYLE: Record<TrackName, { bg: string; border: string; color: string }> = {
  a_roll: { bg: '#FFFFFF', border: '#DDE3EA', color: '#1F1F1F' },
  b_roll: { bg: '#EFF6FF', border: '#BFDBFE', color: '#1E40AF' },
  music: { bg: '#F5F3FF', border: '#DDD6FE', color: '#7C3AED' },
  sfx: { bg: '#FFF1F2', border: '#FECDD3', color: '#BE123C' },
  notes: { bg: '#FEFCE8', border: '#FEF08A', color: '#854D0E' },
};

interface DockDraggableItemProps {
  template: DockTemplate;
  icon: React.ReactNode;
  isDraggingThis: boolean;
  onStartDockDrag: (e: React.PointerEvent, tpl: DockTemplate) => void;
}

/** 唯一平级可拖拽元件按钮：7 个按钮 100% 共用完全相同的原生 Pointer Events 拖拽逻辑 */
const DockDraggableItem: React.FC<DockDraggableItemProps> = ({
  template,
  icon,
  isDraggingThis,
  onStartDockDrag,
}) => {
  const st = TRACK_CHIP_STYLE[template.track];
  return (
    <button
      type="button"
      draggable={false}
      data-block-interactive="true"
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        onStartDockDrag(e, template);
      }}
      className="h-11 px-3.5 rounded-2xl text-xs font-semibold flex items-center gap-2 border transition-all hover:-translate-y-0.5 hover:shadow-sm cursor-grab active:cursor-grabbing touch-none select-none"
      style={{
        borderColor: st.border,
        backgroundColor: st.bg,
        color: st.color,
        opacity: isDraggingThis ? 0.35 : 1,
      }}
      title="按住直接拖进对应轨道，或单击在播放头处插入"
    >
      <span className="pointer-events-none flex items-center">{icon}</span>
      <span className="pointer-events-none">{template.label}</span>
    </button>
  );
};

interface BottomDockProps {
  dockRef: React.RefObject<HTMLDivElement | null>;
  draggingExistingCount: number;
  isDeleteHover: boolean;
  draggingNewTemplateId: string | null;
  isCancelHover: boolean;
  onStartDockDrag: (e: React.PointerEvent, tpl: DockTemplate) => void;
}

export const BottomDock: React.FC<BottomDockProps> = ({
  dockRef,
  draggingExistingCount,
  isDeleteHover,
  draggingNewTemplateId,
  isCancelHover,
  onStartDockDrag,
}) => {
  const showDeleteOverlay = draggingExistingCount > 0;
  const showCancelOverlay = Boolean(draggingNewTemplateId);
  const activeRed = isDeleteHover || isCancelHover;

  return (
    <div
      ref={dockRef}
      data-block-interactive="true"
      className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 min-h-[68px] px-4 py-2.5 rounded-[24px] border bg-white backdrop-blur-md select-none flex items-center justify-center transition-all duration-200 overflow-hidden"
      style={{
        borderColor: activeRed ? '#E11D48' : showDeleteOverlay || showCancelOverlay ? '#FDA4AF' : '#EAEEF4',
        boxShadow: activeRed
          ? '0 10px 34px rgba(225, 29, 72, 0.22)'
          : '0 8px 30px rgba(15, 23, 42, 0.08)',
      }}
    >
      {/* 全部 7 个平级按钮永远保持挂载，绝不卸载 */}
      <div className="flex items-center gap-2.5">
        {/* 左区：口播块、备注磁贴 */}
        <div className="flex items-center gap-2">
          <DockDraggableItem
            template={{
              id: 'a_roll',
              label: '口播块',
              track: 'a_roll',
              defaultDuration: 5.0,
              payload: { cpm: 335 },
            }}
            icon={<MessageSquareText className="w-4 h-4" />}
            isDraggingThis={draggingNewTemplateId === 'a_roll'}
            onStartDockDrag={onStartDockDrag}
          />
          <DockDraggableItem
            template={{
              id: 'notes',
              label: '备注磁贴',
              track: 'notes',
              defaultDuration: 5.0,
              tags: ['创作意图'],
              payload: { note_kind: 'intent', author: 'human' },
            }}
            icon={<StickyNote className="w-4 h-4" />}
            isDraggingThis={draggingNewTemplateId === 'notes'}
            onStartDockDrag={onStartDockDrag}
          />
        </div>

        <div className="w-px h-7 bg-[#EAEEF4]" />

        {/* 中区：画面镜头二合一（落入 B 轨后在卡片顶部 5 个标签自由切换） */}
        <div className="flex items-center gap-2">
          <DockDraggableItem
            template={{
              id: 'b_roll',
              label: '画面镜头',
              track: 'b_roll',
              defaultDuration: 6.0,
              tags: ['实拍'],
              payload: {
                category: 'actual',
                shot_kind: 'live_action',
                render_mode: null,
                media_links: [],
              },
            }}
            icon={<Camera className="w-4 h-4" />}
            isDraggingThis={draggingNewTemplateId === 'b_roll'}
            onStartDockDrag={onStartDockDrag}
          />
        </div>

        <div className="w-px h-7 bg-[#EAEEF4]" />

        {/* 右区：音乐段落、音乐转场、短音效 */}
        <div className="flex items-center gap-2">
          <DockDraggableItem
            template={{
              id: 'music_seg',
              label: '音乐段落',
              track: 'music',
              defaultDuration: 24.0,
              tags: ['AI 配乐'],
              payload: {
                is_transition: false,
                chapter_name: '',
                source_mode: 'ai_gen',
                audio_file_path: '',
                emotion_nodes: [],
              },
            }}
            icon={<Music className="w-4 h-4" />}
            isDraggingThis={draggingNewTemplateId === 'music_seg'}
            onStartDockDrag={onStartDockDrag}
          />
          <DockDraggableItem
            template={{
              id: 'music_tr',
              label: '音乐转场',
              track: 'music',
              defaultDuration: 2.5,
              tags: ['音乐转场'],
              payload: { is_transition: true },
            }}
            icon={<GitCompareArrows className="w-4 h-4" />}
            isDraggingThis={draggingNewTemplateId === 'music_tr'}
            onStartDockDrag={onStartDockDrag}
          />
          <DockDraggableItem
            template={{
              id: 'sfx',
              label: '短音效',
              track: 'sfx',
              defaultDuration: 3.0,
              tags: [],
              payload: {},
            }}
            icon={<Volume2 className="w-4 h-4" />}
            isDraggingThis={draggingNewTemplateId === 'sfx'}
            onStartDockDrag={onStartDockDrag}
          />
        </div>
      </div>

      {/* 柔和珊瑚红覆盖遮罩（不卸载底层按钮） */}
      {(showDeleteOverlay || showCancelOverlay) && (
        <div
          className="absolute inset-0 z-10 rounded-[24px] flex items-center justify-center gap-2.5 text-sm font-semibold px-6 transition-colors duration-150 pointer-events-none"
          style={{
            backgroundColor: activeRed ? '#FFF1F2' : 'rgba(255, 241, 242, 0.94)',
            color: '#E11D48',
          }}
        >
          {showDeleteOverlay ? (
            <>
              <Trash2 className={`w-5 h-5 transition-transform ${isDeleteHover ? 'scale-125' : ''}`} />
              <span>
                {isDeleteHover
                  ? `松手删除该卡片（共 ${draggingExistingCount} 张，支持 Ctrl+Z 撤回）`
                  : '拖到此处松手即可删除该卡片'}
              </span>
            </>
          ) : (
            <>
              <XCircle className={`w-5 h-5 transition-transform ${isCancelHover ? 'scale-125' : ''}`} />
              <span>{isCancelHover ? '松手取消添加' : '拖回此处松手可取消添加'}</span>
            </>
          )}
        </div>
      )}
    </div>
  );
};
