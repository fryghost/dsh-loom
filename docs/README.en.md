# dsh-loom

English | [中文](../README.md)

<p>
  <a href="https://github.com/fryghost/dsh-loom/actions/workflows/ci.yml"><img src="https://github.com/fryghost/dsh-loom/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/DSH-0.2%2B%20%7C%200.3%2B-0969da.svg" alt="DSH 0.2+ | 0.3+">
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-MITNC--1.0-blue.svg" alt="License"></a>
</p>

**Let one DSH session see multiple folders — and check what loads, what's writable, and which skills collide before your first message.**

Split an app into `frontend-app` and `backend-api`, and a native DSH session can only stand in one of them: skills, `AGENTS.md`, and write permissions in the other folder stay out of reach. Visual grouping in the sidebar doesn't fix that, and symlinked wrapper directories run straight into DSH's search and sandbox containment checks.

Loom leaves DSH's single `cwd` alone. Instead, it adds a sibling-folder skill provider, runtime project context injection (plus `registerWritableRoot` file-write grants on DSH 0.3+), explicit session-to-project bindings, and per-chat sandboxes. Open the preflight dialog before sending to verify the exact setup.

<p align="center">
  <img src="assets/preflight.png" alt="New session environment modal: shows frontend-app and backend-api in loom_test with auto-detected summaries, skill and rule counts, and collision count" width="700">
</p>

---

## Native DSH vs. Loom

Native DSH anchors everything to a single `cwd`. That works for one repo and gets awkward as soon as work spans two or more:

| Scenario | Native DSH | With dsh-loom |
|---|---|---|
| Multi-folder work | Sees only the starting folder | Adds member topology, folder summaries, and rule indexes; DSH 0.3+ grants file writes to writable siblings |
| Skills and collisions | Reads skills from one directory | Merges skills across member folders and flags shadowed duplicates in preflight |
| Folder ownership | One directory, one place | Same folder can belong to multiple projects; new chats stay in the project where you opened them |
| Quick pure chats | Pick a folder or clutter a repo | Opens straight into an isolated sandbox; move it to another drive or graduate it later |
| Finding past chats | Spread across workspaces | **Recent** timeline with project filter pills, plus a dedicated full-text search panel |

## Quick install

Requires **DSH 0.2+**. **DSH 0.3+** adds runtime context injection, cross-folder file write grants, and the Hero selector; on 0.2 those optional pieces are skipped and the plugin still loads normally.

Desktop and Web are separate profiles — run the command for whichever one you use:

```bash
# Browser Web UI
dsh plugin --profile web add github:fryghost/dsh-loom

# DSH Desktop app
dsh plugin --profile desktop add github:fryghost/dsh-loom
```

No clone or build step needed (`dist/client.js` is committed). **Fully quit and restart** the profile afterward.

<details>
<summary><strong>Local checkout (<code>link:</code>), verification, upgrading, and uninstalling</strong></summary>

**From a local checkout (development)** — clone first, then pass an **absolute path**:

```bash
git clone https://github.com/fryghost/dsh-loom.git
cd dsh-loom
dsh plugin --profile web add link:/absolute/path/to/dsh-loom
```

On Windows PowerShell, use forward slashes or doubled backslashes:

```powershell
dsh plugin --profile web add link:C:/path/to/dsh-loom
```

**Confirming the install** — check the profile's `package.json`: `"dsh-loom"` must be listed under `dsh.profile.bundles`. If it's only in `dependencies`, DSH didn't recognize `dsh.bundle` and won't mount the plugin:

```bash
# macOS / Linux
cat ~/.dsh/profiles/web/package.json
# Windows
notepad %USERPROFILE%\.dsh\profiles\web\package.json
```

**Upgrading** — `github:` installs pin a commit hash in `pnpm-lock.yaml`, so rerun `add` to pull the latest commit (then **fully restart**):

```bash
dsh plugin --profile web add github:fryghost/dsh-loom
```

Check installed version (Windows PowerShell):

```powershell
node -p "require(process.env.USERPROFILE + '/.dsh/profiles/web/node_modules/dsh-loom/package.json').version"
Select-String -Path "$env:USERPROFILE\.dsh\profiles\web\pnpm-lock.yaml" -Pattern 'codeload' | Select-Object -First 3
```

Check installed version (macOS / Linux):

```bash
node -p "require(process.env.HOME + '/.dsh/profiles/web/node_modules/dsh-loom/package.json').version"
grep -A1 'dsh-loom' ~/.dsh/profiles/web/pnpm-lock.yaml | grep codeload
```

