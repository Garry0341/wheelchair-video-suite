"""FastAPI 主入口：多画布 REST API、回收站、历史回滚、Range 音频流、WebSocket 热重载、单端口托管"""
from __future__ import annotations

import asyncio
import mimetypes
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Callable

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse

from . import config
from .auth import verify_auth
from .models import (
    ApplyCloudReq,
    AudioLinkReq,
    Block,
    CreateCanvasReq,
    CreateProjectReq,
    RenameCanvasReq,
    SfxItemCreateReq,
    TimelinePatchReq,
    is_locked_content_modified,
)
from .prompts import build_music_prompt, build_prompt_bridge, extract_json_payload_from_text
from .storage import ConflictError, LockedViolationError, storage
from .watcher import TimelineWatcher, ws_manager

_watcher: TimelineWatcher | None = None
_desktop_show_hook: Callable[[], None] | None = None


def register_desktop_show_hook(fn: Callable[[], None] | None) -> None:
    global _desktop_show_hook
    _desktop_show_hook = fn


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _watcher
    storage.ensure_initialized()
    loop = asyncio.get_running_loop()
    _watcher = TimelineWatcher(storage.projects_dir, ws_manager)
    _watcher.start(loop)
    try:
        yield
    finally:
        if _watcher:
            _watcher.stop()


app = FastAPI(title="Vertical Timeline Storyboard v2.0 API", version="2.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["ETag"],
)


@app.get("/api/health")
async def health():
    return {
        "ok": True,
        "version": "2.1.0",
        "workspace_dir": str(storage.workspace_dir),
        "auth_enabled": config.AUTH_ENABLED,
        "backend_port": config.BACKEND_PORT,
    }


@app.post("/api/desktop/show")
async def desktop_show():
    if _desktop_show_hook is not None:
        _desktop_show_hook()
        return {"ok": True, "handled": True}
    return {"ok": True, "handled": False}


# ---------------- 项目与画布 CRUD ----------------

@app.get("/api/projects", dependencies=[Depends(verify_auth)])
async def list_projects():
    return {"projects": storage.list_projects()}


@app.post("/api/projects", dependencies=[Depends(verify_auth)])
async def create_project(req: CreateProjectReq):
    try:
        return storage.create_project(
            title=req.title,
            slug=req.slug,
            clone_from=req.clone_from,
            media_library_ref=req.media_library_ref,
            raw_script=req.raw_script,
        )
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.patch("/api/projects/{slug}/meta", dependencies=[Depends(verify_auth)])
async def update_project_meta(slug: str, meta_patch: dict[str, Any]):
    try:
        return storage.update_meta(slug, meta_patch)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.delete("/api/projects/{slug}", dependencies=[Depends(verify_auth)])
async def delete_project(slug: str, mode: str = Query(default="trash", pattern="^(unlink|trash)$")):
    try:
        return storage.delete_project(slug, mode=mode)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.post("/api/projects/{slug}/canvases", dependencies=[Depends(verify_auth)])
async def create_canvas(slug: str, req: CreateCanvasReq):
    try:
        doc = storage.create_canvas(slug, title=req.title, canvas_slug=req.canvas_slug, clone_from=req.clone_from)
        await ws_manager.broadcast(
            slug,
            {
                "type": "timeline_updated",
                "slug": slug,
                "canvas_slug": doc["canvas_slug"],
                "event": "created",
                "rev": doc["rev"],
                "last_writer": "ui",
                "last_write_id": doc["last_write_id"],
                "summary": f"新建画布 {doc['canvas_title']}",
            },
        )
        return doc
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.patch("/api/projects/{slug}/canvases/{canvas_slug}", dependencies=[Depends(verify_auth)])
async def rename_canvas(slug: str, canvas_slug: str, req: RenameCanvasReq):
    try:
        return storage.rename_canvas(slug, canvas_slug, req.title)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.delete("/api/projects/{slug}/canvases/{canvas_slug}", dependencies=[Depends(verify_auth)])
async def delete_canvas(slug: str, canvas_slug: str):
    try:
        return storage.delete_canvas(slug, canvas_slug)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))


# ---------------- 原始文稿 raw_script.md & 历史快照 ----------------

