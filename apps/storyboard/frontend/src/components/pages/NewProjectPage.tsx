import React, { useState } from 'react';
import { FolderPlus, PanelLeftOpen } from 'lucide-react';
import { useTimelineStore } from '../../store/useTimelineStore';

export const NewProjectPage: React.FC = () => {
  const { createProject, sidebarOpen, toggleSidebar } = useTimelineStore();
  const [title, setTitle] = useState('');
  const [rootDir, setRootDir] = useState('');
  const [rawScript, setRawScript] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleCreate = async () => {
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      await createProject({
        title: title.trim(),
        media_library_ref: rootDir.trim() ? { root_dir: rootDir.trim() } : undefined,
        raw_script: rawScript,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex-1 h-screen overflow-y-auto bg-white">
      <div className="max-w-3xl mx-auto px-10 py-10 space-y-8">
        <div className="flex items-center gap-3">
          {!sidebarOpen && (
            <button onClick={toggleSidebar} className="vts-icon-btn" title="展开侧边栏">
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}
          <div className="w-10 h-10 rounded-2xl bg-[#EBF1FD] text-[#1A73E8] flex items-center justify-center">
            <FolderPlus className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-[#1F1F1F]">新建项目</h1>
            <p className="text-xs text-[#5F6368] mt-0.5">
              创建后自动初始化默认「主画布」，项目下支持人类与 Agent 自由新建多张画布。
            </p>
          </div>
        </div>

        <div className="space-y-6 bg-[#F7F8FA] p-7 rounded-2xl border border-[#EAEEF4]">
          <div className="space-y-2">
            <label className="block text-sm font-medium text-[#1F1F1F]">项目名称 *</label>
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
              placeholder="例如：2026 国际科创营宣传片"
              className="vts-input w-full px-4 py-2.5 text-sm"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-sm font-medium text-[#1F1F1F]">
              MediaTagger 同名素材库路径（可选）
            </label>
            <input
              value={rootDir}
              onChange={(e) => setRootDir(e.target.value)}
              placeholder="例如：D:\Footage\2026_camp"
              className="vts-input w-full px-4 py-2.5 text-sm font-mono"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-sm font-medium text-[#1F1F1F]">
              初始原始口播稿 raw_script.md（可选）
            </label>
            <textarea
              rows={8}
              value={rawScript}
              onChange={(e) => setRawScript(e.target.value)}
              placeholder="可直接贴入整篇草稿文稿，后续可在项目设置中编辑或一键交给 Agent 拆成 A 轨分镜…"
              className="vts-input w-full p-4 text-sm leading-relaxed resize-y"
            />
          </div>

          <div className="flex justify-end pt-2">
            <button
              onClick={handleCreate}
              disabled={submitting || !title.trim()}
              className="px-6 py-2.5 rounded-xl bg-[#1A73E8] text-white text-sm font-medium hover:brightness-105 disabled:opacity-45 transition-all"
            >
              {submitting ? '创建中…' : '创建项目并进入主画布'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
