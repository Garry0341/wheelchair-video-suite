import React, { useState } from 'react'
import { AlertTriangle, CheckCircle2, FolderOpen, FolderSearch, Link2, RefreshCw } from 'lucide-react'
import type { ClipItem, WatchRoot } from '../../types'
import { api } from '../../api'

interface RootsPageProps {
  watchRoots: WatchRoot[]
  clips: ClipItem[]
  dataDir: string
  onRefreshLibrary: () => Promise<void>
  onNotify: (msg: string, tone?: 'amber' | 'emerald' | 'red') => void
}

export const RootsPage: React.FC<RootsPageProps> = ({
  watchRoots,
  clips,
  dataDir,
  onRefreshLibrary,
  onNotify,
}) => {
  const [busy, setBusy] = useState(false)
  const [scanDir, setScanDir] = useState('')
  const [feedback, setFeedback] = useState('')
  const missingCount = clips.filter((c) => c.missing).length

  return (
    <div className="flex-1 h-full overflow-y-auto p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between border-b ui-border pb-4">
          <div>
            <h1 className="text-xl font-semibold ui-text">目录与断链维护</h1>
            <p className="text-xs font-mono ui-text-muted mt-1">{dataDir}/media_db.json</p>
          </div>
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                const res = await api.verifyLibrary()
                await onRefreshLibrary()
                setFeedback(`已校验 ${res.checked} 条素材，发现 ${res.missing_count} 条离线。`)
              } finally {
                setBusy(false)
              }
            }}
            className="h-8.5 px-3 rounded-lg ui-surface hover:bg-[var(--bg-hover)] border text-xs ui-text flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            立即检测
          </button>
        </div>

        <div className="p-4 rounded-2xl ui-panel border flex items-center gap-2.5 text-sm">
          {missingCount > 0 ? (
            <>
              <AlertTriangle className="w-5 h-5 text-red-500" />
              <span className="text-red-600 dark:text-red-300 font-medium">
                检测到 {missingCount} 条素材断链离线
              </span>
            </>
          ) : (
            <>
              <CheckCircle2 className="w-5 h-5 text-emerald-500" />
              <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                全部 {clips.length} 条素材路径完好
              </span>
            </>
          )}
        </div>

        {feedback && (
          <div className="px-3.5 py-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-xs ui-text">
            {feedback}
          </div>
        )}

        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold ui-text">模式 1：重定位根目录</h2>
          {watchRoots.map((r) => {
            const total = clips.filter((c) => c.root_id === r.id).length
            const miss = clips.filter((c) => c.root_id === r.id && c.missing).length
            return (
              <div key={r.id} className="p-4 rounded-xl ui-panel border flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded ui-elevated font-mono text-[10px] ui-text-muted">
                      {r.id}
                    </span>
                    <span className="text-xs font-mono ui-text truncate">{r.path}</span>
                  </div>
                  <div className="text-[11px] ui-text-muted mt-1">
                    共 {total} 条素材{miss > 0 ? ` · ${miss} 条离线` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => void api.revealPath(r.path)}
                    className="h-8 px-2.5 rounded-lg ui-surface border hover:bg-[var(--bg-hover)] text-xs ui-text flex items-center gap-1 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    打开
                  </button>
                  <button
                    disabled={busy}
                    onClick={async () => {
                      const picked = await api.nativePickDirectory('选择新根目录')
                      if (!picked) return
                      setBusy(true)
                      try {
                        const res = await api.relinkRoot(r.id, picked)
                        await onRefreshLibrary()
                        const msg = `已恢复 ${res.restored} 条，仍离线 ${res.still_missing} 条`
                        setFeedback(msg)
                        onNotify(msg, res.still_missing === 0 ? 'emerald' : 'amber')
                      } finally {
                        setBusy(false)
                      }
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    重定位
                  </button>
                </div>
              </div>
            )
          })}
        </section>

        <section className="p-4 rounded-2xl ui-panel border space-y-3">
          <div className="text-sm font-semibold ui-text flex items-center gap-1.5">
            <FolderSearch className="w-4 h-4 text-indigo-500" />
            模式 2：按文件指纹扫描重连（file_size + duration）
          </div>
          <div className="flex items-center gap-2">
            <input
              value={scanDir}
              onChange={(e) => setScanDir(e.target.value)}
              placeholder="输入或选择要扫描的新目录路径…"
              className="flex-1 h-9 px-3 rounded-lg ui-surface border text-xs font-mono ui-text outline-none"
            />
            <button
              disabled={busy}
              onClick={async () => {
                const dir = scanDir.trim() || (await api.nativePickDirectory('选择扫描目录'))
                if (!dir) return
                setScanDir(dir)
                setBusy(true)
                try {
                  const res = await api.relinkFingerprint(dir)
                  await onRefreshLibrary()
                  const msg = `指纹重连成功匹配 ${res.matched} 条，剩余离线 ${res.remaining_missing} 条`
                  setFeedback(msg)
                  onNotify(msg, res.matched > 0 ? 'emerald' : 'amber')
                } finally {
                  setBusy(false)
                }
              }}
              className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-medium cursor-pointer shrink-0"
            >
              扫描并重连
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
