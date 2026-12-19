# dsh-loom 体验与美学优化设计方案（v0.2.8 → v0.3.0）

本文档定义 `dsh-loom` 下一阶段的**侧边栏美学重设计**与**高频工作流体验优化**方案，作为编码实现与验收的统一基准。

---

## 1. 背景、目标与架构边界

### 1.1 当前核心痛点

结合 DSH `0.3.0-rc.3` 实测体验，当前插件在日常高频使用中存在四类明显短板：

1. **顶部工具栏过度挤占首屏**：插件增多后，顶部 `sidebar.panellist`（插件、插件市场、自动化任务、记忆系统等）常占 7–8 行（约 270px），直接把工作区与会话压到屏幕底部。
2. **三段纵向堆叠导致大量会话时导航困难**：项目下会话达到数十条后，「工作区」和「聊天」被推到滚动区深处，切换成本高。
3. **侧边栏视觉与 DSH 0.3 原生设计语言割裂**：搜索栏悬空无质感、左轴线未对齐、双箭头叠罗汉、会话行缩进过深（约 44px）导致中文标题过早截断，且未接入 `ui-sidebar` 的滚动接力。
4. **多文件夹项目的日常操作断层**：项目下的会话看不出 `cwd` 来源文件夹、只能从默认起点新建会话、编辑器无法修改成员 `writable`/`readonly` 角色或排序、预检暴露原始 `workspaceId` 且缺少对话内直达入口。

### 1.2 设计边界（明确什么不做）

- **不抢占 `sidebar` 主槽位**：`SidebarRoot` 重度耦合双端窗口拖拽、56px 缩略轨道动画、焦点陷阱与快捷键，插件只基于稳定扩展面协作，绝不整块替换 `sidebar`。
- **不绕过 DSH 单根写入沙箱**：继续诚实展示写入边界，只优化用户对“当前会话落在哪个目录、哪里可写”的即时感知。
- **全部依赖 DSH 0.3 稳定契约**：
  - 槽位：`sidebar.workspaces`、`sidebar.session.action`、`conversation.session.header.utilities`
  - DOM 集成标记：`[data-sidebar-scrollport]`（`ui-sidebar` 文档承诺的稳定标记）
  - 继承 CSS 变量：`--dsh-sidebar-inline-padding`、`--dsh-sidebar-row-padding`、`--dsh-sidebar-label-gap`、`--dsh-sidebar-paint-inset`、`--dsw-*` 语义色板
  - 滚动钩子：`sidebar.workspaces` 下发的 `useSectionScroller`

---

## 2. 模块一：顶部工具栏一键折叠（方案 A）

### 2.1 挂载位置与外观

通过 `sidebar.session.action` HOC 槽位，在「新会话」按钮右侧挂载一个轻量折叠控制按钮：

- **宽栏展开态（`wide === true`）**：与「新会话」共享同一行（`gap: 6px`），按钮尺寸 `36×36px`，沿用与「新会话」一致的白底（`var(--dsw-alias-bg-base)`）、细描边（`var(--dsw-alias-border-l3)`）与圆角，视觉上成为一体。
- **两态图标与微提示**：
  - **展开态**（工具栏可见）：显示向上收起图标（`IconChevronUpOutlineRegular`），Hover Tooltip：`收起工具栏（{count}）`。
  - **收起态**（工具栏隐藏）：显示向下展开图标（`IconChevronDownOutlineRegular`），右下角叠放一个极轻的 `10px` 灰色数字角标（动态统计 `<nav>` 内可见入口数，如 `8`），Hover Tooltip：`展开工具栏（{count}）`。
- **优雅降级**：
  - 侧边栏处于 56px 窄轨（`wide === false`）时，HOC 直接原样返回 `children`，不渲染按钮。
  - DOM 中不存在 `[data-sidebar-scrollport] > nav` 时，自动隐藏按钮，避免空操作。

### 2.2 折叠机制与状态持久化

- 点击切换 `[data-sidebar-scrollport]` 上的属性 `data-loom-tools-collapsed="true"`。
- CSS 规则（遵守 `prefers-reduced-motion`）：
  - 展开态：`[data-sidebar-scrollport] > nav` 保持原生流式布局；
  - 收起态：`[data-sidebar-scrollport][data-loom-tools-collapsed="true"] > nav` 应用 `max-height: 0; opacity: 0; margin-top: 0; margin-bottom: 0; overflow: hidden; pointer-events: none;`，过渡 `200ms var(--ds-ease-in-out)`。
