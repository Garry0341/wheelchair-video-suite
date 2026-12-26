"""MediaTagger 单入口独立桌面应用启动器。

核心红线：
1. 独立桌面窗口运行（pywebview / Edge WebView2），严禁调用外部浏览器；
2. 同进程守护线程启动 FastAPI (127.0.0.1 随机空闲端口)；
3. 原生系统文件/文件夹选择弹窗 + 原生拖拽本地绝对路径获取；
4. 窗口关闭即优雅退出全部后台服务、目录监听与 GPU 推理线程。
"""

from __future__ import annotations

import argparse
import os
import socket
import sys
import threading
import time
import urllib.request
from pathlib import Path

# 尽早注册 CUDA/cuDNN DLL 搜索路径，确保 RTX 5070 满血启用
from backend.config import register_cuda_dll_dirs, set_data_dir

register_cuda_dll_dirs()

import uvicorn
import webview
from webview.dom import DOMEventHandler

from backend.server import AppRuntime, create_app


DEFAULT_PORT = 18765


def _find_free_port(preferred: int = 0) -> int:
    if preferred > 0:
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                s.bind(("127.0.0.1", preferred))
                return int(s.getsockname()[1])
        except OSError:
            print(
                f"[Desktop] 首选端口 {preferred} 已被占用，自动切换至随机空闲端口",
                file=sys.stderr,
            )
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_for_server(port: int, timeout: float = 15.0) -> bool:
    url = f"http://127.0.0.1:{port}/api/health"
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=0.5) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.08)
    return False


class NativeBridge:
    """暴露给前端 window.pywebview.api 的原生桌面能力。"""

    def __init__(self, runtime: AppRuntime) -> None:
        self._runtime = runtime
        self._window: webview.Window | None = None

    def attach_window(self, window: webview.Window) -> None:
        self._window = window

    def _folder_dialog_type(self):
        return getattr(webview, "FileDialog", webview).FOLDER if hasattr(webview, "FileDialog") else webview.FOLDER_DIALOG

    def _open_dialog_type(self):
        return getattr(webview, "FileDialog", webview).OPEN if hasattr(webview, "FileDialog") else webview.OPEN_DIALOG

    def select_folder(self) -> str | None:
        if self._window is None:
            return None
        res = self._window.create_file_dialog(self._folder_dialog_type())
        if res and len(res) > 0:
            return str(res[0])
        return None

    def pick_directory(self, title: str | None = None) -> str | None:
        return self.select_folder()

    def select_files(self) -> list[str]:
        if self._window is None:
            return []
        file_types = (
            "视频文件 (*.mp4;*.mov;*.mkv;*.m4v;*.avi;*.webm;*.mts;*.ts;*.m2ts)",
            "所有文件 (*.*)",
        )
        res = self._window.create_file_dialog(
            self._open_dialog_type(),
            allow_multiple=True,
            file_types=file_types,
        )
        if not res:
            return []
        return [str(p) for p in res]


def _bind_native_drop(window: webview.Window, runtime: AppRuntime) -> None:
    """绑定 pywebview 原生 DOM drop 事件，直接读取系统拖拽文件/文件夹的真实磁盘路径。"""

    def _on_dragover(_e):
        pass

    def _on_drop(e):
        files = (e.get("dataTransfer") or {}).get("files") or []
        paths: list[str] = []
        for item in files:
            full_path = item.get("pywebviewFullPath")
            if full_path:
                paths.append(str(full_path))
        if paths:
            # 统一走前端同构导入确认弹窗（列出路径、选择目标项目、可取消）
            from backend.events import event_bus

            event_bus.publish("native_drop", {"paths": paths})

    try:
        doc = window.dom.document
        doc.events.dragover += DOMEventHandler(_on_dragover, prevent_default=True)
        doc.events.drop += DOMEventHandler(
            _on_drop, prevent_default=True, stop_propagation=False
        )
    except Exception as exc:
        print(f"[Desktop] 绑定原生拖拽事件失败: {exc}")


def main() -> None:
    parser = argparse.ArgumentParser(description="MediaTagger 极简本地视频打标与 AI 粗剪素材底座")
    parser.add_argument(
        "--data-dir",
        type=str,
        default="",
        help="自定义明文数据库与缓存所在工作区目录（默认当前程序目录）",
    )
    parser.add_argument(
        "--dev-url",
        type=str,
        default="",
        help="开发调试期可选加载 Vite URL（正式运行留空自动加载预编译静态产物）",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=DEFAULT_PORT,
        help=f"本地服务端口（默认 {DEFAULT_PORT}，被占用时自动回退随机空闲端口）",
    )
    parser.add_argument(
        "--debug",
        action="store_true",
        help="开启 WebView 开发者工具调试",
    )
    args = parser.parse_args()

    if args.data_dir:
        set_data_dir(Path(args.data_dir))

    # 尝试为 argostranslate 优先启用 CUDA
    try:
        import ctranslate2

        if ctranslate2.get_cuda_device_count() > 0:
            os.environ.setdefault("ARGOS_DEVICE_TYPE", "cuda")
    except Exception:
        pass

    port = _find_free_port(args.port)
    runtime = AppRuntime()
    app = create_app(runtime)

    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=port,
        log_level="warning",
        access_log=False,
    )
    server = uvicorn.Server(config)
    # 后台线程中运行 Uvicorn，禁止其劫持主线程信号处理
    server.install_signal_handlers = lambda: None  # type: ignore[method-assign]

    server_thread = threading.Thread(
        target=server.run, daemon=True, name="local-api-server"
    )
    server_thread.start()

    if not _wait_for_server(port):
        print("[Desktop] 本地服务启动超时", file=sys.stderr)
        sys.exit(1)

    target_url = args.dev_url.strip() or f"http://127.0.0.1:{port}"
    bridge = NativeBridge(runtime)

    window = webview.create_window(
        title="MediaTagger · 本地视频打标与 AI 粗剪底座",
        url=target_url,
        js_api=bridge,
        width=1440,
        height=900,
        min_size=(1100, 700),
        background_color="#f4f6f9",
    )
    bridge.attach_window(window)
    window.events.loaded += lambda: _bind_native_drop(window, runtime)

    try:
        webview.start(debug=args.debug)
    finally:
        # 窗口关闭后自动优雅退出全部后台服务、监听线程与推理 Worker
        server.should_exit = True
        runtime.stop_background()
        server_thread.join(timeout=3.0)


if __name__ == "__main__":
    main()
