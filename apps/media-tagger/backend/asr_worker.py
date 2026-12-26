"""基于 faster-whisper（优先 RTX 5070 CUDA）与零配置本地英译中的后台双语字幕引擎。
支持：
1. 自动探测 CUDA GPU（float16）并注册 pip CUDA/cuDNN DLL，无 GPU 自动降级 CPU int8；
2. 强制 VAD 跳过无人声空镜；
3. 当前播放素材优先级插队调度；
4. 非中文语音零配置本地英译中（优先 argostranslate，自动兼容 transformers MarianMT）。
"""

from __future__ import annotations

import heapq
import itertools
import os
import subprocess
import sys
import threading
from pathlib import Path
from typing import Any

import numpy as np

from .config import register_cuda_dll_dirs
from .events import event_bus
from .store import MediaStore

_SUBPROCESS_FLAGS = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0


def _decode_audio_16k(src_path: Path) -> np.ndarray:
    """使用本机 ffmpeg 将主音轨解码为 16kHz 单声道 float32 PCM，
    彻底规避 PyAV 版本兼容问题并完美兼容 DJI/Sony 等多轨相机封装。
    """
    cmd = [
        "ffmpeg",
        "-nostdin",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(src_path),
        "-map",
        "0:a:0",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-f",
        "f32le",
        "pipe:1",
    ]
    res = subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=180,
        creationflags=_SUBPROCESS_FLAGS,
    )
    if res.returncode != 0 or not res.stdout:
        return np.zeros((0,), dtype=np.float32)
    return np.frombuffer(res.stdout, dtype=np.float32).copy()


class LocalTranslator:
    """零配置本地英译中封装（优先 argostranslate，备选 opus-mt-en-zh）。"""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._backend: str | None = None  # "argos" | "marian" | "none"
        self._argos_translation = None
        self._marian_tokenizer = None
        self._marian_model = None
        self._marian_device = "cpu"
        self._init_error: str = ""

    def _ensure_loaded(self) -> str:
        with self._lock:
            if self._backend is not None:
                return self._backend

            # 方案 A：argostranslate（纯本地 CTranslate2 离线翻译 + 本地 MINISBD 分句）
            try:
                os.environ.setdefault("ARGOS_CHUNK_TYPE", "MINISBD")

                # 将 argostranslate 模型包目录固定到纯英文路径，避免 Windows 中文用户名导致 sentencepiece C++ 打开失败
                from .config import APP_ROOT

                argos_pkg_dir = (APP_ROOT / ".cache" / "argos_packages").resolve()
                argos_pkg_dir.mkdir(parents=True, exist_ok=True)
                os.environ.setdefault("ARGOS_PACKAGES_DIR", str(argos_pkg_dir))

                # 若用户默认目录已有已安装包，直接同步到纯英文目录免重复下载
                default_argos_dir = Path.home() / ".local" / "share" / "argos-translate" / "packages"
                if default_argos_dir.is_dir() and not any(argos_pkg_dir.iterdir()):
                    import shutil

                    for item in default_argos_dir.iterdir():
                        dest = argos_pkg_dir / item.name
                        if item.is_dir() and not dest.exists():
                            shutil.copytree(item, dest)

                import ctranslate2

                if ctranslate2.get_cuda_device_count() > 0:
                    os.environ.setdefault("ARGOS_DEVICE_TYPE", "cuda")

                import argostranslate.package as argos_pkg
                import argostranslate.translate as argos_tr

                def _find_en_zh():
                    langs = argos_tr.get_installed_languages()
                    en = next((l for l in langs if l.code == "en"), None)
                    zh = next((l for l in langs if l.code in ("zh", "zt")), None)
                    if en and zh:
                        return en.get_translation(zh)
                    return None

                tr = _find_en_zh()
                if tr is None:
                    argos_pkg.update_package_index()
                    avail = argos_pkg.get_available_packages()
                    pkg = next(
                        (p for p in avail if p.from_code == "en" and p.to_code == "zh"),
                        None,
                    )
                    if pkg is not None:
                        download_path = pkg.download()
                        argos_pkg.install_from_path(download_path)
                        tr = _find_en_zh()

                if tr is not None:
                    self._argos_translation = tr
                    self._backend = "argos"
                    print("[Translator] 已启用本地 argostranslate (en -> zh)")
                    return self._backend
            except Exception as exc:
                self._init_error = f"argostranslate 不可用: {exc}"
                print(f"[Translator] {self._init_error}")

            # 方案 B：Helsinki-NLP/opus-mt-en-zh
            try:
                import torch
                from transformers import MarianMTModel, MarianTokenizer

                model_name = "Helsinki-NLP/opus-mt-en-zh"
                self._marian_tokenizer = MarianTokenizer.from_pretrained(model_name)
                self._marian_model = MarianMTModel.from_pretrained(model_name)
                if torch.cuda.is_available():
                    self._marian_device = "cuda"
                    self._marian_model = self._marian_model.to("cuda")
                self._backend = "marian"
                print(
                    f"[Translator] 已启用本地 MarianMT ({model_name}, device={self._marian_device})"
                )
                return self._backend
            except Exception as exc:
                self._init_error = f"{self._init_error}; MarianMT 不可用: {exc}"
                print(f"[Translator] 本地翻译不可用，将保留原文: {exc}")
                self._backend = "none"
                return self._backend

    def translate_en_to_zh(self, text: str) -> str:
        s = text.strip()
        if not s:
            return ""
        backend = self._ensure_loaded()
        try:
            if backend == "argos" and self._argos_translation is not None:
                return str(self._argos_translation.translate(s)).strip()
            if (
                backend == "marian"
                and self._marian_tokenizer is not None
                and self._marian_model is not None
            ):
                batch = self._marian_tokenizer(
                    [s], return_tensors="pt", padding=True, truncation=True
                )
                if self._marian_device == "cuda":
                    batch = {k: v.to("cuda") for k, v in batch.items()}
                generated = self._marian_model.generate(**batch, max_new_tokens=256)
                out = self._marian_tokenizer.batch_decode(
                    generated, skip_special_tokens=True
                )
                return out[0].strip() if out else s
        except Exception as exc:
            print(f"[Translator] 翻译单句失败: {exc}")
        return ""