Compare against published git tags (e.g. `v0.2.7`):

```bash
git ls-remote --tags https://github.com/fryghost/dsh-loom.git
```

**Uninstalling** — removes Loom from both `dependencies` and `dsh.profile.bundles`. Your manifest, bindings, and sandbox index under `$DSH_HOME/projects/` stay untouched:

```bash
dsh plugin --profile web remove dsh-loom
```

</details>

## What it does

<table>
  <tr>
    <td align="center"><img src="assets/sidebar.png" alt="Loom Projects view: top new-chat and search bars, Recent/Projects/Chats tabs, color-coded project rows, and collapsed inactive folders" width="260"><br><sub>Projects view: projects, active folders &amp; collapsed tray</sub></td>
    <td align="center"><img src="assets/recent.png" alt="Loom Recent view: cross-project timeline with color-coded filter pills and time buckets" width="260"><br><sub>Recent view: cross-project timeline &amp; filter pills</sub></td>
  </tr>
</table>

<sub>Real project names and session titles in the two sidebar screenshots are masked; the preflight modal at the top uses demo directories.</sub>

### 1. Multi-folder context and preflight

Start a chat in any member folder and Loom attaches the project's topology, member roles, short folder summaries, write boundaries, and an index of sibling `AGENTS.md` / `CLAUDE.md` files (paths by default, with an opt-in inline mode capped by size). Non-project chats and explicit standalone sessions get nothing injected and spend zero extra tokens.

Skills from `.dsh/skills` and `.agents/skills` across every member are merged together. Open **New session environment** (pictured at the top for `loom_test`) to inspect three tabs: folder topology, skills and collisions, and permissions and rules — including which duplicate skill won and which one got shadowed. Summaries come from a quick depth-1 scan by default; run `/loom-profile-project` in a session or save a manual note when you want more detail.

### 2. Many-to-many projects, separate session histories

The same folder can be `writable` in `app` and `readonly` in `docs`, with no exclusive owner:

```jsonc
{
  "schemaVersion": 2,
  "projects": [
    { "id": "p1", "title": "app",  "members": [{ "workspaceId": "ws-shared", "role": "writable" }] },
    { "id": "p2", "title": "docs", "members": [{ "workspaceId": "ws-shared", "role": "readonly" }] }
  ]
}
```

Each new session records which project created it (standalone folders record `null`). Chats opened in a shared folder stay inside the project you picked instead of showing up in neighboring projects too.

### 3. Three-tab sidebar and Hero picker

