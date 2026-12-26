"""FFprobe 媒体探测、雪碧图/封面生成与 RTX 5070 NVENC 预览代理转码。"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

from .config import find_sidecar_lrf, get_proxies_dir, get_sprites_dir, get_thumbs_dir

SPRITE_FRAME_COUNT = 12
SPRITE_FRAME_W = 256
SPRITE_FRAME_H = 144

# Windows 下静默调用子进程，绝不闪出黑色控制台窗口
_SUBPROCESS_FLAGS = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0


def _run_cmd(cmd: list[str], timeout: int = 300) -> subprocess.CompletedProcess:
    return subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        creationflags=_SUBPROCESS_FLAGS,
    )


def _parse_fps(rate_str: str | None) -> float:
    if not rate_str or rate_str in ("0/0", "N/A"):
        return 0.0
    try:
        if "/" in rate_str:
            num, den = rate_str.split("/", 1)
            d = float(den)
            return round(float(num) / d, 3) if d != 0 else 0.0
        return round(float(rate_str), 3)
    except Exception:
        return 0.0


def probe_video(path: Path) -> dict[str, Any]:
    """调用 ffprobe 提取视频硬指标元数据。"""
    file_size = 0
    try:
        file_size = path.stat().st_size
    except OSError:
        pass

    meta: dict[str, Any] = {
        "duration": 0.0,
        "width": 0,
        "height": 0,
        "fps": 0.0,
        "codec": "",
        "pix_fmt": "",
        "file_size": file_size,
    }
    if not path.is_file():
        return meta

    cmd = [
        "ffprobe",
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(path),
    ]
    try:
        res = _run_cmd(cmd, timeout=30)
        if res.returncode != 0 or not res.stdout.strip():
            return meta
        info = json.loads(res.stdout)
    except Exception:
        return meta

    fmt = info.get("format") or {}
    streams = info.get("streams") or []
    vstream = next(
        (
            s
            for s in streams
            if s.get("codec_type") == "video"
            and not (s.get("disposition") or {}).get("attached_pic")
        ),
        None,
    ) or next((s for s in streams if s.get("codec_type") == "video"), None)

    dur_raw = fmt.get("duration") or (vstream.get("duration") if vstream else None)
    try:
        meta["duration"] = round(float(dur_raw), 3) if dur_raw else 0.0
    except Exception:
        meta["duration"] = 0.0

    if vstream:
        meta["width"] = int(vstream.get("width") or 0)
        meta["height"] = int(vstream.get("height") or 0)
        meta["codec"] = str(vstream.get("codec_name") or "").lower()
        meta["pix_fmt"] = str(vstream.get("pix_fmt") or "").lower()
        fps = _parse_fps(vstream.get("avg_frame_rate"))
        if fps <= 0:
            fps = _parse_fps(vstream.get("r_frame_rate"))
        meta["fps"] = fps

    return meta


def probe_duration_only(path: Path) -> float:
    return float(probe_video(path).get("duration") or 0.0)


def needs_proxy(path: Path, meta: dict[str, Any]) -> bool:
    """判断是否需要为该素材生成 H.264 预览代理（确保 WebView2 3x 速播放与拖动丝滑）。"""
    ext = path.suffix.lower()
    codec = (meta.get("codec") or "").lower()
    pix_fmt = (meta.get("pix_fmt") or "").lower()

    # 封装容器不适合 WebView2 直接高效 Range 拖动
    if ext in {".mkv", ".avi", ".mts", ".ts", ".m2ts", ".wmv", ".flv", ".mpg", ".mpeg"}:
        return True

    # 非 WebView2 常见硬解编码（如 ProRes, DNxHD, MJPEG, Raw 等）
    if codec and codec not in {"h264", "vp8", "vp9", "av1"}:
        # H.265/HEVC 在部分 Windows 机器未装 HEVC 扩展时无法播放，统一生成代理稳妥兜底
        return True

    # 10-bit / 12-bit / 4:2:2 / 4:4:4 专业色深采样
    if pix_fmt and (
        "10" in pix_fmt
        or "12" in pix_fmt
        or "422" in pix_fmt
        or "444" in pix_fmt
        or pix_fmt not in {"yuv420p", "yuvj420p", "nv12"}
    ):
        return True

    return False


def get_valid_sidecar_proxy(src_path: Path, src_meta: dict[str, Any] | None = None) -> Path | None:
    """校验同目录 DJI .LRF 侧车预览文件是否可直接作为 H.264 流畅代理复用。
    要求：编码为 h264、8-bit yuv420p，且与原片时长误差 <= 0.35s。
    """
    cand = find_sidecar_lrf(src_path)
    if cand is None:
        return None
    lrf_meta = probe_video(cand)
    codec = (lrf_meta.get("codec") or "").lower()
    pix_fmt = (lrf_meta.get("pix_fmt") or "").lower()
    if codec != "h264" or pix_fmt not in {"yuv420p", "yuvj420p", "nv12"}:
        return None
    src_dur = float((src_meta or {}).get("duration") or 0.0)
    lrf_dur = float(lrf_meta.get("duration") or 0.0)
    if src_dur > 0 and lrf_dur > 0 and abs(src_dur - lrf_dur) > 0.35:
        return None
    return cand


def generate_thumb_and_sprite(
    clip_id: str, src_path: Path, duration: float
) -> tuple[bool, bool]:
    """生成单张封面缩略图与 12 帧横向雪碧图（原子替换落盘）。
    若同目录有 DJI 同名 .LRF，优先从 720p H.264 侧车抽帧提速，失败自动回退原片。
    """
    thumb_path = get_thumbs_dir() / f"{clip_id}.jpg"
    sprite_path = get_sprites_dir() / f"{clip_id}.jpg"

    thumb_ok = thumb_path.exists()
    sprite_ok = sprite_path.exists()

    if not src_path.is_file():
        return thumb_ok, sprite_ok

    sidecar = find_sidecar_lrf(src_path)
    decode_sources = [sidecar, src_path] if sidecar else [src_path]

    # 1. 生成封面缩略图（取 15% 处画面，避免片头黑帧）
    if not thumb_ok:
        seek_sec = max(0.0, min(duration * 0.15, max(0.0, duration - 0.1))) if duration > 0.5 else 0.0
        tmp_thumb = thumb_path.with_suffix(".tmp.jpg")
        for input_file in decode_sources:
            cmd_thumb = [
                "ffmpeg",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-ss",
                f"{seek_sec:.3f}",
                "-i",
                str(input_file),
                "-map",
                "0:v:0",
                "-frames:v",
                "1",
                "-vf",
                "scale=480:270:force_original_aspect_ratio=decrease,pad=480:270:(ow-iw)/2:(oh-ih)/2:black,format=yuvj420p",
                "-q:v",
                "4",
                str(tmp_thumb),
            ]
            try:
                res = _run_cmd(cmd_thumb, timeout=45)
                if res.returncode == 0 and tmp_thumb.exists() and tmp_thumb.stat().st_size > 0:
                    os.replace(tmp_thumb, thumb_path)
                    thumb_ok = True
                    break
            except Exception:
                pass
            finally:
                if tmp_thumb.exists():
                    try:
                        tmp_thumb.unlink()
                    except OSError:
                        pass

    # 2. 生成 12 帧横向雪碧图（256x144 x 12）
    if not sprite_ok:
        tmp_sprite = sprite_path.with_suffix(".tmp.jpg")
        safe_dur = max(duration, 0.5)
        fps_expr = f"{SPRITE_FRAME_COUNT}/{safe_dur:.4f}"
        vf = (
            f"fps={fps_expr},"
            f"scale={SPRITE_FRAME_W}:{SPRITE_FRAME_H}:force_original_aspect_ratio=decrease:force_divisible_by=2,"
            f"pad={SPRITE_FRAME_W}:{SPRITE_FRAME_H}:(ow-iw)/2:(oh-ih)/2:black,"
            f"format=yuvj420p,"
            f"tile={SPRITE_FRAME_COUNT}x1"
        )
        for input_file in decode_sources:
            cmd_sprite = [
                "ffmpeg",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                str(input_file),
                "-map",
                "0:v:0",
                "-frames:v",
                "1",
                "-vf",
                vf,
                "-q:v",
                "5",
                str(tmp_sprite),
            ]
            try:
                res = _run_cmd(cmd_sprite, timeout=90)
                if res.returncode == 0 and tmp_sprite.exists() and tmp_sprite.stat().st_size > 0:
                    os.replace(tmp_sprite, sprite_path)
                    sprite_ok = True
                    break
            except Exception:
                pass
            finally:
                if tmp_sprite.exists():
                    try:
                        tmp_sprite.unlink()
                    except OSError:
                        pass

    return thumb_ok, sprite_ok


def generate_proxy(clip_id: str, src_path: Path) -> bool:
    """为高规格编码生成 720p H.264 临时预览代理：
    优先使用 RTX 5070 h264_nvenc 硬件编码，失败时自动回退 libx264。
    """
    proxy_path = get_proxies_dir() / f"{clip_id}.mp4"
    if proxy_path.exists() and proxy_path.stat().st_size > 0:
        return True
    if not src_path.is_file():
        return False

    tmp_proxy = proxy_path.with_suffix(".tmp.mp4")

    # 优先使用 NVENC 硬件编码（RTX 5070 极速）
    nvenc_cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(src_path),
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        "-sn",
        "-dn",
        "-vf",
        "scale='min(1280,iw)':-2,format=yuv420p",
        "-c:v",
        "h264_nvenc",
        "-preset",
        "p4",
        "-cq",
        "26",
        "-g",
        "30",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        str(tmp_proxy),
    ]

    cpu_cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(src_path),
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        "-sn",
        "-dn",
        "-vf",
        "scale='min(1280,iw)':-2,format=yuv420p",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "25",
        "-g",
        "30",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        str(tmp_proxy),
    ]

    for cmd in (nvenc_cmd, cpu_cmd):
        try:
            res = _run_cmd(cmd, timeout=600)
            if res.returncode == 0 and tmp_proxy.exists() and tmp_proxy.stat().st_size > 0:
                os.replace(tmp_proxy, proxy_path)
                return True
        except Exception:
            pass
        finally:
            if tmp_proxy.exists():
                try:
                    tmp_proxy.unlink()
                except OSError:
                    pass

    return False
