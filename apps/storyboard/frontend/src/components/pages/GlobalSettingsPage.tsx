import React, { useEffect, useState } from 'react';
import { Settings, Keyboard, Server, PanelLeftOpen } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useTimelineStore } from '../../store/useTimelineStore';

export const GlobalSettingsPage: React.FC = () => {
  const { sidebarOpen, toggleSidebar } = useTimelineStore();
  const [cfg, setCfg] = useState<{
    default_cpm: number;
    default_px_per_sec: number;
    workspace_dir: string;
    backend_port: number;
    auth_enabled: boolean;
  } | null>(null);

  useEffect(() => {
    api.getWorkspaceConfig().then(setCfg).catch(() => {});
  }, []);

  const handleSave = async () => {
    if (!cfg) return;
    await api.patchWorkspaceConfig({
      default_cpm: Number(cfg.default_cpm) || 335,
      default_px_per_sec: Number(cfg.default_px_per_sec) || 18,
    });
    toast.success('全局偏好已保存');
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
              <h1 className="text-xl font-semibold text-[#1F1F1F]">全局设置</h1>
              <p className="text-xs text-[#5F6368] mt-0.5">纯文本工作区、默认语速、本地端口与快捷键速查。</p>
            </div>
          </div>

          <button
            onClick={handleSave}
            className="px-5 py-2 rounded-xl bg-[#1A73E8] text-white text-xs font-medium hover:brightness-105"
          >
            保存偏好
          </button>
        </div>

        <section className="p-7 rounded-2xl bg-[#F7F8FA] border border-[#EAEEF4] space-y-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#1F1F1F]">
            <Server className="w-4 h-4 text-[#1A73E8]" /> 运行环境与工作区
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#5F6368]">纯文本工作区目录 (WORKSPACE_DIR)</label>
            <input readOnly value={cfg?.workspace_dir || ''} className="vts-input w-full px-3.5 py-2 text-xs font-mono opacity-80" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#5F6368]">服务端口 (BACKEND_PORT)</label>
              <input readOnly value={cfg?.backend_port || 29471} className="vts-input w-full px-3.5 py-2 text-xs font-mono tabular-nums opacity-80" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#5F6368]">API 鉴权 (AUTH_ENABLED)</label>
              <input readOnly value={cfg?.auth_enabled ? '已开启' : '关闭（本机模式）'} className="vts-input w-full px-3.5 py-2 text-xs opacity-80" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#1F1F1F]">默认语速（字/分）</label>
              <input
                type="number"
                value={cfg?.default_cpm || 335}
                onChange={(e) => cfg && setCfg({ ...cfg, default_cpm: Number(e.target.value) })}
                className="vts-input w-full px-3.5 py-2 text-xs tabular-nums"
              />
            </div>
          </div>
        </section>

        <section className="p-7 rounded-2xl bg-[#F7F8FA] border border-[#EAEEF4] space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#1F1F1F]">
            <Keyboard className="w-4 h-4 text-[#1A73E8]" /> 快捷键与操作速查
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {[
              ['Ctrl + Z / Ctrl + Shift + Z', '撤回 / 重做（支持唯一分叉暂存位）'],
              ['Delete / Backspace', '删除当前选中的非锁定卡片'],
              ['Ctrl + D', '复制当前选中卡片'],
              ['Shift + Enter / Enter', 'A 轨口播块内换行 / 退出编辑'],
              ['拖动时按住 Alt', '临时屏蔽语速磁吸，无级微调'],
              ['双击 A 轨空白间隙', '瞬间合缝上移消除黑幕留白'],
            ].map(([k, desc]) => (
              <div key={k} className="p-3 rounded-xl bg-white border border-[#EAEEF4] flex items-center justify-between gap-2">
                <kbd className="px-2 py-0.5 rounded bg-[#F7F8FA] border border-[#D8E0EA] font-mono text-[11px] shrink-0">
                  {k}
                </kbd>
                <span className="text-[#5F6368] text-right">{desc}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
