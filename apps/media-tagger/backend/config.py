"""全局路径、默认配置、视频格式与 CUDA DLL 环境初始化。"""

from __future__ import annotations

import copy
import os
import sys
from pathlib import Path

# 项目根目录
APP_ROOT = Path(__file__).resolve().parent.parent

# 数据目录：默认位于程序运行目录，支持通过环境变量或启动参数覆盖
DATA_DIR = Path(os.environ.get("MEDIA_TAGGER_DATA_DIR", str(APP_ROOT))).resolve()

# 支持的视频扩展名（小写比对）
VIDEO_EXTENSIONS = {
    ".mp4",
    ".mov",
    ".mkv",
    ".m4v",
    ".avi",
    ".webm",
    ".mts",
    ".ts",
    ".m2ts",
    ".mpg",
    ".mpeg",
    ".wmv",
    ".flv",
}

DEFAULT_TAG_POOL = [
    "开场钩子",
    "硬件调试",
    "情绪高光",
    "特写",
    "空镜",
    "采访",
]

DEFAULT_SETTINGS: dict = {
    "ui": {
        "theme": "light",
    },
    "playback": {
        "default_rate": 1.0,
        "fast_forward_rate": 3.0,
        "long_press_ms": 200,
        "seek_step_sec": 3.0,
    },
    "highlights": {
        "quick_o_before_sec": 2.0,
        "quick_o_after_sec": 2.0,
        "in_compensation_sec": 2.0,
        "auto_focus_note_and_pause": True,
    },
    "workflow": {
        "auto_next_on_trash_in_pending": True,
        "inherit_tags_on_next": True,
        "autoplay_on_switch": True,
        "enable_digit_hotkeys": True,
        "last_clip_id": "",
        "last_project_id": "",
    },
    "trash": {
        "retention_days": 7,
        "auto_clean_after_overdue_days": 0,
    },
    "keybindings": {
        "play_pause": "Space",
        "seek_forward_or_hold_fast": "ArrowRight",
        "seek_backward": "",
        "highlight_quick_o": "KeyO",
        "highlight_in": "KeyI",
        "highlight_precise": "KeyP",
        "highlight_edit_note": "KeyM",
        "cancel_or_blur": "Escape",
        "tier_hero": "KeyY",
        "tier_trash": "KeyN",
        "next_clip": "ArrowDown",
        "prev_clip": "ArrowUp",
        "save_and_next": "Ctrl+Enter",
        "undo": "Ctrl+KeyZ",
        "toggle_library_grid": "KeyG",
        "toggle_transcript_panel": "KeyC",
        "toggle_filmstrip": "KeyF",
        "focus_note": "Slash",
        "focus_tag_input": "KeyT",
        "flow_next_step": "Enter",
        "flow_prev_step": "ArrowLeft",
        "flow_skip_step": "Tab",
        "open_settings": "Comma",
        "open_cheatsheet": "Shift+Slash",
    },
}


def get_default_settings() -> dict:
    return copy.deepcopy(DEFAULT_SETTINGS)


def set_data_dir(path: str | Path) -> Path:
    global DATA_DIR
    DATA_DIR = Path(path).resolve()
    ensure_data_dirs()
    return DATA_DIR


def get_data_dir() -> Path:
    return DATA_DIR


def get_db_path() -> Path:
    return DATA_DIR / "media_db.json"


def get_projects_path() -> Path:
    return DATA_DIR / "projects.json"


def get_tag_groups_path() -> Path:
    return DATA_DIR / "tag_groups.json"


def get_agent_index_dir() -> Path:
    return DATA_DIR / "agent_index"


def get_agent_projects_dir() -> Path:
    return get_agent_index_dir() / "projects"


def get_ai_usage_path() -> Path:
    return get_agent_index_dir() / "ai_usage.jsonl"


def get_settings_path() -> Path:
    return DATA_DIR / "settings.json"


def get_transcripts_dir() -> Path:
    return DATA_DIR / "transcripts"


def get_transcripts_db_path() -> Path:
    return DATA_DIR / "transcripts_db.json"


def get_cache_dir() -> Path:
    return DATA_DIR / ".cache"


def get_sprites_dir() -> Path:
    return get_cache_dir() / "sprites"


def get_thumbs_dir() -> Path:
    return get_cache_dir() / "thumbs"


def get_proxies_dir() -> Path:
    return get_cache_dir() / "proxies"


