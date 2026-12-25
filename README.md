# dsh-loom

[English](docs/README.en.md) | 中文

<p>
  <a href="https://github.com/fryghost/dsh-loom/actions/workflows/ci.yml"><img src="https://github.com/fryghost/dsh-loom/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/DSH-0.2%2B%20%7C%200.3%2B-0969da.svg" alt="DSH 0.2+ | 0.3+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MITNC--1.0-blue.svg" alt="License"></a>
</p>

**让 DSH 的一次会话同时认得多个文件夹——发第一条消息前，先看清楚加载了什么、能写哪里、哪些技能撞名了。**

一个项目拆成 `frontend-app` 和 `backend-api` 两个目录时，DSH 原生会话只能站在其中一边：另一边的技能、`AGENTS.md` 和写权限都进不来。光在侧边栏做视觉分组解决不了这个问题，用软链接拼聚合目录又会被 DSH 的沙箱和检索规则拦下来。

Loom 不动 DSH 的单 `cwd` 机制。它在外面补了一层兄弟目录技能提供者、运行时项目上下文注入（DSH 0.3+ 联动 `registerWritableRoot` 文件写授权）、会话项目绑定和独立聊天沙箱。发消息前还能打开预检弹窗核对一遍。

<p align="center">
  <img src="docs/assets/preflight.png" alt="新会话环境预检弹窗：展示 loom_test 项目的 frontend-app 和 backend-api 两个成员目录、自动识别简介、技能与规则数量以及冲突数" width="700">
</p>

---

## 原生 DSH 与装了 Loom 的区别

DSH 原生把工作目录（`cwd`）当作唯一锚点。单仓库够用，跨多个目录协作就容易处处别扭：

| 场景 | DSH 原生 | 装了 dsh-loom |
|---|---|---|
| 多目录协作 | 只认启动目录 | 自动带入成员拓扑、目录简介与规则索引；DSH 0.3+ 向标为可写的兄弟目录授予文件写权限 |
| 技能与冲突 | 只读当前目录 | 合并所有成员目录的技能；同名冲突在预检里直接写明谁生效、谁被覆盖 |
| 文件夹归属 | 一个目录只能放一处 | 一个文件夹可挂在多个项目下，新会话记在创建时的项目里 |
| 临时纯聊天 | 得先选目录，容易塞进项目仓库 | 直接进独立沙箱开聊，需要时跨盘搬走或升格进项目 |
| 翻找历史对话 | 散在各个工作区 | 「最近」按时间汇总并带项目筛选胶囊，另附独立全文搜索面板 |

## 快速安装

需要 **DSH 0.2+**。**DSH 0.3+** 额外支持运行时上下文注入、跨目录文件写授权与 Hero 首页选择器；在 0.2 上这些可选能力会跳过，插件照常加载。

Desktop 和 Web 是两个独立 profile，按你用的端装就行：

```bash
# 浏览器 Web UI
dsh plugin --profile web add github:fryghost/dsh-loom

# DSH Desktop 应用
dsh plugin --profile desktop add github:fryghost/dsh-loom
```

不用克隆也不用构建（`dist/client.js` 已随仓库提交）。装完**完整退出并重启**对应 profile。

<details>
<summary><strong>本地开发安装（<code>link:</code>）、验证安装、升级与卸载</strong></summary>

**从本地检出安装（开发用）** —— 克隆后传入**绝对路径**：

```bash
git clone https://github.com/fryghost/dsh-loom.git
cd dsh-loom
dsh plugin --profile web add link:/absolute/path/to/dsh-loom
```

Windows PowerShell 用正斜杠或双反斜杠：

```powershell
dsh plugin --profile web add link:C:/path/to/dsh-loom
```

**确认装上了** —— 打开对应 profile 的 `package.json`，`dsh.profile.bundles` 里应有 `"dsh-loom"`。只出现在 `dependencies` 没进 `bundles` 时，DSH 没认出 `dsh.bundle`，插件不会挂载：

```bash
# macOS / Linux
cat ~/.dsh/profiles/web/package.json
# Windows
notepad %USERPROFILE%\.dsh\profiles\web\package.json
```

**升级** —— `github:` 安装会把提交哈希钉在 `pnpm-lock.yaml` 里，重跑一次 `add` 才能刷新到最新提交（之后**完整重启**）：