@app.get("/api/projects/{slug}/raw-script", dependencies=[Depends(verify_auth)])
async def get_raw_script(slug: str):
    try:
        return {"slug": slug, "content": storage.read_raw_script(slug)}
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.put("/api/projects/{slug}/raw-script", dependencies=[Depends(verify_auth)])
async def put_raw_script(slug: str, body: dict[str, Any]):
    try:
        storage.write_raw_script(slug, str(body.get("content") or ""))
        return {"ok": True}
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.get("/api/projects/{slug}/history", dependencies=[Depends(verify_auth)])
async def list_history(slug: str):
    return {"items": storage.list_history(slug)}


@app.post("/api/projects/{slug}/history/restore", dependencies=[Depends(verify_auth)])
async def restore_history(slug: str, body: dict[str, Any]):
    filename = str(body.get("filename") or "")
    target_canvas = body.get("canvas_slug")
    try:
        return storage.restore_history(slug, filename, target_canvas_slug=target_canvas)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))


# ---------------- 回收站 & 全局配置 ----------------

@app.get("/api/trash", dependencies=[Depends(verify_auth)])
async def list_trash():
    return {"items": storage.list_trash()}


@app.post("/api/trash/{trash_id}/restore", dependencies=[Depends(verify_auth)])
async def restore_trash(trash_id: str):
    try:
        return storage.restore_trash(trash_id)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.delete("/api/trash/{trash_id}", dependencies=[Depends(verify_auth)])
async def purge_trash(trash_id: str):
    try:
        return storage.purge_trash(trash_id)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.get("/api/workspace/config", dependencies=[Depends(verify_auth)])
async def get_workspace_config():
    cfg = storage.read_workspace_config()
    return {
        **cfg,
        "workspace_dir": str(storage.workspace_dir),
        "backend_port": config.BACKEND_PORT,
        "auth_enabled": config.AUTH_ENABLED,
    }


@app.patch("/api/workspace/config", dependencies=[Depends(verify_auth)])
async def patch_workspace_config(patch: dict[str, Any]):
    return storage.update_workspace_config(patch)


# ---------------- 时间轴核心（同时支持画布级路径与旧版默认路径） ----------------

async def _handle_get_timeline(
    slug: str,
    canvas_slug: str | None,
    response: Response,
    track: str | None,
    locked: bool | None,
    since_sec: float | None,
    until_sec: float | None,
    compact: bool,
):
    try:
        doc = storage.read_timeline(slug, canvas_slug)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))

    blocks = doc.get("blocks", [])
    if track:
        allowed = {t.strip() for t in track.split(",") if t.strip()}
        blocks = [b for b in blocks if b.get("track") in allowed]
    if locked is not None:
        blocks = [b for b in blocks if bool(b.get("locked", False)) is locked]
    if since_sec is not None:
        blocks = [b for b in blocks if float(b.get("end_sec", 0)) >= since_sec]
    if until_sec is not None:
        blocks = [b for b in blocks if float(b.get("start_sec", 0)) <= until_sec]

    result = dict(doc)
    result["blocks"] = blocks
    if compact:
        result.pop("_agent_guide", None)

    response.headers["ETag"] = f'"{doc.get("rev", 1)}"'
    return result


@app.get("/api/projects/{slug}/timeline", dependencies=[Depends(verify_auth)])
async def get_timeline_legacy(
    slug: str,
    response: Response,
    track: str | None = None,
    locked: bool | None = None,
    since_sec: float | None = None,
    until_sec: float | None = None,
    compact: bool = False,
):
    return await _handle_get_timeline(slug, None, response, track, locked, since_sec, until_sec, compact)


@app.get("/api/projects/{slug}/canvases/{canvas_slug}/timeline", dependencies=[Depends(verify_auth)])
async def get_timeline_canvas(
    slug: str,
    canvas_slug: str,
    response: Response,
    track: str | None = None,
    locked: bool | None = None,
    since_sec: float | None = None,
    until_sec: float | None = None,
    compact: bool = False,
):
    return await _handle_get_timeline(slug, canvas_slug, response, track, locked, since_sec, until_sec, compact)


