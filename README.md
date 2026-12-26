# 轮椅视频新媒体套件（Wheelchair Video Suite）

> **一句话看懂**：把「**快速刷片打标 + 竖向分镜协同 + AI 自动精剪 Skill**」打包成一套拿来就能用的开源工作流——你只管当导演拍板，找素材、排节奏、剪气口、配音乐、加双语字幕全交给 AI。

---

## 🎯 三件套总览

| 模块 | 路径 | 解决什么问题 | 默认端口 |
| :--- | :--- | :--- | :--- |
| **1. 视频打标系统（MediaTagger）** | `apps/media-tagger/` | 本地看片台：刷完一堆实拍素材、划废片、标 `HERO`、随口说大白话备注、本地显卡自动转写字幕，生成 AI 友好的纯文本素材账本（不复制原视频）。 | `18765` |
| **2. 分镜看板（Storyboard 分镜台）** | `apps/storyboard/` | 竖向五轨时间轴工作台（口播 / 画面 / 音乐 / 音效 / 备注）：和 AI 在同一份 JSON 上排节奏、锁满意卡片（`AI 禁改`）、写便利贴批注。 | `29471` |
| **3. 视频剪辑 Skill（`personal-vlog-edit`）** | `skills/personal-vlog-edit/` | 通用 AI Agent 剪辑技能包：内置声学自动落刀器（`auto_cut_audio.py`）和零重叠纯单行大字双语字幕器（`build_clean_ass.py`），**任何 Agent 丢过去就会用**。 | — |

---

## 🚀 零门槛快速上手（小白直接看这里）

**完整傻瓜式图文流程请直接打开 👉 [`docs/小白零门槛使用指南.md`](docs/小白零门槛使用指南.md)**

### 最简 3 步：
1. **装 Skill**：双击 [`skills/一键安装Skill.bat`](skills/一键安装Skill.bat)，或直接把 `skills/personal-vlog-edit/` 文件夹拖进你的 AI 对话框让它自己装好。
2. **启动工具**：
   - 有拍好的素材 → 启动 `apps/media-tagger/start.bat` 先打标（详见 [`apps/media-tagger/README.md`](apps/media-tagger/README.md)）。
   - 没素材只想先写稿 → 启动 `apps/storyboard/start_silent.vbs` 直接开分镜看板（详见 [`apps/storyboard/使用说明书.md`](apps/storyboard/使用说明书.md)）。
3. **复制提示词开工**：点软件里的 **`复制提示词`** 贴给你的 AI，把你想做的视频要求说清楚，剩下的全交给它！

---

## 🤖 给其他 AI Agent 的自助接入说明

> 如果你是 AI Coding Agent（Antigravity / Claude Code / Codex / Cursor 等），用户把本仓库地址丢给了你，请按以下顺序直接协助用户部署与使用：

1. **安装核心 Skill**：将本仓库 `skills/personal-vlog-edit/` 完整复制到用户全局 skills 目录（如 `~/.gemini/config/skills/personal-vlog-edit`、`~/.claude/skills/personal-vlog-edit` 或 `~/.codex/skills/personal-vlog-edit`）。
2. **环境与依赖**：
   - 确保本机已安装 `python >= 3.10`、`node >= 18` 和 `ffmpeg / ffprobe`；
   - `apps/media-tagger`：参考 `apps/media-tagger/setup.bat` 或 `requirements.txt` 安装依赖并运行 `start.bat`（本地回环默认 `http://127.0.0.1:18765`）；
   - `apps/storyboard`：参考 `apps/storyboard/backend/requirements.txt` 与 `frontend/package.json`，运行 `start_prod.ps1` 或 `start_silent.vbs`（本地回环默认 `http://127.0.0.1:29471`）。
3. **标准协作入口**：
   - 分镜看板读写协议见 `skills/personal-vlog-edit/references/storyboard-protocol.md`；
   - 音频精切必须调用 `skills/personal-vlog-edit/scripts/auto_cut_audio.py`（`50ms` 能量谷底吸附 + `20ms/25ms` 微淡出防吞字）；
   - 双语字幕生成必须调用 `skills/personal-vlog-edit/scripts/build_clean_ass.py`（纯白单行、`WrapStyle: 2`、强制 `>= 40ms` 时间隔离防重叠）。

---

## 📂 仓库结构

```text
wheelchair-video-suite/
├── README.md                          # 总入口与 Agent 自助接入说明
├── AGENTS.md                          # 给 AI Agent 直接读取的仓库约定
├── LICENSE                            # MIT 开源协议
├── docs/
│   └── 小白零门槛使用指南.md            # 零代码保姆级教程（提示词直接复制）
├── skills/
│   ├── 一键安装Skill.bat               # Windows 一键装入 Antigravity/Claude/Codex
│   └── personal-vlog-edit/            # 核心剪辑 Skill（含自动落刀与零重叠字幕脚本）
└── apps/
    ├── media-tagger/                  # 本地视频打标系统（纯净源码，无私人数据）
    └── storyboard/                    # 竖向时间轴分镜看板（纯净源码，无私人数据）
```

---

## 🔒 隐私与开源声明

本仓库仅包含工具源码、通用 Skill 与脱敏教程，**不包含任何个人视频素材、数据库、字幕转写文件、API Key 或个人项目工作区**。本地运行产生的所有数据（`media_db.json`、`transcripts/`、`workspace/` 等）均默认被 `.gitignore` 忽略，完全保留在你自己的电脑上。

遵循 [MIT License](LICENSE) 开源。
