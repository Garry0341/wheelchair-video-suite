# 在 Windows 桌面创建无黑框快捷方式：Storyboard 分镜台.lnk
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Desktop = [Environment]::GetFolderPath("Desktop")

$VbsPath = Join-Path $Root "start_silent.vbs"
$IcoPath = Join-Path $Root "assets\storyboard.ico"
$VenvPython = Join-Path $Root "backend\.venv\Scripts\python.exe"

# 确保 .ico 图标已生成
if (!(Test-Path $IcoPath)) {
  & $VenvPython -c "import sys; sys.path.insert(0, r'$Root'); import desktop_app; desktop_app.ensure_ico_file()"
}

# 清理旧版 .bat 桌面启动器（若存在）
$OldBat = Join-Path $Desktop "启动竖向时间轴分镜编辑器.bat"
if (Test-Path $OldBat) {
  Remove-Item $OldBat -Force
}

$ShortcutPath = Join-Path $Desktop "Storyboard 分镜台.lnk"
$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut($ShortcutPath)
$Shortcut.TargetPath = "$env:SystemRoot\System32\wscript.exe"
$Shortcut.Arguments = "`"$VbsPath`""
$Shortcut.WorkingDirectory = $Root
$Shortcut.IconLocation = $IcoPath
$Shortcut.Description = "竖向文本时间轴分镜编辑器 v2.0（原生窗口 + 系统托盘常驻）"
$Shortcut.Save()

Write-Host "已创建桌面快捷方式：$ShortcutPath" -ForegroundColor Green
