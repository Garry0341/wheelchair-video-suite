export function formatTime(sec: number, showDecimal = true): string {
  if (!Number.isFinite(sec) || sec < 0) return showDecimal ? '00:00.0' : '00:00'
  const total = Math.max(0, sec)
  const hrs = Math.floor(total / 3600)
  const mins = Math.floor((total % 3600) / 60)
  const secs = Math.floor(total % 60)
  const tenths = Math.floor((total - Math.floor(total)) * 10)
  const mm = String(mins).padStart(2, '0')
  const ss = String(secs).padStart(2, '0')
  const base = hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`
  return showDecimal ? `${base}.${tenths}` : base
}

export function parseTimeInput(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null
  if (/^\d+(\.\d+)?$/.test(s)) {
    return parseFloat(s)
  }
  const parts = s.split(':').map((p) => p.trim())
  if (parts.length === 2) {
    const m = Number(parts[0])
    const sec = Number(parts[1])
    if (Number.isFinite(m) && Number.isFinite(sec)) {
      return Math.max(0, m * 60 + sec)
    }
  } else if (parts.length === 3) {
    const h = Number(parts[0])
    const m = Number(parts[1])
    const sec = Number(parts[2])
    if (Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(sec)) {
      return Math.max(0, h * 3600 + m * 60 + sec)
    }
  }
  return null
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let val = bytes
  let idx = 0
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024
    idx++
  }
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`
}

export function formatResolution(w: number, h: number): string {
  if (!w || !h) return ''
  if (w >= 3800) return '4K'
  if (w >= 2500) return '2.7K'
  if (w >= 1900) return '1080p'
  if (w >= 1200) return '720p'
  return `${w}×${h}`
}

export function formatFps(fps: number): string {
  if (!fps || fps <= 0) return ''
  return `${Number.isInteger(fps) ? fps : fps.toFixed(fps % 1 < 0.05 ? 0 : 1)}fps`
}
