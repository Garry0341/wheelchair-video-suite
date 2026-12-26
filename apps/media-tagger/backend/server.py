"""MediaTagger 2.0 FastAPI 本地服务层（同构收敛契约）。"""

from __future__ import annotations

import asyncio
import mimetypes
import subprocess
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .agent_index import (
    _project_index_path,
    build_local_agent_prompt,
    copy_files_to_clipboard_cf_hdrop,
    read_all_ai_usage_rows,
)
from .asr_worker import ASRWorker
from .config import (
    APP_ROOT,
    get_agent_index_dir,
    get_data_dir,
    get_proxies_dir,
    get_sprites_dir,
    get_thumbs_dir,
)
from .events import event_bus
from .media import get_valid_sidecar_proxy, probe_duration_only
from .pipeline import MediaPipeline
from .store import MediaStore
from .watcher import LibraryWatcher


class ImportMediaRequest(BaseModel):
    paths: list[str]
    target_project_id: str | None = None
    allow_ignored: bool = False


class CreateProjectRequest(BaseModel):
    name: str
    brief: str = ""
    tag_steps: list[dict[str, Any]] | None = None


class ReorderProjectRequest(BaseModel):
    prev_project_id: str | None = None
    next_project_id: str | None = None


class AssignClipsProjectRequest(BaseModel):
    clip_ids: list[str]
    target_project_id: str = ""
    mode: str = "reference"  # reference | move | remove
    source_project_id: str | None = None


class TrashMoveRequest(BaseModel):
    clip_ids: list[str]
    mode: str = "unlink_only"  # physical_7d | unlink_only
    source_project_id: str | None = None


class TrashIdsRequest(BaseModel):
    trash_ids: list[str]
    bucket: str = "physical"


class RelinkRootRequest(BaseModel):
    root_id: str
    new_path: str


class RelinkFingerprintRequest(BaseModel):
    scan_dir: str


class AddGroupItemRequest(BaseModel):
    name: str
    desc: str = ""


class SavePresetRequest(BaseModel):
    name: str
    steps: list[dict[str, Any]]
    desc: str = ""


class RevealPathRequest(BaseModel):
    path: str


class AppRuntime:
    def __init__(self) -> None:
        self.store = MediaStore()
        self.pipeline = MediaPipeline(self.store)
        self.asr = ASRWorker(self.store)
        self.watcher = LibraryWatcher(self.store, self.on_clips_added)

    def on_clips_added(self, clips: list[dict[str, Any]]) -> None:
        for clip in clips:
            cid = clip["id"]
            self.pipeline.enqueue(cid, priority=10)
            self.asr.enqueue(cid, priority=10, force=False)

    def start_background(self) -> None:
        self.store.verify_all_links()
        self.store.rebuild_transcripts_db()
        self.pipeline.start()
        self.asr.start()
        self.watcher.start()
        self.pipeline.enqueue_all_incomplete()
        self.asr.enqueue_all_pending()

    def stop_background(self) -> None:
        self.watcher.stop()
        self.pipeline.stop()
        self.asr.stop()

    def ingest_paths(
        self,
        paths: list[str],
        target_project_id: str | None = None,
        allow_ignored: bool = False,
    ) -> dict[str, Any]:
        result = self.store.ingest_paths(
            paths, target_project_id=target_project_id, allow_ignored=allow_ignored
        )
        added = result.get("added") or []
        if result.get("added_roots"):
            self.watcher.sync_roots()
        if added or result.get("ignored_non_video", 0) > 0 or result.get("linked_existing", 0) > 0:
            if added:
                self.on_clips_added(added)
            event_bus.publish(
                "clips_added",
                {
                    "clips": added,
                    "linked_existing": result.get("linked_existing", 0),
                    "ignored_non_video": result.get("ignored_non_video", 0),
                    "source": "manual",
                },
            )
        return result


