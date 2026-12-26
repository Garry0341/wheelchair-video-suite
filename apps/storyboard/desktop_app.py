"""Storyboard 分镜台 · pywebview 原生桌面套壳 + 系统托盘常驻后端

架构铁律：
- 与 backend/ 业务代码彻底解耦，服务器端部署无需安装任何 GUI 依赖。
- 主线程运行 webview.start(gui='edgechromium')，守护线程 1 运行 uvicorn，线程 2 运行 pystray 托盘。
- 点窗口右上角 X 默认隐藏到托盘，后端 127.0.0.1:29471 保持常驻；托盘「退出全部服务」彻底清理。
"""
from __future__ import annotations

import os
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

from PIL import Image, ImageDraw
import pystray
import uvicorn
import webview

IS_FROZEN = getattr(sys, "frozen", False)
BUNDLE_DIR = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
# 数据目录永远放在 exe（或源码）同级目录，绝不放进 PyInstaller 临时解压目录
APP_DIR = Path(sys.executable).resolve().parent if IS_FROZEN else Path(__file__).resolve().parent

ROOT_DIR = APP_DIR
BACKEND_DIR = BUNDLE_DIR / "backend"
ASSETS_DIR = APP_DIR / "assets" if not IS_FROZEN else BUNDLE_DIR / "assets"
ICO_PATH = ASSETS_DIR / "storyboard.ico"

HOST = os.getenv("BACKEND_HOST", "127.0.0.1")
PORT = int(os.getenv("BACKEND_PORT", "29471"))
BASE_URL = f"http://{HOST}:{PORT}"

# 锁定纯文本数据库目录，确保永不丢数据
os.environ.setdefault("WORKSPACE_DIR", str((APP_DIR / "workspace").resolve()))
os.environ.setdefault("FRONTEND_DIST_DIR", str((BUNDLE_DIR / "frontend" / "dist").resolve()))