class ASRWorker:
    """后台语音转写 + 双语翻译单 Worker（支持播放插队）。"""

    def __init__(
        self,
        store: MediaStore,
        model_size: str = "large-v3-turbo",
    ) -> None:
        self._store = store
        self._model_size = os.environ.get("MEDIA_TAGGER_WHISPER_MODEL", model_size)
        self._cv = threading.Condition()
        self._heap: list[tuple[int, int, str, bool]] = []
        self._counter = itertools.count()
        self._queued_priority: dict[str, int] = {}
        self._active_clip: str | None = None
        self._stop_event = threading.Event()
        self._pause_event = threading.Event()  # set() 表示暂停中
        self._worker: threading.Thread | None = None
        self._active_started_at: float = 0.0

        self._model = None
        self._device: str = "uninitialized"
        self._compute_type: str = ""
        self._model_error: str = ""
        self._translator = LocalTranslator()

    def get_status(self) -> dict[str, Any]:
        with self._cv:
            return {
                "model": self._model_size,
                "device": self._device,
                "compute_type": self._compute_type,
                "active_clip": self._active_clip,
                "queued_count": len(self._queued_priority),
                "paused": self._pause_event.is_set(),
                "error": self._model_error,
            }

    def pause(self) -> dict[str, Any]:
        self._pause_event.set()
        with self._cv:
            self._cv.notify_all()
        st = self.get_status()
        event_bus.publish("asr_engine", st)
        return st

    def resume(self) -> dict[str, Any]:
        self._pause_event.clear()
        with self._cv:
            self._cv.notify_all()
        st = self.get_status()
        event_bus.publish("asr_engine", st)
        return st

    def get_queue_snapshot(self) -> dict[str, Any]:
        import time

        with self._cv:
            active_id = self._active_clip
            started_at = self._active_started_at
            queued = sorted(
                [(prio, cid) for cid, prio in self._queued_priority.items()],
                key=lambda x: (x[0], x[1]),
            )
            paused = self._pause_event.is_set()
        return {
            "engine": self.get_status(),
            "paused": paused,
            "active_clip_id": active_id,
            "active_elapsed_sec": round(max(0.0, time.time() - started_at), 1)
            if active_id and started_at > 0
            else 0.0,
            "queued_ids": [cid for _, cid in queued],
        }

    def start(self) -> None:
        if self._worker is not None and self._worker.is_alive():
            return
        self._stop_event.clear()
        self._worker = threading.Thread(
            target=self._run_loop, daemon=True, name="asr-worker"
        )
        self._worker.start()

    def stop(self) -> None:
        self._stop_event.set()
        with self._cv:
            self._cv.notify_all()
        if self._worker is not None:
            self._worker.join(timeout=3.0)

    def enqueue_all_pending(self) -> None:
        snap = self._store.get_library_snapshot(verify_missing=False)
        for clip in snap["clips"]:
            if clip.get("missing"):
                continue
            st = clip.get("transcript_status") or "pending"
            if st in ("pending", "processing"):
                self.enqueue(clip["id"], priority=10, force=False)

    def enqueue(self, clip_id: str, priority: int = 10, force: bool = False) -> None:
        with self._cv:
            if not force and self._active_clip == clip_id:
                return
            prev = self._queued_priority.get(clip_id)
            if not force and prev is not None and prev <= priority:
                return
            self._queued_priority[clip_id] = priority
            heapq.heappush(self._heap, (priority, next(self._counter), clip_id, force))
            self._cv.notify()

    def prioritize(self, clip_id: str, force: bool = False) -> None:
        """用户点开视频时立即插队到队列第 1 位。"""
        clip = self._store.get_clip(clip_id)
        if not clip or clip.get("missing"):
            return
        if not force and clip.get("transcript_status") in ("done", "no_speech"):
            return
        self.enqueue(clip_id, priority=0, force=force)

    def _pop_next(self) -> tuple[str, bool] | None:
        import time

        with self._cv:
            while not self._stop_event.is_set():
                if self._pause_event.is_set():
                    self._active_clip = None
                    self._active_started_at = 0.0
                    self._cv.wait(timeout=0.5)
                    continue
                while self._heap:
                    prio, _, cid, force = heapq.heappop(self._heap)
                    expected = self._queued_priority.get(cid)
                    if expected is None or prio > expected:
                        continue
                    self._queued_priority.pop(cid, None)
                    self._active_clip = cid
                    self._active_started_at = time.time()
                    return cid, force
                self._active_clip = None
                self._active_started_at = 0.0
                self._cv.wait(timeout=1.0)
            return None

    def _ensure_model(self):
        if self._model is not None:
            return self._model

        os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
        register_cuda_dll_dirs()

        # 在导入 huggingface_hub / faster_whisper 前探测直连可用性，
        # 避免国内网络下 import 时把 ENDPOINT 锁死为不可达的 huggingface.co
        if not os.environ.get("HF_ENDPOINT"):
            import urllib.request

            try:
                urllib.request.urlopen("https://huggingface.co", timeout=2.5).close()
            except Exception:
                print("[ASR] 直连 huggingface.co 不可达，自动启用国内镜像 https://hf-mirror.com")
                os.environ["HF_ENDPOINT"] = "https://hf-mirror.com"
                os.environ["HF_HUB_DISABLE_XET"] = "1"

        import ctranslate2
        from faster_whisper import WhisperModel

        cuda_count = 0
        try:
            cuda_count = ctranslate2.get_cuda_device_count()
        except Exception:
            cuda_count = 0

        # 优先使用 RTX 5070 CUDA float16（8GB 显存游刃有余），失败依次降级
        candidates: list[tuple[str, str]] = []
        if cuda_count > 0:
            candidates.append(("cuda", "float16"))
            candidates.append(("cuda", "int8_float16"))
        candidates.append(("cpu", "int8"))

        last_exc: Exception | None = None
        for device, compute_type in candidates:
            try:
                print(
                    f"[ASR] 正在加载 faster-whisper {self._model_size} "
                    f"(device={device}, compute_type={compute_type})..."
                )
                self._model = self._load_whisper_with_mirror_fallback(
                    WhisperModel, device, compute_type
                )
                self._device = device
                self._compute_type = compute_type
                self._model_error = ""
                print(
                    f"[ASR] 模型就绪: {self._model_size} on {device} ({compute_type})"
                )
                event_bus.publish("asr_engine", self.get_status())
                return self._model
            except Exception as exc:
                last_exc = exc
                print(f"[ASR] 加载失败 ({device}/{compute_type}): {exc}")

        self._device = "error"
        self._model_error = str(last_exc or "模型加载失败")
        event_bus.publish("asr_engine", self.get_status())
        raise RuntimeError(self._model_error)

    def _load_whisper_with_mirror_fallback(
        self, whisper_cls, device: str, compute_type: str
    ):
        try:
            return whisper_cls(
                self._model_size,
                device=device,
                compute_type=compute_type,
            )
        except Exception as first_exc:
            # 若未配置自定义镜像且直连 HuggingFace 受限，自动切国内镜像重试
            if os.environ.get("HF_ENDPOINT") != "https://hf-mirror.com":
                print(f"[ASR] 默认源下载失败，尝试切换 hf-mirror.com: {first_exc}")
                os.environ["HF_ENDPOINT"] = "https://hf-mirror.com"
                os.environ["HF_HUB_DISABLE_XET"] = "1"
                try:
                    import huggingface_hub.constants as hf_const

                    hf_const.ENDPOINT = "https://hf-mirror.com"
                except Exception:
                    pass
                return whisper_cls(
                    self._model_size,
                    device=device,
                    compute_type=compute_type,
                )
            raise

    def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            item = self._pop_next()
            if item is None:
                continue
            clip_id, force = item
            try:
                self._transcribe_clip(clip_id, force=force)
            except Exception as exc:
                print(f"[ASR] 转写素材 {clip_id} 出错: {exc}")
                updated = self._store.set_transcript_state(clip_id, status="error")
                if updated:
                    event_bus.publish("clip_updated", {"clip": updated})
                event_bus.publish(
                    "transcript_updated",
                    {"clip_id": clip_id, "status": "error", "error": str(exc)},
                )
            finally:
                with self._cv:
                    self._active_clip = None

    def _transcribe_clip(self, clip_id: str, force: bool = False) -> None:
        clip = self._store.get_clip(clip_id)
        if not clip or clip.get("missing"):
            return
        if not force and clip.get("transcript_status") in ("done", "no_speech"):
            return

        abs_path: Path | None = self._store.get_clip_abs_path(clip_id)
        if abs_path is None or not abs_path.is_file():
            return

        updated = self._store.set_transcript_state(clip_id, status="processing")
        if updated:
            event_bus.publish("clip_updated", {"clip": updated})
        event_bus.publish(
            "transcript_updated", {"clip_id": clip_id, "status": "processing"}
        )

        audio = _decode_audio_16k(abs_path)
        if audio.size < 1600:
            # 无音轨或音频过短，直接标记无人声
            self._store.save_transcript(clip_id, language="", segments=[])
            refreshed = self._store.get_clip(clip_id)
            if refreshed:
                event_bus.publish("clip_updated", {"clip": refreshed})
            event_bus.publish(
                "transcript_updated",
                {
                    "clip_id": clip_id,
                    "status": "no_speech",
                    "language": "",
                    "segment_count": 0,
                },
            )
            return

        model = self._ensure_model()

        # 执行本地推理：开启 VAD 自动跳过无人声片段
        segments_iter, info = model.transcribe(
            audio,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 400},
            beam_size=5,
            condition_on_previous_text=True,
        )

        lang = (getattr(info, "language", "") or "").lower()
        is_chinese = lang.startswith("zh")

        results: list[dict[str, Any]] = []
        seg_idx = 0
        for seg in segments_iter:
            if self._stop_event.is_set():
                return
            text = (seg.text or "").strip()
            if not text:
                continue
            if is_chinese:
                zh_text = text
            elif lang == "en":
                zh_text = self._translator.translate_en_to_zh(text)
            else:
                zh_text = ""

            results.append(
                {
                    "id": seg_idx,
                    "start": round(float(seg.start), 3),
                    "end": round(float(seg.end), 3),
                    "text": text,
                    "zh": zh_text,
                }
            )
            seg_idx += 1

        self._store.save_transcript(clip_id, language=lang, segments=results)
        refreshed = self._store.get_clip(clip_id)
        if refreshed:
            event_bus.publish("clip_updated", {"clip": refreshed})
        event_bus.publish(
            "transcript_updated",
            {
                "clip_id": clip_id,
                "status": "done" if results else "no_speech",
                "language": lang,
                "segment_count": len(results),
            },
        )
