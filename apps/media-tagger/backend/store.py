"""MediaTagger 2.0 明文原子存储层（个人影像认知资产库）：
- media_db.json       : 底层唯一素材真源（version=2，含 ignored_paths 与双轨 trash）
- projects.json       : 项目视角列表（sort_ts 单时间戳排序、Brief、tag_steps）
- tag_groups.json     : 全局标签组词典与预设方案（出厂「活动纪录片 5 步」）
- settings.json       : 主题、播放、高光、回收站保留期与快捷键配置
- transcripts/*.json  : 单条精细时间码字幕分表
- agent_index/        : Codex 式按项目分目录渐进索引 + ai_usage.jsonl 只追加回写账本
所有写盘严格采用“写同目录临时文件 + flush + fsync + os.replace”原子替换。
"""

from __future__ import annotations

import copy
import json
import os
import shutil
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from natsort import natsort_keygen, ns

from .agent_index import (
    export_all_agent_indexes,
    read_ai_usage,
)
from .config import (
    ensure_data_dirs,
    find_sidecar_lrf,
    get_data_dir,
    get_db_path,
    get_default_settings,
    get_projects_path,
    get_proxies_dir,
    get_settings_path,
    get_sprites_dir,
    get_tag_groups_path,
    get_thumbs_dir,
    get_transcripts_db_path,
    get_transcripts_dir,
    is_ignored_dir,
    is_video_file,
)
from .presets import get_default_project_steps, get_default_tag_groups_doc


def atomic_write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.parent / f".{path.name}.{uuid.uuid4().hex}.tmp"
    content = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    try:
        with open(tmp_path, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_path, path)
    except Exception:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass
        raise


natural_sort_key = natsort_keygen(alg=ns.IGNORECASE)


def normalize_rel_path(rel_path: str) -> str:
    return rel_path.replace("\\", "/").lstrip("/")


def normalize_root_path(path: str | Path) -> str:
    return str(Path(path).resolve()).replace("\\", "/")


def normalize_abs_key(path: str | Path) -> str:
    return os.path.normcase(str(Path(path).resolve()).replace("\\", "/"))


def _now_ms() -> int:
    return int(time.time() * 1000)


def _deep_merge(base: dict, override: dict) -> dict:
    result = copy.deepcopy(base)
    for k, v in override.items():
        if isinstance(v, dict) and isinstance(result.get(k), dict):
            result[k] = _deep_merge(result[k], v)
        else:
            result[k] = copy.deepcopy(v)
    return result


# ==================== 唯一同构判定公式 ====================

def is_clip_tagged_in_project(clip: dict[str, Any], project: dict[str, Any] | None) -> bool:
    """唯一同构的「已打标」判定公式：
    clip.tier == "trash" 或 project.tag_steps 中每一个 group_id 均已满足
    clip.group_tags[group_id] 非空 或 group_id in clip.skipped_groups。
    """
    if clip.get("tier") == "trash":
        return True
    if not project:
        return False
    steps = project.get("tag_steps") or []
    if not steps:
        return clip.get("status") == "tagged"
    gtags = clip.get("group_tags") or {}
    skipped = set(clip.get("skipped_groups") or [])
    for step in steps:
        gid = step.get("group_id")
        if not gid:
            continue
        vals = gtags.get(gid) or []
        if not vals and gid not in skipped:
            return False
    return True


def _recompute_clip_status_map(clip: dict[str, Any], projects_by_id: dict[str, dict[str, Any]]) -> dict[str, bool]:
    res: dict[str, bool] = {}
    for pid in clip.get("project_ids") or []:
        proj = projects_by_id.get(pid)
        if proj:
            res[pid] = is_clip_tagged_in_project(clip, proj)
    return res