- 偏好持久化至 `localStorage`（key：`dsh-loom:tools-collapsed`），重启与刷新后保持上次状态。

---

## 3. 模块二：侧边栏美学重设计（对齐 DSH 0.3 + 2B 横向分段 Tab）

### 3.1 整体视觉结构

```text
  [🐋 DSH 本地构建]                              [◫]
  ┌──────────────────────────────┐  ┌────┐
  │         ⊕ 新会话              │  │ ⌄8 │  ← 方案 A：顶部工具栏折叠按钮
  └──────────────────────────────┘  └────┘
  ┌──────────────────────────────────────┐
  │ 🔍  搜索会话…                    [🎛] │  ← 微底色圆角搜索条（内嵌高级搜索）
  └──────────────────────────────────────┘
  ┌────────────┬────────────┬────────────┐
  │ 🗂 项目 4  │ 📁 工作区13│ 💬 聊天 1  │  ← 方案 2B：三段式带图标横向胶囊 Tab
  └────────────┴────────────┴────────────┘
  项目列表                                 +  ← 当前 Tab 轻量动作条（按 Tab 变化）
  🗂  厦门TOD 璞瑞                             ← L2：16px 图标（hover 切 ⌄），字重 500
      客厅家具摆放新方案设计    app    51 天   ← L3：轻缩进 12px + 来源目录微胶囊
      核对尺寸并推进渲染图      docs   86 天
      展开其余 3 个会话
  🗂  dsh-project
```

### 3.2 搜索栏重设计

- **容器质感**：高度 `32px`，水平外边距对齐「新会话」，圆角 `var(--dsw-radius-md)`（8px）。常态采用轻底色 `color-mix(in srgb, var(--dsw-alias-interactive-bg-hover) 55%, transparent)` + `0.5px` 细描边 `var(--dsw-alias-border-l3)`；聚焦时切换为 `var(--dsw-alias-bg-base)` + 主题色边框 `var(--dsw-alias-state-business-primary)`。
- **内嵌动作**：左侧 `16px` 放大镜对齐 `20px` 主轴；右侧内嵌 `24×24px` 按钮区——有输入时显示 `×` 清除按钮，常驻高级全文搜索入口（`IconSlidersTwoOutlineRegular`，Tooltip：`高级全文搜索`）。
- **跨 Tab 搜索体验（2B 关键细节）**：
  - 当搜索框非空时，**同时检索三个分区**，并在 3 个 Tab 上实时切换为**命中计数**（例如 `项目 2`、`工作区 1`、`聊天 0`）；
  - 若当前所在 Tab 命中数为 0 而其他 Tab 有命中，自动提示或允许一键切过去，避免“人在项目 Tab 搜不到工作区会话”的困惑。

### 3.3 三段式横向胶囊 Tab（方案 2B）

- **形态**：位于搜索栏正下方，3 等分 Segmented Control，槽底色 `color-mix(in srgb, var(--dsw-alias-interactive-bg-hover) 60%, transparent)`，圆角 `var(--dsw-radius-md)`，内边距 `2px`，高度 `32px`。
- **选中态**：`background: var(--dsw-alias-bg-base)` + 极轻投影（`0 1px 2px rgba(0,0,0,0.06)`），文字 `font-weight: 500`、`var(--dsw-alias-label-primary)`，呼应「新会话」与底部卡片的卡片质感。
- **图标与文案**：
  - `项目`：叠层/多目录图标（14px）+ `项目` + 数量
  - `工作区`：单文件夹图标（14px）+ `工作区` + 数量
  - `聊天`：气泡图标（14px）+ `聊天` + 数量
  - 窄侧边栏宽度下数量采用紧凑字号（`11px`、`label-tertiary`）与 `white-space: nowrap`，防止文字折行。
- **分区专属操作条**：Tab 下方保留一行极轻（`26px` 高）的上下文操作条：
  - `项目` Tab：左侧轻量说明或留白，右侧 `+ 新建项目` 按钮；
  - `工作区` Tab：右侧 `+ 添加工作区` 按钮；
  - `聊天` Tab：右侧 `+ 新建聊天` 与默认目录设置菜单 `⋯`。
