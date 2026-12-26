import React, { useState } from 'react';
import * as Switch from '@radix-ui/react-switch';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  PanelLeftOpen,
  Undo2,
  Redo2,
  Magnet,
  Play,
  Pause,
  Square,
  Music,
  Volume2,
  StickyNote,
  ChevronDown,
  RefreshCw,
  Copy,
  Laptop,
  Cloud,
} from 'lucide-react';
import { toast } from 'sonner';
import { useTimelineStore } from '../store/useTimelineStore';
import { api } from '../lib/api';
import { formatSec, cn } from '../lib/utils';
import type { TrackName } from '../types';

interface TopBarProps {
  onTogglePlay: () => void;
  onStopPlay: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onTogglePlay, onStopPlay }) => {
  const {
    sidebarOpen,
    toggleSidebar,
    currentSlug,
    currentCanvasSlug,
    doc,
    saving,
    lastSavedAt,
    selectedIds,
    undoStack,
    redoStack,
    stashedRedo,
    undo,
    redo,
    swapWithStashedRedo,
    mutateDoc,
    renameCanvas,
    toggleTrackCollapsed,
    playheadSec,
    isPlaying,
    externalConflict,
    acceptExternalUpdate,
    dismissExternalUpdate,
  } = useTimelineStore();

  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  if (!doc || !currentSlug || !currentCanvasSlug) return null;

  const aRollSnap = doc.project_meta.canvas_prefs.a_roll_snap ?? false;
  const collapsed = doc.project_meta.canvas_prefs.collapsed_tracks ?? [];
  const isTrackVisible = (t: TrackName) => !collapsed.includes(t);

  const copyPrompt = async (mode: 'local' | 'cloud') => {
    try {
      const res = await api.getPromptBridge(currentSlug, currentCanvasSlug, mode, 'notes_iterate', selectedIds);
      await navigator.clipboard.writeText(res.prompt);
      const extra = res.exported_md_path ? `（已同步导出 ${res.exported_md_path}）` : '';
      toast.success(
        `已复制（${mode === 'local' ? '本地 Agent 路径指针' : '云端 Agent 提纯切片'}）· ${res.item_count} 条 · 约 ${res.estimated_tokens} Tokens${extra}`,
      );
    } catch (e: any) {
      toast.error(`复制提示词失败：${e.message}`);
    }
  };

  return (
    <header className="relative z-40 h-12 shrink-0 flex items-center justify-between px-4 bg-white/95 backdrop-blur-sm border-b border-[#EAEEF4] select-none gap-3">
      {/* 左侧：面包屑 项目名 / 画布名（点击内联重命名）+ 轻同步态 */}
      <div className="flex items-center gap-2 min-w-0">
        {!sidebarOpen && (
          <button onClick={toggleSidebar} className="vts-icon-btn" title="展开左侧边栏">
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        <div className="flex items-center gap-1.5 text-[13px] min-w-0">
          <span className="text-[#5F6368] truncate max-w-[140px]">{doc.project_meta.title}</span>
          <span className="text-[#D8E0EA]">/</span>
          {renaming ? (
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => {
                if (titleDraft.trim() && titleDraft.trim() !== doc.canvas_title) {
                  renameCanvas(currentSlug, currentCanvasSlug, titleDraft.trim());
                }
                setRenaming(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (titleDraft.trim() && titleDraft.trim() !== doc.canvas_title) {
                    renameCanvas(currentSlug, currentCanvasSlug, titleDraft.trim());
                  }
                  setRenaming(false);
                } else if (e.key === 'Escape') {
                  setRenaming(false);
                }
              }}
              className="vts-input px-2 py-0.5 text-[13px] font-semibold w-40"
            />
          ) : (
            <button
              onClick={() => {
                setTitleDraft(doc.canvas_title);
                setRenaming(true);
              }}
              className="font-semibold text-[#1F1F1F] hover:text-[#1A73E8] truncate max-w-[180px] transition-colors"
              title="点击内联重命名当前画布"
            >
              {doc.canvas_title}
            </button>
          )}
          <span className="text-[11px] text-[#80868B] hidden xl:inline ml-1.5 tabular-nums">
            {saving ? '保存中…' : lastSavedAt ? `已同步 ${lastSavedAt}` : `rev.${doc.rev}`}
          </span>
        </div>

        {externalConflict && (
          <div className="flex items-center gap-2 px-3 py-1 rounded-full text-xs border border-[#D97706] bg-[#FEFCE8] ml-2">
            <RefreshCw className="w-3.5 h-3.5 text-[#D97706]" />
            <span>外部更新 (rev.{externalConflict.rev})</span>
            <button
              onClick={acceptExternalUpdate}
              className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#1A73E8] text-white"
            >
              合并刷新
            </button>
            <button onClick={dismissExternalUpdate} className="px-1.5 py-0.5 text-[11px] text-[#5F6368]">
              保留当前
            </button>
          </div>
        )}
      </div>

      {/* 中间：仅保留画布高频控制 */}
      <div className="flex items-center gap-2">
        <label
          className="h-8 flex items-center gap-2 text-xs cursor-pointer px-2.5 rounded-xl border transition-colors"
          style={{
            borderColor: aRollSnap ? '#93C5FD' : '#EAEEF4',
            backgroundColor: aRollSnap ? '#EBF1FD' : '#F7F8FA',
          }}
          title="仅控制 A 轨首尾紧贴磁吸"
        >
          <Magnet className="w-3.5 h-3.5" style={{ color: aRollSnap ? '#1A73E8' : '#5F6368' }} />
          <span className="hidden sm:inline font-medium text-[#1F1F1F]">主轨磁吸</span>
          <Switch.Root
            checked={aRollSnap}
            onCheckedChange={(checked) =>
              mutateDoc((draft) => {
                draft.project_meta.canvas_prefs.a_roll_snap = checked;
              })
            }
            className="w-7 h-4 rounded-full relative transition-colors outline-none"
            style={{ backgroundColor: aRollSnap ? '#1A73E8' : '#D8E0EA' }}
          >
            <Switch.Thumb className="block w-3 h-3 bg-white rounded-full shadow-xs transition-transform translate-x-0.5 data-[state=checked]:translate-x-3.5" />
          </Switch.Root>
        </label>

        {/* 撤回 / 重做 + 唯一 stashed_redo 微三角 */}
        <div className="h-8 flex items-center rounded-xl border border-[#EAEEF4] bg-[#F7F8FA] px-0.5 gap-0.5">
          <button onClick={undo} disabled={undoStack.length === 0} className="vts-icon-btn disabled:opacity-35" title="撤回 (Ctrl+Z)">
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-3.5 bg-[#EAEEF4]" />
          <button onClick={redo} disabled={redoStack.length === 0} className="vts-icon-btn disabled:opacity-35" title="重做 (Ctrl+Shift+Z)">
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          {stashedRedo && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button className="h-7 px-1 rounded-lg hover:bg-slate-900/[0.05] flex items-center gap-0.5" title="切换被覆盖的上一版">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#D97706]" />
                  <ChevronDown className="w-3 h-3 text-[#5F6368]" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  sideOffset={6}
                  className="z-50 min-w-[190px] rounded-xl border border-[#EAEEF4] bg-white p-1.5 text-xs shadow-xl"
                >
                  <DropdownMenu.Item
                    disabled={redoStack.length === 0}
                    onSelect={redo}
                    className="px-3 py-1.5 rounded-lg cursor-pointer outline-none hover:bg-slate-900/[0.04] disabled:opacity-40"
                  >
                    1. 重做当前修改
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={swapWithStashedRedo}
                    className="px-3 py-1.5 rounded-lg cursor-pointer outline-none hover:bg-slate-900/[0.04] flex items-center justify-between"
                  >
                    <span>2. 切回被覆盖的上一版</span>
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D97706]" />
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}
        </div>

        {/* M / SFX / Notes 显隐开关 */}
        <div className="h-8 flex items-center rounded-xl border border-[#EAEEF4] bg-[#F7F8FA] p-0.5 gap-0.5">
          {(
            [
              { track: 'music' as TrackName, label: 'M', icon: Music },
              { track: 'sfx' as TrackName, label: 'SFX', icon: Volume2 },
              { track: 'notes' as TrackName, label: 'Notes', icon: StickyNote },
            ] as const
          ).map(({ track, label, icon: Icon }) => {
            const on = isTrackVisible(track);
            return (
              <button
                key={track}
                onClick={() => toggleTrackCollapsed(track)}
                className={cn(
                  'h-7 px-2 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors',
                  on ? 'bg-white text-[#1A73E8] shadow-2xs' : 'text-[#80868B] hover:text-[#1F1F1F]',
                )}
              >
                <Icon className="w-3 h-3" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* 极简音频播放键 */}
        <div className="h-8 flex items-center gap-0.5 px-1.5 rounded-xl border border-[#EAEEF4] bg-[#F7F8FA]">
          <button onClick={onTogglePlay} className="vts-icon-btn" title={isPlaying ? '暂停' : '播放当前位置音乐'}>
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button onClick={onStopPlay} className="vts-icon-btn" title="停止并归零">
            <Square className="w-3 h-3" />
          </button>
          <span className="text-xs font-mono tabular-nums text-[#374151] px-1">{formatSec(playheadSec)}</span>
        </div>
      </div>

      {/* 右侧：唯一主按钮「复制提示词 ▾」（严格仅 2 个选项） */}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button className="h-8 px-3.5 rounded-xl bg-[#1A73E8] text-white text-xs font-medium flex items-center gap-1.5 hover:brightness-105 transition-all shadow-2xs">
            <Copy className="w-3.5 h-3.5" />
            <span>复制提示词</span>
            <ChevronDown className="w-3.5 h-3.5 opacity-85" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            className="z-50 w-64 rounded-2xl border border-[#EAEEF4] bg-white p-1.5 text-xs shadow-xl space-y-1"
          >
            <DropdownMenu.Item
              onSelect={() => copyPrompt('local')}
              className="px-3 py-2.5 rounded-xl cursor-pointer outline-none hover:bg-[#EBF1FD] flex items-center gap-2.5 font-medium text-[#1F1F1F]"
            >
              <Laptop className="w-4 h-4 text-[#1A73E8]" />
              <div>
                <div>给本地 Agent</div>
                <div className="text-[11px] text-[#5F6368] font-normal">复制当前画布路径指针</div>
              </div>
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onSelect={() => copyPrompt('cloud')}
              className="px-3 py-2.5 rounded-xl cursor-pointer outline-none hover:bg-[#EBF1FD] flex items-center gap-2.5 font-medium text-[#1F1F1F]"
            >
              <Cloud className="w-4 h-4 text-[#1A73E8]" />
              <div>
                <div>给云端 Agent</div>
                <div className="text-[11px] text-[#5F6368] font-normal">复制提纯 JSON 切片</div>
              </div>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </header>
  );
};
