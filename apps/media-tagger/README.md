# MediaTagger · 本地视频打标与 AI 粗剪素材底座

> **一句话看懂它是干嘛的**：这是一个装在你自己电脑上的独立桌面看片台，用来快速刷完一堆实拍视频、随手给好镜头打星标/记备注、自动用本地显卡生成双语字幕，最后输出干净的纯文本“素材账本”，让后面的 AI 剪辑助手直接按账本挑镜头粗剪。**不复制原视频、不传云端、不占双倍硬盘。**

---

## 1. 核心玩法 / 它是怎么运转的

你可以把它想象成 **「电影院放映间 + 速记员的索引卡柜」**：

```text
  你硬盘里的原始视频（原封不动，只读路径）
              │
              ▼
   ┌──────────────────────────┐
   │  桌面壳 (main.py /       │  ← 无黑框独立窗口（pywebview + WebView2）
   │  launcher.py)            │    关闭窗口即自动停掉所有后台线程
   └────────────┬─────────────┘
                │ 同进程本地回环 (127.0.0.1)
                ▼
   ┌──────────────────────────┐
   │  本地后端 (backend/)     │  ← FastAPI + 文件监听 + 媒体预处理
   │  ├─ 抽帧雪碧图/预览代理   │    调用本机 ffmpeg 生成流畅预览
   │  ├─ 后台语音转写 + 翻译   │    faster-whisper (CUDA 优先) + 本地英译中
   │  └─ 明文 JSON 账本读写    │    media_db.json / transcripts/{clip_id}.json
   └────────────┬─────────────┘
                │ 推送进度 & 响应按键
                ▼
   ┌──────────────────────────┐
   │  操作界面 (frontend/)    │  ← React + Vite + Tailwind
   │  播放 / 倍速 / 打标 / 墙  │    全程键盘盲操，支持撤销
   └──────────────────────────┘
```

**日常工作流**：
1. 打开软件 → 把视频文件夹拖进去（或点弹窗选目录）；
2. 后台自动做预览缩略图、12 帧雪碧图，并悄悄排队用本地 GPU（`faster-whisper` 识别语音，默认面向 `faster-whisper-large-v3-turbo` 级别本地工作流；无 GPU 时自动降级 CPU `int8`）转写字幕、非中文自动本地英译中（`argostranslate` / MarianMT）；
3. 你一边按 `Space` / 长按 `→` 3 倍速刷片，一边按 `Y`（超级好）/ `N`（废片）/ `O`（前后高光）/ `M`（写备注）；
4. 所有结果实时写入纯文本 JSON，下游 AI Agent 直接读 `media_db.json`、`transcripts/{clip_id}.json` 和 `agent_index/` 即可写剪辑方案。

---

## 2. 怎么用 / 怎么跑起来

### 方式一：双击直接启动（最省事）
双击仓库根目录的 [`start.bat`](start.bat)，它会自动调用本机 `.venv\Scripts\python.exe` 启动 [`main.py`](main.py)。

- **预期结果**：弹出独立的 `MediaTagger` 桌面窗口（**不会打开 Chrome/Edge 外部浏览器**），后台在 `127.0.0.1` 自动选空闲端口启动 FastAPI（默认尝试 `18765`，被占则自动切随机端口）。

### 方式二：命令行启动（可指定数据目录）
```powershell
C:\_dev\work\media-tagger\.venv\Scripts\python.exe C:\_dev\work\media-tagger\main.py

# 如果想把生成的 JSON 账本和缓存放到别的目录：
C:\_dev\work\media-tagger\.venv\Scripts\python.exe C:\_dev\work\media-tagger\main.py --data-dir <你的工作区路径>
```

### 方式三：创建无黑框桌面快捷方式
双击根目录的 [`创建桌面快捷方式.bat`](创建桌面快捷方式.bat)（内部运行 [`create_shortcut.py`](create_shortcut.py)），会在 Windows 桌面生成一个叫 `MediaTagger.lnk` 的快捷方式，调用 `.venv\Scripts\pythonw.exe` + [`launcher.py`](launcher.py) 实现**无黑框启动**。

### 常用默认快捷键（按 `,` 可可视化改键，按 `?` 随时查看）

| 按键 | 作用 |
| :--- | :--- |
| `Space` | 播放 / 暂停 |
| 长按 `→` / 短按 `←` `→` | 长按 3.0x 倍速快进（松开瞬回 1.0x）；短按 ±3s 步进 |
| `O` | 一键生成前后高光（默认前 2s / 后 2s） |
| `I` | 反应补偿起点（默认回溯 2s） |
| `P` | 精准开 / 闭高光区间 |
| `M` | 暂停并聚焦最新高光备注框（回车恢复播放） |
| `Y` / `N` | 超级好 ⭐ / 废片 🗑️（待标态按 `N` 秒过自动跳下一条） |
| `↓` / `Ctrl+Enter` | 标记已标并切下一条 |
| `↑` / `Ctrl+Z` | 退回上一条 / 撤销 |
| `G` | 沉浸打标态 / 视觉回溯墙 零延迟互切 |
| `C` / `F` | 折叠或展开双语字幕侧栏 / 底部胶片条 |
| `T` / `/` / `Esc` | 聚焦新增标签 / 聚焦整条备注 / 退出输入焦点或取消未闭合高光 |

---

## 3. 文件夹大白话地图

