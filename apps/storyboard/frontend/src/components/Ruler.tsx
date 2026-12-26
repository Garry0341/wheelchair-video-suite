import React, { useEffect, useRef, useState } from 'react';
import type { Block } from '../types';
import { formatSec } from '../lib/utils';

interface RulerProps {
  totalSec: number;
  pxPerSec: number;
  topPaddingPx: number;
  musicBlocks: Block[];
  playheadSec: number;
  onSeek: (sec: number) => void;
  onWheelZoom: (deltaY: number, clientY: number) => void;
}

/**
 * 左侧精密时间标尺（宽 86px，兼作专属 Ctrl+滚轮 时间轴缩放热区）：
 * - 只有鼠标停在左侧时间轴标尺区时，Ctrl/Meta + 滚轮可平滑缩放时间密度（px_per_sec）
 * - 缩放以鼠标指向的当前时间点为锚点，绝不乱窜
 * - 播放头游标与拖动点严格限定在标尺列内部
 */
export const Ruler: React.FC<RulerProps> = ({
  totalSec,
  pxPerSec,
  topPaddingPx,
  musicBlocks,
  playheadSec,
  onSeek,
  onWheelZoom,
}) => {
  const rulerRef = useRef<HTMLDivElement | null>(null);
  const [hoverSec, setHoverSec] = useState<number | null>(null);
  const wheelCbRef = useRef(onWheelZoom);
  wheelCbRef.current = onWheelZoom;

  // 仅在左侧标尺 DOM 上注册非被动 wheel 监听：鼠标在标尺内按 Ctrl+滚轮时执行时间轴缩放
  useEffect(() => {
    const el = rulerRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        wheelCbRef.current(e.deltaY, e.clientY);
      }
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  // 根据缩放密度（6~90 px/s）自适应主/次刻度，保证数字清晰永不挤压
  const majorStep =
    pxPerSec >= 56 ? 1 : pxPerSec >= 28 ? 2 : pxPerSec >= 14 ? 5 : pxPerSec >= 9 ? 10 : 15;
  const minorStep =
    majorStep === 1 ? 0.5 : majorStep === 2 ? 0.5 : majorStep === 5 ? 1 : majorStep === 10 ? 2 : 5;
  const heightPx = Math.ceil(totalSec * pxPerSec) + topPaddingPx;

  const ticks: { sec: number; major: boolean }[] = [];
  const totalSteps = Math.floor(totalSec / minorStep);
  for (let i = 0; i <= totalSteps; i++) {
    const s = Math.round(i * minorStep * 10) / 10;
    const isMajor = Math.abs(s % majorStep) < 1e-3 || Math.abs((s % majorStep) - majorStep) < 1e-3;
    ticks.push({ sec: s, major: isMajor });
  }

  const secFromClientY = (clientY: number, rectTop: number) => {
    const y = Math.max(0, clientY - rectTop - topPaddingPx);
    return Math.round((y / pxPerSec) * 10) / 10;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    document.body.classList.add('select-none');
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    onSeek(secFromClientY(e.clientY, el.getBoundingClientRect().top));

    const onMove = (ev: PointerEvent) => {
      onSeek(secFromClientY(ev.clientY, el.getBoundingClientRect().top));
    };
    const onUp = () => {
      document.body.classList.remove('select-none');
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  return (
    <div
      ref={rulerRef}
      data-block-interactive="true"
      data-ruler-zoom-zone="true"
      title="拖动定位播放头；鼠标悬停此处按 Ctrl + 滚轮缩放时间轴密度"
      className="w-[86px] shrink-0 relative border-r border-[#EAEEF4] select-none cursor-ns-resize bg-[#F7F8FA] hover:bg-[#EFF4FB]/75 transition-colors"
      style={{ height: `${heightPx}px` }}
      onPointerDown={handlePointerDown}
      onPointerMove={(e) => setHoverSec(secFromClientY(e.clientY, e.currentTarget.getBoundingClientRect().top))}
      onPointerLeave={() => setHoverSec(null)}
    >
      {/* 右边缘极克制 M 轨章节色条 */}
      {musicBlocks
        .filter((m) => !m.payload?.is_transition)
        .map((m, idx) => (
          <div
            key={m.id}
            title={m.payload?.chapter_name || '音乐章节'}
            className="absolute right-0 w-1 rounded-l-sm pointer-events-none"
            style={{
              top: `${topPaddingPx + m.start_sec * pxPerSec}px`,
              height: `${Math.max(6, (m.end_sec - m.start_sec) * pxPerSec)}px`,
              backgroundColor: idx % 2 === 0 ? '#C4B5FD' : '#93C5FD',
              opacity: 0.75,
            }}
          />
        ))}

      {/* 主/次刻度线 */}
      {ticks.map((t) => (
        <div
          key={t.sec}
          className="absolute left-0 right-1.5 flex items-center justify-end pointer-events-none"
          style={{ top: `${topPaddingPx + t.sec * pxPerSec}px` }}
        >
          {t.major ? (
            <>
              <span className="text-[12px] font-semibold font-mono tabular-nums pr-2 -translate-y-1/2 text-[#374151]">
                {formatSec(t.sec).slice(0, 5)}
              </span>
              <div className="w-2.5 h-px bg-[#9CA3AF]" />
            </>
          ) : (
            <div className="w-1.5 h-px bg-[#D1D5DB]" />
          )}
        </div>
      ))}

      {/* 悬停实时时间戳浮标 + Ctrl+滚轮缩放轻提示 */}
      {hoverSec !== null && (
        <div
          className="absolute left-1.5 z-20 px-1.5 py-0.5 rounded-md text-[11px] font-semibold font-mono tabular-nums pointer-events-none bg-white border border-[#D8E0EA] text-[#1F1F1F] shadow-sm"
          style={{ top: `${Math.max(4, topPaddingPx + hoverSec * pxPerSec - 11)}px` }}
        >
          {formatSec(hoverSec)}
        </div>
      )}

      {/* 音频播放头游标（严格仅限于标尺列内部） */}
      <div
        className="absolute left-0 right-0 z-30 pointer-events-none flex items-center"
        style={{ top: `${topPaddingPx + playheadSec * pxPerSec}px` }}
      >
        <div className="w-2.5 h-2.5 rounded-r-full bg-[#1A73E8] shadow-xs" />
        <div className="flex-1 h-0.5 bg-[#1A73E8]" />
      </div>
    </div>
  );
};
