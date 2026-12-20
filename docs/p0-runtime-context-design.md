# dsh-loom P0 设计文档：运行时上下文闭环与技能裁决对齐

> 目标版本：`v0.3.0`（P0 核心能力阶段）
>
> 基准提交：`5081fed`（DSH 0.3 兼容 + 侧边栏 2B/方案A + macOS 路径修复）
>
> 选定策略：**方案 A（项目拓扑全文 + 兄弟指令索引按需读取）**，兼顾零规则冲突、低 Token 开销与可选全文模式扩展。

## 1. 背景与要解决的核心问题

当前 `dsh-loom` 已经完成了侧边栏结构优化与「新会话环境」预检，但在运行时（对话真正发生时）仍存在三处「预检与运行不一致」的结构性缺口：

1. **模型不知道自己处于一个 Loom 项目中**：开新会话时，模型只知道 `SessionHeader.cwd` 这一个目录；要让它参考同项目下的兄弟仓库或文档目录，用户每次都得手动贴路径，且模型在 `workspace-write` 模式下容易误写沙箱外目录。

2. **兄弟目录的 `AGENTS.md` / `CLAUDE.md` 运行时不可见**：预检里列出了所有成员目录的规则文件，但 DSH 原生 `agent-instructions` 只加载当前 `cwd` 向上链路的指令，兄弟目录的规则文件在对话里没有任何线索。

3. **同名 Skill 运行时裁决与预检不一致**：

   * `src/host/skill-provider.js` 目前按声明顺序做简单 first-writer-wins，未复用 `resolveSkillCollisions` 的 `writable > readonly` 规则；

   * `list()` 还会扫描当前 `cwd` 自身，以 `LOOM_SKILL_RANK = 150` 压过当前活动目录原生 `.agents/skills` 的 rank `200`。

## 2. 核心设计决策：为什么默认采用方案 A

与 Skill（具名、离散、冲突时单胜者覆盖）不同，`AGENTS.md` 和 `CLAUDE.md` 是**自由文本规范**。若将多个仓库的全文平铺拼接进首轮上下文，容易带来两个问题：

* **跨仓库规则冲突**：例如 A 仓库要求 `pnpm + 2 spaces`，B 仓库要求 `npm + 4 spaces`，混在一起会污染当前目录的代码生成行为；

* **Token 膨胀**：成员目录较多时，无关目录的长篇规范会白白占用首轮上下文窗口。

因此，P0 采用 **方案 A 作为默认策略**，同时在数据结构上保留单项目切换能力：

| 策略 | `instructionMode` | 首轮注入内容 | 冲突与 Token 特征 |
| ----- | ----- | ----- | ----- |
| **方案 A（默认）** | `'index'`（缺省值） | **项目拓扑全文** + **兄弟目录 `AGENTS.md` / `CLAUDE.md` 索引清单**（路径、所属目录、文件大小 + 作用域读取提示） | 首轮仅增加 ~200–400 字节；**零跨仓规则冲突**；模型仅在真正涉及某兄弟目录时按需 `read` |
| **方案 B（可选扩展）** | `'inline'`（需在 `manifest.json` 显式配置） | **项目拓扑全文** + **带作用域隔离头的兄弟指令全文**（去重 + 单文件 16KB / 总量 48KB 预算截断） | 适合 2–3 个紧密耦合目录且希望首轮强约束的场景 |

### 统一防冲突三条铁律（两种模式共用）

1. **跳过当前 `cwd` 自身**：当前启动目录（及其 `realpath` 等价路径）的 `AGENTS.md` / `CLAUDE.md` 完全交给 DSH 原生 `agent-instructions` 加载，Loom 绝不重复注入。

2. **内容与路径去重**：

   * 同一目录同时存在 `AGENTS.md` 和 `CLAUDE.md` 且内容哈希一致（常见于软链或镜像副本）时，只保留 `AGENTS.md`；

   * 同一文件夹同时属于多个 Loom 项目时，按规范化路径去重，只列一次。

3. **显式作用域与优先级声明**：

   * 兄弟目录的规范仅在阅读、参考或修改对应目录文件时适用；

   * 跨目录全局约定发生冲突时，优先级固定为：**当前启动目录（DSH 原生） > `writable` 成员 > `readonly` 成员 > 声明顺序靠前**。

## 3. 模块一：运行时项目上下文注入

### 3.1 模块拆分

* **纯核心层 `src/core/project-context.cjs`**（零 I/O、零 DSH 依赖，便于全平台单测）：

  * `buildProjectContext(input)`：根据命中的项目列表、成员规范化路径、可写边界、兄弟指令元数据/正文与 `instructionMode`，产出结构化描述、`text` 渲染文本与 `sha256` `digest`。

