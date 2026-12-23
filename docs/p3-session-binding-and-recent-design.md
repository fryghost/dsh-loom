# dsh-loom P3 设计说明：会话归属绑定（Session ↔ Project）与「最近」视图

> 状态：设计已定稿，待开始实现  
> 目标范围：  
> 1. `sessionId → projectId` 会话归属绑定（解决共享目录串台与上下文路由歧义）；  
> 2. 跨项目「最近」视图（4 Tab 精简导航）；  
> 3. 单项目零维护会话收敛（时间阶段自动折叠 + 复用 DSH 原生置顶）。  
> 非目标：自定义里程碑/任务阶段分组（留待后续独立项目面板再考虑，侧边栏保持零维护）。

---

## 1. 背景与要解决的两个问题

1. **多项目共享文件夹导致会话串台与上下文歧义**
   - 当项目 `AA = [A, B, C]` 与项目 `BB = [B, C, D]` 共享文件夹 `B` 或 `C` 时，在 `AA` 下以 `B` 为启动目录新建会话，目前侧边栏按 `cwd` 并集归属，导致同一条会话同时出现在 `AA` 和 `BB` 下（且高亮重复）。
   - 同时，运行时 `agent/pre-step` 仅凭 `session.cwd` 反查项目，无法区分当前会话究竟属于 `AA` 还是 `BB`，可能注入错误项目的上下文或错误授予额外可写目录。
2. **跨项目查找近期会话效率低**
   - 侧边栏按“项目”空间维度组织，项目数量增加后，用户为了继续刚才或昨天聊过的会话，不得不逐个展开项目寻找。

---

## 2. 核心设计一：`sessionId → projectId` 归属绑定

### 2.1 存储格式与位置

独立存储于 `$DSH_HOME/projects/session-bindings.json`，不写入 `manifest.json`（避免高频新建会话与项目编辑的 `revision` 乐观锁互相干扰）：

```jsonc
{
  "schemaVersion": 1,
  "bindings": {
    "sess_abc123": {
      "projectId": "proj_loom_test", // string = 归属该项目；null = 显式独立会话（不归属任何项目）
      "boundAt": 1766510000000
    }
  }
}
```

- 采用与 `manifest-store.js` 相同的原子写（临时文件 + `rename`）和并发队列。
- `projectId: string`：强绑定到指定项目。
- `projectId: null`：用户从「工作区」Tab 主动开启的独立会话，明确**不**被任何项目吸走。
- 无记录（key 不存在）：历史老会话或非 Loom 入口创建的会话，保持兼容，退回按 `cwd` 归属。

### 2.2 绑定写入与生命周期联动（基于 DSH 0.3 实测 API）

已核实本地 DSH 0.3 `ui-workspace` 源码（`navigation.ts`）：
- `uiWorkspace.connectWorkspace(workspaceId)` 返回 `Promise<SessionId>`（复用未发送消息的空白会话，或创建新会话）。
- `uiWorkspace.startSession(workspaceId)` 返回 `void`。

各入口的绑定策略如下：

| 用户动作 | 执行逻辑 | 绑定结果 |
|---|---|---|
| 在 **项目行** 点 `+` 新建会话 | 调用 `connectWorkspace(startWorkspaceId)` 拿到 `sessionId` → 调用 Loom `bindSession(sessionId, project.id)` → `openSession(sessionId)`（若旧版 DSH 无 `connectWorkspace`，降级调用 `startSession`） | `bindings[sessionId] = { projectId: project.id }`（若复用未发消息的 blank 会话，覆盖为新项目 ID） |
| 在 **工作区行** 点 `+` 新建会话 | 调用 `connectWorkspace(workspaceId)` → `bindSession(sessionId, null)` → `openSession(sessionId)` | `bindings[sessionId] = { projectId: null }` |
| **Fork（分叉会话）** | 若父会话存在绑定记录，分叉产生新 `sessionId` 后自动继承父会话的 `projectId` | 继承原 `projectId`（含 `null`） |
| **Migrate（迁移工作区）** | 迁移到目标工作区后，检查目标工作区是否仍在原项目中；若不在，解除原绑定（删除该条记录或按目标上下文重置） | 避免迁移后仍挂在旧项目下 |
| **删除项目** | 删除项目 `P` 时，宿主机同步清理 `session-bindings.json` 中所有 `projectId === P.id` 的记录 | 无脏配置残留；历史会话本身不删，自动退回普通工作区可见 |
| **手动改绑（会话 `⋯` 菜单）** | 新增「归属到项目…」子菜单，列出 `cwd` 匹配或全部项目 +「设为独立会话（无项目）」 | 允许用户随时修正老会话或误建会话的归属 |

### 2.3 侧边栏归属规则（`src/core/sections.cjs`）

`deriveSections` 新增可选入参 `sessionBindings`（`Record<sessionId, { projectId: string | null }>`）：

1. **已绑定到某项目（`binding.projectId === P.id` 且项目 `P` 存在）**：
   - 该会话**仅**出现在项目 `P` 下；即使其 `cwd` 同时属于其他项目 `Q`，`Q` 也不再显示该会话。
2. **已标记为独立会话（`binding.projectId === null`）**：
   - 不出现在任何项目下，仅出现在其所属「工作区」与「最近」视图中。
3. **无绑定记录（老会话）或绑定目标项目已不存在**：
   - 平滑回退到现有逻辑（按成员工作区的 `cwd` 匹配），保证升级后零数据丢失。

### 2.4 运行时上下文与沙箱边界路由（`src/host/context-injector.js`）

`agent/pre-step` 中可直接拿到 `agent.session.id`，因此路由精度提升至会话级：

