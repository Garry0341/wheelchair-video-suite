import React, { useState } from 'react';
import { Music2, Plus, Trash2, PanelLeftOpen } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useTimelineStore } from '../../store/useTimelineStore';

export const SfxLibraryPage: React.FC = () => {
  const { sfxLibrary, setSfxLibrary, addSfxItem, sidebarOpen, toggleSidebar } = useTimelineStore();
  const [groupName, setGroupName] = useState('UI / 机械');
  const [shortLabel, setShortLabel] = useState('');
  const [aiDesc, setAiDesc] = useState('');

  const groups = sfxLibrary?.groups || [];

  const handleAdd = async () => {
    if (!shortLabel.trim()) return;
    try {
      await addSfxItem(groupName.trim() || '自定义', shortLabel.trim(), aiDesc.trim() || shortLabel.trim());
      setShortLabel('');
      setAiDesc('');
      toast.success('已添加音效预设');
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const handleDeleteItem = async (gName: string, itemId: string) => {
    if (!sfxLibrary) return;
    const next = {
      ...sfxLibrary,
      groups: sfxLibrary.groups.map((g) =>
        g.name === gName ? { ...g, items: g.items.filter((i) => i.id !== itemId) } : g,
      ),
    };
    const saved = await api.saveSfxLibrary(next);
    setSfxLibrary(saved);
    toast.info('已移除该音效预设');
  };

  return (
    <div className="flex-1 h-screen overflow-y-auto bg-white">
      <div className="max-w-4xl mx-auto px-10 py-10 space-y-8">
        <div className="flex items-center gap-3">
          {!sidebarOpen && (
            <button onClick={toggleSidebar} className="vts-icon-btn" title="展开侧边栏">
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}
          <div className="w-10 h-10 rounded-2xl bg-[#FFF1F2] text-[#BE123C] flex items-center justify-center">
            <Music2 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-[#1F1F1F]">音效库管理</h1>
            <p className="text-xs text-[#5F6368] mt-0.5">
              按分组维护常用音效短词与自然语言描述，供 SFX 轨卡片下拉快选插入。
            </p>
          </div>
        </div>

        {/* 新增预设条 */}
        <div className="p-5 rounded-2xl bg-[#F7F8FA] border border-[#EAEEF4] grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-3 space-y-1">
            <label className="text-xs font-medium text-[#5F6368]">分组名</label>
            <input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              className="vts-input w-full px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-3 space-y-1">
            <label className="text-xs font-medium text-[#5F6368]">音效短词</label>
            <input
              value={shortLabel}
              onChange={(e) => setShortLabel(e.target.value)}
              placeholder="如：机械咔哒"
              className="vts-input w-full px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-4 space-y-1">
            <label className="text-xs font-medium text-[#5F6368]">自然语言听感描述</label>
            <input
              value={aiDesc}
              onChange={(e) => setAiDesc(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
              placeholder="如：清脆短促的微动按键声"
              className="vts-input w-full px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              onClick={handleAdd}
              disabled={!shortLabel.trim()}
              className="w-full py-2 rounded-xl bg-[#1A73E8] text-white text-xs font-medium flex items-center justify-center gap-1 disabled:opacity-45"
            >
              <Plus className="w-3.5 h-3.5" /> 新增
            </button>
          </div>
        </div>

        {/* 分组列表 */}
        <div className="space-y-6">
          {groups.map((g) => (
            <div key={g.name} className="space-y-3">
              <div className="text-sm font-semibold text-[#1F1F1F] flex items-center justify-between">
                <span>{g.name}</span>
                <span className="text-xs text-[#80868B]">{g.items.length} 项</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {g.items.map((item) => (
                  <div
                    key={item.id}
                    className="p-4 rounded-2xl border border-[#FECDD3] bg-[#FFF1F2]/60 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#BE123C]">{item.short_label}</div>
                      <div className="text-xs text-[#5F6368] mt-1 leading-relaxed">{item.ai_desc}</div>
                    </div>
                    <button
                      onClick={() => handleDeleteItem(g.name, item.id)}
                      className="vts-icon-btn shrink-0"
                      title="删除此预设"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-[#BE123C]" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