- **持久化**：当前激活 Tab 存入 `localStorage`（key：`dsh-loom:active-tab`，默认 `projects`）。

### 3.4 实体容器行（L2）与会话行（L3）规范

1. **严格复用 DSH 0.3 行几何与滚动契约**：
   - 接入 `sidebar.workspaces` 下发的 `useSectionScroller`，绑定列表滚动容器，恢复 DSH 原生的指针静默滚动条与滚轮接力。
   - 所有行高统一 **`32px`**（原 34px），使用：
     ```css
     border-inline: var(--dsh-sidebar-paint-inset) solid transparent;
     background-clip: padding-box;
     padding-inline-start: calc(var(--dsh-sidebar-row-padding) - var(--dsh-sidebar-paint-inset));
     border-radius: var(--dsw-radius-md);
     ```
     确保悬浮胶囊宽度和左侧 `20px` 图标轴线与上方「插件 / 自动化任务」像素级对齐。

2. **L2 实体行（项目行 / 工作区行）**：
   - 因为 L1 已提升为横向 Tab，L2 可以干净地承担类型图标角色：
     - **项目行**：左侧 `16px` 槽位常态显示多目录/叠层图标，名称 `14px`、`font-weight: 500`、`label-primary`；
     - **工作区行**：左侧 `16px` 槽位常态显示单文件夹图标，已归属项目的行在右侧以极轻胶囊展示归属项目名；
     - **Hover 交互**：复刻 DSH 原生 `Rows.module.css`，鼠标悬停整行时前置图标平滑切为折叠箭头（`⌄` / `›`），右侧显露 `+` 与 `⋯` 操作按钮。

3. **L3 会话行（释放标题空间）**：
   - **取消粗竖线和双重缩进**：去掉原 `margin-left: 14px + padding-left: 7px` 外加 `16px` 占位槽的 44px 重缩进，改为**轻缩进 `12px`**（仅在运行中/有状态时显示微小 `StateDot`），单行可多展示 **4–6 个汉字**。
   - **字重与色阶**：常态 `13.5px`、`var(--dsw-alias-label-secondary)`；选中/当前会话提亮至 `var(--dsw-alias-label-primary)` + `font-weight: 500` + 原生悬浮底色 `var(--dsw-alias-interactive-bg-hover)`。
   - **多成员项目来源标签**：当项目成员数 `>= 2` 时，在会话行右侧时间戳左侧显示一个极克制的来源文件夹微胶囊（`11px`、最大宽 `64px` 截断、`label-tertiary`），hover 显示完整路径，一眼明确该会话的 `cwd` 与 `workspace-write` 可写边界。
   - **「展开其余 N 个会话」**：对齐会话文字左轴，`12px` `label-tertiary`，hover 变主色并带圆角浅底色。

---

## 4. 模块三：第二批高频工作流体验优化

### 4.1 会话顶部栏项目上下文徽章 + 一键预检

- **挂载槽位**：复用已接入的 `conversation.session.header.utilities`。
- **展示条件**：当前打开会话的 `cwd` 命中至少一个 Loom 项目成员目录时显示。
- **形态**：紧凑胶囊徽章（如 `🗂 厦门TOD 璞瑞 · app`），hover 提示当前会话所属项目、成员数及当前活动目录（可写目录）。
- **交互**：点击直接打开当前会话对应的「上下文预检」弹窗（并自动以当前会话 `cwd` 对应的工作区作为 `activeWorkspaceId` 计算预检）；若当前目录同时属于多个项目，点击可切换查看各项目的预检。

### 4.2 上下文预检可读性与结构化双语化

- **展示工作区标题而非原始 ID**：Host 侧 `preflight` 返回结果中为每个成员、技能、冲突项、指令文件与静默项补充 `workspaceTitle`（回退为目录 basename），客户端 UI 与复制文本优先展示标题。
- **结构化 i18n（修复已知中文硬编码缺陷）**：
  - `src/core/context-plan.cjs` 的 `describeWriteBoundary` 与 `silent` 项不再产出硬编码中文散文，改为返回结构化描述符（如 `{ mode, writable, activeWorkspaceId, activeWorkspaceTitle }` 与 `{ workspaceId, workspaceTitle, reason, level }`）；
  - 客户端通过 `dictionaries`（`zh` / `en`）按当前语言渲染完整文案，彻底消除英文界面混显中文的问题。

