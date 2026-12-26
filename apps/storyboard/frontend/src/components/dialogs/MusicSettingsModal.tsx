import React, { useEffect, useState } from 'react';
import { Music, FolderOpen, Link2 } from 'lucide-react';
import { toast } from 'sonner';
import { CodexModal } from './CodexModal';
import { api } from '../../lib/api';
import { useTimelineStore } from '../../store/useTimelineStore';
import type { Block } from '../../types';

interface MusicSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slug: string;
  canvasSlug: string;
  block: Block;
}

export const MusicSettingsModal: React.FC<MusicSettingsModalProps> = ({ open, onOpenChange, slug, canvasSlug, block }) => {
  const { mutateDoc } = useTimelineStore();
  const [chapterName, setChapterName] = useState('');
  const [sourceMode, setSourceMode] = useState<'ai_gen' | 'existing_ost'>('ai_gen');
  const [noteText, setNoteText] = useState('');
  const [audioPath, setAudioPath] = useState('');
  const [linking, setLinking] = useState(false);

  const hasPywebviewPicker = typeof window !== 'undefined' && Boolean((window as any).pywebview?.api?.pick_audio_file);

  useEffect(() => {
    if (open) {
      setChapterName(String(block.payload?.chapter_name || ''));
      setSourceMode((block.payload?.source_mode as any) || 'ai_gen');
      setNoteText(block.text || '');
      setAudioPath(String(block.payload?.audio_file_path || ''));
    }
  }, [open, block]);

  const handleBindAudio = async (overridePath?: string) => {
    const p = (overridePath ?? audioPath).trim();
    if (!p) return;
    setLinking(true);
    try {
      const res = await api.linkAudio(slug, canvasSlug, block.id, p);
      setAudioPath(res.audio_file_path);
      mutateDoc(
        (d) => {
          const t = d.blocks.find((x) => x.id === block.id);
          if (t) t.payload.audio_file_path = res.audio_file_path;
        },
        { recordUndo: false, save: false },
      );
      toast.success('本地音频已绑定（零拷贝流式播放就绪）');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLinking(false);
    }
  };

  const handleNativePick = async () => {
    const picker = (window as any).pywebview?.api?.pick_audio_file;
    if (!picker) return;
    try {
      const picked: string | null = await picker();
      if (picked) {
        await handleBindAudio(picked);
      }
    } catch (e: any) {
      toast.error(`选择文件失败：${e?.message || e}`);
    }
  };

  const handleSave = () => {
    mutateDoc((d) => {
      const t = d.blocks.find((x) => x.id === block.id);
      if (!t || t.locked) return;
      t.text = noteText;
      t.tags = [sourceMode === 'ai_gen' ? 'AI 配乐' : '现成配乐'];
      t.payload = {
        ...t.payload,
        chapter_name: chapterName.trim() || '未命名章节',
        source_mode: sourceMode,
      };
    });
    toast.success('音乐段落设置已更新');
    onOpenChange(false);
  };

  return (
    <CodexModal
      open={open}
      onOpenChange={onOpenChange}
      title="音乐段落高级设置"
      subtitle="配置章节标题、随手氛围备注，或挂载本地 MP3 / WAV 试听对拍（零拷贝索引）"
      icon={<Music className="w-5 h-5" />}
      footer={
        <>
          <button
            onClick={() => onOpenChange(false)}
            className="px-4 py-2 rounded-xl border text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--input-bg)' }}
          >
            取消
          </button>
          <button
            onClick={handleSave}
            className="px-5 py-2 rounded-xl text-xs font-medium text-white hover:brightness-105"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            保存更改
          </button>
        </>
      }
    >
      <section className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2 space-y-1.5">
            <label className="block text-xs font-medium">章节名称</label>
            <input
              value={chapterName}
              onChange={(e) => setChapterName(e.target.value)}
              placeholder="例如：01 开场引入"
              className="vts-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium">配乐来源</label>
            <select
              value={sourceMode}
              onChange={(e) => setSourceMode(e.target.value as any)}
              className="vts-input w-full px-3 py-2.5 text-sm"
            >
              <option value="ai_gen">AI 协助生成</option>
              <option value="existing_ost">现成配乐文件</option>
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium">随手氛围备注（用大白话写即可，不需要写乐理参数）</label>
          <textarea
            rows={3}
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="例如：开头先安静铺底，讲到重点那句话时鼓点利落进来，整体清爽不吵…"
            className="vts-input w-full px-3.5 py-2.5 text-sm resize-none leading-relaxed"
          />
        </div>
      </section>

      <div className="h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            <Link2 className="w-4 h-4" /> 本地音频文件挂载（MP3 / WAV / M4A）
          </div>
          {hasPywebviewPicker && (
            <button
              onClick={handleNativePick}
              disabled={linking}
              className="px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors hover:brightness-95"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <FolderOpen className="w-3.5 h-3.5" /> 选择本机音频文件
            </button>
          )}
        </div>

        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          仅保存本机文件绝对路径，绝不复制原音频；绑定后可在音乐块内看到竖向静态波形，并用顶栏播放条真实试听对拍。
        </p>

        <div className="flex gap-2">
          <input
            value={audioPath}
            onChange={(e) => setAudioPath(e.target.value)}
            placeholder="粘贴本机 MP3/WAV 绝对路径，或点击右上角按钮直接选择…"
            className="vts-input flex-1 px-3.5 py-2.5 text-xs font-mono"
          />
          <button
            onClick={() => handleBindAudio()}
            disabled={linking || !audioPath.trim()}
            className="px-4 py-2 rounded-xl text-xs font-medium text-white disabled:opacity-45"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {linking ? '绑定中…' : '绑定索引'}
          </button>
        </div>
      </section>
    </CodexModal>
  );
};