1. **命中 `binding.projectId`（有效项目）**：
   - `<loom-project-context>` **仅**注入该单个项目的拓扑、画像与落点规则。
   - `sandboxPolicy.registerWritableRoot` **仅**授予该项目的 `writable` 成员目录（不误授共享目录所属其他项目的成员目录）。
2. **命中 `binding.projectId === null`（独立工作区会话）**：
   - 视为非项目会话，**跳过**项目上下文注入与额外可写目录授权（零开销、零干扰）。
3. **无绑定记录（历史老会话）**：
   - 回退到现有按 `cwd` 匹配的逻辑。

> **DSH 0.3 平台边界说明（Skill 发现）**：  
> 已核实 DSH 0.3 `packages/skill/skill/src/index.ts` 中 `SkillLookupOptions` 仅包含 `{ cwd, host, signal }`，**不含 `sessionId`**。因此 `skill-provider.js` 仍按 `cwd` 聚合技能（并由 `resolveSkillCollisions` 处理同名冲突）；待未来 DSH 在 `SkillLookupOptions` 透传 `sessionId` 后可无缝对齐。

---

## 3. 核心设计二：「最近」视图（Recent Tab）

### 3.1 侧边栏导航栏调整

- 现有 3 Tab（`项目 6 | 工作区 15 | 聊天 0`）在 ~260px 窄侧边栏中已接近满宽，且下方分组标题已展示数量（如 `项目 · 6`）。
- 调整为 **4 个精简 Tab（去掉 Tab 内数字）**：
  - **`最近`** | **`项目`** | **`工作区`** | **`聊天`**
- 记忆用户上次选中的 Tab（沿用 `STORAGE_KEYS.activeTab`）。

### 3.2 「最近」视图内容与交互

- **数据来源**：聚合所有未归档、可见的会话（含项目会话、工作区会话、聊天会话），按 `updatedAt` 倒序取最近 **20 条**（支持点击「显示更多」）。
- **每行展示信息**：
  - 第 1 行：会话标题 + 相对时间（如 `1 分钟`、`2 小时`）
  - 第 2 行（轻副标）：归属来源标签，例如 `loom_test · backend-api`（若为独立工作区会话则显示工作区名，聊天会话显示 `聊天`）。
- **搜索联动**：顶部搜索框在「最近」Tab 下同样实时过滤标题、项目名与目录名。
- **项目 Tab 顺带增强**：`项目` 列表按各项目下最新会话的 `updatedAt` 自动倒序置顶（刚聊过的项目自然浮在最上面），折叠态右侧可显示最新活跃时间。

---

## 4. 新增后端接口与测试计划

### 4.1 Bridge / Host 端点（`src/core/bridge.cjs` + `src/index.js`）
- `GET /api/dsh-loom/bindings`：读取当前 `session-bindings.json` 映射表。
- `PUT /api/dsh-loom/bindings`：设置或清除单条绑定 `{ sessionId, projectId }`（`projectId` 为 `string`、`null` 或 `undefined` 删除）。
- 删除项目时在 `putManifest` 内部自动对比已删除的 `projectId` 并清理关联绑定。

### 4.2 自动化测试覆盖
- `test/session-bindings.test.js`：原子读写、删除项目级联清理、非法结构容错。
- `test/sections.test.cjs`：共享目录 `B` 在 `AA`/`BB` 下按绑定严格隔离；`projectId: null` 不进入任何项目；老会话平滑回退；「最近」列表排序与归属标签。
- `test/project-context.test.cjs`：`agent/pre-step` 按 `sessionId` 精准路由单项目上下文与 `registerWritableRoot`，`projectId: null` 零注入。
- `test/client-contract.test.cjs`：中英文词典 key 完整对齐、样式无语法回归。

---

## 5. 核心设计三：单项目零维护会话收敛（时间阶段自动折叠 + 原生置顶）

核心原则：**零人工维护成本**，不引入自定义任务阶段/里程碑（该能力留待后续独立项目面板再考虑）。

### 5.1 置顶会话（复用 DSH 0.3 原生能力，零额外存储）

已核实本地 DSH 0.3 `ui-workspace` 源码：
- `snapshot.pinnedSessionIds` 已由 `useWorkspaces` 直接提供（与 `archivedSessionIds` 同级）。
- `uiWorkspace.pinSession(sessionId)` / `unpinSession(sessionId)` 已原生存在。

交互设计：
- 在会话行 `⋯` 菜单新增 **「置顶 / 取消置顶」**（旧版 DSH 无该方法时自动隐藏）。
- 置顶会话带轻标注（如 `置顶` 标记），**永远排在项目最前面且不受时间阶段折叠影响**，确保长期高频对话不会被新会话冲下去。

### 5.2 时间阶段自动折叠（零配置）

在单个项目（或工作区）内，除当前空白新建行和置顶会话外，其余会话按 `updatedAt` 自动落入三个时间阶段：

| 阶段 | 时间范围 | 默认状态 | 说明 |
|---|---|---|---|
| **近期活跃** | **近 7 天**（今天 / 本周） | **默认展开** | 最多直接展示前 5 条，超出部分可一键展开，聚焦手头正在推进的工作 |
| **近 30 天** | **8 ~ 30 天** | **默认折叠** | 显示折叠条「近 30 天（N）」，点击原地展开查看 |
| **更早** | **30 天以上** | **默认折叠** | 显示折叠条「更早（N）」，点击原地展开查看 |

- 若某个阶段条数为 `0`，则不渲染该折叠条（会话总数 ≤ 5 条的轻量项目保持极简平铺，不额外制造视觉噪音）。
- 项目内每条会话副标可轻展示来源目录名与相对时间（如 `backend-api · 2 小时`），多文件夹聚合时一眼分辨来源。
- 顶部搜索框有输入词时，自动临时展开所有命中的时间阶段，保证搜索结果立即可见。
