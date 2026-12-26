"""StorageAdapter 抽象与本地纯文本多画布实现（自动迁移旧版 timeline.json）"""
from __future__ import annotations

from pathlib import Path
import json
import os
import re
import shutil
import uuid
from typing import Any

from filelock import FileLock

from . import config
from .models import (
    Block,
    ProjectMeta,
    TimelineDoc,
    build_agent_guide,
    heal_timeline_dict,
    is_locked_content_modified,
    new_id,
    now_iso,
)

SLUG_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_\-]{0,63}$")


def sanitize_slug(raw: str, prefix: str = "item") -> str:
    s = re.sub(r"[^a-zA-Z0-9_\-]+", "_", raw.strip()).strip("_-").lower()
    if not s:
        s = f"{prefix}_{uuid.uuid4().hex[:6]}"
    return s[:64]


def _atomic_write_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    content = json.dumps(data, ensure_ascii=False, indent=2)
    with open(tmp_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(content)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp_path, path)


def default_sfx_library() -> dict[str, Any]:
    return {
        "schema_version": "1.0",
        "updated_at": now_iso(),
        "groups": [
            {
                "name": "转场气口",
                "items": [
                    {
                        "id": "sfx_whoosh_soft",
                        "short_label": "轻风扫过",
                        "ai_desc": "柔和低频空气感转场扫过声，0.5s，干净无杂音",
                        "sfx_file_path": "",
                    },
                    {
                        "id": "sfx_riser_short",
                        "short_label": "短促上扬",
                        "ai_desc": "1秒内克制的合成器情绪上扬铺垫，自然衔接到下一镜",
                        "sfx_file_path": "",
                    },
                ],
            },
            {
                "name": "UI / 机械",
                "items": [
                    {
                        "id": "sfx_mech_click",
                        "short_label": "机械咔哒",
                        "ai_desc": "清脆干脆的机械微动按键声，短促无尾音",
                        "sfx_file_path": "",
                    },
                    {
                        "id": "sfx_paper_flip",
                        "short_label": "翻页轻响",
                        "ai_desc": "近距离拾音的哑光纸张快速翻页声，自然温润",
                        "sfx_file_path": "",
                    },
                ],
            },
            {
                "name": "情绪重音",
                "items": [
                    {
                        "id": "sfx_sub_hit",
                        "short_label": "低频定音",
                        "ai_desc": "克制厚实的低频 sub bass 点刹重音，余韵不超过 0.8s",
                        "sfx_file_path": "",
                    },
                    {
                        "id": "sfx_ping_clear",
                        "short_label": "清亮提示",
                        "ai_desc": "清澈克制的玻璃感泛音叮声，用于点出关键结论",
                        "sfx_file_path": "",
                    },
                ],
            },
        ],
    }


