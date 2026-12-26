import React from 'react';
import { Lock, Unlock } from 'lucide-react';

interface LockButtonProps {
  locked: boolean;
  compact?: boolean;
  onToggle: () => void;
}

/**
 * 锁定按钮显性化：
 * - 未锁定：28x28 圆角热区，悬停明确提示「锁定后禁止 AI 修改此卡片」
 * - 已锁定：宽轨展开为「🔒 AI 禁改」胶囊，窄轨(compact)紧凑显示「🔒 禁改」绝不溢出卡片右边界
 */
export const LockButton: React.FC<LockButtonProps> = ({ locked, compact = false, onToggle }) => {
  return (
    <button
      data-block-interactive="true"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      title={locked ? '已锁定（AI 禁改），点击解锁' : '锁定后禁止 AI 修改此卡片'}
      className={
        locked
          ? compact
            ? 'h-7 px-2 rounded-full text-[11px] font-semibold inline-flex items-center gap-0.5 border transition-all shrink-0 whitespace-nowrap'
            : 'h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 border transition-all shrink-0 whitespace-nowrap'
          : 'vts-icon-btn shrink-0'
      }
      style={
        locked
          ? {
              backgroundColor: '#EBF1FD',
              borderColor: '#93C5FD',
              color: '#1A73E8',
            }
          : undefined
      }
    >
      {locked ? (
        <>
          <Lock className="w-3 h-3 shrink-0" />
          <span>{compact ? '禁改' : 'AI 禁改'}</span>
        </>
      ) : (
        <Unlock className="w-3.5 h-3.5" />
      )}
    </button>
  );
};
