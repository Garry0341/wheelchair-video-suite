# 一键启动开发环境：同时拉起后端 (29471) 与前端 Vite 开发服 (29472)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

$BackendPort = if ($env:BACKEND_PORT) { $env:BACKEND_PORT } else { "29471" }
$FrontendPort = if ($env:FRONTEND_PORT) { $env:FRONTEND_PORT } else { "29472" }

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host " Vertical Timeline Storyboard v2.0 (DEV)" -ForegroundColor Cyan
Write-Host " 后端 FastAPI: http://127.0.0.1:$BackendPort" -ForegroundColor Green
Write-Host " 前端 Vite   : http://127.0.0.1:$FrontendPort" -ForegroundColor Green
Write-Host "==========================================" -ForegroundColor Cyan

$BackendPython = Join-Path $Root "backend\.venv\Scripts\python.exe"
$BackendJob = Start-Process -FilePath $BackendPython `
  -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", $BackendPort `
  -WorkingDirectory (Join-Path $Root "backend") `
  -PassThru

try {
  Set-Location (Join-Path $Root "frontend")
  npm run dev
} finally {
  if ($BackendJob -and !$BackendJob.HasExited) {
    Write-Host "`n正在停止后端进程..." -ForegroundColor Yellow
    Stop-Process -Id $BackendJob.Id -Force -ErrorAction SilentlyContinue
  }
}