def build_app_icon(size: int = 256) -> Image.Image:
    """用 Pillow 生成 Gemini 白蓝科技感极简分镜图标。"""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    pad = int(size * 0.06)
    r = int(size * 0.22)
    # 柔和纯白底 + 极细浅蓝边框
    draw.rounded_rectangle(
        [pad, pad, size - pad, size - pad],
        radius=r,
        fill=(255, 255, 255, 255),
        outline=(211, 227, 253, 255),
        width=max(2, size // 32),
    )

    # 左侧时间轴竖线
    lx = int(size * 0.24)
    draw.rounded_rectangle(
        [lx, int(size * 0.22), lx + max(4, size // 28), int(size * 0.78)],
        radius=4,
        fill=(26, 115, 232, 255),
    )

    # 右侧三条错落分镜卡片条
    bars = [
        (0.36, 0.24, 0.78, 0.36, (26, 115, 232, 255)),
        (0.36, 0.44, 0.70, 0.56, (138, 180, 248, 255)),
        (0.36, 0.64, 0.76, 0.76, (217, 119, 6, 230)),
    ]
    for x1, y1, x2, y2, color in bars:
        draw.rounded_rectangle(
            [int(size * x1), int(size * y1), int(size * x2), int(size * y2)],
            radius=max(4, size // 22),
            fill=color,
        )
    return img


def ensure_ico_file() -> Path:
    if IS_FROZEN and ICO_PATH.exists():
        return ICO_PATH
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    img = build_app_icon(256)
    img.save(ICO_PATH, format="ICO", sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    return ICO_PATH


def is_backend_alive(timeout: float = 0.6) -> bool:
    try:
        with urllib.request.urlopen(f"{BASE_URL}/api/health", timeout=timeout) as resp:
            return resp.status == 200
    except Exception:
        return False


def wake_existing_instance() -> bool:
    try:
        req = urllib.request.Request(f"{BASE_URL}/api/desktop/show", method="POST", data=b"")
        with urllib.request.urlopen(req, timeout=1.5) as resp:
            return resp.status == 200
    except Exception:
        return False


class DesktopBridgeAPI:
    """暴露给前端 window.pywebview.api 的原生能力。"""

    def __init__(self, get_window):
        self._get_window = get_window

    def pick_audio_file(self) -> str | None:
        win = self._get_window()
        if win is None:
            return None
        dialog_type = getattr(getattr(webview, "FileDialog", None), "OPEN", None)
        if dialog_type is None:
            dialog_type = getattr(webview, "OPEN_DIALOG", 10)
        result = win.create_file_dialog(
            dialog_type,
            allow_multiple=False,
            file_types=("音频文件 (*.mp3;*.wav;*.m4a;*.ogg;*.flac)", "所有文件 (*.*)"),
        )
        if result and len(result) > 0:
            return str(result[0])
        return None

    def open_external(self, url: str) -> bool:
        if url.startswith(("http://", "https://")):
            webbrowser.open(url)
            return True
        return False


def setup_silent_logging() -> None:
    """pythonw.exe 或单文件无控制台模式下重定向 stdout/stderr，防止 uvicorn 日志格式化崩溃。"""
    if sys.stdout is None or sys.stderr is None:
        log_path = APP_DIR / "desktop_app.log"
        log_file = open(log_path, "a", encoding="utf-8", buffering=1)
        if sys.stdout is None:
            sys.stdout = log_file
        if sys.stderr is None:
            sys.stderr = log_file


def main() -> None:
    setup_silent_logging()
    ensure_ico_file()

    # 1. 单实例防重开：若 29471 已在线，唤醒已有窗口后当前进程静默退出
    if is_backend_alive():
        wake_existing_instance()
        return

    # 2. 导入后端 FastAPI（与 GUI 逻辑保持彻底解耦）
    if str(BACKEND_DIR) not in sys.path:
        sys.path.insert(0, str(BACKEND_DIR))
    from app.main import app as fastapi_app, register_desktop_show_hook

    # 3. 后台守护线程 1：启动 uvicorn 托管 FastAPI
    uv_config = uvicorn.Config(
        fastapi_app,
        host=HOST,
        port=PORT,
        log_level="warning",
        log_config=None,
        access_log=False,
    )
    uv_server = uvicorn.Server(uv_config)
    uv_server.install_signal_handlers = lambda: None  # 禁止子线程注册信号处理器

    server_thread = threading.Thread(target=uv_server.run, name="uvicorn-server", daemon=True)
    server_thread.start()

    # 等待后端端口就绪（最多 10 秒）
    for _ in range(100):
        if is_backend_alive(timeout=0.3):
            break
        time.sleep(0.1)

    state = {"window": None, "icon": None, "quitting": False}

    def show_window(_icon=None, _item=None) -> None:
        win = state["window"]
        if win is None:
            return
        try:
            win.show()
            try:
                win.restore()
            except Exception:
                pass
            win.on_top = True
            win.on_top = False
        except Exception:
            pass

    def open_in_browser(_icon=None, _item=None) -> None:
        webbrowser.open(BASE_URL)

    def quit_all(_icon=None, _item=None) -> None:
        if state["quitting"]:
            return
        state["quitting"] = True
        register_desktop_show_hook(None)

        win = state["window"]
        if win is not None:
            try:
                win.destroy()
            except Exception:
                pass

        uv_server.should_exit = True
        icon = state["icon"]
        if icon is not None:
            try:
                icon.stop()
            except Exception:
                pass

    # 注册 /api/desktop/show 唤醒回调
    register_desktop_show_hook(show_window)

    # 4. 后台线程 2：挂载右下角系统托盘
    tray_image = build_app_icon(64)
    tray_menu = pystray.Menu(
        pystray.MenuItem("显示分镜台", show_window, default=True),
        pystray.MenuItem("在浏览器打开", open_in_browser),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("退出全部服务", quit_all),
    )
    tray_icon = pystray.Icon("storyboard_v2", tray_image, "Storyboard 分镜台 (29471)", tray_menu)
    state["icon"] = tray_icon
    tray_icon.run_detached()

    # 5. 创建原生 Edge WebView2 窗口并在主线程运行
    js_api = DesktopBridgeAPI(lambda: state["window"])
    window = webview.create_window(
        title="Storyboard 分镜台",
        url=BASE_URL,
        width=1440,
        height=900,
        min_size=(1024, 680),
        js_api=js_api,
        background_color="#F8FAFD",
    )
    state["window"] = window

    def on_closing():
        if state["quitting"]:
            return True
        # 点右上角 × 默认隐藏到托盘，保持 29471 后端常驻
        try:
            window.hide()
        except Exception:
            pass
        return False

    window.events.closing += on_closing

    try:
        webview.start(gui="edgechromium", debug=False)
    finally:
        if not state["quitting"]:
            quit_all()
        server_thread.join(timeout=3.0)


if __name__ == "__main__":
    main()
