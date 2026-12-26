import React, { useEffect, useState } from 'react'
import { Film, RotateCcw, Trash2, X } from 'lucide-react'
import type { TrashItem, TrashSnapshot } from '../../types'
import { api } from '../../api'
import { formatFileSize } from '../../utils/format'

interface TrashPageProps {
  onRefreshLibrary: () => Promise<void>
  onNotify: (msg: string, tone?: 'amber' | 'emerald' | 'red') => void
}

export const TrashPage: React.FC<TrashPageProps> = ({
  onRefreshLibrary,
  onNotify,
}) => {
  const [snap, setSnap] = useState<TrashSnapshot | null>(null)
  const [tab, setTab] = useState<'physical' | 'unlinked'>('physical')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [previewItem, setPreviewItem] = useState<TrashItem | null>(null)

  const refresh = async () => {
    setSnap(await api.getTrash())
    setSelectedIds(new Set())
  }

  useEffect(() => {
    void refresh()
  }, [])

  const list = tab === 'physical' ? snap?.physical || [] : snap?.unlinked || []
  const selectedBytes = list
    .filter((i) => selectedIds.has(i.id))
    .reduce((acc, i) => acc + (i.file_size || 0), 0)

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className="flex-1 h-full overflow-y-auto p-8">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex items-start justify-between border-b ui-border pb-4">
          <div>
            <h1 className="text-xl font-semibold ui-text">双轨回收站</h1>
            <p className="text-xs ui-text-muted mt-1">
              可释放磁盘空间：<strong className="ui-text font-mono">{formatFileSize(snap?.physical_bytes || 0)}</strong>
              （所有已移入路径均已加入 ignored_paths，绝不会被监听复活）
            </p>
          </div>
          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2">
              <button
                onClick={async () => {
                  await api.restoreTrash(Array.from(selectedIds), tab)
                  await onRefreshLibrary()
                  await refresh()
                  onNotify(`已还原 ${selectedIds.size} 条素材`, 'emerald')
                }}
                className="h-8.5 px-3 rounded-lg ui-surface border hover:bg-[var(--bg-hover)] text-xs ui-text flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                还原 ({selectedIds.size})
              </button>
              {tab === 'physical' && (
                <button
                  onClick={async () => {
                    if (
                      !window.confirm(
                        `警告：即将永久删除磁盘上的 ${selectedIds.size} 个原视频文件，释放 ${formatFileSize(selectedBytes)}，无法恢复！`
                      )
                    )
                      return
                    const res = await api.deleteTrashPermanent(Array.from(selectedIds))
                    await onRefreshLibrary()
                    await refresh()
                    onNotify(
                      `已永久删除 ${res.deleted.length} 个文件，释放 ${formatFileSize(res.freed_bytes)}`,
                      'emerald'
                    )
                  }}
                  className="h-8.5 px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  永久删除 ({formatFileSize(selectedBytes)})
                </button>
              )}
            </div>
          )}
        </div>

        {/* 双轨切页 */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setTab('physical')
              setSelectedIds(new Set())
            }}
            className={`h-8.5 px-3.5 rounded-lg text-xs font-medium cursor-pointer transition ${
              tab === 'physical'
                ? 'bg-[var(--bg-active)] ui-text'
                : 'ui-text-muted hover:ui-text'
            }`}
          >
            待删原片 · {snap?.retention_days || 7} 天 ({snap?.physical.length || 0})
          </button>
          <button
            onClick={() => {
              setTab('unlinked')
              setSelectedIds(new Set())
            }}
            className={`h-8.5 px-3.5 rounded-lg text-xs font-medium cursor-pointer transition ${
              tab === 'unlinked'
                ? 'bg-[var(--bg-active)] ui-text'
                : 'ui-text-muted hover:ui-text'
            }`}
          >
            已取消链接 · 不删原片 ({snap?.unlinked.length || 0})
          </button>
        </div>

        {list.length === 0 ? (
          <div className="p-12 rounded-2xl border border-dashed ui-border text-center text-xs ui-text-muted">
            这里空空如也
          </div>
        ) : (
          <div className="space-y-2">
            {list.map((item) => {
              const checked = selectedIds.has(item.id)
              return (
                <div
                  key={item.id}
                  className="p-3 rounded-xl ui-panel border flex items-center gap-3"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleOne(item.id)}
                    className="w-4 h-4 accent-indigo-600 cursor-pointer shrink-0"
                  />

                  {/* 同构缩略图点击即预览 */}
                  <button
                    onClick={() => setPreviewItem(item)}
                    className="w-24 h-[54px] rounded-md overflow-hidden bg-zinc-900 shrink-0 cursor-pointer relative"
                    title="点击预览画面（复用同源 HTTP Range 流）"
                  >
                    {item.has_thumb ? (
                      <img
                        src={api.thumbUrl(item.clip_id)}
                        alt={item.file_name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Film className="w-4 h-4 text-zinc-600" />
                      </div>
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-mono font-medium ui-text truncate">
                      {item.file_name}
                    </div>
                    <div className="text-[11px] font-mono ui-text-muted truncate mt-0.5">
                      {item.abs_path}
                    </div>
                    <div className="text-[11px] ui-text-muted mt-0.5 flex items-center gap-3">
                      <span>{formatFileSize(item.file_size)}</span>
                      {tab === 'physical' && (
                        <span className={item.is_expired ? 'text-red-500 font-medium' : ''}>
                          {item.is_expired
                            ? '已到期可清理'
                            : `剩余 ${item.days_remaining} 天`}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={async () => {
                        await api.restoreTrash([item.id], tab)
                        await onRefreshLibrary()
                        await refresh()
                        onNotify(`已还原「${item.file_name}」`, 'emerald')
                      }}
                      className="h-7.5 px-2.5 rounded-lg ui-surface border hover:bg-[var(--bg-hover)] text-xs ui-text cursor-pointer"
                    >
                      还原
                    </button>
                    {tab === 'physical' && (
                      <button
                        onClick={async () => {
                          if (!window.confirm(`确定永久删除「${item.file_name}」的原视频文件吗？`)) return
                          await api.deleteTrashPermanent([item.id])
                          await onRefreshLibrary()
                          await refresh()
                        }}
                        className="h-7.5 px-2.5 rounded-lg bg-red-500/12 hover:bg-red-500/20 text-xs text-red-600 dark:text-red-300 cursor-pointer"
                      >
                        永久删除
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* 同构轻量化视频预览弹窗（直接复用主播放器同源 Range 流） */}
      {previewItem && (
        <div
          onClick={() => setPreviewItem(null)}
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-xs flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl rounded-2xl bg-black border border-white/15 overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-2.5 flex items-center justify-between text-xs text-zinc-200 border-b border-white/10">
              <span className="font-mono truncate">{previewItem.file_name}</span>
              <button
                onClick={() => setPreviewItem(null)}
                className="p-1 rounded hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <video
              src={api.videoUrl(previewItem.clip_id)}
              controls
              autoPlay
              className="w-full max-h-[70vh] bg-black"
            />
          </div>
        </div>
      )}
    </div>
  )
}
