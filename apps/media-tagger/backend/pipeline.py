"""后台媒体预处理优先级调度器：
负责 ffprobe 元数据提取、缩略图/雪碧图生成与高规格代理转码。
支持用户当前正在播放的素材插队到最高优先级，不阻塞交互。
"""

from __future__ import annotations

import heapq
import itertools
import threading

from .events import event_bus
from .media import (
    generate_proxy,
    generate_thumb_and_sprite,
    get_valid_sidecar_proxy,
    needs_proxy,
    probe_video,
)
from .store import MediaStore


class MediaPipeline:
    def __init__(self, store: MediaStore) -> None:
        self._store = store
        self._cv = threading.Condition()
        self._heap: list[tuple[int, int, str]] = []
        self._counter = itertools.count()
        self._queued_priority: dict[str, int] = {}
        self._active_clip: str | None = None
        self._stop_event = threading.Event()
        self._worker: threading.Thread | None = None

    def start(self) -> None:
        if self._worker is not None and self._worker.is_alive():
            return
        self._stop_event.clear()
        self._worker = threading.Thread(
            target=self._run_loop, daemon=True, name="media-pipeline"
        )
        self._worker.start()

    def stop(self) -> None:
        self._stop_event.set()
        with self._cv:
            self._cv.notify_all()
        if self._worker is not None:
            self._worker.join(timeout=3.0)

    def enqueue_all_incomplete(self) -> None:
        snap = self._store.get_library_snapshot(verify_missing=False)
        for clip in snap["clips"]:
            if clip.get("missing"):
                continue
            meta = clip.get("meta") or {}
            need_meta = not meta.get("duration") or not meta.get("codec")
            need_vis = not clip.get("has_sprite") or not clip.get("has_thumb")
            abs_path = self._store.get_clip_abs_path(clip["id"])
            need_px = (
                abs_path is not None
                and not clip.get("has_proxy")
                and needs_proxy(abs_path, meta)
            )
            if need_meta or need_vis or need_px:
                self.enqueue(clip["id"], priority=10)

    def enqueue(self, clip_id: str, priority: int = 10) -> None:
        with self._cv:
            prev = self._queued_priority.get(clip_id)
            if prev is not None and prev <= priority:
                return
            self._queued_priority[clip_id] = priority
            heapq.heappush(self._heap, (priority, next(self._counter), clip_id))
            self._cv.notify()

    def prioritize(self, clip_id: str) -> None:
        """用户正在播放/预览该素材时，立即插队至最高优先级。"""
        self.enqueue(clip_id, priority=0)

    def _pop_next(self) -> str | None:
        with self._cv:
            while not self._stop_event.is_set():
                while self._heap:
                    prio, _, cid = heapq.heappop(self._heap)
                    expected = self._queued_priority.get(cid)
                    if expected is None or prio > expected:
                        continue
                    self._queued_priority.pop(cid, None)
                    self._active_clip = cid
                    return cid
                self._active_clip = None
                self._cv.wait(timeout=1.0)
            return None

    def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            clip_id = self._pop_next()
            if clip_id is None:
                continue
            try:
                self._process_clip(clip_id)
            except Exception as exc:
                print(f"[MediaPipeline] 处理素材 {clip_id} 失败: {exc}")
            finally:
                with self._cv:
                    self._active_clip = None

    def _process_clip(self, clip_id: str) -> None:
        clip = self._store.get_clip(clip_id)
        if not clip or clip.get("missing"):
            return
        abs_path = self._store.get_clip_abs_path(clip_id)
        if abs_path is None or not abs_path.is_file():
            return

        meta = clip.get("meta") or {}
        # 1. ffprobe 硬指标元数据
        if not meta.get("duration") or not meta.get("codec"):
            probed = probe_video(abs_path)
            updated = self._store.update_clip_meta(clip_id, probed)
            if updated:
                meta = updated["meta"]
                event_bus.publish("clip_updated", {"clip": updated})

        if self._stop_event.is_set():
            return

        # 2. 封面缩略图 + 12 帧横向雪碧图
        duration = float(meta.get("duration") or 0.0)
        if not clip.get("has_thumb") or not clip.get("has_sprite"):
            generate_thumb_and_sprite(clip_id, abs_path, duration)
            refreshed = self._store.get_clip(clip_id)
            if refreshed:
                event_bus.publish("clip_updated", {"clip": refreshed})

        if self._stop_event.is_set():
            return

        # 3. 高规格编码代理转码兜底（优先直接复用 DJI 等相机自带的同名 .LRF 代理，无则 RTX 5070 NVENC 转码）
        if not clip.get("has_proxy") and needs_proxy(abs_path, meta):
            if get_valid_sidecar_proxy(abs_path, meta) is not None:
                refreshed = self._store.get_clip(clip_id)
                if refreshed:
                    event_bus.publish("clip_updated", {"clip": refreshed})
            else:
                event_bus.publish(
                    "proxy_status", {"clip_id": clip_id, "status": "processing"}
                )
                ok = generate_proxy(clip_id, abs_path)
                refreshed = self._store.get_clip(clip_id)
                if refreshed:
                    event_bus.publish("clip_updated", {"clip": refreshed})
                event_bus.publish(
                    "proxy_status",
                    {"clip_id": clip_id, "status": "done" if ok else "error"},
                )