def build_demo_blocks() -> list[dict[str, Any]]:
    return [
        {
            "id": "blk_a_001",
            "track": "a_roll",
            "lane": 0,
            "start_sec": 0.0,
            "end_sec": 7.2,
            "text": "这期聊聊为什么我觉得，**文本**才是人类唯一不需要借助工具就能输出的信息。",
            "tags": [],
            "locked": False,
            "anchor": None,
            "payload": {"cpm": 275},
        },
        {
            "id": "blk_a_002",
            "track": "a_roll",
            "lane": 0,
            "start_sec": 9.0,
            "end_sec": 17.5,
            "text": "以前写分镜总是在画表、拉轨道里打转；现在把节奏摊开成一条竖向纸带，改结构就像改提纲一样顺。",
            "tags": [],
            "locked": False,
            "anchor": None,
            "payload": {"cpm": 335},
        },
        {
            "id": "blk_a_003",
            "track": "a_roll",
            "lane": 0,
            "start_sec": 19.0,
            "end_sec": 29.0,
            "text": "最关键的是，每一个画面、情绪转折和音效，都用纯文本留在原地——人能一眼看穿，Agent 也能精准读写。",
            "tags": [],
            "locked": False,
            "anchor": None,
            "payload": {"cpm": 275},
        },
        {
            "id": "blk_b_001",
            "track": "b_roll",
            "lane": 0,
            "start_sec": 0.0,
            "end_sec": 9.5,
            "text": "特写机械键盘打字切俯拍工作台（周二拍的推轨空镜）",
            "tags": ["实拍"],
            "locked": True,
            "anchor": {
                "mode": "span",
                "start_ref": {"block_id": "blk_a_001", "edge": "start", "offset_sec": 0.0},
                "end_ref": {"block_id": "blk_a_001", "edge": "end", "offset_sec": 2.3},
            },
            "payload": {
                "category": "actual",
                "shot_kind": "live_action",
                "render_mode": None,
                "media_links": [
                    {
                        "asset_id": "clip_042",
                        "file_path": "202612/C0042.MP4",
                        "source_in": "00:12.5",
                        "source_out": "00:22.0",
                        "lock_level": "strict",
                        "status": "ok",
                    }
                ],
            },
        },
        {
            "id": "blk_b_003",
            "track": "b_roll",
            "lane": 0,
            "start_sec": 18.0,
            "end_sec": 28.0,
            "text": "老照片对比今日工作台（微推镜头，2024 年手绘草图笔记）",
            "tags": ["照片"],
            "locked": False,
            "anchor": None,
            "payload": {
                "category": "actual",
                "shot_kind": "photo",
                "render_mode": "ken_burns",
                "media_links": [],
            },
        },
        {
            "id": "blk_m_001",
            "track": "music",
            "lane": 0,
            "start_sec": 0.0,
            "end_sec": 34.0,
            "text": "轻快干脆的独立电子节拍，开头留白铺垫，结论处利落推进",
            "tags": ["AI 配乐"],
            "locked": False,
            "anchor": None,
            "payload": {
                "is_transition": False,
                "chapter_name": "01 开场引入",
                "source_mode": "ai_gen",
                "audio_file_path": "",
                "emotion_nodes": [
                    {"id": "en_01", "offset_sec": 0.0, "energy": 0.5, "label": "前奏铺垫", "anchor_ref": None},
                    {
                        "id": "en_02",
                        "offset_sec": 7.2,
                        "energy": 0.5,
                        "label": "鼓点进",
                        "anchor_ref": {"block_id": "blk_a_001", "edge": "end", "offset_sec": 0.0},
                    },
                    {"id": "en_03", "offset_sec": 19.0, "energy": 0.5, "label": "结论抬升", "anchor_ref": None},
                    {"id": "en_04", "offset_sec": 30.0, "energy": 0.5, "label": "收束留白", "anchor_ref": None},
                ],
            },
        },
        {
            "id": "blk_m_tr01",
            "track": "music",
            "lane": 0,
            "start_sec": 34.0,
            "end_sec": 36.5,
            "text": "2.5s 交叉淡化，平滑切入下一章节",
            "tags": ["音乐转场"],
            "locked": False,
            "anchor": None,
            "payload": {"is_transition": True},
        },
        {
            "id": "blk_s_001",
            "track": "sfx",
            "lane": 0,
            "start_sec": 7.2,
            "end_sec": 9.8,
            "text": "机械咔哒：清脆干脆的机械微动按键声，短促无尾音，配合切镜落点。",
            "tags": ["机械咔哒"],
            "locked": False,
            "anchor": {
                "mode": "point",
                "start_ref": {"block_id": "blk_a_001", "edge": "end", "offset_sec": 0.0},
                "end_ref": None,
            },
            "payload": {"sfx_group": "UI / 机械", "short_label": "机械咔哒"},
        },
        {
            "id": "blk_n_001",
            "track": "notes",
            "lane": 0,
            "start_sec": 0.0,
            "end_sec": 7.2,
            "text": "这里情绪先压住，让核心词“文本”砸稳。",
            "tags": ["创作意图"],
            "locked": False,
            "anchor": None,
            "payload": {"note_kind": "intent", "author": "human"},
        },
        {
            "id": "blk_n_002",
            "track": "notes",
            "lane": 0,
            "start_sec": 19.0,
            "end_sec": 26.5,
            "text": "第二版可以把这里的画面切得更利落一点。",
            "tags": ["修改批注"],
            "locked": False,
            "anchor": None,
            "payload": {"note_kind": "review", "author": "human"},
        },
    ]


class ConflictError(Exception):
    def __init__(self, current_rev: int, expected_rev: int):
        super().__init__(f"版本冲突：当前 rev={current_rev}，请求 expected_rev={expected_rev}")
        self.current_rev = current_rev
        self.expected_rev = expected_rev


class LockedViolationError(Exception):
    def __init__(self, locked_ids: list[str]):
        super().__init__(f"禁止修改或删除被锁定的卡片：{', '.join(locked_ids)}")
        self.locked_ids = locked_ids