async def _handle_put_timeline(slug: str, canvas_slug: str | None, doc: dict[str, Any], response: Response, if_match: str | None):
    expected_rev: int | None = None
    if if_match:
        cleaned = if_match.strip().strip('"')
        if cleaned.isdigit():
            expected_rev = int(cleaned)
    writer = str(doc.get("last_writer") or "ui")
    try:
        res = storage.write_timeline(
            slug=slug,
            doc=doc,
            canvas_slug=canvas_slug,
            expected_rev=expected_rev,
            enforce_lock=(writer != "ui"),
            writer=writer,
        )
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ConflictError as e:
        raise HTTPException(status_code=409, detail={"message": str(e), "current_rev": e.current_rev, "expected_rev": e.expected_rev})
    except LockedViolationError as e:
        raise HTTPException(status_code=422, detail={"message": str(e), "locked_ids": e.locked_ids})
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

    saved = res["doc"]
    response.headers["ETag"] = f'"{saved["rev"]}"'
    await ws_manager.broadcast(
        slug,
        {
            "type": "timeline_updated",
            "slug": slug,
            "canvas_slug": saved["canvas_slug"],
            "rev": saved["rev"],
            "last_writer": saved.get("last_writer", writer),
            "last_write_id": saved.get("last_write_id", ""),
            "summary": "时间轴已保存",
        },
    )
    return saved


@app.put("/api/projects/{slug}/timeline", dependencies=[Depends(verify_auth)])
async def put_timeline_legacy(slug: str, doc: dict[str, Any], response: Response, if_match: str | None = Header(default=None, alias="If-Match")):
    return await _handle_put_timeline(slug, None, doc, response, if_match)


@app.put("/api/projects/{slug}/canvases/{canvas_slug}/timeline", dependencies=[Depends(verify_auth)])
async def put_timeline_canvas(slug: str, canvas_slug: str, doc: dict[str, Any], response: Response, if_match: str | None = Header(default=None, alias="If-Match")):
    return await _handle_put_timeline(slug, canvas_slug, doc, response, if_match)


async def _handle_patch_timeline(slug: str, canvas_slug: str | None, req: TimelinePatchReq, response: Response):
    try:
        res = storage.patch_timeline(
            slug=slug,
            expected_rev=req.expected_rev,
            writer=req.writer,
            summary=req.summary,
            ops=[op.model_dump() for op in req.ops],
            canvas_slug=canvas_slug,
        )
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ConflictError as e:
        raise HTTPException(status_code=409, detail={"message": str(e), "current_rev": e.current_rev, "expected_rev": e.expected_rev})
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

    saved = res["doc"]
    response.headers["ETag"] = f'"{saved["rev"]}"'
    await ws_manager.broadcast(
        slug,
        {
            "type": "timeline_updated",
            "slug": slug,
            "canvas_slug": saved["canvas_slug"],
            "rev": saved["rev"],
            "last_writer": saved.get("last_writer", req.writer),
            "last_write_id": saved.get("last_write_id", ""),
            "summary": req.summary or f"局部补丁 ({res['applied_count']} 项)",
        },
    )
    return {
        "rev": saved["rev"],
        "last_write_id": saved.get("last_write_id"),
        "applied_count": res["applied_count"],
        "skipped_locked": res["skipped_locked"],
        "auto_fixed": res["auto_fixed"],
        "doc": saved,
    }


@app.post("/api/projects/{slug}/timeline/patch", dependencies=[Depends(verify_auth)])
async def patch_timeline_legacy(slug: str, req: TimelinePatchReq, response: Response):
    return await _handle_patch_timeline(slug, None, req, response)


@app.post("/api/projects/{slug}/canvases/{canvas_slug}/timeline/patch", dependencies=[Depends(verify_auth)])
async def patch_timeline_canvas(slug: str, canvas_slug: str, req: TimelinePatchReq, response: Response):
    return await _handle_patch_timeline(slug, canvas_slug, req, response)


async def _handle_validate(slug: str, canvas_slug: str | None):
    try:
        doc = storage.read_timeline(slug, canvas_slug)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))

    issues: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    root_dir = doc.get("project_meta", {}).get("media_library_ref", {}).get("root_dir") or ""

    for b in doc.get("blocks", []):
        bid = b.get("id", "")
        if bid in seen_ids:
            issues.append({"level": "error", "block_id": bid, "message": "发现重复卡片 ID"})
        seen_ids.add(bid)

        if float(b.get("start_sec", 0)) > float(b.get("end_sec", 0)):
            issues.append({"level": "error", "block_id": bid, "message": "时间倒挂（start_sec > end_sec）"})

        if b.get("track") == "b_roll":
            mls = (b.get("payload") or {}).get("media_links") or []
            for ml in mls:
                if isinstance(ml, dict) and ml.get("file_path"):
                    fp = Path(ml["file_path"])
                    full = fp if fp.is_absolute() else (Path(root_dir) / fp if root_dir else fp)
                    if not full.exists():
                        issues.append({"level": "warn", "block_id": bid, "message": f"素材路径暂未找到：{ml['file_path']}"})
        if b.get("track") == "music":
            af = (b.get("payload") or {}).get("audio_file_path")
            if af and not Path(af).exists():
                issues.append({"level": "warn", "block_id": bid, "message": f"本地音频路径不存在：{af}"})

    return {"ok": all(i["level"] != "error" for i in issues), "block_count": len(doc.get("blocks", [])), "issues": issues}


