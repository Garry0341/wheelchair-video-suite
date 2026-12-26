"""音乐提示词 & Prompt Bridge（双模 5 模板）生成与云端 JSON 提取"""
from __future__ import annotations

import json
import re
from typing import Any

from . import config


def estimate_tokens(text: str) -> int:
    """粗略估算中英混合 Token 数。"""
    cjk = len(re.findall(r"[\u4e00-\u9fff]", text))
    other = len(text) - cjk
    return max(1, int(cjk * 1.45 + other / 3.8))


def format_sec(sec: float) -> str:
    s = max(0.0, float(sec))
    m = int(s // 60)
    r = s - m * 60
    return f"{m:02d}:{r:04.1f}"


def build_music_prompt(doc: dict[str, Any], block_id: str, target: str = "llm") -> dict[str, Any]:
    """生成「问 AI 配乐」引导式 LLM 提示词：汇总时段口播、画面意图、预估时长与情绪节点，让大模型先用白话对齐氛围再产出专业音乐提示词。"""
    blocks = doc.get("blocks", [])
    m_block = next((b for b in blocks if b.get("id") == block_id and b.get("track") == "music"), None)
    if m_block is None:
        raise ValueError(f"未找到音乐块: {block_id}")

    meta = doc.get("project_meta", {})
    payload = m_block.get("payload", {})
    start = float(m_block.get("start_sec", 0.0))
    end = float(m_block.get("end_sec", start))
    dur = round(end - start, 1)
    nodes = sorted(payload.get("emotion_nodes", []), key=lambda x: float(x.get("offset_sec", 0.0)))

    node_lines = [
        f"- 曲内 {format_sec(float(n.get('offset_sec', 0.0)))}：{n.get('label', '情绪转折')}"
        for n in nodes
    ]
    nodes_text = "\n".join(node_lines) if node_lines else "- （暂未标记细分情绪节点，请结合口播起伏自然推进）"

    a_blocks = [
        b
        for b in blocks
        if b.get("track") == "a_roll"
        and float(b.get("end_sec", 0)) > start
        and float(b.get("start_sec", 0)) < end
    ]
    a_blocks.sort(key=lambda x: float(x.get("start_sec", 0.0)))
    script_lines = [
        f"- [{format_sec(max(0.0, float(b['start_sec']) - start))} ~ {format_sec(max(0.0, float(b['end_sec']) - start))}] {b.get('text', '')}"
        for b in a_blocks
    ]

    b_blocks = [
        b
        for b in blocks
        if b.get("track") == "b_roll"
        and float(b.get("end_sec", 0)) > start
        and float(b.get("start_sec", 0)) < end
    ]
    b_blocks.sort(key=lambda x: float(x.get("start_sec", 0.0)))
    visual_lines = [
        f"- [{format_sec(max(0.0, float(b['start_sec']) - start))} ~ {format_sec(max(0.0, float(b['end_sec']) - start))}] {b.get('text', '')}"
        for b in b_blocks
    ]

    chapter_name = payload.get("chapter_name") or "本段配乐"
    style_note = meta.get("global_style_note") or "未特别指定"
    director_note = m_block.get("text") or "暂无额外备注"

    prompt = (
        f"你是一位懂视频节奏、擅长和创作者沟通的配乐顾问。请帮我为下面这段视频片段构思配乐方向，并最终生成可直接放进 AI 音乐模型（如 Suno / Udio）的专业提示词。\n\n"
        f"## 1. 片段基础信息\n"
        f"- 章节名称：{chapter_name}\n"
        f"- 预估总时长：约 {dur} 秒（时间轴 {format_sec(start)} ~ {format_sec(end)}）\n"
        f"- 项目整体气质：{style_note}\n"
        f"- 我对这段音乐的随手备注：{director_note}\n\n"
        f"## 2. 这段时间里的口播文案（相对本段起点）\n"
        + ("\n".join(script_lines) if script_lines else "- （本段为纯画面/无口播）")
        + "\n\n## 3. 对应的画面意图（B-Roll）\n"
        + ("\n".join(visual_lines) if visual_lines else "- （暂未细化 B-Roll 画面）")
        + "\n\n## 4. 我打好的情绪节点时间表\n"
        + nodes_text
        + "\n\n## 请按以下两步和我协作（非常重要）\n"
        "1. **先不要直接甩给我一堆听不懂的乐理术语**。请先用大白话给我 **3 套气质截然不同的配乐方向**（每套用一两句话描述听感、像什么场景/氛围，并可顺手问我 1~2 个帮我缩小偏好的简单问题）。\n"
        "2. 等我选定方向或补充想法后，你再结合上面的预估时长和情绪节点时间表，为我写出可以直接复制给 AI 音乐模型的完整专业英文提示词（包含结构起伏与乐器编排）。"
    )

    return {
        "block_id": block_id,
        "target": target,
        "duration_sec": dur,
        "prompt": prompt,
        "estimated_tokens": estimate_tokens(prompt),
    }


TEMPLATES = {
    "script_init": "纯口播稿初始化",
    "media_backfill": "素材库反写 Vlog 预案",
    "notes_iterate": "按备注轨局部迭代",
    "music_prompt": "生成 AI 音乐提示词",
    "final_cut_export": "导出终稿剪辑指令",
}


def build_prompt_bridge(
    doc: dict[str, Any],
    slug: str,
    mode: str = "local",
    template: str = "notes_iterate",
    selected_ids: list[str] | None = None,
    workspace_dir: str = "",
) -> dict[str, Any]:
    meta = doc.get("project_meta", {})
    blocks = doc.get("blocks", [])
    selected_set = set(selected_ids or [])
    if selected_set:
        slice_blocks = [b for b in blocks if b.get("id") in selected_set]
    else:
        slice_blocks = list(blocks)

    tpl_title = TEMPLATES.get(template, TEMPLATES["notes_iterate"])
    api_base = f"http://127.0.0.1:{config.BACKEND_PORT}/api/projects/{slug}"

    task_instructions = {
        "script_init": "请根据我的口播稿拆分 A 轨口播块（估算语速时长），并给出初步的 B 轨画面建议与 M 轨章节情绪节点。",
        "media_backfill": "请结合我的关联素材库，将 B 轨画面建议反写为带 connect_context / media_link 的可拍可用 Vlog 预案。",
        "notes_iterate": "请将 notes 轨道磁贴作为本轮核心修改指令，仅对相关联或未锁定的卡片做精准迭代，保留人类原备注。",
        "music_prompt": "请根据音乐轨各章节的时长、BPM、情绪节点及对应口播，生成可直接投入 AI 音乐模型的提示词。",
        "final_cut_export": "请基于当前五轨结构导出清晰的终稿剪辑指令表（含时间段、画面优先索引、转场、音效点与情绪起伏）。",
    }.get(template, "请按要求协作迭代分镜时间轴。")

    iron_rules = (
        "【硬性协作铁律】\n"
        "1. 严禁修改或删除 locked=true 的卡片内容、tags、payload 及相对锚点。\n"
        "2. a_roll 空白间隙代表黑幕/纯画面，无需补占位块。\n"
        "3. 返回时请给出符合 Schema v2.0 的 JSON 代码块，便于一键 Apply 合入。"
    )

    if mode == "local":
        text = (
            f"# 竖向时间轴协作指令：{tpl_title}\n\n"
            f"项目：{meta.get('title', slug)} (`{slug}`)\n"
            f"当前版本：rev={doc.get('rev', 1)}\n"
            f"工作区路径：`{workspace_dir}`\n"
            f"读取接口：`GET {api_base}/timeline`\n"
            f"局部回写接口：`POST {api_base}/timeline/patch`（带 `expected_rev: {doc.get('rev', 1)}` 与 `writer: \"agent\"`）\n"
            + (f"本次选中卡片 ID：{', '.join(selected_ids)}\n" if selected_ids else "")
            + f"\n## 本轮任务\n{task_instructions}\n\n{iron_rules}\n"
        )
    else:
        compact_slice = json.dumps(
            {"project_meta": {"slug": slug, "title": meta.get("title"), "global_style_note": meta.get("global_style_note")}, "blocks": slice_blocks},
            ensure_ascii=False,
            indent=2,
        )
        text = (
            f"# 竖向时间轴云端协作包：{tpl_title}\n\n"
            f"项目：{meta.get('title', slug)} (`{slug}`) | rev={doc.get('rev', 1)}\n\n"
            f"## 本轮任务\n{task_instructions}\n\n{iron_rules}\n\n"
            f"## 提纯切片数据（共 {len(slice_blocks)} 条）\n```json\n{compact_slice}\n```\n"
        )

    tokens = estimate_tokens(text)
    return {
        "mode": mode,
        "template": template,
        "template_title": tpl_title,
        "item_count": len(slice_blocks),
        "estimated_tokens": tokens,
        "should_export_md": mode == "cloud" and tokens > 4500,
        "prompt": text,
    }


def extract_json_payload_from_text(raw_text: str) -> dict[str, Any]:
    """从云端大模型回复的 Markdown/纯文本中提取 JSON 代码块或对象。"""
    text = raw_text.strip()
    if not text:
        raise ValueError("粘贴内容为空")

    candidates: list[str] = []
    # 优先匹配 ```json ... ```
    for m in re.finditer(r"```(?:json)?\s*([\s\S]*?)```", text, flags=re.IGNORECASE):
        candidates.append(m.group(1).strip())
    candidates.append(text)

    for c in candidates:
        try:
            obj = json.loads(c)
            if isinstance(obj, dict):
                return obj
            if isinstance(obj, list):
                return {"blocks": obj}
        except Exception:
            continue

    # 尝试截取最外层 { ... }
    first = text.find("{")
    last = text.rfind("}")
    if first != -1 and last > first:
        obj = json.loads(text[first : last + 1])
        if isinstance(obj, dict):
            return obj

    raise ValueError("未能从粘贴内容中识别出合法的 JSON 数据")
