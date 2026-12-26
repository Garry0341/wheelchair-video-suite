import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Upload,
  Copy,
  History,
  Activity,
  RotateCcw,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  PanelLeftOpen,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useTimelineStore } from '../../store/useTimelineStore';
import type { HistoryItem } from '../../types';

const TEMPLATES = [
  { id: 'script_init', label: '① 纯口播稿初始化' },
  { id: 'media_backfill', label: '② 素材库反写 Vlog 预案' },
  { id: 'notes_iterate', label: '③ 按备注轨局部迭代' },
  { id: 'music_prompt', label: '④ 生成 AI 配乐引导词' },
  { id: 'final_cut_export', label: '⑤ 导出终稿剪辑指令' },
];

export const AgentHubPage: React.FC = () => {
  const {
    projects,
    currentSlug,
    currentCanvasSlug,
    selectedIds,
    openCanvas,
    refreshProjects,
    replaceDocFromServer,
    sidebarOpen,
    toggleSidebar,
  } = useTimelineStore();

  const targetSlug = currentSlug || projects[0]?.slug || '';
  const targetCanvas =
    currentCanvasSlug ||
    projects.find((p) => p.slug === targetSlug)?.canvases[0]?.canvas_slug ||
    'main';

  // 1. Apply 云端导入
  const [rawText, setRawText] = useState('');
  const [applyMode, setApplyMode] = useState<'merge' | 'new_canvas'>('merge');
  const [newCanvasTitle, setNewCanvasTitle] = useState('云端回传新画布');
  const [applying, setApplying] = useState(false);

  // 2. 提示词装配与预览
  const [promptMode, setPromptMode] = useState<'local' | 'cloud'>('local');
  const [template, setTemplate] = useState('notes_iterate');
  const [previewPrompt, setPreviewPrompt] = useState('');
  const [previewMeta, setPreviewMeta] = useState<{ tokens: number; items: number; mdPath?: string } | null>(null);

  // 3. 历史快照
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);

  // 4. 联调体检
  const [healthInfo, setHealthInfo] = useState<{ ok: boolean; port: number; workspace: string } | null>(null);
  const [validateRes, setValidateRes] = useState<{ ok: boolean; issues: { level: string; block_id: string; message: string }[] } | null>(null);

  useEffect(() => {
    api.health().then((h) => setHealthInfo({ ok: h.ok, port: h.backend_port, workspace: h.workspace_dir })).catch(() => {});
  }, []);

  useEffect(() => {
    if (!targetSlug) return;
    api.listHistory(targetSlug).then((r) => setHistoryItems(r.items)).catch(() => {});
  }, [targetSlug]);

  const handleLoadPrompt = async () => {
    if (!targetSlug) return;
    try {
      const res = await api.getPromptBridge(targetSlug, targetCanvas, promptMode, template, selectedIds);
      setPreviewPrompt(res.prompt);
      setPreviewMeta({ tokens: res.estimated_tokens, items: res.item_count, mdPath: res.exported_md_path });
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  useEffect(() => {
    if (targetSlug) handleLoadPrompt();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetSlug, targetCanvas, promptMode, template]);

  const handleApply = async () => {
    if (!targetSlug || !rawText.trim()) return;
    setApplying(true);
    try {
      const res = await api.applyCloud(
        targetSlug,
        targetCanvas,
        rawText,
        applyMode,
        applyMode === 'new_canvas' ? newCanvasTitle : undefined,
      );
      await refreshProjects();
      if (applyMode === 'new_canvas') {
        toast.success(`已保存为新画布「${newCanvasTitle}」（共 ${res.added_count} 张卡片）`);
        await openCanvas(targetSlug, res.canvas_slug);
      } else {
        replaceDocFromServer(res.doc, true);
        toast.success(
          `已合入当前画布：新增 ${res.added_count} / 更新 ${res.updated_count} / 保护锁定 ${res.protected_locked_count}`,
        );
      }
      setRawText('');
    } catch (e: any) {
      toast.error(`导入失败：${e.message}`);
    } finally {
      setApplying(false);
    }
  };

  const handleRestore = async (filename: string) => {
    if (!targetSlug) return;
    try {
      const restored = await api.restoreHistory(targetSlug, filename);
      await refreshProjects();
      await openCanvas(targetSlug, restored.canvas_slug);
      toast.success('已从历史快照一键回滚');
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const handleValidate = async () => {
    if (!targetSlug) return;
    try {
      const res = await api.validateCanvas(targetSlug, targetCanvas);
      setValidateRes(res);
      toast.success(res.ok ? '体检通过，数据结构健康' : `发现 ${res.issues.length} 条诊断提示`);
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  return (
    <div className="flex-1 h-screen overflow-y-auto bg-white">
      <div className="max-w-5xl mx-auto px-10 py-8 space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {!sidebarOpen && (
              <button onClick={toggleSidebar} className="vts-icon-btn" title="展开侧边栏">
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}
            <div className="w-10 h-10 rounded-2xl bg-[#EBF1FD] text-[#1A73E8] flex items-center justify-center">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-[#1F1F1F]">Agent 交接中心</h1>
              <p className="text-xs text-[#5F6368] mt-0.5">
                当前作用对象：<span className="font-mono font-medium">{targetSlug || '无'} / {targetCanvas}</span>
              </p>
            </div>
          </div>

          {/* 4. 联调体检条 */}
          <div className="flex items-center gap-3 px-4 py-2 rounded-2xl bg-[#F7F8FA] border border-[#EAEEF4] text-xs">
            <Activity className="w-4 h-4 text-[#1A73E8]" />
            <span className="font-mono">
              127.0.0.1:{healthInfo?.port || 29471} {healthInfo?.ok ? '在线' : '离线'}
            </span>
            <button
              onClick={handleValidate}
              className="px-3 py-1 rounded-lg bg-white border border-[#D8E0EA] font-medium hover:bg-slate-900/[0.04]"
            >
              一键 Validate 体检
            </button>
          </div>
        </div>

        {validateRes && (
          <div className="p-4 rounded-2xl border border-[#BFDBFE] bg-[#EFF6FF] text-xs space-y-1.5">
            <div className="font-semibold text-[#1E40AF] flex items-center gap-1.5">
              {validateRes.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              <span>诊断结果：{validateRes.issues.length === 0 ? '全部正常，无断链与异常' : `共 ${validateRes.issues.length} 条提示`}</span>
            </div>
            {validateRes.issues.map((it, idx) => (
              <div key={idx} className="text-[#1E293B]">
                · [{it.block_id}] {it.message}
              </div>
            ))}
          </div>
        )}

        {/* 1. 云端回传导入（Apply） */}
        <section className="p-6 rounded-2xl bg-[#F7F8FA] border border-[#EAEEF4] space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 font-semibold text-sm text-[#1F1F1F]">
              <Upload className="w-4 h-4 text-[#1A73E8]" /> 云端回传导入（Apply）
            </div>
            <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-[#EAEEF4] text-xs">
              <button
                onClick={() => setApplyMode('merge')}
                className="px-3 py-1.5 rounded-lg font-medium transition-colors"
                style={{
                  backgroundColor: applyMode === 'merge' ? '#EBF1FD' : 'transparent',
                  color: applyMode === 'merge' ? '#1A73E8' : '#5F6368',
                }}
              >
                合入当前画布（保护锁定卡片）
              </button>
              <button
                onClick={() => setApplyMode('new_canvas')}
                className="px-3 py-1.5 rounded-lg font-medium transition-colors"
                style={{
                  backgroundColor: applyMode === 'new_canvas' ? '#EBF1FD' : 'transparent',
                  color: applyMode === 'new_canvas' ? '#1A73E8' : '#5F6368',
                }}
              >
                直接保存为新画布
              </button>
            </div>
          </div>

          {applyMode === 'new_canvas' && (
            <input
              value={newCanvasTitle}
              onChange={(e) => setNewCanvasTitle(e.target.value)}
              placeholder="输入新画布名称…"
              className="vts-input w-72 px-3.5 py-2 text-xs"
            />
          )}

          <textarea
            rows={7}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder='直接粘贴云端大模型返回的整段文本或 ```json 代码块…'
            className="vts-input w-full p-4 text-xs font-mono leading-relaxed resize-y"
          />

          <div className="flex items-center justify-between">
            <span className="text-xs text-[#5F6368] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#1A73E8]" />
              所有标有「🔒 AI 禁改」的卡片在合入时会自动被拦截保护
            </span>
            <button
              onClick={handleApply}
              disabled={applying || !rawText.trim()}
              className="px-5 py-2 rounded-xl bg-[#1A73E8] text-white text-xs font-medium hover:brightness-105 disabled:opacity-45"
            >
              {applying ? '处理中…' : applyMode === 'merge' ? '合入当前画布' : '保存为新画布'}
            </button>
          </div>
        </section>

        {/* 2. 提示词装配与预览 */}
        <section className="p-6 rounded-2xl bg-[#F7F8FA] border border-[#EAEEF4] space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="font-semibold text-sm text-[#1F1F1F]">提示词装配与预览</div>
            <div className="flex items-center gap-2">
              <select
                value={promptMode}
                onChange={(e) => setPromptMode(e.target.value as any)}
                className="vts-input px-3 py-1.5 text-xs"
              >
                <option value="local">本地 Agent（传路径指针）</option>
                <option value="cloud">云端 Agent（传提纯切片）</option>
              </select>
              <select
                value={template}
                onChange={(e) => setTemplate(e.target.value)}
                className="vts-input px-3 py-1.5 text-xs"
              >
                {TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(previewPrompt);
                  toast.success(`已复制（约 ${previewMeta?.tokens || 0} Tokens）`);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-[#1A73E8] text-white text-xs font-medium flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" /> 复制全文
              </button>
            </div>
          </div>

          <textarea
            rows={8}
            value={previewPrompt}
            onChange={(e) => setPreviewPrompt(e.target.value)}
            className="vts-input w-full p-4 text-xs font-mono leading-relaxed"
          />

          <div className="text-xs text-[#5F6368] flex items-center justify-between">
            <span>工作区路径：{healthInfo?.workspace || '-'}</span>
            <span>
              {previewMeta ? `条目数：${previewMeta.items} · 约 ${previewMeta.tokens} Tokens` : ''}
              {previewMeta?.mdPath ? ` · 已自动导出 ${previewMeta.mdPath}` : ''}
            </span>
          </div>
        </section>

        {/* 3. 外部改写历史与一键回滚 */}
        <section className="p-6 rounded-2xl bg-[#F7F8FA] border border-[#EAEEF4] space-y-3">
          <div className="flex items-center gap-2 font-semibold text-sm text-[#1F1F1F]">
            <History className="w-4 h-4 text-[#1A73E8]" /> 外部改写历史与一键回滚（.history/）
          </div>
          {historyItems.length === 0 ? (
            <div className="text-xs text-[#80868B] py-4">暂无外部 Agent 或云端合入留存的历史快照。</div>
          ) : (
            <div className="space-y-2">
              {historyItems.map((h) => (
                <div
                  key={h.filename}
                  className="px-4 py-3 rounded-xl bg-white border border-[#EAEEF4] flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-medium text-[#1F1F1F]">
                      {h.canvas_title} (rev.{h.rev}) · 写入方：{h.last_writer}
                    </div>
                    <div className="text-[11px] text-[#5F6368] font-mono mt-0.5">
                      {h.filename} · {h.block_count} 张卡片
                    </div>
                  </div>
                  <button
                    onClick={() => handleRestore(h.filename)}
                    className="px-3 py-1.5 rounded-lg border border-[#D8E0EA] hover:bg-[#EBF1FD] hover:text-[#1A73E8] font-medium flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> 恢复此版
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
