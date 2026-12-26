import React, { useEffect, useState } from 'react';
import { Link2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { CodexModal } from './CodexModal';
import { useTimelineStore } from '../../store/useTimelineStore';
import type { Block, MediaLink } from '../../types';

interface BRollLinkModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  block: Block;
  editIndex: number | null; // null 表示新增一条素材附件，否则编辑对应下标
}

export const BRollLinkModal: React.FC<BRollLinkModalProps> = ({ open, onOpenChange, block, editIndex }) => {
  const { mutateDoc } = useTimelineStore();
  const links: MediaLink[] = Array.isArray(block.payload?.media_links) ? block.payload.media_links : [];
  const editingItem = editIndex !== null ? links[editIndex] : null;

  const [assetId, setAssetId] = useState('');
  const [filePath, setFilePath] = useState('');
  const [sourceIn, setSourceIn] = useState('00:00.0');
  const [sourceOut, setSourceOut] = useState('00:05.0');
  const [lockLevel, setLockLevel] = useState<'strict' | 'suggest'>('strict');

  useEffect(() => {
    if (open) {
      setAssetId(editingItem?.asset_id || '');
      setFilePath(editingItem?.file_path || '');
      setSourceIn(editingItem?.source_in || '00:00.0');
      setSourceOut(editingItem?.source_out || '00:05.0');
      setLockLevel(editingItem?.lock_level || 'strict');
    }
  }, [open, editingItem]);

  const handleSave = () => {
    if (!filePath.trim() && !assetId.trim()) {
      toast.warning('请至少填写素材 ID 或文件路径');
      return;
    }
    const item: MediaLink = {
      asset_id: assetId.trim(),
      file_path: filePath.trim(),
      source_in: sourceIn.trim() || '00:00.0',
      source_out: sourceOut.trim() || '00:05.0',
      lock_level: lockLevel,
      status: 'ok',
    };
    mutateDoc((d) => {
      const t = d.blocks.find((x) => x.id === block.id);
      if (!t || t.locked) return;
      const arr: MediaLink[] = Array.isArray(t.payload.media_links) ? [...t.payload.media_links] : [];
      if (editIndex !== null && editIndex < arr.length) {
        arr[editIndex] = item;
      } else {
        arr.push(item);
      }
      t.payload = { ...t.payload, media_links: arr };
    });
    toast.success(editIndex !== null ? '已更新素材附件' : '已挂载素材附件');
    onOpenChange(false);
  };

  const handleRemove = () => {
    if (editIndex === null) return;
    mutateDoc((d) => {
      const t = d.blocks.find((x) => x.id === block.id);
      if (!t || t.locked) return;
      const arr: MediaLink[] = Array.isArray(t.payload.media_links) ? [...t.payload.media_links] : [];
      arr.splice(editIndex, 1);
      t.payload = { ...t.payload, media_links: arr };
    });
    toast.info('已移除该素材附件');
    onOpenChange(false);
  };

  return (
    <CodexModal
      open={open}
      onOpenChange={onOpenChange}
      title={editIndex !== null ? '编辑关联素材（Media Link）' : '关联素材（Media Link）'}
      subtitle="单张 B 轨卡片可连续挂多条素材附件，正文自然语言描述保持不变"
      icon={<Link2 className="w-5 h-5" />}
      footer={
        <div className="w-full flex items-center justify-between">
          <div>
            {editIndex !== null && (
              <button
                onClick={handleRemove}
                className="px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 bg-[#FFF1F2] text-[#E11D48] hover:brightness-95"
              >
                <Trash2 className="w-3.5 h-3.5" /> 移除此素材
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => onOpenChange(false)}
              className="px-4 py-2 rounded-xl border border-[#D8E0EA] bg-white text-xs font-medium hover:bg-slate-900/[0.04]"
            >
              取消
            </button>
            <button
              onClick={handleSave}
              className="px-5 py-2 rounded-xl text-xs font-medium text-white bg-[#1A73E8] hover:brightness-105"
            >
              确认挂载
            </button>
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium">素材 ID (asset_id)</label>
          <input value={assetId} onChange={(e) => setAssetId(e.target.value)} placeholder="例如 clip_042" className="vts-input w-full px-3.5 py-2.5 text-sm font-mono" />
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs font-medium">约束级别</label>
          <select value={lockLevel} onChange={(e) => setLockLevel(e.target.value as any)} className="vts-input w-full px-3.5 py-2.5 text-sm">
            <option value="strict">严格采用（strict）</option>
            <option value="suggest">优先参考（suggest）</option>
          </select>
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="block text-xs font-medium">素材文件路径（相对素材库根目录或绝对路径）</label>
        <input value={filePath} onChange={(e) => setFilePath(e.target.value)} placeholder="例如 202612/C0042.MP4" className="vts-input w-full px-3.5 py-2.5 text-sm font-mono" />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium">入点 (source_in)</label>
          <input value={sourceIn} onChange={(e) => setSourceIn(e.target.value)} placeholder="00:12.5" className="vts-input w-full px-3.5 py-2.5 text-sm font-mono tabular-nums" />
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs font-medium">出点 (source_out)</label>
          <input value={sourceOut} onChange={(e) => setSourceOut(e.target.value)} placeholder="00:22.0" className="vts-input w-full px-3.5 py-2.5 text-sm font-mono tabular-nums" />
        </div>
      </div>
    </CodexModal>
  );
};