* **宿主接入层 `src/host/context-injector.js`**：

  * 负责读取磁盘上的兄弟指令元数据（`index` 模式只需 `stat` + 去重哈希；`inline` 模式按预算读取正文）；

  * 挂载 DSH 0.3 的 `ctx.on('agent/pre-step', ...)`，构造标准 `UserMessage` 并完成幂等防重。

* **入口接线 `src/index.js`**：

  * 按可选能力挂载注入器：若宿主未提供 `agents` 或非对话运行环境，静默跳过，保持 Loom 可降级加载。

### 3.2 方案 A 注入文本示例（发送给模型的实际内容）

```
<loom-project-context>
This session belongs to Loom project "dsh插件".

Members (current working directory marked with *):
- * dsh-loom [writable] (writable in current sandbox): D:/deepseek/dsh-project/dsh-loom
- dsh-auto-upgrade [writable] (read-only reference under current sandbox): D:/deepseek/dsh-project/dsh-auto-upgrade
- shared-docs [readonly] (read-only reference under current sandbox): D:/deepseek/dsh-project/shared-docs

Write boundary:
- Sandbox mode: workspace-write. Direct edits are allowed only inside the writable paths marked above; treat other sibling directories as read-only references unless granted.

Sibling instruction files (not preloaded; read before modifying or closely following conventions of that directory):
- dsh-auto-upgrade: D:/deepseek/dsh-project/dsh-auto-upgrade/AGENTS.md (3.2 KB)
- shared-docs: D:/deepseek/dsh-project/shared-docs/AGENTS.md (1.8 KB)

Precedence when rules conflict:
1. Current working directory instructions (loaded natively by DSH) take highest precedence.
2. Each sibling instruction file applies only to work under its own directory.
3. For overlapping project-wide rules: writable members > readonly members > declared order.
</loom-project-context>
```

> 说明：若项目下所有兄弟目录均无 `AGENTS.md` / `CLAUDE.md`，则省略 `Sibling instruction files` 小节，只保留极短的拓扑与可写边界说明。

### 3.3 `agent/pre-step` 触发条件与幂等防重（对齐 DSH 0.3 原生机制）

参考 DSH 0.3 `packages/context/agent-instructions/src/index.ts` 的官方模式：

1. **快速跳过（零开销）**：

   * `decision.kind === 'reject'` 或首步无消息（`step === 1 && decision.messages.length === 0`）→ 原样返回 `decision`；

   * 当前会话 `cwd` 不命中任何 Loom 项目 → 原样返回 `decision`（单目录普通会话 **0 注入、0 额外 Token**）。

2. **幂等去重与变更感知**：

   * 构造的注入消息携带元数据：`source: { kind: 'loom-project-context', digest: '<sha256>' }`；

   * 每次 `pre-step` 倒序检查 `decision.messages` 与 `agent.session.surface.nodes` 中最近一条 `source.kind === 'loom-project-context'` 的消息：

     * **`digest` 一致**：说明当前会话已注入相同版本的拓扑与兄弟索引（覆盖多轮对话、重启恢复、Fork 会话），直接跳过；

     * **`digest` 变化**（例如用户编辑了项目成员，或兄弟目录新增/修改了 `AGENTS.md`）：自动补发最新快照，不留陈旧信息。

3. **安全拼接位置**：

   * 插入到 `decision.messages` 中最后一个 claimed 用户消息之后（与 DSH 原生 `agent-instructions` 一致），返回 `{ ...decision, messages: entered }`。

4. **会话级多目录可写授权（DSH 0.3 `sandboxPolicy.registerWritableRoot`）**：

   * 在 `workspace-write` 模式下，若宿主提供 `ctx.sandboxPolicy.registerWritableRoot`，`agent/pre-step` 会自动把当前项目中所有 `role === 'writable'` 的兄弟成员目录注册为当前会话的可写根目录（`readonly` 成员保持只读）；
   * 该对齐逻辑在 `digest` 幂等跳过**之前**执行，确保会话恢复/Fork 后运行时授权自动重建；若成员被移除或改为 `readonly`，自动调用 `dispose()` 回收授权；
   * 平台说明：在 Windows 上，额外可写根目录对 DSH 文件工具生效，沙箱化终端子进程仍受限于启动目录；在 macOS/Linux 上均生效。

5. **容错原则**：

   * 任意单个目录或文件 `stat`/`read` 或 `registerWritableRoot` 失败时单点降级，绝不抛出未捕获异常阻塞 `agent/pre-step`。

## 4. 模块二：技能冲突裁决——运行时与预检 100% 对齐

