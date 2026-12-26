import React, { useState } from 'react'

interface ResizeHandleProps {
  orientation: 'vertical' | 'horizontal'
  onDragStart: (e: React.PointerEvent) => void
  onDoubleClick?: () => void
  title?: string
}

/** 优雅双态隐形拖拽握把（彻底取代亮黄色边框）：
 * - 常态：1px 极细冷灰分割线
 * - 悬停：光标变为 col-resize/row-resize，正中淡入 3px × 28px 圆角小棱棱
 * - 拖拽：微微染为低饱和冷灰蓝
 */
export const ResizeHandle: React.FC<ResizeHandleProps> = ({
  orientation,
  onDragStart,
  onDoubleClick,
  title,
}) => {
  const [dragging, setDragging] = useState(false)
  const isV = orientation === 'vertical'

  const handleDown = (e: React.PointerEvent) => {
    setDragging(true)
    const onUp = () => {
      setDragging(false)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointerup', onUp)
    onDragStart(e)
  }

  return (
    <div
      onPointerDown={handleDown}
      onDoubleClick={onDoubleClick}
      title={title}
      className={`group relative z-20 shrink-0 select-none ${
        isV
          ? 'w-[7px] -mx-[3px] cursor-col-resize'
          : 'h-[7px] -my-[3px] cursor-row-resize'
      }`}
    >
      {/* 1px 极细冷灰底线 */}
      <div
        className={`absolute transition-colors ${
          isV
            ? 'inset-y-0 left-1/2 -translate-x-1/2 w-px'
            : 'inset-x-0 top-1/2 -translate-y-1/2 h-px'
        }`}
        style={{
          backgroundColor: dragging ? 'var(--handle-active)' : 'var(--border-subtle)',
        }}
      />
      {/* 悬停 / 拖拽态居中小棱棱 */}
      <div
        className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-150 ${
          isV ? 'w-[3px] h-[28px]' : 'h-[3px] w-[28px]'
        } ${dragging ? 'opacity-100 scale-105' : 'opacity-0 group-hover:opacity-100'}`}
        style={{
          backgroundColor: dragging ? 'var(--handle-active)' : 'var(--handle-pill)',
        }}
      />
    </div>
  )
}
