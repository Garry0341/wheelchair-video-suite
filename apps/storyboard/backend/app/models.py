"""竖向文本时间轴分镜编辑器 Schema v2.0（多画布升级版）"""
from __future__ import annotations

from datetime import datetime, timezone, timedelta
from typing import Any, Literal
import uuid

from pydantic import BaseModel, Field, ConfigDict

CN_TZ = timezone(timedelta(hours=8))


def now_iso() -> str:
    return datetime.now(CN_TZ).isoformat(timespec="seconds")


def new_id(prefix: str = "id") -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


def build_agent_guide(port: int = 29471) -> dict[str, Any]:
    return {
        "role": "竖向文本时间轴分镜数据库（同构五轨：a_roll / b_roll / music / sfx / notes，支持单项目多画布）",
        "elasticity_rule": "本文件为前期节奏预演与相对结构参考，非逐帧定稿；实际剪辑以实拍口播真实气口、情绪与画面观感为准弹性微调。",
        "iron_rules": [
            "a_roll 空白间隙默认代表黑幕/纯画面，无需填充占位块；纯混剪允许 a_roll 为空。",
            "严禁修改或删除 locked=true 的卡片内容、tags、payload 及相对锚点；仅允许随前序变动做整体平移。",
            "b_roll 存在 media_links（或旧版 media_link）时必须优先使用指定文件与 source_in/source_out；正文即自然语言画面描述。",
            "将 notes 轨道磁贴作为创作意图与本轮迭代核心指令；修改完成后保留人类原备注。",
            f"回写优先调用 POST http://127.0.0.1:{port}/api/projects/{{slug}}/canvases/{{canvas_slug}}/timeline/patch；亦可在项目下 POST /canvases 新建画布。",
        ],
        "tracks": ["a_roll", "b_roll", "music", "sfx", "notes"],
    }


TrackName = Literal["a_roll", "b_roll", "music", "sfx", "notes"]
ProjectStatus = Literal["draft", "review", "locked_final", "archived"]
AnchorMode = Literal["point", "span"]
AnchorEdge = Literal["start", "end"]


class AnchorRef(BaseModel):
    model_config = ConfigDict(extra="allow")
    block_id: str
    edge: AnchorEdge = "start"
    offset_sec: float = 0.0


class Anchor(BaseModel):
    model_config = ConfigDict(extra="allow")
    mode: AnchorMode = "point"
    start_ref: AnchorRef
    end_ref: AnchorRef | None = None


