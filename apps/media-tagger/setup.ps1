param(
    [switch]$NoLaunch
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

Write-Host ""
Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host "   MediaTagger · 本地视频打标与 AI 粗剪底座 一键安装" -ForegroundColor Cyan
Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host "安装目录：$Root" -ForegroundColor Gray
Write-Host ""

function Find-Python {
    # 优先查找本机已有的 Python 3.10~3.13
    $candidates = @("C:\Python312\python.exe", "C:\Python311\python.exe", "C:\Python313\python.exe", "C:\Python310\python.exe")
    foreach ($c in $candidates) {
        if (Test-Path $c) { return $c }
    }
    foreach ($cmd in @("python", "py")) {
        $found = Get-Command $cmd -ErrorAction SilentlyContinue
        if ($found) {
            try {
                if ($cmd -eq "py") {
                    $ver = & py -3 -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')" 2>$null
                    if ($ver -match "^3\.(1[0-9])$") {
                        $exe = & py -3 -c "import sys; print(sys.executable)" 2>$null
                        if ($exe -and (Test-Path $exe)) { return $exe.Trim() }
                    }
                } else {
                    $ver = & python -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')" 2>$null
                    if ($ver -match "^3\.(1[0-9])$") {
                        $exe = & python -c "import sys; print(sys.executable)" 2>$null
                        if ($exe -and (Test-Path $exe)) { return $exe.Trim() }
                    }
                }
            } catch {}
        }
    }
    return $null
}

# 1. 检测并安装 Python 3.12
Write-Host "[1/5] 检查 Python 环境..." -ForegroundColor Yellow
$py = Find-Python
if (-not $py) {
    Write-Host "未检测到 Python 3.10+，尝试使用 Windows winget 自动安装 Python 3.12..." -ForegroundColor Gray
    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if ($winget) {
        winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements
        # 刷新当前会话 PATH
        $env:PATH = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
        $py = Find-Python
    }
}
if (-not $py) {
    Write-Host ""
    Write-Host "未能自动找到或安装 Python 3.10+。" -ForegroundColor Red
    Write-Host "请先前往 https://www.python.org/downloads/ 下载安装 Python 3.12（安装时务必勾选 Add Python to PATH），然后重新双击 setup.bat。" -ForegroundColor Red
    Read-Host "按回车键退出"
    exit 1
}
Write-Host "      已找到 Python：$py" -ForegroundColor Green

# 2. 检测并安装 FFmpeg（抽帧雪碧图 / 代理转码 / 音频解码依赖）
Write-Host "[2/5] 检查 FFmpeg..." -ForegroundColor Yellow
$ffmpeg = Get-Command ffmpeg -ErrorAction SilentlyContinue
if (-not $ffmpeg) {
    Write-Host "未检测到 ffmpeg，尝试使用 winget 自动安装..." -ForegroundColor Gray
    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if ($winget) {
        winget install -e --id Gyan.FFmpeg --accept-package-agreements --accept-source-agreements
        $env:PATH = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
        $ffmpeg = Get-Command ffmpeg -ErrorAction SilentlyContinue
    }
}
if ($ffmpeg) {
    Write-Host "      已找到 FFmpeg：$($ffmpeg.Source)" -ForegroundColor Green
} else {
    Write-Host "      提示：暂未安装 FFmpeg，仍可先打开软件；如需生成缩略图/雪碧图/转写字幕，请稍后安装 FFmpeg。" -ForegroundColor DarkYellow
}

# 3. 创建独立虚拟环境（不删已有数据文件）
Write-Host "[3/5] 准备独立运行环境 (.venv)..." -ForegroundColor Yellow
$venvPy = Join-Path $Root ".venv\Scripts\python.exe"
$venvPyw = Join-Path $Root ".venv\Scripts\pythonw.exe"
if (-not (Test-Path $venvPy)) {
    & $py -m venv (Join-Path $Root ".venv")
    if ($LASTEXITCODE -ne 0) {
        Write-Host "创建虚拟环境失败，请检查 Python 是否完整安装。" -ForegroundColor Red
        Read-Host "按回车键退出"
        exit 1
    }
}

function Install-PipRequirements($reqFile, $extraArgs) {
    $mirror = "https://pypi.tuna.tsinghua.edu.cn/simple"
    Write-Host "      正在安装 $reqFile（优先使用国内镜像源）..." -ForegroundColor Gray
    & $venvPy -m pip install --upgrade pip -i $mirror --quiet 2>$null
    $argsList = @("-m", "pip", "install", "-r", $reqFile, "-i", $mirror)
    if ($extraArgs) { $argsList += $extraArgs }
    & $venvPy @argsList
    if ($LASTEXITCODE -ne 0) {
        Write-Host "      镜像源安装失败，切换官方源重试..." -ForegroundColor DarkYellow
        $fallbackArgs = @("-m", "pip", "install", "-r", $reqFile)
        if ($extraArgs) { $fallbackArgs += $extraArgs }
        & $venvPy @fallbackArgs
    }
}

Install-PipRequirements (Join-Path $Root "requirements.txt") $null

# 4. 可选安装本地 AI 双语字幕依赖
Write-Host "[4/5] 检查本地 AI 双语字幕组件（可选）..." -ForegroundColor Yellow
$hasGpu = $false
try {
    $gpuOut = & nvidia-smi --query-gpu=name --format=csv,noheader 2>$null
    if ($gpuOut) {
        $hasGpu = $true
        Write-Host "      检测到 NVIDIA 显卡：$($gpuOut.Trim())" -ForegroundColor Green
    }
} catch {}

Write-Host ""
if ($hasGpu) {
    Write-Host "  是否顺手安装「本地 GPU 双语字幕」组件？" -ForegroundColor Cyan
    Write-Host "  （首次下载约 1~2 GB，装完后可离线自动生成中英双语字幕；选 N 也不影响看片打标）" -ForegroundColor Gray
    $ans = Read-Host "  输入 Y 安装，输入 N 跳过（默认 Y）"
    if ([string]::IsNullOrWhiteSpace($ans) -or $ans -match "^[Yy]") {
        Install-PipRequirements (Join-Path $Root "requirements-ai.txt") $null
        Write-Host "      正在安装 NVIDIA CUDA 12 加速库..." -ForegroundColor Gray
        & $venvPy -m pip install nvidia-cublas-cu12 nvidia-cudnn-cu12 -i "https://pypi.tuna.tsinghua.edu.cn/simple"
    } else {
        Write-Host "      已跳过 AI 字幕组件，以后需要时随时双击 setup.bat 补装。" -ForegroundColor Gray
    }
} else {
    Write-Host "  未检测到 NVIDIA 独立显卡。" -ForegroundColor Gray
    Write-Host "  是否安装「CPU 版双语字幕」组件？（选 N 可直接秒进软件打标，以后随时可补装）" -ForegroundColor Gray
    $ans = Read-Host "  输入 Y 安装，输入 N 跳过（默认 N）"
    if ($ans -match "^[Yy]") {
        Install-PipRequirements (Join-Path $Root "requirements-ai.txt") $null
    } else {
        Write-Host "      已跳过 AI 字幕组件，core 打标功能已 100% 就绪！" -ForegroundColor Gray
    }
}

# 5. 创建桌面无黑框快捷方式
Write-Host "[5/5] 创建桌面快捷方式..." -ForegroundColor Yellow
& $venvPy (Join-Path $Root "create_shortcut.py")

Write-Host ""
Write-Host "=====================================================" -ForegroundColor Green
Write-Host "   安装完成！桌面已生成「MediaTagger」图标（无黑框启动）" -ForegroundColor Green
Write-Host "=====================================================" -ForegroundColor Green
Write-Host ""

if (-not $NoLaunch) {
    $launchAns = Read-Host "现在直接打开 MediaTagger 吗？(回车打开 / 输入 N 退出)"
    if ([string]::IsNullOrWhiteSpace($launchAns) -or $launchAns -notmatch "^[Nn]") {
        Start-Process -FilePath $venvPyw -ArgumentList "`"$(Join-Path $Root 'launcher.py')`"" -WorkingDirectory $Root
    }
}
