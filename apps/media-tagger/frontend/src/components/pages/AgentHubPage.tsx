import React, { useEffect, useState } from 'react'
import { Bot, Copy, FileUp, RefreshCw } from 'lucide-react'
import type { AgentOverview, ProjectItem } from '../../types'
import { api } from '../../api'

interface AgentHubPageProps {
  projects: ProjectItem[]
  onCopyLocalPrompt: (projectId: string) => Promise<boolean>
  onCopyIndexFiles: (projectId: string) => Promise<boolean>
}

export const AgentHubPage: React.FC<AgentHubPageProps> = ({
  projects,
  onCopyLocalPrompt,
  onCopyIndexFiles,
}) => {
  const [overview, setOverview] = useState<AgentOverview | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = async () => {
    setBusy(true)
    try {
      setOverview(await api.getAgentOverview())
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    void refresh()
  }, [])

  return (
    <div className="flex-1 h-full overflow-y-auto p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-start justify-between border-b ui-border pb-4">
          <div>
            <h1 className="text-xl font-semibold ui-text flex items-center gap-2">
              <Bot className="w-5 h-5 text-indigo-500" />
              Agent 交接中心
            </h1>
            <p className="text-xs ui-text-muted mt-1">
              Codex 式按项目分目录渐进索引，严格隔离废片与未审阅素材，绝不塞爆上下文
            </p>
          </div>
          <button
            disabled={busy}
            onClick={() => void refresh()}
            className="h-8.5 px-3 rounded-lg ui-elevated hover:bg-[var(--bg-hover)] border text-xs ui-text flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            立即刷新索引
          </button>
        </div>

        {/* 各项目双轨复制卡片 */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold ui-text">项目专属索引与同构双复制</h2>
          <div className="space-y-2.5">
            {projects.map((p) => {
              const st = overview?.stats_by_project?.[p.id]
              return (
                <div
                  key={p.id}
                  className="p-4 rounded-2xl ui-panel border flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-sm font-semibold ui-text">{p.name}</div>
                    <div className="text-xs ui-text-muted mt-1">
                      总计 {st?.total ?? 0} 条 · ✅可用 {st?.tagged_valid ?? 0} · ⭐精选 {st?.hero ?? 0} · 高光 {st?.highlights ?? 0} · ⏸️待标隔离 {st?.pending ?? 0} · 🚫废片 {st?.trash ?? 0}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => void onCopyLocalPrompt(p.id)}
                      className="h-8.5 px-3 rounded-lg bg-[var(--accent-primary)] hover:opacity-90 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      复制本地 Agent 指令
                    </button>
                    <button
                      onClick={() => void onCopyIndexFiles(p.id)}
                      className="h-8.5 px-3 rounded-lg ui-surface hover:bg-[var(--bg-hover)] border text-xs ui-text font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileUp className="w-3.5 h-3.5 text-emerald-500" />
                      复制索引文件（网页版粘贴）
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        {/* AI 使用回写账本（ai_usage.jsonl） */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold ui-text">AI 复用记录（ai_usage.jsonl）</h2>
          {!overview?.usage_rows?.length ? (
            <div className="p-8 rounded-2xl border border-dashed ui-border text-center text-xs ui-text-muted">
              暂无 AI 回写记录。粗剪定稿后向 <code className="font-mono">agent_index/ai_usage.jsonl</code> 追加 JSON 行即可在此自动反哺显示。
            </div>
          ) : (
            <div className="space-y-1.5">
              {overview.usage_rows.map((u, idx) => (
                <div key={idx} className="p-3 rounded-xl ui-panel border text-xs flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-300">{u.clip_id}</span>
                    <span className="mx-2 ui-text-muted">→</span>
                    <span className="ui-text font-medium">{u.deliverable}</span>
                    {u.role && <span className="ml-2 ui-text-muted">({u.role})</span>}
                  </div>
                  <span className="font-mono text-[11px] ui-text-muted shrink-0">
                    {u.ts || ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
