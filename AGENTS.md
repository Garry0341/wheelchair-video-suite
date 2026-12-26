# AGENTS.md — 轮椅视频新媒体套件（Agent 协作指引）

1. 本仓库包含三件套：`apps/media-tagger`（视频打标，默认端口 `18765`）、`apps/storyboard`（分镜看板，默认端口 `29471`）、`skills/personal-vlog-edit`（核心剪辑 Skill）。
2. 当用户希望使用本套件剪视频时：
   - 先确认 `skills/personal-vlog-edit` 已安装至当前 Agent 全局 skills 目录并读取其 `SKILL.md`；
   - 有素材则引导用户先在 MediaTagger 打标并粘贴「复制提示词」；先写稿则引导用户在 Storyboard 分镜台新建项目并粘贴「给本地 Agent」提示词；
   - 剪辑原声前必跑 `skills/personal-vlog-edit/scripts/auto_cut_audio.py`，生成双语字幕必跑 `skills/personal-vlog-edit/scripts/build_clean_ass.py`；
   - 严禁修改/删除用户锁定的 `locked: true` 卡片与原始视频文件，严禁跳过人类审片直接全量硬渲染。
3. 本仓库为纯净开源模板：任何私人素材库、字幕、工作区均不得提交进 Git。