def _reveal_in_os(target: Path) -> None:
    if sys.platform == "win32":
        if target.is_dir():
            subprocess.Popen(["explorer", str(target)])
        else:
            subprocess.Popen(["explorer", "/select,", str(target)])
    elif sys.platform == "darwin":
        if target.is_dir():
            subprocess.Popen(["open", str(target)])
        else:
            subprocess.Popen(["open", "-R", str(target)])
    else:
        subprocess.Popen(["xdg-open", str(target if target.is_dir() else target.parent)])


def create_app(runtime: AppRuntime) -> FastAPI:
    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        event_bus.attach_loop(asyncio.get_running_loop())
        runtime.start_background()
        try:
            yield
        finally:
            runtime.stop_background()

    app = FastAPI(title="MediaTagger 2.0 Local API", lifespan=lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    def health() -> dict[str, Any]:
        return {
            "ok": True,
            "data_dir": str(get_data_dir()).replace("\\", "/"),
            "asr": runtime.asr.get_status(),
        }

    # ---------- 统一资产库快照与同构导入 ----------

    @app.get("/api/library")
    def get_library(verify: bool = False) -> dict[str, Any]:
        return runtime.store.get_library_snapshot(verify_missing=verify)

    @app.post("/api/library/ingest")
    def import_media(req: ImportMediaRequest) -> dict[str, Any]:
        return runtime.ingest_paths(
            req.paths,
            target_project_id=req.target_project_id,
            allow_ignored=req.allow_ignored,
        )

    @app.post("/api/library/verify")
    def verify_library() -> dict[str, Any]:
        res = runtime.store.verify_all_links()
        event_bus.publish("library_reloaded", {"reason": "verify"})
        return res

    @app.post("/api/library/relink/root")
    def relink_root(req: RelinkRootRequest) -> dict[str, Any]:
        try:
            res = runtime.store.relink_root(req.root_id, req.new_path)
        except (ValueError, KeyError) as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        runtime.watcher.sync_roots()
        runtime.pipeline.enqueue_all_incomplete()
        runtime.asr.enqueue_all_pending()
        event_bus.publish("library_reloaded", {"reason": "relink_root"})
        return res

    @app.post("/api/library/relink/fingerprint")
    def relink_fingerprint(req: RelinkFingerprintRequest) -> dict[str, Any]:
        try:
            res = runtime.store.relink_by_fingerprint(req.scan_dir, probe_duration_only)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        runtime.watcher.sync_roots()
        runtime.pipeline.enqueue_all_incomplete()
        runtime.asr.enqueue_all_pending()
        event_bus.publish("library_reloaded", {"reason": "relink_fingerprint"})
        return res

    @app.delete("/api/library/roots/{root_id}")
    def delete_watch_root(root_id: str, remove_clips: bool = False) -> dict[str, Any]:
        try:
            res = runtime.store.remove_watch_root(root_id, remove_clips=remove_clips)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc))
        runtime.watcher.sync_roots()
        event_bus.publish("library_reloaded", {"reason": "root_removed"})
        return res

    # ---------- 项目 CRUD 与单时间戳 sort_ts 排序 ----------

    @app.get("/api/projects")
    def list_projects() -> dict[str, Any]:
        return {"projects": runtime.store.get_projects()}

    @app.post("/api/projects")
    def create_project(req: CreateProjectRequest) -> dict[str, Any]:
        try:
            proj = runtime.store.create_project(req.name, req.brief, req.tag_steps)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        event_bus.publish("library_reloaded", {"reason": "project_created"})
        return {"project": proj, "projects": runtime.store.get_projects()}

    @app.patch("/api/projects/{project_id}")
    def patch_project(project_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            proj = runtime.store.update_project(project_id, payload)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc))
        event_bus.publish("library_reloaded", {"reason": "project_updated"})
        return {"project": proj, "projects": runtime.store.get_projects()}

    @app.delete("/api/projects/{project_id}")
    def delete_project(project_id: str) -> dict[str, Any]:
        try:
            res = runtime.store.delete_project(project_id)
        except (KeyError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        event_bus.publish("library_reloaded", {"reason": "project_deleted"})
        return res

    @app.post("/api/projects/{project_id}/reorder")
    def reorder_project(project_id: str, req: ReorderProjectRequest) -> dict[str, Any]:
        try:
            projs = runtime.store.reorder_project(
                project_id, req.prev_project_id, req.next_project_id
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc))
        event_bus.publish("library_reloaded", {"reason": "project_reordered"})
        return {"projects": projs}

    # ---------- 全局标签组词典与预设方案 ----------

    @app.get("/api/tag-groups")
    def get_tag_groups_doc() -> dict[str, Any]:
        return runtime.store.get_tag_groups_doc()

    @app.post("/api/tag-groups")
    def create_tag_group(payload: dict[str, Any]) -> dict[str, Any]:
        try:
            g = runtime.store.create_tag_group(payload)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        event_bus.publish("library_reloaded", {"reason": "tag_group_created"})
        return {"group": g, **runtime.store.get_tag_groups_doc()}

    @app.patch("/api/tag-groups/{group_id}")
    def patch_tag_group(group_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            g = runtime.store.update_tag_group(group_id, payload)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc))
        event_bus.publish("library_reloaded", {"reason": "tag_group_updated"})
        return {"group": g, **runtime.store.get_tag_groups_doc()}

    @app.delete("/api/tag-groups/{group_id}")
    def delete_tag_group(group_id: str) -> dict[str, Any]:
        try:
            res = runtime.store.delete_tag_group(group_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc))
        event_bus.publish("library_reloaded", {"reason": "tag_group_deleted"})
        return {**res, **runtime.store.get_tag_groups_doc()}

    @app.post("/api/tag-groups/{group_id}/items")
    def add_group_item(group_id: str, req: AddGroupItemRequest) -> dict[str, Any]:
        try:
            g = runtime.store.add_item_to_tag_group(group_id, req.name, req.desc)
        except (KeyError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        event_bus.publish("library_reloaded", {"reason": "tag_item_added"})
        return {"group": g, **runtime.store.get_tag_groups_doc()}

    @app.post("/api/tag-presets")
    def save_tag_preset(req: SavePresetRequest) -> dict[str, Any]:
        try:
            pr = runtime.store.save_tag_preset(req.name, req.steps, req.desc)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        return {"preset": pr, **runtime.store.get_tag_groups_doc()}

    @app.delete("/api/tag-presets/{preset_id}")
    def delete_tag_preset(preset_id: str) -> dict[str, Any]:
        res = runtime.store.delete_tag_preset(preset_id)
        return {**res, **runtime.store.get_tag_groups_doc()}

    # ---------- 素材打标与跨项目移动/引用 ----------

    @app.post("/api/clips/assign-project")
    def assign_clips_project(req: AssignClipsProjectRequest) -> dict[str, Any]:
        try:
            res = runtime.store.assign_clips_project(
                req.clip_ids,
                req.target_project_id,
                mode=req.mode,
                source_project_id=req.source_project_id,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc))
        event_bus.publish("library_reloaded", {"reason": "clips_assigned"})
        return res

    @app.patch("/api/clips/{clip_id}")
    def patch_clip(clip_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            updated = runtime.store.update_clip(clip_id, payload)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc))
        return {"clip": updated, "projects": runtime.store.get_projects()}

    @app.post("/api/clips/{clip_id}/prioritize")
    def prioritize_clip(clip_id: str) -> dict[str, Any]:
        clip = runtime.store.get_clip(clip_id)
        if not clip:
            raise HTTPException(status_code=404, detail="素材不存在")
        runtime.pipeline.prioritize(clip_id)
        runtime.asr.prioritize(clip_id, force=False)
        return {"ok": True, "clip_id": clip_id}

    @app.post("/api/clips/{clip_id}/retranscribe")
    def retranscribe_clip(clip_id: str) -> dict[str, Any]:
        clip = runtime.store.get_clip(clip_id)
        if not clip:
            raise HTTPException(status_code=404, detail="素材不存在")
        runtime.store.set_transcript_state(clip_id, status="pending")
        runtime.asr.prioritize(clip_id, force=True)
        return {"ok": True, "clip_id": clip_id}

    @app.post("/api/clips/{clip_id}/reveal")
    def reveal_clip(clip_id: str) -> dict[str, Any]:
        abs_path = runtime.store.get_clip_abs_path(clip_id)
        if abs_path is None or not abs_path.exists():
            raise HTTPException(status_code=404, detail="原文件不存在或已离线")
        try:
            _reveal_in_os(abs_path)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"打开文件管理器失败: {exc}")
        return {"ok": True, "path": str(abs_path)}

    @app.post("/api/reveal")
    def reveal_path(req: RevealPathRequest) -> dict[str, Any]:
        p = Path(req.path)
        if not p.exists():
            raise HTTPException(status_code=404, detail="路径不存在或已离线")
        try:
            _reveal_in_os(p)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"打开文件管理器失败: {exc}")
        return {"ok": True}

    # ---------- 双轨回收站 ----------

    @app.get("/api/trash")
    def get_trash() -> dict[str, Any]:
        return runtime.store.get_trash_snapshot()

    @app.post("/api/trash/move")
    def move_to_trash(req: TrashMoveRequest) -> dict[str, Any]:
        try:
            res = runtime.store.move_clips_to_trash(
                req.clip_ids, mode=req.mode, source_project_id=req.source_project_id
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        event_bus.publish("library_reloaded", {"reason": "trash_moved"})
        return res

    @app.post("/api/trash/restore")
    def restore_trash(req: TrashIdsRequest) -> dict[str, Any]:
        try:
            res = runtime.store.restore_trash_items(req.trash_ids, bucket=req.bucket)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        event_bus.publish("library_reloaded", {"reason": "trash_restored"})
        return res

    @app.post("/api/trash/delete-permanent")
    def delete_trash_permanent(req: TrashIdsRequest) -> dict[str, Any]:
        res = runtime.store.permanently_delete_physical_trash(req.trash_ids)
        event_bus.publish("library_reloaded", {"reason": "trash_deleted"})
        return res

    # ---------- 转写队列实时监控台 ----------

    @app.get("/api/asr/queue")
    def get_asr_queue() -> dict[str, Any]:
        return runtime.asr.get_queue_snapshot()

    @app.post("/api/asr/pause")
    def pause_asr() -> dict[str, Any]:
        return runtime.asr.pause()

    @app.post("/api/asr/resume")
    def resume_asr() -> dict[str, Any]:
        return runtime.asr.resume()

    # ---------- Codex 渐进索引、AI 回写账本与同构双轨复制 ----------

    @app.get("/api/agent/overview")
    def get_agent_overview() -> dict[str, Any]:
        exported = runtime.store.export_agent_indexes()
        return {
            **exported,
            "usage_rows": read_all_ai_usage_rows(),
        }

    @app.get("/api/agent/prompt/{project_id}")
    def get_agent_prompt(project_id: str) -> dict[str, Any]:
        projs = runtime.store.get_projects()
        proj = next((p for p in projs if p["id"] == project_id), None)
        if not proj:
            raise HTTPException(status_code=404, detail="项目不存在")
        exported = runtime.store.export_agent_indexes()
        stats = exported["stats_by_project"].get(project_id, {})
        prompt = build_local_agent_prompt(proj, stats)
        return {"prompt": prompt, "stats": stats}

    @app.post("/api/agent/copy-files/{project_id}")
    def copy_agent_files(project_id: str) -> dict[str, Any]:
        projs = runtime.store.get_projects()
        proj = next((p for p in projs if p["id"] == project_id), None)
        if not proj:
            raise HTTPException(status_code=404, detail="项目不存在")
        runtime.store.export_agent_indexes()
        agents_md = get_agent_index_dir() / "AGENTS.md"
        proj_md = _project_index_path(proj)
        ok, msg = copy_files_to_clipboard_cf_hdrop([agents_md, proj_md])
        return {"ok": ok, "message": msg}

    # ---------- 媒体流（原生 Range 分段拖动）、雪碧图、封面 ----------

    @app.get("/api/clips/{clip_id}/video")
    def stream_video(clip_id: str, original: bool = False):
        proxy_path = get_proxies_dir() / f"{clip_id}.mp4"
        if not original and proxy_path.is_file() and proxy_path.stat().st_size > 0:
            return FileResponse(proxy_path, media_type="video/mp4")

        abs_path = runtime.store.get_clip_abs_path(clip_id)
        if abs_path is None or not abs_path.is_file():
            raise HTTPException(status_code=404, detail="视频文件离线")

        if not original:
            clip = runtime.store.get_clip(clip_id)
            sidecar = get_valid_sidecar_proxy(abs_path, (clip or {}).get("meta"))
            if sidecar is not None:
                return FileResponse(sidecar, media_type="video/mp4")

        mime, _ = mimetypes.guess_type(str(abs_path))
        if not mime:
            ext = abs_path.suffix.lower()
            mime = {
                ".mp4": "video/mp4",
                ".m4v": "video/mp4",
                ".mov": "video/mp4",
                ".webm": "video/webm",
                ".mkv": "video/x-matroska",
            }.get(ext, "application/octet-stream")
        return FileResponse(abs_path, media_type=mime)

    @app.get("/api/clips/{clip_id}/thumb")
    def get_thumb(clip_id: str):
        p = get_thumbs_dir() / f"{clip_id}.jpg"
        if not p.is_file():
            raise HTTPException(status_code=404, detail="缩略图生成中")
        return FileResponse(
            p,
            media_type="image/jpeg",
            headers={"Cache-Control": "public, max-age=3600"},
        )

    @app.get("/api/clips/{clip_id}/sprite")
    def get_sprite(clip_id: str):
        p = get_sprites_dir() / f"{clip_id}.jpg"
        if not p.is_file():
            raise HTTPException(status_code=404, detail="雪碧图生成中")
        return FileResponse(
            p,
            media_type="image/jpeg",
            headers={"Cache-Control": "public, max-age=3600"},
        )

    # ---------- 双语字幕与全文检索 ----------

    @app.get("/api/clips/{clip_id}/transcript")
    def get_transcript(clip_id: str) -> dict[str, Any]:
        clip = runtime.store.get_clip(clip_id)
        if not clip:
            raise HTTPException(status_code=404, detail="素材不存在")
        data = runtime.store.get_transcript(clip_id)
        return {
            "clip_id": clip_id,
            "status": clip.get("transcript_status", "pending"),
            "language": (data or {}).get("language") or clip.get("transcript_lang", ""),
            "segments": (data or {}).get("segments", []),
        }

    @app.get("/api/transcripts/search")
    def search_transcripts(q: str = Query(default="")) -> dict[str, Any]:
        return {"query": q, "matches": runtime.store.search_transcripts(q)}

    # ---------- 快捷键与系统设置 ----------

    @app.get("/api/settings")
    def get_settings() -> dict[str, Any]:
        return runtime.store.get_settings()

    @app.put("/api/settings")
    def put_settings(payload: dict[str, Any]) -> dict[str, Any]:
        return runtime.store.update_settings(payload)

    @app.post("/api/settings/reset")
    def reset_settings() -> dict[str, Any]:
        return runtime.store.reset_settings()

    # ---------- SSE 实时事件流 ----------

    @app.get("/api/events")
    async def sse_events():
        q = event_bus.subscribe()

        async def _gen():
            try:
                yield 'data: {"type":"connected","data":{}}\n\n'
                while True:
                    try:
                        msg = await asyncio.wait_for(q.get(), timeout=20.0)
                        yield f"data: {msg}\n\n"
                    except asyncio.TimeoutError:
                        yield ": keepalive\n\n"
            finally:
                event_bus.unsubscribe(q)

        return StreamingResponse(
            _gen(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    # ---------- 托管预编译前端静态产物 ----------

    dist_dir = APP_ROOT / "frontend" / "dist"
    assets_dir = dist_dir / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API 路径不存在")
        target = dist_dir / full_path
        if full_path and target.is_file():
            return FileResponse(target)
        index_file = dist_dir / "index.html"
        if index_file.is_file():
            return FileResponse(index_file)
        raise HTTPException(
            status_code=503,
            detail="前端静态产物尚未构建，请先在 frontend 目录运行 npm run build",
        )

    return app
