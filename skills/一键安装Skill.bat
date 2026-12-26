@echo off
chcp 65001 >nul
echo ========================================================
echo   AI 视频剪辑工作流 Skill 便携包 - 一键安装工具
echo ========================================================
echo.

set "SRC_DIR=%~dp0personal-vlog-edit"
if not exist "%SRC_DIR%\SKILL.md" (
    echo [错误] 未找到 personal-vlog-edit 文件夹，请先将压缩包完整解压后再双击运行！
    pause
    exit /b 1
)

set "INSTALLED=0"

:: 1. Antigravity / Gemini 全局技能目录
if exist "%USERPROFILE%\.gemini" (
    echo [1/4] 检测到 Gemini / Antigravity 环境，正在安装...
    if not exist "%USERPROFILE%\.gemini\config\skills" mkdir "%USERPROFILE%\.gemini\config\skills"
    xcopy /E /I /Y /Q "%SRC_DIR%" "%USERPROFILE%\.gemini\config\skills\personal-vlog-edit" >nul
    echo       已安装至: %USERPROFILE%\.gemini\config\skills\personal-vlog-edit
    set "INSTALLED=1"
)

:: 2. Claude Code 全局技能目录
if exist "%USERPROFILE%\.claude" (
    echo [2/4] 检测到 Claude Code 环境，正在安装...
    if not exist "%USERPROFILE%\.claude\skills" mkdir "%USERPROFILE%\.claude\skills"
    xcopy /E /I /Y /Q "%SRC_DIR%" "%USERPROFILE%\.claude\skills\personal-vlog-edit" >nul
    echo       已安装至: %USERPROFILE%\.claude\skills\personal-vlog-edit
    set "INSTALLED=1"
)

:: 3. Codex 全局技能目录
if exist "%USERPROFILE%\.codex" (
    echo [3/4] 检测到 Codex 环境，正在安装...
    if not exist "%USERPROFILE%\.codex\skills" mkdir "%USERPROFILE%\.codex\skills"
    xcopy /E /I /Y /Q "%SRC_DIR%" "%USERPROFILE%\.codex\skills\personal-vlog-edit" >nul
    echo       已安装至: %USERPROFILE%\.codex\skills\personal-vlog-edit
    set "INSTALLED=1"
)

:: 4. 兜底通用目录（若以上均未检测到，装入 .agents\skills 与 .gemini\config\skills）
if "%INSTALLED%"=="0" (
    echo [提示] 未检测到常见 AI 配置目录，正在写入通用默认技能目录...
    mkdir "%USERPROFILE%\.gemini\config\skills" 2>nul
    xcopy /E /I /Y /Q "%SRC_DIR%" "%USERPROFILE%\.gemini\config\skills\personal-vlog-edit" >nul
    mkdir "%USERPROFILE%\.agents\skills" 2>nul
    xcopy /E /I /Y /Q "%SRC_DIR%" "%USERPROFILE%\.agents\skills\personal-vlog-edit" >nul
    echo       已安装至: %USERPROFILE%\.gemini\config\skills\personal-vlog-edit
)

echo.
echo ========================================================
echo   安装成功！请重启你的 AI 助手，然后阅读《小白零门槛使用指南.md》即可开工！
echo ========================================================
echo.
pause
