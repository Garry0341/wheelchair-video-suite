"""Codex 式渐进低噪声索引导出器与 AI 回写账本（agent_index/）及 CF_HDROP 文件剪贴板复制。

目录结构：
agent_index/
├── AGENTS.md                        # 第 0 层：全局协作铁律 + 所有项目路径地图
├── ai_usage.jsonl                   # AI 专属只追加回写账本（严禁 AI 直接改 media_db.json）
└── projects/
    └── {safe_project_name}/
        └── INDEX.md                 # 第 1 层：本项目专属高密度明文索引（仅收已标非废片）
"""

from __future__ import annotations

import ctypes
import json
import os
import re
import struct
import sys
import uuid
from pathlib import Path
from typing import Any

from .config import (
    get_agent_index_dir,
    get_agent_projects_dir,
    get_ai_usage_path,
    get_data_dir,
)


def sanitize_dir_name(name: str) -> str:
    """将项目名转为安全的文件夹名。"""
    s = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", name.strip())
    s = re.sub(r"\s+", "_", s).strip("._ ")
    return s or "default_project"


def atomic_write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.{uuid.uuid4().hex}.tmp"
    try:
        with open(tmp, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except Exception:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass
        raise


def read_ai_usage() -> dict[str, list[dict[str, Any]]]:
    """读取 agent_index/ai_usage.jsonl 只追加回写账本，按 clip_id 聚合。"""
    usage_path = get_ai_usage_path()
    by_clip: dict[str, list[dict[str, Any]]] = {}
    if not usage_path.exists():
        return by_clip
    try:
        with open(usage_path, "r", encoding="utf-8") as f:
            for line in f:
                s = line.strip()
                if not s:
                    continue
                try:
                    item = json.loads(s)
                except json.JSONDecodeError:
                    continue
                cid = str(item.get("clip_id") or "").strip()
                if not cid:
                    continue
                by_clip.setdefault(cid, []).append(item)
    except OSError:
        return {}
    return by_clip


def read_all_ai_usage_rows() -> list[dict[str, Any]]:
    usage_path = get_ai_usage_path()
    rows: list[dict[str, Any]] = []
    if not usage_path.exists():
        return rows
    try:
        with open(usage_path, "r", encoding="utf-8") as f:
            for line in f:
                s = line.strip()
                if not s:
                    continue
                try:
                    rows.append(json.loads(s))
                except json.JSONDecodeError:
                    continue
    except OSError:
        return []
    rows.reverse()
    return rows


def ensure_ai_usage_file() -> None:
    p = get_ai_usage_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    if not p.exists():
        atomic_write_text(p, "")


def _format_sec(sec: float) -> str:
    return f"{float(sec):.1f}s"


def _project_index_path(project: dict[str, Any]) -> Path:
    return get_agent_projects_dir() / sanitize_dir_name(project.get("name", project["id"])) / "INDEX.md"


def build_agents_md(projects: list[dict[str, Any]], stats_by_proj: dict[str, dict[str, int]]) -> str:
    base = str(get_data_dir()).replace("\\", "/")
    lines: list[str] = [
        "# MediaTagger · AI 剪辑协作全局规则（AGENTS.md）",
        "",
        "## 核心铁律（严禁违背）",
        "1. **严格按项目隔离与分层渐进读取**：每次任务只读取用户指定的单个项目 `INDEX.md`，严禁扫描其他项目目录（除非用户明确要求跨项目检索）；严禁一次性将全部字幕塞入上下文，必须先读 `INDEX.md` 搭好骨架、锁定候选 `clip_id` 后，再按需点读对应的 `transcripts/{clip_id}.json`。",
        "2. **未打标素材严格隔离红线**：",
        "   - 仅允许从已标且非废片池（即 `INDEX.md` 收录范围）中选片；",
        "   - `tier == \"trash\"` 为一票否决禁用池，严禁读取与采用；",
        "   - `status == \"pending\"` 为人类尚未审阅的隔离池，**严禁私自纳入时间线或猜测画面内容**。如已标素材某环节缺料，仅可提示用户优先审阅待标素材，不得越权选用。",
        "3. **整条评级（`tier`）与局部高光（`highlights`）语义厘清**：",
        "   - `tier == \"hero\"` 属于**整条级评价**，代表整条素材本身含金量极高、核心必用；**`hero` 素材的 `highlights` 为空完全正常**（整段本身就是高光）；",
        "   - `tier == \"normal\"` 属于常规素材，需结合标签、备注与局部高光决定用法；",
        "   - `highlights[]` 属于**局部切片级评价**（标记长镜头里的金句、精准操作或情绪瞬间）。",
        "4. **口语化备注最高权重**：人类的自然语言 `note` 与 `highlights[].note` 承载核心导演意图、情绪权重与节奏感，优先级高于纯技术指标。",
        "5. **原片只读与回写协议**：严禁修改、移动或删除硬盘原视频文件；严禁直接改写 `media_db.json`。粗剪或分镜定稿后，请向 `agent_index/ai_usage.jsonl` 末尾追加一行 JSON 记录：",
        "   `{\"clip_id\":\"c_0018\",\"deliverable\":\"成片名_v1\",\"used_range\":[12.4,16.4],\"role\":\"开场钩子\",\"note\":\"说明\",\"ts\":\"2026-12-22\"}`",
        "",
        "## 项目路径地图",
        f"- 资产库根目录：`{base}`",
        f"- 单条精校字幕：`{base}/transcripts/{{clip_id}}.json`",
        f"- AI 使用回写账本：`{base}/agent_index/ai_usage.jsonl`",
        "",
        "| 项目名 | 盘面（可用 / 精选 / 待标 / 废片） | 项目索引路径 |",
        "| :--- | :--- | :--- |",
    ]
    for p in projects:
        st = stats_by_proj.get(p["id"], {})
        idx_rel = f"agent_index/projects/{sanitize_dir_name(p.get('name', p['id']))}/INDEX.md"
        lines.append(
            f"| {p['name']} | {st.get('tagged_valid', 0)} / {st.get('hero', 0)} / {st.get('pending', 0)} / {st.get('trash', 0)} | `{idx_rel}` |"
        )
    lines.append("")
    return "\n".join(lines)


def build_project_index_md(
    project: dict[str, Any],
    clips_in_project: list[dict[str, Any]],
    watch_roots: list[dict[str, str]],
    group_map: dict[str, dict[str, Any]],
    usage_by_clip: dict[str, list[dict[str, Any]]],
    is_tagged_fn,
) -> tuple[str, dict[str, int]]:
    base = str(get_data_dir()).replace("\\", "/")
    root_map = {r["id"]: r["path"] for r in watch_roots}

    tagged_valid: list[dict[str, Any]] = []
    hero_count = 0
    trash_count = 0
    pending_count = 0
    hl_total = 0

    for c in clips_in_project:
        if c.get("tier") == "trash":
            trash_count += 1
            continue
        if is_tagged_fn(c, project):
            tagged_valid.append(c)
            if c.get("tier") == "hero":
                hero_count += 1
            hl_total += len(c.get("highlights") or [])
        else:
            pending_count += 1

    stats = {
        "total": len(clips_in_project),
        "tagged_valid": len(tagged_valid),
        "hero": hero_count,
        "normal": len(tagged_valid) - hero_count,
        "highlights": hl_total,
        "trash": trash_count,
        "pending": pending_count,
    }

    lines: list[str] = [
        f"# 项目索引：{project['name']}",
        "",
        "## 1. 盘面与数据边界",
        f"- 总计 **{stats['total']}** 条 | 已标可用 **{stats['tagged_valid']}** 条（hero 精选 **{stats['hero']}** · 常规 **{stats['normal']}** · 局部高光 **{stats['highlights']}** 处）",
        f"- 废片禁用 **{stats['trash']}** 条（已排除，严禁采用） | 待打标隔离 **{stats['pending']}** 条（已排除，严禁擅自选用或编造画面）",
        "",
    ]

    brief = (project.get("brief") or "").strip()
    if brief:
        lines.extend(["## 2. 项目背景与导演 Brief", brief, ""])

    # 原视频根目录映射
    used_root_ids = {c.get("root_id") for c in clips_in_project if c.get("root_id")}
    lines.append("## 3. 原视频根目录映射")
    for r in watch_roots:
        if not used_root_ids or r["id"] in used_root_ids:
            lines.append(f"- `{r['id']}`: `{r['path']}`")
    lines.append("")

    # 标签维度词典（仅列本项目启用的步骤）
    steps = project.get("tag_steps") or []
    if steps:
        lines.append("## 4. 本项目标签维度词典")
        for step in steps:
            gid = step.get("group_id")
            g = group_map.get(gid)
            if not g:
                continue
            mode_label = "单选" if g.get("selection_mode") == "single" else "多选"
            lines.append(f"- **{g['name']}**（{mode_label}）：{g.get('desc') or ''}")
            item_parts = []
            for it in g.get("items") or []:
                d = (it.get("desc") or "").strip()
                item_parts.append(f"`{it['name']}`" + (f"({d})" if d else ""))
            if item_parts:
                lines.append("  - 选项：" + "；".join(item_parts))
        lines.append("")

    # 按源文件夹分节列出已标非废片素材
    lines.append("## 5. 已标可用素材清单（按源文件夹分节）")
    if not tagged_valid:
        lines.append("_暂无已标可用素材。请先在 MediaTagger 中完成打标。_")
        lines.append("")
        return "\n".join(lines), stats

    grouped_by_root: dict[str, list[dict[str, Any]]] = {}
    for c in tagged_valid:
        grouped_by_root.setdefault(c.get("root_id", ""), []).append(c)

    for rid, rclips in grouped_by_root.items():
        rpath = root_map.get(rid, rid)
        folder_name = Path(rpath).name or rpath
        lines.append(f"\n### {folder_name}（`{rid}` · {len(rclips)} 条）")
        for c in rclips:
            cid = c["id"]
            dur = _format_sec((c.get("meta") or {}).get("duration") or 0.0)
            tier_badge = "⭐HERO" if c.get("tier") == "hero" else "normal"
            dim_parts: list[str] = []
            gtags = c.get("group_tags") or {}
            for step in steps:
                gid = step.get("group_id")
                vals = gtags.get(gid) or []
                if vals and gid in group_map:
                    dim_parts.append(f"{group_map[gid]['name']}={','.join(vals)}")
            free_tags = c.get("free_tags") or []
            tr_flag = ""
            if c.get("transcript_status") == "done" and c.get("transcript_path"):
                tr_flag = f" | 字幕:`{base}/{c['transcript_path']}`"
            usage_list = usage_by_clip.get(cid) or []
            usage_flag = ""
            if usage_list:
                brief_u = ", ".join(
                    f"{u.get('deliverable', '')}" for u in usage_list[:3] if u.get("deliverable")
                )
                usage_flag = f" | 已用{len(usage_list)}次({brief_u})"

            lines.append(
                f"- **{cid}** | `{rid}/{c['rel_path']}` | {dur} | **{tier_badge}**{tr_flag}{usage_flag}"
            )
            if dim_parts:
                lines.append("  - 维度：" + " · ".join(dim_parts))
            if free_tags:
                lines.append("  - 自由标：" + " / ".join(free_tags))
            note = (c.get("note") or "").strip().replace("\n", " ")
            if note:
                lines.append(f"  - 备注：{note}")
            hls = c.get("highlights") or []
            if hls:
                hl_strs = []
                for h in hls:
                    hn = (h.get("note") or "").strip().replace("\n", " ")
                    hl_strs.append(
                        f"[{_format_sec(h.get('start', 0))}-{_format_sec(h.get('end', 0))}]"
                        + (f" {hn}" if hn else "")
                    )
                lines.append("  - 高光：" + " ； ".join(hl_strs))

    lines.append("")
    return "\n".join(lines), stats


def export_all_agent_indexes(
    projects: list[dict[str, Any]],
    all_clips: list[dict[str, Any]],
    watch_roots: list[dict[str, str]],
    tag_groups: list[dict[str, Any]],
    is_tagged_fn,
) -> dict[str, Any]:
    """同步导出 AGENTS.md 与各项目的 INDEX.md。"""
    ensure_ai_usage_file()
    group_map = {g["id"]: g for g in tag_groups}
    usage_by_clip = read_ai_usage()
    stats_by_proj: dict[str, dict[str, int]] = {}
    written_files: list[str] = []

    for proj in projects:
        pid = proj["id"]
        proj_clips = [c for c in all_clips if pid in (c.get("project_ids") or [])]
        md, stats = build_project_index_md(
            proj, proj_clips, watch_roots, group_map, usage_by_clip, is_tagged_fn
        )
        stats_by_proj[pid] = stats
        out_path = _project_index_path(proj)
        atomic_write_text(out_path, md)
        written_files.append(str(out_path).replace("\\", "/"))

    agents_path = get_agent_index_dir() / "AGENTS.md"
    atomic_write_text(agents_path, build_agents_md(projects, stats_by_proj))

    return {
        "agents_md": str(agents_path).replace("\\", "/"),
        "project_indexes": written_files,
        "stats_by_project": stats_by_proj,
    }


def build_local_agent_prompt(project: dict[str, Any], stats: dict[str, int]) -> str:
    base = str(get_data_dir()).replace("\\", "/").rstrip("/")
    proj_dir = sanitize_dir_name(project.get("name", project["id"]))
    return "\n".join(
        [
            f"我已用 MediaTagger 完成【{project['name']}】的素材人工筛选与认知预计算，请严格按 Codex 渐进式索引规范为我协作（严禁一次性塞入全部字幕）：",
            "",
            "## 1. 读取范围（严格按本项目隔离）",
            f"- 全局规则与项目地图：{base}/agent_index/AGENTS.md",
            f"- 本次唯一项目索引（仅含本项目已标非废片）：{base}/agent_index/projects/{proj_dir}/INDEX.md",
            f"- 单条精校字幕（锁片后按 clip_id 按需点读）：{base}/transcripts/{{clip_id}}.json",
            f"- AI 使用回写账本（成片定稿后追加记录）：{base}/agent_index/ai_usage.jsonl",
            "",
            "## 2. 本项目盘面与数据边界",
            f"- 总计 {stats.get('total', 0)} 条 | ✅已标可用 {stats.get('tagged_valid', 0)} 条（⭐整条精选 hero {stats.get('hero', 0)} 条 | 常规 {stats.get('normal', 0)} 条 | 局部高光 {stats.get('highlights', 0)} 处）",
            f"- 🚫废片禁用 {stats.get('trash', 0)} 条（严禁读取与使用） | ⏸️待打标隔离 {stats.get('pending', 0)} 条（人类未审阅，严禁擅自选用或编造画面，如缺料仅可提醒我补标）",
            "",
            "## 3. 关键语义与执行要求",
            "1. 整条评级 `tier: hero` 表示整段极佳必用，其 `highlights` 为空完全正常；`highlights` 表示长片中的局部金句/爆点切片。",
            "2. 高度尊重我的口语化 `note` 与高光备注，并结合 `INDEX.md` 顶部的标签词典含义理解每个镜头。",
            "3. 严禁扫描其他项目目录（除非我明确要求跨项目检索）；严禁修改/移动原视频文件；输出方案请保留 `clip_id`、原片绝对路径与精确起止秒数，定稿后将使用到的片段追加写入 `ai_usage.jsonl`。",
        ]
    )


def copy_files_to_clipboard_cf_hdrop(file_paths: list[Path]) -> tuple[bool, str]:
    """通过 Windows 原生剪贴板 CF_HDROP 格式写入实体文件列表，可在网页版大模型中直接 Ctrl+V 作为附件粘贴。"""
    existing = [str(p.resolve()) for p in file_paths if p.is_file()]
    if not existing:
        return False, "未找到可复制的索引文件"
    if sys.platform != "win32":
        return False, "CF_HDROP 实体文件剪贴板仅支持 Windows"

    try:
        # DROPFILES 结构体: pFiles(DWORD), pt.x(LONG), pt.y(LONG), fNC(BOOL), fWide(BOOL)
        header = struct.pack("<IIIII", 20, 0, 0, 0, 1)
        payload_str = "\0".join(existing) + "\0\0"
        data = header + payload_str.encode("utf-16le")

        CF_HDROP = 15
        GMEM_MOVEABLE = 0x0002

        kernel32 = ctypes.windll.kernel32
        user32 = ctypes.windll.user32

        kernel32.GlobalAlloc.argtypes = [ctypes.c_uint, ctypes.c_size_t]
        kernel32.GlobalAlloc.restype = ctypes.c_void_p
        kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
        kernel32.GlobalLock.restype = ctypes.c_void_p
        kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
        kernel32.GlobalFree.argtypes = [ctypes.c_void_p]
        user32.OpenClipboard.argtypes = [ctypes.c_void_p]
        user32.SetClipboardData.argtypes = [ctypes.c_uint, ctypes.c_void_p]
        user32.SetClipboardData.restype = ctypes.c_void_p

        hmem = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(data))
        if not hmem:
            return False, "GlobalAlloc 失败"
        ptr = kernel32.GlobalLock(hmem)
        if not ptr:
            kernel32.GlobalFree(hmem)
            return False, "GlobalLock 失败"
        ctypes.memmove(ptr, data, len(data))
        kernel32.GlobalUnlock(hmem)

        if not user32.OpenClipboard(None):
            kernel32.GlobalFree(hmem)
            return False, "无法打开系统剪贴板"
        try:
            user32.EmptyClipboard()
            res = user32.SetClipboardData(CF_HDROP, hmem)
            if not res:
                kernel32.GlobalFree(hmem)
                return False, "SetClipboardData 失败"
        finally:
            user32.CloseClipboard()
        return True, f"已复制 {len(existing)} 个索引文件，可直接 Ctrl+V 粘贴到网页版 AI"
    except Exception as exc:
        return False, f"复制索引文件失败: {exc}"