The sidebar header stacks three rows: **New chat** (creates a chat in whichever project or folder you're in) plus a toolbar collapse toggle, search plus the advanced search button, and the `Recent | Projects | Chats` tabs plus a Manage gear. **Recent** puts every chat on one timeline with filter pills and pinning; **Projects** holds projects and active folders while tucking quiet ones into the inactive tray; **Chats** holds pure chats.

The new-session Hero screen uses the same picker, so switching between a project, a standalone folder, and a pure chat won't wipe your draft. Click the project badge next to it to jump straight into **New session environment**.

### 4. Per-chat sandboxes

Starting a pure chat drops you straight into its own sandbox folder with no dialog in the way. Loom tracks sandboxes in its own index and **never writes hidden dotfiles into your folders**. Until you send a message, it keeps reusing one blank sandbox instead of piling up empty directories.

When a chat produces files worth keeping, **Change chat storage location…** verifies and copies them to another drive (skipping caches like `node_modules`, `.venv`, and `dist`). **Graduate to project…** lets you pick artifacts, renames collisions, and hands a short graduation note to the next turn. Empty sandboxes can be cleared from **Manage temporary files…** in the gear menu.

## Common actions

| Goal | How |
|---|---|
| Create a project / quick organize | Gear menu → New project / Quick organize, or Hero picker → New project… |
| Edit members, notes & start folder | Project row `⋯` → Edit (one directory can sit in multiple projects) |
| Check start path, writes & collisions | Project row `⋯` → **New session environment** (or click the Hero project badge) |
| Start a new chat | Top **New chat** button, or hover a project / folder row and click `+` |
| Filter recent chats / pin | Click a project filter pill in **Recent**; pin from session row `⋯` |
| Search full conversation text | Button next to search (titles, user & assistant turns, with a jump-back button) |
| Move chat storage / graduate | Chat row `⋯` → **Change chat storage location…** / **Graduate to project…** |
| Clear empty temp sandboxes | Gear menu → **Manage temporary files…** |
| Ask the model to profile folders | Run `/loom-profile-project` in a project session |
| Rename / fork / archive / migrate | Session row `⋯` menu |

Deleting a workspace or project only removes its registration or grouping. It doesn't touch your folders or conversation history.

## Write boundaries and data safety

Cross-folder writes depend on the DSH version and sandbox mode:

| Sandbox mode / DSH version | Read | Write |
|---|---|---|
| `danger-full-access` | All members | All members |
| `workspace-write` (DSH 0.3+) | All members | Active folder + `writable` sibling members (via official `sandboxPolicy.registerWritableRoot`; on Windows this covers file tools, while sandboxed shell commands stay in the starting folder) |
| `workspace-write` (DSH 0.2) | All members | **Active folder only** (unless `additionalWritableRoots` is configured) |
| `read-only` | All members | None |

`readonly` members stay read-only under `workspace-write`. Loom only calls DSH's official API and doesn't bypass sandbox containment.

Local storage and transport:

- `$DSH_HOME/projects/manifest.json`: atomic writes with `expectedRevision` optimistic locking. Corrupt files aren't overwritten; newer `schemaVersion` values are rejected.
- `$DSH_HOME/projects/session-bindings.json`: atomic writes with a per-file write queue for explicit session bindings.
- `$DSH_HOME/projects/chat-sandboxes.json`: atomic writes with a per-file write queue for chat sandboxes and graduation notes (no dotfiles in user folders). Create, move, graduate, and cleanup ops all pass through `isManagedSandboxPath`, and none modify DSH session logs.
- `$DSH_HOME/loom-client.log`: client diagnostics (JSONL, rotates to `.1` at **1 MB**). Host calls go through 17 exact `POST /api/dsh-loom/*` Fetch routes inheriting DSH's `/api` auth. See [Security notes](SECURITY.md) for the full surface and reporting steps.

<details>
<summary><strong>Why symlinks/junctions do not work around cross-folder boundaries (9 baseline tests)</strong></summary>

Seven distinct DSH subsystems bind to `cwd`, and each treats symlinks differently:

| Subsystem | Symlink aggregation |
|---|---|
| Skill discovery | ⚠️ Only per-skill links work |
| `AGENTS.md` | ⚠️ Only whole-file links work (**replaces**, cannot merge) |
| `@` file reference index | ❌ **Explicitly rejects symlinks** |
| `grep` / `glob` | ❌ ripgrep does not follow by default (no `--follow` in argv) |
| Sandbox write boundary | ❌ dev+ino containment fails |
| bash / pwsh workdir | ❌ inherits single cwd |
| LSP workspaceRoot | ❌ single root |

Key measured results (`test/dsh-baseline.test.js` pins 9 tests):

| Layout | Result |
|---|---|
| `A/b` → symlink to folder `B` | ❌ **No aggregation** — only `.dsh/skills` and `.agents/skills` are scanned |
| `A/.dsh/skills` linked to `B/.dsh/skills` | ❌ **Replaces instead of merging** — A's skills disappear |
| Per-skill links inside `A/.dsh/skills/` | ✅ Aggregates, but requires manual upkeep per skill |
| `A/AGENTS.md` → `B/AGENTS.md` | ⚠️ Loads, but **replaces** rather than merges |
| **Writing** through a link | ❌ Rejected under `workspace-write` (reads succeed) |

The `@` index rejects symlinks via `lstat` at `search.ts:275`, ripgrep omits `--follow`, and `containment.ts:58-75` walks ancestors comparing `device + inode`. See [design notes](design.md#30-前置事实不装插件时软链接能聚合到哪一步).

</details>

<details>
<summary><strong>Why "Move to another workspace" copies instead of moving</strong></summary>

**DSH offers no way to move an existing session to another workspace** — that's an architectural constraint, not a missing API:

| Constraint | Evidence |
|---|---|
| `SessionHeader.cwd` is immutable; no setter exists | `core/session/src/index.ts` |
| Log directory **derives from cwd** | `session-persistence-jsonl/src/format.ts`: `projectDir(root, cwd)` |
| `attachSession` **rejects** a cwd mismatch | `workspace/workspace/src/entity.ts` |
| `ensureSession` throws `ApiSessionCwdConflict` | `api/session-controller/src/agent.ts` |
| **`session.fork` copies the source cwd** and re-attaches to the **source** workspace | `api/session-controller/src/commands.ts` |

So **Move to another workspace** **creates a new session in the target folder seeded with completed turns, then archives the original**:

| Condition | Outcome |
|---|---|
| Session is running | **Rejected**; cut points must fall on completed turns |
| No completed turns | Rejected (nothing to copy) |
| Target equals source folder | Rejected |
| Target folder is missing | Rejected |
| Copy succeeds, attach fails | **Partial success**: cwd already matches target, so the session opens normally |
| Copy succeeds, archive fails | Partial success: both sessions stay visible |

The copy **has to carry `parentSession`** (the source id) and **omit `origin`**: copied `delivery-accepted` watermarks name the source session, so dropping `parentSession` makes DSH reject the log as corrupt, while omitting `origin` keeps it from being hidden as a subagent.

</details>

<details>
<summary><strong>Session ownership rules &amp; directory picker (<code>native</code> / <code>browse</code>) fallback</strong></summary>

A project's starting folder and `chatsCwd` are just **preferences**: neither gets priority in skill discovery, and collisions follow member roles and declaration order (see [design notes](design.md)).

Bound new sessions follow `session-bindings.json`. Unbound legacy sessions check both **registration (`sessionIds`) and residence (exact `cwd` equality)** because DSH filters stored attachments by live `cwd`:

```ts
get sessionIds() { return this.record.sessionIds.filter(id => sessionPath(id) === this.record.path) }
```

(`packages/workspace/workspace/src/entity.ts:101-102`.) Sessions in subdirectories aren't guessed into a parent workspace. Archived sessions, subagent sessions (keyed on `origin`), and blank shells without user messages (checked only after the title projection is `ready`, so the list doesn't flash empty while loading) stay hidden.

**Directory picker backends** (picked by DSH's `directory-picker-auto` at startup):

| Backend | When | Verbs exposed |
|---|---|---|
| `native` | Local loopback, non-SSH, Windows/macOS | `pick()` — native OS dialog |
| `browse` | Everything else, **including remote browsers** | Only `list()` / `createDirectory()` |

Loom tries `pick()` first, then falls back to its built-in folder browser (breadcrumbs + manual path entry) when `browse` rejects `pick()`. If neither exists, it hides the button per DSH conventions.

</details>

<details>
<summary><strong>Full comparison with <code>dsh-projects</code> v0.3 (migration reference)</strong></summary>

If you're coming from `dsh-projects`, see the [migration guide](migration.md):

| | dsh-projects v0.3 | dsh-loom |
|---|---|---|
| Folder ownership | Exclusive; conflicts silently drop groups | Many-to-many; never drops |
| Single-member projects | Disallowed (`length < 2` dropped) | Valid |
| Missing members | Silently vanish | Retained and marked `unresolved` |
| Primary/secondary rank | Yes, and pins cwd | None; only a starting-folder preference |
| Sibling skills & context | Invisible | **Aggregated skills + `<loom-project-context>` injection** |
| Shared-folder session isolation | None | **Explicit `session-bindings.json` bindings** |
| Pure-chat sandboxes & graduation | None | **Isolated sandboxes, `scratch` mode, migration & graduation** |
| Storage | Browser localStorage | `$DSH_HOME/projects/*.json` (shared by Desktop/Web) |
| Pre-session visibility | None | **New session environment preflight (profiles + collisions)** |
| Write boundary | Undocumented | **Explicitly declared (`registerWritableRoot` on DSH 0.3+)** |

</details>

## Architecture and UI slots

```
Host (src/index.js)                     pure Node, no browser dependency
├── host/manifest-store.js         atomic $DSH_HOME I/O + optimistic lock + schema guard
├── host/session-bindings-store.js session-bindings.json bindings + stat cache
├── host/chat-sandbox-store.js     chat-sandboxes.json index + graduation notes + cache
├── host/chat-sandbox-ops.js       sandbox create, cross-drive move, graduation & cleanup
├── host/skill-provider.js         ctx.skills.registerProvider (incl. /loom-profile-project)
├── host/context-injector.js       agent/pre-step injection + registerWritableRoot sync
├── host/folder-scanner.js         depth-1 lightweight folder profiler + cache
├── host/session-search.js         paginated full-text search + result cache
└── /api/dsh-loom/*                17 exact Fetch routes

Client (src/client.cjs -> dist/client.js)
├── LoomSidebarHost / LoomSidebar  3-bar header + Recent / Projects / Chats sidebar
├── Hero Picker & Project Badge    unified Hero selector & silk project chip
├── SearchPanel / SearchLanding    dedicated full-text search panel & jump-back button
├── PreflightModal                 New session environment modal (profiles + collisions)
├── ProjectEditor / QuickOrganize  many-to-many editor, quick organize & folder manager
├── ChatStorage / Graduate / Temp  storage migration, graduation & temp file cleanup
└── MigrateModal / RowMenu         session copy-migration & lazy anchored row menus

src/core/*.cjs                          pure functions, testable without DSH or DOM
├── bridge.cjs                     shared channel / namespace / 17-endpoint contract
├── manifest.cjs                   schema validation, migration, chatsFolder & presets
├── chat-sandbox.cjs               path guards, cache dir skips & conflict renaming
├── skill-roots.cjs                members → skill roots / instruction candidates
├── frontmatter.cjs                SKILL.md frontmatter parser (incl. CRLF)
├── context-plan.cjs               preflight plan: provenance, collisions, silent folders
├── project-context.cjs            <loom-project-context> assembly, dedupe & budgets
├── folder-profile.cjs             profile normalization & summary priority
├── migration-plan.cjs             completed-turn cut point & named rejection reasons
├── search-panel.cjs               search state, filters & jump model
└── sections.cjs                   3-view ownership, binding isolation & visibility rules
```

Startup skips sandbox disk scanning. `manifest.json`, `session-bindings.json`, `chat-sandboxes.json`, folder profiles, instruction hashes, and canonical paths are cached on the host by `stat` signature, while the client batches diagnostics, lazily mounts row menus, and defers search filtering with `useDeferredValue`.

Loom registers **6 slots** and still leaves `sidebar.panellist` alone (no extra permanent row in global navigation):

| Slot | Priority / ID | Purpose |
|---|---|---|
| `sidebar.workspaces` | `priority: -100` | Replaces the sidebar browser (`Recent` / `Projects` / `Chats`) |
| `sidebar.session.action` | `id: dsh-loom:tools-collapse` | Plugin toolbar collapse toggle beside **New chat** |
| `conversation.hero.workspace` | `priority: -100` | Unified Hero selector (Projects / standalone folders / pure chat) |
| `conversation.hero.options` | `id: dsh-loom:hero-project` | Hero project badge (opens New session environment) |
| `main` | `key: dsh-loom` | Dedicated advanced full-text search panel |
| `conversation.session.header.utilities` | `id: dsh-loom` | Return button after jumping from search results |

The UI pulls `Button`, `Tag`, `StateDot`, `Modal`, `Input`, and `Menu` from `@deepseek-ai/dsh-client-ui-primitives`, swaps group glyphs to chevrons on hover like DSH 0.3, pins portal anchors with `loom-menu-open` (`test/menu-anchor.test.cjs`), scopes `box-sizing: border-box` under `.loom-sidebar`, and follows DSH's active locale while leaving folder names, skill names, and paths as-is.

## Development and testing

```bash
npm install
npm run verify   # check + build + test
```

`dist/client.js` is committed so `dsh plugin add` doesn't need a build step. Rebuild and commit it whenever `src/client.cjs` changes (CI's `bundle-freshness` check enforces this):

```bash
npm run build
git add dist/client.js
```

Run tests directly (`test/dsh-baseline.test.js` checks DSH's own behavior and skips when `DSH_CHECKOUT` isn't set):

```bash
npm test
```

```bash
DSH_CHECKOUT=/path/to/deepseek-harness npm test
```

## Documentation

- [Design notes](design.md) — architecture choices, source evidence, and rejected alternatives
- [Migration guide](migration.md) — moving from dsh-projects
- [Security notes](SECURITY.md) — read/write surface, 17 bridge routes, sandbox boundary, reporting
- [Changelog](CHANGELOG.md) — release-by-release changes
- [Contributing](CONTRIBUTING.md) — local workflow and contribution rules
- [P0 runtime context design](p0-runtime-context-design.md) — `<loom-project-context>` and `registerWritableRoot`
- [P2 folder profiling design](p2-folder-profiling-design.md) — lightweight scanning and `/loom-profile-project`
- [P3 session binding & recent design](p3-session-binding-and-recent-design.md) — `session-bindings.json` and the Recent timeline
- [P4 project-first design](p4-project-first-design.md) — 3-tab structure and editing flows
- [P5 chat sandbox design](p5-chat-sandbox-design.md) — isolated sandboxes, cross-drive migration, and graduation
- [UX v0.3 design](ux-v0.3-design.md) — DSH 0.3 sidebar and Hero integration

## License

Licensed under the **[MIT + NO CLAUDE License (MITNC-1.0)](../LICENSE)** (`SPDX-License-Identifier: LicenseRef-MITNC-1.0`). It's a source-available license modeled on MIT: general developers and organizations can use, modify, and redistribute it freely, while Anthropic, PBC and Claude-related systems, crawlers, and training pipelines are explicitly excluded. See [LICENSE](../LICENSE) for the full text.
