# 竖向文本时间轴分镜编辑器（Vertical Timeline Storyboard v2.1）对接协议

本协议适用于 **L2（分镜预案编写）**、**L3（人类审片迭代）** 与 **L4（终稿读取交付剪辑）** 三个环节，与当前实际运行的后端 API（端口 `29471`）和桌面 UI 100% 对齐。

## 1. 工具定位与双通道接入

- **本地服务地址**：`http://127.0.0.1:29471`
- **工作区目录结构（单项目多画布）**：
  ```text
  <WORKSPACE_DIR>/projects/<project_slug>/
  ├── project.json                  # 项目元信息（title、status、media_library_ref、speech_profile、global_style_note）
  ├── raw_script.md                 # 项目级原始文稿
  ├── canvases/
  │   ├── main.json                 # 默认主画布（含完整 blocks、rev、last_write_id、_agent_guide）
  │   └── <canvas_slug>.json        # 人类或 Agent 可自由新建并命名的分支/迭代画布
  ├── exports/                      # 超长提示词导出包
  └── .history/                     # 外部写入前自动备份的历史快照
  ```
- **通道优先级**：
  1. **首选 HTTP API（服务在线时，自动享文件锁、原子写、冲突检测与锁定保护）**：
     - 查项目与画布树：`GET /api/projects`（返回每个项目及其下 `canvases` 列表）
     - 新建/复制画布：`POST /api/projects/{slug}/canvases`（`{ title, canvas_slug?, clone_from? }`）
     - 按需读取画布：`GET /api/projects/{slug}/canvases/{canvas_slug}/timeline?track=...&locked=...&compact=true`（获取最新 `rev`）
     - **局部修改（强烈首选）**：`POST /api/projects/{slug}/canvases/{canvas_slug}/timeline/patch`
       - 请求体：`{ expected_rev, writer: "agent", summary, ops }`
       - 支持的 `ops`：`upsert_block` / `delete_block` / `upsert_emotion_node` / `delete_emotion_node` / `set_meta`
       - 遇 `409 Conflict` 必须重新 `GET` 最新数据再重算补丁，禁止强覆盖；响应中若有 `skipped_locked` 须如实向用户汇报。
     - 校验检查：`POST /api/projects/{slug}/canvases/{canvas_slug}/validate`（交付剪辑前必跑，核查时间倒挂与 `media_links` 断链）。
     - 读写原始文稿：`GET / PUT /api/projects/{slug}/raw-script`
     - 读取/扩展音效库：`GET /api/sfx-library`、`POST /api/sfx-library/items`
     - *(兼容说明：旧路径 `/api/projects/{slug}/timeline` 仍可用，但默认只指向该项目 `main` 画布；生产协作一律显式带 `canvases/{canvas_slug}`。)*
  2. **离线直写兜底（服务未启动时）**：直接读写 `projects/<slug>/canvases/<canvas_slug>.json`，写入前必须先备份原文件到 `.history/`，递增 `rev`、设 `last_writer = "agent"` 并生成新的 UUID `last_write_id`，先写 `.tmp` 再用 `os.replace()` 原子替换。

## 2. 选择性读取顺序（严禁盲读全量）

1. 先调 `GET /api/projects` 确认目标 `slug` 与 `canvas_slug`（不确定要改哪张画布时先问用户，或新建一张分支画布）。
2. 先读目标画布顶部的 `_agent_guide` 和 `project_meta`（获取 `media_library_ref` 关联素材库路径与 `speech_profile` 个人语速参数）。
3. **迭代修改前必读 `track == "notes"` 的全部卡片**，将其视为人类导演的最高优先级批注与好评保留依据。
4. 需要选材时，按 `media_library_ref` 指向的 `media_db.json` / `transcripts_db.json` 用脚本按高权重标签筛选读取，严禁一次性把全量素材库塞进上下文，也严禁将废片或未审阅隔离池私自拉入时间线。

## 3. 同构五轨模型与字段约束（Schema v2.1）

