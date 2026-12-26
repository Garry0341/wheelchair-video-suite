import React from 'react';
import { Trash2, RotateCcw, XCircle, PanelLeftOpen } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useTimelineStore } from '../../store/useTimelineStore';

export const TrashPage: React.FC = () => {
  const { trashItems, refreshTrash, refreshProjects, sidebarOpen, toggleSidebar } = useTimelineStore();

  const handleRestore = async (trashId: string) => {
    try {
      await api.restoreTrash(trashId);
      await Promise.all([refreshTrash(), refreshProjects()]);
      toast.success('已恢复至原位置');
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const handlePurge = async (trashId: string) => {
    try {
      await api.purgeTrash(trashId);
      await refreshTrash();
      toast.info('已清理纯文本记录（硬盘原始视频未受任何影响）');
    } catch (e: any) {
      toast.error(e.message);
    }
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
          <div className="w-10 h-10 rounded-2xl bg-[#FFF1F2] text-[#E11D48] flex items-center justify-center">
            <Trash2 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-[#1F1F1F]">回收站 ({trashItems.length})</h1>
            <p className="text-xs text-[#5F6368] mt-0.5">
              这里仅存放被移出的项目或画布 JSON 记录，绝不删除硬盘上的任何原始视频/音频文件。
            </p>
          </div>
        </div>

        {trashItems.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[#F7F8FA] border border-[#EAEEF4] text-center text-sm text-[#80868B]">
            回收站为空
          </div>
        ) : (
          <div className="space-y-2.5">
            {trashItems.map((item) => (
              <div
                key={item.trash_id}
                className="px-5 py-4 rounded-2xl bg-[#F7F8FA] border border-[#EAEEF4] flex items-center justify-between gap-4"
              >
                <div>
                  <div className="text-sm font-semibold text-[#1F1F1F] flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full text-[11px] bg-white border border-[#D8E0EA] text-[#5F6368]">
                      {item.kind === 'project' ? '项目' : '画布'}
                    </span>
                    <span>{item.title}</span>
                  </div>
                  <div className="text-xs text-[#5F6368] font-mono mt-1">
                    {item.kind === 'project' ? item.slug : `${item.slug} / ${item.canvas_slug}`}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleRestore(item.trash_id)}
                    className="px-3.5 py-1.5 rounded-xl bg-white border border-[#D8E0EA] text-xs font-medium hover:bg-[#EBF1FD] hover:text-[#1A73E8] flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> 恢复
                  </button>
                  <button
                    onClick={() => handlePurge(item.trash_id)}
                    className="px-3.5 py-1.5 rounded-xl bg-[#FFF1F2] text-[#E11D48] text-xs font-medium hover:brightness-95 flex items-center gap-1.5"
                  >
                    <XCircle className="w-3.5 h-3.5" /> 彻底清理
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