@app.post("/api/projects/{slug}/validate", dependencies=[Depends(verify_auth)])
async def validate_legacy(slug: str):
    return await _handle_validate(slug, None)


@app.post("/api/projects/{slug}/canvases/{canvas_slug}/validate", dependencies=[Depends(verify_auth)])
async def validate_canvas(slug: str, canvas_slug: str):
    return await _handle_validate(slug, canvas_slug)


async def _handle_apply_cloud(slug: str, canvas_slug: str | None, req: ApplyCloudReq, response: Response):
    try:
        extracted = extract_json_payload_from_text(req.raw_text)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

    incoming_blocks = extracted.get("blocks")
    if not isinstance(incoming_blocks, list):
        raise HTTPException(status_code=400, detail="未在 JSON 中找到 blocks 数组")

    valid_incoming: list[dict[str, Any]] = []
    for raw_b in incoming_blocks:
        if isinstance(raw_b, dict):
            try:
                valid_incoming.append(Block.model_validate(raw_b).model_dump(mode="json"))
            except Exception:
                continue

    if req.mode == "new_canvas":
        new_doc = storage.create_canvas(slug, title=req.new_canvas_title or "云端导入画布")
        new_doc["blocks"] = valid_incoming
        saved = storage.write_timeline(slug, new_doc, canvas_slug=new_doc["canvas_slug"], expected_rev=None, enforce_lock=False, writer="cloud_apply")["doc"]
        return {
            "rev": saved["rev"],
            "canvas_slug": saved["canvas_slug"],
            "added_count": len(valid_incoming),
            "updated_count": 0,
            "protected_locked_count": 0,
            "protected_locked_ids": [],
            "doc": saved,
        }

    try:
        cur = storage.read_timeline(slug, canvas_slug)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))

    cur_map = {b["id"]: b for b in cur.get("blocks", [])}
    merged_map = dict(cur_map)
    protected_ids: list[str] = []
    updated_ids: list[str] = []
    added_ids: list[str] = []

    for valid_b in valid_incoming:
        bid = valid_b["id"]
        if bid in cur_map:
            existing = cur_map[bid]
            if existing.get("locked"):
                if is_locked_content_modified(existing, valid_b):
                    protected_ids.append(bid)
                continue
            merged_map[bid] = valid_b
            updated_ids.append(bid)
        else:
            merged_map[bid] = valid_b
            added_ids.append(bid)

    next_doc = dict(cur)
    next_doc["blocks"] = list(merged_map.values())
    res = storage.write_timeline(
        slug=slug,
        doc=next_doc,
        canvas_slug=cur["canvas_slug"],
        expected_rev=cur["rev"],
        enforce_lock=True,
        writer="cloud_apply",
    )
    saved = res["doc"]
    response.headers["ETag"] = f'"{saved["rev"]}"'
    await ws_manager.broadcast(
        slug,
        {
            "type": "timeline_updated",
            "slug": slug,
            "canvas_slug": saved["canvas_slug"],
            "rev": saved["rev"],
            "last_writer": "cloud_apply",
            "last_write_id": saved["last_write_id"],
            "summary": f"已合入云端方案（新增 {len(added_ids)} / 更新 {len(updated_ids)} / 保护锁定 {len(protected_ids)}）",
        },
    )
    return {
        "rev": saved["rev"],
        "canvas_slug": saved["canvas_slug"],
        "added_count": len(added_ids),
        "updated_count": len(updated_ids),
        "protected_locked_count": len(protected_ids),
        "protected_locked_ids": protected_ids,
        "auto_fixed": res["auto_fixed"],
        "doc": saved,
    }