所有轨道共用同构 `blocks` 数组（`id / track / lane / start_sec / end_sec / text / tags / locked / anchor / payload`），**全部五条轨道均为「允许自由留白 + 同轨严格互斥（禁止叠压）」**：

- **`a_roll`（口播主干）**：支持原生 Markdown（用 `**加粗**` 标注重音急刹车词）。默认估算语速 `335 字/分`（重情绪/留白 `220`、沉稳铺垫 `275`、快切爆破 `460`）。**空白间隙默认代表黑幕/纯画面，禁止无故塞入空占位卡；纯混剪/Vlog 允许 `a_roll` 为空。**
- **`b_roll`（画面辅轨）**：**永远单列（`lane: 0`），绝不横向分泳道叠压**。必填 `payload.category`（`actual` | `virtual`）与 `payload.shot_kind`（`live_action` | `photo` | `cg_3d` | `web_motion` | `full_virtual`）；照片与全虚拟场景按需填 `render_mode`（`static` | `ken_burns` | `i2v_diffusion` | `3d_render` | `web_anim`）。卡片 `text` 本身即自然语言画面描述；硬指定素材写入 **`payload.media_links` 数组**（每项含 `asset_id / file_path / source_in / source_out / lock_level / status`），支持单卡挂多条素材。
- **`music`（音乐轨）**：外框记录 `chapter_name`、`source_mode`（`existing_ost | ai_gen`）、`audio_file_path`；内部 `emotion_nodes` 记录沿垂直轴排列的情绪转折点（`id / offset_sec / label / anchor_ref`）。两段音乐接缝处可用 `payload.is_transition: true` 跨接过渡胶囊（**同一接缝处最多只允许 1 个转场块**）。
- **`sfx`（音效轨）**：同构**自然语言大卡片**（自由写整段音效设计），可按需引用 `sfx_library.json` 里的预设词与描述写入 `text` 与 `tags`。
- **`notes`（备注轨）**：区分 `payload.note_kind`（`intent` | `review` | `praise`）与 `payload.author`（`human` | `agent`）。UI 以三段条 `[ 意图 | 批注 | 好评 ]` 展示。

## 4. 六条执行铁律

1. **弹性预演原则**：画布 JSON 是节奏架构与相对结构参考，非逐帧定稿；最终剪辑必须以实拍口播真实气口、情绪停顿与画面观感为准弹性微调。
2. **锁定不可侵犯**：UI 上显示 **`🔒 AI 禁改`**（`locked: true`）的任何卡片，严禁修改、重排内容或删除（含 `text`、`tags`、`payload`、`media_links`、`anchor`），仅允许随前序变动做整体平移。
3. **硬链接优先于正文描述**：`b_roll` 存在 `payload.media_links`（非空数组）时必须优先严格采用指定原片与出入点；为空时再依据正文 `text` 去素材库语义匹配。
4. **绝不删除人类备注**：迭代完成后保留人类写的 `notes` 磁贴；如需向人类汇报修改结果或疑问，新增 `author: "agent"` 的备注卡片。
5. **写入前自检**：确保所有卡片 `start_sec < end_sec`，同轨无重叠，不破坏锚点引用，不虚构不存在的 `media_links` 路径。
6. **四大标准阶段动作**：
   - **纯稿冷启动**：读 `raw_script.md` 切块写入 `a_roll`，并铺初版 `music` 章节与 `b_roll` 画面意图草稿。
   - **反写 Vlog 预案**：通读关联素材库后直接反写初版导演分镜进 `canvases/<canvas_slug>.json`（建议新方案直接新建画布避免覆盖原稿，填入真实 `media_links`、`music` 节点与 `sfx`），供人类进 UI 审片微调。
   - **按备注局部迭代**：只针对 `notes` 批注和未锁定区域走 `timeline/patch` 做外科手术式修改。
   - **终稿交付剪辑**：先跑 `POST /api/projects/{slug}/canvases/{canvas_slug}/validate` 确认无误，再结合锁定片段、硬指定区间、转场块与弹性原则输出最终剪辑工程。
