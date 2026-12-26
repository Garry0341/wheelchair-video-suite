"""MediaTagger 无黑框单进程桌面端启动器。

特性：
1. 适配 pythonw.exe 无控制台模式：stdout/stderr 为 None 时自动重定向至项目根目录 launcher.log；
2. 后台守护线程启动 FastAPI / Uvicorn（log_config=None），优先读取 PORT 环境变量，默认 18765（被占用自动回退空闲端口）；
3. 严格等待 server.started 为 True（检测线程存活与超时）后再创建 Edge WebView2 桌面窗口；
4. 外部 HTTP/HTTPS 链接通过系统默认浏览器打开，不在 WebView 窗口内跳转；
5. 叉窗后优雅退出服务、停止后台线程、清理本进程衍生的 FFmpeg/转写子进程，关闭日志并 os._exit(0)。
"""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import threading
import time
import traceback
import webbrowser
from pathlib import Path
from typing import TextIO

PROJECT_ROOT = Path(__file__).resolve().parent
LOG_PATH = PROJECT_ROOT / "launcher.log"
DEFAULT_PORT = 18765


def _setup_logging() -> tuple[TextIO | None, bool]:
    """确保无控制台（pythonw.exe）环境下日志可靠落盘到 launcher.log。"""
    need_redirect = sys.stdout is None or sys.stderr is None
    try:
        log_fh = open(LOG_PATH, "a", encoding="utf-8", buffering=1)
    except Exception:
        return None, False

    if sys.stdout is None:
        sys.stdout = log_fh  # type: ignore[assignment]
    if sys.stderr is None:
        sys.stderr = log_fh  # type: ignore[assignment]
    return log_fh, need_redirect


def _log(msg: str, log_fh: TextIO | None = None) -> None:
    ts = time.strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{ts}] {msg}\n"
    if log_fh is not None:
        try:
            log_fh.write(line)
            log_fh.flush()
            return
        except Exception:
            pass
    if sys.stdout is not None:
        try:
            sys.stdout.write(line)
            sys.stdout.flush()
        except Exception:
            pass


def _resolve_port(preferred: int, log_fh: TextIO | None) -> int:
    """尝试绑定首选端口，被占用时自动回退到系统随机空闲端口。"""
    if preferred > 0:
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                s.bind(("127.0.0.1", preferred))
                return int(s.getsockname()[1])
        except OSError:
            _log(f"首选端口 {preferred} 已被占用，自动切换至随机空闲端口", log_fh)
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _get_requested_port() -> int:
    env_port = os.environ.get("PORT", "").strip()
    if env_port:
        try:
            val = int(env_port)
            if 0 < val < 65536:
                return val
        except ValueError:
            pass
    return DEFAULT_PORT


def _kill_child_processes(log_fh: TextIO | None) -> None:
    """仅清理当前 launcher 进程创建的子进程（如残留 FFmpeg/FFprobe），绝不误杀其他应用。"""
    if sys.platform != "win32":
        return
    my_pid = os.getpid()
    try:
        ps_cmd = (
            f"Get-CimInstance Win32_Process -Filter \"ParentProcessId={my_pid}\" "
            "| Select-Object -ExpandProperty ProcessId"
        )
        creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        res = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_cmd],
            capture_output=True,
            text=True,
            timeout=3,
            creationflags=creation_flags,
        )
        pids = [line.strip() for line in res.stdout.splitlines() if line.strip().isdigit()]
        for pid in pids:
            if int(pid) == my_pid:
                continue
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", pid],
                capture_output=True,
                timeout=3,
                creationflags=creation_flags,
            )
            _log(f"已清理子进程 PID={pid}", log_fh)
    except Exception as exc:
        _log(f"清理子进程时出现非致命异常: {exc}", log_fh)


