import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FolderDown } from 'lucide-react'
import type {
  AppSettings,
  ClipItem,
  ClipTier,
  HealthInfo,
  HighlightItem,
  MainPage,
  ProjectItem,
  ProjectTagStep,
  TagGroup,
  TagPreset,
  TranscriptData,
  TrashSummary,
  WatchRoot,
} from './types'
import { api } from './api'
import { DEFAULT_KEYBINDINGS } from './utils/keybindings'
import { useHotkeys } from './hooks/useHotkeys'
import { ResizeHandle } from './components/ResizeHandle'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { VideoStage, type HudMessage } from './components/VideoStage'
import { TranscriptPanel } from './components/TranscriptPanel'
import { TaggingPanel } from './components/TaggingPanel'
import { Filmstrip } from './components/Filmstrip'
import { ImportModal } from './components/ImportModal'
import { SettingsModal } from './components/SettingsModal'
import { CheatsheetModal } from './components/CheatsheetModal'
import { ProjectConfigPage } from './components/pages/ProjectConfigPage'
import { TagLibraryPage } from './components/pages/TagLibraryPage'
import { ASRQueuePage } from './components/pages/ASRQueuePage'
import { TrashPage } from './components/pages/TrashPage'
import { AgentHubPage } from './components/pages/AgentHubPage'
import { RootsPage } from './components/pages/RootsPage'
import { VaultPage } from './components/pages/VaultPage'

const DEFAULT_SETTINGS: AppSettings = {
  ui: { theme: 'light' },
  playback: {
    default_rate: 1.0,
    fast_forward_rate: 3.0,
    long_press_ms: 200,
    seek_step_sec: 3.0,
  },
  highlights: {
    quick_o_before_sec: 2.0,
    quick_o_after_sec: 2.0,
    in_compensation_sec: 2.0,
    auto_focus_note_and_pause: true,
  },
  workflow: {
    auto_next_on_trash_in_pending: true,
    inherit_tags_on_next: true,
    autoplay_on_switch: true,
    enable_digit_hotkeys: true,
    last_clip_id: '',
    last_project_id: '',
  },
  trash: {
    retention_days: 7,
    auto_clean_after_overdue_days: 0,
  },
  keybindings: { ...DEFAULT_KEYBINDINGS },
}