```bash
dsh plugin --profile web add github:fryghost/dsh-loom
```

查看当前版本（Windows PowerShell）：

```powershell
node -p "require(process.env.USERPROFILE + '/.dsh/profiles/web/node_modules/dsh-loom/package.json').version"
Select-String -Path "$env:USERPROFILE\.dsh\profiles\web\pnpm-lock.yaml" -Pattern 'codeload' | Select-Object -First 3
```

查看当前版本（macOS / Linux）：

```bash
node -p "require(process.env.HOME + '/.dsh/profiles/web/node_modules/dsh-loom/package.json').version"
grep -A1 'dsh-loom' ~/.dsh/profiles/web/pnpm-lock.yaml | grep codeload
```

对照远端已发布的 tag（如 `v0.2.7`）：

```bash
git ls-remote --tags https://github.com/fryghost/dsh-loom.git
```

**卸载** —— 会同时移出 `dependencies` 和 `dsh.profile.bundles`，但 `$DSH_HOME/projects/` 下的项目清单、会话绑定和沙箱索引都留着不删：

```bash
dsh plugin --profile web remove dsh-loom
```

</details>

## 主要功能

<table>
  <tr>
    <td align="center"><img src="docs/assets/sidebar.png" alt="Loom 项目视图：顶部新对话与搜索栏，最近/项目/聊天三标签切换，带色标的项目行与折叠的未活跃文件夹" width="260"><br><sub>项目视图：项目行、活跃文件夹与折叠区</sub></td>
    <td align="center"><img src="docs/assets/recent.png" alt="Loom 最近视图：跨项目时间线、带颜色的筛选胶囊与时间分桶" width="260"><br><sub>最近视图：跨项目时间线与筛选胶囊</sub></td>
  </tr>
</table>

<sub>两张侧边栏截图里的真实项目名和会话标题已打码；顶部「新会话环境」截图用的是演示目录。</sub>

### 1. 多文件夹上下文与「新会话环境」

在项目的任一成员目录开聊时，Loom 会附带一份项目拓扑、成员读写角色、目录简介、写入范围，以及兄弟目录 `AGENTS.md` / `CLAUDE.md` 的索引（默认只带路径索引；真需要全文时，也可切到有长度上限的内联模式）。不是项目会话、或是显式标记为独立的文件夹会话，就不会多塞这段内容，也不会多花 token。

技能从各成员目录的 `.dsh/skills` 和 `.agents/skills` 合并进来。像顶部截图里的 `loom_test` 项目那样，打开「新会话环境」可以分三页看目录拓扑、技能与冲突、权限与规则——哪个目录是启动目录、谁可写、同名技能到底留了哪个覆盖了哪个，都在里面列着。目录简介默认靠一层轻量扫描自动生成；嫌太简略就在会话里跑一次内置技能 `/loom-profile-project`，或者自己手写备注存下来。

### 2. 多对多项目，新会话各自归位

同一个目录可以既是 `app` 的可写成员，又是 `docs` 的只读成员，不需要独占：

```jsonc
{
  "schemaVersion": 2,
  "projects": [
    { "id": "p1", "title": "app",  "members": [{ "workspaceId": "ws-shared", "role": "writable" }] },
    { "id": "p2", "title": "docs", "members": [{ "workspaceId": "ws-shared", "role": "readonly" }] }
  ]
}
```

每次新建会话，Loom 都会记下它属于哪个项目（独立文件夹记 `null`）。这样在共享目录里开的新对话，只会留在创建时选中的项目下，不会顺带冒到隔壁项目里。

### 3. 三标签侧边栏与 Hero 选择器

侧边栏顶部放了三行控件：最上面是「新对话」（跟着当前所在的项目或文件夹建会话）和工具栏折叠开关，中间是搜索框和高级搜索按钮，下面切 `最近 | 项目 | 聊天` 和管理齿轮。「最近」把所有会话按时间排开，带筛选胶囊和置顶；「项目」列出正式项目和近期有动静的文件夹，闲置目录收进底部的「未活跃文件夹」；「聊天」只放纯聊天。

新对话的 Hero 页也接了同一套选择器，直接在首页就能切换项目、独立文件夹或纯聊天，打到一半的草稿不会丢。点旁边的项目色标会直接打开「新会话环境」。

