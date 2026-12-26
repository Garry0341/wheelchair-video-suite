import React from 'react';
import { Minus, Plus } from 'lucide-react';
import { useTimelineStore } from '../store/useTimelineStore';

const DENSITY_PRESETS = [
  { label: '全览', value: 10 },
  { label: '标准', value: 22 },
  { label: '精细', value: 44 },
];

const UI_ZOOMS = [0.8, 1.0, 1.25, 1.5];

export const ZoomCapsule: React.FC = () => {
  const { doc, mutateDoc } = useTimelineStore();
  if (!doc) return null;

  const pxPerSec = doc.project_meta.canvas_prefs.px_per_sec || 18;
  const uiZoom = doc.project_meta.canvas_prefs.ui_zoom || 1.0;

  const setPxPerSec = (val: number) => {
    const clamped = Math.max(6, Math.min(90, Math.round(val)));
    mutateDoc(
      (draft) => {
        draft.project_meta.canvas_prefs.px_per_sec = clamped;
      },
      { recordUndo: false },
    );
  };

  const setUiZoom = (val: number) => {
    mutateDoc(
      (draft) => {
        draft.project_meta.canvas_prefs.ui_zoom = val;
      },
      { recordUndo: false },
    );
  };

  return (
    <div
      className="fixed bottom-5 right-5 z-40 flex items-center gap-2 px-3 py-2 rounded-2xl border text-xs select-none backdrop-blur-md"
      style={{
        backgroundColor: 'var(--bg-panel-elevated)',
        borderColor: 'var(--border-subtle)',
        boxShadow: 'var(--shadow-float)',
      }}
    >
      <div className="flex items-center gap-1">
        <button onClick={() => setPxPerSec(pxPerSec - 4)} className="vts-icon-btn" title="缩小时间密度">
          <Minus className="w-3.5 h-3.5" />
        </button>
        {DENSITY_PRESETS.map((p) => {
          const active = Math.abs(pxPerSec - p.value) <= 2;
          return (
            <button
              key={p.label}
              onClick={() => setPxPerSec(p.value)}
              className="px-2 py-1 rounded-lg font-medium transition-colors"
              style={{
                backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                color: active ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              {p.label}
            </button>
          );
        })}
        <button onClick={() => setPxPerSec(pxPerSec + 4)} className="vts-icon-btn" title="放大时间密度">
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="w-px h-5" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <div className="flex items-center gap-0.5 tabular-nums">
        {UI_ZOOMS.map((z) => {
          const active = Math.abs(uiZoom - z) < 0.01;
          return (
            <button
              key={z}
              onClick={() => setUiZoom(z)}
              className="px-2 py-1 rounded-lg font-medium transition-colors"
              style={{
                backgroundColor: active ? 'var(--bg-panel)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              {Math.round(z * 100)}%
            </button>
          );
        })}
      </div>
    </div>
  );
};