### 4.3 按指定成员文件夹新建会话

- 保留项目行 `+` 按钮的一键快捷行为（直接从 `defaultWorkspaceId` 或第一个成员开启新会话）。
- 在项目行 `⋯` 菜单中新增「在指定文件夹新建会话」分组（当成员数 `>= 2` 时显示），直接列出项目内所有已解析成员工作区名称，点击即在该文件夹启动新会话，无需再切去「工作区」Tab 寻找。

### 4.4 `ProjectEditor` 完整化

- **角色切换（`writable` / `readonly`）**：已勾选成员行上增加轻量角色切换控件（不再只是只读静态文本），保存时同步写入 `manifest.json`。
- **成员排序**：为已勾选成员提供「上移 / 下移」按钮（或紧凑排序控制），让用户可以直接在 UI 中调整同名技能冲突的声明顺序，不再需要手改 JSON 文件。

### 4.5 侧边栏状态与细节鲁棒性

- **折叠与展开状态持久化**：`collapsed`（项目/工作区折叠态）与 `expanded`（“展开其余 N 个会话”）同步持久化到 `localStorage`，刷新/重启不再重置。
- **删除项目二次确认**：点击项目 `⋯` 菜单中的「删除」时，弹出轻量确认 `Modal`（明确说明“仅移除项目分组，不删除任何文件夹或会话记录”），防止手滑误删。
- **Windows 路径归属归一化**：`src/core/sections.cjs` 的 `idsByCwd` 映射与查询统一改为使用 `normalizeComparablePath`（与 `src/index.js` 保持一致），消除 Windows 盘符大小写（`D:\` vs `d:\`）或尾部斜杠差异导致会话意外掉进「聊天」段的风险。

---

## 5. 分阶段实施计划与验收清单

### 5.1 阶段拆分

| 阶段 | 目标版本 | 范围 | 涉及主要文件 |
|---|---|---|---|
| **Phase 1：侧边栏结构与美学升级** | `v0.2.8` | 顶部工具栏一键折叠（方案 A）、搜索栏重设计、2B 横向分段 Tab + 跨 Tab 搜索计数、DSH 0.3 原生行几何对齐、`useSectionScroller` 接入、L2/L3 缩进与视觉优化、Tab 与折叠态 `localStorage` 持久化 | `src/client.cjs`、`test/` |
| **Phase 2：项目工作流与预检闭环** | `v0.3.0` | 会话顶部栏项目上下文徽章、预检工作区标题化与结构化 i18n、会话行来源目录微胶囊、按指定成员新建会话、`ProjectEditor` 角色切换与成员排序、删除项目确认弹窗、`sections.cjs` Windows 路径归一化 | `src/core/context-plan.cjs`、`src/core/sections.cjs`、`src/index.js`、`src/client.cjs`、`test/` |

### 5.2 验收清单

- [ ] **工具栏折叠（方案 A）**：宽栏下点击按钮平滑收起/展开顶部 8 项工具栏，角标数字与实际条目一致；刷新页面状态保持；56px 窄轨下按钮自动隐藏且不破坏轨道布局。
- [ ] **2B 横向 Tab 与搜索**：三段切换流畅，大量会话（40+）下「工作区」与「聊天」一键可达；输入搜索词时三个 Tab 同步显示各自命中数。
- [ ] **DSH 0.3 视觉一致性**：浅色 / 深色主题下，图标左轴线（20px）、悬浮高亮胶囊宽度、行高（32px）、静默滚动条与滚动接力均与 DSH 原生侧边栏一致；会话长标题较旧版明显减少截断。
- [ ] **工作流闭环**：对话顶部徽章能一键打开当前会话的上下文预检；预检界面与复制文本全部显示工作区标题且中/英文界面无混显；编辑器可正常切换 `writable`/`readonly` 与调整顺序且不丢失失联成员；删除项目需二次确认；Windows 下不同大小写路径归属准确。
- [ ] **构建与测试**：`npm run verify`（syntax check + esbuild client bundle + `node --test`）全部通过。