@app.post("/api/projects/{slug}/apply-cloud", dependencies=[Depends(verify_auth)])
async def apply_cloud_legacy(slug: str, req: ApplyCloudReq, response: Response):
    return await _handle_apply_cloud(slug, None, req, response)


@app.post("/api/projects/{slug}/canvases/{canvas_slug}/apply-cloud", dependencies=[Depends(verify_auth)])
async def apply_cloud_canvas(slug: str, canvas_slug: str, req: ApplyCloudReq, response: Response):
    return await _handle_apply_cloud(slug, canvas_slug, req, response)


# ---------------- 音效库 ----------------

@app.get("/api/sfx-library", dependencies=[Depends(verify_auth)])
async def get_sfx_library():
    return storage.read_sfx_library()


@app.put("/api/sfx-library", dependencies=[Depends(verify_auth)])
async def put_sfx_library(lib: dict[str, Any]):
    return storage.save_sfx_library(lib)


@app.post("/api/sfx-library/items", dependencies=[Depends(verify_auth)])
async def create_sfx_item(req: SfxItemCreateReq):
    if not req.short_label.strip():
        raise HTTPException(status_code=400, detail="short_label 不能为空")
    return storage.add_sfx_item(
        group_name=req.group_name.strip() or "未分组",
        short_label=req.short_label,
        ai_desc=req.ai_desc,
        sfx_file_path=req.sfx_file_path,
    )


# ---------------- 音频链接与 Range 流 ----------------

async def _handle_audio_link(slug: str, canvas_slug: str | None, req: AudioLinkReq):
    path_str = req.file_path.strip().strip('"')
    p = Path(path_str)
    if not p.exists() or not p.is_file():
        raise HTTPException(status_code=400, detail=f"音频文件不存在：{path_str}")
    if p.suffix.lower() not in (".mp3", ".wav", ".m4a", ".ogg", ".flac"):
        raise HTTPException(status_code=400, detail="仅支持本地 MP3/WAV/M4A/OGG/FLAC 音频文件")

    doc = storage.read_timeline(slug, canvas_slug)
    found = False
    for b in doc.get("blocks", []):
        if b.get("id") == req.block_id and b.get("track") == "music":
            b.setdefault("payload", {})["audio_file_path"] = str(p.resolve())
            found = True
            break
    if not found:
        raise HTTPException(status_code=404, detail=f"未找到音乐块: {req.block_id}")
    saved = storage.write_timeline(slug, doc, canvas_slug=doc["canvas_slug"], expected_rev=None, enforce_lock=False, writer="ui")["doc"]
    return {"ok": True, "block_id": req.block_id, "audio_file_path": str(p.resolve()), "rev": saved["rev"]}


@app.post("/api/projects/{slug}/audio-link", dependencies=[Depends(verify_auth)])
async def link_audio_legacy(slug: str, req: AudioLinkReq):
    return await _handle_audio_link(slug, None, req)


@app.post("/api/projects/{slug}/canvases/{canvas_slug}/audio-link", dependencies=[Depends(verify_auth)])
async def link_audio_canvas(slug: str, canvas_slug: str, req: AudioLinkReq):
    return await _handle_audio_link(slug, canvas_slug, req)


async def _handle_audio_stream(slug: str, canvas_slug: str | None, request: Request, block_id: str):
    try:
        doc = storage.read_timeline(slug, canvas_slug)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))

    m_block = next((b for b in doc.get("blocks", []) if b.get("id") == block_id and b.get("track") == "music"), None)
    if not m_block:
        raise HTTPException(status_code=404, detail="音乐块不存在")

    audio_path_str = (m_block.get("payload") or {}).get("audio_file_path") or ""
    if not audio_path_str:
        raise HTTPException(status_code=404, detail="该音乐块尚未绑定音频")
    audio_path = Path(audio_path_str)
    if not audio_path.exists():
        raise HTTPException(status_code=404, detail="绑定的音频文件不存在")

    file_size = audio_path.stat().st_size
    content_type = mimetypes.guess_type(str(audio_path))[0] or "audio/mpeg"
    range_header = request.headers.get("range")

    if range_header:
        try:
            unit, rng = range_header.split("=", 1)
            if unit.strip().lower() != "bytes":
                raise ValueError("Unsupported unit")
            start_s, end_s = rng.split("-", 1)
            start = int(start_s) if start_s else 0
            end = int(end_s) if end_s else file_size - 1
        except Exception:
            raise HTTPException(status_code=416, detail="无效的 Range 请求头")

        start = max(0, min(start, file_size - 1))
        end = max(start, min(end, file_size - 1))
        chunk_len = end - start + 1

        def iter_range():
            with open(audio_path, "rb") as f:
                f.seek(start)
                remaining = chunk_len
                while remaining > 0:
                    data = f.read(min(65536, remaining))
                    if not data:
                        break
                    remaining -= len(data)
                    yield data

        headers = {
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(chunk_len),
        }
        return StreamingResponse(iter_range(), status_code=206, media_type=content_type, headers=headers)

    def iter_full():
        with open(audio_path, "rb") as f:
            while chunk := f.read(65536):
                yield chunk

    return StreamingResponse(
        iter_full(),
        media_type=content_type,
        headers={"Accept-Ranges": "bytes", "Content-Length": str(file_size)},
    )