### 4. 独立聊天沙箱

点纯聊天会直接进一个独立的沙箱目录，不弹确认框。所有沙箱统一登记在 Loom 自己的索引里，**不在用户文件夹里塞任何隐藏点文件**；还没发过消息前会一直复用同一个空沙箱，免得每点一次就多出一堆空目录。

哪天聊天里真攒出了代码或文档，点「更改聊天存储位置…」可以校验拷贝到别的盘（自动跳过 `node_modules`、`.venv`、`dist` 这些缓存目录）；想转成正式项目就点「升格到项目…」，挑出要留下的文件，重名自动改名，下一回合还会把升格说明带给模型。不想要的空沙箱在齿轮菜单的「管理临时文件…」里清掉就行。

## 常用操作

| 想做什么 | 怎么做 |
|---|---|
| 新建项目 / 快速整理 | 齿轮菜单 → 新建项目 / 快速整理，或 Hero 选择器点「新建项目…」 |
| 改成员、备注和默认起点 | 项目行 `⋯` → 编辑（同一目录可同时加进多个项目） |
| 核对启动目录、写入范围和冲突 | 项目行 `⋯` → **新会话环境**（或点 Hero 区的项目色标） |
| 开新对话 | 顶部「新对话」，或悬停项目 / 文件夹行点 `+` |
| 筛选近期对话 / 置顶 | 「最近」点项目筛选胶囊；会话行 `⋯` 置顶 |
| 全文搜历史对话 | 搜索框右侧按钮（搜标题、用户与助手消息，点进去可跳回结果列表） |
| 换聊天存储位置 / 升格项目 | 聊天行 `⋯` → **更改聊天存储位置…** / **升格到项目…** |
| 清空没用上的临时沙箱 | 齿轮菜单 → **管理临时文件…** |
| 让模型补写目录简介 | 在项目会话里跑 `/loom-profile-project` |
| 重命名 / 分支 / 归档 / 迁移 | 会话行 `⋯` 菜单 |

删除工作区或项目只移除登记与分组，不动你的文件夹，也不删历史会话。

## 写入边界与数据安全

跨目录能不能写，取决于 DSH 版本和当前的沙箱模式：

| 沙箱模式 / DSH 版本 | 读取 | 写入 |
|---|---|---|
| `danger-full-access` | 全部成员 | 全部成员 |
| `workspace-write`（DSH 0.3+） | 全部成员 | 活动文件夹 + 标为 `writable` 的兄弟成员（经官方 `sandboxPolicy.registerWritableRoot` 授予；Windows 上作用于文件工具，沙箱化 shell 命令仍限于启动目录） |
| `workspace-write`（DSH 0.2） | 全部成员 | **仅活动文件夹**（除非宿主配了 `additionalWritableRoots`） |
| `read-only` | 全部成员 | 无 |

`readonly` 成员在 `workspace-write` 下始终只读。Loom 只调用 DSH 官方接口，不绕过沙箱边界。

本地文件与通信方面：

- `$DSH_HOME/projects/manifest.json`：原子写加 `expectedRevision` 乐观锁；文件损坏绝不覆盖；更高的 `schemaVersion` 拒绝解释。
- `$DSH_HOME/projects/session-bindings.json`：原子写加按文件串行写队列，存显式会话绑定。
- `$DSH_HOME/projects/chat-sandboxes.json`：原子写加按文件串行写队列，集中管聊天沙箱和升格说明（不往用户目录写点文件）；创建、迁移、升格、清理都过 `isManagedSandboxPath` 检查，不碰 DSH 会话日志。
- `$DSH_HOME/loom-client.log`：客户端诊断日志（JSONL，满 **1 MB** 轮转到 `.1`）。前后端通信走 17 条精确的 `POST /api/dsh-loom/*` Fetch 路由，直接沿用 DSH `/api` 鉴权。详见 [安全说明](docs/SECURITY.md)。

<details>
<summary><strong>为什么不用软链接 / Junction 绕过跨文件夹边界？（9 条 DSH 基线实测）</strong></summary>

DSH 里挂在 `cwd` 上的不是一个子系统，而是**七个**，它们对软链接的行为各不相同：

