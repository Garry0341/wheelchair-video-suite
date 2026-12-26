"""基于 watchdog 的多根目录增量监听模块。
自动检测新拷入视频并在文件大小稳定后静默入队。
"""

from __future__ import annotations

import threading
import time
from pathlib import Path
from typing import Callable

from watchdog.events import FileSystemEvent, FileSystemEventHandler
from watchdog.observers import Observer

from .config import is_video_file
from .events import event_bus
from .store import MediaStore


class _VideoEventHandler(FileSystemEventHandler):
    def __init__(self, on_candidate: Callable[[Path], None]) -> None:
        super().__init__()
        self._on_candidate = on_candidate

    def on_created(self, event: FileSystemEvent) -> None:
        if not event.is_directory:
            self._handle(event.src_path)

    def on_moved(self, event: FileSystemEvent) -> None:
        if not event.is_directory:
            dest = getattr(event, "dest_path", None)
            if dest:
                self._handle(dest)

    def _handle(self, raw_path: str) -> None:
        p = Path(raw_path)
        if is_video_file(p):
            self._on_candidate(p)


class LibraryWatcher:
    def __init__(
        self,
        store: MediaStore,
        on_clips_added: Callable[[list[dict]], None],
    ) -> None:
        self._store = store
        self._on_clips_added = on_clips_added
        self._lock = threading.Lock()
        self._observer: Observer | None = None
        self._watched_paths: dict[str, object] = {}
        self._inflight: set[str] = set()
        self._stopped = threading.Event()

    def start(self) -> None:
        with self._lock:
            if self._observer is not None:
                return
            self._stopped.clear()
            self._observer = Observer()
            self._observer.daemon = True
            self._observer.start()
        self.sync_roots()

    def stop(self) -> None:
        self._stopped.set()
        with self._lock:
            obs = self._observer
            self._observer = None
            self._watched_paths.clear()
        if obs is not None:
            try:
                obs.stop()
                obs.join(timeout=3.0)
            except Exception:
                pass

    def sync_roots(self) -> None:
        """同步监听目录与 media_db.json 中的 watch_roots 保持一致。"""
        roots = self._store.get_watch_roots()
        desired: set[str] = set()
        for r in roots:
            p = Path(r["path"])
            if p.is_dir():
                desired.add(str(p.resolve()))

        with self._lock:
            obs = self._observer
            if obs is None:
                return

            # 移除不再监听的目录
            for existing_path in list(self._watched_paths.keys()):
                if existing_path not in desired:
                    watch = self._watched_paths.pop(existing_path)
                    try:
                        obs.unschedule(watch)
                    except Exception:
                        pass

            # 新增监听目录
            handler = _VideoEventHandler(self._schedule_stability_check)
            for new_path in desired:
                if new_path not in self._watched_paths:
                    try:
                        watch = obs.schedule(handler, new_path, recursive=True)
                        self._watched_paths[new_path] = watch
                    except Exception:
                        pass

    def _schedule_stability_check(self, file_path: Path) -> None:
        key = str(file_path).lower()
        with self._lock:
            if key in self._inflight:
                return
            self._inflight.add(key)

        t = threading.Thread(
            target=self._wait_and_ingest,
            args=(file_path, key),
            daemon=True,
            name="watch-ingest",
        )
        t.start()

    def _wait_and_ingest(self, file_path: Path, key: str) -> None:
        """轮询文件大小直至稳定，避免读取正在拷贝的半截文件。"""
        try:
            last_size = -1
            stable_ticks = 0
            deadline = time.monotonic() + 180.0

            while not self._stopped.is_set() and time.monotonic() < deadline:
                if not file_path.exists():
                    return
                try:
                    size = file_path.stat().st_size
                except OSError:
                    time.sleep(0.5)
                    continue

                if size > 0 and size == last_size:
                    # 尝试以只读模式打开确认未被独占写锁占用
                    try:
                        with open(file_path, "rb"):
                            pass
                        stable_ticks += 1
                    except OSError:
                        stable_ticks = 0
                else:
                    last_size = size
                    stable_ticks = 0

                if stable_ticks >= 3:
                    break
                time.sleep(0.45)

            if self._stopped.is_set() or not file_path.is_file():
                return

            # 检查是否在回收站防复活忽略名单中
            if hasattr(self._store, "is_path_ignored") and self._store.is_path_ignored(file_path):
                return

            result = self._store.ingest_paths([str(file_path)])
            added = result.get("added") or []
            if added:
                self._on_clips_added(added)
                event_bus.publish(
                    "clips_added",
                    {"clips": added, "source": "watcher"},
                )
        finally:
            with self._lock:
                self._inflight.discard(key)
