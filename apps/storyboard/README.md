# 竖向文本时间轴分镜编辑器（Vertical Timeline Storyboard v2.0）

> **一句话看懂它是干嘛的**：这是一个像“写文档一样排视频”的竖向分镜工作台。你和 AI 在同一份纯文本时间轴（JSON）上协同写台词、摆画面、锁满意的卡片、留待改的备注，告别在剪辑软件里来回拖轨道和截图沟通的麻烦。

---

## 1. 核心玩法 / 它是怎么运转的

你可以把它想象成 **「可协作的乐高分镜板 + 纯文本账本」**：

```text
   你（浏览器 / 桌面独立窗口）                 AI 助手 / 外部脚本
             │                                       │
             ▼                                       ▼
   ┌──────────────────┐                    ┌──────────────────┐
   │  frontend/       │   HTTP / WebSocket │  直接读写纯文本   │
   │  React 竖向分镜UI │◄──────────────────►│  timeline.json   │
   └────────┬─────────┘                    └────────┬─────────┘
            │                                       │ 实时监听变更
            ▼                                       ▼
   ┌─────────────────────────────────────────────────────────┐
   │  backend/ (FastAPI · 默认端口 29471)                     │
   │  ├─ 原子写入 & 409 冲突保护（防止两个人同时写坏数据）      │
   │  ├─ 锁定卡片保护（你锁住的镜头，AI 批量更新时绝不乱动）    │
   │  ├─ .history/ 自动快照（每次外部改写前留存最近 20 份）     │
   │  └─ Prompt Bridge（一键把局部上下文打包成给 AI 看的文本）  │
   └────────────────────────┬────────────────────────────────┘
                            │
                            ▼
             workspace/（纯文本 JSON/MD 唯一真相源）
```

### L0–L4 人机协作流（大白话版）
把“从零想法到定稿分镜”分成 5 个清晰的层级，人只管拍板和改味道，AI 负责批量搬砖：
- **L0 原始素材/灵感输入**：确定这条片子的核心主题、目标观众和素材清单；
- **L1 骨架结构**：先定大段落（开场钩子、主体节奏、收尾），不纠结单句词；
- **L2 竖向分镜卡片**：把每一镜拆成竖向排列的五轨卡片（口播、画面、音效/配乐、字幕/花字、备注）；
- **L3 局部锁定与微调**：你对满意的卡片点「锁定」，剩下的通过 Prompt Bridge 导出指令让 AI 局部重写（Patch / Apply 时自动跳过已锁卡片）；
- **L4 核对定稿与下游交接**：时间轴节奏通顺后，直接把 `timeline.json`（或 `exports/` 导出的 Markdown）交给剪辑脚本或人工精剪。

---

## 2. 怎么用 / 怎么跑起来

### 方式一：无黑框桌面版（日常最推荐）
双击仓库根目录的 [`start_silent.vbs`](start_silent.vbs)：
- 它会自动优先使用 `backend\.venv\Scripts\pythonw.exe` 静默启动 [`desktop_app.py`](desktop_app.py)；
- **预期结果**：弹出独立桌面分镜窗口，右下角出现系统托盘图标；点窗口右上角 `X` 默认只是**隐藏到托盘**（后台 `127.0.0.1:29471` 保持常驻），右键托盘选「退出全部服务」才会彻底关闭。
- 如需在桌面放快捷方式，可运行根目录的 [`create_desktop_shortcut.ps1`](create_desktop_shortcut.ps1)。

### 方式二：单端口生产模式（浏览器访问 `29471`）
```powershell
.\start_prod.ps1
```
- 如果还没有 `frontend/dist`，脚本会自动先跑 `npm run build`；
- **预期结果**：FastAPI 直接托管前端静态页面，浏览器打开 `http://127.0.0.1:29471` 即可使用；关闭命令行窗口即安全停服（所有修改实时原子落盘）。

### 方式三：前后端分离开发模式（改界面时用）
```powershell
.\start.ps1
```
- **预期结果**：同时启动后端 `http://127.0.0.1:29471` 和前端 Vite 热更新 `http://127.0.0.1:29472`（`/api` 与 `/api/ws` 自动代理到后端）。

### 如何新建空白项目
1. 启动软件后，在界面中直接新建项目（会在 `workspace/projects/<project_slug>/` 下自动创建项目目录与初始化 `timeline.json`）；
2. 如果你拿到的是刚克隆下来的仓库（没有 `workspace/` 目录），**直接启动即可**，后端会自动按 `WORKSPACE_DIR`（默认 `./workspace`）初始化空的工作区结构，不需要手动拷贝任何私人数据。

### 环境变量说明

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `BACKEND_HOST` | `127.0.0.1` | 后端监听地址，Docker/VPS 部署时可设为 `0.0.0.0` |
| `BACKEND_PORT` | `29471` | FastAPI 后端端口（同步影响 Prompt Bridge 与 Vite 代理目标） |
| `FRONTEND_PORT` | `29472` | Vite 开发服端口（`strictPort: true`） |
| `WORKSPACE_DIR` | `./workspace` | 纯文本工作区根目录（含 `projects/`、`sfx_library.json`、`workspace_config.json`） |
| `AUTH_ENABLED` | `false` | 是否开启 `/api/*` 轻量鉴权（开启时支持 `Bearer <API_TOKEN>` 或 Basic Auth） |
| `API_TOKEN` | `""` | `AUTH_ENABLED=true` 时生效的 Bearer Token |
| `BASIC_AUTH_USER` / `BASIC_AUTH_PASS` | `admin` / `""` | `AUTH_ENABLED=true` 时生效的 Basic Auth 凭据 |

