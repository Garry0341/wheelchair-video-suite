"""一键在 Windows 桌面创建 MediaTagger 无黑框启动快捷方式。"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent
PYTHONW = PROJECT_ROOT / ".venv" / "Scripts" / "pythonw.exe"
LAUNCHER = PROJECT_ROOT / "launcher.py"


def main() -> None:
    if not PYTHONW.is_file():
        print(f"错误：未找到虚拟环境无控制台解释器：{PYTHONW}", file=sys.stderr)
        sys.exit(1)
    if not LAUNCHER.is_file():
        print(f"错误：未找到桌面启动器：{LAUNCHER}", file=sys.stderr)
        sys.exit(1)

    ps_script = f"""
$ErrorActionPreference = 'Stop'
$desktop = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktop 'MediaTagger.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = '{str(PYTHONW).replace("'", "''")}'
$shortcut.Arguments = '"{str(LAUNCHER).replace("'", "''")}"'
$shortcut.WorkingDirectory = '{str(PROJECT_ROOT).replace("'", "''")}'
$shortcut.Description = 'MediaTagger · 本地视频打标与 AI 粗剪底座'
$shortcut.Save()
Write-Output $shortcutPath
"""
    res = subprocess.run(
        ["powershell", "-NoProfile", "-Command", ps_script],
        capture_output=True,
        text=True,
        check=False,
    )
    if res.returncode != 0:
        print("创建桌面快捷方式失败：", res.stderr.strip(), file=sys.stderr)
        sys.exit(res.returncode)
    print(f"桌面快捷方式已创建：{res.stdout.strip()}")


if __name__ == "__main__":
    main()
