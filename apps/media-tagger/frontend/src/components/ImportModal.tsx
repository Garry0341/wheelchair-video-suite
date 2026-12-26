import React, { useState } from 'react'
import { FolderPlus, X } from 'lucide-react'
import type { ProjectItem } from '../types'

interface ImportModalProps {
  paths: string[]
  projects: ProjectItem[]
  defaultProjectId: string
  onConfirm: (paths: string[], targetProjectId: string) => Promise<void>
  onCancel: () => void
}

/** 同构统一导入确认弹窗：
 * 所有入口（全窗口拖放、项目底部 ＋导入▾、项目配置添目录）全部收敛于此，
 * 清晰列出待导入路径、选择目标项目并支持随时取消。
 */
export const ImportModal: React.FC<ImportModalProps> = ({
  paths,
  projects,
  defaultProjectId,
  onConfirm,
  onCancel,
}) => {
  const [targetPid, setTargetPid] = useState(
    defaultProjectId || projects[0]?.id || ''
  )
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true)
    try {
      await onConfirm(paths, targetPid)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      onClick={onCancel}
      className="fixed inset-0 z-[90] bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl ui-surface border shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b ui-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-indigo-500" />
            <h2 className="text-sm font-semibold ui-text">确认导入素材</h2>
          </div>
          <button
            onClick={onCancel}
            className="p-1 rounded-md ui-text-muted hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <div className="text-xs ui-text-muted">
              待导入路径（共 {paths.length} 项，纯路径链接绝不复制原视频，自动跳过 .lrf/.srt/.thm/.xml）：
            </div>
            <div className="max-h-40 overflow-y-auto rounded-lg ui-elevated border p-2.5 space-y-1">
              {paths.map((p) => (
                <div key={p} className="text-xs font-mono ui-text break-all">
                  {p}
                </div>
              ))}
            </div>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium ui-text-sec">归属目标项目</span>
            <select
              value={targetPid}
              onChange={(e) => setTargetPid(e.target.value)}
              className="w-full h-9 px-3 rounded-lg ui-surface border text-xs ui-text outline-none focus:border-[var(--accent-primary)]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="px-5 py-3 border-t ui-border flex items-center justify-end gap-2">
          <button
            onClick={onCancel}
            className="h-8.5 px-4 rounded-lg ui-elevated hover:bg-[var(--bg-hover)] border text-xs ui-text-sec cursor-pointer"
          >
            取消
          </button>
          <button
            disabled={busy || !targetPid}
            onClick={() => void submit()}
            className="h-8.5 px-4 rounded-lg bg-[var(--accent-primary)] hover:opacity-90 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            {busy ? '正在导入…' : '确认导入'}
          </button>
        </div>
      </div>
    </div>
  )
}
