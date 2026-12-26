import React, { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe,
  HelpCircle,
  Link2,
  Mic,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  Tags,
  Trash2,
  FileVideo,
  Layers,
} from 'lucide-react'
import type {
  ClipItem,
  HealthInfo,
  MainPage,
  ProjectItem,
  TrashSummary,
  WatchRoot,
} from '../types'
import { formatFileSize } from '../utils/format'

interface SidebarProps {
  width: number
  activePage: MainPage
  projects: ProjectItem[]
  activeProjectId: string
  activeRootId: string // '' 表示全部素材
  clips: ClipItem[]
  watchRoots: WatchRoot[]
  trashSummary: TrashSummary
  health: HealthInfo | null
  onCollapse: () => void
  onSelectPage: (page: MainPage) => void
  onSelectProjectAll: (projectId: string) => void
  onSelectProjectFolder: (projectId: string, rootId: string) => void
  onOpenProjectConfig: (projectId: string) => void
  onReorderProject: (projectId: string, prevId: string | null, nextId: string | null) => void
  onStartImport: (projectId: string, mode: 'folder' | 'files') => void
  onRevealFolder: (absPath: string) => void
  onMoveFolderToProject: (sourcePid: string, targetPid: string, rootId: string) => void
  onReferenceFolderToProject: (sourcePid: string, targetPid: string, rootId: string) => void
  onOpenSettings: () => void
  onOpenCheatsheet: () => void
}