---

## 3. 文件夹大白话地图

```text
vertical-timeline-storyboard/
├── desktop_app.py              # 桌面套壳入口（pywebview + pystray 系统托盘常驻后端，与业务解耦）
├── start_silent.vbs            # 双击无黑框启动 desktop_app.py
├── start_prod.ps1              # 单端口生产模式启动（托管 frontend/dist，默认 29471）
├── start.ps1                   # 开发模式启动（后端 29471 + 前端 Vite 29472）
├── create_desktop_shortcut.ps1 # 创建 Windows 桌面快捷方式
├── requirements-desktop.txt    # 桌面壳额外依赖（服务器部署不需要装）
├── assets/                     # 应用图标资源（storyboard.ico）
├── backend/                    # FastAPI 后端（数据安全与接口都在这）
│   ├── app/
│   │   ├── main.py             # API 路由、WebSocket 与静态托管入口
│   │   ├── config.py           # 环境变量、路径与端口配置
│   │   ├── models.py           # 五轨分镜数据模型（Schema v2.0）
│   │   ├── storage.py          # 原子写入、锁保护、409 冲突检测、.history 快照
│   │   ├── prompts.py          # Prompt Bridge 导出与组装逻辑
│   │   ├── watcher.py          # 监听 workspace 外部文件改动并实时通知前端
│   │   └── auth.py             # 可选的 Bearer / Basic Auth 鉴权
│   ├── tests/                  # 后端自动化测试
│   └── requirements.txt        # 后端依赖清单
└── frontend/                   # 前端界面（React + TypeScript + Vite）
    ├── src/                    # 竖向时间轴编辑 UI 源码
    ├── package.json            # 前端依赖与构建命令
    └── vite.config.ts          # Vite 配置与 /api 反向代理
```

运行期纯文本数据目录（默认 `./workspace`，可通过 `WORKSPACE_DIR` 修改）：
```text
workspace/
├── workspace_config.json          # 全局配置
├── sfx_library.json               # 全局音效预计算库（支持 UI 即时新建）
└── projects/
    └── <project_slug>/
        ├── timeline.json          # 核心五轨同构数据库（Schema v2.0）
        ├── exports/               # 超长 Prompt Bridge 自动导出的 .md 包
        └── .history/              # 外部写入前自动留存的最近 20 份纯文本快照
```

---

## 4. 版本与未入库说明

- **当前版本 Tag**：`v2.0.0`（仓库可见性：`PRIVATE`）
- **刻意没有上传进 Git 的内容**（见 `.gitignore`）：
  - `workspace/`：里面是你的**个人分镜项目、台词草稿、导出包和历史快照**，属于私人创作数据，因此刻意不入库；新环境启动时会自动建立干净的空白工作区；
  - `.venv/`、`frontend/node_modules/`、`frontend/dist/`：依赖环境与构建产物；
  - `*.log`、`*.tmp` 及 `*.mp4` / `*.mov` / `*.wav` 等媒体大文件。

---

## 5. 给未来 AI 的接手卡片

- **核心入口文件**：
  - 后端 API 入口：[`backend/app/main.py`](backend/app/main.py)
  - 数据读写与锁保护核心：[`backend/app/storage.py`](backend/app/storage.py)
  - 五轨数据模型定义：[`backend/app/models.py`](backend/app/models.py)
  - 桌面壳入口：[`desktop_app.py`](desktop_app.py)
- **依赖的本机工具链**：
  - 后端虚拟环境：`backend/.venv`（Python）
  - 前端工具链：`Node.js` + `npm`（位于 `frontend/`）
  - 桌面壳可选依赖：`requirements-desktop.txt`（`pywebview`、`pystray`、`Pillow`）
- **修改后怎么验证**：
  ```powershell
  # 后端核心测试（并发原子写、409 冲突、Patch 跳过锁定卡片、Apply 锁保护、Range 音频流）
  cd backend
  .\.venv\Scripts\python.exe -m pytest -v

  # 前端严格类型校验与生产打包
  cd frontend
  npm run build
  ```
- **绝对不能踩的坑**：
  1. **绝不绕过锁定卡片保护**：AI 外部 Patch/Apply 必须走后端既有规则，用户锁定的卡片不能覆盖。
  2. **别把桌面壳依赖（`pywebview`/`pystray`）写进 `backend/requirements.txt`**：后端必须保持纯 B/S Server-Ready，服务器无界面环境也能直接跑。
  3. **别强行覆盖 `workspace/` 或提交个人分镜数据进 Git**：所有创作数据都留在本地 `.gitignore` 忽略的 `workspace/` 中。
  4. **修改前端后记得 `npm run build`**：`start_prod.ps1` 与 `desktop_app.py` 都是直接托管 `frontend/dist` 静态产物的。