export default function App() {
  const [clips, setClips] = useState<ClipItem[]>([])
  const [libraryReady, setLibraryReady] = useState(false)
  const [watchRoots, setWatchRoots] = useState<WatchRoot[]>([])
  const [projects, setProjects] = useState<ProjectItem[]>([])
  const [tagGroups, setTagGroups] = useState<TagGroup[]>([])
  const [tagPresets, setTagPresets] = useState<TagPreset[]>([])
  const [trashSummary, setTrashSummary] = useState<TrashSummary>({
    physical_count: 0,
    physical_bytes: 0,
    unlinked_count: 0,
    expired_count: 0,
    retention_days: 7,
  })
  const [dataDir, setDataDir] = useState('')
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [health, setHealth] = useState<HealthInfo | null>(null)

  // 左侧导航与右侧主页面
  const [activePage, setActivePage] = useState<MainPage>('tagger')
  const [activeProjectId, setActiveProjectId] = useState('')
  const [activeRootId, setActiveRootId] = useState('') // '' = 全部素材
  const [viewMode, setViewMode] = useState<'focus' | 'grid'>('focus')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [showTranscript, setShowTranscript] = useState(true)
  const [showFilmstrip] = useState(true)

  // 可自由拖拽调整的栏宽/高度（持久化 localStorage）
  const [sidebarWidth, setSidebarWidth] = useState(() => Number(localStorage.getItem('mt_sidebar_w')) || 256)
  const [transcriptWidth, setTranscriptWidth] = useState(() => Number(localStorage.getItem('mt_transcript_w')) || 296)
  const [taggingWidth, setTaggingWidth] = useState(
    () => Number(localStorage.getItem('mt_tagging_w_v3')) || 376
  )
  const [filmstripHeight, setFilmstripHeight] = useState(() => Number(localStorage.getItem('mt_filmstrip_h')) || 88)

  // 当前播放素材
  const [currentClipId, setCurrentClipId] = useState<string | null>(null)
  const [pendingSeekTime, setPendingSeekTime] = useState<number | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [playbackRate, setPlaybackRate] = useState(1.0)
  const [pendingIn, setPendingIn] = useState<number | null>(null)
  const [loopHighlightId, setLoopHighlightId] = useState<string | null>(null)
  const [focusHighlightNoteId, setFocusHighlightNoteId] = useState<string | null>(null)
  const [transcript, setTranscript] = useState<TranscriptData | null>(null)

  // 逐步骤延迟继承状态机
  const [activeStepIndex, setActiveStepIndex] = useState(0)
  const [flowCompleted, setFlowCompleted] = useState(false)

  // 弹窗与拖放
  const [importPending, setImportPending] = useState<{ paths: string[]; projectId: string } | null>(null)
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const dragCounterRef = useRef(0)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [cheatsheetOpen, setCheatsheetOpen] = useState(false)

  // HUD 与自动保存
  const [hud, setHud] = useState<HudMessage | null>(null)
  const hudTimerRef = useRef<number | null>(null)
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const tagInputRef = useRef<HTMLInputElement | null>(null)
  const noteTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const saveTimersRef = useRef<Map<string, number>>(new Map())
  const pendingPatchesRef = useRef<Map<string, Record<string, unknown>>>(new Map())
  const editSeqRef = useRef<Map<string, number>>(new Map())

  // 同步浅色/深色主题
  useEffect(() => {
    const theme = settings.ui?.theme || 'light'
    document.documentElement.setAttribute('data-theme', theme)
  }, [settings.ui?.theme])

  const showHud = useCallback((text: string, tone: HudMessage['tone'] = 'neutral', sticky = false) => {
    if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current)
    setHud({ id: Date.now() + Math.random(), text, tone, sticky })
    if (!sticky) {
      hudTimerRef.current = window.setTimeout(() => {
        setHud((p) => (p && !p.sticky ? null : p))
      }, 1700)
    }
  }, [])

  const clearHud = useCallback(() => {
    if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current)
    setHud(null)
  }, [])

  const saveSettingsPatch = useCallback(async (next: AppSettings) => {
    setSettings(next)
    try {
      setSettings(await api.putSettings(next))
    } catch {
      // ignore
    }
  }, [])

  const refreshLibrary = useCallback(async (preferredPid?: string, preferredClipId?: string) => {
    const snap = await api.getLibrary(false)
    setClips(snap.clips)
    setWatchRoots(snap.watch_roots)
    setProjects(snap.projects)
    setTagGroups(snap.tag_groups)
    setTagPresets(snap.tag_presets)
    setTrashSummary(snap.trash_summary)
    setDataDir(snap.data_dir)

    setActiveProjectId((prev) => {
      if (prev && snap.projects.some((p) => p.id === prev)) return prev
      if (preferredPid && snap.projects.some((p) => p.id === preferredPid)) return preferredPid
      return snap.projects[0]?.id || ''
    })

    setCurrentClipId((prev) => {
      if (prev && snap.clips.some((c) => c.id === prev)) return prev
      if (preferredClipId && snap.clips.some((c) => c.id === preferredClipId)) return preferredClipId
      const targetPid = preferredPid || snap.projects[0]?.id || ''
      const firstPending = snap.clips.find(
        (c) => c.project_ids.includes(targetPid) && !c.tagged_by_project?.[targetPid]
      )
      return firstPending?.id || snap.clips[0]?.id || null
    })
  }, [])

  useEffect(() => {
    void (async () => {
      let lastPid = ''
      let lastCid = ''
      try {
        const [cfg, h] = await Promise.all([api.getSettings(), api.health()])
        setSettings(cfg)
        setHealth(h)
        lastPid = cfg.workflow?.last_project_id || ''
        lastCid = cfg.workflow?.last_clip_id || ''
      } catch {
        // ignore
      }
      await refreshLibrary(lastPid, lastCid)
      setLibraryReady(true)
    })()
  }, [refreshLibrary])

  // 订阅 SSE 事件（包含 native_drop 统一导入确认弹窗）
  const activePidRef = useRef(activeProjectId)
  activePidRef.current = activeProjectId
  const currentClipIdRef = useRef(currentClipId)
  currentClipIdRef.current = currentClipId

  useEffect(() => {
    const es = new EventSource('/api/events')
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data)
        const { type, data = {} } = msg || {}
        if (type === 'native_drop' && Array.isArray(data.paths) && data.paths.length > 0) {
          dragCounterRef.current = 0
          setIsDraggingFile(false)
          setImportPending({ paths: data.paths, projectId: activePidRef.current })
        } else if (type === 'clips_added' || type === 'library_reloaded') {
          void refreshLibrary()
        } else if (type === 'clip_updated' && data.clip) {
          const u = data.clip as ClipItem
          setClips((prev) =>
            prev.map((c) =>
              c.id === u.id
                ? {
                    ...c,
                    meta: u.meta,
                    missing: u.missing,
                    has_thumb: u.has_thumb,
                    has_sprite: u.has_sprite,
                    has_proxy: u.has_proxy,
                    transcript_status: u.transcript_status,
                    transcript_lang: u.transcript_lang,
                    transcript_path: u.transcript_path,
                  }
                : c
            )
          )
        } else if (type === 'transcript_updated') {
          if (data.clip_id && data.clip_id === currentClipIdRef.current) {
            void api.getTranscript(data.clip_id).then(setTranscript).catch(() => {})
          }
          void api.health().then(setHealth).catch(() => {})
        } else if (type === 'asr_engine') {
          setHealth((prev) => (prev ? { ...prev, asr: data } : prev))
        }
      } catch {
        // ignore keepalive
      }
    }
    return () => es.close()
  }, [refreshLibrary])

  // 全窗口拖拽遮罩
  useEffect(() => {
    const clearDrag = () => {
      dragCounterRef.current = 0
      setIsDraggingFile(false)
    }
    const onEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault()
        dragCounterRef.current += 1
        setIsDraggingFile(true)
      }
    }
    const onOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) e.preventDefault()
    }
    const onLeave = (e: DragEvent) => {
      if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) {
        clearDrag()
        return
      }
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1)
      if (dragCounterRef.current === 0) setIsDraggingFile(false)
    }
    window.addEventListener('dragenter', onEnter, true)
    window.addEventListener('dragover', onOver, true)
    window.addEventListener('dragleave', onLeave, true)
    window.addEventListener('drop', clearDrag, true)
    window.addEventListener('dragend', clearDrag, true)
    window.addEventListener('pointermove', (e) => {
      if (e.buttons === 0 && dragCounterRef.current > 0) clearDrag()
    })
    return () => {
      window.removeEventListener('dragenter', onEnter, true)
      window.removeEventListener('dragover', onOver, true)
      window.removeEventListener('dragleave', onLeave, true)
      window.removeEventListener('drop', clearDrag, true)
      window.removeEventListener('dragend', clearDrag, true)
    }
  }, [])

  // 当前项目与素材队列（单选文件夹过滤）
  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0] || null,
    [projects, activeProjectId]
  )

  const activeQueue = useMemo(() => {
    if (!activeProject) return []
    return clips.filter(
      (c) =>
        c.project_ids.includes(activeProject.id) &&
        (!activeRootId || c.root_id === activeRootId)
    )
  }, [clips, activeProject, activeRootId])

  const currentClip = useMemo(() => {
    if (!currentClipId) return activeQueue[0] || null
    return activeQueue.find((c) => c.id === currentClipId) || activeQueue[0] || null
  }, [activeQueue, currentClipId])

  const currentQueueIndex = useMemo(
    () => (currentClip ? activeQueue.findIndex((c) => c.id === currentClip.id) : -1),
    [activeQueue, currentClip]
  )

  const activeFolderName = useMemo(() => {
    if (!activeRootId) return '全部素材'
    const r = watchRoots.find((x) => x.id === activeRootId)
    return r ? r.path.split('/').pop() || r.path : '全部素材'
  }, [activeRootId, watchRoots])

  const groupMap = useMemo(() => new Map(tagGroups.map((g) => [g.id, g])), [tagGroups])
  const projectSteps = activeProject?.tag_steps || []

  // 自动保存 patch（防抖 350ms，带版本号保护：后端旧响应绝不覆盖用户正在输入的最新内容）
  const flushSaveClip = useCallback(async (clipId: string) => {
    const t = saveTimersRef.current.get(clipId)
    if (t !== undefined) {
      window.clearTimeout(t)
      saveTimersRef.current.delete(clipId)
    }
    const patch = pendingPatchesRef.current.get(clipId)
    if (!patch) return
    pendingPatchesRef.current.delete(clipId)
    const sentSeq = editSeqRef.current.get(clipId) || 0
    setSaveStatus('saving')
    try {
      const res = await api.patchClip(clipId, {
        ...patch,
        project_id: activePidRef.current || undefined,
      })
      const latestSeq = editSeqRef.current.get(clipId) || 0
      setClips((prev) =>
        prev.map((c) => {
          if (c.id !== res.clip.id) return c
          if (latestSeq === sentSeq) {
            // 请求期间无新编辑，安全同步整条后端记录
            return res.clip
          }
          // 请求飞行期间用户继续编辑了内容，仅同步后端派生状态，绝不回滚本地输入
          return {
            ...c,
            status: res.clip.status,
            tagged_by_project: res.clip.tagged_by_project,
          }
        })
      )
      setProjects(res.projects)
      if (latestSeq === sentSeq) {
        setSaveStatus('saved')
      }
    } catch {
      setSaveStatus('idle')
    }
  }, [])

  const schedulePatchClip = useCallback(
    (clipId: string, patch: Record<string, unknown>, immediate = false) => {
      editSeqRef.current.set(clipId, (editSeqRef.current.get(clipId) || 0) + 1)
      setClips((prev) => prev.map((c) => (c.id === clipId ? { ...c, ...patch } : c)))
      const prevMerged = pendingPatchesRef.current.get(clipId) || {}
      pendingPatchesRef.current.set(clipId, { ...prevMerged, ...patch })
      const t = saveTimersRef.current.get(clipId)
      if (t !== undefined) window.clearTimeout(t)
      if (immediate) {
        void flushSaveClip(clipId)
      } else {
        setSaveStatus('saving')
        saveTimersRef.current.set(
          clipId,
          window.setTimeout(() => void flushSaveClip(clipId), 350)
        )
      }
    },
    [flushSaveClip]
  )

  // 切入素材时：自动释放残留输入焦点 + 半途续标上下文还原（自动停在最后已确认步）+ 载入字幕
  useEffect(() => {
    const activeEl = document.activeElement as HTMLElement | null
    if (
      activeEl &&
      (activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.tagName === 'SELECT')
    ) {
      activeEl.blur()
    }
    setPendingIn(null)
    setLoopHighlightId(null)
    setPlaybackRate(settings.playback.default_rate ?? 1.0)
    setCurrentTime(0)
    setDuration(currentClip?.meta?.duration || 0)
    setFlowCompleted(false)
    setSaveStatus('idle')

    if (!currentClip || !activeProject) {
      setTranscript(null)
      setActiveStepIndex(0)
      return
    }

    // 还原半途续标上下文
    let resumeIdx = 0
    const isTagged = Boolean(currentClip.tagged_by_project?.[activeProject.id])
    if (!isTagged && projectSteps.length > 0) {
      let lastConfirmed = -1
      for (let i = 0; i < projectSteps.length; i++) {
        const gid = projectSteps[i].group_id
        if (
          (currentClip.group_tags?.[gid] || []).length > 0 ||
          (currentClip.skipped_groups || []).includes(gid)
        ) {
          lastConfirmed = i
        }
      }
      if (lastConfirmed >= 0) {
        resumeIdx = lastConfirmed
      }
    }
    setActiveStepIndex(resumeIdx)

    if (!currentClip.missing) void api.prioritizeClip(currentClip.id).catch(() => {})
    void api.getTranscript(currentClip.id).then(setTranscript).catch(() => setTranscript(null))
  }, [currentClip?.id, activeProject?.id])

  // 持久化 last_clip_id & last_project_id
  const hydratedRef = useRef(false)
  useEffect(() => {
    if (!currentClip?.id || !activeProjectId) return
    if (!hydratedRef.current) {
      hydratedRef.current = true
      return
    }
    const id = window.setTimeout(() => {
      setSettings((prev) => {
        if (prev.workflow.last_clip_id === currentClip.id && prev.workflow.last_project_id === activeProjectId) {
          return prev
        }
        const next: AppSettings = {
          ...prev,
          workflow: {
            ...prev.workflow,
            last_clip_id: currentClip.id,
            last_project_id: activeProjectId,
          },
        }
        void api.putSettings(next).catch(() => {})
        return next
      })
    }, 300)
    return () => window.clearTimeout(id)
  }, [currentClip?.id, activeProjectId])

  // 计算当前步的「逐步骤延迟继承待确认预览」：
  // 只有停在第 k 步、该步 inherit == true、当前素材在此步既未选也未跳过时，才在 UI 展示最近一条非废片在第 k 步的值
  const previewTagsForStep = useMemo<string[] | null>(() => {
    if (!currentClip || currentClip.tier === 'trash' || !projectSteps.length) return null
    const safeIdx = Math.max(0, Math.min(activeStepIndex, projectSteps.length - 1))
    const step = projectSteps[safeIdx]
    if (!step || !step.inherit) return null
    const gid = step.group_id
    if ((currentClip.group_tags?.[gid] || []).length > 0) return null
    if ((currentClip.skipped_groups || []).includes(gid)) return null
    // 往前找最近一条非废片且该组有值的素材
    for (let i = currentQueueIndex - 1; i >= 0; i--) {
      const c = activeQueue[i]
      if (c.tier === 'trash') continue
      const vals = c.group_tags?.[gid] || []
      if (vals.length > 0) return [...vals]
    }
    return null
  }, [currentClip, projectSteps, activeStepIndex, activeQueue, currentQueueIndex])

  // 智能跳转下一条未打标（pending）素材
  const goNextPendingClip = useCallback(() => {
    if (!activeProject || activeQueue.length === 0) return
    if (currentClip) void flushSaveClip(currentClip.id)

    const isPending = (c: ClipItem) =>
      c.tier !== 'trash' && !c.tagged_by_project?.[activeProject.id]

    for (let i = currentQueueIndex + 1; i < activeQueue.length; i++) {
      if (isPending(activeQueue[i])) {
        setCurrentClipId(activeQueue[i].id)
        return
      }
    }
    for (let i = 0; i < currentQueueIndex; i++) {
      if (isPending(activeQueue[i])) {
        setCurrentClipId(activeQueue[i].id)
        return
      }
    }
    showHud('本组已全部打标完成', 'emerald')
  }, [activeProject, activeQueue, currentClip, currentQueueIndex, flushSaveClip, showHud])

  const goPrevClip = useCallback(() => {
    if (currentClip) void flushSaveClip(currentClip.id)
    if (currentQueueIndex > 0) setCurrentClipId(activeQueue[currentQueueIndex - 1].id)
  }, [currentClip, currentQueueIndex, activeQueue, flushSaveClip])

  // 切换项目或单选文件夹时自动续标定位（下一条未打标，全标完则第 1 条）
  const jumpIntoScope = useCallback(
    (pid: string, rid: string) => {
      setActiveProjectId(pid)
      setActiveRootId(rid)
      setActivePage('tagger')
      setViewMode('focus')
      const scope = clips.filter(
        (c) => c.project_ids.includes(pid) && (!rid || c.root_id === rid)
      )
      const firstPending = scope.find(
        (c) => c.tier !== 'trash' && !c.tagged_by_project?.[pid]
      )
      setCurrentClipId(firstPending?.id || scope[0]?.id || null)
    },
    [clips]
  )

  // 播放与高光控制
  const togglePlay = useCallback(() => {
    const v = videoRef.current
    if (!v || !currentClip || currentClip.missing) return
    if (v.paused) void v.play().catch(() => {})
    else v.pause()
  }, [currentClip])

  const seekTo = useCallback(
    (time: number) => {
      const v = videoRef.current
      if (!v) return
      const maxD = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : duration
      const clamped = Math.max(0, Math.min(maxD || time, time))
      v.currentTime = clamped
      setCurrentTime(clamped)
    },
    [duration]
  )

  const addHighlightRange = useCallback(
    (start: number, end: number, note = '', label = '+高光') => {
      if (!currentClip) return
      const maxD = Math.max(duration || currentClip.meta.duration || 0, end)
      let a = Math.max(0, start)
      let b = Math.min(maxD > 0 ? maxD : end, end)
      if (b < a) [a, b] = [b, a]
      const newItem: HighlightItem = {
        id: `h_${Date.now().toString(36).slice(-5)}`,
        start: Number(a.toFixed(3)),
        end: Number(b.toFixed(3)),
        note,
      }
      schedulePatchClip(currentClip.id, {
        highlights: [...currentClip.highlights, newItem].sort((x, y) => x.start - y.start),
      })
      showHud(`${label} ${(b - a).toFixed(1)}s`, 'amber')

      // 打高光自动入焦备注并暂停
      if (settings.highlights?.auto_focus_note_and_pause ?? true) {
        const v = videoRef.current
        if (v && !v.paused) v.pause()
        window.setTimeout(() => setFocusHighlightNoteId(newItem.id), 40)
      }
    },
    [currentClip, duration, schedulePatchClip, showHud, settings.highlights?.auto_focus_note_and_pause]
  )

  // 流程推进：按 Enter 确认当前步（若存在延迟继承预览则正式落盘）并推进下一步
  const handleFlowNextStep = useCallback(() => {
    if (!currentClip || !projectSteps.length) return
    const safeIdx = Math.max(0, Math.min(activeStepIndex, projectSteps.length - 1))
    const gid = projectSteps[safeIdx].group_id
    const curSaved = currentClip.group_tags?.[gid] || []

    if (curSaved.length === 0 && previewTagsForStep && previewTagsForStep.length > 0) {
      const nextGt = { ...(currentClip.group_tags || {}), [gid]: [...previewTagsForStep] }
      const nextSk = (currentClip.skipped_groups || []).filter((x) => x !== gid)
      schedulePatchClip(currentClip.id, { group_tags: nextGt, skipped_groups: nextSk }, true)
    }

    if (safeIdx < projectSteps.length - 1) {
      setActiveStepIndex(safeIdx + 1)
    } else if (flowCompleted) {
      // 已完成所有步骤时，再次点击按钮或按 Enter / 小键盘 + 直接跳到下一条
      goNextPendingClip()
    } else {
      setFlowCompleted(true)
      showHud('✓ 已完成所有步骤，可写备注（再点或 Enter 下一条）', 'emerald')
      window.setTimeout(() => noteTextareaRef.current?.focus(), 30)
    }
  }, [currentClip, projectSteps, activeStepIndex, previewTagsForStep, schedulePatchClip, showHud, flowCompleted, goNextPendingClip])

  // 流程回退：按 ← 回到上一步（不清空已确认标签，便于快速修正）
  const handleFlowPrevStep = useCallback(() => {
    if (!currentClip || !projectSteps.length) return
    const safeIdx = Math.max(0, Math.min(activeStepIndex, projectSteps.length - 1))
    if (safeIdx > 0) {
      setActiveStepIndex(safeIdx - 1)
    } else {
      showHud('已在第 1 步', 'neutral')
    }
  }, [currentClip, projectSteps, activeStepIndex, showHud])

  const handleFlowSkipStep = useCallback(() => {
    if (!currentClip || !projectSteps.length) return
    const safeIdx = Math.max(0, Math.min(activeStepIndex, projectSteps.length - 1))
    const gid = projectSteps[safeIdx].group_id
    const nextGt = { ...(currentClip.group_tags || {}) }
    delete nextGt[gid]
    const nextSk = Array.from(new Set([...(currentClip.skipped_groups || []), gid]))
    schedulePatchClip(currentClip.id, { group_tags: nextGt, skipped_groups: nextSk }, true)
    if (safeIdx < projectSteps.length - 1) {
      setActiveStepIndex(safeIdx + 1)
    } else {
      setFlowCompleted(true)
      window.setTimeout(() => noteTextareaRef.current?.focus(), 30)
    }
  }, [currentClip, projectSteps, activeStepIndex, schedulePatchClip])

  const handleSelectGroupTag = useCallback(
    (group: TagGroup, tagName: string) => {
      if (!currentClip) return
      const gid = group.id
      const curVals =
        (currentClip.group_tags?.[gid] || []).length > 0
          ? currentClip.group_tags[gid]
          : previewTagsForStep || []
      let nextVals: string[]
      if (group.selection_mode === 'single') {
        nextVals = curVals.includes(tagName) ? [] : [tagName]
      } else {
        nextVals = curVals.includes(tagName)
          ? curVals.filter((t) => t !== tagName)
          : [...curVals, tagName]
      }
      const nextGt = { ...(currentClip.group_tags || {}) }
      if (nextVals.length > 0) nextGt[gid] = nextVals
      else delete nextGt[gid]
      const nextSk = (currentClip.skipped_groups || []).filter((x) => x !== gid)
      schedulePatchClip(currentClip.id, { group_tags: nextGt, skipped_groups: nextSk })
    },
    [currentClip, previewTagsForStep, schedulePatchClip]
  )

  const handleSetTier = useCallback(
    (tier: ClipTier) => {
      if (!currentClip) return
      schedulePatchClip(currentClip.id, { tier }, true)
      if (tier === 'hero') showHud('已标超级好 ⭐', 'amber')
      else if (tier === 'trash') {
        showHud('已标废片 🗑️', 'red')
        if (settings.workflow.auto_next_on_trash_in_pending) goNextPendingClip()
      } else showHud('已恢复常规', 'neutral')
    },
    [currentClip, schedulePatchClip, showHud, settings.workflow.auto_next_on_trash_in_pending, goNextPendingClip]
  )

  // 同构双轨复制
  const handleCopyLocalPrompt = useCallback(
    async (pid?: string): Promise<boolean> => {
      const targetPid = pid || activeProjectId
      if (!targetPid) return false
      try {
        const res = await api.getAgentPrompt(targetPid)
        await navigator.clipboard.writeText(res.prompt)
        showHud('已复制本地 Agent 指令', 'emerald')
        return true
      } catch {
        showHud('复制失败', 'red')
        return false
      }
    },
    [activeProjectId, showHud]
  )

  const handleCopyIndexFiles = useCallback(
    async (pid?: string): Promise<boolean> => {
      const targetPid = pid || activeProjectId
      if (!targetPid) return false
      try {
        const res = await api.copyAgentFiles(targetPid)
        showHud(res.message, res.ok ? 'emerald' : 'red')
        return res.ok
      } catch {
        showHud('复制索引文件失败', 'red')
        return false
      }
    },
    [activeProjectId, showHud]
  )

  const handleStartImport = useCallback(async (projectId: string, mode: 'folder' | 'files') => {
    const paths =
      mode === 'folder'
        ? (() => api.nativeSelectFolder().then((p) => (p ? [p] : [])))()
        : api.nativeSelectFiles()
    const picked = await paths
    if (picked.length > 0) {
      setImportPending({ paths: picked, projectId })
    }
  }, [])

  // 优雅拖拽调整宽度/高度通用 helper
  const makeColumnResizer = (
    setter: (v: number) => void,
    storageKey: string,
    startVal: number,
    min: number,
    max: number,
    invert: boolean
  ) => {
    return (e: React.PointerEvent) => {
      e.preventDefault()
      const startX = e.clientX
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
      let latest = startVal
      const onMove = (ev: PointerEvent) => {
        const dx = invert ? startX - ev.clientX : ev.clientX - startX
        latest = Math.max(min, Math.min(max, Math.round(startVal + dx)))
        setter(latest)
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        localStorage.setItem(storageKey, String(latest))
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    }
  }

  const startResizeFilmstrip = (e: React.PointerEvent) => {
    e.preventDefault()
    const startY = e.clientY
    const startH = filmstripHeight
    document.body.style.cursor = 'row-resize'
    document.body.style.userSelect = 'none'
    let latest = startH
    const onMove = (ev: PointerEvent) => {
      latest = Math.max(66, Math.min(220, Math.round(startH + (startY - ev.clientY))))
      setFilmstripHeight(latest)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      localStorage.setItem('mt_filmstrip_h', String(latest))
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  // 注册全局快捷键
  useHotkeys(
    settings,
    settingsOpen || Boolean(importPending) || activePage !== 'tagger',
    viewMode,
    {
      onPlayPause: togglePlay,
      onSeekStep: (d) => {
        if (videoRef.current) seekTo(videoRef.current.currentTime + d)
      },
      onFastForwardStart: (rate) => {
        if (!videoRef.current) return
        videoRef.current.playbackRate = rate
        setPlaybackRate(rate)
        if (videoRef.current.paused) void videoRef.current.play().catch(() => {})
        showHud(`${rate.toFixed(1)}x ▶▶`, 'amber', true)
      },
      onFastForwardEnd: () => {
        const def = settings.playback.default_rate ?? 1.0
        if (videoRef.current) videoRef.current.playbackRate = def
        setPlaybackRate(def)
        clearHud()
      },
      onHighlightQuickO: () => {
        if (!currentClip || currentClip.missing) return
        const t = videoRef.current?.currentTime ?? currentTime
        addHighlightRange(
          t - settings.highlights.quick_o_before_sec,
          t + settings.highlights.quick_o_after_sec,
          '',
          '+一键高光'
        )
      },
      onHighlightIn: () => {
        if (!currentClip) return
        const t = videoRef.current?.currentTime ?? currentTime
        setPendingIn(Math.max(0, t - settings.highlights.in_compensation_sec))
        showHud(`起点已标（回溯 -${settings.highlights.in_compensation_sec}s）`, 'amber')
      },
      onHighlightPrecise: () => {
        if (!currentClip) return
        const t = videoRef.current?.currentTime ?? currentTime
        if (pendingIn !== null) {
          addHighlightRange(pendingIn, t, '', '+高光闭合')
          setPendingIn(null)
        } else {
          setPendingIn(t)
          showHud('精准起点已标，再按 P 闭合', 'amber')
        }
      },
      onHighlightEditNote: () => {
        if (!currentClip?.highlights.length) return
        if (videoRef.current && !videoRef.current.paused) videoRef.current.pause()
        setFocusHighlightNoteId(currentClip.highlights[currentClip.highlights.length - 1].id)
      },
      onCancelPendingHighlight: () => {
        if (pendingIn !== null) {
          setPendingIn(null)
          return true
        }
        return false
      },
      onTierHero: () =>
        currentClip && handleSetTier(currentClip.tier === 'hero' ? 'normal' : 'hero'),
      onTierTrash: () =>
        currentClip && handleSetTier(currentClip.tier === 'trash' ? 'normal' : 'trash'),
      onNextClip: goNextPendingClip,
      onPrevClip: goPrevClip,
      onSaveAndNext: goNextPendingClip,
      onUndo: () => {},
      onToggleLibraryGrid: () => setViewMode((m) => (m === 'focus' ? 'grid' : 'focus')),
      onToggleTranscriptPanel: () => setShowTranscript((s) => !s),
      onToggleFilmstrip: () => {},
      onFocusNote: () => noteTextareaRef.current?.focus(),
      onFocusTagInput: () => tagInputRef.current?.focus(),
      onFlowNextStep: handleFlowNextStep,
      onFlowPrevStep: handleFlowPrevStep,
      onFlowSkipStep: handleFlowSkipStep,
      onFlowDigitSelect: (slotIdx) => {
        if (!projectSteps.length) return
        const safeIdx = Math.max(0, Math.min(activeStepIndex, projectSteps.length - 1))
        const g = groupMap.get(projectSteps[safeIdx].group_id)
        if (!g || slotIdx >= Math.min(10, g.items.length)) return
        handleSelectGroupTag(g, g.items[slotIdx].name)
      },
      onOpenSettings: () => setSettingsOpen((o) => !o),
      onOpenCheatsheet: () => setCheatsheetOpen((o) => !o),
      onCloseModals: () => {
        if (cheatsheetOpen) {
          setCheatsheetOpen(false)
          return true
        }
        if (settingsOpen) {
          setSettingsOpen(false)
          return true
        }
        return false
      },
    }
  )

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[var(--bg-app)] ui-text relative">
      {/* 左侧 Codex 统一索引与资源管理器 */}
      {!sidebarCollapsed && (
        <>
          <Sidebar
            width={sidebarWidth}
            activePage={activePage}
            projects={projects}
            activeProjectId={activeProjectId}
            activeRootId={activeRootId}
            clips={clips}
            watchRoots={watchRoots}
            trashSummary={trashSummary}
            health={health}
            onCollapse={() => setSidebarCollapsed(true)}
            onSelectPage={setActivePage}
            onSelectProjectAll={(pid) => jumpIntoScope(pid, '')}
            onSelectProjectFolder={(pid, rid) => jumpIntoScope(pid, rid)}
            onOpenProjectConfig={(pid) => {
              setActiveProjectId(pid)
              setActivePage('project_config')
            }}
            onReorderProject={async (pid, prevId, nextId) => {
              const res = await api.reorderProject(pid, prevId, nextId)
              setProjects(res.projects)
            }}
            onStartImport={handleStartImport}
            onRevealFolder={(path) => void api.revealPath(path)}
            onMoveFolderToProject={async (srcPid, dstPid, rootId) => {
              const ids = clips
                .filter((c) => c.project_ids.includes(srcPid) && c.root_id === rootId)
                .map((c) => c.id)
              if (ids.length) {
                await api.assignClipsProject(ids, dstPid, 'move', srcPid)
                await refreshLibrary()
                showHud(`已移动 ${ids.length} 条素材至目标项目`, 'emerald')
              }
            }}
            onReferenceFolderToProject={async (srcPid, dstPid, rootId) => {
              const ids = clips
                .filter((c) => c.project_ids.includes(srcPid) && c.root_id === rootId)
                .map((c) => c.id)
              if (ids.length) {
                await api.assignClipsProject(ids, dstPid, 'reference', srcPid)
                await refreshLibrary()
                showHud(`已引用 ${ids.length} 条素材（零复制）`, 'emerald')
              }
            }}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenCheatsheet={() => setCheatsheetOpen(true)}
          />
          <ResizeHandle
            orientation="vertical"
            onDragStart={makeColumnResizer(setSidebarWidth, 'mt_sidebar_w', sidebarWidth, 200, 380, false)}
            onDoubleClick={() => {
              setSidebarWidth(256)
              localStorage.setItem('mt_sidebar_w', '256')
            }}
            title="拖动调整左侧栏宽度（双击复位）"
          />
        </>
      )}

      {/* 右侧全功能主工作区 */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        {activePage === 'tagger' && (
          <>
            <TopBar
              sidebarCollapsed={sidebarCollapsed}
              onExpandSidebar={() => setSidebarCollapsed(false)}
              viewMode={viewMode}
              onChangeView={setViewMode}
              activeProject={activeProject}
              activeFolderName={activeFolderName}
              currentClip={currentClip}
              queueIndex={Math.max(0, currentQueueIndex)}
              queueTotal={activeQueue.length}
              showTranscript={showTranscript}
              onToggleTranscript={() => setShowTranscript((s) => !s)}
              onRevealClip={() => currentClip && void api.revealClip(currentClip.id)}
              onCopyLocalPrompt={() => handleCopyLocalPrompt()}
              onCopyIndexFiles={() => handleCopyIndexFiles()}
              onOpenRoots={() => setActivePage('roots')}
            />

            {!libraryReady ? (
              <div className="flex-1 min-h-0 flex items-center justify-center ui-panel text-xs ui-text-muted">
                正在加载素材库…
              </div>
            ) : viewMode === 'focus' ? (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="flex-1 min-h-0 flex overflow-hidden">
                  <VideoStage
                    clip={currentClip}
                    keybindings={settings.keybindings}
                    videoRef={videoRef}
                    currentTime={currentTime}
                    duration={duration}
                    isPlaying={isPlaying}
                    autoplayOnSwitch={settings.workflow.autoplay_on_switch ?? true}
                    defaultRate={settings.playback.default_rate ?? 1.0}
                    playbackRate={playbackRate}
                    pendingIn={pendingIn}
                    hud={hud}
                    loopHighlightId={loopHighlightId}
                    focusHighlightNoteId={focusHighlightNoteId}
                    onClearFocusHighlightNote={() => setFocusHighlightNoteId(null)}
                    onTogglePlay={togglePlay}
                    onToggleAutoplay={() =>
                      void saveSettingsPatch({
                        ...settings,
                        workflow: {
                          ...settings.workflow,
                          autoplay_on_switch: !(settings.workflow.autoplay_on_switch ?? true),
                        },
                      })
                    }
                    onChangeDefaultRate={(rate) => {
                      if (videoRef.current) videoRef.current.playbackRate = rate
                      setPlaybackRate(rate)
                      void saveSettingsPatch({
                        ...settings,
                        playback: { ...settings.playback, default_rate: rate },
                      })
                    }}
                    onHighlightQuickO={() => {
                      if (!currentClip || currentClip.missing) return
                      const t = videoRef.current?.currentTime ?? currentTime
                      addHighlightRange(
                        t - settings.highlights.quick_o_before_sec,
                        t + settings.highlights.quick_o_after_sec,
                        '',
                        '+一键高光'
                      )
                    }}
                    onHighlightIn={() => {
                      if (!currentClip) return
                      const t = videoRef.current?.currentTime ?? currentTime
                      setPendingIn(Math.max(0, t - settings.highlights.in_compensation_sec))
                    }}
                    onHighlightPrecise={() => {
                      if (!currentClip) return
                      const t = videoRef.current?.currentTime ?? currentTime
                      if (pendingIn !== null) {
                        addHighlightRange(pendingIn, t, '', '+高光闭合')
                        setPendingIn(null)
                      } else {
                        setPendingIn(t)
                      }
                    }}
                    onHighlightEditNote={() => {
                      if (!currentClip?.highlights.length) return
                      if (videoRef.current && !videoRef.current.paused) videoRef.current.pause()
                      setFocusHighlightNoteId(
                        currentClip.highlights[currentClip.highlights.length - 1].id
                      )
                    }}
                    onSeek={seekTo}
                    onUpdateHighlights={(hls) =>
                      currentClip && schedulePatchClip(currentClip.id, { highlights: hls })
                    }
                    onToggleLoopHighlight={(hl) => {
                      if (loopHighlightId === hl.id) setLoopHighlightId(null)
                      else {
                        setLoopHighlightId(hl.id)
                        seekTo(hl.start)
                        void videoRef.current?.play().catch(() => {})
                      }
                    }}
                    onCancelPendingIn={() => setPendingIn(null)}
                    onFinishHighlightNoteAndResume={() => {
                      if (videoRef.current?.paused) void videoRef.current.play().catch(() => {})
                    }}
                    onAddFolder={() => void handleStartImport(activeProjectId, 'folder')}
                    onOpenManage={() => setActivePage('roots')}
                    onTimeUpdate={(t) => {
                      setCurrentTime(t)
                      if (loopHighlightId && currentClip && videoRef.current) {
                        const hl = currentClip.highlights.find((h) => h.id === loopHighlightId)
                        if (hl && t >= hl.end) videoRef.current.currentTime = hl.start
                      }
                    }}
                    onDurationChange={(d) => {
                      setDuration(d)
                      const v = videoRef.current
                      if (!v) return
                      v.playbackRate = settings.playback.default_rate ?? 1.0
                      if (pendingSeekTime !== null) {
                        v.currentTime = Math.max(0, Math.min(d || pendingSeekTime, pendingSeekTime))
                        setPendingSeekTime(null)
                        void v.play().catch(() => {})
                        return
                      }
                      if (settings.workflow.autoplay_on_switch ?? true) {
                        void v.play().catch(() => {})
                      }
                    }}
                    onPlayStateChange={setIsPlaying}
                  />

                  {showTranscript && (
                    <>
                      <ResizeHandle
                        orientation="vertical"
                        onDragStart={makeColumnResizer(
                          setTranscriptWidth,
                          'mt_transcript_w',
                          transcriptWidth,
                          210,
                          520,
                          true
                        )}
                        onDoubleClick={() => {
                          setTranscriptWidth(296)
                          localStorage.setItem('mt_transcript_w', '296')
                        }}
                      />
                      <TranscriptPanel
                        clip={currentClip}
                        transcript={transcript}
                        currentTime={currentTime}
                        width={transcriptWidth}
                        onSeek={seekTo}
                        onCreateHighlightFromSegments={(start, end, note) =>
                          addHighlightRange(start, end, note, '+台词高光')
                        }
                        onRetranscribe={async (cid) => {
                          await api.retranscribeClip(cid)
                          showHud('已插队重新转写', 'amber')
                        }}
                        onCollapse={() => setShowTranscript(false)}
                      />
                    </>
                  )}

                  <ResizeHandle
                    orientation="vertical"
                    onDragStart={makeColumnResizer(
                      setTaggingWidth,
                      'mt_tagging_w_v3',
                      taggingWidth,
                      330,
                      560,
                      true
                    )}
                    onDoubleClick={() => {
                      setTaggingWidth(376)
                      localStorage.setItem('mt_tagging_w_v3', '376')
                    }}
                  />

                  <TaggingPanel
                    clip={currentClip}
                    project={activeProject}
                    allGroups={tagGroups}
                    settings={settings}
                    width={taggingWidth}
                    activeStepIndex={activeStepIndex}
                    previewTagsForStep={previewTagsForStep}
                    flowCompleted={flowCompleted}
                    tagInputRef={tagInputRef}
                    noteTextareaRef={noteTextareaRef}
                    saveStatus={saveStatus}
                    onChangeStepIndex={setActiveStepIndex}
                    onFlowNextStep={handleFlowNextStep}
                    onFlowSkipStep={handleFlowSkipStep}
                    onClearAllGroupTags={() =>
                      currentClip &&
                      schedulePatchClip(currentClip.id, { group_tags: {}, skipped_groups: [] }, true)
                    }
                    onSetTier={handleSetTier}
                    onSelectGroupTag={handleSelectGroupTag}
                    onAddFreeTag={(ft) => {
                      if (!currentClip || currentClip.free_tags.includes(ft)) return
                      schedulePatchClip(currentClip.id, {
                        free_tags: [...currentClip.free_tags, ft],
                      })
                    }}
                    onRemoveFreeTag={(ft) => {
                      if (!currentClip) return
                      schedulePatchClip(currentClip.id, {
                        free_tags: currentClip.free_tags.filter((x) => x !== ft),
                      })
                    }}
                    onRemoveGroupTag={(gid, tagName) => {
                      if (!currentClip) return
                      const nextGt = { ...(currentClip.group_tags || {}) }
                      const rem = (nextGt[gid] || []).filter((x) => x !== tagName)
                      if (rem.length) nextGt[gid] = rem
                      else delete nextGt[gid]
                      schedulePatchClip(currentClip.id, { group_tags: nextGt })
                    }}
                    onAddItemToGroup={async (gid, name, desc) => {
                      const res = await api.addGroupItem(gid, name, desc || '')
                      setTagGroups(res.groups)
                    }}
                    onToggleGroupSelectionMode={async (gid) => {
                      const g = groupMap.get(gid)
                      if (!g) return
                      const res = await api.patchTagGroup(gid, {
                        selection_mode: g.selection_mode === 'single' ? 'multi' : 'single',
                      })
                      setTagGroups(res.groups)
                    }}
                    onRenameGroup={async (gid, newName) => {
                      const res = await api.patchTagGroup(gid, { name: newName })
                      setTagGroups(res.groups)
                    }}
                    onReorderProjectSteps={async (nextSteps: ProjectTagStep[]) => {
                      if (!activeProject) return
                      const res = await api.patchProject(activeProject.id, { tag_steps: nextSteps })
                      setProjects(res.projects)
                    }}
                    onOpenTagLibrary={() => setActivePage('tag_library')}
                    onChangeNote={(note) =>
                      currentClip && schedulePatchClip(currentClip.id, { note })
                    }
                    onNoteEnterNextClip={goNextPendingClip}
                  />
                </div>

                {showFilmstrip && (
                  <>
                    <ResizeHandle
                      orientation="horizontal"
                      onDragStart={startResizeFilmstrip}
                      onDoubleClick={() => {
                        setFilmstripHeight(88)
                        localStorage.setItem('mt_filmstrip_h', '88')
                      }}
                    />
                    <Filmstrip
                      clips={activeQueue}
                      activeProjectId={activeProjectId}
                      projects={projects}
                      currentClipId={currentClip?.id || null}
                      height={filmstripHeight}
                      onSelectClip={(id) => {
                        if (currentClip && currentClip.id !== id) void flushSaveClip(currentClip.id)
                        setCurrentClipId(id)
                      }}
                      onRevealClip={(id) => void api.revealClip(id)}
                      onReferenceClip={async (cid, targetPid) => {
                        await api.assignClipsProject([cid], targetPid, 'reference')
                        await refreshLibrary()
                        showHud('已零复制引用到目标项目', 'emerald')
                      }}
                      onTrashClip={async (cid, mode) => {
                        const res = await api.moveToTrash([cid], mode, activeProjectId)
                        if (res.blocked.length > 0) {
                          window.alert(
                            `无法移入待删原片：${res.blocked
                              .map((b) => `${b.file_name}（仍被项目 ${b.other_projects.join('、')} 引用）`)
                              .join('\n')}`
                          )
                        } else {
                          showHud(
                            mode === 'physical_7d' ? '已移入 7 天待删原片' : '已取消链接（未删原片）',
                            'neutral'
                          )
                        }
                        await refreshLibrary()
                      }}
                    />
                  </>
                )}
              </div>
            ) : (
              <VaultPage
                clips={clips}
                projects={projects}
                activeProjectId={activeProjectId}
                scopeProjectOnly={true}
                onOpenClip={(cid, pid, seek) => {
                  if (pid) setActiveProjectId(pid)
                  setCurrentClipId(cid)
                  if (seek !== undefined) setPendingSeekTime(seek)
                  setViewMode('focus')
                }}
                onReferenceClip={async (cid, targetPid) => {
                  await api.assignClipsProject([cid], targetPid, 'reference')
                  await refreshLibrary()
                  showHud('已引用到项目', 'emerald')
                }}
                onRevealClip={(cid) => void api.revealClip(cid)}
              />
            )}
          </>
        )}

        {activePage === 'new_project' && (
          <ProjectConfigPage
            mode="create"
            project={null}
            allGroups={tagGroups}
            presets={tagPresets}
            clips={clips}
            onCreateProject={async (name, brief, steps) => {
              const res = await api.createProject(name, brief, steps)
              setProjects(res.projects)
              setActiveProjectId(res.project.id)
              setActiveRootId('')
              setActivePage('tagger')
              showHud(`已创建项目「${res.project.name}」`, 'emerald')
            }}
            onUpdateProject={async () => {}}
            onDeleteProject={async () => {}}
            onSavePreset={async (nm, steps) => {
              const res = await api.saveTagPreset(nm, steps)
              setTagPresets(res.presets)
            }}
            onCreateGroup={async (nm) => {
              const res = await api.createTagGroup({ name: nm })
              setTagGroups(res.groups)
              return res.group
            }}
            onUpdateGroup={async (gid, patch) => {
              const res = await api.patchTagGroup(gid, patch)
              setTagGroups(res.groups)
            }}
            onStartImportFolder={() => {}}
            onTrashAllProjectWaste={() => {}}
          />
        )}

        {activePage === 'project_config' && activeProject && (
          <ProjectConfigPage
            mode="edit"
            project={activeProject}
            allGroups={tagGroups}
            presets={tagPresets}
            clips={clips}
            onCreateProject={async () => {}}
            onUpdateProject={async (pid, patch) => {
              const res = await api.patchProject(pid, patch)
              setProjects(res.projects)
            }}
            onDeleteProject={async (pid) => {
              await api.deleteProject(pid)
              await refreshLibrary()
              setActivePage('tagger')
            }}
            onSavePreset={async (nm, steps) => {
              const res = await api.saveTagPreset(nm, steps)
              setTagPresets(res.presets)
              showHud(`已存为预设「${nm}」`, 'emerald')
            }}
            onCreateGroup={async (nm) => {
              const res = await api.createTagGroup({ name: nm })
              setTagGroups(res.groups)
              return res.group
            }}
            onUpdateGroup={async (gid, patch) => {
              const res = await api.patchTagGroup(gid, patch)
              setTagGroups(res.groups)
            }}
            onStartImportFolder={(pid) => void handleStartImport(pid, 'folder')}
            onTrashAllProjectWaste={async (pid) => {
              const wasteIds = clips
                .filter((c) => c.project_ids.includes(pid) && c.tier === 'trash')
                .map((c) => c.id)
              if (!wasteIds.length) return
              const res = await api.moveToTrash(wasteIds, 'physical_7d', pid)
              if (res.blocked.length > 0) {
                window.alert(
                  `以下素材被其他项目引用，已拦截防止连坐删除：\n${res.blocked
                    .map((b) => `- ${b.file_name}（仍用于 ${b.other_projects.join('、')}）`)
                    .join('\n')}`
                )
              }
              await refreshLibrary()
              showHud(`已移入 ${res.moved.length} 条废片至待删原片`, 'emerald')
            }}
          />
        )}

        {activePage === 'vault' && (
          <VaultPage
            clips={clips}
            projects={projects}
            activeProjectId={activeProjectId}
            onOpenClip={(cid, pid, seek) => {
              if (pid) setActiveProjectId(pid)
              setActiveRootId('')
              setCurrentClipId(cid)
              if (seek !== undefined) setPendingSeekTime(seek)
              setActivePage('tagger')
              setViewMode('focus')
            }}
            onReferenceClip={async (cid, targetPid) => {
              await api.assignClipsProject([cid], targetPid, 'reference')
              await refreshLibrary()
              showHud('已零复制引用到目标项目', 'emerald')
            }}
            onRevealClip={(cid) => void api.revealClip(cid)}
          />
        )}

        {activePage === 'agent_hub' && (
          <AgentHubPage
            projects={projects}
            onCopyLocalPrompt={handleCopyLocalPrompt}
            onCopyIndexFiles={handleCopyIndexFiles}
          />
        )}

        {activePage === 'tag_library' && (
          <TagLibraryPage
            groups={tagGroups}
            presets={tagPresets}
            onCreateGroup={async (nm) => {
              const res = await api.createTagGroup({ name: nm })
              setTagGroups(res.groups)
              return res.group
            }}
            onUpdateGroup={async (gid, patch) => {
              const res = await api.patchTagGroup(gid, patch)
              setTagGroups(res.groups)
            }}
            onDeleteGroup={async (gid) => {
              const res = await api.deleteTagGroup(gid)
              setTagGroups(res.groups)
              setTagPresets(res.presets)
            }}
            onDeletePreset={async (prid) => {
              const res = await api.deleteTagPreset(prid)
              setTagPresets(res.presets)
            }}
          />
        )}

        {activePage === 'asr_queue' && (
          <ASRQueuePage
            clips={clips}
            projects={projects}
            onOpenClip={(cid) => {
              setCurrentClipId(cid)
              setActivePage('tagger')
              setViewMode('focus')
            }}
          />
        )}

        {activePage === 'roots' && (
          <RootsPage
            watchRoots={watchRoots}
            clips={clips}
            dataDir={dataDir}
            onRefreshLibrary={refreshLibrary}
            onNotify={(msg, tone) => showHud(msg, tone || 'neutral')}
          />
        )}

        {activePage === 'trash' && (
          <TrashPage
            onRefreshLibrary={refreshLibrary}
            onNotify={(msg, tone) => showHud(msg, tone || 'neutral')}
          />
        )}
      </div>

      {/* 全窗口拖放遮罩 */}
      {isDraggingFile && (
        <div className="pointer-events-none fixed inset-0 z-[80] bg-black/55 backdrop-blur-xs flex items-center justify-center p-8">
          <div className="w-full max-w-lg rounded-2xl border-2 border-dashed border-indigo-400 bg-indigo-500/12 py-14 px-8 flex flex-col items-center text-center gap-3">
            <FolderDown className="w-12 h-12 text-indigo-400" />
            <div className="text-base font-semibold text-white">松开即可选择目标项目并导入</div>
            <div className="text-xs text-zinc-200/80">
              自动跳过 .lrf / .srt / .thm / .xml，绝不复制原视频
            </div>
          </div>
        </div>
      )}

      {/* 同构导入确认弹窗 */}
      {importPending && (
        <ImportModal
          paths={importPending.paths}
          projects={projects}
          defaultProjectId={importPending.projectId}
          onConfirm={async (paths, targetPid) => {
            const res = await api.importMedia(paths, targetPid, true)
            setImportPending(null)
            await refreshLibrary(targetPid)
            showHud(
              `已导入 ${res.added_count} 条，复用 ${res.linked_existing} 条（跳过 ${res.ignored_non_video} 个非视频）`,
              'emerald'
            )
          }}
          onCancel={() => setImportPending(null)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onSave={saveSettingsPatch}
          onResetAll={async () => {
            setSettings(await api.resetSettings())
            showHud('已恢复默认设置', 'emerald')
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {cheatsheetOpen && (
        <CheatsheetModal
          settings={settings}
          onOpenSettings={() => setSettingsOpen(true)}
          onClose={() => setCheatsheetOpen(false)}
        />
      )}
    </div>
  )
}