def ensure_data_dirs() -> None:
    """确保数据与缓存目录存在。"""
    for d in (
        DATA_DIR,
        get_transcripts_dir(),
        get_sprites_dir(),
        get_thumbs_dir(),
        get_proxies_dir(),
        get_agent_index_dir(),
        get_agent_projects_dir(),
    ):
        d.mkdir(parents=True, exist_ok=True)


# 递归扫描时直接跳过的系统/缓存/相机代理子目录（小写比对）
IGNORED_DIR_NAMES = {
    "__macosx",
    ".cache",
    ".trashes",
    ".spotlight-v100",
    ".fseventsd",
    "$recycle.bin",
    "system volume information",
    "sub",        # Sony PRIVATE/M4ROOT/SUB 低码率代理目录
    "thmbnl",     # Sony/相机缩略图目录
    "proxy",
    "proxies",
}

# 明确跳过的相机私有预览/伴生文件扩展名（小写）
CAMERA_SIDECAR_EXTENSIONS = {
    ".lrf",  # DJI Pocket / Action / Drone 低分辨率预览
    ".lrv",  # GoPro / Insta360 低分辨率预览
    ".thm",  # 相机缩略图
    ".srt",  # DJI 飞行/时间码字幕
    ".xml",  # Sony / Canon 元数据伴生
    ".xmp",
    ".cpi",
    ".bdm",
    ".mpl",
    ".bim",
    ".aa",
}


def is_ignored_dir(dir_name: str) -> bool:
    low = dir_name.strip().lower()
    if not low:
        return True
    if low.startswith("."):
        return True
    return low in IGNORED_DIR_NAMES


def is_video_file(path: str | Path) -> bool:
    """严格判断是否为真实主视频文件，自动跳过相机私有预览格式、伪装代理与隐藏垃圾文件。"""
    p = Path(path)
    name = p.name
    low_name = name.lower()
    ext = p.suffix.lower()

    # 跳过隐藏文件与 macOS 资源叉幽灵文件（如 ._DJI_0001.MP4）
    if not name or name.startswith(".") or name.startswith("._"):
        return False

    # 显式拦截相机私有预览/伴生格式（如 DJI .LRF / GoPro .LRV）
    if ext in CAMERA_SIDECAR_EXTENSIONS:
        return False

    if ext not in VIDEO_EXTENSIONS:
        return False

    # 拦截 Insta360 低清预览（LRV_*.mp4）
    if low_name.startswith("lrv_"):
        return False

    # 拦截位于相机代理子目录下的文件（例如直接拖入单文件或 watcher 捕获）
    for parent in p.parents:
        if parent.name and is_ignored_dir(parent.name):
            return False

    # 拦截 0 字节空文件
    try:
        if p.is_file() and p.stat().st_size == 0:
            return False
    except OSError:
        pass

    return True


def find_sidecar_lrf(src_path: Path) -> Path | None:
    """查找 DJI 等相机同目录同名 .LRF 侧车低清预览文件（绝不入库，仅作零耗时代理候选）。"""
    if not src_path:
        return None
    for ext in (".LRF", ".lrf"):
        cand = src_path.with_suffix(ext)
        try:
            if cand.is_file() and cand.stat().st_size > 1024:
                return cand
        except OSError:
            continue
    return None


# 保留 Windows DLL 目录句柄，避免被 GC 回收
_DLL_DIR_HANDLES: list = []


def register_cuda_dll_dirs() -> list[str]:
    """在 Windows 下自动注册 pip 安装的 nvidia-cublas / nvidia-cudnn DLL 目录，
    确保 RTX 5070 等 GPU 无需额外安装完整 CUDA Toolkit 即可启用 CTranslate2 CUDA。
    """
    added: list[str] = []
    if sys.platform != "win32":
        return added

    candidate_roots = [
        Path(sys.prefix) / "Lib" / "site-packages" / "nvidia",
        Path(sys.base_prefix) / "Lib" / "site-packages" / "nvidia",
    ]
    current_path = os.environ.get("PATH", "")
    path_parts = current_path.split(os.pathsep) if current_path else []

    for root in candidate_roots:
        if not root.exists():
            continue
        for sub in ("cublas", "cudnn", "cuda_runtime", "cuda_nvrtc"):
            bin_dir = root / sub / "bin"
            if bin_dir.is_dir():
                dir_str = str(bin_dir)
                if dir_str not in added:
                    try:
                        handle = os.add_dll_directory(dir_str)
                        _DLL_DIR_HANDLES.append(handle)
                    except OSError:
                        pass
                    if dir_str not in path_parts:
                        path_parts.insert(0, dir_str)
                    added.append(dir_str)

    if added:
        os.environ["PATH"] = os.pathsep.join(path_parts)
    return added