| 子系统 | 软链接能否聚合 |
|---|---|
| 技能发现 | ⚠️ 仅"逐技能链接"可行 |
| `AGENTS.md` | ⚠️ 仅"整文件链接"可行（会**替换**，不能合并） |
| `@` 文件引用索引 | ❌ **显式拒绝软链接** |
| `grep` / `glob` | ❌ ripgrep 默认不跟随（argv 无 `--follow`） |
| 沙箱写入边界 | ❌ dev+ino 判定失败 |
| bash / pwsh workdir | ❌ 继承单 cwd |
| LSP workspaceRoot | ❌ 单根 |

关键实测（`test/dsh-baseline.test.js` 固化为 9 条测试）：

| 布局 | 结果 |
|---|---|
| `A/b` → 链接到文件夹 `B` | ❌ **完全不聚合**——只读 `.dsh/skills`、`.agents/skills` 两个固定路径 |
| `A/.dsh/skills` 本身链接到 `B/.dsh/skills` | ❌ **替换而非聚合**——软链接只有一个目标，A 的技能消失 |
| 在 `A/.dsh/skills/` 内**逐个技能**建链接 | ✅ 能聚合，但每条都要手工维护 |
| `A/AGENTS.md` → 链接到 `B/AGENTS.md` | ⚠️ 能加载，但**只能替换**，无法合并两份指令 |
| 通过链接**写入** | ❌ `workspace-write` 下被拒（读可以） |

