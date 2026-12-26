"""后端核心接口自动化测试（多画布、旧数据无感迁移、原子写、409冲突、锁保护、回收站、Range流）"""
from __future__ import annotations

import json
import wave
import struct
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.storage import LocalFileStorage
import app.main as main_mod
import app.storage as storage_mod


@pytest.fixture()
def client(tmp_path: Path, monkeypatch):
    test_storage = LocalFileStorage(workspace_dir=tmp_path / "ws")
    test_storage.ensure_initialized()
    monkeypatch.setattr(storage_mod, "storage", test_storage)
    monkeypatch.setattr(main_mod, "storage", test_storage)
    with TestClient(app) as c:
        yield c, test_storage


def test_list_create_and_multicanvas(client):
    c, _ = client
    r = c.get("/api/projects")
    assert r.status_code == 200
    projs = r.json()["projects"]
    demo = next(p for p in projs if p["slug"] == "202612_demo")
    assert len(demo["canvases"]) >= 1
    assert demo["canvases"][0]["canvas_slug"] == "main"

    # 新建自定义画布
    rc = c.post("/api/projects/202612_demo/canvases", json={"title": "AI 草案 v1", "canvas_slug": "ai_draft_v1"})
    assert rc.status_code == 200
    assert rc.json()["canvas_slug"] == "ai_draft_v1"

    # 重命名画布
    rr = c.patch("/api/projects/202612_demo/canvases/ai_draft_v1", json={"title": "AI 草案精修版"})
    assert rr.status_code == 200
    assert rr.json()["canvas_title"] == "AI 草案精修版"

    # 删除画布进入回收站并恢复
    rd = c.delete("/api/projects/202612_demo/canvases/ai_draft_v1")
    assert rd.status_code == 200
    trash_id = rd.json()["trash_id"]
    assert any(t["trash_id"] == trash_id for t in c.get("/api/trash").json()["items"])

    r_res = c.post(f"/api/trash/{trash_id}/restore")
    assert r_res.status_code == 200


def test_legacy_migration(tmp_path: Path):
    ws = tmp_path / "legacy_ws"
    old_proj = ws / "projects" / "old_proj"
    old_proj.mkdir(parents=True, exist_ok=True)
    (old_proj / "timeline.json").write_text(
        json.dumps(
            {
                "schema_version": "2.0",
                "rev": 3,
                "project_meta": {"slug": "old_proj", "title": "老项目"},
                "blocks": [{"id": "b1", "track": "b_roll", "lane": 2, "start_sec": 0, "end_sec": 5, "text": "旧镜头"}],
            }
        ),
        encoding="utf-8",
    )
    st = LocalFileStorage(workspace_dir=ws)
    st.ensure_initialized()
    assert (old_proj / "project.json").exists()
    assert (old_proj / "canvases" / "main.json").exists()
    doc = st.read_timeline("old_proj", "main")
    assert doc["blocks"][0]["lane"] == 0


def test_timeline_etag_and_409_conflict(client):
    c, _ = client
    r = c.get("/api/projects/202612_demo/canvases/main/timeline")
    assert r.status_code == 200
    doc = r.json()
    rev = doc["rev"]
    assert r.headers.get("ETag") == f'"{rev}"'

    r_bad = c.put(
        "/api/projects/202612_demo/canvases/main/timeline",
        headers={"If-Match": str(rev - 1)},
        json=doc,
    )
    assert r_bad.status_code == 409

    r_ok = c.put(
        "/api/projects/202612_demo/canvases/main/timeline",
        headers={"If-Match": str(rev)},
        json=doc,
    )
    assert r_ok.status_code == 200
    assert r_ok.json()["rev"] == rev + 1


def test_patch_skips_locked_and_keeps_broll_single_column(client):
    c, _ = client
    doc = c.get("/api/projects/202612_demo/canvases/main/timeline").json()
    rev = doc["rev"]

    r = c.post(
        "/api/projects/202612_demo/canvases/main/timeline/patch",
        json={
            "expected_rev": rev,
            "writer": "agent",
            "summary": "测试锁保护与 B 轨单列",
            "ops": [
                {"op": "upsert_block", "block": {"id": "blk_b_001", "track": "b_roll", "text": "非法修改", "start_sec": 0, "end_sec": 9.5}},
                {"op": "upsert_block", "block": {"id": "blk_b_new", "track": "b_roll", "lane": 3, "start_sec": 1.0, "end_sec": 6.0, "text": "单列测试"}},
            ],
        },
    )
    assert r.status_code == 200
    data = r.json()
    assert "blk_b_001" in data["skipped_locked"]
    b_new = next(b for b in data["doc"]["blocks"] if b["id"] == "blk_b_new")
    assert b_new["lane"] == 0


def test_apply_cloud_merge_and_new_canvas(client):
    c, _ = client
    raw_text = '```json\n{"blocks": [{"id": "blk_b_001", "track": "b_roll", "start_sec": 0, "end_sec": 9.5, "text": "试图改锁"}, {"id": "blk_n_cloud", "track": "notes", "start_sec": 12.0, "end_sec": 15.0, "text": "云端备注"}]}\n```'
    r = c.post("/api/projects/202612_demo/canvases/main/apply-cloud", json={"raw_text": raw_text, "mode": "merge"})
    assert r.status_code == 200
    assert r.json()["protected_locked_count"] == 1

    r_new = c.post(
        "/api/projects/202612_demo/canvases/main/apply-cloud",
        json={"raw_text": raw_text, "mode": "new_canvas", "new_canvas_title": "云端新方案"},
    )
    assert r_new.status_code == 200
    assert r_new.json()["canvas_slug"] != "main"


def test_audio_link_and_range_stream(client, tmp_path: Path):
    c, _ = client
    wav_path = tmp_path / "tone.wav"
    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(8000)
        wf.writeframes(struct.pack("<" + "h" * 8000, *([0] * 8000)))

    r_link = c.post(
        "/api/projects/202612_demo/canvases/main/audio-link",
        json={"block_id": "blk_m_001", "file_path": str(wav_path)},
    )
    assert r_link.status_code == 200

    r_range = c.get(
        "/api/projects/202612_demo/canvases/main/audio-stream?block_id=blk_m_001",
        headers={"Range": "bytes=0-1023"},
    )
    assert r_range.status_code == 206
    assert len(r_range.content) == 1024


def test_concurrent_atomic_writes(client):
    _, store = client

    def worker(idx: int):
        store.patch_timeline(
            slug="202612_demo",
            canvas_slug="main",
            expected_rev=None,
            writer="agent",
            summary=f"并发写入 {idx}",
            ops=[{"op": "upsert_block", "block": {"id": f"blk_c_{idx}", "track": "notes", "start_sec": idx, "end_sec": idx + 1, "text": f"n{idx}"}}],
        )

    with ThreadPoolExecutor(max_workers=6) as ex:
        list(ex.map(worker, range(6)))

    doc = store.read_timeline("202612_demo", "main")
    ids = {b["id"] for b in doc["blocks"]}
    for i in range(6):
        assert f"blk_c_{i}" in ids
