# dsh-loom P2 设计文档：渐进式目录画像（A+B）、产物落盘协议与工程稳定性收口

> 目标版本：`v0.3.1`（P2 智能上下文与工程健壮性阶段）
>
> 基准提交：`5ac220e`（P0 运行时上下文 + `registerWritableRoot` 多目录可写 + 技能裁决对齐；P1 角色/规则模式编辑 + 删除确认 + 预检细节对齐）
>
> 核心策略：**A（毫秒级轻量指纹保底）+ B（内置 AI 画像 Skill 沉淀到 `manifest.json`）+ 4 行确定性落盘协议**，兼顾零配置税、同构多仓/非代码综合目录的高准确度，以及后续会话零重复扫描开销。

## 1. 背景与要解决的问题

P0 + P1 让项目内多个 `writable` 目录具备了真实的读写能力，但在实际使用中暴露出下一层结构性问题：

1. **目录分工语义缺失**：`<loom-project-context>` 目前只有目录名、路径与 `writable/readonly`，面对「帮我写份评审文档」「新建一个工具脚本」这类未指明路径的指令，模型无法稳定判断产物应落盘到哪个可写目录。
2. **纯规则指纹的局限**：仅靠顶层文件后缀和 `package.json` 只能覆盖约 70% 的简单场景；在两类高频真实场景下区分度明显不足：
   - **同构多仓**（如 `dsh插件` 下多个 `code/node` 插件仓，结构几乎一致）；
   - **非代码综合目录**（如 `论文`、`厦门TOD` 等混放 `.docx` / `.pdf` / `.xlsx` / `.md` / 分析脚本的目录，规则无法判断哪个是原始资料、哪个是草稿、哪个是终稿输出）。
3. **不增加人工「配置税」与业务目录污染**：不能要求用户建项目时手填一堆备注，也不能在每个业务目录里强塞新的配置文件污染 Git。
4. **底层运行稳定性小缺口**：客户端日志 `loom-client.log` 无限追加；多窗口并发保存 `manifest.json` 缺少覆盖保护。

## 2. 核心架构：A + B 渐进式目录画像

### 2.1 数据存放与上下文抽取原则

- **唯一持久化位置**：统一存放在 `$DSH_HOME/projects/manifest.json`，**不写入任何业务目录**，零 Git 污染、桌面端与浏览器端共用：
  - `projects[i].note`（P2 新增可选字段，≤ 400 字）：项目级整体分工与产物落盘约定；
  - `projects[i].members[j].note`（现有 schema 已预留，≤ 200 字）：单个成员目录的业务定位。
- **按会话精准抽取（绝不整包塞入 `manifest.json`）**：
  - `context-injector.js` 只读取**当前会话 `cwd` 命中的项目**，提取项目名、`project.note`、成员路径/角色/用途画像（人工或 AI 沉淀的 `note` 优先，缺失时回退轻量指纹）、可写边界与兄弟规则索引，拼成几百字节的 `<loom-project-context>` 注入；
  - 其它无关项目、内部 `workspaceId`、时间戳永不进入上下文；非项目普通会话零读取、零注入。

### 2.2 方案 A：毫秒级轻量自动指纹（默认保底，零成本）

当某个成员目录尚未配置 `member.note` 时，宿主层 `src/host/folder-scanner.js` + 纯核心 `src/core/folder-profile.cjs` 对该目录执行**仅顶层 1 级**的有界探测（不递归扫盘，单目录预算 `< 5ms`、单文件读取上限 `4KB`）。

- 目录类型标签：`monorepo`、`code/<lang>`（`node`/`python`/`rust`/`go`/`java`/`dotnet`）、`docs`、`data`、`collection`、`workspace`。
- 摘要提取优先级：`member.note`（`source: 'saved'`）> `package.json` / `pyproject.toml` 描述 > `README.md` 首个非徽章 `# 标题` 或正文 > 过滤噪声后的顶层结构摘要（`top-level: ...`）。

### 2.3 方案 B：内置 AI 画像 Skill（`loom-profile-project`）

通过 `src/host/skill-provider.js` 暴露仅在 Loom 项目会话可见的虚拟 Skill `loom-profile-project`（`invocation: { modelInvocable: false, userInvocable: true }`），由用户按需触发深度巡检并经确认后沉淀回 `manifest.json` 的 `project.note` 与 `member.note`。

### 2.4 产物落盘协议

`<loom-project-context>` 统一附带 4 条确定性 `Artifact placement rules`：
1. 修改存量文件永远原地修改，不跨目录复制；
2. 新建文件优先遵循 `Project brief` 与成员 `Purpose`；
3. 未指定目标目录的新建文档/规范/报告：若存在唯一的 `docs` 可写目录则优先写入该目录，否则默认当前启动目录（`*`）；
4. 存在多个同样合适的可写目录时，先读对应目录的 `README.md` / `AGENTS.md`，仍不确定时先向用户确认再创建。

## 3. UI 透明化与工程稳定性收口

- **`ProjectEditor`**：新增可选项目说明（`project.note`）与已勾选成员单行可选用途备注（`member.note`）。
- **`PreflightPanel`**：文件夹详情中展示目录类型标签与生效的用途摘要（区分 `已保存画像` 与 `自动识别`）。
- **日志轮转**：`loom-client.log` 超过 1 MB 时自动重命名为 `loom-client.log.1`。
- **并发保护**：`loadManifest` 返回内容哈希 `revision`（SHA-256 前 12 位），`putManifest` 支持可选 `expectedRevision` 并在不一致时返回 `manifest-conflict`。
