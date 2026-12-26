# 单端口生产模式启动脚本：由 FastAPI 直接托管 frontend/dist（默认 29471）
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

$HostAddr = if ($env:BACKEND_HOST) { $env:BACKEND_HOST } else { "127.0.0.1" }
$BackendPort = if ($env:BACKEND_PORT) { $env:BACKEND_PORT } else { "29471" }
$env:WORKSPACE_DIR = if ($env:WORKSPACE_DIR) { $env:WORKSPACE_DIR } else { Join-Path $Root "workspace" }
$DistDir = Join-Path $Root "frontend\dist"

$Host.UI.RawUI.WindowTitle = "竖向文本时间轴分镜编辑器 v2.0（关闭本窗口即自动停止服务）"

if (!(Test-Path (Join-Path $DistDir "index.html"))) {
  Write-Host "未检测到 frontend/dist，先自动执行前端构建..." -ForegroundColor Yellow
  Set-Location (Join-Path $Root "frontend")
  npm run build
}

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  竖向文本时间轴分镜编辑器 v2.0" -ForegroundColor Cyan
Write-Host "  访问地址 : http://${HostAddr}:${BackendPort}" -ForegroundColor Green
Write-Host "  数据目录 : $($env:WORKSPACE_DIR)" -ForegroundColor Green
Write-Host "  停止方式 : 直接点右上角 X 关闭本窗口即可安全停止服务" -ForegroundColor Yellow
Write-Host "             （所有修改实时原子落盘，关闭不会丢数据）" -ForegroundColor Yellow
Write-Host "========================================================" -ForegroundColor Cyan
Write-Host ""

# 延迟 2 秒自动打开浏览器（仅在未传 -NoBrowser 时打开）
if ($args -notcontains "-NoBrowser") {
  Start-Process powershell -WindowStyle Hidden -ArgumentList @(
    "-NoProfile", "-Command",
    "Start-Sleep -Seconds 2; Start-Process 'http://${HostAddr}:${BackendPort}'"
  )
}

try {
  Set-Location (Join-Path $Root "backend")
  & ".\.venv\Scripts\python.exe" -m uvicorn app.main:app --host $HostAddr --port $BackendPort
} catch {
  Write-Host "`n[启动失败] $_" -ForegroundColor Red
  Read-Host "按回车键退出"
}