class MediaStore:
    """线程安全的 2.0 资产库、项目视角、全局词典、双轨回收站与配置管理器。"""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        ensure_data_dirs()
        self._tag_groups_doc: dict[str, Any] = self._load_or_init_tag_groups()
        self._projects_doc: dict[str, Any] = self._load_or_init_projects()
        self._db: dict[str, Any] = self._load_or_migrate_db()
        self._settings: dict[str, Any] = self._load_or_init_settings()

        # 首次启动同步生成 agent_index/
        self._index_timer: threading.Timer | None = None
        try:
            self.export_agent_indexes()
        except Exception as exc:
            print(f"[Store] 初始化 agent_index 失败: {exc}")

    # ---------- 初始化与 v1 -> v2 安全迁移 ----------

    def _load_or_init_tag_groups(self) -> dict[str, Any]:
        path = get_tag_groups_path()
        if path.exists():
            with open(path, "r", encoding="utf-8") as f:
                doc = json.load(f)
            doc.setdefault("version", 2)
            doc.setdefault("groups", [])
            doc.setdefault("presets", [])
            if not doc["groups"]:
                doc = get_default_tag_groups_doc()
                atomic_write_json(path, doc)
            return doc
        doc = get_default_tag_groups_doc()
        atomic_write_json(path, doc)
        return doc

    def _load_or_init_projects(self) -> dict[str, Any]:
        path = get_projects_path()
        if path.exists():
            with open(path, "r", encoding="utf-8") as f:
                doc = json.load(f)
            doc.setdefault("version", 2)
            doc.setdefault("projects", [])
            if not doc["projects"]:
                now = _now_ms()
                doc["projects"].append(
                    {
                        "id": "p_01",
                        "name": "默认项目",
                        "brief": "",
                        "created_at": now,
                        "sort_ts": now,
                        "tag_steps": get_default_project_steps(),
                    }
                )
                atomic_write_json(path, doc)
            self._sort_projects_inplace(doc)
            return doc

        now = _now_ms()
        doc = {
            "version": 2,
            "projects": [
                {
                    "id": "p_01",
                    "name": "默认项目",
                    "brief": "",
                    "created_at": now,
                    "sort_ts": now,
                    "tag_steps": get_default_project_steps(),
                }
            ],
        }
        atomic_write_json(path, doc)
        return doc

    def _load_or_migrate_db(self) -> dict[str, Any]:
        db_path = get_db_path()
        if not db_path.exists():
            db = {
                "version": 2,
                "watch_roots": [],
                "clips": [],
                "trash": {"physical": [], "unlinked": []},
                "ignored_paths": [],
            }
            atomic_write_json(db_path, db)
            return db

        with open(db_path, "r", encoding="utf-8") as f:
            raw = json.load(f)

        ver = int(raw.get("version") or 1)
        if ver < 2:
            # 最高红线：迁移前强制自动备份原数据库
            backup_path = db_path.parent / "media_db.backup.json"
            try:
                shutil.copy2(db_path, backup_path)
            except OSError as exc:
                print(f"[Store] 自动备份失败: {exc}")

            default_pid = self._projects_doc["projects"][0]["id"]
            migrated_clips: list[dict[str, Any]] = []
            for c in raw.get("clips") or []:
                tier = c.get("tier") or "normal"
                # 100% 保留 note、highlights、tier、meta、transcript_*，清空旧标签并归入默认项目
                migrated_clips.append(
                    {
                        "id": c["id"],
                        "root_id": c["root_id"],
                        "rel_path": normalize_rel_path(c.get("rel_path", "")),
                        "file_name": c.get("file_name", ""),
                        "project_ids": [default_pid],
                        "status": "tagged" if tier == "trash" else "pending",
                        "tier": tier,
                        "missing": bool(c.get("missing", False)),
                        "meta": copy.deepcopy(c.get("meta") or {}),
                        "group_tags": {},
                        "skipped_groups": [],
                        "free_tags": [],
                        "note": str(c.get("note") or ""),
                        "highlights": copy.deepcopy(c.get("highlights") or []),
                        "transcript_status": c.get("transcript_status") or "pending",
                        "transcript_lang": c.get("transcript_lang") or "",
                        "transcript_path": c.get("transcript_path") or "",
                    }
                )

            db = {
                "version": 2,
                "watch_roots": copy.deepcopy(raw.get("watch_roots") or []),
                "clips": migrated_clips,
                "trash": {"physical": [], "unlinked": []},
                "ignored_paths": [],
            }
            self._sort_clips_inplace(db)
            atomic_write_json(db_path, db)
            return db

        # 已是 v2：补全可选新键
        raw.setdefault("watch_roots", [])
        raw.setdefault("clips", [])
        raw.setdefault("trash", {"physical": [], "unlinked": []})
        raw["trash"].setdefault("physical", [])
        raw["trash"].setdefault("unlinked", [])
        raw.setdefault("ignored_paths", [])
        default_pid = self._projects_doc["projects"][0]["id"] if self._projects_doc["projects"] else ""
        for c in raw["clips"]:
            c.setdefault("project_ids", [default_pid] if default_pid else [])
            c.setdefault("group_tags", {})
            c.setdefault("skipped_groups", [])
            c.setdefault("free_tags", [])
            c.setdefault("highlights", [])
            c.setdefault("note", "")
        self._sort_clips_inplace(raw)
        return raw

    def _load_or_init_settings(self) -> dict[str, Any]:
        settings_path = get_settings_path()
        defaults = get_default_settings()
        if settings_path.exists():
            with open(settings_path, "r", encoding="utf-8") as f:
                raw = json.load(f)
            merged = _deep_merge(defaults, raw)
            kb = merged.get("keybindings")
            if isinstance(kb, dict) and kb.get("seek_backward") == "ArrowLeft" and kb.get("flow_prev_step") == "ArrowLeft":
                # 迁移冲突修复：旧版本默认把 ArrowLeft 绑在 seek_backward，升级后优先让位给 flow_prev_step（上一步）
                kb["seek_backward"] = ""
                atomic_write_json(settings_path, merged)
            return merged
        atomic_write_json(settings_path, defaults)
        return defaults

    def _save_db_locked(self) -> None:
        atomic_write_json(get_db_path(), self._db)
        self._schedule_agent_index_export()

    def _save_projects_locked(self) -> None:
        self._sort_projects_inplace(self._projects_doc)
        atomic_write_json(get_projects_path(), self._projects_doc)
        self._schedule_agent_index_export()

    def _save_tag_groups_locked(self) -> None:
        atomic_write_json(get_tag_groups_path(), self._tag_groups_doc)
        self._schedule_agent_index_export()

    def _save_settings_locked(self) -> None:
        atomic_write_json(get_settings_path(), self._settings)

    def _schedule_agent_index_export(self) -> None:
        """防抖 400ms 自动刷新 agent_index/ 渐进索引，避免打标高频 I/O。"""
        if self._index_timer is not None:
            self._index_timer.cancel()
        t = threading.Timer(0.4, self._safe_export_indexes)
        t.daemon = True
        self._index_timer = t
        t.start()

    def _safe_export_indexes(self) -> None:
        try:
            self.export_agent_indexes()
        except Exception as exc:
            print(f"[Store] 自动刷新 agent_index 失败: {exc}")

    def export_agent_indexes(self) -> dict[str, Any]:
        with self._lock:
            projects = copy.deepcopy(self._projects_doc["projects"])
            clips = copy.deepcopy(self._db["clips"])
            roots = copy.deepcopy(self._db["watch_roots"])
            groups = copy.deepcopy(self._tag_groups_doc["groups"])
        return export_all_agent_indexes(
            projects, clips, roots, groups, is_clip_tagged_in_project
        )

    def _sort_projects_inplace(self, doc: dict[str, Any]) -> None:
        doc["projects"].sort(key=lambda p: (-int(p.get("sort_ts") or 0), p.get("id", "")))

    def _sort_clips_inplace(self, db: dict[str, Any]) -> None:
        root_order = {r["id"]: idx for idx, r in enumerate(db["watch_roots"])}

        def _clip_key(c: dict[str, Any]) -> tuple:
            rel = normalize_rel_path(c.get("rel_path", ""))
            parent = str(Path(rel).parent).replace("\\", "/")
            if parent == ".":
                parent = ""
            return (
                root_order.get(c.get("root_id", ""), 999999),
                natural_sort_key(parent),
                natural_sort_key(c.get("file_name", rel)),
            )

        db["clips"].sort(key=_clip_key)

    def _next_id_locked(self, existing: set[str], prefix: str, width: int = 2) -> str:
        n = 1
        while True:
            cid = f"{prefix}_{n:0{width}d}"
            if cid not in existing:
                return cid
            n += 1

    # ---------- 路径解析与视图丰富 ----------

    def resolve_clip_path(self, clip: dict[str, Any]) -> Path | None:
        root_map = {r["id"]: r["path"] for r in self._db["watch_roots"]}
        root_path = root_map.get(clip.get("root_id", ""))
        if not root_path:
            return None
        return Path(root_path) / Path(clip["rel_path"])

    def is_path_ignored(self, path: str | Path) -> bool:
        key = normalize_abs_key(path)
        with self._lock:
            return key in set(self._db.get("ignored_paths") or [])

    def _enrich_clip_view(
        self,
        clip: dict[str, Any],
        projects_by_id: dict[str, dict[str, Any]] | None = None,
        usage_by_clip: dict[str, list[dict[str, Any]]] | None = None,
    ) -> dict[str, Any]:
        item = copy.deepcopy(clip)
        cid = item["id"]
        item["has_sprite"] = (get_sprites_dir() / f"{cid}.jpg").exists()
        item["has_thumb"] = (get_thumbs_dir() / f"{cid}.jpg").exists()
        has_cached_proxy = (get_proxies_dir() / f"{cid}.mp4").exists()
        if not has_cached_proxy and not item.get("missing"):
            abs_path = self.resolve_clip_path(clip)
            has_cached_proxy = abs_path is not None and find_sidecar_lrf(abs_path) is not None
        item["has_proxy"] = has_cached_proxy

        if projects_by_id is None:
            projects_by_id = {p["id"]: p for p in self._projects_doc["projects"]}
        item["tagged_by_project"] = _recompute_clip_status_map(item, projects_by_id)

        if usage_by_clip is not None:
            item["ai_usage"] = usage_by_clip.get(cid) or []
        else:
            item.setdefault("ai_usage", [])
        return item

    # ---------- 全量快照查询 ----------

    def get_library_snapshot(self, verify_missing: bool = False) -> dict[str, Any]:
        usage_by_clip = read_ai_usage()
        with self._lock:
            if verify_missing and self._verify_missing_locked():
                self._save_db_locked()
            projects = copy.deepcopy(self._projects_doc["projects"])
            p_map = {p["id"]: p for p in projects}
            enriched_clips = [
                self._enrich_clip_view(c, p_map, usage_by_clip) for c in self._db["clips"]
            ]

            # 计算回收站汇总
            phys = self._db["trash"]["physical"]
            unlinked = self._db["trash"]["unlinked"]
            trash_bytes = sum(int(x.get("file_size") or 0) for x in phys)
            retention_days = int((self._settings.get("trash") or {}).get("retention_days") or 7)
            now = _now_ms()
            expired_ids = [
                x["id"]
                for x in phys
                if (now - int(x.get("trashed_at") or now)) >= retention_days * 86400 * 1000
            ]

            return {
                "version": 2,
                "data_dir": str(get_data_dir()).replace("\\", "/"),
                "watch_roots": copy.deepcopy(self._db["watch_roots"]),
                "projects": projects,
                "tag_groups": copy.deepcopy(self._tag_groups_doc["groups"]),
                "tag_presets": copy.deepcopy(self._tag_groups_doc["presets"]),
                "clips": enriched_clips,
                "trash_summary": {
                    "physical_count": len(phys),
                    "physical_bytes": trash_bytes,
                    "unlinked_count": len(unlinked),
                    "expired_count": len(expired_ids),
                    "retention_days": retention_days,
                },
            }

    def get_clip(self, clip_id: str) -> dict[str, Any] | None:
        with self._lock:
            for c in self._db["clips"]:
                if c["id"] == clip_id:
                    return self._enrich_clip_view(c)
            return None

    def get_clip_abs_path(self, clip_id: str) -> Path | None:
        with self._lock:
            for c in self._db["clips"]:
                if c["id"] == clip_id:
                    return self.resolve_clip_path(c)
            # 也允许回收站预览复用同一个 Range 流接口
            for item in self._db["trash"]["physical"]:
                if item.get("id") == clip_id or item.get("clip_id") == clip_id:
                    p = item.get("abs_path")
                    return Path(p) if p else None
            return None

    def get_watch_roots(self) -> list[dict[str, str]]:
        with self._lock:
            return copy.deepcopy(self._db["watch_roots"])

    # ---------- 项目管理（单时间戳 sort_ts 排序） ----------

    def get_projects(self) -> list[dict[str, Any]]:
        with self._lock:
            return copy.deepcopy(self._projects_doc["projects"])

    def create_project(
        self, name: str, brief: str = "", tag_steps: list[dict[str, Any]] | None = None
    ) -> dict[str, Any]:
        clean_name = name.strip()
        if not clean_name:
            raise ValueError("项目名称不能为空")
        with self._lock:
            existing = {p["id"] for p in self._projects_doc["projects"]}
            pid = self._next_id_locked(existing, "p", 2)
            now = _now_ms()
            top_ts = max((int(p.get("sort_ts") or 0) for p in self._projects_doc["projects"]), default=0)
            proj = {
                "id": pid,
                "name": clean_name,
                "brief": brief.strip(),
                "created_at": now,
                "sort_ts": max(now, top_ts + 1),
                "tag_steps": copy.deepcopy(tag_steps) if tag_steps is not None else get_default_project_steps(),
            }
            self._projects_doc["projects"].append(proj)
            self._save_projects_locked()
            return copy.deepcopy(proj)

    def update_project(self, project_id: str, patch: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            proj = next((p for p in self._projects_doc["projects"] if p["id"] == project_id), None)
            if proj is None:
                raise KeyError(f"未找到项目: {project_id}")
            if "name" in patch and str(patch["name"]).strip():
                proj["name"] = str(patch["name"]).strip()
            if "brief" in patch and isinstance(patch["brief"], str):
                proj["brief"] = patch["brief"]
            if "tag_steps" in patch and isinstance(patch["tag_steps"], list):
                valid_gids = {g["id"] for g in self._tag_groups_doc["groups"]}
                clean_steps: list[dict[str, Any]] = []
                seen: set[str] = set()
                for s in patch["tag_steps"]:
                    gid = str(s.get("group_id") or "").strip()
                    if gid and gid in valid_gids and gid not in seen:
                        seen.add(gid)
                        clean_steps.append(
                            {"group_id": gid, "inherit": bool(s.get("inherit", True))}
                        )
                proj["tag_steps"] = clean_steps
            self._save_projects_locked()
            return copy.deepcopy(proj)

    def delete_project(self, project_id: str) -> dict[str, Any]:
        with self._lock:
            if len(self._projects_doc["projects"]) <= 1:
                raise ValueError("至少需要保留一个项目")
            before = len(self._projects_doc["projects"])
            self._projects_doc["projects"] = [
                p for p in self._projects_doc["projects"] if p["id"] != project_id
            ]
            if len(self._projects_doc["projects"]) == before:
                raise KeyError(f"未找到项目: {project_id}")
            fallback_pid = self._projects_doc["projects"][0]["id"]
            for c in self._db["clips"]:
                pids = [pid for pid in (c.get("project_ids") or []) if pid != project_id]
                if not pids:
                    pids = [fallback_pid]
                c["project_ids"] = pids
            self._save_projects_locked()
            self._save_db_locked()
            return {"deleted_project_id": project_id}

    def touch_project_sort_ts_locked(self, project_id: str) -> None:
        """真实完成一整条打标（走完所有步骤或标废片）时置顶该项目。"""
        proj = next((p for p in self._projects_doc["projects"] if p["id"] == project_id), None)
        if not proj:
            return
        now = _now_ms()
        top_ts = max((int(p.get("sort_ts") or 0) for p in self._projects_doc["projects"]), default=0)
        new_ts = max(now, top_ts + 1)
        if int(proj.get("sort_ts") or 0) < new_ts:
            proj["sort_ts"] = new_ts
            self._save_projects_locked()

    def reorder_project(
        self,
        project_id: str,
        prev_project_id: str | None = None,
        next_project_id: str | None = None,
    ) -> list[dict[str, Any]]:
        """手动上下拖拽与打标置顶同权：改写唯一字段 sort_ts（整数中点 / 间距不足顺延）。"""
        with self._lock:
            projs = self._projects_doc["projects"]
            self._sort_projects_inplace(self._projects_doc)
            target = next((p for p in projs if p["id"] == project_id), None)
            if target is None:
                raise KeyError(f"未找到项目: {project_id}")

            prev_p = next((p for p in projs if p["id"] == prev_project_id), None) if prev_project_id else None
            next_p = next((p for p in projs if p["id"] == next_project_id), None) if next_project_id else None

            now = _now_ms()
            if prev_p is None and next_p is not None:
                # 拖到顶部
                target["sort_ts"] = max(now, int(next_p["sort_ts"]) + 1)
            elif prev_p is not None and next_p is None:
                # 拖到底部
                target["sort_ts"] = int(prev_p["sort_ts"]) - 60_000
            elif prev_p is not None and next_p is not None:
                hi = int(prev_p["sort_ts"])
                lo = int(next_p["sort_ts"])
                if hi - lo >= 2:
                    target["sort_ts"] = (hi + lo) // 2
                else:
                    # 间隔不足 2ms，顺延下方邻居拉开 1000ms 间距后再取中点
                    target_idx = projs.index(next_p)
                    cursor = hi - 2000
                    for p in projs[target_idx:]:
                        if p["id"] == project_id:
                            continue
                        p["sort_ts"] = cursor
                        cursor -= 1000
                    target["sort_ts"] = hi - 1000
            else:
                return copy.deepcopy(projs)

            self._save_projects_locked()
            return copy.deepcopy(self._projects_doc["projects"])

    # ---------- 全局标签组词典与预设模板 ----------

    def get_tag_groups_doc(self) -> dict[str, Any]:
        with self._lock:
            return copy.deepcopy(self._tag_groups_doc)

    def create_tag_group(self, payload: dict[str, Any]) -> dict[str, Any]:
        name = str(payload.get("name") or "").strip()
        if not name:
            raise ValueError("标签组名称不能为空")
        with self._lock:
            existing = {g["id"] for g in self._tag_groups_doc["groups"]}
            gid = self._next_id_locked(existing, "g", 2)
            items = self._normalize_group_items(payload.get("items") or [])
            group = {
                "id": gid,
                "name": name,
                "desc": str(payload.get("desc") or "").strip(),
                "selection_mode": "single" if payload.get("selection_mode") == "single" else "multi",
                "default_inherit": bool(payload.get("default_inherit", True)),
                "items": items,
            }
            self._tag_groups_doc["groups"].append(group)
            self._save_tag_groups_locked()
            return copy.deepcopy(group)

    def update_tag_group(self, group_id: str, patch: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            g = next((x for x in self._tag_groups_doc["groups"] if x["id"] == group_id), None)
            if g is None:
                raise KeyError(f"未找到标签组: {group_id}")
            if "name" in patch and str(patch["name"]).strip():
                g["name"] = str(patch["name"]).strip()
            if "desc" in patch:
                g["desc"] = str(patch["desc"] or "").strip()
            if "selection_mode" in patch and patch["selection_mode"] in ("single", "multi"):
                g["selection_mode"] = patch["selection_mode"]
            if "default_inherit" in patch:
                g["default_inherit"] = bool(patch["default_inherit"])
            if "items" in patch and isinstance(patch["items"], list):
                g["items"] = self._normalize_group_items(patch["items"])
            self._save_tag_groups_locked()
            return copy.deepcopy(g)

    def delete_tag_group(self, group_id: str) -> dict[str, Any]:
        with self._lock:
            before = len(self._tag_groups_doc["groups"])
            self._tag_groups_doc["groups"] = [
                g for g in self._tag_groups_doc["groups"] if g["id"] != group_id
            ]
            if len(self._tag_groups_doc["groups"]) == before:
                raise KeyError(f"未找到标签组: {group_id}")
            # 从各项目装配与预设中移除引用
            for p in self._projects_doc["projects"]:
                p["tag_steps"] = [s for s in p.get("tag_steps") or [] if s.get("group_id") != group_id]
            for pr in self._tag_groups_doc["presets"]:
                pr["steps"] = [s for s in pr.get("steps") or [] if s.get("group_id") != group_id]
            self._save_tag_groups_locked()
            self._save_projects_locked()
            return {"deleted_group_id": group_id}

    def add_item_to_tag_group(self, group_id: str, name: str, desc: str = "") -> dict[str, Any]:
        clean = name.strip()
        if not clean:
            raise ValueError("选项名称不能为空")
        with self._lock:
            g = next((x for x in self._tag_groups_doc["groups"] if x["id"] == group_id), None)
            if g is None:
                raise KeyError(f"未找到标签组: {group_id}")
            if not any(it["name"] == clean for it in g["items"]):
                existing_ids = {it["id"] for it in g["items"]}
                tid = self._next_id_locked(existing_ids, f"t_{group_id[-2:]}", 2)
                g["items"].append({"id": tid, "name": clean, "desc": desc.strip()})
                self._save_tag_groups_locked()
            return copy.deepcopy(g)

    def save_tag_preset(self, name: str, steps: list[dict[str, Any]], desc: str = "") -> dict[str, Any]:
        clean = name.strip()
        if not clean:
            raise ValueError("预设名称不能为空")
        with self._lock:
            existing = {p["id"] for p in self._tag_groups_doc["presets"]}
            prid = self._next_id_locked(existing, "preset", 2)
            preset = {
                "id": prid,
                "name": clean,
                "desc": desc.strip(),
                "steps": copy.deepcopy(steps),
            }
            self._tag_groups_doc["presets"].append(preset)
            self._save_tag_groups_locked()
            return copy.deepcopy(preset)

    def delete_tag_preset(self, preset_id: str) -> dict[str, Any]:
        with self._lock:
            self._tag_groups_doc["presets"] = [
                p for p in self._tag_groups_doc["presets"] if p["id"] != preset_id
            ]
            self._save_tag_groups_locked()
            return {"deleted_preset_id": preset_id}

    def _normalize_group_items(self, raw_items: list[Any]) -> list[dict[str, str]]:
        out: list[dict[str, str]] = []
        seen_names: set[str] = set()
        seen_ids: set[str] = set()
        for idx, it in enumerate(raw_items):
            if isinstance(it, str):
                name = it.strip()
                desc = ""
                tid = f"t_{idx + 1:02d}_{uuid.uuid4().hex[:4]}"
            else:
                name = str(it.get("name") or "").strip()
                desc = str(it.get("desc") or "").strip()
                tid = str(it.get("id") or f"t_{idx + 1:02d}_{uuid.uuid4().hex[:4]}")
            if not name or name in seen_names:
                continue
            while tid in seen_ids:
                tid = f"t_{uuid.uuid4().hex[:6]}"
            seen_names.add(name)
            seen_ids.add(tid)
            out.append({"id": tid, "name": name, "desc": desc})
        return out

    # ---------- 素材入库与跨项目移动/引用 ----------

    def _find_containing_root_locked(self, target_dir: Path) -> dict[str, str] | None:
        resolved = target_dir.resolve()
        best: dict[str, str] | None = None
        best_len = -1
        for r in self._db["watch_roots"]:
            r_path = Path(r["path"]).resolve()
            try:
                resolved.relative_to(r_path)
                plen = len(str(r_path))
                if plen > best_len:
                    best = r
                    best_len = plen
            except ValueError:
                continue
        return best

    def _ensure_watch_root_locked(self, directory: Path) -> str:
        resolved = directory.resolve()
        existing = self._find_containing_root_locked(resolved)
        if existing is not None:
            return existing["id"]
        norm = normalize_root_path(resolved)
        for r in self._db["watch_roots"]:
            if normalize_root_path(r["path"]).lower() == norm.lower():
                return r["id"]
        rid = self._next_id_locked({r["id"] for r in self._db["watch_roots"]}, "r", 2)
        self._db["watch_roots"].append({"id": rid, "path": norm})
        return rid

    def ingest_paths(
        self,
        raw_paths: list[str],
        target_project_id: str | None = None,
        allow_ignored: bool = False,
    ) -> dict[str, Any]:
        """唯一同构入库入口：import_media(paths, target_project_id)。
        自动跳过非视频与相机私有预览（.lrf/.lrv/.thm/.srt/.xml），支持挂载到指定项目。
        """
        added_clips: list[dict[str, Any]] = []
        linked_existing = 0
        skipped = 0
        ignored_non_video = 0
        added_roots: list[dict[str, str]] = []

        with self._lock:
            valid_pids = {p["id"] for p in self._projects_doc["projects"]}
            pid = target_project_id if target_project_id in valid_pids else (
                self._projects_doc["projects"][0]["id"] if self._projects_doc["projects"] else ""
            )

            existing_by_key: dict[tuple[str, str], dict[str, Any]] = {
                (c["root_id"], normalize_rel_path(c["rel_path"]).lower()): c
                for c in self._db["clips"]
            }
            known_root_ids = {r["id"] for r in self._db["watch_roots"]}
            ignored_set = set(self._db.get("ignored_paths") or [])

            def _handle_file(fp: Path) -> None:
                nonlocal linked_existing, skipped, ignored_non_video
                if not is_video_file(fp):
                    ignored_non_video += 1
                    return
                abs_key = normalize_abs_key(fp)
                if abs_key in ignored_set:
                    if allow_ignored:
                        ignored_set.discard(abs_key)
                    else:
                        skipped += 1
                        return
                rid = self._ensure_watch_root_locked(fp.parent)
                root_path = Path(
                    next(r["path"] for r in self._db["watch_roots"] if r["id"] == rid)
                )
                rel = normalize_rel_path(str(fp.resolve().relative_to(root_path)))
                key = (rid, rel.lower())
                if key in existing_by_key:
                    # 如果素材已存在库中但尚未关联到目标项目，自动建立零复制引用
                    ex = existing_by_key[key]
                    if pid and pid not in (ex.get("project_ids") or []):
                        ex.setdefault("project_ids", []).append(pid)
                        linked_existing += 1
                    else:
                        skipped += 1
                    return
                clip = self._create_clip_record_locked(rid, rel, fp, [pid] if pid else [])
                self._db["clips"].append(clip)
                existing_by_key[key] = clip
                added_clips.append(self._enrich_clip_view(clip))

            for raw in raw_paths:
                if not raw:
                    continue
                p = Path(raw).expanduser()
                if not p.exists():
                    continue
                p = p.resolve()
                if p.is_dir():
                    self._ensure_watch_root_locked(p)
                    for dirpath, dirnames, filenames in os.walk(p):
                        dirnames[:] = [d for d in dirnames if not is_ignored_dir(d)]
                        for fn in filenames:
                            _handle_file(Path(dirpath) / fn)
                elif p.is_file():
                    _handle_file(p)

            self._db["ignored_paths"] = sorted(ignored_set)
            for r in self._db["watch_roots"]:
                if r["id"] not in known_root_ids:
                    added_roots.append(copy.deepcopy(r))

            if added_clips or added_roots or linked_existing:
                self._sort_clips_inplace(self._db)
                self._save_db_locked()

        return {
            "added": added_clips,
            "added_count": len(added_clips),
            "linked_existing": linked_existing,
            "skipped": skipped,
            "ignored_non_video": ignored_non_video,
            "added_roots": added_roots,
            "target_project_id": pid,
        }

    def _create_clip_record_locked(
        self, root_id: str, rel_path: str, abs_path: Path, project_ids: list[str]
    ) -> dict[str, Any]:
        cid = self._next_id_locked({c["id"] for c in self._db["clips"]}, "c", 4)
        try:
            file_size = abs_path.stat().st_size
        except OSError:
            file_size = 0
        return {
            "id": cid,
            "root_id": root_id,
            "rel_path": normalize_rel_path(rel_path),
            "file_name": abs_path.name,
            "project_ids": list(project_ids),
            "status": "pending",
            "tier": "normal",
            "missing": False,
            "meta": {
                "duration": 0.0,
                "width": 0,
                "height": 0,
                "fps": 0.0,
                "codec": "",
                "pix_fmt": "",
                "file_size": file_size,
            },
            "group_tags": {},
            "skipped_groups": [],
            "free_tags": [],
            "note": "",
            "highlights": [],
            "transcript_status": "pending",
            "transcript_lang": "",
            "transcript_path": "",
        }

    def assign_clips_project(
        self,
        clip_ids: list[str],
        target_project_id: str,
        mode: str = "reference",
        source_project_id: str | None = None,
    ) -> dict[str, Any]:
        """跨项目操作：
        - mode='reference' : 追加 target_project_id（零复制共享引用）
        - mode='move'      : 将 source_project_id 替换为 target_project_id
        - mode='remove'    : 仅从 source_project_id 移出（若只剩 1 个项目则拒绝并提示用回收站）
        """
        with self._lock:
            valid_pids = {p["id"] for p in self._projects_doc["projects"]}
            if mode in ("reference", "move") and target_project_id not in valid_pids:
                raise KeyError(f"目标项目不存在: {target_project_id}")
            id_set = set(clip_ids)
            updated = 0
            for c in self._db["clips"]:
                if c["id"] not in id_set:
                    continue
                pids = list(c.get("project_ids") or [])
                if mode == "reference":
                    if target_project_id not in pids:
                        pids.append(target_project_id)
                        c["project_ids"] = pids
                        updated += 1
                elif mode == "move":
                    if source_project_id and source_project_id in pids:
                        pids = [p for p in pids if p != source_project_id]
                    if target_project_id not in pids:
                        pids.append(target_project_id)
                    c["project_ids"] = pids
                    updated += 1
                elif mode == "remove" and source_project_id:
                    if source_project_id in pids and len(pids) > 1:
                        c["project_ids"] = [p for p in pids if p != source_project_id]
                        updated += 1
            if updated:
                self._save_db_locked()
            return {"updated": updated}

    # ---------- 素材元数据与结构化打标更新 ----------

    def update_clip_meta(self, clip_id: str, meta: dict[str, Any]) -> dict[str, Any] | None:
        with self._lock:
            for c in self._db["clips"]:
                if c["id"] == clip_id:
                    c["meta"].update(meta)
                    self._save_db_locked()
                    return self._enrich_clip_view(c)
            return None

    def update_clip(self, clip_id: str, patch: dict[str, Any]) -> dict[str, Any]:
        """更新单条素材（group_tags / skipped_groups / free_tags / tier / note / highlights），
        并按唯一同构公式自动更新 status 与（仅真实完成时）置顶项目 sort_ts。
        """
        with self._lock:
            target = next((c for c in self._db["clips"] if c["id"] == clip_id), None)
            if target is None:
                raise KeyError(f"未找到素材: {clip_id}")

            active_pid = patch.get("project_id")
            projects_by_id = {p["id"]: p for p in self._projects_doc["projects"]}
            active_proj = projects_by_id.get(active_pid) if active_pid else (
                projects_by_id.get(target["project_ids"][0]) if target.get("project_ids") else None
            )
            was_tagged = is_clip_tagged_in_project(target, active_proj) if active_proj else False

            if "tier" in patch and patch["tier"] in ("normal", "hero", "trash"):
                target["tier"] = patch["tier"]

            if "group_tags" in patch and isinstance(patch["group_tags"], dict):
                clean_gt: dict[str, list[str]] = {}
                for gid, vals in patch["group_tags"].items():
                    clean_vals = [str(v).strip() for v in (vals or []) if str(v).strip()]
                    if clean_vals:
                        clean_gt[str(gid)] = list(dict.fromkeys(clean_vals))
                target["group_tags"] = clean_gt

            if "skipped_groups" in patch and isinstance(patch["skipped_groups"], list):
                target["skipped_groups"] = list(
                    dict.fromkeys(str(g).strip() for g in patch["skipped_groups"] if str(g).strip())
                )

            if "free_tags" in patch and isinstance(patch["free_tags"], list):
                target["free_tags"] = list(
                    dict.fromkeys(str(t).strip() for t in patch["free_tags"] if str(t).strip())
                )

            if "note" in patch and isinstance(patch["note"], str):
                target["note"] = patch["note"]

            if "highlights" in patch and isinstance(patch["highlights"], list):
                clean_hl: list[dict[str, Any]] = []
                for idx, h in enumerate(patch["highlights"]):
                    start = max(0.0, float(h.get("start", 0.0)))
                    end = max(0.0, float(h.get("end", start)))
                    if end < start:
                        start, end = end, start
                    hid = str(h.get("id") or f"h_{idx + 1:02d}")
                    clean_hl.append(
                        {
                            "id": hid,
                            "start": round(start, 3),
                            "end": round(end, 3),
                            "note": str(h.get("note", "")),
                        }
                    )
                clean_hl.sort(key=lambda x: (x["start"], x["end"]))
                target["highlights"] = clean_hl

            # 用唯一同构公式计算 status；仅在真实完成打标那一刻更新 sort_ts
            now_tagged = is_clip_tagged_in_project(target, active_proj) if active_proj else False
            target["status"] = "tagged" if now_tagged else "pending"
            if active_proj and not was_tagged and now_tagged:
                self.touch_project_sort_ts_locked(active_proj["id"])

            self._save_db_locked()
            return self._enrich_clip_view(target, projects_by_id)

    # ---------- 双轨回收站（physical_7d + unlink_only + ignored_paths 防复活） ----------

    def get_trash_snapshot(self) -> dict[str, Any]:
        retention_days = int((self._settings.get("trash") or {}).get("retention_days") or 7)
        auto_clean_days = int((self._settings.get("trash") or {}).get("auto_clean_after_overdue_days") or 0)
        now = _now_ms()
        with self._lock:
            phys = []
            total_bytes = 0
            for item in self._db["trash"]["physical"]:
                d = copy.deepcopy(item)
                age_days = (now - int(d.get("trashed_at") or now)) / (86400 * 1000)
                rem_days = max(0.0, retention_days - age_days)
                d["days_remaining"] = round(rem_days, 1)
                d["is_expired"] = rem_days <= 0.0
                d["has_sprite"] = (get_sprites_dir() / f"{d.get('clip_id')}.jpg").exists()
                d["has_thumb"] = (get_thumbs_dir() / f"{d.get('clip_id')}.jpg").exists()
                total_bytes += int(d.get("file_size") or 0)
                phys.append(d)

            unlinked = []
            for item in self._db["trash"]["unlinked"]:
                d = copy.deepcopy(item)
                d["has_sprite"] = (get_sprites_dir() / f"{d.get('clip_id')}.jpg").exists()
                d["has_thumb"] = (get_thumbs_dir() / f"{d.get('clip_id')}.jpg").exists()
                unlinked.append(d)

            return {
                "retention_days": retention_days,
                "auto_clean_after_overdue_days": auto_clean_days,
                "physical": phys,
                "physical_bytes": total_bytes,
                "unlinked": unlinked,
            }

    def move_clips_to_trash(
        self,
        clip_ids: list[str],
        mode: str = "unlink_only",
        source_project_id: str | None = None,
    ) -> dict[str, Any]:
        """双轨移入回收站：
        - physical_7d : 7天物理回收站（带跨项目防连坐拦截！）
        - unlink_only : 仅移出数据库，绝不删硬盘原片
        """
        if mode not in ("physical_7d", "unlink_only"):
            raise ValueError("未知回收站模式")

        blocked: list[dict[str, Any]] = []
        moved: list[str] = []
        now = _now_ms()

        with self._lock:
            p_map = {p["id"]: p["name"] for p in self._projects_doc["projects"]}
            ignored_set = set(self._db.get("ignored_paths") or [])
            remaining_clips: list[dict[str, Any]] = []
            id_set = set(clip_ids)

            for c in self._db["clips"]:
                if c["id"] not in id_set:
                    remaining_clips.append(c)
                    continue

                pids = list(c.get("project_ids") or [])
                # 物理删除前：跨项目防连坐拦截
                if mode == "physical_7d" and len(pids) > 1:
                    other_names = [p_map.get(pid, pid) for pid in pids if pid != source_project_id]
                    blocked.append(
                        {
                            "clip_id": c["id"],
                            "file_name": c["file_name"],
                            "other_projects": other_names,
                        }
                    )
                    remaining_clips.append(c)
                    continue

                abs_path = self.resolve_clip_path(c)
                abs_str = str(abs_path).replace("\\", "/") if abs_path else ""
                if abs_path:
                    ignored_set.add(normalize_abs_key(abs_path))

                entry = {
                    "id": f"tr_{uuid.uuid4().hex[:8]}",
                    "clip_id": c["id"],
                    "file_name": c["file_name"],
                    "abs_path": abs_str,
                    "file_size": int((c.get("meta") or {}).get("file_size") or 0),
                    "trashed_at": now,
                    "mode": mode,
                    "clip_data": copy.deepcopy(c),
                }
                bucket = "physical" if mode == "physical_7d" else "unlinked"
                self._db["trash"][bucket].insert(0, entry)
                moved.append(c["id"])

            if moved:
                self._db["clips"] = remaining_clips
                self._db["ignored_paths"] = sorted(ignored_set)
                self._save_db_locked()

        return {"moved": moved, "blocked": blocked}

    def restore_trash_items(self, trash_ids: list[str], bucket: str = "physical") -> dict[str, Any]:
        if bucket not in ("physical", "unlinked"):
            raise ValueError("未知回收站分桶")
        id_set = set(trash_ids)
        restored: list[str] = []
        with self._lock:
            ignored_set = set(self._db.get("ignored_paths") or [])
            keep: list[dict[str, Any]] = []
            for item in self._db["trash"][bucket]:
                if item["id"] not in id_set:
                    keep.append(item)
                    continue
                clip_data = copy.deepcopy(item.get("clip_data") or {})
                if clip_data:
                    self._db["clips"].append(clip_data)
                    restored.append(clip_data["id"])
                abs_path = item.get("abs_path")
                if abs_path:
                    ignored_set.discard(normalize_abs_key(abs_path))
            if restored:
                self._db["trash"][bucket] = keep
                self._db["ignored_paths"] = sorted(ignored_set)
                self._sort_clips_inplace(self._db)
                self._save_db_locked()
        return {"restored": restored}

    def permanently_delete_physical_trash(self, trash_ids: list[str]) -> dict[str, Any]:
        """永久删除物理回收站中选中的原片文件与对应缓存。"""
        id_set = set(trash_ids)
        deleted: list[str] = []
        errors: list[dict[str, str]] = []
        freed_bytes = 0

        with self._lock:
            keep: list[dict[str, Any]] = []
            for item in self._db["trash"]["physical"]:
                if item["id"] not in id_set:
                    keep.append(item)
                    continue
                abs_str = item.get("abs_path") or ""
                if abs_str:
                    p = Path(abs_str)
                    if p.is_file():
                        try:
                            sz = p.stat().st_size
                            p.unlink()
                            freed_bytes += sz
                        except OSError as exc:
                            errors.append({"id": item["id"], "file_name": item.get("file_name", ""), "error": str(exc)})
                            keep.append(item)
                            continue
                # 清理对应轻量缓存
                cid = item.get("clip_id")
                if cid:
                    for cp in (
                        get_thumbs_dir() / f"{cid}.jpg",
                        get_sprites_dir() / f"{cid}.jpg",
                        get_proxies_dir() / f"{cid}.mp4",
                    ):
                        if cp.exists():
                            try:
                                cp.unlink()
                            except OSError:
                                pass
                deleted.append(item["id"])
            if deleted:
                self._db["trash"]["physical"] = keep
                self._save_db_locked()

        return {"deleted": deleted, "freed_bytes": freed_bytes, "errors": errors}

    # ---------- 断链校验与重连 ----------

    def _verify_missing_locked(self) -> bool:
        changed = False
        for clip in self._db["clips"]:
            p = self.resolve_clip_path(clip)
            missing = not (p is not None and p.is_file())
            if clip.get("missing") != missing:
                clip["missing"] = missing
                changed = True
        return changed

    def verify_all_links(self) -> dict[str, Any]:
        with self._lock:
            if self._verify_missing_locked():
                self._save_db_locked()
            missing_ids = [c["id"] for c in self._db["clips"] if c.get("missing")]
            return {
                "checked": len(self._db["clips"]),
                "missing_count": len(missing_ids),
                "missing_ids": missing_ids,
            }

    def relink_root(self, root_id: str, new_path: str) -> dict[str, Any]:
        resolved = Path(new_path).resolve()
        if not resolved.is_dir():
            raise ValueError(f"目标目录不存在: {new_path}")
        norm_new = normalize_root_path(resolved)
        with self._lock:
            target_root = next((r for r in self._db["watch_roots"] if r["id"] == root_id), None)
            if target_root is None:
                raise KeyError(f"未找到根目录: {root_id}")
            target_root["path"] = norm_new
            restored = 0
            still_missing = 0
            for clip in self._db["clips"]:
                if clip["root_id"] != root_id:
                    continue
                p = self.resolve_clip_path(clip)
                exists = p is not None and p.is_file()
                if exists and clip.get("missing"):
                    restored += 1
                clip["missing"] = not exists
                if not exists:
                    still_missing += 1
            self._save_db_locked()
            return {
                "root_id": root_id,
                "new_path": norm_new,
                "restored": restored,
                "still_missing": still_missing,
            }

    def relink_by_fingerprint(self, scan_dir: str, probe_duration_fn) -> dict[str, Any]:
        scan_root = Path(scan_dir).resolve()
        if not scan_root.is_dir():
            raise ValueError(f"扫描目录不存在: {scan_dir}")
        with self._lock:
            missing_clips = [copy.deepcopy(c) for c in self._db["clips"] if c.get("missing")]
        if not missing_clips:
            return {"matched": 0, "remaining_missing": 0, "details": []}

        needed_sizes = {
            int((c.get("meta") or {}).get("file_size") or 0)
            for c in missing_clips
            if int((c.get("meta") or {}).get("file_size") or 0) > 0
        }
        candidates_by_size: dict[int, list[Path]] = {}
        all_candidates: list[Path] = []
        for dirpath, dirnames, filenames in os.walk(scan_root):
            dirnames[:] = [d for d in dirnames if not is_ignored_dir(d)]
            for fn in filenames:
                fp = Path(dirpath) / fn
                if not is_video_file(fp):
                    continue
                try:
                    sz = fp.stat().st_size
                except OSError:
                    continue
                all_candidates.append(fp)
                if sz in needed_sizes:
                    candidates_by_size.setdefault(sz, []).append(fp)

        duration_cache: dict[Path, float] = {}

        def _get_dur(fp: Path) -> float:
            if fp not in duration_cache:
                duration_cache[fp] = float(probe_duration_fn(fp) or 0.0)
            return duration_cache[fp]

        matched_pairs: list[tuple[str, Path]] = []
        used_files: set[Path] = set()
        for clip in missing_clips:
            meta = clip.get("meta") or {}
            target_size = int(meta.get("file_size") or 0)
            target_dur = float(meta.get("duration") or 0.0)
            target_name = (clip.get("file_name") or "").lower()
            pool = candidates_by_size.get(target_size, []) if target_size > 0 else []
            chosen: Path | None = None
            for cand in pool:
                if cand in used_files:
                    continue
                if target_dur > 0:
                    if abs(_get_dur(cand) - target_dur) <= 0.15:
                        chosen = cand
                        break
                else:
                    chosen = cand
                    break
            if chosen is None and target_size == 0 and target_name:
                for cand in all_candidates:
                    if cand not in used_files and cand.name.lower() == target_name:
                        chosen = cand
                        break
            if chosen is not None:
                used_files.add(chosen)
                matched_pairs.append((clip["id"], chosen))

        details: list[dict[str, str]] = []
        with self._lock:
            if matched_pairs:
                root_id = self._ensure_watch_root_locked(scan_root)
                root_path = Path(
                    next(r["path"] for r in self._db["watch_roots"] if r["id"] == root_id)
                )
                clip_map = {c["id"]: c for c in self._db["clips"]}
                for clip_id, matched_path in matched_pairs:
                    clip = clip_map.get(clip_id)
                    if not clip:
                        continue
                    try:
                        rel = normalize_rel_path(str(matched_path.resolve().relative_to(root_path)))
                        target_rid = root_id
                    except ValueError:
                        target_rid = self._ensure_watch_root_locked(matched_path.parent)
                        rel = matched_path.name
                    clip["root_id"] = target_rid
                    clip["rel_path"] = rel
                    clip["file_name"] = matched_path.name
                    clip["missing"] = False
                    details.append(
                        {"clip_id": clip_id, "new_path": str(matched_path).replace("\\", "/")}
                    )
                self._sort_clips_inplace(self._db)
                self._save_db_locked()
            remaining = sum(1 for c in self._db["clips"] if c.get("missing"))

        return {"matched": len(details), "remaining_missing": remaining, "details": details}

    def remove_watch_root(self, root_id: str, remove_clips: bool = False) -> dict[str, Any]:
        with self._lock:
            before = len(self._db["watch_roots"])
            self._db["watch_roots"] = [r for r in self._db["watch_roots"] if r["id"] != root_id]
            if len(self._db["watch_roots"]) == before:
                raise KeyError(f"未找到目录: {root_id}")
            removed_clips = 0
            if remove_clips:
                prev = len(self._db["clips"])
                self._db["clips"] = [c for c in self._db["clips"] if c["root_id"] != root_id]
                removed_clips = prev - len(self._db["clips"])
            self._save_db_locked()
            return {"root_id": root_id, "removed_clips": removed_clips}

    # ---------- 字幕状态与分表读写 ----------

    def set_transcript_state(
        self,
        clip_id: str,
        status: str,
        language: str = "",
        transcript_path: str = "",
    ) -> dict[str, Any] | None:
        with self._lock:
            for c in self._db["clips"]:
                if c["id"] == clip_id:
                    c["transcript_status"] = status
                    if language is not None:
                        c["transcript_lang"] = language
                    if transcript_path is not None:
                        c["transcript_path"] = transcript_path
                    self._save_db_locked()
                    return self._enrich_clip_view(c)
            return None

    def save_transcript(self, clip_id: str, language: str, segments: list[dict[str, Any]]) -> str:
        rel_path = f"transcripts/{clip_id}.json"
        abs_path = get_transcripts_dir() / f"{clip_id}.json"
        atomic_write_json(
            abs_path,
            {"clip_id": clip_id, "language": language, "segments": segments},
        )
        status = "done" if segments else "no_speech"
        self.set_transcript_state(
            clip_id,
            status=status,
            language=language,
            transcript_path=rel_path if segments else "",
        )
        self.upsert_transcripts_db(clip_id, language, segments)
        return rel_path

    def _build_transcript_entry_locked(
        self, clip_id: str, language: str, segments: list[dict[str, Any]]
    ) -> dict[str, Any] | None:
        lines: list[str] = []
        is_zh_src = language.lower().startswith("zh")
        for s in segments:
            text = str(s.get("text", "")).strip()
            zh = str(s.get("zh", "")).strip()
            if not text and not zh:
                continue
            start = round(float(s.get("start", 0.0)), 2)
            end = round(float(s.get("end", 0.0)), 2)
            if is_zh_src or not text or text == zh:
                body = zh or text
            elif zh:
                body = f"{zh} | {text}"
            else:
                body = text
            lines.append(f"[{start}-{end}] {body}")
        if not lines:
            return None
        clip = next((c for c in self._db["clips"] if c["id"] == clip_id), None)
        return {
            "file": clip["file_name"] if clip else "",
            "lang": language,
            "lines": lines,
        }

    def upsert_transcripts_db(
        self, clip_id: str, language: str, segments: list[dict[str, Any]]
    ) -> None:
        with self._lock:
            tdb_path = get_transcripts_db_path()
            if tdb_path.exists():
                try:
                    with open(tdb_path, "r", encoding="utf-8") as f:
                        tdb = json.load(f)
                except Exception:
                    tdb = {"version": 2, "clips": {}}
            else:
                tdb = {"version": 2, "clips": {}}
            tdb["version"] = 2
            tdb.setdefault("clips", {})
            entry = self._build_transcript_entry_locked(clip_id, language, segments)
            if entry is None:
                tdb["clips"].pop(clip_id, None)
            else:
                tdb["clips"][clip_id] = entry
            atomic_write_json(tdb_path, tdb)

    def rebuild_transcripts_db(self) -> dict[str, Any]:
        with self._lock:
            clips_map: dict[str, Any] = {}
            t_dir = get_transcripts_dir()
            if t_dir.exists():
                for clip in self._db["clips"]:
                    cid = clip["id"]
                    fp = t_dir / f"{cid}.json"
                    if not fp.is_file():
                        continue
                    try:
                        with open(fp, "r", encoding="utf-8") as f:
                            data = json.load(f)
                    except Exception:
                        continue
                    entry = self._build_transcript_entry_locked(
                        cid,
                        str(data.get("language") or ""),
                        list(data.get("segments") or []),
                    )
                    if entry is not None:
                        clips_map[cid] = entry
            atomic_write_json(get_transcripts_db_path(), {"version": 2, "clips": clips_map})
            return {"path": str(get_transcripts_db_path()).replace("\\", "/"), "count": len(clips_map)}

    def get_transcript(self, clip_id: str) -> dict[str, Any] | None:
        abs_path = get_transcripts_dir() / f"{clip_id}.json"
        if not abs_path.exists():
            return None
        try:
            with open(abs_path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return None

    def search_transcripts(self, query: str) -> dict[str, list[dict[str, Any]]]:
        q = query.strip().lower()
        if not q:
            return {}
        matches: dict[str, list[dict[str, Any]]] = {}
        t_dir = get_transcripts_dir()
        if not t_dir.exists():
            return {}
        for fp in t_dir.glob("*.json"):
            try:
                with open(fp, "r", encoding="utf-8") as f:
                    data = json.load(f)
            except Exception:
                continue
            cid = data.get("clip_id") or fp.stem
            hits: list[dict[str, Any]] = []
            for seg in data.get("segments", []):
                text = str(seg.get("text", ""))
                zh = str(seg.get("zh", ""))
                if q in text.lower() or q in zh.lower():
                    hits.append(
                        {
                            "id": seg.get("id", 0),
                            "start": seg.get("start", 0.0),
                            "end": seg.get("end", 0.0),
                            "text": text,
                            "zh": zh,
                        }
                    )
                    if len(hits) >= 3:
                        break
            if hits:
                matches[cid] = hits
        return matches

    # ---------- 快捷键与系统设置 ----------

    def get_settings(self) -> dict[str, Any]:
        with self._lock:
            return copy.deepcopy(self._settings)

    def update_settings(self, new_settings: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._settings = _deep_merge(get_default_settings(), new_settings)
            self._save_settings_locked()
            return copy.deepcopy(self._settings)

    def reset_settings(self) -> dict[str, Any]:
        with self._lock:
            self._settings = get_default_settings()
            self._save_settings_locked()
            return copy.deepcopy(self._settings)
