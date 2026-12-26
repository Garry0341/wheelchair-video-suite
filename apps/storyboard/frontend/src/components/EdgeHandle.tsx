import React from 'react';
import { cn } from '../lib/utils';

interface EdgeHandleProps {
  position: 'top' | 'bottom';
  visible: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  title?: string;
}

/**
 * 剪映式「白色立体胶囊拉手」：
 * - 抓取热区 20px 高，极易捏住上下拉伸
 * - 视觉呈现 56px × 8px 白色立体圆角胶囊 + 柔和描边与微投影
 */
export const EdgeHandle: React.FC<EdgeHandleProps> = ({ position, visible, onPointerDown, title }) => {
  return (
    <div
      onPointerDown={onPointerDown}
      title={title}
      className={cn(
        'absolute left-0 right-0 h-5 flex items-center justify-center cursor-ns-resize z-30 transition-opacity duration-150 select-none',
        position === 'top' ? '-top-2.5' : '-bottom-2.5',
        visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto',
      )}
    >
      <div
        className="w-14 h-2 rounded-full transition-transform duration-150 hover:scale-x-110 active:scale-x-115"
        style={{
          backgroundColor: '#FFFFFF',
          border: '1.5px solid var(--border-strong)',
          boxShadow: '0 2px 6px rgba(15, 23, 42, 0.16)',
        }}
      />
    </div>
  );
};