class LocalFileStorage:
    def __init__(self, workspace_dir: Path | None = None):
        self.workspace_dir = (workspace_dir or config.WORKSPACE_DIR).resolve()
        self.projects_dir = self.workspace_dir / "projects"
        self.trash_dir = self.workspace_dir / ".trash"
        self.sfx_path = self.workspace_dir / "sfx_library.json"
        self.config_path = self.workspace_dir / "workspace_config.json"

    def _project_dir(self, slug: str) -> Path:
        if not SLUG_RE.match(slug):
            raise ValueError(f"非法项目 slug: {slug}")
        return self.projects_dir / slug

    def _canvases_dir(self, slug: str) -> Path:
        return self._project_dir(slug) / "canvases"

    def _project_meta_path(self, slug: str) -> Path:
        return self._project_dir(slug) / "project.json"

    def _canvas_path(self, slug: str, canvas_slug: str) -> Path:
        if not SLUG_RE.match(canvas_slug):
            raise ValueError(f"非法画布 canvas_slug: {canvas_slug}")
        return self._canvases_dir(slug) / f"{canvas_slug}.json"

    def _lock(self, slug: str) -> FileLock:
        p = self._project_dir(slug)
        p.mkdir(parents=True, exist_ok=True)
        return FileLock(str(p / ".project.lock"), timeout=10)

    def _snapshot_history(self, slug: str, canvas_slug: str, current_doc: dict[str, Any]) -> None:
        history_dir = self._project_dir(slug) / ".history"
        history_dir.mkdir(parents=True, exist_ok=True)
        rev = current_doc.get("rev", 0)
        ts = now_iso().replace(":", "").replace("+", "_")
        snap_path = history_dir / f"{canvas_slug}_rev_{rev:05d}_{ts}.json"
        _atomic_write_json(snap_path, current_doc)
        snaps = sorted(history_dir.glob("*.json"))
        if len(snaps) > 40:
            for old in snaps[: len(snaps) - 40]:
                old.unlink(missing_ok=True)

    def _migrate_legacy_project_if_needed(self, proj_dir: Path) -> None:
        """无感迁移旧版根目录 timeline.json -> project.json + canvases/main.json"""
        legacy_path = proj_dir / "timeline.json"
        canvases_dir = proj_dir / "canvases"
        if legacy_path.exists() and not canvases_dir.exists():
            try:
                raw = json.loads(legacy_path.read_text(encoding="utf-8"))
                meta = raw.get("project_meta") or {"slug": proj_dir.name, "title": proj_dir.name}
                meta["slug"] = proj_dir.name
                _atomic_write_json(proj_dir / "project.json", meta)

                canvases_dir.mkdir(parents=True, exist_ok=True)
                raw["canvas_slug"] = "main"
                raw["canvas_title"] = "主画布"
                healed, _ = heal_timeline_dict(raw, config.BACKEND_PORT)
                _atomic_write_json(canvases_dir / "main.json", healed)

                hist = proj_dir / ".history"
                hist.mkdir(parents=True, exist_ok=True)
                shutil.move(str(legacy_path), str(hist / f"migrated_legacy_timeline_{now_iso().replace(':', '')}.json"))
            except Exception:
                pass

    def ensure_initialized(self) -> None:
        self.projects_dir.mkdir(parents=True, exist_ok=True)
        self.trash_dir.mkdir(parents=True, exist_ok=True)
        if not self.config_path.exists():
            _atomic_write_json(
                self.config_path,
                {
                    "schema_version": "2.0",
                    "default_cpm": 335,
                    "default_px_per_sec": 18,
                    "updated_at": now_iso(),
                },
            )
        if not self.sfx_path.exists():
            _atomic_write_json(self.sfx_path, default_sfx_library())

        # 自动迁移所有旧版项目
        for p in self.projects_dir.iterdir():
            if p.is_dir():
                self._migrate_legacy_project_if_needed(p)

        # 若没有任何有效项目，创建默认示例项目
        has_any = any(
            p.is_dir() and (p / "canvases").exists() and any((p / "canvases").glob("*.json"))
            for p in self.projects_dir.iterdir()
        )
        if not has_any:
            demo_dir = self.projects_dir / "202612_demo"
            (demo_dir / "canvases").mkdir(parents=True, exist_ok=True)
            (demo_dir / "exports").mkdir(parents=True, exist_ok=True)
            (demo_dir / ".history").mkdir(parents=True, exist_ok=True)
            meta = ProjectMeta(
                id="proj_demo_001",
                slug="202612_demo",
                title="示例：文本与工具",
                global_style_note="克制、清爽呼吸感，主干稳住语速，画面与情绪留白推进。",
                media_library_ref={
                    "enabled": True,
                    "project_key": "202612_demo",
                    "root_dir": "",
                    "media_db_path": "",
                    "transcripts_db_path": "",
                    "context_path": "",
                    "skill_path": "",
                },
            ).model_dump(mode="json")
            _atomic_write_json(demo_dir / "project.json", meta)
            (demo_dir / "raw_script.md").write_text(
                "# 示例口播原稿\n\n这期聊聊为什么我觉得，文本才是人类唯一不需要借助工具就能输出的信息。\n",
                encoding="utf-8",
            )
            doc = {
                "schema_version": "2.0",
                "canvas_slug": "main",
                "canvas_title": "主画布",
                "rev": 1,
                "last_writer": "system",
                "last_write_id": str(uuid.uuid4()),
                "updated_at": now_iso(),
                "_agent_guide": build_agent_guide(config.BACKEND_PORT),
                "project_meta": meta,
                "blocks": build_demo_blocks(),
            }
            _atomic_write_json(demo_dir / "canvases" / "main.json", doc)

    def _read_project_meta(self, slug: str) -> dict[str, Any]:
        pdir = self._project_dir(slug)
        self._migrate_legacy_project_if_needed(pdir)
        mpath = self._project_meta_path(slug)
        if mpath.exists():
            return json.loads(mpath.read_text(encoding="utf-8"))
        # 容错回退
        return ProjectMeta(slug=slug, title=slug).model_dump(mode="json")

    def resolve_default_canvas(self, slug: str) -> str:
        pdir = self._project_dir(slug)
        if not pdir.exists():
            raise FileNotFoundError(f"项目不存在: {slug}")
        self._migrate_legacy_project_if_needed(pdir)
        cdir = self._canvases_dir(slug)
        if (cdir / "main.json").exists():
            return "main"
        files = sorted(cdir.glob("*.json"))
        if files:
            return files[0].stem
        raise FileNotFoundError(f"项目 {slug} 下尚无任何画布")

    def list_projects(self) -> list[dict[str, Any]]:
        self.ensure_initialized()
        items: list[dict[str, Any]] = []
        for p in sorted(self.projects_dir.iterdir()):
            if not p.is_dir():
                continue
            self._migrate_legacy_project_if_needed(p)
            cdir = p / "canvases"
            if not cdir.exists():
                continue
            meta = self._read_project_meta(p.name)
            canvases: list[dict[str, Any]] = []
            latest_ts = ""
            for cf in sorted(cdir.glob("*.json")):
                try:
                    raw = json.loads(cf.read_text(encoding="utf-8"))
                    u_at = raw.get("updated_at", "")
                    if u_at > latest_ts:
                        latest_ts = u_at
                    canvases.append(
                        {
                            "canvas_slug": cf.stem,
                            "title": raw.get("canvas_title") or cf.stem,
                            "block_count": len(raw.get("blocks", [])),
                            "rev": raw.get("rev", 1),
                            "updated_at": u_at,
                        }
                    )
                except Exception:
                    continue
            # main 置顶，其余按名称稳定排序
            canvases.sort(key=lambda c: (0 if c["canvas_slug"] == "main" else 1, c["canvas_slug"]))
            items.append(
                {
                    "slug": p.name,
                    "title": meta.get("title", p.name),
                    "status": meta.get("status", "draft"),
                    "rev": canvases[0]["rev"] if canvases else 1,
                    "updated_at": latest_ts or now_iso(),
                    "block_count": sum(c["block_count"] for c in canvases),
                    "canvases": canvases,
                }
            )
        items.sort(key=lambda x: x.get("updated_at", ""), reverse=True)
        return items

    def create_project(
        self,
        title: str,
        slug: str | None = None,
        clone_from: str | None = None,
        media_library_ref: dict[str, Any] | None = None,
        raw_script: str | None = None,
    ) -> dict[str, Any]:
        self.ensure_initialized()
        final_slug = sanitize_slug(slug or title, prefix="proj")
        base_slug = final_slug
        counter = 2
        while (self.projects_dir / final_slug).exists():
            final_slug = f"{base_slug}_{counter}"
            counter += 1

        proj_dir = self.projects_dir / final_slug
        (proj_dir / "canvases").mkdir(parents=True, exist_ok=True)
        (proj_dir / "exports").mkdir(parents=True, exist_ok=True)
        (proj_dir / ".history").mkdir(parents=True, exist_ok=True)

        if clone_from:
            src_meta = self._read_project_meta(clone_from)
            meta = json.loads(json.dumps(src_meta))
            meta["id"] = new_id("proj")
            meta["slug"] = final_slug
            meta["title"] = title
            meta["status"] = "draft"
            meta.setdefault("media_library_ref", {})["project_key"] = final_slug
            _atomic_write_json(proj_dir / "project.json", meta)
            src_cdir = self._canvases_dir(clone_from)
            first_doc = None
            for cf in sorted(src_cdir.glob("*.json")):
                cdoc = json.loads(cf.read_text(encoding="utf-8"))
                cdoc["rev"] = 1
                cdoc["project_meta"] = meta
                cdoc["updated_at"] = now_iso()
                _atomic_write_json(proj_dir / "canvases" / cf.name, cdoc)
                if first_doc is None:
                    first_doc = cdoc
            return first_doc or self.create_canvas(final_slug, "主画布", "main")

        meta = ProjectMeta(
            slug=final_slug,
            title=title,
            media_library_ref={
                "enabled": True,
                "project_key": final_slug,
                "root_dir": "",
                "media_db_path": "",
                "transcripts_db_path": "",
                "context_path": "",
                "skill_path": "",
            },
        ).model_dump(mode="json")
        if media_library_ref:
            meta.setdefault("media_library_ref", {}).update(media_library_ref)
            meta["media_library_ref"].setdefault("project_key", final_slug)

        _atomic_write_json(proj_dir / "project.json", meta)
        if raw_script is not None:
            (proj_dir / "raw_script.md").write_text(raw_script, encoding="utf-8")

        return self.create_canvas(final_slug, title="主画布", canvas_slug="main")

    def create_canvas(
        self,
        slug: str,
        title: str = "新画布",
        canvas_slug: str | None = None,
        clone_from: str | None = None,
    ) -> dict[str, Any]:
        pdir = self._project_dir(slug)
        if not pdir.exists():
            raise FileNotFoundError(f"项目不存在: {slug}")
        self._migrate_legacy_project_if_needed(pdir)

        cdir = self._canvases_dir(slug)
        cdir.mkdir(parents=True, exist_ok=True)
        cslug = sanitize_slug(canvas_slug or title, prefix="canvas")
        base = cslug
        idx = 2
        while (cdir / f"{cslug}.json").exists():
            cslug = f"{base}_{idx}"
            idx += 1

        meta = self._read_project_meta(slug)
        blocks: list[dict[str, Any]] = []
        if clone_from:
            src = self.read_timeline(slug, clone_from)
            blocks = json.loads(json.dumps(src.get("blocks", [])))

        doc = {
            "schema_version": "2.0",
            "canvas_slug": cslug,
            "canvas_title": title.strip() or cslug,
            "rev": 1,
            "last_writer": "ui",
            "last_write_id": str(uuid.uuid4()),
            "updated_at": now_iso(),
            "_agent_guide": build_agent_guide(config.BACKEND_PORT),
            "project_meta": meta,
            "blocks": blocks,
        }
        healed, _ = heal_timeline_dict(doc, config.BACKEND_PORT)
        with self._lock(slug):
            _atomic_write_json(cdir / f"{cslug}.json", healed)
        return healed

    def rename_canvas(self, slug: str, canvas_slug: str, new_title: str) -> dict[str, Any]:
        cpath = self._canvas_path(slug, canvas_slug)
        if not cpath.exists():
            raise FileNotFoundError(f"画布不存在: {slug}/{canvas_slug}")
        with self._lock(slug):
            doc = json.loads(cpath.read_text(encoding="utf-8"))
            doc["canvas_title"] = new_title.strip() or canvas_slug
            doc["rev"] = int(doc.get("rev", 1)) + 1
            doc["last_writer"] = "ui"
            doc["last_write_id"] = str(uuid.uuid4())
            doc["updated_at"] = now_iso()
            _atomic_write_json(cpath, doc)
            return doc

    def delete_canvas(self, slug: str, canvas_slug: str) -> dict[str, Any]:
        cpath = self._canvas_path(slug, canvas_slug)
        if not cpath.exists():
            raise FileNotFoundError(f"画布不存在: {slug}/{canvas_slug}")
        self.trash_dir.mkdir(parents=True, exist_ok=True)
        ts = now_iso().replace(":", "").replace("+", "_")
        trash_name = f"canvas__{slug}__{canvas_slug}__{ts}.json"
        dst = self.trash_dir / trash_name
        shutil.move(str(cpath), str(dst))
        return {"ok": True, "kind": "canvas", "slug": slug, "canvas_slug": canvas_slug, "trash_id": trash_name}

    def read_timeline(self, slug: str, canvas_slug: str | None = None) -> dict[str, Any]:
        cslug = canvas_slug or self.resolve_default_canvas(slug)
        cpath = self._canvas_path(slug, cslug)
        if not cpath.exists():
            raise FileNotFoundError(f"画布不存在: {slug}/{cslug}")
        with self._lock(slug):
            raw = json.loads(cpath.read_text(encoding="utf-8"))
            meta = self._read_project_meta(slug)
        raw["canvas_slug"] = cslug
        raw.setdefault("canvas_title", cslug)
        raw["project_meta"] = {**meta, **(raw.get("project_meta") or {}), "slug": slug}
        healed, _ = heal_timeline_dict(raw, config.BACKEND_PORT)
        return healed

    def update_meta(self, slug: str, meta_patch: dict[str, Any]) -> dict[str, Any]:
        pdir = self._project_dir(slug)
        if not pdir.exists():
            raise FileNotFoundError(f"项目不存在: {slug}")
        self._migrate_legacy_project_if_needed(pdir)
        with self._lock(slug):
            meta = self._read_project_meta(slug)
            for k, v in meta_patch.items():
                if isinstance(v, dict) and isinstance(meta.get(k), dict):
                    meta[k].update(v)
                else:
                    meta[k] = v
            meta["slug"] = slug
            _atomic_write_json(self._project_meta_path(slug), meta)

            # 同步更新下属所有画布里的 project_meta
            for cf in self._canvases_dir(slug).glob("*.json"):
                try:
                    cdoc = json.loads(cf.read_text(encoding="utf-8"))
                    cdoc["project_meta"] = meta
                    _atomic_write_json(cf, cdoc)
                except Exception:
                    continue
        return {"project_meta": meta, "rev": 1}

    def delete_project(self, slug: str, mode: str = "trash") -> dict[str, Any]:
        proj_dir = self._project_dir(slug)
        if not proj_dir.exists():
            raise FileNotFoundError(f"项目不存在: {slug}")
        if mode == "unlink":
            self.update_meta(slug, {"status": "archived"})
            return {"ok": True, "mode": "unlink", "slug": slug}
        self.trash_dir.mkdir(parents=True, exist_ok=True)
        ts = now_iso().replace(":", "").replace("+", "_")
        trash_name = f"project__{slug}__{ts}"
        dst = self.trash_dir / trash_name
        shutil.move(str(proj_dir), str(dst))
        return {"ok": True, "mode": "trash", "slug": slug, "trash_id": trash_name}

    def write_timeline(
        self,
        slug: str,
        doc: dict[str, Any],
        canvas_slug: str | None = None,
        expected_rev: int | None = None,
        enforce_lock: bool = True,
        writer: str = "ui",
    ) -> dict[str, Any]:
        cslug = canvas_slug or doc.get("canvas_slug") or self.resolve_default_canvas(slug)
        cpath = self._canvas_path(slug, cslug)
        if not cpath.exists():
            raise FileNotFoundError(f"画布不存在: {slug}/{cslug}")
        with self._lock(slug):
            cur = json.loads(cpath.read_text(encoding="utf-8"))
            cur_rev = int(cur.get("rev", 1))
            if expected_rev is not None and int(expected_rev) != cur_rev:
                raise ConflictError(cur_rev, int(expected_rev))

            if writer != "ui":
                self._snapshot_history(slug, cslug, cur)

            if enforce_lock and writer != "ui":
                cur_locked = {
                    b["id"]: b for b in cur.get("blocks", []) if isinstance(b, dict) and b.get("locked")
                }
                new_map = {
                    b["id"]: b for b in doc.get("blocks", []) if isinstance(b, dict) and b.get("id")
                }
                violations: list[str] = []
                for bid, old_b in cur_locked.items():
                    if bid not in new_map or is_locked_content_modified(old_b, new_map[bid]):
                        violations.append(bid)
                if violations:
                    raise LockedViolationError(violations)

            next_doc = dict(doc)
            next_doc["canvas_slug"] = cslug
            next_doc["canvas_title"] = doc.get("canvas_title") or cur.get("canvas_title") or cslug
            next_doc["rev"] = cur_rev + 1
            next_doc["last_writer"] = writer
            next_doc["last_write_id"] = doc.get("last_write_id") or str(uuid.uuid4())
            next_doc["updated_at"] = now_iso()
            next_doc.setdefault("project_meta", {})["slug"] = slug

            healed, fixes = heal_timeline_dict(next_doc, config.BACKEND_PORT)
            TimelineDoc.model_validate(healed)
            _atomic_write_json(cpath, healed)
            return {"doc": healed, "auto_fixed": fixes}

    def patch_timeline(
        self,
        slug: str,
        expected_rev: int | None,
        writer: str,
        summary: str,
        ops: list[dict[str, Any]],
        canvas_slug: str | None = None,
    ) -> dict[str, Any]:
        cslug = canvas_slug or self.resolve_default_canvas(slug)
        cpath = self._canvas_path(slug, cslug)
        if not cpath.exists():
            raise FileNotFoundError(f"画布不存在: {slug}/{cslug}")
        with self._lock(slug):
            cur = json.loads(cpath.read_text(encoding="utf-8"))
            cur_rev = int(cur.get("rev", 1))
            if expected_rev is not None and int(expected_rev) != cur_rev:
                raise ConflictError(cur_rev, int(expected_rev))

            if writer != "ui":
                self._snapshot_history(slug, cslug, cur)

            blocks: list[dict[str, Any]] = list(cur.get("blocks", []))
            block_idx = {b["id"]: i for i, b in enumerate(blocks) if isinstance(b, dict) and b.get("id")}
            skipped_locked: list[str] = []
            applied_count = 0

            for op_obj in ops:
                op = op_obj.get("op")
                if op == "upsert_block":
                    raw_b = op_obj.get("block") or {}
                    bid = raw_b.get("id")
                    if bid and bid in block_idx:
                        existing = blocks[block_idx[bid]]
                        if existing.get("locked") and is_locked_content_modified(existing, {**existing, **raw_b}):
                            skipped_locked.append(bid)
                            continue
                        merged = {**existing, **raw_b}
                        blocks[block_idx[bid]] = Block.model_validate(merged).model_dump(mode="json")
                    else:
                        new_b = Block.model_validate(raw_b).model_dump(mode="json")
                        blocks.append(new_b)
                        block_idx[new_b["id"]] = len(blocks) - 1
                    applied_count += 1

                elif op == "delete_block":
                    bid = op_obj.get("block_id")
                    if bid and bid in block_idx:
                        existing = blocks[block_idx[bid]]
                        if existing.get("locked"):
                            skipped_locked.append(bid)
                            continue
                        blocks[block_idx[bid]] = None
                        applied_count += 1

                elif op == "upsert_emotion_node":
                    bid = op_obj.get("block_id")
                    node = op_obj.get("node") or {}
                    if bid and bid in block_idx and blocks[block_idx[bid]] is not None:
                        existing = blocks[block_idx[bid]]
                        if existing.get("locked"):
                            skipped_locked.append(bid)
                            continue
                        nodes = existing.setdefault("payload", {}).setdefault("emotion_nodes", [])
                        nid = node.get("id") or new_id("en")
                        node["id"] = nid
                        found = False
                        for i, n in enumerate(nodes):
                            if n.get("id") == nid:
                                nodes[i] = {**n, **node}
                                found = True
                                break
                        if not found:
                            nodes.append(node)
                        nodes.sort(key=lambda x: float(x.get("offset_sec", 0.0)))
                        applied_count += 1

                elif op == "delete_emotion_node":
                    bid = op_obj.get("block_id")
                    nid = op_obj.get("node_id")
                    if bid and bid in block_idx and blocks[block_idx[bid]] is not None:
                        existing = blocks[block_idx[bid]]
                        if existing.get("locked"):
                            skipped_locked.append(bid)
                            continue
                        nodes = existing.setdefault("payload", {}).setdefault("emotion_nodes", [])
                        existing["payload"]["emotion_nodes"] = [n for n in nodes if n.get("id") != nid]
                        applied_count += 1

                elif op == "set_meta":
                    meta_patch = op_obj.get("meta") or {}
                    meta = cur.setdefault("project_meta", {})
                    for k, v in meta_patch.items():
                        if isinstance(v, dict) and isinstance(meta.get(k), dict):
                            meta[k].update(v)
                        else:
                            meta[k] = v
                    meta["slug"] = slug
                    _atomic_write_json(self._project_meta_path(slug), meta)
                    applied_count += 1

            cur["blocks"] = [b for b in blocks if b is not None]
            cur["rev"] = cur_rev + 1
            cur["last_writer"] = writer
            cur["last_write_id"] = str(uuid.uuid4())
            cur["updated_at"] = now_iso()

            healed, fixes = heal_timeline_dict(cur, config.BACKEND_PORT)
            TimelineDoc.model_validate(healed)
            _atomic_write_json(cpath, healed)
            return {
                "doc": healed,
                "applied_count": applied_count,
                "skipped_locked": skipped_locked,
                "auto_fixed": fixes,
                "summary": summary,
            }

    # --- 原始文稿 raw_script.md ---
    def read_raw_script(self, slug: str) -> str:
        p = self._project_dir(slug) / "raw_script.md"
        return p.read_text(encoding="utf-8") if p.exists() else ""

    def write_raw_script(self, slug: str, content: str) -> None:
        pdir = self._project_dir(slug)
        if not pdir.exists():
            raise FileNotFoundError(f"项目不存在: {slug}")
        (pdir / "raw_script.md").write_text(content, encoding="utf-8")

    # --- 历史快照列表与一键回滚 ---
    def list_history(self, slug: str) -> list[dict[str, Any]]:
        hdir = self._project_dir(slug) / ".history"
        if not hdir.exists():
            return []
        res: list[dict[str, Any]] = []
        for f in sorted(hdir.glob("*.json"), reverse=True)[:30]:
            try:
                raw = json.loads(f.read_text(encoding="utf-8"))
                res.append(
                    {
                        "filename": f.name,
                        "canvas_slug": raw.get("canvas_slug", "main"),
                        "canvas_title": raw.get("canvas_title", "主画布"),
                        "rev": raw.get("rev", 1),
                        "last_writer": raw.get("last_writer", "unknown"),
                        "updated_at": raw.get("updated_at", ""),
                        "block_count": len(raw.get("blocks", [])),
                    }
                )
            except Exception:
                continue
        return res

    def restore_history(self, slug: str, filename: str, target_canvas_slug: str | None = None) -> dict[str, Any]:
        hpath = (self._project_dir(slug) / ".history" / filename).resolve()
        if not hpath.exists() or hpath.parent != (self._project_dir(slug) / ".history").resolve():
            raise FileNotFoundError("历史快照不存在")
        snap = json.loads(hpath.read_text(encoding="utf-8"))
        cslug = target_canvas_slug or snap.get("canvas_slug") or self.resolve_default_canvas(slug)
        res = self.write_timeline(slug, snap, canvas_slug=cslug, expected_rev=None, enforce_lock=False, writer="history_restore")
        return res["doc"]

    # --- 回收站列表 / 恢复 / 彻底清理（严禁删外部媒体） ---
    def list_trash(self) -> list[dict[str, Any]]:
        self.ensure_initialized()
        items: list[dict[str, Any]] = []
        for p in sorted(self.trash_dir.iterdir(), reverse=True):
            name = p.name
            if p.is_dir() and name.startswith("project__"):
                parts = name.split("__")
                slug = parts[1] if len(parts) > 1 else name
                title = slug
                mp = p / "project.json"
                if mp.exists():
                    try:
                        title = json.loads(mp.read_text(encoding="utf-8")).get("title", slug)
                    except Exception:
                        pass
                items.append({"trash_id": name, "kind": "project", "slug": slug, "title": title})
            elif p.is_file() and name.startswith("canvas__") and name.endswith(".json"):
                parts = name[:-5].split("__")
                slug = parts[1] if len(parts) > 1 else ""
                cslug = parts[2] if len(parts) > 2 else ""
                title = cslug
                try:
                    title = json.loads(p.read_text(encoding="utf-8")).get("canvas_title", cslug)
                except Exception:
                    pass
                items.append({"trash_id": name, "kind": "canvas", "slug": slug, "canvas_slug": cslug, "title": title})
        return items

    def restore_trash(self, trash_id: str) -> dict[str, Any]:
        src = (self.trash_dir / trash_id).resolve()
        if not src.exists() or src.parent != self.trash_dir.resolve():
            raise FileNotFoundError("回收站条目不存在")
        if src.is_dir() and trash_id.startswith("project__"):
            parts = trash_id.split("__")
            slug = sanitize_slug(parts[1] if len(parts) > 1 else "restored")
            dst = self.projects_dir / slug
            idx = 2
            while dst.exists():
                dst = self.projects_dir / f"{slug}_{idx}"
                idx += 1
            shutil.move(str(src), str(dst))
            return {"ok": True, "kind": "project", "slug": dst.name}
        if src.is_file() and trash_id.startswith("canvas__"):
            parts = trash_id[:-5].split("__")
            slug = parts[1]
            cslug = parts[2]
            cdir = self._canvases_dir(slug)
            if not cdir.exists():
                raise ValueError(f"原项目 {slug} 不存在，请先恢复原项目")
            dst = cdir / f"{cslug}.json"
            idx = 2
            while dst.exists():
                dst = cdir / f"{cslug}_{idx}.json"
                idx += 1
            shutil.move(str(src), str(dst))
            return {"ok": True, "kind": "canvas", "slug": slug, "canvas_slug": dst.stem}
        raise ValueError("不支持的回收站条目格式")

    def purge_trash(self, trash_id: str) -> dict[str, Any]:
        src = (self.trash_dir / trash_id).resolve()
        if not src.exists() or src.parent != self.trash_dir.resolve():
            raise FileNotFoundError("回收站条目不存在")
        if src.is_dir():
            shutil.rmtree(src)
        else:
            src.unlink(missing_ok=True)
        return {"ok": True, "purged": trash_id}

    # --- 音效库 & 全局配置 ---
    def read_sfx_library(self) -> dict[str, Any]:
        self.ensure_initialized()
        with FileLock(str(self.workspace_dir / ".sfx.lock"), timeout=5):
            return json.loads(self.sfx_path.read_text(encoding="utf-8"))

    def save_sfx_library(self, lib: dict[str, Any]) -> dict[str, Any]:
        self.ensure_initialized()
        lib["updated_at"] = now_iso()
        with FileLock(str(self.workspace_dir / ".sfx.lock"), timeout=5):
            _atomic_write_json(self.sfx_path, lib)
            return lib

    def add_sfx_item(
        self, group_name: str, short_label: str, ai_desc: str, sfx_file_path: str = ""
    ) -> dict[str, Any]:
        self.ensure_initialized()
        with FileLock(str(self.workspace_dir / ".sfx.lock"), timeout=5):
            lib = json.loads(self.sfx_path.read_text(encoding="utf-8"))
            groups = lib.setdefault("groups", [])
            target = next((g for g in groups if g.get("name") == group_name), None)
            if target is None:
                target = {"name": group_name, "items": []}
                groups.append(target)
            item = {
                "id": new_id("sfx"),
                "short_label": short_label.strip(),
                "ai_desc": ai_desc.strip(),
                "sfx_file_path": sfx_file_path.strip(),
            }
            target.setdefault("items", []).append(item)
            lib["updated_at"] = now_iso()
            _atomic_write_json(self.sfx_path, lib)
            return {"item": item, "library": lib}

    def read_workspace_config(self) -> dict[str, Any]:
        self.ensure_initialized()
        return json.loads(self.config_path.read_text(encoding="utf-8"))

    def update_workspace_config(self, patch: dict[str, Any]) -> dict[str, Any]:
        cfg = self.read_workspace_config()
        cfg.update(patch)
        cfg["updated_at"] = now_iso()
        _atomic_write_json(self.config_path, cfg)
        return cfg

    def export_file(self, slug: str, filename: str, content: str) -> Path:
        exports_dir = self._project_dir(slug) / "exports"
        exports_dir.mkdir(parents=True, exist_ok=True)
        out = exports_dir / filename
        out.write_text(content, encoding="utf-8")
        return out


storage = LocalFileStorage()