class Block(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: str = Field(default_factory=lambda: new_id("blk"))
    track: TrackName
    lane: int = 0
    start_sec: float = 0.0
    end_sec: float = 3.0
    text: str = ""
    tags: list[str] = Field(default_factory=list)
    locked: bool = False
    anchor: Anchor | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


class SpeechProfile(BaseModel):
    model_config = ConfigDict(extra="allow")
    default_cpm: int = 335
    warn_min_cpm: int = 216
    warn_max_cpm: int = 475
    preset_cpm: list[int] = Field(default_factory=lambda: [220, 275, 335, 460])


class CanvasPrefs(BaseModel):
    model_config = ConfigDict(extra="allow")
    a_roll_snap: bool = False
    px_per_sec: float = 18.0
    ui_zoom: float = 1.0
    collapsed_tracks: list[str] = Field(default_factory=list)


class MediaLibraryRef(BaseModel):
    model_config = ConfigDict(extra="allow")
    enabled: bool = True
    project_key: str = ""
    root_dir: str = ""
    media_db_path: str = ""
    transcripts_db_path: str = ""
    context_path: str = ""
    skill_path: str = ""


class ProjectMeta(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: str = Field(default_factory=lambda: new_id("proj"))
    slug: str
    title: str = "未命名项目"
    status: ProjectStatus = "draft"
    media_library_ref: MediaLibraryRef = Field(default_factory=MediaLibraryRef)
    global_style_note: str = ""
    speech_profile: SpeechProfile = Field(default_factory=SpeechProfile)
    canvas_prefs: CanvasPrefs = Field(default_factory=CanvasPrefs)


class TimelineDoc(BaseModel):
    model_config = ConfigDict(extra="allow")
    schema_version: str = "2.0"
    canvas_slug: str = "main"
    canvas_title: str = "主画布"
    rev: int = 1
    last_writer: str = "ui"
    last_write_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    updated_at: str = Field(default_factory=now_iso)
    agent_guide: dict[str, Any] = Field(default_factory=build_agent_guide, alias="_agent_guide")
    project_meta: ProjectMeta
    blocks: list[Block] = Field(default_factory=list)


class CreateProjectReq(BaseModel):
    title: str = "未命名项目"
    slug: str | None = None
    clone_from: str | None = None
    media_library_ref: dict[str, Any] | None = None
    raw_script: str | None = None


class CreateCanvasReq(BaseModel):
    title: str = "新画布"
    canvas_slug: str | None = None
    clone_from: str | None = None


class RenameCanvasReq(BaseModel):
    title: str


class PatchOp(BaseModel):
    op: Literal[
        "upsert_block",
        "delete_block",
        "upsert_emotion_node",
        "delete_emotion_node",
        "set_meta",
    ]
    block: dict[str, Any] | None = None
    block_id: str | None = None
    node: dict[str, Any] | None = None
    node_id: str | None = None
    meta: dict[str, Any] | None = None


class TimelinePatchReq(BaseModel):
    expected_rev: int | None = None
    writer: str = "agent"
    summary: str = ""
    ops: list[PatchOp] = Field(default_factory=list)


class ApplyCloudReq(BaseModel):
    raw_text: str
    mode: Literal["merge", "new_canvas"] = "merge"
    new_canvas_title: str | None = None


class SfxItemCreateReq(BaseModel):
    group_name: str
    short_label: str
    ai_desc: str
    sfx_file_path: str = ""


class AudioLinkReq(BaseModel):
    block_id: str
    file_path: str


def heal_timeline_dict(data: dict[str, Any], port: int = 29471) -> tuple[dict[str, Any], list[str]]:
    """容错自愈：修正时间倒挂、重复 ID、统一 B 轨为单列 lane=0、兼容 media_link -> media_links、补齐 _agent_guide。"""
    fixes: list[str] = []
    if "_agent_guide" not in data or not isinstance(data.get("_agent_guide"), dict):
        data["_agent_guide"] = build_agent_guide(port)
        fixes.append("补齐 _agent_guide")

    blocks = data.get("blocks")
    if not isinstance(blocks, list):
        data["blocks"] = []
        fixes.append("重置异常 blocks 字段")
        return data, fixes

    seen_ids: set[str] = set()
    for b in blocks:
        if not isinstance(b, dict):
            continue
        bid = str(b.get("id") or new_id("blk"))
        if bid in seen_ids:
            new_bid = new_id("blk")
            fixes.append(f"重复 ID {bid} -> {new_bid}")
            bid = new_bid
        seen_ids.add(bid)
        b["id"] = bid

        start = float(b.get("start_sec", 0.0) or 0.0)
        end = float(b.get("end_sec", start) or start)
        if start < 0:
            fixes.append(f"{bid} start_sec {start} -> 0.0")
            start = 0.0
        if end < start:
            fixes.append(f"{bid} 时间倒挂 ({start}, {end}) -> 互换")
            start, end = end, start
        if end - start < 0.2:
            end = round(start + 0.2, 2)
        b["start_sec"] = round(start, 2)
        b["end_sec"] = round(end, 2)

        # B 轨彻底单列：始终归零 lane=0
        if b.get("track") == "b_roll":
            b["lane"] = 0
        elif "lane" not in b or b["lane"] is None or int(b["lane"]) < 0:
            b["lane"] = 0

        if "tags" not in b or not isinstance(b["tags"], list):
            b["tags"] = []
        if "payload" not in b or not isinstance(b["payload"], dict):
            b["payload"] = {}

        # B 轨兼容升级：单条 media_link 自动同步为 media_links 数组
        if b.get("track") == "b_roll":
            pl = b["payload"]
            if "media_links" not in pl or not isinstance(pl.get("media_links"), list):
                ml = pl.get("media_link")
                if isinstance(ml, dict) and (ml.get("file_path") or ml.get("asset_id")):
                    pl["media_links"] = [ml]
                else:
                    pl["media_links"] = []

        b["locked"] = bool(b.get("locked", False))

    return data, fixes


def is_locked_content_modified(old_block: dict[str, Any], new_block: dict[str, Any]) -> bool:
    """检查锁定卡片是否被篡改了内容/标签/payload/锚点（允许随前序变动做整体等距平移）。"""
    for key in ("track", "text", "tags", "payload", "anchor"):
        if old_block.get(key) != new_block.get(key):
            return True
    old_dur = round(float(old_block.get("end_sec", 0)) - float(old_block.get("start_sec", 0)), 2)
    new_dur = round(float(new_block.get("end_sec", 0)) - float(new_block.get("start_sec", 0)), 2)
    if abs(old_dur - new_dur) > 0.05:
        return True
    return False