@app.get("/api/projects/{slug}/audio-stream")
async def stream_audio_legacy(slug: str, request: Request, block_id: str = Query(...)):
    return await _handle_audio_stream(slug, None, request, block_id)


@app.get("/api/projects/{slug}/canvases/{canvas_slug}/audio-stream")
async def stream_audio_canvas(slug: str, canvas_slug: str, request: Request, block_id: str = Query(...)):
    return await _handle_audio_stream(slug, canvas_slug, request, block_id)


# ---------------- 导出提示词 ----------------

@app.get("/api/projects/{slug}/exports/music-prompt", dependencies=[Depends(verify_auth)])
async def export_music_prompt_legacy(slug: str, block_id: str = Query(...), target: str = Query(default="llm")):
    doc = storage.read_timeline(slug, None)
    return build_music_prompt(doc, block_id, target=target)


@app.get("/api/projects/{slug}/canvases/{canvas_slug}/exports/music-prompt", dependencies=[Depends(verify_auth)])
async def export_music_prompt_canvas(slug: str, canvas_slug: str, block_id: str = Query(...), target: str = Query(default="llm")):
    doc = storage.read_timeline(slug, canvas_slug)
    return build_music_prompt(doc, block_id, target=target)


async def _handle_prompt_bridge(slug: str, canvas_slug: str | None, mode: str, template: str, selected_ids: str):
    doc = storage.read_timeline(slug, canvas_slug)
    ids = [s.strip() for s in selected_ids.split(",") if s.strip()]
    res = build_prompt_bridge(
        doc=doc,
        slug=slug,
        mode=mode,
        template=template,
        selected_ids=ids,
        workspace_dir=str(storage.workspace_dir),
    )
    if res["should_export_md"]:
        out = storage.export_file(slug, f"{doc['canvas_slug']}_{template}.md", res["prompt"])
        res["exported_md_path"] = str(out)
    return res


@app.get("/api/projects/{slug}/exports/prompt-bridge", dependencies=[Depends(verify_auth)])
async def export_prompt_bridge_legacy(slug: str, mode: str = Query(default="local"), template: str = Query(default="notes_iterate"), selected_ids: str = Query(default="")):
    return await _handle_prompt_bridge(slug, None, mode, template, selected_ids)


@app.get("/api/projects/{slug}/canvases/{canvas_slug}/exports/prompt-bridge", dependencies=[Depends(verify_auth)])
async def export_prompt_bridge_canvas(slug: str, canvas_slug: str, mode: str = Query(default="local"), template: str = Query(default="notes_iterate"), selected_ids: str = Query(default="")):
    return await _handle_prompt_bridge(slug, canvas_slug, mode, template, selected_ids)


# ---------------- WebSocket ----------------

@app.websocket("/api/ws")
async def websocket_global(ws: WebSocket):
    await ws_manager.connect("__global__", ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect("__global__", ws)


@app.websocket("/api/ws/{slug}")
async def websocket_project(ws: WebSocket, slug: str):
    await ws_manager.connect(slug, ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(slug, ws)


if config.FRONTEND_DIST_DIR.exists():
    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API Not Found")
        candidate = (config.FRONTEND_DIST_DIR / full_path).resolve()
        if candidate.is_file() and str(candidate).startswith(str(config.FRONTEND_DIST_DIR)):
            return FileResponse(candidate)
        return FileResponse(config.FRONTEND_DIST_DIR / "index.html")
