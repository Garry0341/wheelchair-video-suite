"""轻量线程安全事件广播总线，供后台线程向前端 SSE 推送实时状态更新。"""

from __future__ import annotations

import asyncio
import json
import threading
import time
from typing import Any


class EventBus:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._subscribers: set[asyncio.Queue[str]] = set()

    def attach_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        with self._lock:
            self._loop = loop

    def subscribe(self) -> asyncio.Queue[str]:
        q: asyncio.Queue[str] = asyncio.Queue(maxsize=256)
        with self._lock:
            self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[str]) -> None:
        with self._lock:
            self._subscribers.discard(q)

    def publish(self, event_type: str, payload: dict[str, Any] | None = None) -> None:
        message = json.dumps(
            {
                "type": event_type,
                "ts": time.time(),
                "data": payload or {},
            },
            ensure_ascii=False,
        )
        with self._lock:
            loop = self._loop
            subscribers = list(self._subscribers)

        if loop is None or not loop.is_running():
            return

        def _dispatch() -> None:
            for q in subscribers:
                try:
                    if q.full():
                        q.get_nowait()
                    q.put_nowait(message)
                except Exception:
                    pass

        loop.call_soon_threadsafe(_dispatch)


event_bus = EventBus()