`@` 引用索引在 `search.ts:275` 用 `lstat` 主动拒绝软链接，ripgrep argv 默认不带 `--follow`，沙箱 `containment.ts:58-75` 沿祖先链比较 `device + inode`。详见 [设计说明](docs/design.md#30-前置事实不装插件时软链接能聚合到哪一步)。

</details>

<details>
<summary><strong>为什么「迁移到其他工作区」是复制而不是搬移？</strong></summary>

**DSH 里没有把会话直接搬到另一个工作区的办法**，这是架构约束，不是缺 API：

| 约束 | 依据 |
|---|---|
| `SessionHeader.cwd` 不可变，全仓没有 setter | `core/session/src/index.ts` |
| 日志目录**由 cwd 派生**，改头不改目录 | `session-persistence-jsonl/src/format.ts`：`projectDir(root, cwd)` |
| `attachSession` 在 cwd 与工作区路径不一致时**拒绝** | `workspace/workspace/src/entity.ts` |
| `ensureSession` 不一致时抛 `ApiSessionCwdConflict` | `api/session-controller/src/agent.ts` |
| **`session.fork` 原样复制源 cwd**，并把子会话挂回**源**工作区 | `api/session-controller/src/commands.ts` |

于是「迁移到其他工作区」会**在目标文件夹建一个新会话，复制原会话已完成的回合，再归档原会话**：

| 情况 | 结果 |
|---|---|
| 会话正在运行 | **拒绝**。截断点只能落在已完成回合上 |
| 没有已完成回合 | 拒绝（无可复制历史） |
| 目标就是原文件夹 | 拒绝 |
| 目标文件夹不存在 | 拒绝 |
| 复制成功但 attach 失败 | **部分成功**：新会话 cwd 已在目标目录，仍可正常打开 |
| 复制成功但归档失败 | 部分成功：界面同时保留两个会话 |

复制体**必须带 `parentSession`**（源会话 id），且**不写 `origin`**：历史里的 `delivery-accepted` 水位署名源会话，缺了 `parentSession` 会让 DSH 把整份日志判成损坏；不写 `origin` 才不会被当成子代理藏起来。

</details>

<details>
<summary><strong>会话归属规则与目录选择器（<code>native</code> / <code>browse</code>）回退细节</strong></summary>

项目的「默认起点」和聊天的 `chatsCwd` 都只是**偏好**，不会让某个文件夹在技能发现时享有优先权，冲突仍按角色和声明顺序算（见 [设计说明](docs/design.md)）。

已绑定的新会话直接看 `session-bindings.json`；未绑定的老会话同时看**登记（`sessionIds`）和居住（`cwd` 精确相等）**，因为 DSH 的 getter 会按实时 `cwd` 过滤：

```ts
get sessionIds() { return this.record.sessionIds.filter(id => sessionPath(id) === this.record.path) }
```

（`packages/workspace/workspace/src/entity.ts:101-102`。）子目录里的会话不会被猜进父工作区。归档会话、子代理会话（只看 `origin`）和还没发消息的空壳会话（标题投影 `ready` 之后才过滤，免得加载时列表闪空）都不会显示。

**目录选择双后端**（DSH 的 `directory-picker-auto` 在启动时决定）：

| 后端 | 什么时候 | 提供的动词 |
|---|---|---|
| `native` | 本机回环绑定、非 SSH、Windows/macOS | `pick()` —— 系统对话框 |
| `browse` | 其余情况，**包括任何远程浏览器** | 只有 `list()` / `createDirectory()` |

Loom 先试 `pick()`，被 `browse` 拒绝后切到自带的文件夹浏览器（带面包屑和手填路径）。两边都没有就按 DSH 规范藏起入口。

</details>

<details>
<summary><strong>与 <code>dsh-projects</code> v0.3 的完整对比（迁移参考）</strong></summary>

从 `dsh-projects` 转过来可以看 [迁移指南](docs/migration.md)：

| | dsh-projects v0.3 | dsh-loom |
|---|---|---|
| 文件夹归属 | 独占，冲突时静默丢弃整组 | 多对多，永不丢弃 |
| 单成员项目 | 非法（`length < 2` 被丢弃） | 合法 |
| 成员失联 | 静默消失 | 保留并标记 `unresolved` |
| 主/副之分 | 有，且决定 cwd | 无；只有"默认起点"偏好 |
| 副文件夹技能与上下文 | 不可见 | **技能聚合 + `<loom-project-context>` 运行时注入** |
| 共享文件夹会话隔离 | 无 | **`session-bindings.json` 显式绑定** |
| 纯聊天沙箱与升格 | 无 | **独立沙箱、`scratch` 模式、跨盘迁移与升格** |
| 状态存储 | 浏览器 localStorage | `$DSH_HOME/projects/*.json`（Desktop/Web 共享） |
| 会话前可见性 | 无 | **新会话环境预检（含目录画像与冲突报告）** |
| 写入边界 | 未说明 | **显式声明（DSH 0.3+ 支持 `registerWritableRoot`）** |

</details>

## 架构与界面接入

```
Host (src/index.js)                     纯 Node，不依赖浏览器
├── host/manifest-store.js         $DSH_HOME 原子读写 + 乐观锁 + schema 守卫
├── host/session-bindings-store.js session-bindings.json 显式会话绑定 + 缓存
├── host/chat-sandbox-store.js     chat-sandboxes.json 索引 + 升格说明 + 缓存
├── host/chat-sandbox-ops.js       沙箱创建、跨盘迁移、升格到项目与清理
├── host/skill-provider.js         ctx.skills.registerProvider（含 /loom-profile-project）
├── host/context-injector.js       agent/pre-step 注入 + registerWritableRoot 协调
├── host/folder-scanner.js         depth-1 轻量目录画像扫描 + 缓存
├── host/session-search.js         全文检索分页与结果缓存
└── /api/dsh-loom/*                17 条精确 Fetch 路由

Client (src/client.cjs -> dist/client.js)
├── LoomSidebarHost / LoomSidebar  三栏顶部 + 最近 / 项目 / 聊天 三标签侧边栏
├── Hero Picker & Project Badge    统一新会话入口与丝绸色项目徽章
├── SearchPanel / SearchLanding    独立高级全文搜索面板与跳回工具按钮
├── PreflightModal                 新会话环境预检弹窗（含目录画像与冲突）
├── ProjectEditor / QuickOrganize  多归属项目编辑、快速整理与文件夹管理
├── ChatStorage / Graduate / Temp  跨盘迁移、升格到项目与临时文件清理
└── MigrateModal / RowMenu         会话复制迁移与惰性锚定行菜单

src/core/*.cjs                          纯函数，脱离 DSH 与浏览器即可测试
├── bridge.cjs                     两半共用的通道 / 命名空间 / 17 端点清单
├── manifest.cjs                   schema 校验、迁移、chatsFolder 与预设字段
├── chat-sandbox.cjs               沙箱路径守卫、缓存目录过滤与冲突改名
├── skill-roots.cjs                成员 → 技能根 / 指令候选
├── frontmatter.cjs                SKILL.md 元信息解析（含 CRLF）
├── context-plan.cjs               预检计划：来源、冲突、静默文件夹、写入边界
├── project-context.cjs            <loom-project-context> 组装、去重与预算控制
├── folder-profile.cjs             目录画像归一化与摘要优先级
├── migration-plan.cjs             迁移计划：已完成回合截断点与具名拒绝理由
├── search-panel.cjs               搜索状态、筛选与跳转模型
└── sections.cjs                   三视图归属、绑定隔离与可见性规则
```

启动时不扫盘建沙箱；`manifest.json`、`session-bindings.json`、`chat-sandboxes.json`、目录画像、指令哈希和规范化路径都在 Host 侧按 `stat` 签名缓存；客户端做批量诊断上报、惰性渲染行菜单，并用 `useDeferredValue` 接搜索过滤。

Loom 注册了 **6 个槽位**，不占 `sidebar.panellist`（不往全局导航栏常驻塞一行）：

| 槽位 | 优先级 / ID | 用途 |
|---|---|---|
| `sidebar.workspaces` | `priority: -100` | 接管侧边栏浏览区（`最近` / `项目` / `聊天`） |
| `sidebar.session.action` | `id: dsh-loom:tools-collapse` | 顶部「新对话」旁的插件工具栏折叠开关 |
| `conversation.hero.workspace` | `priority: -100` | 新会话首页统一选择器（项目 / 独立文件夹 / 纯聊天） |
| `conversation.hero.options` | `id: dsh-loom:hero-project` | Hero 区项目丝绸徽章（点开新会话环境） |
| `main` | `key: dsh-loom` | 独立高级全文搜索面板 |
| `conversation.session.header.utilities` | `id: dsh-loom` | 从搜索结果跳入会话后的返回入口 |

界面直接用宿主 `@deepseek-ai/dsh-client-ui-primitives` 里的组件（`Button`、`Tag`、`StateDot`、`Modal`、`Input`、`Menu`），悬停组行切折叠箭头对齐 DSH 0.3；行菜单打开时挂 `loom-menu-open` 钉住锚点（`test/menu-anchor.test.cjs`）；`.loom-sidebar` 内统一 `box-sizing: border-box`；文案跟随 DSH 当前语言，目录名、技能名和路径保持原样。

## 开发与测试

```bash
npm install
npm run verify   # check + build + test
```

`dist/client.js` 随仓库提交，改完 `src/client.cjs` 记得重建并一起提交（CI 的 `bundle-freshness` 会查）：

```bash
npm run build
git add dist/client.js
```

单独跑测试（`test/dsh-baseline.test.js` 依赖 DSH 源码检出，没设 `DSH_CHECKOUT` 就跳过）：

```bash
npm test
```

```bash
DSH_CHECKOUT=/path/to/deepseek-harness npm test
```

## 文档

- [设计说明](docs/design.md) —— 架构决策、源码依据与被否决方案
- [迁移指南](docs/migration.md) —— 从 dsh-projects 迁移
- [安全说明](docs/SECURITY.md) —— 读写范围、17 条桥接路由、沙箱边界与漏洞报告
- [变更记录](docs/CHANGELOG.md) —— 各版本变更明细
- [贡献指南](docs/CONTRIBUTING.md) —— 本地开发与提交规范
- [P0 运行时上下文设计](docs/p0-runtime-context-design.md) —— `<loom-project-context>` 与 `registerWritableRoot`
- [P2 目录画像设计](docs/p2-folder-profiling-design.md) —— 轻量扫描与 `/loom-profile-project`
- [P3 会话绑定与最近视图设计](docs/p3-session-binding-and-recent-design.md) —— `session-bindings.json` 与「最近」时间线
- [P4 Project-First 交互设计](docs/p4-project-first-design.md) —— 三标签结构与编辑流程
- [P5 聊天沙箱设计](docs/p5-chat-sandbox-design.md) —— 独立沙箱、跨盘迁移与升格
- [UX v0.3 设计](docs/ux-v0.3-design.md) —— 对齐 DSH 0.3 的侧边栏与 Hero 方案

## 许可证

采用 **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)**（`SPDX-License-Identifier: LicenseRef-MITNC-1.0`）。这是一份基于 MIT 的源码可用（source-available）协议：一般开发者和组织可以自由使用、修改、分发，但明确排除 Anthropic, PBC 及 Claude 相关系统、爬虫与训练流水线。全文见 [LICENSE](LICENSE)。