```text
media-tagger/
├── main.py                  # 主入口：起本地 FastAPI 服务 + 开 pywebview 独立窗口 + 接管原生拖拽/选文件弹窗
├── launcher.py              # 无黑框桌面启动器（配合桌面快捷方式 pythonw.exe 使用）
├── start.bat                # Windows 双击一键启动脚本（调用 .venv 跑 main.py）
├── create_shortcut.py       # 生成桌面无黑框快捷方式 MediaTagger.lnk 的脚本
├── 创建桌面快捷方式.bat      # 双击调用 create_shortcut.py 的入口
├── backend/                 # Python 后端（数据处理、AI 转写、文件监听都在这）
│   ├── config.py            # 全局配置、支持格式、默认快捷键、CUDA DLL 路径注册
│   ├── server.py            # FastAPI 路由与运行时容器 AppRuntime
│   ├── asr_worker.py        # 后台语音识别与本地英译中引擎（ffmpeg 解码 16kHz + faster-whisper）
│   ├── media.py             # 视频元信息读取、缩略图/雪碧图/代理生成
│   ├── pipeline.py          # 预处理任务调度流水线
│   ├── store.py             # 明文 JSON 数据库读写（MediaStore）
│   ├── agent_index.py       # 给下游 AI Agent 读的索引生成逻辑
│   ├── watcher.py           # 监听素材目录变化，新增视频自动入库
│   ├── events.py            # 内部事件总线（向前端推送实时进度）
│   └── presets.py           # 预设标签与工作流配置
└── frontend/                # 前端界面（React + TypeScript + Vite）
    ├── src/                 # 界面源码
    ├── public/              # 静态图标等资源
    ├── package.json         # 前端依赖与构建脚本
    └── vite.config.ts       # Vite 开发与打包配置
```

运行后会在程序根目录（或 `--data-dir` 指定的目录）自动生成的**本地数据文件**：
- `media_db.json`：主素材库（只存相对路径链接，绝不复制原视频）
- `transcripts/{clip_id}.json`：独立分表双语字幕文件（方便下游 AI 按条读取）
- `settings.json`：快捷键与参数持久化配置
- `projects.json` / `tag_groups.json` / `agent_index/`：项目分组、标签组与 AI 检索索引
- `.cache/`：12 帧雪碧图、封面缩略图、预览代理缓存

---

## 4. 版本与未入库说明

- **当前版本 Tag**：`v1.0.0`（仓库可见性：`PRIVATE`）
- **刻意没有上传进 Git 的内容**（见 `.gitignore`）：
  - `.venv/`、`frontend/node_modules/`、`frontend/dist/`：本地依赖与打包产物，体积大且可重建；
  - `.cache/`：抽帧雪碧图、缩略图和预览代理视频，属于随时能重新生成的缓存；
  - `media_db*.json`、`transcripts/`、`transcripts_db.json`、`agent_index/`、`projects.json`、`settings*.json`、`tag_groups.json`：你的个人素材库账本、字幕和偏好配置，避免个人拍摄记录与大体积运行数据污染代码库；
  - `launcher.log`、`*.log`、`*.mp4`、`*.mov`、`*.jpg`、`*.wav` 等媒体大文件与日志。

---

## 5. 给未来 AI 的接手卡片

- **核心入口文件**：
  - 桌面启动入口：[`main.py`](main.py)（含 `NativeBridge` 原生桥接和 CUDA DLL 初始化）
  - 后端服务入口：[`backend/server.py`](backend/server.py)
  - 语音识别入口：[`backend/asr_worker.py`](backend/asr_worker.py)
  - 全局默认配置：[`backend/config.py`](backend/config.py)
- **依赖的本机工具链**：
  - Python 虚拟环境：`C:\_dev\work\media-tagger\.venv`（基于本机 `C:\Python312` 创建）
  - 音频解码与媒体处理：本机 `ffmpeg`（需在 `PATH` 中可用）
  - GPU 加速转写：`faster-whisper`（CUDA float16，本地工作流常用 `faster-whisper-large-v3-turbo` 模型，自动注册 pip CUDA/cuDNN DLL；无 GPU 自动回退 CPU `int8`）
  - 桌面窗口：`pywebview`（Windows Edge WebView2）
  - 前端构建：`Node.js` + `npm`（位于 `frontend/`）
- **修改后怎么验证**：
  - 改后端后：重启 `start.bat` 或 `.venv\Scripts\python.exe main.py`，确认窗口正常弹出且 `/api/health` 返回 200；
  - 改前端后：在 `frontend/` 执行 `npm run build` 重新生成 `frontend/dist/`，确保 `main.py` 加载到最新构建产物；
  - 改转写逻辑后：丢入一条带人声的短视频，确认 `transcripts/{clip_id}.json` 正常落盘且中文翻译字段有效。
- **绝对不能踩的坑**：
  1. **严禁改成自动打开外部浏览器**：红线要求独立 `pywebview` 桌面窗口运行，且需要原生拖拽获取本地绝对路径。
  2. **绝不复制用户原视频**：`media_db.json` 只保存引用路径；预览代理和雪碧图统一放 `.cache/`。
  3. **别删除 `register_cuda_dll_dirs()` 的前置调用**：必须在导入/初始化推理相关库之前执行，否则 Windows 下 CUDA/cuDNN DLL 可能找不到导致退回慢速 CPU。
  4. **绝不把 `.cache/` 或 `media_db*.json` 提交进 Git**：它们含个人素材路径与大缓存。
