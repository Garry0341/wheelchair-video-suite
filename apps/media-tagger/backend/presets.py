"""出厂预置标签组词典与预设方案：「活动纪录片 5 步」。"""

from __future__ import annotations

import copy
from typing import Any

DEFAULT_TAG_GROUPS: list[dict[str, Any]] = [
    {
        "id": "g_content",
        "name": "画面内容",
        "desc": "这个镜头拍的是什么主体事件或活动场景",
        "selection_mode": "single",
        "default_inherit": True,
        "items": [
            {"id": "t_c01", "name": "大景/空镜", "desc": "场地全景、活动大场面、纯环境过渡"},
            {"id": "t_c02", "name": "舞台/主讲", "desc": "台上演讲、授课、PPT 演示"},
            {"id": "t_c03", "name": "正式采访", "desc": "问答、明确观点输出的镜头前访谈"},
            {"id": "t_c04", "name": "自然发言", "desc": "助教/学生自我介绍、小组汇报、随口聊进度"},
            {"id": "t_c05", "name": "项目实操", "desc": "动手搭建、硬件调试、写代码、围桌讨论"},
            {"id": "t_c06", "name": "观众/反应", "desc": "听讲、鼓掌、大笑、专注神态"},
            {"id": "t_c07", "name": "趣事/花絮", "desc": "好玩的小瞬间、轻松互动、真实幕后"},
        ],
    },
    {
        "id": "g_av_value",
        "name": "音画价值",
        "desc": "判断该素材在粗剪时间线里的音视频用法（纯画面 / 纯声音 / 双好 / 氛围音）",
        "selection_mode": "single",
        "default_inherit": True,
        "items": [
            {"id": "t_a01", "name": "画面主力", "desc": "画面好用，声音静音（纯 B-Roll）"},
            {"id": "t_a02", "name": "原音主力", "desc": "声音/观点值钱，画面一般（只抽音频做 VO）"},
            {"id": "t_a03", "name": "音画双好", "desc": "话好画面也稳（直接进主轨或做 J/L-Cut）"},
            {"id": "t_a04", "name": "氛围/情绪音", "desc": "掌声、笑声、现场声（垫底或卡点转场）"},
        ],
    },
    {
        "id": "g_shot_size",
        "name": "景别",
        "desc": "镜头取景范围，方便 AI 做远近交替的剪辑节奏",
        "selection_mode": "single",
        "default_inherit": True,
        "items": [
            {"id": "t_s01", "name": "全景/大景", "desc": "环境全貌、多人大场面"},
            {"id": "t_s02", "name": "中景", "desc": "人物半身、桌面互动、常规主体"},
            {"id": "t_s03", "name": "特写/细节", "desc": "人脸情绪、手部操作、硬件/屏幕细节"},
        ],
    },
    {
        "id": "g_camera",
        "name": "拍法/运镜",
        "desc": "机位稳定度与运动质感，决定视觉气质",
        "selection_mode": "single",
        "default_inherit": True,
        "items": [
            {"id": "t_m01", "name": "稳拍/固定", "desc": "中焦稳拍、三脚架、常规稳定镜头"},
            {"id": "t_m02", "name": "环绕/平推", "desc": "环绕主体、横移平推等电影感运镜"},
            {"id": "t_m03", "name": "跟拍/移动", "desc": "跟着人移动、镜头推进穿梭"},
            {"id": "t_m04", "name": "偷拍/随手拍", "desc": "远观旁拍、手持抓拍、自然活人感"},
            {"id": "t_m05", "name": "第一人称", "desc": "POV 主观视角"},
        ],
    },
    {
        "id": "g_stage",
        "name": "活动阶段",
        "desc": "素材处于整个活动时间线的哪个叙事章节",
        "selection_mode": "single",
        "default_inherit": True,
        "items": [
            {"id": "t_p01", "name": "开营仪式", "desc": "开幕致辞、合影、开场破冰前"},
            {"id": "t_p02", "name": "破冰", "desc": "互相认识、小游戏、拉近距离"},
            {"id": "t_p03", "name": "课程/分享", "desc": "主题授课、技术工作坊、嘉宾分享"},
            {"id": "t_p04", "name": "讨论/构思", "desc": "头脑风暴、白板方案、团队分工"},
            {"id": "t_p05", "name": "搭建/调试", "desc": "实际动手制作、排错调试、冲刺"},
            {"id": "t_p06", "name": "路演/答辩", "desc": "上台展示、Demo 演示、评委提问"},
            {"id": "t_p07", "name": "结营/花絮", "desc": "颁奖总结、大合照、收尾感言"},
        ],
    },
]

DEFAULT_TAG_PRESETS: list[dict[str, Any]] = [
    {
        "id": "preset_doc_5step",
        "name": "活动纪录片 5 步",
        "desc": "画面内容 → 音画价值 → 景别 → 拍法/运镜 → 活动阶段（默认全部单选且开启逐层继承）",
        "steps": [
            {"group_id": "g_content", "inherit": True},
            {"group_id": "g_av_value", "inherit": True},
            {"group_id": "g_shot_size", "inherit": True},
            {"group_id": "g_camera", "inherit": True},
            {"group_id": "g_stage", "inherit": True},
        ],
    }
]


def get_default_tag_groups_doc() -> dict[str, Any]:
    return {
        "version": 2,
        "groups": copy.deepcopy(DEFAULT_TAG_GROUPS),
        "presets": copy.deepcopy(DEFAULT_TAG_PRESETS),
    }


def get_default_project_steps() -> list[dict[str, Any]]:
    return copy.deepcopy(DEFAULT_TAG_PRESETS[0]["steps"])