修改 `src/host/skill-provider.js` 的 `list({ cwd })`，修复两处与预检不一致的缺陷：

### 4.1 跳过当前 `cwd` 对应的项目根

* 在 `list({ cwd })` 开始时计算：

  * `cwdKey = normalizeComparablePath(cwd)`

  * `cwdRootKey = normalizeComparablePath(await findProjectRoot(cwd, deps))`

* 遍历项目成员时，若某成员目录的 `normalizeComparablePath(memberBase)`（及其 `realpath`）等于 `cwdKey` 或 `cwdRootKey`，**跳过该成员**；

* 当前活动目录的 `.dsh/skills` 和 `.agents/skills` 完全交还 DSH 原生 filesystem provider 按原生 rank 发现，避免 Loom（rank `150`）压过原生 `.agents/skills`（rank `200`）。

### 4.2 复用 `resolveSkillCollisions` 裁决兄弟技能

* 收集所有兄弟成员目录的可解析技能候选，每个候选附带 `role`（`writable` / `readonly`）和 `memberIndex`；

* 统一调用 `src/core/skill-roots.cjs` 的 `resolveSkillCollisions(rawCandidates)`：

  * 优先级：`writable` 成员 > `readonly` 成员 > 成员声明顺序；

  * 仅将 `winners` 转换为 DSH 技能候选对象返回；

* 结果保证：即使 `readonly` 成员声明在 `writable` 之前，运行时加载的也与预检报告的胜出者完全一致。

## 5. 模块三：预检对齐与双语收口

1. **结构化双语化（`src/core/context-plan.cjs` + `src/client.cjs`）**：

   * 保持现有字段向后兼容的前提下，为 `writeBoundary` 和 `silent` 补充结构化 key/参数；

   * 客户端 `PreflightPanel` 优先按 `dictionaries[locale]` 渲染，消除英文界面混显中文散文的问题。

2. **预检文案与运行时对齐**：

   * 在预检的「新会话环境」中准确说明：项目拓扑与兄弟目录指令索引（方案 A）将在新会话首轮自动提供给模型，当前目录的规则仍由 DSH 原生加载。

3. **可选 `instructionMode` 字段（`src/core/manifest.cjs`）**：

   * 项目级可选字段 `instructionMode?: 'index' | 'inline'`，缺省归一化为 `'index'`（方案 A），旧版 `manifest.json` 零迁移成本、完全兼容。

## 6. 测试计划与验收标准

### 6.1 新增与扩展测试

1. **新增 `test/project-context.test.cjs`**：

   * 拓扑文本正确列出项目名、成员路径、角色、当前 `*` 标记与沙箱可写边界；

   * 方案 A（`index`）仅输出兄弟目录 `AGENTS.md` / `CLAUDE.md` 路径与大小，不含全文；

   * 方案 B（`inline`）输出带作用域隔离头的正文，且遵守单文件 16KB / 总量 48KB 截断预算；

   * 跳过当前 `cwd`（含符号链接 / Windows 盘符大小写差异）；

   * 同目录 `AGENTS.md` 与 `CLAUDE.md` 内容相同时自动去重；

   * 多项目命中同一 `cwd` 时成员与指令均按规范化路径去重；

   * `pre-step` 注入器测试：单目录会话跳过、首轮注入、二轮相同 `digest` 不重复注入、修改项目成员或兄弟文件后 `digest` 变化自动重新注入。

2. **扩展 `test/skill-provider.e2e.test.cjs`**：

   * 验证 `readonly` 排在 `writable` 之前时，运行时 `list()` 返回 `writable` 的同名技能（与 `resolveSkillCollisions` 一致）；

   * 验证当前 `cwd` 自身的 `.dsh/skills` / `.agents/skills` 不再被 Loom 重复返回。

3. **回归验证**：

   * `npm run check && npm run build && npm test` 全通过；

   * GitHub Actions 矩阵（Ubuntu / macOS / Windows × Node 20 / 22 / 24 + `bundle-freshness`）全绿。

### 6.2 验收标准

* [ ] 多目录项目开新会话，模型首轮即知晓项目全部成员目录路径与真实可写边界；

* [ ] 兄弟目录存在 `AGENTS.md` / `CLAUDE.md` 时，模型首轮收到作用域清晰的索引清单并按需读取，不发生跨仓库规则互相污染；

* [ ] 多轮对话 / 重启恢复不重复注入相同上下文；

* [ ] 同名 Skill 在预检和运行时的胜出结果 100% 一致，且不覆盖当前活动目录的原生优先级；

* [ ] 非项目单目录会话行为与 Token 消耗零变化。
