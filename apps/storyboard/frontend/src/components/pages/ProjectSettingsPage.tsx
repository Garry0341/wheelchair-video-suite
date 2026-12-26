import React, { useEffect, useState } from 'react';
import { Settings, FileText, Activity, PanelLeftOpen } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useTimelineStore } from '../../store/useTimelineStore';
import type { ProjectStatus } from '../../types';

interface ProjectSettingsPageProps {
  slug: string;
}

export const ProjectSettingsPage: React.FC<ProjectSettingsPageProps> = ({ slug }) => {
  const { projects, updateMeta, sidebarOpen, toggleSidebar } = useTimelineStore();
  const proj = projects.find((p) => p.slug === slug);

  const [title, setTitle] = useState(proj?.title || slug);
  const [status, setStatus] = useState<ProjectStatus>(proj?.status || 'draft');
  const [defaultCpm, setDefaultCpm] = useState(335);
  const [globalStyle, setGlobalStyle] = useState('');
  const [rootDir, setRootDir] = useState('');
  const [rawScript, setRawScript] = useState('');
  const [saving, setSaving] = useState(false);
  const [issues, setIssues] = useState<{ block_id: string; message: string }[] | null>(null);

  useEffect(() => {
    const firstCanvas = proj?.canvases[0]?.canvas_slug || 'main';
    api
      .getTimeline(slug, firstCanvas)
      .then((doc) => {
        const m = doc.project_meta;
        setTitle(m.title);
        setStatus(m.status);
        setDefaultCpm(m.speech_profile?.default_cpm || 335);
        setGlobalStyle(m.global_style_note || '');
        setRootDir(m.media_library_ref?.root_dir || '');
      })
      .catch(() => {});

    api
      .getRawScript(slug)
      .then((r) => setRawScript(r.content))
      .catch(() => setRawScript(''));
    setIssues(null);
  }, [slug, proj]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateMeta(slug, {
        title: title.trim() || slug,
        status,
        global_style_note: globalStyle,
        speech_profile: { default_cpm: Math.max(120, Math.min(650, Number(defaultCpm) || 335)) },
        media_library_ref: { root_dir: rootDir.trim() },
      });
      await api.putRawScript(slug, rawScript);
      toast.success('项目设置与原始文稿已保存');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleCheckLinks = async () => {
    const firstCanvas = proj?.canvases[0]?.canvas_slug || 'main';
    const res = await api.validateCanvas(slug, firstCanvas);
    setIssues(res.issues);
    toast.info(res.issues.length === 0 ? '未发现断链或异常' : `发现 ${res.issues.length} 条断链/提示`);
  };

  return (
    <div className="flex-1 h-screen overflow-y-auto bg-white">
      <div className="max-w-4xl mx-auto px-10 py-10 space-y-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {!sidebarOpen && (
              <button onClick={toggleSidebar} className="vts-icon-btn" title="展开侧边栏">
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}
            <div className="w-10 h-10 rounded-2xl bg-[#EBF1FD] text-[#1A73E8] flex items-center justify-center">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-[#1F1F1F]">项目设置 · {title}</h1>
              <p className="text-xs text-[#5F6368] font-mono mt-0.5">{slug}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCheckLinks}
              className="px-4 py-2 rounded-xl border border-[#D8E0EA] bg-white text-xs font-medium flex items-center gap-1.5 hover:bg-slate-900/[0.04]"
            >
              <Activity className="w-3.5 h-3.5 text-[#1A73E8]" /> 断链检查
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#1A73E8] text-white text-xs font-medium hover:brightness-105 disabled:opacity-45"
            >
              {saving ? '保存中…' : '保存全部更改'}
            </button>
          </div>
        </div>

        {issues && (
          <div className="p-4 rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs space-y-1">
            <div className="font-semibold text-[#1E40AF]">
              {issues.length === 0 ? '本项目未发现断链或结构问题' : `共发现 ${issues.length} 条诊断提示：`}
            </div>
            {issues.map((it, i) => (
              <div key={i}>
                · [{it.block_id}] {it.message}
              </div>
            ))}
          </div>
        )}

        <div className="p-7 rounded-2xl bg-[#F7F8FA] border border-[#EAEEF4] space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="text-xs font-medium text-[#1F1F1F]">项目名称</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} className="vts-input w-full px-3.5 py-2 text-sm" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#1F1F1F]">状态</label>
              <select value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus)} className="vts-input w-full px-3 py-2 text-sm">
                <option value="draft">草稿</option>
                <option value="review">审阅中</option>
                <option value="locked_final">终稿锁定</option>
                <option value="archived">已归档</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#1F1F1F]">MediaTagger 素材库目录</label>
              <input
                value={rootDir}
                onChange={(e) => setRootDir(e.target.value)}
                placeholder="例如 D:\Footage\2026_demo"
                className="vts-input w-full px-3.5 py-2 text-sm font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#1F1F1F]">默认口播语速（字/分）</label>
              <input
                type="number"
                value={defaultCpm}
                onChange={(e) => setDefaultCpm(Number(e.target.value))}
                className="vts-input w-full px-3.5 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#1F1F1F]">全局风格与节奏备注</label>
            <textarea
              rows={3}
              value={globalStyle}
              onChange={(e) => setGlobalStyle(e.target.value)}
              className="vts-input w-full px-3.5 py-2.5 text-sm resize-none"
            />
          </div>
        </div>

        <div className="p-7 rounded-2xl bg-[#F7F8FA] border border-[#EAEEF4] space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#1F1F1F]">
            <FileText className="w-4 h-4 text-[#1A73E8]" /> 项目原始文稿（raw_script.md）
          </div>
          <textarea
            rows={12}
            value={rawScript}
            onChange={(e) => setRawScript(e.target.value)}
            placeholder="在此维护本项目的原始口播稿…"
            className="vts-input w-full p-4 text-sm leading-relaxed font-mono resize-y"
          />
        </div>
      </div>
    </div>
  );
};