def _install_external_link_guard(window, port: int) -> None:
    """在 WebView 内拦截外部 http/https 链接，统一交给系统默认浏览器打开。"""
    local_origin = f"http://127.0.0.1:{port}"
    js = f"""
    (function () {{
      if (window.__mtExternalLinkGuardInstalled) return;
      window.__mtExternalLinkGuardInstalled = true;
      const localOrigin = {local_origin!r};
      function isExternalUrl(raw) {{
        if (!raw) return false;
        try {{
          const u = new URL(raw, window.location.href);
          return (u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== localOrigin && u.origin !== window.location.origin;
        }} catch (_) {{
          return false;
        }}
      }}
      document.addEventListener('click', function (e) {{
        const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (!a) return;
        const href = a.getAttribute('href');
        if (isExternalUrl(href)) {{
          e.preventDefault();
          e.stopPropagation();
          if (window.pywebview && window.pywebview.api && window.pywebview.api.open_external) {{
            window.pywebview.api.open_external(new URL(href, window.location.href).href);
          }}
        }}
      }}, true);
      const origOpen = window.open;
      window.open = function (url, target, features) {{
        if (typeof url === 'string' && isExternalUrl(url)) {{
          if (window.pywebview && window.pywebview.api && window.pywebview.api.open_external) {{
            window.pywebview.api.open_external(new URL(url, window.location.href).href);
            return null;
          }}
        }}
        return origOpen ? origOpen.call(window, url, target, features) : null;
      }};
    }})();
    """
    try:
        window.evaluate_js(js)
    except Exception:
        pass


def main() -> None:
    os.chdir(PROJECT_ROOT)
    log_fh, _ = _setup_logging()
    _log("=" * 56, log_fh)
    _log(f"MediaTagger 桌面端启动 (PID={os.getpid()})", log_fh)

    server = None
    server_thread: threading.Thread | None = None
    runtime = None

    try:
        # 尽早注册 CUDA/cuDNN DLL 搜索路径，确保 RTX 5070 满血启用
        from backend.config import register_cuda_dll_dirs

        register_cuda_dll_dirs()

        import uvicorn
        import webview
        from main import NativeBridge, _bind_native_drop
        from backend.server import AppRuntime, create_app

        # 优先为 argostranslate 启用 CUDA
        try:
            import ctranslate2

            if ctranslate2.get_cuda_device_count() > 0:
                os.environ.setdefault("ARGOS_DEVICE_TYPE", "cuda")
        except Exception:
            pass

        class LauncherBridge(NativeBridge):
            """在原有 NativeBridge 基础上补充外链跳转系统默认浏览器能力。"""

            def open_external(self, url: str) -> bool:
                try:
                    if isinstance(url, str) and url.startswith(("http://", "https://")):
                        webbrowser.open(url)
                        return True
                except Exception as exc:
                    _log(f"打开外部链接失败 ({url}): {exc}", log_fh)
                return False

        port = _resolve_port(_get_requested_port(), log_fh)
        _log(f"本地服务端口: {port}", log_fh)

        runtime = AppRuntime()
        app = create_app(runtime)

        config = uvicorn.Config(
            app,
            host="127.0.0.1",
            port=port,
            log_config=None,  # 禁用 TTY 默认日志格式化，避免 pythonw.exe 下报错
            log_level="warning",
            access_log=False,
        )
        server = uvicorn.Server(config)
        # 后台线程中运行 Uvicorn，禁止其劫持主线程信号处理
        server.install_signal_handlers = lambda: None  # type: ignore[method-assign]

        server_thread = threading.Thread(
            target=server.run,
            daemon=True,
            name="mediatagger-api-server",
        )
        server_thread.start()

        # 严格等待 server.started 为 True，同时检测线程是否异常退出
        deadline = time.monotonic() + 20.0
        while not server.started:
            if not server_thread.is_alive():
                raise RuntimeError("本地 FastAPI 服务线程在启动阶段意外退出")
            if time.monotonic() >= deadline:
                raise TimeoutError("本地 FastAPI 服务启动超时（20s）")
            time.sleep(0.05)

        target_url = f"http://127.0.0.1:{port}"
        _log(f"本地服务就绪: {target_url}", log_fh)

        bridge = LauncherBridge(runtime)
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

        def _on_loaded() -> None:
            _bind_native_drop(window, runtime)
            _install_external_link_guard(window, port)

        window.events.loaded += _on_loaded

        _log("打开 WebView2 桌面窗口", log_fh)
        webview.start(debug=False)
        _log("桌面窗口已关闭，开始优雅退出", log_fh)

    except Exception:
        _log("启动或运行期间发生未捕获异常:\n" + traceback.format_exc(), log_fh)
        raise
    finally:
        if server is not None:
            server.should_exit = True
        if runtime is not None:
            try:
                runtime.stop_background()
            except Exception as exc:
                _log(f"停止后台任务异常: {exc}", log_fh)
        if server_thread is not None and server_thread.is_alive():
            server_thread.join(timeout=3.0)
        _kill_child_processes(log_fh)
        _log("MediaTagger 已完成清理并退出", log_fh)
        if log_fh is not None:
            try:
                log_fh.close()
            except Exception:
                pass
        os._exit(0)


if __name__ == "__main__":
    main()