export const Sidebar: React.FC<SidebarProps> = ({
  width,
  activePage,
  projects,
  activeProjectId,
  activeRootId,
  clips,
  watchRoots,
  trashSummary,
  health,
  onCollapse,
  onSelectPage,
  onSelectProjectAll,
  onSelectProjectFolder,
  onOpenProjectConfig,
  onReorderProject,
  onStartImport,
  onRevealFolder,
  onMoveFolderToProject,
  onReferenceFolderToProject,
  onOpenSettings,
  onOpenCheatsheet,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const m: Record<string, boolean> = {}
    if (activeProjectId) m[activeProjectId] = true
    return m
  })
  const [importMenuPid, setImportMenuPid] = useState<string | null>(null)
  const [draggingPid, setDraggingPid] = useState<string | null>(null)
  const [dragOverPid, setDragOverPid] = useState<string | null>(null)
  const [folderCtx, setFolderCtx] = useState<{
    x: number
    y: number
    projectId: string
    root: WatchRoot
  } | null>(null)

  const rootMap = useMemo(() => {
    const m = new Map<string, WatchRoot>()
    for (const r of watchRoots) m.set(r.id, r)
    return m
  }, [watchRoots])

  const projectStats = useMemo(() => {
    const res: Record<
      string,
      {
        total: number
        tagged: number
        folders: { root: WatchRoot; total: number; tagged: number; missing: number }[]
      }
    > = {}
    for (const p of projects) {
      const pClips = clips.filter((c) => c.project_ids.includes(p.id))
      const tagged = pClips.filter((c) => c.tagged_by_project?.[p.id]).length
      const byRoot = new Map<string, { total: number; tagged: number; missing: number }>()
      for (const c of pClips) {
        const cur = byRoot.get(c.root_id) || { total: 0, tagged: 0, missing: 0 }
        cur.total += 1
        if (c.tagged_by_project?.[p.id]) cur.tagged += 1
        if (c.missing) cur.missing += 1
        byRoot.set(c.root_id, cur)
      }
      const folders = Array.from(byRoot.entries())
        .map(([rid, st]) => {
          const root = rootMap.get(rid)
          return root ? { root, ...st } : null
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
      res[p.id] = { total: pClips.length, tagged, folders }
    }
    return res
  }, [projects, clips, rootMap])

  const toggleExpand = (pid: string) => {
    setExpanded((prev) => ({ ...prev, [pid]: !(prev[pid] ?? pid === activeProjectId) }))
  }

  const navItems: { page: MainPage; label: string; icon: React.ReactNode; badge?: React.ReactNode }[] = [
    { page: 'new_project', label: '新建项目', icon: <Plus className="w-4 h-4" /> },
    { page: 'vault', label: '全部资产库', icon: <Globe className="w-4 h-4" /> },
    { page: 'agent_hub', label: 'Agent 交接中心', icon: <Bot className="w-4 h-4" /> },
    { page: 'tag_library', label: '标签方案库', icon: <Tags className="w-4 h-4" /> },
    {
      page: 'asr_queue',
      label: '转写队列',
      icon: <Mic className="w-4 h-4" />,
      badge:
        health?.asr && (health.asr.queued_count > 0 || health.asr.active_clip) ? (
          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-indigo-500/12 text-indigo-600 dark:text-indigo-300">
            {health.asr.device === 'cuda' ? 'GPU' : 'CPU'} ·{' '}
            {health.asr.queued_count + (health.asr.active_clip ? 1 : 0)}
          </span>
        ) : null,
    },
    { page: 'roots', label: '目录与断链维护', icon: <Link2 className="w-4 h-4" /> },
  ]

  return (
    <aside
      style={{ width }}
      className="ui-sidebar border-r h-full flex flex-col shrink-0 select-none overflow-hidden"
      onClick={() => {
        setImportMenuPid(null)
        setFolderCtx(null)
      }}
    >
      {/* 顶栏 */}
      <div className="h-12 px-3 flex items-center justify-between border-b ui-border shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 shrink-0" />
          <span className="text-sm font-semibold tracking-tight ui-text truncate">
            MediaTagger
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => onSelectPage('vault')}
            className="w-7 h-7 rounded-md hover:bg-[var(--bg-hover)] ui-text-muted flex items-center justify-center cursor-pointer"
            title="全局搜索资产库"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            onClick={onCollapse}
            className="w-7 h-7 rounded-md hover:bg-[var(--bg-hover)] ui-text-muted flex items-center justify-center cursor-pointer"
            title="收起左侧栏"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 全局业务入口 */}
      <div className="px-2 py-2 space-y-0.5 border-b ui-border shrink-0">
        {navItems.map((it) => {
          const active = activePage === it.page
          return (
            <button
              key={it.page}
              onClick={() => onSelectPage(it.page)}
              className={`w-full h-8.5 px-2.5 rounded-lg text-[13px] flex items-center justify-between gap-2 transition cursor-pointer ${
                active
                  ? 'bg-[var(--bg-active)] ui-text font-medium'
                  : 'ui-text-sec hover:bg-[var(--bg-hover)]'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="opacity-80 shrink-0">{it.icon}</span>
                <span className="truncate">{it.label}</span>
              </span>
              {it.badge}
            </button>
          )
        })}
      </div>

      {/* 项目列表（单权重 sort_ts 排序，支持拖拽调整顺序 & 跨项目拖放文件夹） */}
      <div className="flex-1 min-h-0 overflow-y-auto px-2 py-2 space-y-1">
        <div className="px-2 py-1 text-[11px] font-medium ui-text-muted uppercase tracking-wider">
          项目
        </div>

        {projects.map((proj, idx) => {
          const isExp = expanded[proj.id] ?? proj.id === activeProjectId
          const st = projectStats[proj.id] || { total: 0, tagged: 0, folders: [] }
          const isCurProj = proj.id === activeProjectId

          return (
            <div
              key={proj.id}
              draggable
              onDragStart={(e) => {
                setDraggingPid(proj.id)
                e.dataTransfer.setData('application/mt-project', proj.id)
              }}
              onDragOver={(e) => {
                if (
                  e.dataTransfer.types.includes('application/mt-project') ||
                  e.dataTransfer.types.includes('application/mt-folder')
                ) {
                  e.preventDefault()
                  setDragOverPid(proj.id)
                }
              }}
              onDragLeave={() => {
                if (dragOverPid === proj.id) setDragOverPid(null)
              }}
              onDrop={(e) => {
                e.preventDefault()
                setDragOverPid(null)
                const folderPayload = e.dataTransfer.getData('application/mt-folder')
                if (folderPayload) {
                  const { sourcePid, rootId } = JSON.parse(folderPayload)
                  if (sourcePid !== proj.id) {
                    onMoveFolderToProject(sourcePid, proj.id, rootId)
                  }
                  return
                }
                const srcPid = e.dataTransfer.getData('application/mt-project') || draggingPid
                setDraggingPid(null)
                if (!srcPid || srcPid === proj.id) return
                const others = projects.filter((p) => p.id !== srcPid)
                const insertIdx = others.findIndex((p) => p.id === proj.id)
                const prevId = insertIdx > 0 ? others[insertIdx - 1].id : null
                const nextId = others[insertIdx]?.id || null
                onReorderProject(srcPid, prevId, nextId)
              }}
              className={`rounded-lg transition ${
                dragOverPid === proj.id ? 'ring-1 ring-[var(--accent-primary)] bg-[var(--accent-primary-soft)]' : ''
              }`}
            >
              {/* 项目标题行 */}
              <div
                onClick={() => toggleExpand(proj.id)}
                className={`h-8.5 px-1.5 rounded-lg flex items-center justify-between gap-1 cursor-pointer transition ${
                  isCurProj && activePage === 'tagger'
                    ? 'ui-text font-semibold hover:bg-[var(--bg-hover)]'
                    : 'ui-text-sec hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="flex items-center gap-1 min-w-0">
                  {isExp ? (
                    <ChevronDown className="w-3.5 h-3.5 ui-text-muted shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 ui-text-muted shrink-0" />
                  )}
                  <FolderOpen className="w-4 h-4 text-indigo-500/80 shrink-0" />
                  <span className="text-[13px] truncate">{proj.name}</span>
                </span>
                <span className="text-[11px] font-mono ui-text-muted shrink-0 pr-1">
                  {st.tagged}/{st.total}
                </span>
              </div>

              {/* 展开内容：固定第一项 项目配置 -> 全部素材 -> 单选文件夹 -> ＋ 导入 ▾ */}
              {isExp && (
                <div className="ml-4 pl-2 border-l ui-border mt-0.5 space-y-0.5 pb-1">
                  <button
                    onClick={() => onOpenProjectConfig(proj.id)}
                    className={`w-full h-7.5 px-2 rounded-md text-xs flex items-center gap-2 cursor-pointer transition ${
                      activePage === 'project_config' && isCurProj
                        ? 'bg-[var(--bg-active)] ui-text font-medium'
                        : 'ui-text-sec hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Settings className="w-3.5 h-3.5 opacity-75 shrink-0" />
                    <span>项目配置</span>
                  </button>

                  <button
                    onClick={() => onSelectProjectAll(proj.id)}
                    className={`w-full h-7.5 px-2 rounded-md text-xs flex items-center justify-between gap-1 cursor-pointer transition ${
                      activePage === 'tagger' && isCurProj && activeRootId === ''
                        ? 'bg-[var(--bg-active)] ui-text font-medium'
                        : 'ui-text-sec hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Layers className="w-3.5 h-3.5 opacity-75 shrink-0" />
                      <span className="truncate">全部素材</span>
                    </span>
                    <span className="text-[10.5px] font-mono ui-text-muted shrink-0">
                      {st.tagged}/{st.total}
                    </span>
                  </button>

                  {st.folders.map((f) => {
                    const folderName = f.root.path.split('/').pop() || f.root.path
                    const selected =
                      activePage === 'tagger' && isCurProj && activeRootId === f.root.id
                    return (
                      <button
                        key={f.root.id}
                        draggable
                        onDragStart={(e) => {
                          e.stopPropagation()
                          e.dataTransfer.setData(
                            'application/mt-folder',
                            JSON.stringify({ sourcePid: proj.id, rootId: f.root.id })
                          )
                        }}
                        onClick={() => onSelectProjectFolder(proj.id, f.root.id)}
                        onContextMenu={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          setFolderCtx({ x: e.clientX, y: e.clientY, projectId: proj.id, root: f.root })
                        }}
                        className={`w-full h-7.5 px-2 rounded-md text-xs flex items-center justify-between gap-1 cursor-pointer transition ${
                          selected
                            ? 'bg-[var(--bg-active)] ui-text font-medium'
                            : 'ui-text-sec hover:bg-[var(--bg-hover)]'
                        }`}
                        title={`${f.root.path}\n右键可打开资源管理器、移动到其他项目或引用`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          {selected ? (
                            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                          ) : (
                            <Folder className="w-3.5 h-3.5 opacity-70 shrink-0" />
                          )}
                          <span className="truncate">{folderName}</span>
                        </span>
                        {f.missing > 0 ? (
                          <span
                            onClick={(e) => {
                              e.stopPropagation()
                              onSelectPage('roots')
                            }}
                            className="text-[10px] px-1 py-0.2 rounded bg-red-500/12 text-red-600 dark:text-red-300 flex items-center gap-0.5 shrink-0"
                            title="存在离线文件，点击前往重连"
                          >
                            <AlertTriangle className="w-2.5 h-2.5" />
                            离线
                          </span>
                        ) : (
                          <span className="text-[10.5px] font-mono ui-text-muted shrink-0">
                            {f.tagged}/{f.total}
                          </span>
                        )}
                      </button>
                    )
                  })}

                  {/* 底部 ＋ 导入 ▾ */}
                  <div className="relative pt-0.5">
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setImportMenuPid((prev) => (prev === proj.id ? null : proj.id))
                      }}
                      className="w-full h-7 px-2 rounded-md text-xs ui-text-muted hover:ui-text hover:bg-[var(--bg-hover)] flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>导入</span>
                      <ChevronDown className="w-3 h-3 opacity-60 ml-auto" />
                    </button>

                    {importMenuPid === proj.id && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute left-0 right-0 top-full mt-1 z-40 rounded-lg ui-surface border shadow-lg py-1 text-xs"
                      >
                        <button
                          onClick={() => {
                            setImportMenuPid(null)
                            onStartImport(proj.id, 'folder')
                          }}
                          className="w-full px-2.5 py-1.5 text-left ui-text hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
                        >
                          <FolderPlus className="w-3.5 h-3.5 text-indigo-500" />
                          导入文件夹
                        </button>
                        <button
                          onClick={() => {
                            setImportMenuPid(null)
                            onStartImport(proj.id, 'files')
                          }}
                          className="w-full px-2.5 py-1.5 text-left ui-text hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
                        >
                          <FileVideo className="w-3.5 h-3.5 text-emerald-500" />
                          导入视频文件
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
              {idx < projects.length - 1 && <div className="h-0.5" />}
            </div>
          )
        })}
      </div>

      {/* 底部：回收站 + ? 速查 + ⚙️ 系统设置 */}
      <div className="px-2 py-2 border-t ui-border flex items-center justify-between gap-1 shrink-0">
        <button
          onClick={() => onSelectPage('trash')}
          className={`flex-1 h-8.5 px-2.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer transition min-w-0 ${
            activePage === 'trash'
              ? 'bg-[var(--bg-active)] ui-text font-medium'
              : 'ui-text-sec hover:bg-[var(--bg-hover)]'
          }`}
          title="双轨回收站（7天物理回收站 + 取消链接忽略名单）"
        >
          <Trash2 className="w-3.5 h-3.5 shrink-0 opacity-80" />
          <span className="truncate">
            回收站 ({trashSummary.physical_count + trashSummary.unlinked_count}
            {trashSummary.physical_bytes > 0
              ? ` · ${formatFileSize(trashSummary.physical_bytes)}`
              : ''}
            )
          </span>
        </button>

        <button
          onClick={onOpenCheatsheet}
          className="w-8 h-8 rounded-lg hover:bg-[var(--bg-hover)] ui-text-muted flex items-center justify-center shrink-0 cursor-pointer"
          title="快捷键速查 (?)"
        >
          <HelpCircle className="w-4 h-4" />
        </button>
        <button
          onClick={onOpenSettings}
          className="w-8 h-8 rounded-lg hover:bg-[var(--bg-hover)] ui-text-muted flex items-center justify-center shrink-0 cursor-pointer"
          title="系统设置 (,)"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>

      {/* 文件夹右键菜单 */}
      {folderCtx && (
        <div
          style={{
            left: Math.min(folderCtx.x, window.innerWidth - 208),
            top: Math.min(folderCtx.y, window.innerHeight - 240),
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[80] w-50 rounded-lg ui-surface border shadow-xl py-1 text-xs"
        >
          <button
            onClick={() => {
              onRevealFolder(folderCtx.root.path)
              setFolderCtx(null)
            }}
            className="w-full px-3 py-1.5 text-left ui-text hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            在资源管理器中打开
          </button>

          {projects.filter((p) => p.id !== folderCtx.projectId).length > 0 && (
            <>
              <div className="my-1 border-t ui-border" />
              <div className="px-3 py-0.5 text-[10.5px] ui-text-muted">移动到项目：</div>
              {projects
                .filter((p) => p.id !== folderCtx.projectId)
                .map((p) => (
                  <button
                    key={`mv-${p.id}`}
                    onClick={() => {
                      onMoveFolderToProject(folderCtx.projectId, p.id, folderCtx.root.id)
                      setFolderCtx(null)
                    }}
                    className="w-full px-4 py-1 text-left ui-text hover:bg-[var(--bg-hover)] truncate cursor-pointer"
                  >
                    → {p.name}
                  </button>
                ))}
              <div className="my-1 border-t ui-border" />
              <div className="px-3 py-0.5 text-[10.5px] ui-text-muted">引用到项目（零复制）：</div>
              {projects
                .filter((p) => p.id !== folderCtx.projectId)
                .map((p) => (
                  <button
                    key={`ref-${p.id}`}
                    onClick={() => {
                      onReferenceFolderToProject(folderCtx.projectId, p.id, folderCtx.root.id)
                      setFolderCtx(null)
                    }}
                    className="w-full px-4 py-1 text-left ui-text hover:bg-[var(--bg-hover)] truncate cursor-pointer"
                  >
                    + {p.name}
                  </button>
                ))}
            </>
          )}
        </div>
      )}
    </aside>
  )
}
