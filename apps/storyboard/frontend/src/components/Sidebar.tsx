import React, { useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  Search,
  PanelLeftClose,
  Plus,
  ArrowLeftRight,
  Music2,
  ChevronDown,
  ChevronRight,
  Settings,
  LayoutPanelLeft,
  MoreHorizontal,
  Trash2,
  Copy,
  Pencil,
  Folder,
} from 'lucide-react';
import { useTimelineStore } from '../store/useTimelineStore';

export const Sidebar: React.FC = () => {
  const {
    sidebarOpen,
    toggleSidebar,
    projects,
    trashItems,
    activeView,
    setActiveView,
    openCanvas,
    createCanvas,
    renameCanvas,
    deleteCanvas,
    deleteProject,
    updateMeta,
  } = useTimelineStore();

  const [searchOpen, setSearchOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [creatingCanvasFor, setCreatingCanvasFor] = useState<string | null>(null);
  const [newCanvasName, setNewCanvasName] = useState('');
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');

  if (!sidebarOpen) return null;

  const isExpanded = (slug: string) => expanded[slug] ?? true;
  const toggleExpand = (slug: string) => setExpanded((e) => ({ ...e, [slug]: !(e[slug] ?? true) }));

  const q = keyword.trim().toLowerCase();
  const filteredProjects = projects.filter((p) => {
    if (!q) return true;
    if (p.title.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q)) return true;
    return p.canvases.some((c) => c.title.toLowerCase().includes(q) || c.canvas_slug.toLowerCase().includes(q));
  });

  const navBtnStyle = (active: boolean) => ({
    backgroundColor: active ? '#EBF1FD' : 'transparent',
    color: active ? '#1A73E8' : '#1F1F1F',
  });

  const handleCreateCanvas = async (slug: string) => {
    const title = newCanvasName.trim() || '新画布';
    setCreatingCanvasFor(null);
    setNewCanvasName('');
    await createCanvas(slug, title);
  };

  return (
    <aside
      className="w-[240px] h-screen shrink-0 flex flex-col select-none border-r"
      style={{
        backgroundColor: '#F7F8FA',
        borderColor: '#EAEEF4',
      }}
    >
      {/* 顶部品牌行 */}
      <div className="h-12 px-3.5 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: '#1A73E8' }} />
          <span className="font-semibold text-[14px] tracking-tight text-[#1F1F1F]">Storyboard</span>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            onClick={() => {
              setSearchOpen((v) => !v);
              setKeyword('');
            }}
            className="vts-icon-btn"
            data-active={searchOpen ? 'true' : 'false'}
            title="搜索项目与画布"
          >
            <Search className="w-4 h-4" />
          </button>
          <button onClick={toggleSidebar} className="vts-icon-btn" title="折叠侧边栏">
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 可展开搜索框 */}
      {searchOpen && (
        <div className="px-3 pb-2 shrink-0">
          <input
            autoFocus
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="筛选项目或画布…"
            className="vts-input w-full px-2.5 py-1.5 text-xs"
          />
        </div>
      )}

      {/* 全局导航区（严格 3 项） */}
      <div className="px-2.5 py-1.5 space-y-0.5 shrink-0">
        <button
          onClick={() => setActiveView({ type: 'new_project' })}
          style={navBtnStyle(activeView.type === 'new_project')}
          className="w-full h-9 px-2.5 rounded-xl text-[13px] font-medium flex items-center gap-2.5 hover:bg-slate-900/[0.04] transition-colors"
        >
          <Plus className="w-4 h-4 opacity-80" />
          <span>新建项目</span>
        </button>

        <button
          onClick={() => setActiveView({ type: 'agent_hub' })}
          style={navBtnStyle(activeView.type === 'agent_hub')}
          className="w-full h-9 px-2.5 rounded-xl text-[13px] font-medium flex items-center gap-2.5 hover:bg-slate-900/[0.04] transition-colors"
        >
          <ArrowLeftRight className="w-4 h-4 opacity-80" />
          <span>Agent 交接中心</span>
        </button>

        <button
          onClick={() => setActiveView({ type: 'sfx_library' })}
          style={navBtnStyle(activeView.type === 'sfx_library')}
          className="w-full h-9 px-2.5 rounded-xl text-[13px] font-medium flex items-center gap-2.5 hover:bg-slate-900/[0.04] transition-colors"
        >
          <Music2 className="w-4 h-4 opacity-80" />
          <span>音效库管理</span>
        </button>
      </div>

      <div className="mx-3 my-1.5 h-px bg-[#EAEEF4] shrink-0" />

      {/* 中段：访达式「项目 → 多画布」两级树 */}
      <div className="flex-1 overflow-y-auto px-2.5 py-1 space-y-1">
        <div className="px-2 py-1 text-[11px] font-medium text-[#80868B]">项目</div>

        {filteredProjects.map((proj) => {
          const open = isExpanded(proj.slug);
          const isRenamingProj = renamingKey === `proj:${proj.slug}`;
          return (
            <div key={proj.slug} className="space-y-0.5">
              {/* 项目父行 */}
              <div className="group flex items-center gap-1 h-8 px-1.5 rounded-lg hover:bg-slate-900/[0.04] transition-colors">
                <button
                  onClick={() => toggleExpand(proj.slug)}
                  className="w-5 h-5 flex items-center justify-center text-[#5F6368] shrink-0"
                >
                  {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>
                <Folder className="w-3.5 h-3.5 text-[#1A73E8] shrink-0" />

                {isRenamingProj ? (
                  <input
                    autoFocus
                    value={renameVal}
                    onChange={(e) => setRenameVal(e.target.value)}
                    onBlur={() => {
                      if (renameVal.trim()) updateMeta(proj.slug, { title: renameVal.trim() });
                      setRenamingKey(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (renameVal.trim()) updateMeta(proj.slug, { title: renameVal.trim() });
                        setRenamingKey(null);
                      } else if (e.key === 'Escape') {
                        setRenamingKey(null);
                      }
                    }}
                    className="vts-input flex-1 px-1.5 py-0.5 text-xs min-w-0"
                  />
                ) : (
                  <button
                    onClick={() => toggleExpand(proj.slug)}
                    className="flex-1 text-left text-[13px] font-semibold text-[#1F1F1F] truncate"
                  >
                    {proj.title}
                  </button>
                )}

                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <button
                      onClick={(e) => e.stopPropagation()}
                      className="w-6 h-6 rounded-md flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-slate-900/[0.06] text-[#5F6368]"
                    >
                      <MoreHorizontal className="w-3.5 h-3.5" />
                    </button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      side="right"
                      align="start"
                      className="z-50 min-w-[140px] rounded-xl border border-[#EAEEF4] bg-white p-1 text-xs shadow-xl"
                    >
                      <DropdownMenu.Item
                        onSelect={() => {
                          setRenamingKey(`proj:${proj.slug}`);
                          setRenameVal(proj.title);
                        }}
                        className="px-2.5 py-1.5 rounded-lg cursor-pointer outline-none hover:bg-slate-900/[0.04] flex items-center gap-2"
                      >
                        <Pencil className="w-3.5 h-3.5" /> 重命名项目
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        onSelect={() => deleteProject(proj.slug)}
                        className="px-2.5 py-1.5 rounded-lg cursor-pointer outline-none hover:bg-[#FFF1F2] text-[#E11D48] flex items-center gap-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> 移入回收站
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              </div>

              {/* 展开子项：1. 项目设置 -> 2. 画布列表 -> 3. 新建画布 */}
              {open && (
                <div className="pl-5 space-y-0.5">
                  <button
                    onClick={() => setActiveView({ type: 'project_settings', slug: proj.slug })}
                    style={navBtnStyle(activeView.type === 'project_settings' && activeView.slug === proj.slug)}
                    className="w-full h-8 px-2.5 rounded-lg text-[12.5px] flex items-center gap-2 hover:bg-slate-900/[0.04] transition-colors"
                  >
                    <Settings className="w-3.5 h-3.5 opacity-70" />
                    <span>项目设置</span>
                  </button>

                  {proj.canvases.map((c) => {
                    const active =
                      activeView.type === 'canvas' &&
                      activeView.slug === proj.slug &&
                      activeView.canvasSlug === c.canvas_slug;
                    const cKey = `canvas:${proj.slug}:${c.canvas_slug}`;
                    const isRenamingC = renamingKey === cKey;

                    return (
                      <div
                        key={c.canvas_slug}
                        style={navBtnStyle(active)}
                        className="group/c flex items-center gap-1.5 h-8 px-2.5 rounded-lg hover:bg-slate-900/[0.04] transition-colors"
                      >
                        <LayoutPanelLeft className="w-3.5 h-3.5 shrink-0 opacity-75" />

                        {isRenamingC ? (
                          <input
                            autoFocus
                            value={renameVal}
                            onChange={(e) => setRenameVal(e.target.value)}
                            onBlur={() => {
                              if (renameVal.trim()) renameCanvas(proj.slug, c.canvas_slug, renameVal.trim());
                              setRenamingKey(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                if (renameVal.trim()) renameCanvas(proj.slug, c.canvas_slug, renameVal.trim());
                                setRenamingKey(null);
                              } else if (e.key === 'Escape') {
                                setRenamingKey(null);
                              }
                            }}
                            className="vts-input flex-1 px-1.5 py-0.5 text-xs min-w-0"
                          />
                        ) : (
                          <button
                            onClick={() => openCanvas(proj.slug, c.canvas_slug)}
                            onDoubleClick={() => {
                              setRenamingKey(cKey);
                              setRenameVal(c.title);
                            }}
                            className="flex-1 text-left text-[12.5px] font-medium truncate"
                            title={`${c.title} (${c.block_count} 块)`}
                          >
                            {c.title}
                          </button>
                        )}

                        <span className="text-[10px] tabular-nums opacity-55 group-hover/c:hidden">
                          {c.block_count}
                        </span>

                        <DropdownMenu.Root>
                          <DropdownMenu.Trigger asChild>
                            <button
                              onClick={(e) => e.stopPropagation()}
                              className="w-6 h-6 rounded-md hidden group-hover/c:flex items-center justify-center hover:bg-slate-900/[0.06]"
                            >
                              <MoreHorizontal className="w-3.5 h-3.5" />
                            </button>
                          </DropdownMenu.Trigger>
                          <DropdownMenu.Portal>
                            <DropdownMenu.Content
                              side="right"
                              align="start"
                              className="z-50 min-w-[140px] rounded-xl border border-[#EAEEF4] bg-white p-1 text-xs shadow-xl"
                            >
                              <DropdownMenu.Item
                                onSelect={() => {
                                  setRenamingKey(cKey);
                                  setRenameVal(c.title);
                                }}
                                className="px-2.5 py-1.5 rounded-lg cursor-pointer outline-none hover:bg-slate-900/[0.04] flex items-center gap-2"
                              >
                                <Pencil className="w-3.5 h-3.5" /> 重命名画布
                              </DropdownMenu.Item>
                              <DropdownMenu.Item
                                onSelect={() => createCanvas(proj.slug, `${c.title} 副本`, c.canvas_slug)}
                                className="px-2.5 py-1.5 rounded-lg cursor-pointer outline-none hover:bg-slate-900/[0.04] flex items-center gap-2"
                              >
                                <Copy className="w-3.5 h-3.5" /> 复制画布
                              </DropdownMenu.Item>
                              <DropdownMenu.Item
                                onSelect={() => deleteCanvas(proj.slug, c.canvas_slug)}
                                className="px-2.5 py-1.5 rounded-lg cursor-pointer outline-none hover:bg-[#FFF1F2] text-[#E11D48] flex items-center gap-2"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> 移入回收站
                              </DropdownMenu.Item>
                            </DropdownMenu.Content>
                          </DropdownMenu.Portal>
                        </DropdownMenu.Root>
                      </div>
                    );
                  })}

                  {/* 末尾固定：+ 新建画布 */}
                  {creatingCanvasFor === proj.slug ? (
                    <div className="px-1 py-0.5 flex items-center gap-1">
                      <input
                        autoFocus
                        value={newCanvasName}
                        onChange={(e) => setNewCanvasName(e.target.value)}
                        onBlur={() => {
                          if (newCanvasName.trim()) handleCreateCanvas(proj.slug);
                          else setCreatingCanvasFor(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleCreateCanvas(proj.slug);
                          else if (e.key === 'Escape') setCreatingCanvasFor(null);
                        }}
                        placeholder="输入画布名回车…"
                        className="vts-input flex-1 px-2 py-1 text-xs"
                      />
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        setCreatingCanvasFor(proj.slug);
                        setNewCanvasName('');
                      }}
                      className="w-full h-8 px-2.5 rounded-lg text-[12px] text-[#5F6368] hover:text-[#1A73E8] hover:bg-slate-900/[0.04] flex items-center gap-2 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>新建画布</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 底部贴底栏（严格仅 2 项：回收站 + 全局设置） */}
      <div className="h-12 px-2.5 border-t border-[#EAEEF4] flex items-center justify-between shrink-0">
        <button
          onClick={() => setActiveView({ type: 'trash' })}
          style={navBtnStyle(activeView.type === 'trash')}
          className="h-8 px-2.5 rounded-lg text-[12.5px] font-medium flex items-center gap-1.5 hover:bg-slate-900/[0.04] transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5 opacity-80" />
          <span>回收站 ({trashItems.length})</span>
        </button>

        <button
          onClick={() => setActiveView({ type: 'global_settings' })}
          data-active={activeView.type === 'global_settings' ? 'true' : 'false'}
          className="vts-icon-btn"
          title="全局设置"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
};
