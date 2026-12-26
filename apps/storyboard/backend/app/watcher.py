"""watchdog 多画布文件监听与 WebSocket 热重载广播"""
from __future__ import annotations

import asyncio
import json
import threading
import time
from pathlib import Path
from typing import Any

from fastapi import WebSocket
from watchdog.events import FileSystemEventHandler
from watchdog.observers import Observer


class ConnectionManager:
    def __init__(self) -> None:
        self._rooms: dict[str, set[WebSocket]] = {}
        self._lock = threading.Lock()

    async def connect(self, room_key: str, ws: WebSocket) -> None:
        await ws.accept()
        with self._lock:
            self._rooms.setdefault(room_key, set()).add(ws)

    def disconnect(self, room_key: str, ws: WebSocket) -> None:
        with self._lock:
            room = self._rooms.get(room_key)
            if room:
                room.discard(ws)
                if not room:
                    self._rooms.pop(room_key, None)

    async def broadcast(self, room_key: str, message: dict[str, Any]) -> None:
        with self._lock:
            targets = list(self._rooms.get(room_key, set())) + list(self._rooms.get("__global__", set()))
        seen: set[int] = set()
        dead: list[tuple[str, WebSocket]] = []
        for ws in targets:
            if id(ws) in seen:
                continue
            seen.add(id(ws))
            try:
                await ws.send_json(message)
            except Exception:
                dead.append((room_key, ws))
        for rk, ws in dead:
            self.disconnect(rk, ws)
            self.disconnect("__global__", ws)


class CanvasFileHandler(FileSystemEventHandler):
    def __init__(
        self,
        projects_dir: Path,
        manager: ConnectionManager,
        loop: asyncio.AbstractEventLoop,
    ) -> None:
        self.projects_dir = projects_dir.resolve()
        self.manager = manager
        self.loop = loop
        self._last_sent: dict[str, float] = {}

    def on_created(self, event):
        self._handle(event.src_path, "created")

    def on_modified(self, event):
        self._handle(event.src_path, "modified")

    def on_moved(self, event):
        self._handle(event.dest_path, "moved")

    def _handle(self, path_str: str, kind: str) -> None:
        p = Path(path_str)
        if p.suffix.lower() != ".json" or p.name.endswith(".tmp"):
            return
        try:
            # 匹配 projects/<slug>/canvases/<canvas_slug>.json
            if p.parent.name != "canvases":
                return
            slug = p.parent.parent.name
            if p.parent.parent.parent.resolve() != self.projects_dir:
                return
            canvas_slug = p.stem
        except Exception:
            return

        dedup_key = f"{slug}/{canvas_slug}"
        now = time.monotonic()
        if now - self._last_sent.get(dedup_key, 0.0) < 0.15:
            return
        self._last_sent[dedup_key] = now

        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            return

        payload = {
            "type": "timeline_updated",
            "slug": slug,
            "canvas_slug": canvas_slug,
            "event": kind,
            "rev": raw.get("rev", 1),
            "last_writer": raw.get("last_writer", "external"),
            "last_write_id": raw.get("last_write_id", ""),
            "summary": f"检测到画布 {canvas_slug} 更新",
        }
        asyncio.run_coroutine_threadsafe(self.manager.broadcast(slug, payload), self.loop)


class TimelineWatcher:
    def __init__(self, projects_dir: Path, manager: ConnectionManager) -> None:
        self.projects_dir = projects_dir
        self.manager = manager
        self._observer: Observer | None = None

    def start(self, loop: asyncio.AbstractEventLoop) -> None:
        self.projects_dir.mkdir(parents=True, exist_ok=True)
        handler = CanvasFileHandler(self.projects_dir, self.manager, loop)
        observer = Observer()
        observer.schedule(handler, str(self.projects_dir), recursive=True)
        observer.daemon = True
        observer.start()
        self._observer = observer

    def stop(self) -> None:
        if self._observer is not None:
            self._observer.stop()
            self._observer.join(timeout=3)
            self._observer = None


ws_manager = ConnectionManager()
