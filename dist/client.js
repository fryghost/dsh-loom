window.__ModuleLoader__.load({ id: 'dsh-loom', factory: (require) => { var module = { exports: {} }; var exports = module.exports;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};

// src/core/bridge.cjs
var require_bridge = __commonJS({
  "src/core/bridge.cjs"(exports2, module2) {
    var BRIDGE_CHANNEL2 = "/api";
    var BRIDGE_NAMESPACE = "dsh-loom";
    var BRIDGE_ENDPOINTS = Object.freeze([
      "getManifest",
      "putManifest",
      "preflight",
      "report",
      "planMigration",
      "migrateSession",
      "searchSessions",
      "getBindings",
      "putBinding",
      "putBindings",
      "createChatSandbox",
      "listChatSandboxes",
      "planChatStorageMigration",
      "migrateChatStorage",
      "planChatGraduation",
      "graduateChatToProject",
      "cleanupChatSandboxes"
    ]);
    function bridgePath(endpoint) {
      return `${BRIDGE_CHANNEL2}/${BRIDGE_NAMESPACE}/${endpoint}`;
    }
    function bridgeEndpoint2(endpoint) {
      return `${BRIDGE_NAMESPACE}/${endpoint}`;
    }
    module2.exports = {
      BRIDGE_CHANNEL: BRIDGE_CHANNEL2,
      BRIDGE_ENDPOINTS,
      BRIDGE_NAMESPACE,
      bridgeEndpoint: bridgeEndpoint2,
      bridgePath
    };
  }
});

// src/core/manifest.cjs
var require_manifest = __commonJS({
  "src/core/manifest.cjs"(exports2, module2) {
    var SCHEMA_VERSION = 2;
    var CHATS_CWD = "chatsCwd";
    var CHAT_MODE = "chatMode";
    var CHAT_MODE_SCRATCH = "scratch";
    var CHAT_MODE_FIXED = "fixed";
    var CHAT_MODES = [CHAT_MODE_SCRATCH, CHAT_MODE_FIXED];
    var ROLE_WRITABLE = "writable";
    var ROLE_READONLY = "readonly";
    var ROLES = [ROLE_WRITABLE, ROLE_READONLY];
    var INSTRUCTION_MODE_INDEX = "index";
    var INSTRUCTION_MODE_INLINE = "inline";
    var INSTRUCTION_MODES = [INSTRUCTION_MODE_INDEX, INSTRUCTION_MODE_INLINE];
    function isPlainObject(value) {
      return typeof value === "object" && value !== null && !Array.isArray(value);
    }
    function normalizeChatsCwd(value) {
      if (typeof value !== "string") return void 0;
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : void 0;
    }
    function normalizeChatMode(value) {
      return value === CHAT_MODE_FIXED ? CHAT_MODE_FIXED : void 0;
    }
    function chatModeOf(manifest) {
      return manifest?.[CHAT_MODE] === CHAT_MODE_FIXED ? CHAT_MODE_FIXED : CHAT_MODE_SCRATCH;
    }
    function normalizeComparablePath(value) {
      if (typeof value !== "string") return "";
      return value.trim().replace(/[\\/]+$/, "").replace(/\\/g, "/").toLowerCase();
    }
    function uniqueStrings(values) {
      const seen = /* @__PURE__ */ new Set();
      const result = [];
      for (const value of values || []) {
        if (typeof value !== "string" || value.length === 0 || seen.has(value)) continue;
        seen.add(value);
        result.push(value);
      }
      return result;
    }
    function normalizeTitle(value, fallback) {
      if (typeof value !== "string") return fallback;
      const trimmed = value.trim().slice(0, 80);
      return trimmed.length > 0 ? trimmed : fallback;
    }
    function normalizeRole(value) {
      return ROLES.includes(value) ? value : ROLE_WRITABLE;
    }
    function normalizeInstructionMode(value) {
      return INSTRUCTION_MODES.includes(value) ? value : void 0;
    }
    function projectInstructionMode(project) {
      return project?.instructionMode === INSTRUCTION_MODE_INLINE ? INSTRUCTION_MODE_INLINE : INSTRUCTION_MODE_INDEX;
    }
    function normalizeMember(raw) {
      if (typeof raw === "string") {
        const workspaceId2 = raw.trim();
        return workspaceId2.length === 0 ? void 0 : { workspaceId: workspaceId2, role: ROLE_WRITABLE };
      }
      if (!isPlainObject(raw)) return void 0;
      const workspaceId = typeof raw.workspaceId === "string" ? raw.workspaceId.trim() : "";
      if (workspaceId.length === 0) return void 0;
      const note = typeof raw.note === "string" ? raw.note.trim().slice(0, 200) : "";
      return {
        workspaceId,
        role: normalizeRole(raw.role),
        ...note.length > 0 ? { note } : {}
      };
    }
    function mergeMembers2(previous, selectedWorkspaceIds, rolesByWorkspaceId, notesByWorkspaceId) {
      const previousById = /* @__PURE__ */ new Map();
      for (const member of Array.isArray(previous) ? previous : []) {
        const normalized = normalizeMember(member);
        if (normalized !== void 0 && !previousById.has(normalized.workspaceId)) {
          previousById.set(normalized.workspaceId, normalized);
        }
      }
      const hasRoleOverrides = isPlainObject(rolesByWorkspaceId);
      const hasNoteOverrides = isPlainObject(notesByWorkspaceId);
      return uniqueStrings(selectedWorkspaceIds).map((workspaceId) => {
        const kept = previousById.get(workspaceId);
        const next = kept === void 0 ? { workspaceId, role: ROLE_WRITABLE } : { ...kept };
        if (hasRoleOverrides && Object.prototype.hasOwnProperty.call(rolesByWorkspaceId, workspaceId)) {
          next.role = normalizeRole(rolesByWorkspaceId[workspaceId]);
        }
        if (hasNoteOverrides && Object.prototype.hasOwnProperty.call(notesByWorkspaceId, workspaceId)) {
          const note = typeof notesByWorkspaceId[workspaceId] === "string" ? notesByWorkspaceId[workspaceId].trim().slice(0, 200) : "";
          if (note.length > 0) next.note = note;
          else delete next.note;
        }
        return next;
      });
    }
    function normalizeManifest(raw, options = {}) {
      const known = options.knownWorkspaceIds === void 0 ? void 0 : new Set(knownWorkspaceIdsOf(options.knownWorkspaceIds));
      const projects = [];
      const dropped = [];
      const seenProjectIds = /* @__PURE__ */ new Set();
      for (const rawProject of isPlainObject(raw) && Array.isArray(raw.projects) ? raw.projects : []) {
        if (!isPlainObject(rawProject)) {
          dropped.push({ reason: "not-an-object" });
          continue;
        }
        const id = typeof rawProject.id === "string" ? rawProject.id.trim() : "";
        if (id.length === 0 || seenProjectIds.has(id)) {
          dropped.push({ reason: id.length === 0 ? "missing-id" : "duplicate-id", id });
          continue;
        }
        const members = [];
        const seenMembers = /* @__PURE__ */ new Set();
        for (const rawMember of Array.isArray(rawProject.members) ? rawProject.members : []) {
          const member = normalizeMember(rawMember);
          if (member === void 0) {
            dropped.push({ reason: "invalid-member", projectId: id });
            continue;
          }
          if (seenMembers.has(member.workspaceId)) continue;
          seenMembers.add(member.workspaceId);
          members.push(member);
        }
        const defaultWorkspaceId = typeof rawProject.defaultWorkspaceId === "string" && seenMembers.has(rawProject.defaultWorkspaceId) ? rawProject.defaultWorkspaceId : members[0]?.workspaceId;
        const instructionMode = normalizeInstructionMode(rawProject.instructionMode);
        const note = typeof rawProject.note === "string" ? rawProject.note.trim().slice(0, 400) : "";
        seenProjectIds.add(id);
        projects.push({
          id,
          title: normalizeTitle(rawProject.title, id),
          members: members.map((member) => known === void 0 || known.has(member.workspaceId) ? member : { ...member, missing: true }),
          ...defaultWorkspaceId === void 0 ? {} : { defaultWorkspaceId },
          ...instructionMode === void 0 ? {} : { instructionMode },
          ...note.length > 0 ? { note } : {},
          createdAt: typeof rawProject.createdAt === "string" ? rawProject.createdAt : void 0,
          updatedAt: typeof rawProject.updatedAt === "string" ? rawProject.updatedAt : void 0
        });
      }
      const chatsCwd = normalizeChatsCwd(isPlainObject(raw) ? raw[CHATS_CWD] : void 0);
      const chatMode = normalizeChatMode(isPlainObject(raw) ? raw[CHAT_MODE] : void 0);
      return {
        schemaVersion: SCHEMA_VERSION,
        projects,
        ...chatsCwd === void 0 ? {} : { [CHATS_CWD]: chatsCwd },
        ...chatMode === void 0 ? {} : { [CHAT_MODE]: chatMode },
        dropped
      };
    }
    function knownWorkspaceIdsOf(value) {
      return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
    }
    function readManifest(value, options = {}) {
      if (!isPlainObject(value)) return normalizeManifest(void 0, options);
      if (value.schemaVersion === SCHEMA_VERSION) return normalizeManifest(value, options);
      if (Number.isInteger(value.schemaVersion) && value.schemaVersion > SCHEMA_VERSION) {
        return { ...normalizeManifest(void 0, options), supported: false, foundVersion: value.schemaVersion };
      }
      return normalizeManifest(void 0, options);
    }
    function projectsContaining(manifest, workspaceId) {
      if (typeof workspaceId !== "string" || workspaceId.length === 0) return [];
      return (manifest?.projects || []).filter((project) => project.members.some((member) => member.workspaceId === workspaceId));
    }
    function findProject(manifest, projectId) {
      return (manifest?.projects || []).find((project) => project.id === projectId);
    }
    function defaultWorkspaceFor(manifest, projectId) {
      return projectStartWorkspaceId2(findProject(manifest, projectId));
    }
    function projectStartWorkspaceId2(project) {
      if (project === void 0) return void 0;
      const preferred = project.defaultWorkspaceId;
      const members = project.members ?? [];
      const chosen = members.find((member) => member.workspaceId === preferred) ?? members[0];
      return chosen?.workspaceId;
    }
    function upsertProject(manifest, project, options = {}) {
      const incoming = normalizeManifest({ schemaVersion: SCHEMA_VERSION, projects: [project] }, options).projects[0];
      if (incoming === void 0) return normalizeManifest(manifest, options);
      const rest = (manifest?.projects || []).filter((existing) => existing.id !== incoming.id);
      return normalizeManifest(
        withChatsCwd(manifest, { schemaVersion: SCHEMA_VERSION, projects: [...rest, incoming] }),
        options
      );
    }
    function removeProject(manifest, projectId) {
      return normalizeManifest(withChatsCwd(manifest, {
        schemaVersion: SCHEMA_VERSION,
        projects: (manifest?.projects || []).filter((project) => project.id !== projectId)
      }));
    }
    function pruneWorkspaceFromManifest2(manifest, workspaceId) {
      const normalized = normalizeManifest(manifest);
      if (typeof workspaceId !== "string" || workspaceId.length === 0) {
        return { manifest: normalized, updatedProjects: [], removedProjects: [] };
      }
      const nextProjects = [];
      const updatedProjects = [];
      const removedProjects = [];
      for (const project of normalized.projects) {
        const hasTarget = project.members.some((member) => member.workspaceId === workspaceId);
        if (!hasTarget) {
          nextProjects.push(project);
          continue;
        }
        const remaining = project.members.filter((member) => member.workspaceId !== workspaceId);
        if (remaining.length === 0) {
          removedProjects.push(project);
          continue;
        }
        let defaultWorkspaceId = project.defaultWorkspaceId;
        if (defaultWorkspaceId === workspaceId || !remaining.some((member) => member.workspaceId === defaultWorkspaceId)) {
          defaultWorkspaceId = (remaining.find((member) => member.role === ROLE_WRITABLE) ?? remaining[0]).workspaceId;
        }
        const updated = {
          ...project,
          members: remaining,
          defaultWorkspaceId
        };
        nextProjects.push(updated);
        updatedProjects.push(updated);
      }
      return {
        manifest: normalizeManifest(withChatsCwd(normalized, {
          schemaVersion: SCHEMA_VERSION,
          projects: nextProjects
        })),
        updatedProjects,
        removedProjects
      };
    }
    function withChatsCwd(previous, next) {
      const chatsCwd = normalizeChatsCwd(previous?.[CHATS_CWD]);
      const chatMode = normalizeChatMode(previous?.[CHAT_MODE]);
      return {
        ...next,
        ...chatsCwd === void 0 ? {} : { [CHATS_CWD]: chatsCwd },
        ...chatMode === void 0 ? {} : { [CHAT_MODE]: chatMode }
      };
    }
    function migrateFromV1(value) {
      const groups = Array.isArray(value) ? value : isPlainObject(value) ? value.groups : void 0;
      if (!Array.isArray(groups)) return { manifest: normalizeManifest(void 0), migrated: 0, note: "no-v1-groups" };
      const projects = [];
      for (const group of groups) {
        if (!isPlainObject(group)) continue;
        const id = typeof group.id === "string" ? group.id.trim() : "";
        if (id.length === 0) continue;
        const memberIds = uniqueStrings(group.memberWorkspaceIds);
        if (memberIds.length === 0) continue;
        projects.push({
          id,
          title: normalizeTitle(group.title, id),
          members: memberIds.map((workspaceId) => ({ workspaceId, role: ROLE_WRITABLE })),
          ...typeof group.primaryWorkspaceId === "string" && memberIds.includes(group.primaryWorkspaceId) ? { defaultWorkspaceId: group.primaryWorkspaceId } : {}
        });
      }
      return {
        manifest: normalizeManifest({ schemaVersion: SCHEMA_VERSION, projects }),
        migrated: projects.length,
        note: "v1-membership-was-exclusive; previously dropped memberships are not recoverable"
      };
    }
    function chatsFolderOf(manifest) {
      return normalizeChatsCwd(manifest?.[CHATS_CWD]);
    }
    function setChatsFolder(manifest, path) {
      const chatsCwd = normalizeChatsCwd(path);
      const chatMode = normalizeChatMode(manifest?.[CHAT_MODE]);
      return normalizeManifest({
        schemaVersion: SCHEMA_VERSION,
        projects: manifest?.projects || [],
        ...chatsCwd === void 0 ? {} : { [CHATS_CWD]: chatsCwd },
        ...chatMode === void 0 ? {} : { [CHAT_MODE]: chatMode }
      });
    }
    function createEmptyManifest() {
      return { schemaVersion: SCHEMA_VERSION, projects: [], dropped: [] };
    }
    module2.exports = {
      CHAT_MODE,
      CHAT_MODE_FIXED,
      CHAT_MODE_SCRATCH,
      CHAT_MODES,
      CHATS_CWD,
      INSTRUCTION_MODE_INDEX,
      INSTRUCTION_MODE_INLINE,
      INSTRUCTION_MODES,
      ROLE_READONLY,
      ROLE_WRITABLE,
      ROLES,
      SCHEMA_VERSION,
      chatModeOf,
      chatsFolderOf,
      createEmptyManifest,
      defaultWorkspaceFor,
      findProject,
      mergeMembers: mergeMembers2,
      migrateFromV1,
      normalizeChatMode,
      normalizeChatsCwd,
      normalizeComparablePath,
      normalizeInstructionMode,
      normalizeManifest,
      projectInstructionMode,
      projectStartWorkspaceId: projectStartWorkspaceId2,
      projectsContaining,
      pruneWorkspaceFromManifest: pruneWorkspaceFromManifest2,
      readManifest,
      removeProject,
      setChatsFolder,
      upsertProject
    };
  }
});

// src/core/sections.cjs
var require_sections = __commonJS({
  "src/core/sections.cjs"(exports2, module2) {
    var { projectStartWorkspaceId: projectStartWorkspaceId2 } = require_manifest();
    function sessionVisible(summary, current, archived, projectionReady) {
      const delegated = summary.origin === "subagent";
      const shell = projectionReady === true && (summary.title === void 0 || summary.title === "") && summary.id !== current && summary.running !== true;
      return !delegated && !archived.has(summary.id) && !shell && (!summary.blank || summary.id === current);
    }
    function currentSessionId2(sessionState) {
      const byId = sessionState && sessionState.byId || {};
      for (const key in byId) {
        if (!Object.prototype.hasOwnProperty.call(byId, key)) continue;
        const session = byId[key];
        if (session !== void 0 && session !== null && session.retainedBy !== void 0 && session.retainedBy !== null && session.retainedBy.mainView > 0) {
          return session.id;
        }
      }
      return void 0;
    }
    function deriveSections2({ projects, snapshot, sessionState, sessionBindings, panelActive = false, hiddenWorkspaceIds } = {}) {
      const byId = sessionState && sessionState.byId || {};
      const archived = new Set(snapshot && snapshot.archivedSessionIds || []);
      const projections = sessionState && sessionState.projectionsBySession || {};
      const projectionReady = (id) => (projections[id] || {}).state === "ready";
      const current = currentSessionId2(sessionState);
      const highlighted = panelActive === true ? void 0 : current;
      const workspaces = snapshot && snapshot.items || [];
      const hiddenWs = hiddenWorkspaceIds instanceof Set ? hiddenWorkspaceIds : new Set(hiddenWorkspaceIds || []);
      const workspaceById = new Map(workspaces.map((workspace) => [workspace.workspaceId, workspace]));
      const claimsByWorkspaceId = /* @__PURE__ */ new Map();
      for (const project of projects || []) {
        const label = project.title || project.id;
        for (const member of project.members || []) {
          const claims = claimsByWorkspaceId.get(member.workspaceId) || [];
          claims.push(label);
          claimsByWorkspaceId.set(member.workspaceId, claims);
        }
      }
      const bindings = sessionBindings && typeof sessionBindings === "object" ? sessionBindings : {};
      const projectIds = new Set((projects || []).map((project) => project.id));
      const pinned = new Set(snapshot && snapshot.pinnedSessionIds || []);
      const isSummaryVisible = (summary) => sessionVisible(summary, current, archived, projectionReady(summary.id));
      const collect = (ids, excludeSet) => {
        const seen = /* @__PURE__ */ new Set();
        const visible = [];
        for (let i = 0; i < ids.length; i += 1) {
          const id = ids[i];
          if (seen.has(id) || excludeSet !== void 0 && excludeSet.has(id)) continue;
          seen.add(id);
          const summary = byId[id];
          if (summary === void 0 || !isSummaryVisible(summary)) continue;
          visible.push(summary);
        }
        if (visible.length > 1) {
          visible.sort((left, right) => {
            const leftPinned = pinned.has(left.id) ? 1 : 0;
            const rightPinned = pinned.has(right.id) ? 1 : 0;
            if (leftPinned !== rightPinned) return rightPinned - leftPinned;
            return (right.updatedAt || 0) - (left.updatedAt || 0);
          });
          let blankAt = -1;
          for (let i = 0; i < visible.length; i += 1) {
            if (visible[i].blank === true) {
              blankAt = i;
              break;
            }
          }
          if (blankAt > 0) {
            const blankRow = visible[blankAt];
            for (let i = blankAt; i > 0; i -= 1) visible[i] = visible[i - 1];
            visible[0] = blankRow;
          }
        }
        return visible;
      };
      const sessionIdsList = sessionState && sessionState.ids || [];
      const idsByCwd = /* @__PURE__ */ new Map();
      for (let i = 0; i < sessionIdsList.length; i += 1) {
        const id = sessionIdsList[i];
        const summary = byId[id];
        if (summary === void 0 || typeof summary.cwd !== "string" || summary.cwd === "") continue;
        if (!isSummaryVisible(summary)) continue;
        const list = idsByCwd.get(summary.cwd);
        if (list !== void 0) list.push(id);
        else idsByCwd.set(summary.cwd, [id]);
      }
      const pushWorkspaceSessionIds = (workspace, target, filterFn) => {
        const registered = workspace.sessionIds;
        if (registered !== void 0) {
          for (let i = 0; i < registered.length; i += 1) {
            const id = registered[i];
            if (filterFn(id)) target.push(id);
          }
        }
        const residents = idsByCwd.get(workspace.path);
        if (residents !== void 0) {
          for (let i = 0; i < residents.length; i += 1) {
            const id = residents[i];
            if (filterFn(id)) target.push(id);
          }
        }
      };
      const effectiveBindingOf = (id) => {
        const entry = bindings[id];
        if (entry === void 0 || entry === null || typeof entry !== "object") return void 0;
        if (entry.projectId === null) return null;
        if (typeof entry.projectId === "string" && projectIds.has(entry.projectId)) return entry.projectId;
        return void 0;
      };
      const boundIdsByProject = /* @__PURE__ */ new Map();
      for (const id of Object.keys(bindings)) {
        const target = effectiveBindingOf(id);
        if (typeof target === "string") {
          const list = boundIdsByProject.get(target);
          if (list !== void 0) list.push(id);
          else boundIdsByProject.set(target, [id]);
        }
      }
      const projectRows = (projects || []).map((project) => {
        const combinedIds = [];
        const explicitIds = boundIdsByProject.get(project.id);
        if (explicitIds !== void 0) {
          for (let i = 0; i < explicitIds.length; i += 1) combinedIds.push(explicitIds[i]);
        }
        const members = project.members || [];
        const allowMemberId = (id) => {
          const bound = effectiveBindingOf(id);
          return bound === void 0 || bound === project.id;
        };
        for (let i = 0; i < members.length; i += 1) {
          const workspace = workspaceById.get(members[i].workspaceId);
          if (workspace !== void 0) pushWorkspaceSessionIds(workspace, combinedIds, allowMemberId);
        }
        return {
          key: project.id,
          project,
          title: project.title,
          folders: members.length,
          // Where the row's New chat starts. A declared starting folder only picks a
          // starting point; membership never privileges one folder during discovery.
          startWorkspaceId: projectStartWorkspaceId2(project),
          sessions: collect(combinedIds)
        };
      });
      const workspaceRows = [];
      for (let i = 0; i < workspaces.length; i += 1) {
        const workspace = workspaces[i];
        if (hiddenWs.has(workspace.workspaceId)) continue;
        const claimedBy = claimsByWorkspaceId.get(workspace.workspaceId) || [];
        const ids = [];
        if (claimedBy.length > 0) {
          pushWorkspaceSessionIds(workspace, ids, (id) => effectiveBindingOf(id) === null);
        } else {
          pushWorkspaceSessionIds(workspace, ids, (id) => {
            const bound = effectiveBindingOf(id);
            return bound === void 0 || bound === null;
          });
        }
        workspaceRows.push({
          key: workspace.workspaceId,
          title: workspace.title || workspace.path,
          startWorkspaceId: workspace.workspaceId,
          claimedBy,
          sessions: collect(ids)
        });
      }
      const attributed = /* @__PURE__ */ new Set();
      for (let i = 0; i < projectRows.length; i += 1) {
        const sessions = projectRows[i].sessions;
        for (let j = 0; j < sessions.length; j += 1) attributed.add(sessions[j].id);
      }
      for (let i = 0; i < workspaceRows.length; i += 1) {
        const sessions = workspaceRows[i].sessions;
        for (let j = 0; j < sessions.length; j += 1) attributed.add(sessions[j].id);
      }
      const chatSessions = collect(sessionIdsList, attributed);
      return { projectRows, workspaceRows, chatSessions, current, highlighted };
    }
    function deriveRecentSessions2({ projectRows = [], workspaceRows = [], chatSessions = [], snapshot } = {}) {
      const pinned = new Set(snapshot && snapshot.pinnedSessionIds || []);
      const workspaces = snapshot && snapshot.items || [];
      const workspaceTitleByPath = /* @__PURE__ */ new Map();
      for (const ws of workspaces) {
        if (typeof ws?.path === "string" && ws.path.length > 0) {
          workspaceTitleByPath.set(ws.path, ws.title || ws.path);
        }
      }
      const bySessionId = /* @__PURE__ */ new Map();
      const upsert = (summary, meta) => {
        if (!summary || typeof summary.id !== "string" || bySessionId.has(summary.id)) return;
        const workspaceTitle = meta.workspaceTitle || (typeof summary.cwd === "string" ? workspaceTitleByPath.get(summary.cwd) : void 0);
        bySessionId.set(summary.id, {
          ...summary,
          pinned: pinned.has(summary.id),
          projectId: meta.projectId,
          projectTitle: meta.projectTitle,
          workspaceTitle
        });
      };
      for (const row of projectRows) {
        for (const summary of row.sessions || []) {
          upsert(summary, { projectId: row.key, projectTitle: row.title });
        }
      }
      for (const row of workspaceRows) {
        for (const summary of row.sessions || []) {
          upsert(summary, { workspaceTitle: row.title });
        }
      }
      for (const summary of chatSessions) {
        upsert(summary, {});
      }
      return [...bySessionId.values()].sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));
    }
    var DAY_MS = 24 * 60 * 60 * 1e3;
    function partitionSessionBuckets2(sessions = [], options = {}) {
      const pinned = options.pinnedIds instanceof Set ? options.pinnedIds : new Set(options.pinnedIds || []);
      const now = typeof options.now === "number" ? options.now : Date.now();
      const recentCutoff = now - (options.recentDays ?? 7) * DAY_MS;
      const monthCutoff = now - (options.monthDays ?? 30) * DAY_MS;
      const flatThreshold = options.flatThreshold ?? 5;
      const pinnedAndBlank = [];
      const rest = [];
      for (const summary of sessions) {
        if (summary.blank === true || pinned.has(summary.id)) {
          pinnedAndBlank.push(summary);
        } else {
          rest.push(summary);
        }
      }
      if (rest.length <= flatThreshold) {
        return {
          useBuckets: false,
          pinnedAndBlank,
          recent: rest,
          month: [],
          older: []
        };
      }
      const recent = [];
      const month = [];
      const older = [];
      for (const summary of rest) {
        const ts = typeof summary.updatedAt === "number" ? summary.updatedAt : now;
        if (ts >= recentCutoff) recent.push(summary);
        else if (ts >= monthCutoff) month.push(summary);
        else older.push(summary);
      }
      return {
        useBuckets: true,
        pinnedAndBlank,
        recent,
        month,
        older
      };
    }
    function parseIsoMs(value) {
      if (typeof value === "number") return Number.isFinite(value) ? value : -1;
      if (typeof value !== "string" || value.trim().length === 0) return -1;
      const parsed = Date.parse(value);
      return Number.isFinite(parsed) ? parsed : -1;
    }
    function latestSessionUpdatedAt(row) {
      let latest = -1;
      for (const session of row && row.sessions || []) {
        if (typeof session?.updatedAt === "number" && Number.isFinite(session.updatedAt) && session.updatedAt > latest) {
          latest = session.updatedAt;
        }
      }
      return latest;
    }
    function partitionProjectTabEntries2({
      projectRows = [],
      workspaceRows = [],
      pinnedIds,
      currentSessionId: currentId,
      query = "",
      now = Date.now(),
      activeDays = 7
    } = {}) {
      const pinnedSet = pinnedIds instanceof Set ? pinnedIds : new Set(pinnedIds || []);
      const activeCutoff = now - activeDays * DAY_MS;
      const needle = String(query ?? "").trim().toLowerCase();
      const isSessionActive = (session) => typeof session?.updatedAt === "number" && Number.isFinite(session.updatedAt) && session.updatedAt >= activeCutoff || pinnedSet.has(session?.id) || session?.running === true || session?.blank === true || currentId !== void 0 && session?.id === currentId;
      const projectEntries = (projectRows || []).map((row, index) => ({
        kind: "project",
        row,
        standaloneTag: false,
        sortTime: Math.max(
          latestSessionUpdatedAt(row),
          parseIsoMs(row?.project?.updatedAt),
          parseIsoMs(row?.project?.createdAt)
        ),
        _active: true,
        _index: index
      }));
      const standaloneEntries = [];
      for (let index = 0; index < (workspaceRows || []).length; index += 1) {
        const row = workspaceRows[index];
        const sessions = row?.sessions || [];
        const claimed = Array.isArray(row?.claimedBy) && row.claimedBy.length > 0;
        if (claimed && sessions.length === 0) continue;
        const active = sessions.some(isSessionActive);
        const latest = latestSessionUpdatedAt(row);
        const sortTime = latest >= 0 ? latest : active ? now : -1;
        standaloneEntries.push({
          kind: "workspace",
          row,
          standaloneTag: claimed,
          sortTime,
          _active: active,
          _index: index
        });
      }
      const compareMain = (left, right) => {
        if (right.sortTime !== left.sortTime) return right.sortTime - left.sortTime;
        if (left.kind !== right.kind) return left.kind === "project" ? -1 : 1;
        return left._index - right._index;
      };
      const compareInactive = (left, right) => {
        if (right.sortTime !== left.sortTime) return right.sortTime - left.sortTime;
        return left._index - right._index;
      };
      const stripMeta = ({ kind, row, standaloneTag, sortTime }) => ({ kind, row, standaloneTag, sortTime });
      if (needle === "") {
        const activeStandalone = standaloneEntries.filter((entry) => entry._active);
        const inactiveStandalone = standaloneEntries.filter((entry) => !entry._active);
        const mainItems2 = [...projectEntries, ...activeStandalone].sort(compareMain).map(stripMeta);
        const inactiveWorkspaces = inactiveStandalone.sort(compareInactive).map(stripMeta);
        return {
          mainItems: mainItems2,
          inactiveWorkspaces,
          visibleCount: mainItems2.length,
          totalMatchCount: mainItems2.length + inactiveWorkspaces.length
        };
      }
      const matched = [];
      for (const entry of [...projectEntries, ...standaloneEntries]) {
        const titleMatches = String(entry.row?.title ?? "").toLowerCase().includes(needle);
        const filteredSessions = (entry.row?.sessions || []).filter(
          (session) => String(session?.displayTitle ?? "").toLowerCase().includes(needle)
        );
        if (!titleMatches && filteredSessions.length === 0) continue;
        matched.push({
          ...entry,
          row: { ...entry.row, sessions: filteredSessions }
        });
      }
      const mainItems = matched.sort(compareMain).map(stripMeta);
      return {
        mainItems,
        inactiveWorkspaces: [],
        visibleCount: mainItems.length,
        totalMatchCount: mainItems.length
      };
    }
    function countVisibleSessions2({ projectRows = [], workspaceRows = [], chatSessions = [] } = {}) {
      const seen = /* @__PURE__ */ new Set();
      for (let i = 0; i < projectRows.length; i += 1) {
        const sessions = projectRows[i].sessions || [];
        for (let j = 0; j < sessions.length; j += 1) seen.add(sessions[j].id);
      }
      for (let i = 0; i < workspaceRows.length; i += 1) {
        const sessions = workspaceRows[i].sessions || [];
        for (let j = 0; j < sessions.length; j += 1) seen.add(sessions[j].id);
      }
      for (let i = 0; i < chatSessions.length; i += 1) {
        seen.add(chatSessions[i].id);
      }
      return seen.size;
    }
    function countProjectTabEntries2({
      projectRows = [],
      workspaceRows = [],
      pinnedIds,
      currentSessionId: currentId,
      now = Date.now(),
      activeDays = 7
    } = {}) {
      const pinnedSet = pinnedIds instanceof Set ? pinnedIds : new Set(pinnedIds || []);
      const activeCutoff = now - activeDays * DAY_MS;
      let count = projectRows.length;
      for (let i = 0; i < workspaceRows.length; i += 1) {
        const row = workspaceRows[i];
        const sessions = row?.sessions || [];
        const claimed = Array.isArray(row?.claimedBy) && row.claimedBy.length > 0;
        if (claimed && sessions.length === 0) continue;
        let active = false;
        for (let j = 0; j < sessions.length; j += 1) {
          const session = sessions[j];
          if (typeof session?.updatedAt === "number" && Number.isFinite(session.updatedAt) && session.updatedAt >= activeCutoff || pinnedSet.has(session?.id) || session?.running === true || session?.blank === true || currentId !== void 0 && session?.id === currentId) {
            active = true;
            break;
          }
        }
        if (active) count += 1;
      }
      return count;
    }
    module2.exports = {
      countProjectTabEntries: countProjectTabEntries2,
      countVisibleSessions: countVisibleSessions2,
      currentSessionId: currentSessionId2,
      deriveRecentSessions: deriveRecentSessions2,
      deriveSections: deriveSections2,
      partitionProjectTabEntries: partitionProjectTabEntries2,
      partitionSessionBuckets: partitionSessionBuckets2,
      sessionVisible
    };
  }
});

// src/core/search-panel.cjs
var require_search_panel = __commonJS({
  "src/core/search-panel.cjs"(exports2, module2) {
    var React2 = require("react");
    var h2 = React2.createElement;
    var PANEL_ID2 = "loom-session-search";
    var SCOPES = ["all", "mine", "assistant", "title"];
    function marked(excerpt) {
      return [excerpt.before, h2("mark", { key: "match" }, excerpt.match), excerpt.after];
    }
    function createSearchPanel2({ bridge, ctx, translate }) {
      const emptyResults = { results: [], next: null, skipped: 0, searched: false, scrollTop: 0, expanded: [] };
      let page = {
        text: "",
        scope: "all",
        projectId: "",
        projects: [],
        currentProjects: [],
        ...emptyResults
      };
      let landing = null;
      let entry = 0;
      const listeners = /* @__PURE__ */ new Set();
      const subscribe = (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      };
      const select = () => ctx.get("layout").selectPanel(PANEL_ID2);
      function open(text, projects, currentProjects) {
        const keyword = text.trim() || page.text;
        const projectId = projects.some((project) => project.id === page.projectId) ? page.projectId : "";
        const changed = projectId !== page.projectId || keyword !== page.text;
        landing = null;
        page = { ...page, ...changed ? emptyResults : {}, text: keyword, projectId, projects, currentProjects };
        entry++;
        for (const listener of listeners) listener();
        select();
      }
      function SearchPanel(props) {
        const key = React2.useSyncExternalStore(subscribe, () => entry);
        return h2(SearchPage, { ...props, key });
      }
      function SearchPage({ t = translate } = {}) {
        const [text, setText] = React2.useState(page.text);
        const [scope, setScope] = React2.useState(page.scope);
        const [projectId, setProjectId] = React2.useState(page.projectId);
        const [view, setView] = React2.useState(page);
        const [pending, setPending] = React2.useState(false);
        const [error, setError] = React2.useState("");
        const [expanded, setExpanded] = React2.useState(() => new Set(page.expanded));
        const scroll = React2.useRef(null);
        const inFlight = React2.useRef(null);
        const query = text.trim();
        async function run(filters, append = false) {
          inFlight.current?.abort();
          const controller = new AbortController();
          inFlight.current = controller;
          setPending(true);
          setError("");
          try {
            let items = append ? page.results : [];
            let next = append ? page.next : null;
            let skipped = append ? page.skipped : 0;
            const startingCount = items.length;
            do {
              const batch = await bridge.searchSessions({ ...filters, projectId: filters.projectId || null, after: next, batchSize: 64 }, controller.signal);
              if (controller.signal.aborted) return;
              items = [...items, ...batch.items];
              next = batch.next;
              skipped += batch.skipped;
              page = { ...page, ...filters, results: items, next, skipped, searched: true };
              setView(page);
            } while (next && items.length - startingCount < 12);
          } catch (reason) {
            if (!controller.signal.aborted) setError(String(reason.message ?? reason));
          } finally {
            if (!controller.signal.aborted) setPending(false);
          }
        }
        React2.useLayoutEffect(() => {
          if (scroll.current) scroll.current.scrollTop = page.scrollTop;
        }, []);
        React2.useEffect(() => {
          if (query && !page.searched) void run({ text: query, scope, projectId });
          return () => inFlight.current?.abort();
        }, []);
        function changeFilters(filters) {
          page = { ...page, ...filters, ...emptyResults };
          setView(page);
          setExpanded(/* @__PURE__ */ new Set());
          setError("");
          inFlight.current?.abort();
          setPending(false);
          if (scroll.current) scroll.current.scrollTop = 0;
        }
        function updateScope(value) {
          setScope(value);
          const filters = { text: query, scope: value, projectId };
          changeFilters(filters);
          if (query) void run(filters);
        }
        function updateProject(value) {
          setProjectId(value);
          const filters = { text: query, scope, projectId: value };
          changeFilters(filters);
          if (query) void run(filters);
        }
        function openHit(item, hit) {
          page = { ...page, scrollTop: scroll.current?.scrollTop ?? 0, expanded: [...expanded] };
          landing = { id: item.id, hit };
          ctx.get("uiWorkspace").openSession(item.id);
        }
        return h2(
          "section",
          { className: "loom-advanced", ref: scroll, "aria-label": t("advancedSearch") },
          h2(
            "div",
            { className: "loom-advanced-inner" },
            h2(
              "header",
              { className: "loom-advanced-header" },
              h2("h1", null, t("advancedSearch")),
              h2("button", {
                type: "button",
                className: "loom-advanced-button",
                onClick: () => ctx.get("layout").selectPanel(null)
              }, t("close"))
            ),
            h2(
              "form",
              { role: "search", onSubmit: (event) => {
                event.preventDefault();
                if (!query) return;
                const filters = { text: query, scope, projectId };
                changeFilters(filters);
                void run(filters);
              } },
              h2(
                "div",
                { className: "loom-advanced-query" },
                h2("input", {
                  type: "search",
                  autoFocus: !view.searched,
                  maxLength: 256,
                  value: text,
                  "aria-label": t("searchKeyword"),
                  placeholder: t("searchKeyword"),
                  onChange: (event) => {
                    setText(event.target.value);
                    changeFilters({ text: event.target.value });
                  }
                }),
                h2("button", {
                  type: "submit",
                  className: "loom-advanced-button loom-advanced-submit",
                  disabled: !query || pending
                }, t("searchSubmit"))
              ),
              h2(
                "div",
                { className: "loom-advanced-filters" },
                h2(
                  "div",
                  { className: "loom-advanced-scopes", role: "group", "aria-label": t("searchScope") },
                  SCOPES.map((value) => h2("button", {
                    type: "button",
                    key: value,
                    "aria-pressed": scope === value,
                    onClick: () => {
                      if (scope !== value) updateScope(value);
                    }
                  }, t(`searchScope_${value}`)))
                ),
                h2(
                  "select",
                  {
                    value: projectId,
                    "aria-label": t("searchProjects"),
                    onChange: (event) => updateProject(event.target.value)
                  },
                  h2("option", { value: "" }, t("searchAllProjects")),
                  view.projects.map((project) => h2(
                    "option",
                    { key: project.id, value: project.id },
                    view.currentProjects.includes(project.id) ? `${project.title} \xB7 ${t("searchCurrentProject")}` : project.title
                  ))
                )
              )
            ),
            h2(
              "div",
              { className: "loom-advanced-results", "aria-busy": pending },
              view.results.map((item) => h2(
                "article",
                { key: item.id },
                h2(
                  "button",
                  { type: "button", className: "loom-advanced-title", onClick: () => openHit(item) },
                  item.titleExcerpt ? marked(item.titleExcerpt) : item.title || t("searchUntitled")
                ),
                h2(
                  "div",
                  { className: "loom-advanced-meta" },
                  [...item.projects, new Date(item.time).toLocaleString()].join(" \xB7 ")
                ),
                item.matches.slice(0, expanded.has(item.id) ? void 0 : 1).map((hit) => h2(
                  "button",
                  { key: hit.seq, type: "button", className: "loom-advanced-hit", onClick: () => openHit(item, hit) },
                  h2("span", null, t(`searchAuthor_${hit.author}`)),
                  h2("span", null, marked(hit.excerpt))
                )),
                item.matches.length > 1 && h2("button", {
                  type: "button",
                  className: "loom-advanced-more",
                  "aria-expanded": expanded.has(item.id),
                  onClick: () => setExpanded((current) => {
                    const next = new Set(current);
                    if (!next.delete(item.id)) next.add(item.id);
                    return next;
                  })
                }, t(expanded.has(item.id) ? "searchCollapse" : "searchExpand", { count: item.matchCount })),
                expanded.has(item.id) && item.matchCount > item.matches.length && h2("small", { className: "loom-advanced-meta" }, t("searchPreviewLimit", { count: item.matches.length }))
              )),
              pending && h2("p", { role: "status" }, t("searchLoading")),
              error && h2("p", { role: "alert" }, `${t("searchFailed")} ${error}`),
              !pending && !error && view.searched && view.results.length === 0 && h2("p", { role: "status" }, t("noMatches")),
              view.skipped > 0 && h2("p", { role: "status" }, t("searchSkipped", { count: view.skipped })),
              !pending && view.next && h2("button", {
                type: "button",
                className: "loom-advanced-button",
                onClick: () => void run({ text: query, scope, projectId }, true)
              }, t("searchMore"))
            )
          )
        );
      }
      function SearchLanding({ sessionId, useConversation, t = translate }) {
        const target = landing?.id === sessionId ? landing : null;
        const hit = target?.hit;
        const [failed, setFailed] = React2.useState(false);
        const key = useConversation?.((snapshot) => {
          if (!hit) return void 0;
          const nodes = snapshot.views.get("chat")?.nodes.values() ?? [];
          return nodes.find((node) => hit.author === "assistant" ? node.kind === "assistant-step" && node.data.finalNode?.seq === hit.seq : (node.kind === "user" || node.kind === "steering") && node.data.seq === hit.seq)?.key;
        });
        React2.useEffect(() => {
          if (!hit) return;
          setFailed(false);
          let cancelled = false;
          const controller = new AbortController();
          const sessions = ctx.get("sessions");
          sessions.using(sessionId, { source: "workspaceOperation", signal: controller.signal }, async (reference) => {
            const binding = await reference.ready;
            if (!cancelled) await binding.session.loadThrough(hit.loadFrom);
          }).catch(() => {
            if (!cancelled) setFailed(true);
          });
          const timeout = setTimeout(() => {
            if (!cancelled && !target.landed) setFailed(true);
          }, 12e3);
          return () => {
            cancelled = true;
            clearTimeout(timeout);
            controller.abort();
          };
        }, [target, sessionId, hit]);
        React2.useEffect(() => {
          if (!key || target.landed) return;
          let frame;
          let positioned = false;
          let visibleFrames = 0;
          function locate(attempt = 0) {
            const rows = document.querySelectorAll(`[data-chat-node-key="${CSS.escape(key)}"]`);
            const row = [...rows].find((element) => element.dataset.chatGroupPart !== "process") ?? rows[0];
            if (row) {
              for (let parent = row; parent; parent = parent.parentElement) {
                if (parent.getAttribute("hidden") === "until-found") parent.dispatchEvent(new Event("beforematch"));
              }
              if (row.getClientRects().length && !row.closest("[hidden]")) {
                let scroller = row.parentElement;
                while (scroller && (scroller.clientHeight === 0 || scroller.scrollHeight <= scroller.clientHeight || !/^(auto|scroll|overlay)$/.test(document.defaultView.getComputedStyle(scroller).overflowY))) {
                  scroller = scroller.parentElement;
                }
                const viewport = scroller?.getBoundingClientRect();
                const bounds = row.getBoundingClientRect();
                const visible = viewport === void 0 || bounds.top < viewport.bottom && bounds.bottom > viewport.top;
                if (positioned && visible) {
                  if (++visibleFrames >= 3) {
                    row.animate?.([{ outline: "2px solid var(--dsw-alias-state-business-primary)" }, { outlineColor: "transparent" }], 1800);
                    target.landed = true;
                    setFailed(false);
                    return;
                  }
                } else {
                  visibleFrames = 0;
                  row.dispatchEvent(new Event("beforematch", { bubbles: true }));
                  if (scroller) {
                    scroller.scrollTop += bounds.top - viewport.top - (viewport.height - bounds.height) / 2;
                    scroller.dispatchEvent(new Event("scroll"));
                  } else {
                    row.scrollIntoView({ block: "center", behavior: "instant" });
                  }
                  positioned = true;
                }
              }
            }
            if (attempt < 120) frame = requestAnimationFrame(() => locate(attempt + 1));
          }
          frame = requestAnimationFrame(() => locate());
          return () => cancelAnimationFrame(frame);
        }, [key, target]);
        if (!target) return null;
        return h2(
          "button",
          {
            type: "button",
            className: "loom-advanced-button",
            title: failed ? t("searchJumpFailed") : void 0,
            onClick: () => {
              landing = null;
              select();
            }
          },
          failed ? `${t("searchJumpFailed")} \xB7 ${t("searchBack")}` : t("searchBack")
        );
      }
      return { open, SearchPanel, SearchLanding };
    }
    module2.exports = { createSearchPanel: createSearchPanel2, PANEL_ID: PANEL_ID2 };
  }
});

// src/client.cjs
var React = require("react");
var {
  Button,
  Tag,
  StateDot,
  Modal,
  Input,
  Menu,
  Tooltip,
  IconPlusOutlineRegular,
  IconChevronDownOutlineRegular,
  IconChevronUpOutlineRegular,
  IconSearchOutlineRegular,
  IconCloseOutlineRegular,
  IconSlidersTwoOutlineRegular,
  IconEllipsisOutlineRegular,
  IconEditOutlineRegular,
  IconTrashOutlineRegular,
  IconBranchOutlineRegular,
  IconArchiveOutlineRegular,
  IconListPenOutlineRegular,
  IconShareOutlineRegular,
  IconLayersOutlineRegular,
  IconFolderCloseRegular,
  IconNewChatOutlineRegular,
  IconAppsAddOutlineRegular,
  IconSettingsOutlineRegular
} = require("@deepseek-ai/dsh-client-ui-primitives");
var h = React.createElement;
var ICON_ELLIPSIS = h(IconEllipsisOutlineRegular, { size: 16 });
var ICON_PIN = h(IconChevronUpOutlineRegular, { size: 16 });
var ICON_EDIT = h(IconEditOutlineRegular, null);
var ICON_FORK = h(IconBranchOutlineRegular, null);
var ICON_LAYERS_16 = h(IconLayersOutlineRegular, { size: 16 });
var ICON_LAYERS_14 = h(IconLayersOutlineRegular, { size: 14 });
var ICON_FOLDER_14 = h(IconFolderCloseRegular, { size: 14 });
var ICON_SHARE = h(IconShareOutlineRegular, { size: 16 });
var ICON_ARCHIVE = h(IconArchiveOutlineRegular, { size: 16 });
var ICON_LIST_PEN = h(IconListPenOutlineRegular, null);
var ICON_TRASH = h(IconTrashOutlineRegular, null);
var ICON_PLUS_16 = h(IconPlusOutlineRegular, { size: 16 });
var ICON_CHEVRON_DOWN_14 = h(IconChevronDownOutlineRegular, { size: 14 });
var ICON_CHEVRON_DOWN_11 = h(IconChevronDownOutlineRegular, { size: 11 });
var ICON_CHEVRON_UP_16 = h(IconChevronUpOutlineRegular, { size: 16 });
var ICON_SEARCH_14 = h(IconSearchOutlineRegular, { size: 14 });
var ICON_CLOSE_12 = h(IconCloseOutlineRegular, { size: 12 });
var ICON_SETTINGS_15 = h(IconSettingsOutlineRegular, { size: 15 });
var ICON_NEW_CHAT_14 = h(IconNewChatOutlineRegular, { size: 14 });
var ICON_APPS_ADD_15 = h(IconAppsAddOutlineRegular, { size: 15 });
var ICON_SLIDERS_OR_SEARCH = h(IconSlidersTwoOutlineRegular ?? IconSearchOutlineRegular, { size: 15 });
var NS = "dsh-loom";
var { BRIDGE_CHANNEL, bridgeEndpoint } = require_bridge();
var {
  countProjectTabEntries,
  countVisibleSessions,
  currentSessionId,
  deriveRecentSessions,
  deriveSections,
  partitionProjectTabEntries,
  partitionSessionBuckets
} = require_sections();
var { createSearchPanel, PANEL_ID } = require_search_panel();
var {
  mergeMembers,
  normalizeComparablePath: comparablePath,
  projectStartWorkspaceId,
  pruneWorkspaceFromManifest
} = require_manifest();
var SANDBOX_DIR_PATTERN = /^\d{8}-\d{6}-[a-z0-9]{4,8}$/i;
var dictionaries = {
  zh: {
    projects: "\u9879\u76EE",
    newProject: "\u65B0\u5EFA\u9879\u76EE",
    projectName: "\u9879\u76EE\u540D\u79F0",
    folders: "\u6587\u4EF6\u5939",
    addFolder: "\u6DFB\u52A0\u6587\u4EF6\u5939",
    removeFolder: "\u79FB\u51FA",
    noProjects: "\u8FD8\u6CA1\u6709\u9879\u76EE",
    sessionsLoading: "\u6B63\u5728\u8BFB\u53D6\u4F1A\u8BDD\u2026",
    sessionsUnavailable: "\u4F1A\u8BDD\u5217\u8868\u6682\u672A\u52A0\u8F7D",
    retrySessions: "\u91CD\u8BD5\u8BFB\u53D6\u4F1A\u8BDD",
    noFolders: "\u8FD9\u4E2A\u9879\u76EE\u8FD8\u6CA1\u6709\u6587\u4EF6\u5939",
    save: "\u4FDD\u5B58",
    cancel: "\u53D6\u6D88",
    edit: "\u7F16\u8F91",
    delete: "\u5220\u9664",
    preflight: "\u65B0\u4F1A\u8BDD\u73AF\u5883",
    running: "\u6B63\u5728\u5206\u6790\u2026",
    checkingEnvironment: "\u6B63\u5728\u68C0\u67E5\u4F1A\u8BDD\u73AF\u5883\u2026",
    preflightFailed: "\u68C0\u67E5\u5931\u8D25\uFF0C\u8BF7\u91CD\u65B0\u68C0\u67E5\u3002",
    preflightOlderHost: "\u5F53\u524D DSH \u6B63\u5728\u4F7F\u7528\u65E7\u7248 Loom \u670D\u52A1\u3002\u52A0\u8F7D\u65B0\u7248\u540E\u53EF\u4EE5\u67E5\u770B\u4F1A\u8BDD\u73AF\u5883\u3002",
    startFolder: "\u542F\u52A8\u4F4D\u7F6E",
    startFolderBadge: "\u542F\u52A8\u76EE\u5F55",
    readonlyStartWarning: "\u63D0\u793A\uFF1A\u542F\u52A8\u76EE\u5F55\u88AB\u6807\u4E3A\u9879\u76EE\u53EA\u8BFB\uFF0C\u4F46 DSH \u6C99\u7BB1\u9ED8\u8BA4\u5141\u8BB8\u5199\u5165\u4F1A\u8BDD\u542F\u52A8\u76EE\u5F55\uFF1B\u5982\u9700\u4E25\u683C\u53EA\u8BFB\uFF0C\u8BF7\u5C06\u5176\u4ED6\u53EF\u5199\u76EE\u5F55\u8BBE\u4E3A\u542F\u52A8\u4F4D\u7F6E\u3002",
    noStartFolder: "\u672A\u8BBE\u7F6E\u542F\u52A8\u6587\u4EF6\u5939",
    writeScope: "\u5199\u5165\u8303\u56F4",
    writeAll: "\u6309\u9ED8\u8BA4\u6743\u9650\uFF0C\u6240\u6709\u9879\u76EE\u6587\u4EF6\u5939\u53EF\u5199",
    writeOneFolder: "\u6309\u9ED8\u8BA4\u6587\u4EF6\u6743\u9650\uFF0C\u4EC5\u300C{name}\u300D\u53EF\u5199",
    writeSelectedFolders: "\u6309\u9ED8\u8BA4\u6587\u4EF6\u6743\u9650\uFF0C{names} \u53EF\u5199",
    writeWindowsProcessNote: "Windows \u8BF4\u660E\uFF1A\u989D\u5916\u53EF\u5199\u76EE\u5F55\u5BF9\u6587\u4EF6\u5DE5\u5177\u751F\u6548\uFF1B\u6C99\u7BB1\u5316\u7EC8\u7AEF\u547D\u4EE4\u4ECD\u9650\u542F\u52A8\u76EE\u5F55\u3002",
    writeNone: "\u6309\u9ED8\u8BA4\u6743\u9650\uFF0C\u6240\u6709\u9879\u76EE\u6587\u4EF6\u5939\u53EA\u8BFB",
    writeUnknown: "\u672A\u80FD\u786E\u8BA4\u9ED8\u8BA4\u5199\u5165\u8303\u56F4",
    projectSkillCount: "\u9879\u76EE\u6280\u80FD {count} \u4E2A",
    discoveredSkillCount: "\u53D1\u73B0\u6280\u80FD {count} \u4E2A",
    ruleFileCount: "\u53D1\u73B0\u89C4\u5219\u6587\u4EF6 {count} \u4E2A",
    skillConflictCount: "\u540C\u540D\u51B2\u7A81 {count} \u4E2A",
    folderDetails: "\u67E5\u770B\u6587\u4EF6\u5939\u8BE6\u60C5",
    skillDetails: "\u67E5\u770B\u9879\u76EE\u6280\u80FD",
    preflightTabFolders: "\u76EE\u5F55\u62D3\u6251",
    preflightTabSkills: "\u6280\u80FD\u4E0E\u51B2\u7A81",
    preflightTabRules: "\u6743\u9650\u4E0E\u89C4\u5219",
    preflightNoSkills: "\u5F53\u524D\u9879\u76EE\u6587\u4EF6\u5939\u4E2D\u672A\u53D1\u73B0\u9879\u76EE\u6280\u80FD\u3002",
    preflightNoRules: "\u5F53\u524D\u9879\u76EE\u6587\u4EF6\u5939\u4E2D\u672A\u53D1\u73B0 AGENTS.md / CLAUDE.md \u89C4\u5219\u6587\u4EF6\u3002",
    preflightEditProject: "\u7F16\u8F91\u9879\u76EE",
    preflightWriteCounts: "{writable} \u53EF\u5199 \xB7 {readonly} \u53EA\u8BFB",
    preflightConflictBadge: "{count} \u51B2\u7A81",
    folderSkillCount: "\u6280\u80FD {count} \u4E2A",
    folderRuleCount: "\u89C4\u5219 {count} \u4E2A",
    projectRuleScope: "\u542F\u52A8\u76EE\u5F55\u7684\u89C4\u5219\u7531 DSH \u539F\u751F\u52A0\u8F7D\uFF1B\u65B0\u4F1A\u8BDD\u9996\u8F6E\u4F1A\u81EA\u52A8\u63D0\u4F9B\u9879\u76EE\u62D3\u6251\u4E0E\u5144\u5F1F\u76EE\u5F55\u89C4\u5219\u7D22\u5F15\uFF0C\u6A21\u578B\u6309\u9700\u8BFB\u53D6\u3002",
    skillCatalogUnconfirmed: "\u5DF2\u626B\u63CF\u9879\u76EE\u6587\u4EF6\u5939\uFF0C\u6682\u672A\u786E\u8BA4\u4F1A\u8BDD\u53EF\u7528\u7684\u6280\u80FD\u7248\u672C\u3002",
    skillUnavailable: "\u4F1A\u8BDD\u53EF\u7528\u5217\u8868\u4E2D\u672A\u627E\u5230\u6B64\u6280\u80FD",
    folderProblems: "{count} \u4E2A\u6587\u4EF6\u5939\u9700\u8981\u68C0\u67E5",
    unknownFolder: "\u672A\u77E5\u6587\u4EF6\u5939",
    folderUnresolved: "\u5DE5\u4F5C\u533A\u627E\u4E0D\u5230",
    folderMissing: "\u6587\u4EF6\u5939\u4E0D\u5B58\u5728",
    folderUnreadable: "\u90E8\u5206\u5185\u5BB9\u68C0\u67E5\u5931\u8D25",
    winner: "\u4F7F\u7528",
    shadowed: "\u88AB\u8986\u76D6",
    skillCandidate: "\u540C\u540D\u6765\u6E90",
    otherSkillSource: "\u9879\u76EE\u4EE5\u5916\u7684\u6280\u80FD\u6765\u6E90",
    from: "\u6765\u81EA",
    role: "\u89D2\u8272",
    writable: "\u53EF\u5199",
    readonly: "\u53EA\u8BFB",
    projectReadonly: "\u9879\u76EE\u53EA\u8BFB",
    toggleRoleHint: "\u70B9\u51FB\u5207\u6362\u53EF\u5199 / \u53EA\u8BFB",
    instructionModeLabel: "\u5144\u5F1F\u76EE\u5F55\u89C4\u5219\u6CE8\u5165",
    instructionModeIndex: "\u6309\u9700\u7D22\u5F15\uFF08\u63A8\u8350\uFF09",
    instructionModeInline: "\u9996\u8F6E\u5168\u6587",
    instructionModeHint: "\u6309\u9700\u7D22\u5F15\u53EA\u5728\u9996\u8F6E\u63D0\u4F9B\u8DEF\u5F84\u6E05\u5355\uFF0C\u907F\u514D\u8DE8\u4ED3\u89C4\u5219\u51B2\u7A81\uFF1B\u9996\u8F6E\u5168\u6587\u4F1A\u5C06\u5144\u5F1F\u76EE\u5F55\u7684 AGENTS.md / CLAUDE.md \u5E26\u4F5C\u7528\u57DF\u6CE8\u5165\uFF08\u53D7\u5B57\u8282\u9884\u7B97\u9650\u5236\uFF09\u3002",
    deleteProjectTitle: "\u5220\u9664\u9879\u76EE",
    deleteProjectConfirm: "\u786E\u5B9A\u5220\u9664\u9879\u76EE\u300C{title}\u300D\u5417\uFF1F\u4EC5\u79FB\u9664\u9879\u76EE\u5206\u7EC4\uFF0C\u4E0D\u4F1A\u5220\u9664\u672C\u5730\u6587\u4EF6\u5939\u6216\u5386\u53F2\u4F1A\u8BDD\u3002",
    confirmDelete: "\u786E\u8BA4\u5220\u9664",
    projectNoteLabel: "\u9879\u76EE\u8BF4\u660E\u4E0E\u4EA7\u7269\u843D\u76D8\u7EA6\u5B9A\uFF08\u53EF\u9009\uFF09",
    projectNotePlaceholder: "\u4F8B\u5982\uFF1A\u901A\u7528\u8BBE\u8BA1\u6587\u6863\u9ED8\u8BA4\u5199\u5165 shared-docs\uFF1B\u6E90\u7801\u6309\u5BF9\u5E94\u4ED3\u5E93\u539F\u5730\u7EF4\u62A4",
    memberNotePlaceholder: "\u53EF\u9009\uFF1A\u8BF4\u660E\u7528\u9014\uFF08\u6216\u8FD0\u884C /loom-profile-project\uFF09",
    profileSaved: "\u5DF2\u4FDD\u5B58\u753B\u50CF",
    profileAuto: "\u81EA\u52A8\u8BC6\u522B",
    missing: "\u5DF2\u5931\u8054",
    missingHint: "\u8BE5\u6587\u4EF6\u5939\u5F53\u524D\u65E0\u6CD5\u89E3\u6790\uFF1B\u9879\u76EE\u4ECD\u4FDD\u7559\u6B64\u6210\u5458\u3002",
    copyPlan: "\u590D\u5236\u7ED3\u679C",
    copied: "\u5DF2\u590D\u5236",
    refresh: "\u91CD\u65B0\u68C0\u67E5",
    needName: "\u8BF7\u8F93\u5165\u9879\u76EE\u540D\u79F0\u3002",
    needFolder: "\u81F3\u5C11\u9009\u62E9\u4E00\u4E2A\u6587\u4EF6\u5939\u3002",
    loadFailed: "\u8BFB\u53D6\u9879\u76EE\u5931\u8D25\uFF1A{message}",
    saveFailed: "\u4FDD\u5B58\u5931\u8D25\uFF1A{message}",
    unsupported: "\u9879\u76EE\u6587\u4EF6\u7531\u66F4\u65B0\u7248\u672C\u7684\u63D2\u4EF6\u5199\u5165\uFF0C\u5DF2\u505C\u6B62\u8BFB\u53D6\u4EE5\u514D\u8986\u76D6\u3002",
    contributing: "{count} \u4E2A\u6587\u4EF6\u5939\u5728\u8D21\u732E\u5185\u5BB9",
    memberCount: "{count} \u4E2A\u6587\u4EF6\u5939",
    subtitle: "\u628A\u591A\u4E2A\u6587\u4EF6\u5939\u7EC7\u6210\u4E00\u4E2A\u4F1A\u8BDD\u4E0A\u4E0B\u6587\u3002",
    emptyTitle: "\u8FD8\u6CA1\u6709\u9879\u76EE",
    emptyHint: "\u65B0\u5EFA\u4E00\u4E2A\u9879\u76EE\uFF0C\u5171\u7528\u591A\u4E2A\u6587\u4EF6\u5939\u63D0\u4F9B\u7684\u6280\u80FD\u3002",
    memberList: "\u53C2\u4E0E\u7684\u6587\u4EF6\u5939",
    defaultStart: "\u9ED8\u8BA4\u8D77\u70B9",
    folderPicker: "\u52FE\u9009\u53C2\u4E0E\u7684\u6587\u4EF6\u5939",
    folderPickerHint: "\u6587\u4EF6\u5939\u53EF\u4EE5\u540C\u65F6\u5C5E\u4E8E\u591A\u4E2A\u9879\u76EE\u3002\u4EFB\u4F55\u4E00\u4E2A\u6587\u4EF6\u5939\u90FD\u53EF\u4EE5\u4F5C\u4E3A\u9ED8\u8BA4\u8D77\u70B9\uFF0C\u8FD9\u4E0D\u5F71\u54CD\u5B83\u80FD\u8D21\u732E\u4EC0\u4E48\u3002",
    writeBoundaryTitle: "\u5199\u5165\u8303\u56F4",
    sectionProjects: "\u9879\u76EE",
    sectionChats: "\u804A\u5929",
    newChat: "\u65B0\u5BF9\u8BDD",
    searchPlaceholder: "\u641C\u7D22\u4F1A\u8BDD",
    advancedSearch: "\u9AD8\u7EA7\u641C\u7D22",
    searchBack: "\u8FD4\u56DE\u641C\u7D22\u7ED3\u679C",
    searchKeyword: "\u8F93\u5165\u4F1A\u8BDD\u6807\u9898\u6216\u6D88\u606F\u5173\u952E\u8BCD",
    searchSubmit: "\u641C\u7D22",
    searchScope: "\u641C\u7D22\u8303\u56F4",
    searchScope_all: "\u5168\u90E8",
    searchScope_mine: "\u6211\u7684\u6D88\u606F",
    searchScope_assistant: "AI \u56DE\u590D",
    searchScope_title: "\u6807\u9898",
    searchProjects: "\u9879\u76EE\u8303\u56F4",
    searchAllProjects: "\u6240\u6709\u9879\u76EE",
    searchCurrentProject: "\u5F53\u524D\u9879\u76EE",
    searchUntitled: "\u672A\u547D\u540D\u4F1A\u8BDD",
    searchAuthor_mine: "\u4F60",
    searchAuthor_assistant: "AI",
    searchExpand: "\u5C55\u5F00 {count} \u6761\u547D\u4E2D",
    searchCollapse: "\u6536\u8D77",
    searchPreviewLimit: "\u663E\u793A\u524D {count} \u6761\u547D\u4E2D",
    searchLoading: "\u6B63\u5728\u641C\u7D22\u5386\u53F2\u4F1A\u8BDD\u2026",
    searchFailed: "\u641C\u7D22\u5931\u8D25\u3002",
    searchSkipped: "\u6709 {count} \u4E2A\u4F1A\u8BDD\u65E0\u6CD5\u8BFB\u53D6\u3002",
    searchMore: "\u7EE7\u7EED\u641C\u7D22",
    searchJumpFailed: "\u672A\u80FD\u5B9A\u4F4D\u5230\u6D88\u606F",
    clearSearch: "\u6E05\u9664\u641C\u7D22",
    showMore: "\u5C55\u5F00\u5176\u4F59 {count} \u4E2A\u4F1A\u8BDD",
    showLess: "\u6536\u8D77",
    untitled: "\u672A\u547D\u540D\u4F1A\u8BDD",
    noSessions: "\u8FD8\u6CA1\u6709\u4F1A\u8BDD",
    claimedBy: "\u5DF2\u88AB\u9879\u76EE\u8BA4\u9886",
    noChats: "\u6CA1\u6709\u672A\u5F52\u5C5E\u7684\u4F1A\u8BDD",
    noMatches: "\u6CA1\u6709\u5339\u914D\u7684\u4F1A\u8BDD",
    noMatchingProjectsOrFolders: "\u8FD8\u6CA1\u6709\u9879\u76EE\u6216\u6587\u4EF6\u5939",
    standaloneBadge: "\u72EC\u7ACB",
    inactiveFolders: "\u672A\u6D3B\u8DC3\u6587\u4EF6\u5939",
    convertToProject: "\u6DFB\u52A0\u6587\u4EF6\u5939 / \u8F6C\u4E3A\u9879\u76EE\u2026",
    projectTabActions: "\u9879\u76EE\u66F4\u591A\u64CD\u4F5C",
    organizeExisting: "\u5FEB\u901F\u6574\u7406\u73B0\u6709\u76EE\u5F55\u2026",
    manageFolders: "\u7BA1\u7406\u5E95\u5C42\u6587\u4EF6\u5939\u2026",
    organizeBannerText: "\u68C0\u6D4B\u5230 {count} \u4E2A\u672A\u5F52\u5C5E\u9879\u76EE\u7684\u73B0\u6709\u76EE\u5F55\uFF0C\u662F\u5426\u5FEB\u901F\u6574\u7406\uFF1F",
    organizeBannerAction: "\u5FEB\u901F\u6574\u7406\u2026",
    organizeBannerDismiss: "\u6682\u4E0D\u9700\u8981",
    organizeTitle: "\u5FEB\u901F\u6574\u7406\u73B0\u6709\u76EE\u5F55",
    organizeDescription: "\u52FE\u9009\u672A\u7F16\u5165\u9879\u76EE\u7684\u76EE\u5F55\uFF0C\u53EF\u6279\u91CF\u8F6C\u4E3A\u72EC\u7ACB\u9879\u76EE\uFF0C\u6216\u5408\u5E76\u5EFA\u4E3A\u4E00\u4E2A\u591A\u76EE\u5F55\u9879\u76EE\u3002",
    organizeEmpty: "\u6240\u6709\u5E95\u5C42\u6587\u4EF6\u5939\u5747\u5DF2\u5F52\u5165\u9879\u76EE\u3002",
    organizeSelectAll: "\u5168\u9009",
    organizeSelectNone: "\u5168\u4E0D\u9009",
    organizeSelectedCount: "\u5DF2\u9009 {count} \u4E2A",
    organizeSessionCount: "{count} \u6761\u4F1A\u8BDD",
    organizeLastActive: "\u6700\u8FD1 {time}",
    organizeConvertEach: "\u5404\u81EA\u8F6C\u4E3A\u72EC\u7ACB\u9879\u76EE",
    organizeMergeIntoOne: "\u5408\u5E76\u5EFA\u4E3A\u4E00\u4E2A\u9879\u76EE\u2026",
    projectFolders: "\u9879\u76EE\u6587\u4EF6\u5939",
    addLocalFolder: "+ \u6DFB\u52A0\u6587\u4EF6\u5939\u2026",
    emptyMembersTitle: "\u8FD8\u6CA1\u6709\u6DFB\u52A0\u6587\u4EF6\u5939",
    emptyMembersHint: "\u6DFB\u52A0\u672C\u5730\u6587\u4EF6\u5939\uFF0C\u6216\u5C55\u5F00\u4E0B\u65B9\u5FEB\u6377\u6DFB\u52A0\u5DF2\u7528\u8FC7\u7684\u76EE\u5F55\u3002",
    reuseFoldersToggle: "\u4ECE\u5DF2\u7528\u8FC7\u7684\u76EE\u5F55\u5FEB\u6377\u6DFB\u52A0 ({count})",
    filterFoldersPlaceholder: "\u7B5B\u9009\u5DF2\u6709\u6587\u4EF6\u5939",
    filterFoldersEmpty: "\u6CA1\u6709\u5339\u914D\u7684\u6587\u4EF6\u5939",
    alreadyInPool: "\u300C{title}\u300D\u5DF2\u5728\u76EE\u5F55\u6C60\u4E2D\uFF0C\u5DF2\u81EA\u52A8\u52A0\u5165\u6B64\u9879\u76EE\u3002",
    pendingFolderBadge: "\u5F85\u6DFB\u52A0",
    advancedContextSettings: "\u9AD8\u7EA7\u4E0A\u4E0B\u6587\u8BBE\u7F6E",
    adoptLegacySessions: "\u5C06\u6240\u9009\u72EC\u7ACB\u6587\u4EF6\u5939\u4E2D\u539F\u6709\u7684 {count} \u6761\u5386\u53F2\u4F1A\u8BDD\u4E00\u5E76\u5F52\u5165\u6B64\u9879\u76EE",
    manifestConflict: "\u9879\u76EE\u6587\u4EF6\u5DF2\u88AB\u5176\u4ED6\u7A97\u53E3\u4FEE\u6539\uFF0C\u5DF2\u91CD\u65B0\u52A0\u8F7D\u6700\u65B0\u5185\u5BB9\uFF0C\u8BF7\u68C0\u67E5\u540E\u518D\u4FDD\u5B58\u3002",
    manageFoldersTitle: "\u7BA1\u7406\u5E95\u5C42\u6587\u4EF6\u5939",
    manageFoldersDescription: "\u67E5\u770B\u6240\u6709\u5DF2\u6CE8\u518C\u7684\u5E95\u5C42\u76EE\u5F55\u53CA\u5176\u9879\u76EE\u5F15\u7528\u5173\u7CFB\u3002\u79FB\u9664\u767B\u8BB0\u4E0D\u4F1A\u5220\u9664\u78C1\u76D8\u6587\u4EF6\u3002",
    manageFoldersEmpty: "\u8FD8\u6CA1\u6709\u5DF2\u6CE8\u518C\u7684\u5E95\u5C42\u6587\u4EF6\u5939\u3002",
    folderStatusMissing: "\u76EE\u5F55\u5931\u8054",
    folderStatusUnclaimed: "\u672A\u5F15\u7528",
    folderStatusZeroSessions: "0 \u4F1A\u8BDD",
    folderNoClaims: "\u672A\u5F52\u5C5E\u4EFB\u4F55\u9879\u76EE",
    noActiveActivity: "\u65E0\u8BB0\u5F55",
    saving: "\u6B63\u5728\u4FDD\u5B58\u2026",
    createWorkspaceFailed: "\u6CE8\u518C\u6587\u4EF6\u5939\u5931\u8D25\uFF1A{message}",
    justNow: "\u521A\u521A",
    minutesAgo: "{count} \u5206\u949F",
    hoursAgo: "{count} \u5C0F\u65F6",
    daysAgo: "{count} \u5929",
    folderCount: "{count} \u4E2A\u6587\u4EF6\u5939",
    rename: "\u91CD\u547D\u540D",
    fork: "\u521B\u5EFA\u5206\u652F",
    archive: "\u5F52\u6863",
    sessionActions: "\u4F1A\u8BDD\u64CD\u4F5C",
    renameSession: "\u91CD\u547D\u540D\u4F1A\u8BDD",
    archiveHint: "\u5F52\u6863\u53EA\u662F\u628A\u5B83\u4ECE\u8FD9\u4E9B\u5217\u8868\u91CC\u6536\u8D77\u6765\uFF0C\u4F1A\u8BDD\u8BB0\u5F55\u4E0D\u4F1A\u5220\u9664\u3002",
    renameWorkspace: "\u91CD\u547D\u540D\u6587\u4EF6\u5939",
    deleteWorkspace: "\u79FB\u9664\u6587\u4EF6\u5939",
    workspaceActions: "\u6587\u4EF6\u5939\u64CD\u4F5C",
    projectActions: "\u9879\u76EE\u64CD\u4F5C",
    close: "\u5173\u95ED",
    deleteProjectHint: "\u53EA\u79FB\u9664\u8FD9\u4E2A\u9879\u76EE\u5206\u7EC4\uFF0C\u4E0D\u4F1A\u5220\u9664\u6587\u4EF6\u5939\u6216\u4F1A\u8BDD\u8BB0\u5F55\u3002",
    deleteWorkspaceHint: "\u53EA\u79FB\u9664\u8FD9\u4E2A\u6587\u4EF6\u5939\u767B\u8BB0\uFF0C\u4E0D\u4F1A\u5220\u9664\u672C\u5730\u6587\u4EF6\u6216\u4F1A\u8BDD\u8BB0\u5F55\u3002",
    pickFolderFailed: "\u6CA1\u6709\u9009\u62E9\u6587\u4EF6\u5939\u3002",
    pickFolderTitle: "\u9009\u62E9\u6587\u4EF6\u5939",
    pickFolderSelect: "\u9009\u62E9\u8FD9\u4E2A\u6587\u4EF6\u5939",
    pickFolderEmpty: "\u8FD9\u4E2A\u6587\u4EF6\u5939\u91CC\u6CA1\u6709\u5B50\u6587\u4EF6\u5939",
    pickFolderLoading: "\u52A0\u8F7D\u4E2D\u2026",
    pickFolderFailedLoad: "\u8BFB\u53D6\u6587\u4EF6\u5939\u5931\u8D25\uFF1A{message}",
    pickFolderCrumbs: "\u4F4D\u7F6E",
    pickFolderTruncated: "\u5B50\u6587\u4EF6\u5939\u8FC7\u591A\uFF0C\u53EA\u663E\u793A\u5F00\u5934\u90E8\u5206\u3002",
    pickFolderUnavailable: "\u8FD9\u4E2A\u754C\u9762\u6CA1\u6709\u53EF\u7528\u7684\u6587\u4EF6\u5939\u9009\u62E9\u5668\uFF0C\u8BF7\u6539\u7528\u76F4\u63A5\u586B\u5199\u8DEF\u5F84\u3002",
    pickFolderManual: "\u624B\u52A8\u586B\u5199\u8DEF\u5F84",
    pickFolderManualApply: "\u4F7F\u7528\u8FD9\u4E2A\u8DEF\u5F84",
    chatsFolder: "\u9ED8\u8BA4\u6587\u4EF6\u5939",
    setChatsFolder: "\u8BBE\u7F6E\u9ED8\u8BA4\u6587\u4EF6\u5939",
    clearChatsFolder: "\u6E05\u9664\u9ED8\u8BA4\u6587\u4EF6\u5939",
    chatsFolderHint: "\u65B0\u5BF9\u8BDD\u4ECE\u8FD9\u91CC\u5F00\u59CB\u3002\u6CA1\u6709\u9ED8\u8BA4\u6587\u4EF6\u5939\u65F6\uFF0C\u70B9 + \u4F1A\u5148\u8BA9\u4F60\u9009\u4E00\u4E2A\u3002",
    chatsFolderIsWorkspace: "\u8FD9\u4E2A\u6587\u4EF6\u5939\u5DF2\u5C5E\u4E8E\u9879\u76EE\u6216\u6D3B\u8DC3\u6587\u4EF6\u5939\uFF0C\u65B0\u4F1A\u8BDD\u4F1A\u5F52\u5165\u300C\u9879\u76EE\u300D\u5217\u8868\uFF0C\u4E0D\u4F1A\u51FA\u73B0\u5728\u300C\u804A\u5929\u300D\u4E2D\u3002",
    changeChatStorage: "\u66F4\u6539\u804A\u5929\u5B58\u50A8\u4F4D\u7F6E\u2026",
    changeChatStorageShort: "\u66F4\u6539\u5B58\u50A8\u4F4D\u7F6E\u2026",
    manageTempFiles: "\u7BA1\u7406\u4E34\u65F6\u6587\u4EF6\u2026",
    switchToScratchMode: "\u5207\u56DE\u4E00\u804A\u4E00\u6C99\u76D2\uFF08\u9ED8\u8BA4\uFF09",
    switchToFixedMode: "\u5207\u6362\u4E3A\u56FA\u5B9A\u5355\u76EE\u5F55\u6A21\u5F0F",
    chatStorageRoot: "\u804A\u5929\u5B58\u50A8\u4F4D\u7F6E",
    chatDefaultSandboxRoot: "\u9ED8\u8BA4\u9694\u79BB\u76EE\u5F55",
    chatStorageTitle: "\u66F4\u6539\u804A\u5929\u5B58\u50A8\u4F4D\u7F6E",
    chatStorageDescription: "\u4E3A\u804A\u5929\u6C99\u76D2\u9009\u62E9\u4E00\u4E2A\u72EC\u7ACB\u7A7A\u76EE\u5F55\uFF08\u53EF\u8FC1\u51FA C \u76D8\uFF09\u3002\u4E0D\u4F1A\u4FEE\u6539\u9879\u76EE\u76EE\u5F55\u6216\u5DE5\u4F5C\u533A\u3002",
    chatStorageCurrent: "\u5F53\u524D\u4F4D\u7F6E",
    chatStorageTarget: "\u76EE\u6807\u4F4D\u7F6E",
    chatStoragePick: "\u9009\u62E9\u76EE\u6807\u76EE\u5F55\u2026",
    chatStorageRepick: "\u91CD\u65B0\u9009\u62E9",
    chatStorageUseSubfolder: "\u5728\u5176\u4E2D\u81EA\u52A8\u65B0\u5EFA dsh-chats \u7A7A\u76EE\u5F55\u5E76\u4F7F\u7528",
    chatStorageNotEmpty: "\u76EE\u6807\u76EE\u5F55\u4E0D\u662F\u7A7A\u76EE\u5F55\u3002\u4E3A\u907F\u514D\u4E0E\u5DF2\u6709\u6587\u4EF6\u6DF7\u6DC6\u6216\u8BEF\u5220\uFF0C\u8BF7\u5728\u5176\u4E2D\u81EA\u52A8\u65B0\u5EFA\u72EC\u7ACB\u7684 dsh-chats \u7A7A\u76EE\u5F55\uFF0C\u6216\u91CD\u65B0\u9009\u62E9\u7A7A\u76EE\u5F55\u3002",
    chatStorageSuggested: "\u5EFA\u8BAE\u8DEF\u5F84\uFF1A{path}",
    chatStorageErrorOverlap: "\u76EE\u6807\u76EE\u5F55\u4E0E\u5DF2\u6CE8\u518C\u7684\u9879\u76EE\u6216\u5DE5\u4F5C\u533A\u76EE\u5F55\u91CD\u53E0\uFF0C\u4E0D\u80FD\u7528\u4F5C\u804A\u5929\u5B58\u50A8\u4F4D\u7F6E\u3002",
    chatStorageErrorNested: "\u76EE\u6807\u76EE\u5F55\u4E0E\u5F53\u524D\u804A\u5929\u5B58\u50A8\u76EE\u5F55\u5B58\u5728\u7236\u5B50\u5D4C\u5957\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u72EC\u7ACB\u76EE\u5F55\u3002",
    chatStorageErrorSame: "\u76EE\u6807\u76EE\u5F55\u4E0E\u5F53\u524D\u804A\u5929\u5B58\u50A8\u76EE\u5F55\u76F8\u540C\uFF0C\u65E0\u9700\u8FC1\u79FB\u3002",
    chatStorageErrorInvalid: "\u76EE\u6807\u76EE\u5F55\u65E0\u6548\uFF1A{message}",
    chatStoragePlanTitle: "\u8FC1\u79FB\u9884\u68C0",
    chatStoragePlanActive: "\u6D3B\u8DC3\u6C99\u76D2\uFF1A{count} \u4E2A\uFF08{size}\uFF09",
    chatStoragePlanArchived: "\u5DF2\u5F52\u6863\u6C99\u76D2\uFF1A{count} \u4E2A\uFF08{size}\uFF09",
    chatStoragePlanCaches: "\u4F9D\u8D56\u7F13\u5B58\u76EE\u5F55\uFF1A\u7EA6 {size}",
    chatStoragePlanSkipped: "\u5C06\u5B89\u5168\u8DF3\u8FC7\uFF1A{running} \u4E2A\u8FD0\u884C\u4E2D \xB7 {noTurn} \u4E2A\u65E0\u5DF2\u5B8C\u6210\u56DE\u5408",
    chatStorageOptMigrateActive: "\u4E00\u5E76\u5C06 {count} \u4E2A\u6D3B\u8DC3\u804A\u5929\u7684\u6C99\u76D2\u4E0E\u4F1A\u8BDD\u8FC1\u81F3\u65B0\u4F4D\u7F6E\uFF08\u91CA\u653E {size}\uFF09",
    chatStorageOptSkipCaches: "\u642C\u8FC1\u65F6\u8DF3\u8FC7\u4F9D\u8D56\u7F13\u5B58\u76EE\u5F55\uFF08node_modules / .venv / __pycache__\uFF0C\u7EA6 {size}\uFF09",
    chatStorageOptCleanupArchived: "\u540C\u65F6\u6E05\u7406 {count} \u4E2A\u5DF2\u5F52\u6863\u804A\u5929\u7684\u4E34\u65F6\u6587\u4EF6\uFF08\u91CA\u653E {size}\uFF0C\u4E0D\u5220\u5BF9\u8BDD\u5386\u53F2\uFF09",
    chatStorageConfirm: "\u5F00\u59CB\u8FC1\u79FB",
    chatStorageMigrating: "\u6B63\u5728\u8FC1\u79FB\u2026",
    chatStorageDoneTitle: "\u5B58\u50A8\u4F4D\u7F6E\u5DF2\u66F4\u65B0",
    chatStorageDoneSummary: "\u5DF2\u8FC1\u79FB {active} \u4E2A\u6D3B\u8DC3\u6C99\u76D2\u3001{archived} \u4E2A\u5DF2\u5F52\u6863\u6C99\u76D2\uFF0C\u6E05\u7406 {cleaned} \u4E2A\uFF0C\u91CA\u653E {freed}\u3002",
    chatStorageDoneSkipped: "\u8DF3\u8FC7 {count} \u4E2A\u4F1A\u8BDD\uFF08\u4FDD\u7559\u5728\u539F\u5904\uFF09\u3002",
    chatStorageDoneFailed: "\u6709 {count} \u4E2A\u6C99\u76D2\u8FC1\u79FB\u5931\u8D25\uFF0C\u5DF2\u4FDD\u7559\u539F\u76EE\u5F55\u3002",
    graduate: "\u5347\u683C\u5230\u9879\u76EE\u2026",
    graduateTitle: "\u5347\u683C\u5230\u9879\u76EE",
    graduateDescription: "\u5C06\u6B64\u804A\u5929\u7684\u5386\u53F2\u8BB0\u5F55\u4E0E\u52FE\u9009\u7684\u6C99\u76D2\u4EA7\u7269\u4E00\u5E76\u843D\u5165\u76EE\u6807\u9879\u76EE\u53EF\u5199\u76EE\u5F55\u3002",
    graduateTargetProject: "\u76EE\u6807\u9879\u76EE",
    graduateNoProjects: "\u8FD8\u6CA1\u6709\u9879\u76EE",
    graduateNewProject: "+ \u65B0\u5EFA\u9879\u76EE\u5E76\u8FC1\u5165\u2026",
    graduateTargetFolder: "\u4EA7\u7269\u843D\u70B9\u76EE\u5F55",
    graduateSubdirLabel: "\u53EF\u9009\u76EE\u6807\u5B50\u76EE\u5F55",
    graduateSubdirPlaceholder: "\u4F8B\u5982 scripts/ \u6216 docs/drafts/",
    graduateAllReadonlyNotice: "\u8BE5\u9879\u76EE\u6682\u65E0\u53EF\u5199\u76EE\u5F55\uFF0C\u53EF\u4EC5\u8FC1\u79FB\u5BF9\u8BDD\u6216\u5148\u8C03\u6574\u9879\u76EE\u6743\u9650\u3002",
    graduateChatPresetNotice: "\u8BE5\u5BF9\u8BDD\u5F53\u524D\u4E3A\u300C\u804A\u5929\u6A21\u5F0F\u300D\uFF0C\u5347\u683C\u5230\u9879\u76EE\u540E\u5C06\u81EA\u52A8\u5207\u6362\u4E3A\u300C\u6807\u51C6\u6A21\u5F0F\u300D\u4EE5\u542F\u7528\u9879\u76EE\u6587\u4EF6\u3001\u7EC8\u7AEF\u4E0E\u6280\u80FD\u3002",
    graduateFilesTitle: "\u6C99\u76D2\u4EA7\u7269\uFF08{selected} / {total}\uFF09",
    graduateFilesTruncated: "\u6587\u4EF6\u8F83\u591A\uFF0C\u5DF2\u622A\u65AD\u5C55\u793A\u524D\u90E8\u5206\u3002",
    graduateNoiseToggle: "\u5DF2\u6298\u53E0\u5E38\u89C1\u7F13\u5B58\u76EE\u5F55\uFF08{count} \u4E2A\uFF0C{size}\uFF09",
    graduateConflictBadge: "\u51B2\u7A81 \u2192 {next}",
    graduateConflictStrategy: "\u540C\u540D\u6587\u4EF6\u51B2\u7A81\u5904\u7406",
    graduateConflictRename: "\u81EA\u52A8\u91CD\u547D\u540D\u4FDD\u7559\u526F\u672C\uFF08\u63A8\u8350\uFF09",
    graduateConflictSkip: "\u8DF3\u8FC7\u51B2\u7A81\u6587\u4EF6",
    graduateFileAction: "\u539F\u6C99\u76D2\u4EA7\u7269\u5904\u7406",
    graduateActionMove: "\u79FB\u52A8\u4EA7\u7269\u5E76\u6E05\u7406\u539F\u6C99\u76D2\uFF08\u63A8\u8350\uFF09",
    graduateActionCopy: "\u590D\u5236\u4EA7\u7269\uFF08\u4FDD\u7559\u539F\u6C99\u76D2\u5907\u4EFD\uFF09",
    graduateDialogueOnly: "\u5F53\u524D\u6C99\u76D2\u65E0\u4EA7\u51FA\u6587\u4EF6\uFF0C\u5C06\u76F4\u63A5\u8FC1\u79FB\u5BF9\u8BDD\u5E76\u7ED1\u5B9A\u5230\u9879\u76EE\u3002",
    graduateConfirm: "\u5347\u683C\u5E76\u8FC1\u5165\u9879\u76EE",
    graduateConfirmDialogue: "\u4EC5\u8FC1\u79FB\u5BF9\u8BDD",
    graduateConfirming: "\u6B63\u5728\u5347\u683C\u2026",
    graduateDoneTitle: "\u5DF2\u5347\u683C\u5230\u9879\u76EE",
    graduateDoneSummary: "\u5DF2\u590D\u5236 {copied} \u4E2A\u6587\u4EF6\uFF08\u8DF3\u8FC7 {skipped} \u4E2A\u51B2\u7A81\uFF09\uFF0C\u65B0\u4F1A\u8BDD\u5DF2\u7ED1\u5B9A\u81F3\u76EE\u6807\u9879\u76EE\u3002",
    graduateDoneCleaned: "\u539F\u6C99\u76D2\u76EE\u5F55\u5DF2\u6E05\u7406\u3002",
    graduateDoneKept: "\u5DF2\u4FDD\u7559\u539F\u6C99\u76D2\u5907\u4EFD\uFF1B\u65B0\u4F1A\u8BDD\u9996\u8F6E\u4F1A\u81EA\u52A8\u6CE8\u5165\u8DEF\u5F84\u8FC1\u5F99\u6CE8\u8BB0\u3002",
    graduateOpenSession: "\u7ACB\u5373\u6253\u5F00\u9879\u76EE\u4F1A\u8BDD",
    tempTitle: "\u7BA1\u7406\u4E34\u65F6\u6587\u4EF6",
    tempDescription: "\u67E5\u770B\u5E76\u6E05\u7406 Loom \u6258\u7BA1\u7684\u804A\u5929\u6C99\u76D2\u4E34\u65F6\u4EA7\u7269\u3002",
    tempSummary: "{count} \u4E2A\u6258\u7BA1\u6C99\u76D2 \xB7 \u5171\u5360\u7528 {size}",
    tempSystemDriveTip: "\u63D0\u793A\uFF1A\u5F53\u524D\u804A\u5929\u5B58\u50A8\u4F4D\u4E8E\u7CFB\u7EDF\u76D8\u4E14\u5DF2\u8D85\u8FC7 100 MB\uFF0C\u5EFA\u8BAE\u8FC1\u81F3\u5176\u4ED6\u78C1\u76D8\u3002",
    tempEmpty: "\u5F53\u524D\u6CA1\u6709\u5305\u542B\u4E34\u65F6\u4EA7\u7269\u7684\u6258\u7BA1\u6C99\u76D2\u3002",
    tempStatusActive: "\u6D3B\u8DC3",
    tempStatusArchived: "\u5DF2\u5F52\u6863",
    tempStatusGraduated: "\u5DF2\u5347\u683C",
    tempFileCount: "{count} \u4E2A\u6587\u4EF6 \xB7 {size}",
    tempCleanRow: "\u6E05\u7406\u4EA7\u7269",
    tempCleanArchived: "\u6E05\u7406\u6240\u6709\u5DF2\u5F52\u6863\u804A\u5929\u7684\u4E34\u65F6\u6587\u4EF6",
    tempCleanDone: "\u5DF2\u6E05\u7406 {count} \u4E2A\u6C99\u76D2\uFF0C\u91CA\u653E {size}\u3002",
    tempSafetyNote: "\u6E05\u7406\u4EC5\u5220\u9664\u6C99\u76D2\u78C1\u76D8\u4E2D\u7684\u4E34\u65F6\u4EA7\u7269\u6587\u4EF6\uFF0C\u7EDD\u4E0D\u4F1A\u5220\u9664 DSH \u5BF9\u8BDD\u5386\u53F2\u8BB0\u5F55\u3002",
    tempLoading: "\u6B63\u5728\u626B\u63CF\u6258\u7BA1\u6C99\u76D2\u2026",
    migrate: "\u8FC1\u79FB\u5230\u5176\u4ED6\u6587\u4EF6\u5939",
    migrateTitle: "\u8FC1\u79FB\u5BF9\u8BDD",
    migrateTarget: "\u76EE\u6807\u6587\u4EF6\u5939",
    migrateNoTarget: "\u6CA1\u6709\u5176\u4ED6\u53EF\u8FC1\u79FB\u7684\u6587\u4EF6\u5939",
    migratePlan: "\u8FC1\u79FB\u65B9\u6848",
    migrateWillCopy: "\u4F1A\u590D\u5236 {count} \u6761\u5386\u53F2\u4E8B\u4EF6\u5230\u65B0\u4F1A\u8BDD",
    migrateWillDrop: "\uFF08\u53E6\u6709 {count} \u6761\u672C\u8F6E\u4E8B\u4EF6\u4E0D\u4F1A\u590D\u5236\uFF09",
    migrateKeepsSource: "\u539F\u4F1A\u8BDD\u4E0D\u4F1A\u88AB\u5220\u9664\uFF0C\u53EA\u4F1A\u5F52\u6863\u2014\u2014\u5F52\u6863\u53EA\u662F\u4ECE\u8FD9\u4E9B\u5217\u8868\u91CC\u6536\u8D77\u6765\u3002",
    migrateNotBranch: "\u65B0\u4F1A\u8BDD\u662F\u72EC\u7ACB\u7684\u4F1A\u8BDD\uFF0C\u4E0E\u539F\u4F1A\u8BDD\u6CA1\u6709\u5206\u652F\u5173\u8054\u3002",
    migrateContextFollows: "\u6280\u80FD\u3001\u6307\u4EE4\u6587\u4EF6\u4E0E\u5199\u5165\u8FB9\u754C\u90FD\u4F1A\u8DDF\u968F\u65B0\u6587\u4EF6\u5939\uFF1B\u754C\u9762\u6587\u6848\u968F\u4E4B\u6539\u53D8\u3002",
    migrateSameTitle: "\u65B0\u4F1A\u8BDD\u6CBF\u7528\u539F\u4F1A\u8BDD\u7684\u6807\u9898\uFF0C\u53EF\u4EE5\u5728\u884C\u83DC\u5355\u91CC\u91CD\u547D\u540D\u3002",
    migrateRunning: "\u4F1A\u8BDD\u6B63\u5728\u8FD0\u884C\uFF0C\u5148\u505C\u6B62\u518D\u8FC1\u79FB\uFF0C\u5426\u5219\u672B\u5C3E\u7684\u4E8B\u4EF6\u4F1A\u4E22\u5931\u3002",
    migrateSame: "\u76EE\u6807\u6587\u4EF6\u5939\u4E0E\u539F\u6587\u4EF6\u76F8\u540C\uFF0C\u8FC1\u79FB\u4E0D\u4F1A\u4EA7\u751F\u65B0\u5185\u5BB9\u3002",
    migrateNoTurn: "\u8FD9\u6761\u4F1A\u8BDD\u8FD8\u6CA1\u6709\u5DF2\u5B8C\u6210\u7684\u56DE\u5408\uFF0C\u6CA1\u6709\u53EF\u590D\u5236\u7684\u5386\u53F2\u3002",
    migrateNoCwd: "\u8FD9\u6761\u4F1A\u8BDD\u6CA1\u6709\u8BB0\u5F55\u5DE5\u4F5C\u76EE\u5F55\uFF0C\u65E0\u6CD5\u5224\u65AD\u8FC1\u79FB\u76EE\u6807\u3002",
    migrateSourceMissing: "\u539F\u4F1A\u8BDD\u7684\u65E5\u5FD7\u8BFB\u4E0D\u5230\u4E86\uFF0C\u65E0\u6CD5\u590D\u5236\u3002",
    migrateWorkspaceMissing: "\u76EE\u6807\u6587\u4EF6\u5939\u5F53\u524D\u4E0D\u5B58\u5728\u3002",
    migrateUnavailable: "\u5F53\u524D\u73AF\u5883\u7F3A\u5C11\u8FC1\u79FB\u6240\u9700\u7684\u7EC4\u4EF6\uFF1A{message}",
    migrateFailed: "\u8FC1\u79FB\u5931\u8D25\uFF1A{message}",
    migratePartialArchive: "\u65B0\u4F1A\u8BDD\u5DF2\u521B\u5EFA\uFF0C\u4F46\u539F\u4F1A\u8BDD\u5F52\u6863\u5931\u8D25\uFF1A{message}\u3002\u4E24\u6761\u4F1A\u8BDD\u90FD\u8FD8\u5728\u3002",
    migrateAttachFailed: "\u65B0\u4F1A\u8BDD\u5DF2\u521B\u5EFA\uFF0C\u4F46\u6CA1\u80FD\u767B\u8BB0\u8FDB\u76EE\u6807\u6587\u4EF6\u5939\u3002\u5B83\u4ECD\u4F1A\u663E\u793A\u5728\u90A3\u91CC\uFF08\u4F1A\u8BDD\u8BB0\u5F55\u5728\u76EE\u6807\u6587\u4EF6\u5939\u4E0B\uFF09\uFF0C\u91CD\u542F\u540E\u4F1A\u4E00\u5E76\u5F52\u4F4D\u3002",
    migrateDone: "\u5DF2\u8FC1\u79FB\u5230 {title}\u3002",
    migrateOpen: "\u6253\u5F00\u65B0\u4F1A\u8BDD",
    collapseTools: "\u6536\u8D77\u5DE5\u5177\u680F",
    expandTools: "\u5C55\u5F00\u5DE5\u5177\u680F",
    collapseToolsCount: "\u6536\u8D77\u5DE5\u5177\u680F\uFF08{count}\uFF09",
    expandToolsCount: "\u5C55\u5F00\u5DE5\u5177\u680F\uFF08{count}\uFF09",
    noMatchesInTab: "\u5F53\u524D\u5206\u7C7B\u6CA1\u6709\u5339\u914D\u7684\u4F1A\u8BDD",
    switchToMatches: "\u67E5\u770B\u300C{tab}\u300D\u4E2D\u7684 {count} \u6761\u7ED3\u679C",
    sectionRecent: "\u6700\u8FD1",
    recentEmpty: "\u8FD8\u6CA1\u6709\u8FD1\u671F\u4F1A\u8BDD",
    pinSession: "\u7F6E\u9876",
    unpinSession: "\u53D6\u6D88\u7F6E\u9876",
    pinnedBadge: "\u7F6E\u9876",
    bucketRecent: "\u8FD1 7 \u5929",
    bucketMonth: "\u8FD1 30 \u5929",
    bucketOlder: "\u66F4\u65E9",
    bucketHistory: "\u66F4\u65E9\u7684\u4F1A\u8BDD",
    bucketCollapse: "\u6536\u8D77\u66F4\u65E9\u7684\u4F1A\u8BDD",
    assignProject: "\u5F52\u5C5E\u5230\u9879\u76EE\u2026",
    assignProjectTitle: "\u8BBE\u7F6E\u4F1A\u8BDD\u5F52\u5C5E\u9879\u76EE",
    assignStandalone: "\u72EC\u7ACB\u4F1A\u8BDD\uFF08\u8131\u79BB\u9879\u76EE\u5206\u7EC4\uFF09",
    assignAuto: "\u81EA\u52A8\u6309\u76EE\u5F55\u5F52\u5C5E\uFF08\u6E05\u9664\u7ED1\u5B9A\uFF09",
    timeToday: "\u4ECA\u5929",
    timeWeek: "\u8FD1 7 \u5929",
    timeOlder: "\u66F4\u65E9",
    filterAll: "\u5168\u90E8",
    filterOther: "\u72EC\u7ACB",
    jumpToProject: "\u8DF3\u8F6C\u5230\u9879\u76EE {title}",
    newProjectSession: "\u5728 {title} \u4E2D\u65B0\u5EFA\u4F1A\u8BDD",
    deleteWorkspaceTitle: "\u79FB\u9664\u6587\u4EF6\u5939",
    deleteWorkspaceConfirm: "\u786E\u5B9A\u4ECE\u76EE\u5F55\u6C60\u79FB\u9664\u6587\u4EF6\u5939\u300C{title}\u300D\uFF1F",
    deleteWorkspaceUpdatesProjects: "\u4EE5\u4E0B\u9879\u76EE\u5C06\u81EA\u52A8\u79FB\u51FA\u8BE5\u6587\u4EF6\u5939\uFF1A{projects}",
    deleteWorkspaceDeletesProjects: "\u4EE5\u4E0B\u9879\u76EE\u4EC5\u5305\u542B\u8FD9 1 \u4E2A\u6587\u4EF6\u5939\uFF0C\u5C06\u8FDE\u540C\u9879\u76EE\u4E00\u8D77\u5220\u9664\uFF1A{projects}",
    deleteWorkspaceKeepsFiles: "\u672C\u5730\u78C1\u76D8\u6587\u4EF6\u5939\u548C\u5DF2\u6709\u4F1A\u8BDD\u65E5\u5FD7\u4E0D\u4F1A\u88AB\u5220\u9664\u3002",
    pluginTools: "\u63D2\u4EF6\u5DE5\u5177",
    collapsePluginTools: "\u6536\u8D77\u63D2\u4EF6\u5DE5\u5177",
    manageProjects: "\u9879\u76EE\u7BA1\u7406",
    manageChats: "\u804A\u5929\u7BA1\u7406",
    manageRecent: "\u89C6\u56FE\u4E0E\u5FEB\u6377\u7BA1\u7406",
    manageGroupProjects: "\u9879\u76EE\u7BA1\u7406",
    manageGroupView: "\u5217\u8868\u89C6\u56FE",
    manageGroupChats: "\u804A\u5929\u7BA1\u7406",
    manageGroupMode: "\u6A21\u5F0F",
    manageGroupRecent: "\u6700\u8FD1\u89C6\u56FE",
    manageGroupQuick: "\u5168\u5C40\u5FEB\u6377\u7BA1\u7406",
    collapseAllGroups: "\u5168\u90E8\u6298\u53E0",
    expandAllGroups: "\u5168\u90E8\u5C55\u5F00",
    onlyPinnedSessions: "\u4EC5\u770B\u7F6E\u9876\u4F1A\u8BDD",
    resetFilters: "\u91CD\u7F6E\u7B5B\u9009\u6761\u4EF6",
    pinnedOnlyActive: "\u5DF2\u542F\u7528\uFF1A\u4EC5\u770B\u7F6E\u9876\u4F1A\u8BDD",
    heroGroupProjects: "\u9879\u76EE",
    heroGroupFolders: "\u72EC\u7ACB\u6587\u4EF6\u5939",
    heroPureChat: "\u7EAF\u804A\u5929",
    heroNewProject: "\u65B0\u5EFA\u9879\u76EE\u2026",
    heroSearchPlaceholder: "\u641C\u7D22\u9879\u76EE\u6216\u6587\u4EF6\u5939",
    heroNoResults: "\u6CA1\u6709\u5339\u914D\u7684\u9879\u76EE\u6216\u6587\u4EF6\u5939",
    heroFolderCount: "{count} \u4E2A\u76EE\u5F55",
    heroPreflightTip: "\u67E5\u770B\u65B0\u4F1A\u8BDD\u73AF\u5883"
  },
  en: {
    projects: "Projects",
    newProject: "New project",
    projectName: "Project name",
    folders: "Folders",
    addFolder: "Add folder",
    removeFolder: "Remove",
    noProjects: "No projects yet",
    sessionsLoading: "Loading conversations\u2026",
    sessionsUnavailable: "Conversations haven\u2019t loaded",
    retrySessions: "Retry loading conversations",
    noFolders: "This project has no folders yet",
    save: "Save",
    cancel: "Cancel",
    edit: "Edit",
    delete: "Delete",
    preflight: "New session environment",
    running: "Analyzing\u2026",
    checkingEnvironment: "Checking the session environment\u2026",
    preflightFailed: "Could not check the session environment. Please retry.",
    preflightOlderHost: "DSH is running an older Loom service. Load the updated service to preview the session environment.",
    startFolder: "Starting folder",
    startFolderBadge: "Start",
    readonlyStartWarning: "Note: the starting folder is marked read-only, but DSH natively allows writes to the session cwd. Pick a writable folder as the starting folder for strict read-only.",
    noStartFolder: "No starting folder set",
    writeScope: "Write scope",
    writeAll: "Default permissions allow writing to all project folders",
    writeOneFolder: "Default file permissions allow writing only to \u201C{name}\u201D",
    writeSelectedFolders: "Default file permissions allow writing to {names}",
    writeWindowsProcessNote: "Windows note: extra writable folders apply to file tools only; sandboxed shell commands remain scoped to the starting folder.",
    writeNone: "All project folders are read-only under default permissions",
    writeUnknown: "Could not confirm default write access",
    projectSkillCount: "Project skills {count}",
    discoveredSkillCount: "Skills found {count}",
    ruleFileCount: "Rule files found {count}",
    skillConflictCount: "Name conflicts {count}",
    folderDetails: "View folder details",
    skillDetails: "View project skills",
    preflightTabFolders: "Folders",
    preflightTabSkills: "Skills",
    preflightTabRules: "Access & rules",
    preflightNoSkills: "No project skills found in these folders.",
    preflightNoRules: "No AGENTS.md / CLAUDE.md rule files found.",
    preflightEditProject: "Edit project",
    preflightWriteCounts: "{writable} writable \xB7 {readonly} read-only",
    preflightConflictBadge: "{count} conflict",
    folderSkillCount: "Skills {count}",
    folderRuleCount: "Rules {count}",
    projectRuleScope: "Rules in the starting folder are loaded natively by DSH; Loom automatically provides project topology and a sibling rule index at session start for on-demand reading.",
    skillCatalogUnconfirmed: "Project folders were scanned. The skill versions available to the session are still unconfirmed.",
    skillUnavailable: "This skill did not appear in the session catalog",
    folderProblems: "{count} folders need attention",
    unknownFolder: "Unknown folder",
    folderUnresolved: "Workspace unavailable",
    folderMissing: "Folder missing",
    folderUnreadable: "Some contents could not be checked",
    winner: "Using",
    shadowed: "Overridden",
    skillCandidate: "Same-name source",
    otherSkillSource: "Skill source outside this project",
    from: "from",
    role: "Role",
    writable: "writable",
    readonly: "read-only",
    projectReadonly: "project read-only",
    toggleRoleHint: "Click to toggle writable / read-only",
    instructionModeLabel: "Sibling instruction mode",
    instructionModeIndex: "On-demand index (recommended)",
    instructionModeInline: "Inline on first turn",
    instructionModeHint: "On-demand index lists sibling rule paths on turn 1 to avoid cross-repo conflicts; inline mode embeds scoped AGENTS.md / CLAUDE.md bodies within a byte budget.",
    deleteProjectTitle: "Delete project",
    deleteProjectConfirm: "Delete project \u201C{title}\u201D? Only the project grouping is removed; local folders and session history stay untouched.",
    confirmDelete: "Delete",
    projectNoteLabel: "Project brief & artifact placement (optional)",
    projectNotePlaceholder: "e.g. Write standalone docs to shared-docs; keep code edits inside their owning repo",
    memberNotePlaceholder: "Optional: describe role (or run /loom-profile-project)",
    profileSaved: "Saved profile",
    profileAuto: "Auto-detected",
    missing: "unresolved",
    missingHint: "This folder cannot be resolved right now; the membership is kept.",
    copyPlan: "Copy results",
    copied: "Copied",
    refresh: "Check again",
    needName: "Enter a project name.",
    needFolder: "Select at least one folder.",
    loadFailed: "Could not load projects: {message}",
    saveFailed: "Save failed: {message}",
    unsupported: "The project file was written by a newer version; reading stopped to avoid overwriting it.",
    contributing: "{count} folders contributing",
    memberCount: "{count} folders",
    subtitle: "Weave several folders into one session context.",
    emptyTitle: "No projects yet",
    emptyHint: "Create a project to use skills from several folders in one session.",
    memberList: "Folders",
    defaultStart: "Starting point",
    folderPicker: "Select the folders",
    folderPickerHint: "A folder may belong to any number of projects. Any folder can be the starting point \u2014 that never affects what it contributes.",
    writeBoundaryTitle: "Write scope",
    sectionProjects: "Projects",
    sectionChats: "Chats",
    newChat: "New chat",
    searchPlaceholder: "Search sessions",
    advancedSearch: "Advanced search",
    searchBack: "Back to search results",
    searchKeyword: "Search titles or messages",
    searchSubmit: "Search",
    searchScope: "Search scope",
    searchScope_all: "All",
    searchScope_mine: "My messages",
    searchScope_assistant: "AI replies",
    searchScope_title: "Titles",
    searchProjects: "Project scope",
    searchAllProjects: "All projects",
    searchCurrentProject: "Current project",
    searchUntitled: "Untitled session",
    searchAuthor_mine: "You",
    searchAuthor_assistant: "AI",
    searchExpand: "Show {count} matches",
    searchCollapse: "Show less",
    searchPreviewLimit: "Showing the first {count} matches",
    searchLoading: "Searching session history\u2026",
    searchFailed: "Search failed.",
    searchSkipped: "{count} sessions could not be read.",
    searchMore: "Continue searching",
    searchJumpFailed: "Could not locate the message",
    clearSearch: "Clear search",
    showMore: "Show {count} more",
    showLess: "Show less",
    untitled: "Untitled session",
    noSessions: "No sessions yet",
    claimedBy: "Claimed by",
    noChats: "No unattributed sessions",
    noMatches: "No matching sessions",
    noMatchingProjectsOrFolders: "No projects or folders yet",
    standaloneBadge: "Standalone",
    inactiveFolders: "Inactive folders",
    convertToProject: "Add folders / convert to project\u2026",
    projectTabActions: "More project actions",
    organizeExisting: "Quick-organize folders\u2026",
    manageFolders: "Manage folders\u2026",
    organizeBannerText: "{count} existing folders are not in any project yet.",
    organizeBannerAction: "Quick organize\u2026",
    organizeBannerDismiss: "Not now",
    organizeTitle: "Quick-organize existing folders",
    organizeDescription: "Select ungrouped folders to convert each into its own project or combine them into one.",
    organizeEmpty: "All folders already belong to a project.",
    organizeSelectAll: "Select all",
    organizeSelectNone: "Select none",
    organizeSelectedCount: "{count} selected",
    organizeSessionCount: "{count} sessions",
    organizeLastActive: "Active {time}",
    organizeConvertEach: "Convert each to project",
    organizeMergeIntoOne: "Combine into one project\u2026",
    projectFolders: "Project folders",
    addLocalFolder: "+ Add folder\u2026",
    emptyMembersTitle: "No folders added yet",
    emptyMembersHint: "Add a local folder, or quick-add from folders used before below.",
    reuseFoldersToggle: "Quick-add from existing folders ({count})",
    filterFoldersPlaceholder: "Filter existing folders",
    filterFoldersEmpty: "No matching folders",
    alreadyInPool: "\u201C{title}\u201D is already in the pool and has been added.",
    pendingFolderBadge: "Pending",
    advancedContextSettings: "Advanced context settings",
    adoptLegacySessions: "Move {count} existing standalone sessions from the selected folders into this project",
    manifestConflict: "Projects changed in another window. Latest data was reloaded; please review and save again.",
    manageFoldersTitle: "Manage folders",
    manageFoldersDescription: "Inspect all registered folders and project references. Removing a registration never deletes files on disk.",
    manageFoldersEmpty: "No folders registered yet.",
    folderStatusMissing: "Missing",
    folderStatusUnclaimed: "Unused",
    folderStatusZeroSessions: "0 sessions",
    folderNoClaims: "Not in any project",
    noActiveActivity: "No activity",
    saving: "Saving\u2026",
    createWorkspaceFailed: "Failed to register folder: {message}",
    justNow: "just now",
    minutesAgo: "{count}m",
    hoursAgo: "{count}h",
    daysAgo: "{count}d",
    folderCount: "{count} folders",
    rename: "Rename",
    fork: "Fork",
    archive: "Archive",
    sessionActions: "Session actions",
    renameSession: "Rename session",
    archiveHint: "Archiving only hides it from these lists; the session log is kept.",
    renameWorkspace: "Rename folder",
    deleteWorkspace: "Remove folder",
    workspaceActions: "Folder actions",
    projectActions: "Project actions",
    close: "Close",
    deleteProjectHint: "Removes this grouping only; folders and session logs are kept.",
    deleteWorkspaceHint: "Removes the registration only; local files and session logs are kept.",
    pickFolderFailed: "No folder was selected.",
    pickFolderTitle: "Choose a folder",
    pickFolderSelect: "Use this folder",
    pickFolderEmpty: "No subfolders here",
    pickFolderLoading: "Loading\u2026",
    pickFolderFailedLoad: "Could not read that folder: {message}",
    pickFolderCrumbs: "Location",
    pickFolderTruncated: "Too many subfolders; only the beginning is shown.",
    pickFolderUnavailable: "This interface has no folder chooser available \u2014 type the path instead.",
    pickFolderManual: "Type a path",
    pickFolderManualApply: "Use this path",
    chatsFolder: "Default folder",
    setChatsFolder: "Set default folder",
    clearChatsFolder: "Clear default folder",
    chatsFolderHint: "New chats start here. With no default folder, + asks you to pick one first.",
    chatsFolderIsWorkspace: "This folder already belongs to a project or active folder, so new chats appear under Projects rather than Chats.",
    changeChatStorage: "Change chat storage location\u2026",
    changeChatStorageShort: "Change location\u2026",
    manageTempFiles: "Manage temporary files\u2026",
    switchToScratchMode: "Switch to per-chat scratchpad (default)",
    switchToFixedMode: "Switch to fixed single folder",
    chatStorageRoot: "Chat storage root",
    chatDefaultSandboxRoot: "Default isolated directory",
    chatStorageTitle: "Change chat storage location",
    chatStorageDescription: "Choose an empty isolated directory for chat sandboxes (e.g. off the system drive). Project folders are never modified.",
    chatStorageCurrent: "Current location",
    chatStorageTarget: "Target location",
    chatStoragePick: "Choose target folder\u2026",
    chatStorageRepick: "Choose another",
    chatStorageUseSubfolder: "Create empty dsh-chats subfolder and use it",
    chatStorageNotEmpty: "This folder is not empty. To avoid mixing with existing files or deleting user data, create an empty dsh-chats subfolder inside it or pick another empty folder.",
    chatStorageSuggested: "Suggested path: {path}",
    chatStorageErrorOverlap: "The target folder overlaps a registered project or workspace and cannot be used for chat storage.",
    chatStorageErrorNested: "The target folder is nested with the current chat storage root. Pick a separate folder.",
    chatStorageErrorSame: "The target folder is already the current chat storage root.",
    chatStorageErrorInvalid: "Invalid target folder: {message}",
    chatStoragePlanTitle: "Migration preview",
    chatStoragePlanActive: "Active sandboxes: {count} ({size})",
    chatStoragePlanArchived: "Archived sandboxes: {count} ({size})",
    chatStoragePlanCaches: "Cache directories: ~{size}",
    chatStoragePlanSkipped: "Will safely skip: {running} running \xB7 {noTurn} with no completed turn",
    chatStorageOptMigrateActive: "Also move {count} active chat sandboxes and sessions ({size})",
    chatStorageOptSkipCaches: "Skip cache directories during copy (node_modules / .venv / __pycache__, ~{size})",
    chatStorageOptCleanupArchived: "Also clean temporary files for {count} archived chats ({size}; keeps history)",
    chatStorageConfirm: "Start migration",
    chatStorageMigrating: "Migrating\u2026",
    chatStorageDoneTitle: "Storage location updated",
    chatStorageDoneSummary: "Migrated {active} active, {archived} archived, cleaned {cleaned}, freed {freed}.",
    chatStorageDoneSkipped: "Skipped {count} sessions (kept in place).",
    chatStorageDoneFailed: "{count} sandboxes failed to migrate; source directories were kept.",
    graduate: "Graduate to project\u2026",
    graduateTitle: "Graduate to project",
    graduateDescription: "Move this chat history and selected scratchpad files into a writable folder of a project.",
    graduateTargetProject: "Target project",
    graduateNoProjects: "No projects yet",
    graduateNewProject: "+ New project & graduate\u2026",
    graduateTargetFolder: "Target folder",
    graduateSubdirLabel: "Optional target subfolder",
    graduateSubdirPlaceholder: "e.g. scripts/ or docs/drafts/",
    graduateAllReadonlyNotice: "This project has no writable folder yet. You can graduate the conversation only or adjust folder roles first.",
    graduateChatPresetNotice: "This session uses Chat mode. Graduating to a project will switch the new session to Standard mode so project files, terminal, and skills are available.",
    graduateFilesTitle: "Scratchpad files ({selected} / {total})",
    graduateFilesTruncated: "Many files found; showing a bounded preview.",
    graduateNoiseToggle: "Folded cache directories ({count}, {size})",
    graduateConflictBadge: "Conflict \u2192 {next}",
    graduateConflictStrategy: "When a file name already exists",
    graduateConflictRename: "Auto-rename copy (recommended)",
    graduateConflictSkip: "Skip conflicting files",
    graduateFileAction: "Original scratchpad files",
    graduateActionMove: "Move files and clean old sandbox (recommended)",
    graduateActionCopy: "Copy files (keep old sandbox backup)",
    graduateDialogueOnly: "No output files in this sandbox. The conversation will be moved and bound to the project.",
    graduateConfirm: "Graduate to project",
    graduateConfirmDialogue: "Move conversation only",
    graduateConfirming: "Graduating\u2026",
    graduateDoneTitle: "Graduated to project",
    graduateDoneSummary: "Copied {copied} files ({skipped} conflicts skipped) and bound the new session to the project.",
    graduateDoneCleaned: "Original sandbox directory cleaned up.",
    graduateDoneKept: "Original sandbox backup kept; turn 1 of the new session notes the migrated paths.",
    graduateOpenSession: "Open project session",
    tempTitle: "Manage temporary files",
    tempDescription: "Review and clean temporary artifacts inside Loom-managed chat sandboxes.",
    tempSummary: "{count} managed sandboxes \xB7 {size} total",
    tempSystemDriveTip: "Tip: chat storage is on the system drive and exceeds 100 MB. Consider moving it to another drive.",
    tempEmpty: "No managed sandboxes currently contain temporary files.",
    tempStatusActive: "Active",
    tempStatusArchived: "Archived",
    tempStatusGraduated: "Graduated",
    tempFileCount: "{count} files \xB7 {size}",
    tempCleanRow: "Clean files",
    tempCleanArchived: "Clean all archived chat temp files",
    tempCleanDone: "Cleaned {count} sandboxes, freed {size}.",
    tempSafetyNote: "Cleanup deletes temporary sandbox files on disk only and never removes DSH conversation history.",
    tempLoading: "Scanning managed sandboxes\u2026",
    migrate: "Move to another folder",
    migrateTitle: "Move conversation",
    migrateTarget: "Target folder",
    migrateNoTarget: "No other folder to move to",
    migratePlan: "What will happen",
    migrateWillCopy: "Copies {count} history events into a new session",
    migrateWillDrop: " ({count} events from the current turn are not copied)",
    migrateKeepsSource: "The original is not deleted \u2014 it is archived, which only hides it from these lists.",
    migrateNotBranch: "The new session is independent; it is not a branch of the original.",
    migrateContextFollows: "Skills, instruction files, and the write boundary all follow the new folder.",
    migrateSameTitle: "The new session reuses the original title; rename it from its row menu.",
    migrateRunning: "The session is running. Stop it first, or the tail of the turn would be lost.",
    migrateSame: "The target folder is the original one, so a move would change nothing.",
    migrateNoTurn: "This session has no completed turn, so there is no history to copy.",
    migrateNoCwd: "This session records no working directory, so there is no move to make.",
    migrateSourceMissing: "The original session log cannot be read, so nothing can be copied.",
    migrateWorkspaceMissing: "The target folder does not exist right now.",
    migrateUnavailable: "This deployment is missing what a move needs: {message}",
    migrateFailed: "Move failed: {message}",
    migratePartialArchive: "The new session was created, but archiving the original failed: {message}. Both sessions remain.",
    migrateAttachFailed: "The new session was created but could not be recorded in the target folder. It still appears there (its log lives in that folder) and will be accounted for on the next start.",
    migrateDone: "Moved to {title}.",
    migrateOpen: "Open the new session",
    collapseTools: "Collapse toolbar",
    expandTools: "Expand toolbar",
    collapseToolsCount: "Collapse toolbar ({count})",
    expandToolsCount: "Expand toolbar ({count})",
    noMatchesInTab: "No matching sessions in this tab",
    switchToMatches: "View {count} matches in {tab}",
    sectionRecent: "Recent",
    recentEmpty: "No recent sessions yet",
    pinSession: "Pin",
    unpinSession: "Unpin",
    pinnedBadge: "Pinned",
    bucketRecent: "Last 7 days",
    bucketMonth: "Last 30 days",
    bucketOlder: "Older",
    bucketHistory: "Earlier sessions",
    bucketCollapse: "Hide earlier sessions",
    assignProject: "Assign to project\u2026",
    assignProjectTitle: "Assign session to project",
    assignStandalone: "Standalone session (outside projects)",
    assignAuto: "Auto by folder (clear binding)",
    timeToday: "Today",
    timeWeek: "Last 7 days",
    timeOlder: "Earlier",
    filterAll: "All",
    filterOther: "Standalone",
    jumpToProject: "Open project {title}",
    newProjectSession: "New session in {title}",
    deleteWorkspaceTitle: "Remove folder",
    deleteWorkspaceConfirm: "Remove folder \u201C{title}\u201D from the pool?",
    deleteWorkspaceUpdatesProjects: "This folder will be removed from: {projects}",
    deleteWorkspaceDeletesProjects: "These projects only have this folder and will be deleted too: {projects}",
    deleteWorkspaceKeepsFiles: "Local folders and existing session logs on disk are not deleted.",
    pluginTools: "Plugin tools",
    collapsePluginTools: "Collapse plugin tools",
    manageProjects: "Project management",
    manageChats: "Chat management",
    manageRecent: "View & quick actions",
    manageGroupProjects: "Projects",
    manageGroupView: "List view",
    manageGroupChats: "Chats",
    manageGroupMode: "Mode",
    manageGroupRecent: "Recent view",
    manageGroupQuick: "Quick actions",
    collapseAllGroups: "Collapse all",
    expandAllGroups: "Expand all",
    onlyPinnedSessions: "Pinned only",
    resetFilters: "Reset filters",
    pinnedOnlyActive: "Showing pinned sessions only",
    heroGroupProjects: "Projects",
    heroGroupFolders: "Standalone folders",
    heroPureChat: "Pure chat",
    heroNewProject: "New project\u2026",
    heroSearchPlaceholder: "Search projects or folders",
    heroNoResults: "No matching projects or folders",
    heroFolderCount: "{count} folders",
    heroPreflightTip: "Inspect new session environment"
  }
};
var STYLES = `

/* No card chrome of its own any more: the preflight is a dialog now, and the
   Modal atom already supplies the surface and the padding. */
/* Scoped reset: every box this panel lays out counts its own padding and
   border inside its width.
   Without it, width: 100% resolves against the CONTENT box, so any element that
   also has padding comes out wider than its container. That one omission
   produced three separate visible bugs, all reported before it was found:
     - the search field bled past the sidebar's padding;
     - the project-name field overhung the folder list beneath it;
     - every session row was 12px too wide, pushing the timestamps off the
       right edge and giving the whole column a horizontal scrollbar.
   Fixing it per-element is what let it come back each time.
   (Never write a backtick in this block \u2014 it is itself a template literal.) */
.loom-sidebar,
.loom-sidebar * { box-sizing: border-box; }

.loom-preflight { display: flex; flex-direction: column; gap: 12px; }
.loom-pf-brief {
  padding: 9px 12px;
  border-radius: 0 9px 9px 0;
  border-left: 3px solid var(--loom-silk, var(--dsw-alias-state-business-primary));
  background: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-state-business-primary)) 7%, var(--dsw-alias-bg-base));
  color: var(--dsw-alias-label-secondary);
  font-size: 12px; line-height: 18px;
  overflow-wrap: anywhere;
}
.loom-pf-strip {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px;
  font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.loom-pf-tabs {
  display: flex; gap: 2px; padding: 2px;
  background: color-mix(in srgb, var(--dsw-alias-interactive-bg-hover) 65%, transparent);
  border-radius: var(--dsw-radius-md, 8px);
}
.loom-pf-tab {
  flex: 1 1 0;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  appearance: none; border: none; background: transparent;
  border-radius: calc(var(--dsw-radius-md, 8px) - 2px); padding: 6px 10px;
  font: inherit; font-size: 12px; line-height: 18px; font-weight: 500;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  transition:
    background-color 150ms cubic-bezier(0.22, 1, 0.36, 1),
    color 150ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-pf-tab:hover { color: var(--dsw-alias-label-primary); }
.loom-pf-tab:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.loom-pf-tab-active {
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}
.loom-pf-tab-badge {
  font-size: 12px; line-height: 16px;
  font-variant-numeric: tabular-nums;
  padding: 0;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
}
.loom-pf-tab-badge-warn {
  color: var(--dsw-alias-state-warn-primary);
  background: transparent;
  border: none;
  font-weight: 600;
}
.loom-pf-body {
  display: flex; flex-direction: column; gap: 8px;
  max-height: 360px; overflow-y: auto;
  padding-right: 2px;
}
.loom-pf-empty {
  padding: 20px 12px; text-align: center;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px; line-height: 18px;
  border: 0.5px dashed var(--dsw-alias-border-l3);
  border-radius: 10px;
}
.loom-preflight-overview {
  display: grid; grid-template-columns: max-content minmax(0, 1fr);
  column-gap: 14px; row-gap: 10px; margin: 0; padding: 12px 14px;
  background: color-mix(in srgb, var(--dsw-alias-interactive-bg-hover) 45%, var(--dsw-alias-bg-base));
  border: none; border-radius: 10px;
  font-size: 13.5px; line-height: 20px;
}
.loom-preflight-overview dt {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px; line-height: 20px;
}
.loom-preflight-overview dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.loom-chip {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 0; border: none; border-radius: 0;
  font-size: 12px; line-height: 18px; font-weight: 600;
  color: var(--dsw-alias-label-primary);
  background: transparent;
}
.loom-chip-start {
  font-size: 12px; line-height: 16px;
  padding: 0; border: none; border-radius: 0;
  color: var(--loom-silk, var(--dsw-alias-state-business-primary));
  background: transparent;
  font-weight: 500;
}
.loom-chip-ro {
  font-size: 12px; line-height: 16px;
  padding: 1px 7px; border-radius: 5px;
  color: var(--dsw-alias-state-warn-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 42%, transparent);
}
.loom-chip-rw {
  font-size: 12px; line-height: 16px;
  padding: 0; border: none; border-radius: 0;
  color: var(--dsw-alias-label-secondary);
  background: transparent;
}
.loom-preflight-callout {
  padding: 6px 10px;
  border-left: 2px solid var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px; line-height: 18px;
}
.loom-preflight-callout-warn {
  border-left-color: var(--dsw-alias-state-warn-primary);
  color: var(--dsw-alias-state-warn-primary);
}
.loom-preflight-list {
  margin: 0; padding: 0; list-style: none;
  display: flex; flex-direction: column; gap: 0;
}
.loom-preflight-item {
  padding: 10px 2px;
  background: transparent;
  border: none;
  border-radius: 0;
  display: flex; flex-direction: column; gap: 4px;
}
.loom-preflight-item + .loom-preflight-item {
  border-top: 0.5px solid var(--dsw-alias-border-l3);
}
.loom-preflight-row {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  font-size: 13.5px; line-height: 20px; overflow-wrap: anywhere;
}
.loom-preflight-row strong { font-weight: 600; min-width: 0; color: var(--dsw-alias-label-primary); }
.loom-preflight-counts {
  margin-inline-start: auto;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.loom-pf-kind {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px; line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
}
.loom-pf-desc {
  font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
}
.loom-pf-desc-source {
  margin-inline-start: 6px;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary);
}
.loom-pf-footer {
  display: flex; align-items: center; gap: 8px; min-width: 0;
}
.loom-preflight-source {
  flex: 1 1 auto; min-width: 0;
  color: var(--dsw-alias-label-tertiary); opacity: 0.82;
  font-size: 12px; line-height: 16px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.loom-preflight-rules {
  flex: none; display: inline-flex; flex-wrap: wrap; gap: 6px;
}
.loom-rule-chip {
  display: inline-flex; align-items: center;
  padding: 0; border-radius: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px; line-height: 16px;
  color: var(--dsw-alias-label-secondary);
  background: transparent;
}
.loom-preflight-actions {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end;
  gap: 8px; padding-top: 4px;
  border-top: 0.5px solid var(--dsw-alias-border-l3);
}
.loom-preflight-actions-lead { margin-inline-end: auto; }
.loom-row-main {
  flex: 1 1 auto; min-width: 0;
  display: flex; flex-direction: column; gap: 0;
}
.loom-row-title-line {
  display: flex; align-items: center; gap: 5px; min-width: 0;
  line-height: 19px;
}
.loom-row-meta {
  font-size: 12px; line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.loom-pin-tag {
  flex: none;
  font-size: 12px; line-height: 16px;
  padding: 0; border: none; border-radius: 0;
  color: var(--dsw-alias-label-tertiary);
  background: transparent;
}
.loom-group-glyph-project {
  color: var(--loom-silk, color-mix(in srgb, var(--dsw-alias-state-business-primary) 82%, var(--dsw-alias-label-secondary)));
}
.loom-bucket-toggle {
  display: flex; align-items: center; gap: 4px;
  margin-inline-start: calc(var(--dsh-sidebar-row-padding, 12px) + 12px);
  width: calc(100% - var(--dsh-sidebar-row-padding, 12px) - 12px);
  height: 26px; box-sizing: border-box;
  appearance: none; background: transparent;
  padding-inline: 11px calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px));
  border: none;
  border-inline: var(--dsh-sidebar-paint-inset, 3px) solid transparent;
  border-radius: var(--dsw-radius-md, 8px);
  background-clip: padding-box;
  font: inherit; font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
  opacity: 0.78;
  cursor: pointer; text-align: left; user-select: none;
}
.loom-bucket-toggle:hover {
  opacity: 1;
  background-color: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-secondary);
}
.loom-bucket-chevron {
  display: inline-flex; align-items: center; justify-content: center;
  transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-bucket-chevron-closed { transform: rotate(-90deg); }
.loom-history-list {
  display: flex; flex-direction: column;
}
.loom-history-list .loom-row {
  color: var(--dsw-alias-label-tertiary);
  font-size: 13.5px;
}
.loom-history-list .loom-row:hover {
  background-color: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.loom-history-list .loom-row-current {
  background-color: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-state-business-primary)) 10%, var(--dsw-alias-interactive-bg-hover));
  color: var(--dsw-alias-label-primary);
  font-weight: 500;
}
.loom-history-more {
  margin-inline-start: calc(var(--dsh-sidebar-row-padding, 12px) + 12px);
  width: calc(100% - var(--dsh-sidebar-row-padding, 12px) - 12px);
  height: 26px; box-sizing: border-box;
  padding-inline: 11px calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px));
  border: none;
  border-inline: var(--dsh-sidebar-paint-inset, 3px) solid transparent;
  border-radius: var(--dsw-radius-md, 8px);
  background: transparent; background-clip: padding-box;
  color: var(--dsw-alias-label-tertiary); opacity: 0.78;
  cursor: pointer; text-align: left;
  font: inherit; font-size: 12px; line-height: 18px;
}
.loom-history-more:hover {
  opacity: 1;
  color: var(--dsw-alias-label-primary);
  background-color: var(--dsw-alias-interactive-bg-hover);
}
.loom-assign-list {
  display: flex; flex-direction: column; gap: 6px;
}
.loom-assign-option {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  width: 100%; box-sizing: border-box;
  appearance: none;
  padding: 8px 12px; border-radius: 8px;
  background: var(--dsw-alias-bg-base);
  border: 0.5px solid var(--dsw-alias-border-l3);
  color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 13.5px; line-height: 20px;
  cursor: pointer; text-align: left;
}
.loom-assign-option:hover {
  background: var(--dsw-alias-interactive-bg-hover);
}
.loom-assign-option-active {
  border-color: var(--dsw-alias-border-l1);
  font-weight: 500;
}
.loom-muted { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 20px; }
.loom-warn { color: var(--dsw-alias-state-warn-primary); font-size: 12px; line-height: 20px; }

.loom-pre {
  white-space: pre-wrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px; line-height: 18px;
  background: var(--dsw-alias-bg-base);
  border: 0.5px solid var(--dsw-alias-border-l3);
  padding: 10px 12px; border-radius: 8px;
  max-height: 260px; overflow: auto;
}

/* \u2500\u2500 project editor \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
   A Modal card is 380px wide, which is sized for a short form. A folder picker
   needs a name AND a path per row, so this one is wider; doubling the class
   raises specificity above the atom's own .dialog rule whatever the order the
   two stylesheets load in. */
.loom-editor.loom-editor { width: min(560px, 100%); }

.loom-field { display: flex; flex-direction: column; gap: 6px; }
.loom-field + .loom-field { margin-top: 20px; }
.loom-field-label { font-size: 12px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
/* The Input atom owns the field's chrome \u2014 including the inline-flex wrapper
   whose inner field fills it via flex: 1. Setting display: block here broke
   that flex context, so the field stayed at its intrinsic width. Only the OUTER
   dimension belongs to us. (No backticks in this comment: the whole block is
   itself a template literal, and one would end it early.) */
.loom-input { width: 100%; }

/* Anything we give a width OR a border to must count that padding and border
   INSIDE the width. The Input atom's wrapper carries 8px of side padding and a
   hairline border but sets no box-sizing, so width: 100% made it 17px wider
   than its container. That single omission is why the search field bled past
   the sidebar's padding AND why the project-name field overhung the folder
   list beneath it \u2014 one cause, two symptoms.
   (No backticks anywhere in this block: it is itself a template literal.) */
.loom-input,
.loom-picker { box-sizing: border-box; }

/* Two lines per row: the name, then the path beneath it in tertiary.
   Fitting checkbox + name + path + a radio onto ONE line is what made this
   cramped, and it forced the path into a reversed-direction truncation that
   rendered as a torn-off fragment like "\u2026seek\\dsh-project". */
.loom-picker {
  display: flex; flex-direction: column;
  max-height: 320px; overflow-y: auto;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 12px;
}
.loom-pick {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 12px; cursor: pointer;
}
.loom-pick + .loom-pick { border-top: 0.5px solid var(--dsw-alias-border-l3); }
.loom-pick:hover { background: var(--dsw-alias-interactive-bg-hover); }
.loom-pick-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
/* The name and its role share one line. The NAME owns the truncation and the
   role never yields: putting the ellipsis on the flex container instead leaves
   the anonymous text box untruncated, so a long folder name simply overflows. */
.loom-pick-name {
  display: flex; align-items: baseline; gap: 6px;
  font-size: 13.5px; line-height: 20px;
}
.loom-pick-title {
  min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
/* The member's role, at the caption step. It is REPORTED, not edited: this
   dialog edits membership, and a role rewritten on save is how every readonly
   member was silently promoted. */
.loom-pick-role {
  flex: none;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px; line-height: 20px;
}
.loom-pick-role-btn {
  flex: none;
  appearance: none;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-secondary);
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: 6px;
  padding: 0 7px;
  font: inherit;
  font-size: 12px; line-height: 18px;
  cursor: pointer;
}
.loom-pick-role-btn:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.loom-pick-role-btn-ro {
  color: var(--dsw-alias-state-warn-primary);
  border-color: var(--dsw-alias-border-l2);
}
.loom-mode-options {
  display: flex; flex-wrap: wrap; gap: 14px;
  font-size: 13.5px; line-height: 20px;
}
.loom-mode-option {
  display: inline-flex; align-items: center; gap: 6px;
  cursor: pointer;
}
.loom-select {
  width: 100%;
  height: 34px;
  box-sizing: border-box;
  appearance: none;
  -webkit-appearance: none;
  padding: 0 30px 0 10px;
  border-radius: var(--dsw-radius-md, 8px);
  border: 0.5px solid var(--dsw-alias-border-l2);
  background-color: var(--dsw-alias-bg-base);
  background-image:
    linear-gradient(45deg, transparent 50%, var(--dsw-alias-label-tertiary) 50%),
    linear-gradient(135deg, var(--dsw-alias-label-tertiary) 50%, transparent 50%);
  background-position:
    calc(100% - 15px) 50%,
    calc(100% - 10px) 50%;
  background-size: 5px 5px, 5px 5px;
  background-repeat: no-repeat;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13.5px;
  line-height: 20px;
  cursor: pointer;
  transition:
    border-color 150ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-select:hover { border-color: var(--dsw-alias-border-l1); }
.loom-select:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -1px;
  border-color: var(--dsw-alias-state-business-primary);
}
.loom-seg-group {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px;
  padding: 2px;
  border-radius: var(--dsw-radius-md, 8px);
  background: color-mix(in srgb, var(--dsw-alias-interactive-bg-hover) 65%, transparent);
}
.loom-seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  padding: 6px 10px;
  border: none;
  border-radius: calc(var(--dsw-radius-md, 8px) - 2px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  font-weight: 400;
  text-align: center;
  cursor: pointer;
  transition:
    background-color 150ms cubic-bezier(0.22, 1, 0.36, 1),
    color 150ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-seg-btn:hover { color: var(--dsw-alias-label-primary); }
.loom-seg-btn:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.loom-seg-btn-active {
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-weight: 500;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}
.loom-preflight-note {
  margin-top: 4px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px; line-height: 18px;
}
.loom-pick-note-input {
  margin-top: 4px;
  width: 100%;
  box-sizing: border-box;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 6px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px; line-height: 18px;
  padding: 3px 8px;
}
.loom-pick-note-input:focus {
  outline: none;
  border-color: var(--dsw-alias-border-l1);
}
.loom-profile-line {
  display: flex; align-items: flex-start; flex-wrap: wrap; gap: 6px;
  padding: 6px 8px;
  border-radius: 7px;
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
  font-size: 12px; line-height: 18px;
  overflow-wrap: anywhere;
}
.loom-profile-kind {
  flex: none;
  padding: 0 6px; border-radius: 5px;
  background: var(--dsw-alias-bg-base);
  border: 0.5px solid var(--dsw-alias-border-l3);
  color: var(--dsw-alias-label-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px; line-height: 18px;
}
.loom-profile-source {
  flex: none;
  padding: 0 6px; border-radius: 5px;
  font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
  border: 0.5px solid var(--dsw-alias-border-l3);
}
.loom-profile-source-saved {
  color: var(--dsw-alias-label-primary);
  border-color: var(--dsw-alias-border-l2);
  font-weight: 500;
}
.loom-profile-summary {
  flex: 1 1 180px;
  min-width: 0;
  color: var(--dsw-alias-label-primary);
}
.loom-pick-path {
  font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
/* An unresolvable member is still listed and still removable \u2014 it must be
   visible to be managed at all. Muted, not disabled: unchecking it is a
   deliberate removal, not an error to prevent. These follow the base rules
   above so the intent does not depend on specificity to win. */
.loom-pick-missing .loom-pick-name { color: var(--dsw-alias-label-secondary); }
.loom-pick-missing .loom-pick-path { color: var(--dsw-alias-state-warn-primary); }
.loom-pick-default {
  flex: none; display: inline-flex; align-items: center; gap: 6px;
  padding: 5px 8px; border-radius: 6px; cursor: pointer; user-select: none;
  font-size: 12px; line-height: 20px; color: var(--dsw-alias-label-secondary);
}
.loom-pick-default:hover {
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
}

/* \u2500\u2500 sidebar browser: \u9879\u76EE / \u5DE5\u4F5C\u533A / \u804A\u5929 \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
   TWO rules govern this block. Both come from the shipped surfaces rather than
   from taste, because inventing either is what made it read as arbitrary.

   1. TYPE SCALE \u2014 exactly three sizes, one job each:
        12px/20px   section labels, counts, timestamps, "show more" (secondary)
        14px/20px   every row title \u2014 group and session alike      (primary)
        16px/24px   the main panel's heading
      The previous mix (11/12/12.5/13/14/15/16/17) had no relationship between
      size and role; that is precisely what "\u5B57\u53F7\u4E0D\u4E00\u81F4\uFF0C\u6CA1\u6709\u903B\u8F91" described.

   2. TREE \u2014 parent/child is DRAWN, not implied:
        \xB7 a 34px group row whose leading 16px slot carries the twisty;
        \xB7 the session list indented to the twisty's CENTRE and joined to it by a
          hairline guide, so sessions visibly hang off their group;
        \xB7 every step is 8px (8 \u2192 16 \u2192 24), so depth needs no guesswork.
      A flat list distinguished only by a larger left padding \u2014 what this
      replaced \u2014 showed no structure at all. */
/* \u2500\u2500 Scheme A + B2: top toolbar collapse (zero-reflow) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
@keyframes loom-nav-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}
[data-sidebar-scrollport]:not([data-loom-tools-collapsed="true"]) > nav {
  animation: loom-nav-fade 120ms cubic-bezier(0.22, 1, 0.36, 1);
}
[data-sidebar-scrollport][data-loom-tools-collapsed="true"] > nav {
  display: none !important;
}
div:has(> [data-sidebar-scrollport][data-loom-tools-collapsed="true"]),
div:has(> [data-sidebar-scrollport]:not(:has(> nav))) {
  margin-top: 0 !important;
}
[data-sidebar-scrollport][data-loom-tools-collapsed="true"],
[data-sidebar-scrollport]:not(:has(> nav)) {
  grid-template-rows: 0px max-content 0px max-content !important;
}
@media (prefers-reduced-motion: reduce) {
  [data-sidebar-scrollport] > nav,
  .loom-new-chat-cta,
  .loom-tile-btn,
  .loom-tools-toggle,
  .loom-gear-icon,
  .loom-tab-thumb,
  .loom-tab,
  .loom-search,
  .loom-pf-tab,
  .loom-seg-btn,
  .loom-bucket-chevron,
  .loom-group-chevron,
  .loom-row,
  .loom-row-silk,
  .loom-silk-pill,
  .loom-hero-project-chip,
  .loom-select {
    transition: none;
    animation: none;
  }
}

/* Row 1: soft-tinted primary CTA beside unified 36px square icon tile. */
.loom-new-chat-cta {
  flex: 1 1 auto;
  min-width: 0;
  height: 36px;
  padding: 0 12px;
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  box-sizing: border-box;
  border-radius: var(--dsw-radius-md);
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary) 26%, var(--dsw-alias-border-l3));
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 7%, var(--dsw-alias-button-elevated-fill, var(--dsw-alias-bg-base)));
  color: var(--dsw-alias-label-primary);
  font-size: 13.5px;
  line-height: 20px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
  transition:
    background-color 140ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 140ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 90ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-new-chat-cta:hover {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 11%, var(--dsw-alias-button-elevated-fill, var(--dsw-alias-bg-base)));
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 40%, var(--dsw-alias-border-l3));
}
.loom-new-chat-cta:active {
  transform: scale(0.985);
}
.loom-new-chat-cta:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.loom-new-chat-cta-icon {
  flex: none;
  display: inline-flex;
  color: var(--dsw-alias-state-business-primary);
}
.loom-new-chat-cta-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.loom-tile-btn {
  flex: none;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 34px;
  padding: 0;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-button-elevated-fill, var(--dsw-alias-bg-base));
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  transition:
    background-color 140ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 140ms cubic-bezier(0.22, 1, 0.36, 1),
    color 140ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 90ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-tile-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
  border-color: var(--dsw-alias-border-l4);
  color: var(--dsw-alias-label-primary);
}
.loom-tile-btn:active:not(:disabled) {
  transform: scale(0.94);
}
.loom-tile-btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.loom-tile-btn:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.loom-tile-btn[aria-expanded="true"],
.loom-tile-active {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, var(--dsw-alias-button-elevated-fill, var(--dsw-alias-bg-base)));
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 35%, var(--dsw-alias-border-l3));
  color: var(--dsw-alias-state-business-primary);
}
.loom-tools-toggle {
  height: 36px;
}
.loom-gear-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-manage-btn[aria-expanded="true"] .loom-gear-icon {
  transform: rotate(45deg);
}

.loom-sidebar {
  flex: none;
  max-height: 100cqh;
  min-height: 0;
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 0 0 8px;
  color: var(--dsw-alias-label-primary);
  font-size: 13.5px;
  line-height: 20px;
}
.loom-sidebar-top {
  flex: none;
  display: flex;
  flex-direction: column;
}
.loom-sidebar-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
  contain: layout style;
  padding-top: 6px;
  padding-bottom: 12px;
}

/* Row 2: global search bar aligned with Row 1 36px right rail. */
.loom-search-row {
  flex: none;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 36px;
  gap: 6px;
  align-items: center;
  margin: 0 calc(var(--dsh-sidebar-paint-inset, 3px) + 1px) 6px;
}
.loom-search-row-solo {
  grid-template-columns: minmax(0, 1fr);
}
.loom-search {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  height: 34px;
  margin: 0;
  padding: 0 6px 0 11px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md);
  background: color-mix(in srgb, var(--dsw-alias-interactive-bg-hover) 55%, transparent);
  color: var(--dsw-alias-label-secondary);
  transition:
    background-color 140ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 140ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-search:hover { border-color: var(--dsw-alias-border-l4); }
.loom-search:focus-within {
  background: var(--dsw-alias-bg-base);
  border-color: var(--dsw-alias-state-business-primary);
}
.loom-search-icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  color: var(--dsw-alias-label-tertiary);
}
.loom-search-input {
  flex: 1;
  width: 0;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  font-size: 13.5px;
  line-height: 20px;
  color: var(--dsw-alias-label-primary);
}
.loom-search-input::placeholder { color: var(--dsw-alias-label-tertiary); }
.loom-search-input::-webkit-search-cancel-button,
.loom-search-input::-webkit-search-decoration {
  -webkit-appearance: none;
  appearance: none;
}
.loom-search-clear {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  cursor: pointer;
  color: var(--dsw-alias-label-secondary);
}
.loom-search-clear:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}

/* Row 3: three-way segmented tabs with GPU-composited sliding thumb + Manage tile. */
.loom-tabs-row {
  flex: none;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 36px;
  gap: 6px;
  align-items: center;
  margin: 0 calc(var(--dsh-sidebar-paint-inset, 3px) + 1px) 0;
  padding-bottom: 8px;
  border-bottom: 0.5px solid color-mix(in srgb, var(--dsw-alias-border-l3) 75%, transparent);
}
.loom-tabs {
  position: relative;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;
  height: 34px;
  margin: 0;
  padding: 2px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md);
  background: color-mix(in srgb, var(--dsw-alias-interactive-bg-hover) 55%, transparent);
}
.loom-tab-thumb {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 2px;
  width: calc((100% - 4px) / 3);
  border-radius: calc(var(--dsw-radius-md) - 2px);
  background: var(--dsw-alias-bg-base);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
  pointer-events: none;
  transform: translateX(calc(var(--loom-tab-idx, 1) * 100%));
  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-tab {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  height: 100%;
  padding: 0 4px;
  border: none;
  border-radius: calc(var(--dsw-radius-md) - 2px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 16px;
  font-weight: 400;
  cursor: pointer;
  white-space: nowrap;
  transition: color 140ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-tab:hover { color: var(--dsw-alias-label-primary); }
.loom-tab:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.loom-tab-active {
  color: var(--dsw-alias-label-primary);
  font-weight: 500;
}
.loom-pinned-banner {
  padding: 4px var(--dsh-sidebar-row-padding, 12px) 2px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
}
.loom-switch-hint {
  display: inline-flex;
  align-items: center;
  margin: 4px 0 0;
  padding: 4px 8px;
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-state-business-primary);
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}
.loom-switch-hint:hover { background: var(--dsw-alias-interactive-bg-hover); }
.loom-advanced { height: 100%; overflow: auto; color: var(--dsw-alias-label-primary); }
.loom-advanced-inner {
  width: min(100%, 820px); margin: auto; padding: clamp(18px, 4vw, 44px); box-sizing: border-box;
  padding-top: calc(clamp(18px, 4vw, 44px) + var(--dsh-frame-top-clearance, 0px));
}
.loom-advanced-header, .loom-advanced-query, .loom-advanced-filters {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
}
.loom-advanced-header { margin-bottom: 24px; }
.loom-advanced-header h1 { margin: 0; font-size: 24px; font-weight: 650; }
.loom-advanced-query input, .loom-advanced-filters select, .loom-advanced-button {
  background: var(--dsw-alias-bg-base); color: inherit;
  border: 1px solid var(--dsw-alias-border-l3); border-radius: 8px; padding: 8px 12px; font: inherit;
}
.loom-advanced-query input { flex: 1; min-width: 0; padding: 11px 14px; }
.loom-advanced-button { cursor: pointer; }
.loom-advanced-button:disabled { opacity: .5; cursor: default; }
.loom-advanced-submit { color: var(--dsw-alias-state-business-primary); }
.loom-advanced-filters { flex-wrap: wrap; margin: 14px 0 24px; }
.loom-advanced-scopes { display: flex; flex-wrap: wrap; gap: 4px; }
.loom-advanced-scopes button, .loom-advanced-title, .loom-advanced-more, .loom-advanced-hit {
  background: transparent; border: 0; color: inherit; font: inherit; cursor: pointer;
}
.loom-advanced-scopes button { padding: 6px 9px; border-radius: 6px; }
.loom-advanced-scopes [aria-pressed="true"] {
  background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-state-business-primary);
}
.loom-advanced-results article { padding: 16px 0; border-top: 1px solid var(--dsw-alias-border-l3); }
.loom-advanced-title { padding: 0; font-weight: 650; text-align: start; overflow-wrap: anywhere; }
.loom-advanced-meta { color: var(--dsw-alias-label-secondary); font-size: 12px; margin-top: 4px; }
.loom-advanced-hit {
  display: grid; grid-template-columns: 2.5em minmax(0, 1fr); gap: 8px; font-size: 13.5px;
  width: 100%; text-align: start; border-radius: 8px; padding: 9px 10px; margin-top: 7px; line-height: 1.55;
}
.loom-advanced-hit:hover { background: var(--dsw-alias-interactive-bg-hover); }
.loom-advanced-hit span:first-child { color: var(--dsw-alias-label-secondary); }
.loom-advanced-hit span:last-child { white-space: pre-wrap; overflow-wrap: anywhere; }
.loom-advanced-more { padding: 6px 10px; font-size: 12px; color: var(--dsw-alias-state-business-primary); }
.loom-advanced mark {
  color: inherit; background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 25%, transparent);
  border-radius: 3px; padding: 0 1px;
}

/* \u2500\u2500 L2 group rows & L3 session rows (DSH 0.3 native geometry) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
   Every row uses the host's 32px height, --dsh-sidebar-paint-inset clip trick,
   and --dsh-sidebar-row-padding so hover fills align edge-to-edge with DSH's
   native SidebarRoot rows.
   NO BACKTICKS ANYWHERE IN THIS STYLESHEET TEMPLATE LITERAL. */
.loom-group { display: flex; flex-direction: column; margin-bottom: 2px; contain: layout style; }
.loom-group-open {
  margin-bottom: 10px;
  padding-bottom: 6px;
  border-bottom: 0.5px solid color-mix(in srgb, var(--dsw-alias-border-l3) 55%, transparent);
}
.loom-group-open:last-child {
  margin-bottom: 2px;
  padding-bottom: 0;
  border-bottom: none;
}
.loom-group-head {
  display: flex; align-items: center; gap: var(--dsh-sidebar-label-gap, 6px);
  height: 32px;
  padding-inline: calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px));
  border-inline: var(--dsh-sidebar-paint-inset, 3px) solid transparent;
  border-radius: var(--dsw-radius-md, 8px);
  background-clip: padding-box;
  cursor: pointer; user-select: none;
  color: var(--dsw-alias-label-primary);
}
.loom-group-head:hover { background-color: var(--dsw-alias-interactive-bg-hover); }
.loom-group-head:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.loom-group-name {
  flex: 1; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 13.5px; line-height: 20px; font-weight: 600;
}
.loom-claimed {
  flex: 0 1 auto; min-width: 0;
  display: inline-flex; align-items: center; gap: 4px;
  overflow: hidden;
}
.loom-claimed-pill {
  display: inline-flex; align-items: center; gap: 4px;
  max-width: 112px; height: 22px; padding: 0 7px;
  border-radius: 999px;
  border: 0.5px solid color-mix(in srgb, var(--loom-silk, var(--dsw-alias-border-l3)) 32%, transparent);
  background: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-interactive-bg-hover)) 9%, transparent);
  color: var(--dsw-alias-label-secondary);
  font: inherit; font-size: 12px; line-height: 16px;
  cursor: pointer; white-space: nowrap;
  transition:
    background-color 150ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 150ms cubic-bezier(0.22, 1, 0.36, 1),
    color 150ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-claimed-pill:hover {
  color: var(--dsw-alias-label-primary);
  background: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-interactive-bg-hover)) 18%, transparent);
  border-color: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-border-l3)) 55%, transparent);
}
.loom-claimed-pill:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -1px;
}
.loom-claimed-pill-label {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.loom-silk-dot {
  flex: none; width: 6px; height: 6px; border-radius: 999px;
  background: var(--loom-silk, var(--dsw-alias-label-tertiary));
}
.loom-group-highlight > .loom-group-head {
  background-color: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-state-business-primary)) 14%, transparent);
}
.loom-group-project .loom-group-name { font-weight: 600; }
.loom-group-workspace .loom-group-name { font-weight: 500; }
.loom-group-workspace .loom-group-glyph { color: var(--dsw-alias-label-tertiary); }
.loom-group-workspace > .loom-children::before { background: var(--dsw-alias-border-l3); }
.loom-standalone-badge {
  flex: none;
  font-size: 12px; line-height: 16px;
  padding: 1px 6px; border-radius: 999px;
  color: var(--dsw-alias-label-secondary);
  background: color-mix(in srgb, var(--dsw-alias-interactive-bg-hover) 85%, transparent);
  border: none;
  white-space: nowrap;
}
.loom-group-head:hover .loom-standalone-badge,
.loom-group-head:focus-within .loom-standalone-badge,
.loom-group-head.loom-menu-open .loom-standalone-badge { display: none; }
.loom-inactive-toggle {
  margin-top: 8px;
  margin-inline-start: 0;
  width: 100%;
  padding-inline: calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px));
}
.loom-organize-banner {
  margin: 2px var(--dsh-sidebar-paint-inset, 3px) 8px;
  padding: 9px 10px;
  border-radius: var(--dsw-radius-md, 8px);
  border: 0.5px solid var(--dsw-alias-border-l3);
  background: color-mix(in srgb, var(--dsw-alias-interactive-bg-hover) 50%, var(--dsw-alias-bg-base));
  display: flex; flex-direction: column; gap: 8px;
}
.loom-organize-banner-text {
  font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.loom-organize-banner-actions {
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
}
.loom-picker-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
}
.loom-picker-filter { width: 100%; margin-bottom: 2px; }
.loom-picker-empty {
  padding: 20px 14px;
  display: flex; flex-direction: column; align-items: center; gap: 8px;
  text-align: center;
}
.loom-picker-empty-title {
  font-size: 13.5px; line-height: 20px; font-weight: 500;
  color: var(--dsw-alias-label-primary);
}
.loom-pick-pending {
  flex: none;
  font-size: 12px; line-height: 16px;
  padding: 0 6px; border-radius: 5px;
  color: var(--dsw-alias-state-business-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, transparent);
}
.loom-pick-side {
  flex: none; display: inline-flex; align-items: center; gap: 4px;
}
.loom-pick-remove {
  color: var(--dsw-alias-label-tertiary);
}
.loom-pick-remove:hover {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-interactive-bg-hover);
}
.loom-reuse-wrap {
  display: flex; flex-direction: column; gap: 6px; margin-top: 6px;
}
.loom-reuse-toggle {
  display: inline-flex; align-items: center; gap: 4px; align-self: flex-start;
  appearance: none; border: none; background: transparent;
  padding: 2px 4px; border-radius: 6px; cursor: pointer;
  font: inherit; font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
}
.loom-reuse-toggle:hover {
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-interactive-bg-hover);
}
.loom-reuse-panel {
  display: flex; flex-direction: column; gap: 6px;
}
.loom-reuse-list {
  display: flex; flex-direction: column;
  max-height: 200px; overflow-y: auto;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 10px;
}
.loom-reuse-row {
  display: flex; flex-direction: column; align-items: stretch; gap: 1px;
  width: 100%; appearance: none; border: none; background: transparent;
  padding: 7px 11px; text-align: left; cursor: pointer;
  font: inherit; color: var(--dsw-alias-label-primary);
}
.loom-reuse-row + .loom-reuse-row { border-top: 0.5px solid var(--dsw-alias-border-l3); }
.loom-reuse-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.loom-reuse-empty { padding: 8px 10px; }
.loom-disclosure-toggle {
  display: inline-flex; align-items: center; gap: 5px;
  appearance: none; border: none; background: transparent;
  padding: 2px 0; cursor: pointer;
  font: inherit; font-size: 12px; line-height: 18px; font-weight: 500;
  color: var(--dsw-alias-label-secondary);
  text-align: left;
}
.loom-disclosure-toggle:hover { color: var(--dsw-alias-label-primary); }
.loom-adopt-row {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  background: color-mix(in srgb, var(--dsw-alias-interactive-bg-hover) 45%, var(--dsw-alias-bg-base));
  font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
}
.loom-organize-toolbar {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  margin-bottom: 8px;
  font-size: 12px; color: var(--dsw-alias-label-secondary);
}
.loom-organize-toolbar-btns { display: inline-flex; align-items: center; gap: 6px; }
.loom-organize-meta {
  font-size: 12px; line-height: 18px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary);
}
.loom-manage-list {
  display: flex; flex-direction: column;
  max-height: 380px; overflow-y: auto;
  border: none;
  border-radius: 0;
}
.loom-manage-row {
  padding: 10px 2px;
  display: flex; flex-direction: column; gap: 5px;
}
.loom-manage-row + .loom-manage-row { border-top: 0.5px solid var(--dsw-alias-border-l3); }
.loom-manage-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
}
.loom-manage-title-wrap {
  display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap;
}
.loom-manage-title {
  font-size: 13.5px; line-height: 20px; font-weight: 500;
  color: var(--dsw-alias-label-primary);
  overflow-wrap: anywhere;
}
.loom-manage-tags { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.loom-manage-meta-inline {
  font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
}
.loom-manage-tag {
  font-size: 12px; line-height: 16px;
  padding: 1px 6px; border-radius: 5px;
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-interactive-bg-hover);
  border: 0.5px solid var(--dsw-alias-border-l3);
}
.loom-manage-tag-warn {
  color: var(--dsw-alias-state-warn-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent);
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 42%, transparent);
}
.loom-manage-path {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
  overflow-wrap: anywhere;
}
.loom-manage-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
}
.loom-manage-claims {
  display: flex; align-items: center; gap: 5px; flex-wrap: wrap; min-width: 0;
}
.loom-manage-actions {
  display: inline-flex; align-items: center; gap: 6px; flex: none;
}
.loom-group-head.loom-menu-open .loom-claimed { display: none; }

/* Leading 16px icon slot on L2 group rows: shows type glyph at rest (layers
   for projects, folder for workspaces) and swaps to the collapse chevron on
   hover/focus/menu-open, matching DSH 0.3 native Rows.module.css. */
.loom-slot {
  flex: none; width: 16px; height: 16px;
  display: inline-flex; align-items: center; justify-content: center;
  color: var(--dsw-alias-label-tertiary);
}
.loom-group-glyph { display: inline-flex; align-items: center; justify-content: center; }
.loom-group-chevron {
  display: none; align-items: center; justify-content: center;
  transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-group-head:hover .loom-group-glyph,
.loom-group-head:focus-visible .loom-group-glyph,
.loom-group-head.loom-menu-open .loom-group-glyph { display: none; }
.loom-group-head:hover .loom-group-chevron,
.loom-group-head:focus-visible .loom-group-chevron,
.loom-group-head.loom-menu-open .loom-group-chevron { display: inline-flex; }
.loom-twisty-collapsed { transform: rotate(-90deg); }

/* Children container: subtle vertical tree stem aligned under group icon center. */
.loom-children {
  position: relative;
  display: flex;
  flex-direction: column;
  padding-top: 2px;
}
.loom-children::before {
  content: '';
  position: absolute;
  top: 2px;
  bottom: 6px;
  left: calc(var(--dsh-sidebar-row-padding, 12px) + 7.5px);
  width: 1px;
  background: color-mix(in srgb, var(--dsw-alias-border-l3) 90%, transparent);
  pointer-events: none;
}
.loom-group-project > .loom-children::before {
  background: color-mix(in srgb, var(--dsw-alias-border-l3) 90%, transparent);
}
.loom-children .loom-row {
  margin-inline-start: calc(var(--dsh-sidebar-row-padding, 12px) + 12px);
  width: calc(100% - var(--dsh-sidebar-row-padding, 12px) - 12px);
  --loom-indent: 0px;
  padding-inline-start: 11px;
}
.loom-children-flat { display: flex; flex-direction: column; }
.loom-children-flat .loom-row {
  --loom-indent: 0px;
  padding-inline-start: calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px) + 2px);
}

.loom-row {
  position: relative;
  display: flex; align-items: center; gap: 6px;
  width: 100%; min-height: 32px; box-sizing: border-box;
  contain: layout style;
  content-visibility: auto;
  contain-intrinsic-size: auto 32px;
  padding-block: 4px;
  padding-inline-start: calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px) + var(--loom-indent, 0px));
  padding-inline-end: calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px));
  border: none;
  border-inline: var(--dsh-sidebar-paint-inset, 3px) solid transparent;
  border-radius: var(--dsw-radius-md, 8px);
  background: transparent; background-clip: padding-box;
  color: color-mix(in srgb, var(--dsw-alias-label-primary) 86%, var(--dsw-alias-label-secondary));
  cursor: pointer; text-align: left; user-select: none;
  font-size: 13.5px; line-height: 20px;
  transition:
    opacity 150ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-row:hover {
  background-color: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.loom-row:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.loom-row-current {
  background-color: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-state-business-primary)) 10%, var(--dsw-alias-interactive-bg-hover));
  color: var(--dsw-alias-label-primary);
  font-weight: 500;
}
.loom-row-current:not(.loom-row-with-silk)::before {
  content: '';
  position: absolute;
  left: 3px;
  top: 6px;
  bottom: 6px;
  width: 2.5px;
  border-radius: 999px;
  background: var(--loom-silk, var(--dsw-alias-state-business-primary));
  pointer-events: none;
}
.loom-children .loom-row-current:not(.loom-row-with-silk)::before {
  left: -8.25px;
  top: 4px;
  bottom: 4px;
}
.loom-row-soft-dim { opacity: 0.56; }
.loom-row-silk {
  flex: none; width: 3px; height: 14px; border-radius: 999px;
  padding: 0; border: none; cursor: pointer;
  background: var(--loom-silk, color-mix(in srgb, var(--dsw-alias-label-tertiary) 45%, transparent));
  opacity: 0.78;
  transition:
    width 150ms cubic-bezier(0.22, 1, 0.36, 1),
    height 150ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 150ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-row:hover .loom-row-silk,
.loom-row-linked .loom-row-silk,
.loom-row-current.loom-row-with-silk .loom-row-silk {
  width: 3.5px; height: 18px; opacity: 1;
}
.loom-origin-pill {
  display: inline-flex; align-items: center; gap: 4px;
  max-width: 112px; height: 22px; padding: 0 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-label-tertiary)) 12%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--loom-silk, var(--dsw-alias-border-l3)) 30%, transparent);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px; line-height: 16px;
  white-space: nowrap;
}
.loom-origin-pill-label {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.loom-silk-filters {
  display: flex; align-items: center; gap: 5px;
  padding: 2px var(--dsh-sidebar-row-padding, 12px) 6px;
  overflow-x: auto; scrollbar-width: none;
}
.loom-silk-filters::-webkit-scrollbar { display: none; }
.loom-silk-pill {
  flex: none; display: inline-flex; align-items: center; gap: 5px;
  height: 24px; padding: 0 9px; border-radius: 999px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit; font-size: 12px; line-height: 16px;
  cursor: pointer; white-space: nowrap;
  transition:
    background-color 150ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 150ms cubic-bezier(0.22, 1, 0.36, 1),
    color 150ms cubic-bezier(0.22, 1, 0.36, 1);
}
.loom-silk-pill:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.loom-silk-pill:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -1px;
}
.loom-silk-pill-active {
  color: var(--dsw-alias-label-primary); font-weight: 500;
  background: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-state-business-primary)) 14%, transparent);
  border-color: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-state-business-primary)) 45%, transparent);
}
.loom-silk-pill-echo {
  color: var(--dsw-alias-label-primary);
  background: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-state-business-primary)) 12%, transparent);
  border-color: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-state-business-primary)) 40%, transparent);
}
.loom-weft-divider {
  display: flex; align-items: center; gap: 8px;
  padding: 8px var(--dsh-sidebar-row-padding, 12px) 3px;
  font-size: 12px; line-height: 16px; font-weight: 500;
  color: var(--dsw-alias-label-tertiary);
  user-select: none;
}
.loom-weft-divider:first-child { padding-top: 2px; }
.loom-weft-divider::after {
  content: ''; flex: 1; height: 0.5px;
  background: color-mix(in srgb, var(--dsw-alias-border-l3) 65%, transparent);
}
.loom-chat-empty {
  display: flex; flex-direction: column; gap: 6px;
  padding: 18px var(--dsh-sidebar-row-padding, 12px);
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px; line-height: 18px;
}
.loom-chat-empty-path {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-tertiary); opacity: 0.78;
  overflow-wrap: anywhere;
}
.loom-running-dot {
  flex: none; width: 10px; height: 16px;
  display: inline-flex; align-items: center; justify-content: center;
}
.loom-title {
  flex: 1; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.loom-time {
  flex: none; font-size: 12px; line-height: 20px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary);
}

/* Actions take the timestamp slot on hover/focus so the row never reflows. */
.loom-actions { display: none; align-items: center; gap: 6px; flex: none; }
.loom-row:hover .loom-actions,
.loom-row:focus-within .loom-actions,
.loom-group-head:hover .loom-actions,
.loom-group-head:focus-within .loom-actions { display: inline-flex; }
.loom-row:hover .loom-time,
.loom-group-head:hover .loom-time { display: none; }

/* An open portaled menu must pin its own anchor so the dropdown does not
   collapse or teleport when the pointer leaves the row. */
.loom-row.loom-menu-open .loom-actions,
.loom-group-head.loom-menu-open .loom-actions { display: inline-flex; }
.loom-row.loom-menu-open .loom-time,
.loom-group-head.loom-menu-open .loom-time { display: none; }
.loom-row.loom-menu-open,
.loom-group-head.loom-menu-open {
  background-color: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.loom-icon-btn {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 20px; height: 20px; padding: 0; border: none; border-radius: 5px;
  background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer;
}
.loom-icon-btn:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
.loom-icon-btn:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -1px;
}

.loom-more {
  margin-inline-start: calc(var(--dsh-sidebar-row-padding, 12px) + 12px);
  width: calc(100% - var(--dsh-sidebar-row-padding, 12px) - 12px);
  height: 26px; box-sizing: border-box;
  padding-inline: 11px calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px));
  border: none;
  border-inline: var(--dsh-sidebar-paint-inset, 3px) solid transparent;
  border-radius: var(--dsw-radius-md, 8px);
  background: transparent; background-clip: padding-box;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer; text-align: left;
  font-size: 12px; line-height: 20px;
}
.loom-more:hover {
  color: var(--dsw-alias-label-primary);
  background-color: var(--dsw-alias-interactive-bg-hover);
}
.loom-empty-section {
  padding: 6px var(--dsh-sidebar-row-padding, 12px) 6px calc(var(--dsh-sidebar-row-padding, 12px) + 22px);
  color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px;
}
.loom-warn-note {
  padding: 4px calc(var(--dsh-sidebar-row-padding, 12px));
  color: var(--dsw-alias-state-warn-primary); font-size: 12px; line-height: 18px;
}

/* The migration dialog: a target picker plus the plan it will execute. The plan
   is a LIST because each line is a separate promise about what will and will
   not happen \u2014 collapsing them into one paragraph is how a user ends up
   surprised that "move" actually copied and archived. */
.loom-migrate { display: flex; flex-direction: column; gap: 16px; }
.loom-migrate .loom-input { width: 100%; }
.loom-plan { display: flex; flex-direction: column; gap: 6px; }
.loom-plan-list {
  margin: 0; padding-left: 18px;
  display: flex; flex-direction: column; gap: 4px;
  color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px;
}
/* The folder browser's rows. Reset of the host Button look, because these are
   list items that happen to be buttons, not actions. */
.loom-crumb, .loom-folder-row {
  display: block; width: 100%; text-align: left;
  padding: 4px 6px; border: 0; border-radius: 4px;
  background: transparent; color: inherit;
  font: inherit; cursor: pointer;
}
.loom-crumb { display: inline-block; width: auto; padding: 2px 4px; }
.loom-crumb + .loom-crumb::before { content: '\u203A'; margin-right: 4px; opacity: 0.6; }
.loom-crumb:hover, .loom-folder-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
/* Long paths must not widen the dialog past the viewport. */
.loom-plan-list .loom-folder-row, .loom-crumb { overflow-wrap: anywhere; }
.loom-chat-empty-link {
  align-self: flex-start;
  appearance: none; border: none; background: transparent; padding: 2px 0;
  color: var(--dsw-alias-state-business-primary);
  font: inherit; font-size: 12px; line-height: 18px; cursor: pointer;
}
.loom-chat-empty-link:hover { text-decoration: underline; }
.loom-storage-box {
  display: flex; flex-direction: column; gap: 12px;
}
.loom-storage-row {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
}
.loom-storage-path {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
}
.loom-check-list {
  display: flex; flex-direction: column; gap: 6px;
}
.loom-check-row {
  display: flex; align-items: flex-start; gap: 8px;
  font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
}
.loom-graduate-select-row {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
}
.loom-graduate-select-row select { flex: 1 1 200px; min-width: 0; }
.loom-graduate-files {
  display: flex; flex-direction: column;
  max-height: 220px; overflow-y: auto;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 10px;
}
.loom-graduate-file {
  display: flex; align-items: center; gap: 8px;
  padding: 6px 10px;
  font-size: 12px; line-height: 18px;
  cursor: pointer;
}
.loom-graduate-file + .loom-graduate-file { border-top: 0.5px solid var(--dsw-alias-border-l3); }
.loom-graduate-file-name {
  flex: 1 1 auto; min-width: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.loom-graduate-file-size {
  flex: none;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary);
}
.loom-temp-summary {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
  padding: 10px 12px;
  border-radius: 10px;
  border: none;
  background: color-mix(in srgb, var(--dsw-alias-interactive-bg-hover) 55%, var(--dsw-alias-bg-base));
}
.loom-safety-note {
  padding: 0 2px;
  border-radius: 0;
  border: none;
  background: transparent;
  font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
}
.loom-hero-picker-menu {
  min-width: 240px;
}
.loom-hero-menu-proj-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.loom-hero-menu-label {
  display: inline-flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  width: 100%;
}
.loom-hero-menu-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.loom-hero-menu-meta {
  flex: none;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary);
  white-space: nowrap;
}
.loom-hero-project-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 260px;
  min-height: 28px;
  padding: 0 9px;
  border: 0.5px solid color-mix(in srgb, var(--loom-silk, var(--dsw-alias-state-business-primary)) 24%, var(--dsw-alias-border-l3));
  border-radius: var(--dsw-radius-sm, 6px);
  background: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-state-business-primary)) 6%, transparent);
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}
.loom-hero-project-chip:hover {
  background: color-mix(in srgb, var(--loom-silk, var(--dsw-alias-state-business-primary)) 12%, transparent);
  color: var(--dsw-alias-label-primary);
}
.loom-hero-project-chip:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--dsw-alias-state-business-primary) 42%, transparent);
  outline-offset: 2px;
}
.loom-hero-project-chip-icon {
  display: inline-flex;
  align-items: center;
  flex: none;
  color: var(--loom-silk, var(--dsw-alias-state-business-primary));
}
.loom-hero-project-chip-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.loom-hero-project-chip-count {
  flex: none;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary);
  white-space: nowrap;
}`;
function installStyles() {
  const id = "loom-styles";
  if (typeof document === "undefined") return () => {
  };
  if (document.getElementById(id) !== null) return () => {
  };
  const element = document.createElement("style");
  element.id = id;
  element.textContent = STYLES;
  document.head.appendChild(element);
  return () => {
    element.remove();
  };
}
function interpolate(template, values) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) => values[key] === void 0 ? match : String(values[key]));
}
function createBridge(ctx) {
  const call = async (endpoint, payload, ...options) => {
    const result = await ctx.connection.rpc.call(BRIDGE_CHANNEL, bridgeEndpoint(endpoint), payload ?? {}, ...options);
    if (result === void 0 || result === null) {
      throw new Error(`dsh-loom: empty response from ${endpoint}`);
    }
    if (result.ok === false) {
      const error = new Error(result.error?.message ?? `dsh-loom: ${endpoint} failed`);
      if (result.error?.code !== void 0) error.code = result.error.code;
      if (result.error?.details !== void 0) error.details = result.error.details;
      throw error;
    }
    return result.value;
  };
  return {
    getManifest: () => call("getManifest"),
    putManifest: (manifest, expectedRevision) => call(
      "putManifest",
      expectedRevision ? { manifest, expectedRevision } : { manifest }
    ),
    getBindings: () => call("getBindings"),
    putBinding: (sessionId, projectId) => call("putBinding", { sessionId, projectId }),
    putBindings: (entries) => call("putBindings", { entries }),
    preflight: (projectId, activeWorkspaceId, refresh) => call("preflight", { projectId, activeWorkspaceId, refresh }),
    planMigration: (sessionId, targetWorkspaceId) => call("planMigration", { sessionId, targetWorkspaceId }),
    migrateSession: (sessionId, targetWorkspaceId) => call("migrateSession", { sessionId, targetWorkspaceId }),
    searchSessions: (request, signal) => call("searchSessions", request, signal),
    createChatSandbox: (payload) => call("createChatSandbox", payload ?? {}),
    listChatSandboxes: (payload) => call("listChatSandboxes", payload ?? {}),
    planChatStorageMigration: (payload) => call("planChatStorageMigration", payload ?? {}),
    migrateChatStorage: (payload) => call("migrateChatStorage", payload ?? {}),
    planChatGraduation: (payload) => call("planChatGraduation", payload ?? {}),
    graduateChatToProject: (payload) => call("graduateChatToProject", payload ?? {}),
    cleanupChatSandboxes: (payload) => call("cleanupChatSandboxes", payload ?? {}),
    report: (event) => call("report", event)
  };
}
var REPORT_BATCH_DELAY_MS = 1500;
var reportQueues = /* @__PURE__ */ new WeakMap();
function flushReports(bridge) {
  const state = reportQueues.get(bridge);
  if (!state || state.events.length === 0) return;
  const events = state.events.splice(0, state.events.length);
  if (state.timer !== null) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  try {
    void bridge.report({ event: "batch", events }).catch(() => {
    });
  } catch {
  }
}
function report(bridge, event) {
  if (!bridge || typeof bridge.report !== "function") return;
  if (event && event.ok === false) {
    try {
      void bridge.report(event).catch(() => {
      });
    } catch {
    }
    return;
  }
  let state = reportQueues.get(bridge);
  if (state === void 0) {
    state = { events: [], timer: null };
    reportQueues.set(bridge, state);
  }
  state.events.push(event);
  if (typeof setTimeout !== "function") {
    flushReports(bridge);
    return;
  }
  if (state.timer === null) {
    state.timer = setTimeout(() => flushReports(bridge), REPORT_BATCH_DELAY_MS);
    if (typeof state.timer?.unref === "function") state.timer.unref();
  }
}
function contribute(ctx, bridge, slot, options, component) {
  return () => {
    try {
      const dispose = ctx.slots.register(options, component);
      report(bridge, { event: "register", slot, ok: true });
      return dispose;
    } catch (error) {
      report(bridge, {
        event: "register",
        slot,
        ok: false,
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? String(error.stack ?? "").slice(0, 1200) : ""
      });
      throw error;
    }
  };
}
function roleLabel(t, role) {
  return role === "readonly" ? t("readonly") : t("writable");
}
function localTranslate(ctx) {
  return (key, values) => {
    let active = "en";
    try {
      active = ctx.locale.getLocale().active;
    } catch {
    }
    const table = dictionaries[active] ?? dictionaries.en;
    const template = table?.[key] ?? dictionaries.en?.[key] ?? key;
    return values === void 0 ? template : interpolate(template, values);
  };
}
function preflightFolderStatus(folder, t) {
  return t({
    unresolved: "folderUnresolved",
    missing: "folderMissing",
    unreadable: "folderUnreadable"
  }[folder.status] ?? "folderUnreadable");
}
function preflightOverview(plan, t) {
  const active = plan.folders.find((folder) => folder.workspaceId === plan.activeWorkspaceId);
  const activeName = active?.name ?? t("unknownFolder");
  const start = active === void 0 ? t("noStartFolder") : active.status === "ready" ? activeName : `${activeName} \xB7 ${preflightFolderStatus(active, t)}`;
  const writeMode = plan.writeBoundary.writable;
  let writeScope = t("writeUnknown");
  if (writeMode === "all-members") writeScope = t("writeAll");
  if (writeMode === "none") writeScope = t("writeNone");
  const writableIds = plan.writeBoundary.writableWorkspaceIds ?? [];
  const writableFolders = plan.folders.filter((folder) => folder.status === "ready" && writableIds.includes(folder.workspaceId));
  if (writableFolders.length === 1) {
    writeScope = interpolate(t("writeOneFolder"), { name: writableFolders[0].name ?? t("unknownFolder") });
  } else if (writableFolders.length > 1) {
    writeScope = interpolate(t("writeSelectedFolders"), {
      names: writableFolders.map((folder) => folder.name ?? t("unknownFolder")).join(" \xB7 ")
    });
  }
  const discoveredOnly = plan.skills.length > 0 && (!plan.skillCatalogConfirmed || plan.skills.some((skill) => skill.unavailable));
  const metrics = [
    interpolate(t(discoveredOnly ? "discoveredSkillCount" : "projectSkillCount"), { count: plan.skills.length }),
    interpolate(t("ruleFileCount"), { count: plan.instructions.length })
  ];
  if (plan.collisions.length > 0) {
    metrics.push(interpolate(t("skillConflictCount"), { count: plan.collisions.length }));
  }
  return { start, writeScope, metrics };
}
function preflightFolderAccess(folder, plan, t) {
  if (folder.status !== "ready") return preflightFolderStatus(folder, t);
  const mode = plan.writeBoundary.writable;
  if (mode === "unknown") return t("writeUnknown");
  if (mode === "all-members" || plan.writeBoundary.writableWorkspaceIds?.includes(folder.workspaceId)) {
    return t("writable");
  }
  if (folder.role === "readonly" && mode !== "none") {
    return t("projectReadonly");
  }
  return t("readonly");
}
function preflightSkillSource(source, foldersById, t) {
  return foldersById.get(source.workspaceId)?.name ?? t("otherSkillSource");
}
function relativePathInFolder(fullPath, folderPath) {
  if (typeof fullPath !== "string" || fullPath.length === 0) return "";
  if (typeof folderPath !== "string" || folderPath.length === 0) return fullPath;
  const normFull = fullPath.replace(/\\/g, "/");
  const normFolder = folderPath.replace(/\\/g, "/").replace(/\/+$/, "");
  if (normFull.toLowerCase().startsWith(`${normFolder.toLowerCase()}/`)) {
    return normFull.slice(normFolder.length + 1);
  }
  return fullPath;
}
function PreflightPanel({ plan, projectNote, accentColor, instructionMode, t, onRefresh, onEdit, busy, failure }) {
  const [copied, setCopied] = React.useState(false);
  const [tab, setTab] = React.useState("folders");
  const panelStyle = accentColor ? { "--loom-silk": accentColor } : void 0;
  const copy = React.useCallback(async () => {
    try {
      await navigator.clipboard.writeText(renderPlanText(plan, t));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
    }
  }, [plan, t]);
  if (plan === void 0) {
    return h(
      "div",
      { className: "loom-preflight", style: panelStyle, "aria-busy": busy },
      failure ? h("div", { className: "loom-warn", role: "alert" }, t(failure)) : h("div", { className: "loom-muted", role: "status" }, t("checkingEnvironment")),
      failure && h(
        "div",
        { className: "loom-preflight-actions" },
        h(Button, { variant: "outline", size: "sm", onClick: onRefresh }, t("refresh"))
      )
    );
  }
  const { start, writeScope } = preflightOverview(plan, t);
  const foldersById = new Map(plan.folders.map((folder) => [folder.workspaceId, folder]));
  const collisionsByName = new Map(plan.collisions.map((collision) => [collision.name, collision]));
  const problemCount = plan.folders.filter((folder) => folder.status !== "ready").length;
  const activeFolder = foldersById.get(plan.activeWorkspaceId);
  const readonlyStart = activeFolder?.role === "readonly" && plan.writeBoundary?.mode !== "read-only";
  const writableCount = plan.folders.filter((folder) => folder.status === "ready" && (plan.writeBoundary?.writable === "all-members" || plan.writeBoundary?.writableWorkspaceIds?.includes(folder.workspaceId))).length;
  const readonlyCount = Math.max(0, plan.folders.filter((folder) => folder.status === "ready").length - writableCount);
  const orderedFolders = [...plan.folders].sort((a, b) => {
    const rank = (folder) => {
      if (folder.workspaceId === plan.activeWorkspaceId) return 0;
      if (folder.status !== "ready") return 3;
      return folder.role === "readonly" ? 2 : 1;
    };
    return rank(a) - rank(b);
  });
  const tabs = [
    {
      id: "folders",
      label: t("preflightTabFolders"),
      badge: String(plan.folders.length),
      warn: problemCount > 0
    },
    {
      id: "skills",
      label: t("preflightTabSkills"),
      badge: plan.collisions.length > 0 ? interpolate(t("preflightConflictBadge"), { count: plan.collisions.length }) : String(plan.skills.length),
      warn: plan.collisions.length > 0
    },
    {
      id: "rules",
      label: t("preflightTabRules"),
      badge: String(plan.instructions.length),
      warn: readonlyStart
    }
  ];
  return h(
    "div",
    { className: "loom-preflight", style: panelStyle, "aria-busy": busy },
    projectNote && h("div", { className: "loom-pf-brief" }, projectNote),
    h(
      "div",
      { className: "loom-pf-strip" },
      h("span", null, `${t("startFolder")}:`),
      h("span", { className: "loom-chip" }, start),
      h("span", null, interpolate(t("preflightWriteCounts"), { writable: writableCount, readonly: readonlyCount }))
    ),
    readonlyStart && h("div", { className: "loom-preflight-callout loom-preflight-callout-warn" }, t("readonlyStartWarning")),
    problemCount > 0 && h(
      "div",
      { className: "loom-warn" },
      interpolate(t("folderProblems"), { count: problemCount })
    ),
    h(
      "div",
      { className: "loom-pf-tabs", role: "tablist" },
      tabs.map((item) => h(
        "button",
        {
          key: item.id,
          type: "button",
          role: "tab",
          "aria-selected": tab === item.id,
          className: tab === item.id ? "loom-pf-tab loom-pf-tab-active" : "loom-pf-tab",
          onClick: () => setTab(item.id)
        },
        item.label,
        h("span", {
          className: item.warn ? "loom-pf-tab-badge loom-pf-tab-badge-warn" : "loom-pf-tab-badge"
        }, item.badge)
      ))
    ),
    tab === "folders" && h(
      "div",
      { className: "loom-pf-body", role: "tabpanel" },
      h("ul", { className: "loom-preflight-list" }, orderedFolders.map((folder) => {
        const files = plan.instructions.filter((file) => file.workspaceId === folder.workspaceId);
        const isActive = folder.workspaceId === plan.activeWorkspaceId;
        const accessLabel = preflightFolderAccess(folder, plan, t);
        const isReadonlyAccess = folder.role === "readonly" || plan.writeBoundary?.writable === "none";
        return h(
          "li",
          { key: folder.workspaceId, className: "loom-preflight-item" },
          h(
            "div",
            { className: "loom-preflight-row" },
            h("strong", null, folder.name ?? t("unknownFolder")),
            isActive && h("span", { className: "loom-chip-start" }, t("startFolderBadge")),
            folder.status === "ready" ? h("span", { className: isReadonlyAccess ? "loom-chip-ro" : "loom-chip-rw" }, accessLabel) : h("span", { className: "loom-warn" }, accessLabel),
            folder.profile?.kind && h("span", { className: "loom-pf-kind" }, folder.profile.kind),
            folder.status !== "unresolved" && folder.status !== "missing" && h("span", {
              className: "loom-preflight-counts loom-muted"
            }, `${interpolate(t("folderSkillCount"), { count: folder.skillCount })} \xB7 ${interpolate(t("folderRuleCount"), { count: folder.instructionCount })}`)
          ),
          folder.profile?.summary && h(
            "div",
            { className: "loom-pf-desc" },
            folder.profile.summary,
            h(
              "span",
              { className: "loom-pf-desc-source" },
              `\xB7 ${t(folder.profile.source === "saved" ? "profileSaved" : "profileAuto")}`
            )
          ),
          (folder.path || files.length > 0) && h(
            "div",
            { className: "loom-pf-footer" },
            folder.path && h("div", { className: "loom-preflight-source", title: folder.path }, folder.path),
            files.length > 0 && h(
              "div",
              { className: "loom-preflight-rules" },
              files.map((file) => h(
                "span",
                { key: file.path, className: "loom-rule-chip", title: file.path },
                file.path.split(/[\\/]/).pop()
              ))
            )
          )
        );
      }))
    ),
    tab === "skills" && h(
      "div",
      { className: "loom-pf-body", role: "tabpanel" },
      !plan.skillCatalogConfirmed && plan.skills.length > 0 && h("div", { className: "loom-muted" }, t("skillCatalogUnconfirmed")),
      plan.skills.length === 0 ? h("div", { className: "loom-pf-empty" }, t("preflightNoSkills")) : h("ul", { className: "loom-preflight-list" }, plan.skills.map((skill) => {
        const collision = collisionsByName.get(skill.name);
        const sourceFolder = foldersById.get(skill.workspaceId);
        const source = preflightSkillSource(skill, foldersById, t);
        const sourceLabel = skill.unavailable ? t("skillUnavailable") : plan.skillCatalogConfirmed && collision ? `${t("winner")} ${source}` : source;
        const relPath = relativePathInFolder(skill.path, sourceFolder?.path);
        return h(
          "li",
          { key: skill.name, className: "loom-preflight-item" },
          h(
            "div",
            { className: "loom-preflight-row" },
            h("strong", null, skill.name),
            h("span", { className: skill.unavailable ? "loom-chip-ro" : "loom-chip-start" }, sourceLabel)
          ),
          skill.path && h("div", { className: "loom-preflight-source", title: skill.path }, relPath),
          collision?.shadowed.map((alternative) => {
            const altFolder = foldersById.get(alternative.workspaceId);
            const altRel = relativePathInFolder(alternative.path, altFolder?.path);
            return h(
              "div",
              {
                key: `${alternative.workspaceId}:${alternative.path}`,
                className: "loom-preflight-callout loom-preflight-callout-warn",
                title: alternative.path
              },
              `${t(plan.skillCatalogConfirmed && !skill.unavailable ? "shadowed" : "skillCandidate")} \xB7 ${preflightSkillSource(alternative, foldersById, t)} \xB7 ${altRel}`
            );
          })
        );
      }))
    ),
    tab === "rules" && h(
      "div",
      { className: "loom-pf-body", role: "tabpanel" },
      h(
        "dl",
        { className: "loom-preflight-overview" },
        h("dt", null, t("startFolder")),
        h("dd", null, start),
        h("dt", null, t("writeScope")),
        h("dd", null, writeScope),
        h("dt", null, t("instructionModeLabel")),
        h("dd", null, t(instructionMode === "inline" ? "instructionModeInline" : "instructionModeIndex"))
      ),
      plan.writeBoundary?.windowsProcessNote && h("div", { className: "loom-preflight-callout" }, t("writeWindowsProcessNote")),
      h("div", { className: "loom-muted" }, t("projectRuleScope")),
      plan.instructions.length === 0 ? h("div", { className: "loom-pf-empty" }, t("preflightNoRules")) : h("ul", { className: "loom-preflight-list" }, plan.instructions.map((file) => {
        const owner = foldersById.get(file.workspaceId);
        const rel = relativePathInFolder(file.path, owner?.path);
        return h(
          "li",
          { key: file.path, className: "loom-preflight-item" },
          h(
            "div",
            { className: "loom-preflight-row" },
            h("strong", null, file.path.split(/[\\/]/).pop()),
            h("span", { className: "loom-chip-rw" }, owner?.name ?? t("unknownFolder"))
          ),
          h("div", { className: "loom-preflight-source", title: file.path }, rel)
        );
      }))
    ),
    h(
      "div",
      { className: "loom-preflight-actions" },
      onEdit && h(
        "div",
        { className: "loom-preflight-actions-lead" },
        h(Button, { variant: "outline", size: "sm", onClick: onEdit }, t("preflightEditProject"))
      ),
      h(Button, { variant: "ghost", size: "sm", onClick: copy }, copied ? t("copied") : t("copyPlan")),
      h(
        Button,
        { variant: "outline", size: "sm", onClick: onRefresh, disabled: busy },
        busy ? t("checkingEnvironment") : t("refresh")
      )
    )
  );
}
function renderPlanText(plan, t) {
  const { start, writeScope, metrics } = preflightOverview(plan, t);
  const folders = new Map(plan.folders.map((folder) => [folder.workspaceId, folder]));
  const lines = [
    `${plan.projectTitle} \xB7 ${interpolate(t("memberCount"), { count: plan.memberCount })}`,
    `${t("startFolder")} \xB7 ${start}`,
    `${t("writeScope")} \xB7 ${writeScope}`,
    metrics.join(" \xB7 ")
  ];
  if (!plan.skillCatalogConfirmed && plan.skills.length > 0) lines.push(t("skillCatalogUnconfirmed"));
  for (const skill of plan.skills) {
    const source = skill.unavailable ? t("skillUnavailable") : preflightSkillSource(skill, folders, t);
    lines.push(`  ${skill.name} \xB7 ${source}${skill.path ? ` \xB7 ${skill.path}` : ""}`);
    const collision = plan.collisions.find((entry) => entry.name === skill.name);
    for (const alternative of collision?.shadowed ?? []) {
      const label = t(plan.skillCatalogConfirmed && !skill.unavailable ? "shadowed" : "skillCandidate");
      lines.push(`    ${label} ${preflightSkillSource(alternative, folders, t)} \xB7 ${alternative.path}`);
    }
  }
  if (plan.instructions.length > 0) lines.push("", t("projectRuleScope"));
  for (const folder of plan.folders) {
    lines.push("", `${folder.name ?? t("unknownFolder")} \xB7 ${preflightFolderAccess(folder, plan, t)} \xB7 ${folder.path ?? folder.workspaceId}`);
    for (const file of plan.instructions.filter((entry) => entry.workspaceId === folder.workspaceId)) {
      lines.push(`  ${file.path}`);
    }
  }
  return lines.join("\n");
}
function folderBaseName(folderPath) {
  if (typeof folderPath !== "string") return "";
  const trimmed = folderPath.trim().replace(/[\\/]+$/, "");
  if (trimmed.length === 0) return "";
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed;
}
function collectWorkspaceSessionIds(workspace, sessionState, archivedSet) {
  const seen = /* @__PURE__ */ new Set();
  const add = (id) => {
    if (typeof id !== "string" || id.length === 0) return;
    if (archivedSet && archivedSet.has(id)) return;
    seen.add(id);
  };
  for (const id of workspace?.sessionIds || []) add(id);
  const wsPath = workspace?.path;
  if (typeof wsPath === "string" && wsPath.length > 0) {
    const byId = sessionState && sessionState.byId || {};
    for (const id of sessionState && sessionState.ids || []) {
      const summary = byId[id];
      if (summary && typeof summary.cwd === "string" && summary.cwd === wsPath) {
        add(id);
      }
    }
  }
  return [...seen];
}
function legacyStandaloneSessionIds(workspaceIds, { snapshot, sessionState, sessionBindings, projects }) {
  const bindings = sessionBindings && typeof sessionBindings === "object" ? sessionBindings : {};
  const archived = new Set(snapshot && snapshot.archivedSessionIds || []);
  const claimedIds = /* @__PURE__ */ new Set();
  for (const proj of projects || []) {
    for (const member of proj?.members || []) {
      if (typeof member?.workspaceId === "string") claimedIds.add(member.workspaceId);
    }
  }
  const byWsId = new Map((snapshot?.items || []).map((ws) => [ws.workspaceId, ws]));
  const result = /* @__PURE__ */ new Set();
  for (const wsId of workspaceIds || []) {
    if (claimedIds.has(wsId)) continue;
    const ws = byWsId.get(wsId);
    if (!ws) continue;
    for (const sessionId of collectWorkspaceSessionIds(ws, sessionState, archived)) {
      const entry = bindings[sessionId];
      if (entry && entry.projectId === null) result.add(sessionId);
    }
  }
  return [...result];
}
function ProjectEditor({
  project,
  initialTitle = "",
  initialWorkspaceIds = [],
  workspaces = [],
  snapshot,
  sessionState,
  sessionBindings,
  projects = [],
  open = true,
  onPickFolder,
  onCreateWorkspace,
  onSave,
  onClose,
  t
}) {
  const [title, setTitle] = React.useState(project?.title ?? initialTitle ?? "");
  const [selected, setSelected] = React.useState(() => new Set(
    project ? (project.members ?? []).map((m) => m.workspaceId) : initialWorkspaceIds ?? []
  ));
  const [rolesById, setRolesById] = React.useState(() => {
    const map = {};
    for (const member of project?.members ?? []) {
      if (typeof member?.workspaceId === "string" && member.workspaceId.length > 0) {
        map[member.workspaceId] = member.role === "readonly" ? "readonly" : "writable";
      }
    }
    return map;
  });
  const [instructionMode, setInstructionMode] = React.useState(
    project?.instructionMode === "inline" ? "inline" : "index"
  );
  const [advancedOpen, setAdvancedOpen] = React.useState(project?.instructionMode === "inline");
  const [projectNote, setProjectNote] = React.useState(project?.note ?? "");
  const [notesById, setNotesById] = React.useState(() => {
    const map = {};
    for (const member of project?.members ?? []) {
      if (typeof member?.workspaceId === "string" && member.workspaceId.length > 0 && typeof member.note === "string") {
        map[member.workspaceId] = member.note;
      }
    }
    return map;
  });
  const [defaultId, setDefaultId] = React.useState(project?.defaultWorkspaceId ?? "");
  const [pendingFolders, setPendingFolders] = React.useState([]);
  const [reuseOpen, setReuseOpen] = React.useState(false);
  const [poolFilter, setPoolFilter] = React.useState("");
  const [pickNotice, setPickNotice] = React.useState("");
  const [adoptLegacy, setAdoptLegacy] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const rows = React.useMemo(() => {
    const byId = /* @__PURE__ */ new Map();
    for (const member of project?.members ?? []) {
      if (typeof member?.workspaceId !== "string" || member.workspaceId.length === 0) continue;
      byId.set(member.workspaceId, {
        workspaceId: member.workspaceId,
        title: member.workspaceId,
        path: "",
        role: member.role ?? "writable",
        missing: true,
        pending: false
      });
    }
    for (const workspace of workspaces ?? []) {
      const previous = byId.get(workspace.workspaceId);
      byId.set(workspace.workspaceId, {
        workspaceId: workspace.workspaceId,
        title: workspace.title,
        path: workspace.path,
        role: previous?.role ?? "writable",
        missing: false,
        pending: false
      });
    }
    for (const pending of pendingFolders) {
      byId.set(pending.tempId, {
        workspaceId: pending.tempId,
        title: pending.title,
        path: pending.path,
        role: rolesById[pending.tempId] ?? "writable",
        missing: false,
        pending: true
      });
    }
    return [...byId.values()];
  }, [project, workspaces, pendingFolders, rolesById]);
  const selectedRows = React.useMemo(
    () => rows.filter((row) => selected.has(row.workspaceId)),
    [rows, selected]
  );
  const reusableRows = React.useMemo(
    () => rows.filter((row) => !selected.has(row.workspaceId) && !row.missing && !row.pending),
    [rows, selected]
  );
  const showReuseFilter = reusableRows.length >= 6;
  const filterNeedle = showReuseFilter ? poolFilter.trim().toLowerCase() : "";
  const visibleReusableRows = filterNeedle.length === 0 ? reusableRows : reusableRows.filter((row) => String(row.title ?? "").toLowerCase().includes(filterNeedle) || String(row.path ?? "").toLowerCase().includes(filterNeedle));
  const effectiveDefaultId = selected.has(defaultId) ? defaultId : selectedRows[0]?.workspaceId ?? "";
  const legacyIds = React.useMemo(() => {
    const pendingSet = new Set(pendingFolders.map((folder) => folder.tempId));
    const realSelected = [...selected].filter((id) => !pendingSet.has(id));
    return legacyStandaloneSessionIds(realSelected, {
      snapshot,
      sessionState,
      sessionBindings,
      projects
    });
  }, [selected, pendingFolders, snapshot, sessionState, sessionBindings, projects]);
  const maybeAutoFillTitle = (candidate) => {
    if (title.trim().length > 0) return;
    const suggestion = String(candidate?.title || folderBaseName(candidate?.path) || "").trim();
    if (suggestion.length > 0) setTitle(suggestion.slice(0, 80));
  };
  const addMember = (workspaceId) => {
    if (selected.has(workspaceId)) return;
    setSelected((current) => {
      const next = new Set(current);
      next.add(workspaceId);
      return next;
    });
    setRolesById((current) => Object.prototype.hasOwnProperty.call(current, workspaceId) ? current : { ...current, [workspaceId]: "writable" });
    setDefaultId((current) => current && selected.has(current) ? current : workspaceId);
    const row = rows.find((item) => item.workspaceId === workspaceId);
    if (row) maybeAutoFillTitle(row);
    setError("");
  };
  const removeMember = (workspaceId) => {
    const remaining = [...selected].filter((id) => id !== workspaceId);
    setSelected(new Set(remaining));
    setPendingFolders((current) => current.filter((folder) => folder.tempId !== workspaceId));
    if (defaultId === workspaceId) {
      setDefaultId(remaining[0] ?? "");
    }
    setError("");
  };
  const toggleRole = (workspaceId) => {
    setRolesById((current) => {
      const existing = current[workspaceId] ?? "writable";
      return { ...current, [workspaceId]: existing === "readonly" ? "writable" : "readonly" };
    });
  };
  const setMemberNote = (workspaceId, value) => {
    setNotesById((current) => ({ ...current, [workspaceId]: value }));
  };
  const handlePickLocalFolder = async () => {
    if (typeof onPickFolder !== "function" || busy) return;
    setPickNotice("");
    setError("");
    try {
      const picked = await onPickFolder();
      if (!picked || picked.cancelled === true) return;
      if (picked.unavailable === true) {
        setError(t("pickFolderUnavailable"));
        return;
      }
      if (typeof picked.path !== "string" || picked.path.trim().length === 0) return;
      const targetPath = picked.path.trim();
      const targetNorm = comparablePath(targetPath);
      const existingWs = (workspaces ?? []).find((ws) => comparablePath(ws.path) === targetNorm);
      if (existingWs) {
        setSelected((current) => {
          const next = new Set(current);
          next.add(existingWs.workspaceId);
          return next;
        });
        setDefaultId((current) => current && selected.has(current) ? current : existingWs.workspaceId);
        maybeAutoFillTitle(existingWs);
        setPickNotice(interpolate(t("alreadyInPool"), { title: existingWs.title || existingWs.path }));
        return;
      }
      const existingPending = pendingFolders.find((folder) => comparablePath(folder.path) === targetNorm);
      if (existingPending) {
        setSelected((current) => {
          const next = new Set(current);
          next.add(existingPending.tempId);
          return next;
        });
        setDefaultId((current) => current && selected.has(current) ? current : existingPending.tempId);
        maybeAutoFillTitle(existingPending);
        setPickNotice(interpolate(t("alreadyInPool"), { title: existingPending.title || existingPending.path }));
        return;
      }
      const tempId = `pending-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const folderTitle = folderBaseName(targetPath) || targetPath;
      const entry = { tempId, path: targetPath, title: folderTitle };
      setPendingFolders((current) => [...current, entry]);
      setSelected((current) => {
        const next = new Set(current);
        next.add(tempId);
        return next;
      });
      setRolesById((current) => ({ ...current, [tempId]: "writable" }));
      setDefaultId((current) => current && selected.has(current) ? current : tempId);
      maybeAutoFillTitle(entry);
    } catch (cause) {
      setError(String(cause?.message ?? cause));
    }
  };
  const applyOutcome = (outcome) => {
    if (outcome === false || outcome?.ok === false) {
      setError(outcome?.error || interpolate(t("saveFailed"), { message: "unknown error" }));
      return;
    }
    onClose();
  };
  const commitSave = (resolvedSelectedIds, resolvedRoles, resolvedNotes, resolvedDefaultId) => {
    const trimmed = title.trim();
    const resolvedSet = new Set(resolvedSelectedIds);
    const members = mergeMembers(project?.members, resolvedSelectedIds, resolvedRoles, resolvedNotes);
    const trimmedProjectNote = projectNote.trim().slice(0, 400);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const nextProject = {
      id: project?.id ?? `loom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      title: trimmed,
      members,
      defaultWorkspaceId: resolvedSet.has(resolvedDefaultId) ? resolvedDefaultId : members[0]?.workspaceId,
      ...instructionMode === "inline" ? { instructionMode: "inline" } : {},
      ...trimmedProjectNote.length > 0 ? { note: trimmedProjectNote } : {},
      createdAt: project?.createdAt ?? nowIso,
      updatedAt: nowIso
    };
    const outcome = onSave(nextProject, adoptLegacy ? legacyIds : []);
    if (outcome && typeof outcome.then === "function") {
      setBusy(true);
      outcome.then(applyOutcome).catch((cause) => {
        setError(interpolate(t("saveFailed"), { message: cause?.message ?? String(cause) }));
      }).finally(() => setBusy(false));
      return;
    }
    applyOutcome(outcome);
  };
  const save = () => {
    if (busy) return;
    const trimmed = title.trim();
    if (trimmed.length === 0) return setError(t("needName"));
    if (selected.size === 0) return setError(t("needFolder"));
    setError("");
    const checkedPending = pendingFolders.filter((folder) => selected.has(folder.tempId));
    if (checkedPending.length === 0) {
      commitSave([...selected], rolesById, notesById, defaultId);
      return;
    }
    if (typeof onCreateWorkspace !== "function") {
      setError(interpolate(t("createWorkspaceFailed"), { message: "workspaces.create unavailable" }));
      return;
    }
    setBusy(true);
    void (async () => {
      const idMap = /* @__PURE__ */ new Map();
      try {
        for (const folder of checkedPending) {
          const created = await onCreateWorkspace(folder.path);
          const realId = typeof created === "string" ? created : created?.workspaceId ?? created?.id ?? created?.workspace?.workspaceId;
          if (typeof realId !== "string" || realId.length === 0) {
            throw new Error(`missing workspaceId for ${folder.path}`);
          }
          idMap.set(folder.tempId, realId);
        }
      } catch (cause) {
        if (idMap.size > 0) {
          setPendingFolders((current) => current.filter((folder) => !idMap.has(folder.tempId)));
          setSelected((current) => {
            const next = /* @__PURE__ */ new Set();
            for (const id of current) next.add(idMap.get(id) ?? id);
            return next;
          });
          setRolesById((current) => {
            const next = { ...current };
            for (const [tempId, realId] of idMap.entries()) {
              if (Object.prototype.hasOwnProperty.call(next, tempId)) {
                next[realId] = next[tempId];
                delete next[tempId];
              }
            }
            return next;
          });
          setNotesById((current) => {
            const next = { ...current };
            for (const [tempId, realId] of idMap.entries()) {
              if (Object.prototype.hasOwnProperty.call(next, tempId)) {
                next[realId] = next[tempId];
                delete next[tempId];
              }
            }
            return next;
          });
          if (idMap.has(defaultId)) setDefaultId(idMap.get(defaultId));
        }
        setError(interpolate(t("createWorkspaceFailed"), { message: cause?.message ?? String(cause) }));
        setBusy(false);
        return;
      }
      const resolvedSelectedIds = [...selected].map((id) => idMap.get(id) ?? id);
      const resolvedRoles = { ...rolesById };
      const resolvedNotes = { ...notesById };
      for (const [tempId, realId] of idMap.entries()) {
        if (Object.prototype.hasOwnProperty.call(resolvedRoles, tempId)) {
          resolvedRoles[realId] = resolvedRoles[tempId];
          delete resolvedRoles[tempId];
        }
        if (Object.prototype.hasOwnProperty.call(resolvedNotes, tempId)) {
          resolvedNotes[realId] = resolvedNotes[tempId];
          delete resolvedNotes[tempId];
        }
      }
      const resolvedDefaultId = idMap.get(defaultId) ?? defaultId;
      setPendingFolders((current) => current.filter((folder) => !idMap.has(folder.tempId)));
      setSelected(new Set(resolvedSelectedIds));
      setRolesById(resolvedRoles);
      setNotesById(resolvedNotes);
      setDefaultId(resolvedDefaultId);
      const trimmedProjectNote = projectNote.trim().slice(0, 400);
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const resolvedSet = new Set(resolvedSelectedIds);
      const members = mergeMembers(project?.members, resolvedSelectedIds, resolvedRoles, resolvedNotes);
      const nextProject = {
        id: project?.id ?? `loom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        title: trimmed,
        members,
        defaultWorkspaceId: resolvedSet.has(resolvedDefaultId) ? resolvedDefaultId : members[0]?.workspaceId,
        ...instructionMode === "inline" ? { instructionMode: "inline" } : {},
        ...trimmedProjectNote.length > 0 ? { note: trimmedProjectNote } : {},
        createdAt: project?.createdAt ?? nowIso,
        updatedAt: nowIso
      };
      try {
        const outcome = await onSave(nextProject, adoptLegacy ? legacyIds : []);
        applyOutcome(outcome);
      } catch (cause) {
        setError(interpolate(t("saveFailed"), { message: cause?.message ?? String(cause) }));
      } finally {
        setBusy(false);
      }
    })();
  };
  return h(
    Modal,
    {
      open,
      onClose: open ? onClose : () => {
      },
      title: project ? t("edit") : t("newProject"),
      closeLabel: t("cancel"),
      className: "loom-editor",
      description: t("folderPickerHint"),
      footer: h(
        React.Fragment,
        null,
        h(Button, { variant: "outline", disabled: busy, onClick: onClose }, t("cancel")),
        h(Button, { variant: "primary", disabled: busy, onClick: save }, busy ? t("saving") : t("save"))
      )
    },
    h(
      "div",
      { className: "loom-field" },
      h("label", { className: "loom-field-label", htmlFor: "loom-title" }, t("projectName")),
      h(Input, {
        id: "loom-title",
        className: "loom-input",
        value: title,
        maxLength: 80,
        "aria-label": t("projectName"),
        onChange: (event) => {
          setTitle(event.target.value);
          setError("");
        }
      })
    ),
    h(
      "div",
      { className: "loom-field" },
      h("label", { className: "loom-field-label", htmlFor: "loom-project-note" }, t("projectNoteLabel")),
      h(Input, {
        id: "loom-project-note",
        className: "loom-input",
        value: projectNote,
        maxLength: 400,
        placeholder: t("projectNotePlaceholder"),
        "aria-label": t("projectNoteLabel"),
        onChange: (event) => setProjectNote(event.target.value)
      })
    ),
    h(
      "div",
      { className: "loom-field" },
      h(
        "div",
        { className: "loom-picker-head" },
        h(
          "div",
          { className: "loom-field-label" },
          selectedRows.length > 0 ? `${t("projectFolders")} (${selectedRows.length})` : t("projectFolders")
        ),
        typeof onPickFolder === "function" && selectedRows.length > 0 && h(Button, {
          variant: "outline",
          size: "sm",
          disabled: busy,
          onClick: () => {
            void handlePickLocalFolder();
          }
        }, t("addLocalFolder"))
      ),
      pickNotice.length > 0 && h("div", { className: "loom-muted" }, pickNotice),
      h(
        "div",
        { className: "loom-picker" },
        selectedRows.length === 0 ? h(
          "div",
          { className: "loom-picker-empty" },
          h("div", { className: "loom-picker-empty-title" }, t("emptyMembersTitle")),
          h("div", { className: "loom-muted" }, t("emptyMembersHint")),
          typeof onPickFolder === "function" && h(Button, {
            variant: "primary",
            size: "sm",
            disabled: busy,
            onClick: () => {
              void handlePickLocalFolder();
            }
          }, t("addLocalFolder"))
        ) : selectedRows.map((row) => {
          const currentRole = rolesById[row.workspaceId] ?? row.role;
          return h(
            "div",
            {
              key: row.workspaceId,
              className: row.missing ? "loom-pick loom-pick-missing" : "loom-pick"
            },
            h(
              "span",
              { className: "loom-pick-text" },
              h(
                "span",
                { className: "loom-pick-name" },
                h("span", { className: "loom-pick-title", title: row.title }, row.title),
                row.pending && h("span", { className: "loom-pick-pending" }, t("pendingFolderBadge")),
                row.missing && h("span", { className: "loom-manage-tag loom-manage-tag-warn" }, t("missing")),
                h("button", {
                  type: "button",
                  className: currentRole === "readonly" ? "loom-pick-role-btn loom-pick-role-btn-ro" : "loom-pick-role-btn",
                  title: t("toggleRoleHint"),
                  "aria-label": `${row.title}: ${roleLabel(t, currentRole)}`,
                  onClick: () => toggleRole(row.workspaceId)
                }, roleLabel(t, currentRole))
              ),
              h("span", {
                className: "loom-pick-path",
                title: row.missing ? t("missingHint") : row.path
              }, row.missing ? t("missingHint") : row.path),
              h("input", {
                type: "text",
                className: "loom-pick-note-input",
                value: notesById[row.workspaceId] ?? "",
                maxLength: 200,
                placeholder: t("memberNotePlaceholder"),
                "aria-label": `${row.title} note`,
                onChange: (event) => setMemberNote(row.workspaceId, event.target.value)
              })
            ),
            h(
              "span",
              { className: "loom-pick-side" },
              h(
                "label",
                {
                  className: "loom-pick-default",
                  title: t("defaultStart")
                },
                h("input", {
                  type: "radio",
                  name: "loom-default",
                  checked: effectiveDefaultId === row.workspaceId,
                  onChange: () => setDefaultId(row.workspaceId)
                }),
                t("defaultStart")
              ),
              h("button", {
                type: "button",
                className: "loom-icon-btn loom-pick-remove",
                "data-remove-member": row.workspaceId,
                title: t("removeFolder"),
                "aria-label": `${t("removeFolder")} \u2014 ${row.title}`,
                onClick: () => removeMember(row.workspaceId)
              }, h(IconCloseOutlineRegular, { size: 14 }))
            )
          );
        })
      ),
      reusableRows.length > 0 && h(
        "div",
        { className: "loom-reuse-wrap" },
        h(
          "button",
          {
            type: "button",
            className: "loom-reuse-toggle",
            "aria-expanded": reuseOpen,
            onClick: () => setReuseOpen((prev) => !prev)
          },
          h("span", null, interpolate(t("reuseFoldersToggle"), { count: reusableRows.length })),
          h("span", {
            className: reuseOpen ? "loom-bucket-chevron" : "loom-bucket-chevron loom-bucket-chevron-closed",
            "aria-hidden": "true"
          }, h(IconChevronDownOutlineRegular, { size: 12 }))
        ),
        reuseOpen && h(
          "div",
          { className: "loom-reuse-panel" },
          showReuseFilter && h(Input, {
            className: "loom-input loom-picker-filter",
            value: poolFilter,
            placeholder: t("filterFoldersPlaceholder"),
            "aria-label": t("filterFoldersPlaceholder"),
            onChange: (event) => setPoolFilter(event.target.value)
          }),
          visibleReusableRows.length === 0 ? h("div", { className: "loom-muted loom-reuse-empty" }, t("filterFoldersEmpty")) : h(
            "div",
            { className: "loom-reuse-list" },
            visibleReusableRows.map((row) => h(
              "button",
              {
                key: row.workspaceId,
                type: "button",
                className: "loom-reuse-row",
                "data-reuse-workspace": row.workspaceId,
                onClick: () => addMember(row.workspaceId)
              },
              h("span", { className: "loom-pick-title", title: row.title }, row.title),
              h("span", { className: "loom-pick-path", title: row.path }, row.path)
            ))
          )
        )
      )
    ),
    legacyIds.length > 0 && h(
      "div",
      { className: "loom-field" },
      h(
        "label",
        { className: "loom-adopt-row" },
        h("input", {
          type: "checkbox",
          checked: adoptLegacy,
          onChange: (event) => setAdoptLegacy(event.target.checked)
        }),
        h("span", null, interpolate(t("adoptLegacySessions"), { count: legacyIds.length }))
      )
    ),
    h(
      "div",
      { className: "loom-field" },
      h(
        "button",
        {
          type: "button",
          className: "loom-disclosure-toggle",
          "aria-expanded": advancedOpen,
          onClick: () => setAdvancedOpen((prev) => !prev)
        },
        h("span", {
          className: advancedOpen ? "loom-bucket-chevron" : "loom-bucket-chevron loom-bucket-chevron-closed",
          "aria-hidden": "true"
        }, h(IconChevronDownOutlineRegular, { size: 12 })),
        h("span", null, t("advancedContextSettings"))
      ),
      advancedOpen && h(
        React.Fragment,
        null,
        h("div", { className: "loom-field-label" }, t("instructionModeLabel")),
        h(
          "div",
          { className: "loom-mode-options", role: "radiogroup", "aria-label": t("instructionModeLabel") },
          h(
            "label",
            { className: "loom-mode-option" },
            h("input", {
              type: "radio",
              name: "loom-instruction-mode",
              checked: instructionMode === "index",
              onChange: () => setInstructionMode("index")
            }),
            t("instructionModeIndex")
          ),
          h(
            "label",
            { className: "loom-mode-option" },
            h("input", {
              type: "radio",
              name: "loom-instruction-mode",
              checked: instructionMode === "inline",
              onChange: () => setInstructionMode("inline")
            }),
            t("instructionModeInline")
          )
        ),
        h("div", { className: "loom-muted" }, t("instructionModeHint"))
      )
    ),
    error.length > 0 && h("div", { className: "loom-warn-note" }, error)
  );
}
var name = "dsh-loom";
var inject = ["slots", "locale", "workspaces", "sessions", "uiWorkspace", "connection", "layout"];
function sessionTime(summary, t) {
  const at = summary?.updatedAt;
  if (typeof at !== "number") return "";
  const minutes = Math.max(0, Math.round((Date.now() - at) / 6e4));
  if (minutes < 1) return t("justNow");
  if (minutes < 60) return interpolate(t("minutesAgo"), { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return interpolate(t("hoursAgo"), { count: hours });
  return interpolate(t("daysAgo"), { count: Math.round(hours / 24) });
}
function RowMenuActive({ items, getItems, onSelect, label, onOpenChange, initialOpen = false }) {
  const [open, setOpen] = React.useState(initialOpen);
  React.useEffect(() => {
    if (onOpenChange !== void 0) onOpenChange(open);
  }, [open, onOpenChange]);
  const resolvedItems = typeof getItems === "function" ? getItems() : items;
  return h(Menu, {
    open,
    onClose: () => setOpen(false),
    items: resolvedItems,
    onSelect: (id) => {
      setOpen(false);
      onSelect(id);
    },
    portal: true,
    closeOnPointerLeave: true,
    anchor: h("button", {
      type: "button",
      className: "loom-icon-btn",
      "aria-label": label,
      onClick: (event) => {
        event.stopPropagation();
        setOpen((value) => !value);
      }
    }, ICON_ELLIPSIS)
  });
}
function RowMenu({ items, getItems, onSelect, label, onOpenChange, lazy = false }) {
  const [armed, setArmed] = React.useState(!lazy);
  const [initialOpen, setInitialOpen] = React.useState(false);
  if (!armed) {
    return h("button", {
      type: "button",
      className: "loom-icon-btn",
      "aria-label": label,
      onPointerEnter: () => setArmed(true),
      onFocus: () => setArmed(true),
      onClick: (event) => {
        event.stopPropagation();
        setInitialOpen(true);
        setArmed(true);
      }
    }, ICON_ELLIPSIS);
  }
  return h(RowMenuActive, { items, getItems, onSelect, label, onOpenChange, initialOpen });
}
var STORAGE_KEYS = {
  toolsCollapsed: "dsh-loom:tools-collapsed",
  activeTab: "dsh-loom:active-tab",
  collapsedGroups: "dsh-loom:collapsed-groups",
  expandedGroups: "dsh-loom:expanded-groups",
  organizeBannerDismissed: "dsh-loom:organize-banner-dismissed"
};
function readStorage(key, fallback) {
  try {
    if (typeof window === "undefined" || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : raw;
  } catch {
    return fallback;
  }
}
function writeStorage(key, value) {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(key, String(value));
  } catch {
  }
}
function readSetStorage(key) {
  try {
    const raw = readStorage(key, null);
    if (raw === null) return /* @__PURE__ */ new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v) => typeof v === "string")) : /* @__PURE__ */ new Set();
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
function writeSetStorage(key, set) {
  writeStorage(key, JSON.stringify([...set]));
}
var PROJECT_SILK_PALETTE = [
  "#4b74e8",
  "#2d9b78",
  "#d9822b",
  "#8c63d8",
  "#2b8fa8",
  "#c9627a"
];
function projectSilkColor(projectId) {
  if (typeof projectId !== "string" || projectId.length === 0) return null;
  let hash = 0;
  for (let i = 0; i < projectId.length; i += 1) {
    hash = (hash << 5) - hash + projectId.charCodeAt(i) | 0;
  }
  return PROJECT_SILK_PALETTE[Math.abs(hash) % PROJECT_SILK_PALETTE.length];
}
function groupSessionsByWeft(sessions, now = Date.now()) {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();
  const weekMs = now - 7 * 24 * 60 * 60 * 1e3;
  const groups = [
    { key: "today", labelKey: "timeToday", items: [] },
    { key: "week", labelKey: "timeWeek", items: [] },
    { key: "older", labelKey: "timeOlder", items: [] }
  ];
  for (const item of sessions) {
    const ts = typeof item.updatedAt === "number" ? item.updatedAt : 0;
    if (item.pinned === true || item.blank === true || ts >= todayMs) {
      groups[0].items.push(item);
    } else if (ts >= weekMs) {
      groups[1].items.push(item);
    } else {
      groups[2].items.push(item);
    }
  }
  return groups.filter((group) => group.items.length > 0);
}
function formatBytes(bytes) {
  const n = typeof bytes === "number" && Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
function findReusableBlankSandbox(sessionState, snapshot, sandboxInfo) {
  const byId = sessionState && sessionState.byId || {};
  const archived = new Set(snapshot && snapshot.archivedSessionIds || []);
  const workspaces = Array.isArray(snapshot?.items) ? snapshot.items : [];
  const attachedSessionIds = /* @__PURE__ */ new Set();
  for (const ws of workspaces) {
    if (!Array.isArray(ws?.sessionIds)) continue;
    for (const id of ws.sessionIds) {
      if (typeof id === "string" && id.length > 0) attachedSessionIds.add(id);
    }
  }
  const entries = Array.isArray(sandboxInfo?.sandboxes) ? sandboxInfo.sandboxes : [];
  const bySessionId = /* @__PURE__ */ new Set();
  const pathSet = /* @__PURE__ */ new Set();
  for (const entry of entries) {
    if (entry?.status === "graduated") continue;
    if (typeof entry?.sessionId === "string" && entry.sessionId.length > 0) {
      bySessionId.add(entry.sessionId);
    }
    if (typeof entry?.path === "string" && entry.path.length > 0) {
      pathSet.add(comparablePath(entry.path));
    }
  }
  for (const summary of Object.values(byId)) {
    if (!summary || summary.blank !== true || archived.has(summary.id)) continue;
    if (!attachedSessionIds.has(summary.id)) continue;
    if (bySessionId.has(summary.id)) return summary.id;
    if (typeof summary.cwd === "string" && summary.cwd.length > 0 && pathSet.has(comparablePath(summary.cwd))) {
      return summary.id;
    }
  }
  return void 0;
}
function summarizeNoiseDirs(noiseSummary) {
  if (!noiseSummary) return { count: 0, bytes: 0, entries: [] };
  if (Array.isArray(noiseSummary)) {
    const entries = noiseSummary.map((item) => ({
      name: item?.name || "",
      fileCount: typeof item?.fileCount === "number" ? item.fileCount : 0,
      bytes: typeof item?.bytes === "number" ? item.bytes : 0
    }));
    const bytes = entries.reduce((sum, item) => sum + item.bytes, 0);
    return { count: entries.length, bytes, entries };
  }
  if (typeof noiseSummary === "object") {
    const entries = Object.entries(noiseSummary).filter(([, value]) => value && typeof value === "object").map(([name2, value]) => ({
      name: name2,
      fileCount: typeof value.fileCount === "number" ? value.fileCount : 0,
      bytes: typeof value.bytes === "number" ? value.bytes : 0
    }));
    const bytes = entries.reduce((sum, item) => sum + item.bytes, 0);
    return { count: entries.length, bytes, entries };
  }
  return { count: 0, bytes: 0, entries: [] };
}
function sessionRowPropsEqual(prev, next) {
  const a = prev.summary;
  const b = next.summary;
  if (a !== b) {
    if (!a || !b) return false;
    if (a.id !== b.id || a.displayTitle !== b.displayTitle || a.title !== b.title || a.updatedAt !== b.updatedAt || a.running !== b.running || a.blank !== b.blank || a.projectId !== b.projectId) {
      return false;
    }
  }
  return prev.current === next.current && prev.pinned === next.pinned && prev.subtitle === next.subtitle && prev.tooltipHint === next.tooltipHint && prev.showSilk === next.showSilk && prev.silkColor === next.silkColor && prev.originLabel === next.originLabel && prev.linked === next.linked && prev.softDim === next.softDim && prev.silkFilterTarget === next.silkFilterTarget && Boolean(prev.onGraduate) === Boolean(next.onGraduate) && Boolean(prev.onTogglePin) === Boolean(next.onTogglePin) && Boolean(prev.onAssignProject) === Boolean(next.onAssignProject) && prev.t === next.t;
}
var SessionRow = React.memo(function SessionRow2({
  summary,
  current,
  pinned = false,
  subtitle,
  tooltipHint,
  showSilk = false,
  silkColor = null,
  onSilkClick,
  silkFilterTarget,
  onSilkFilter,
  originLabel,
  linked = false,
  softDim = false,
  onMouseEnter,
  onMouseLeave,
  onHoverProject,
  onClick,
  onOpen,
  onRename,
  onFork,
  onArchive,
  onMigrate,
  onGraduate,
  onTogglePin,
  onAssignProject,
  t
}) {
  const rawTitle = summary.displayTitle || "";
  const isSandboxFallbackTitle = (summary.blank === true || !summary.title) && (rawTitle.length === 0 || SANDBOX_DIR_PATTERN.test(rawTitle.trim()));
  const title = isSandboxFallbackTitle ? t("newChat") : rawTitle || t("untitled");
  const settled = summary.blank !== true;
  const [menuOpen, setMenuOpen] = React.useState(false);
  const getItems = () => [
    ...onTogglePin ? [{ id: "pin", label: t(pinned ? "unpinSession" : "pinSession"), icon: ICON_PIN }] : [],
    { id: "rename", label: t("rename"), icon: ICON_EDIT },
    { id: "fork", label: t("fork"), icon: ICON_FORK },
    ...onAssignProject ? [{ id: "assign", label: t("assignProject"), icon: ICON_LAYERS_16 }] : [],
    ...onGraduate ? [{ id: "graduate", label: t("graduate"), icon: ICON_LAYERS_16 }] : [],
    // "Move to another folder" is a COPY plus an archive, never a rewrite:
    // DSH stores a session's directory in an immutable header. The dialog
    // states that before anything happens — see `MigrateModal`.
    { id: "migrate", label: t("migrate"), icon: ICON_SHARE },
    { id: "archive", label: t("archive"), icon: ICON_ARCHIVE }
  ];
  const handleOpen = () => {
    if (onOpen) onOpen(summary.id);
    else if (onClick) onClick();
  };
  return h(
    "div",
    {
      role: "treeitem",
      tabIndex: 0,
      "aria-selected": current === true,
      style: silkColor ? { "--loom-silk": silkColor } : void 0,
      className: [
        "loom-row",
        current === true ? "loom-row-current" : "",
        showSilk === true ? "loom-row-with-silk" : "",
        menuOpen ? "loom-menu-open" : "",
        linked ? "loom-row-linked" : "",
        softDim ? "loom-row-soft-dim" : ""
      ].filter((part) => part.length > 0).join(" "),
      title: (subtitle || tooltipHint) && (subtitle || tooltipHint) !== title ? `${title} \u2014 ${subtitle || tooltipHint}` : title,
      onClick: handleOpen,
      onMouseEnter: onHoverProject ? () => onHoverProject(summary.projectId || null) : onMouseEnter,
      onMouseLeave: onHoverProject ? () => onHoverProject(null) : onMouseLeave,
      onKeyDown: (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          handleOpen();
        }
      }
    },
    showSilk && h("button", {
      type: "button",
      className: "loom-row-silk",
      tabIndex: -1,
      "aria-label": originLabel || title,
      title: originLabel || void 0,
      onClick: (event) => {
        event.stopPropagation();
        if (onSilkFilter && silkFilterTarget !== void 0) onSilkFilter(silkFilterTarget);
        else if (onSilkClick) onSilkClick();
      }
    }),
    summary.running === true && h(
      "span",
      { className: "loom-running-dot" },
      h(StateDot, { state: "ongoing", size: 8 })
    ),
    h(
      "span",
      { className: "loom-row-main" },
      h(
        "span",
        { className: "loom-row-title-line" },
        h("span", { className: "loom-title" }, title),
        pinned && h("span", { className: "loom-pin-tag" }, t("pinnedBadge"))
      ),
      subtitle && subtitle !== title && h("span", { className: "loom-row-meta" }, subtitle)
    ),
    settled && h("span", { className: "loom-time" }, sessionTime(summary, t)),
    // Actions take the timestamp's place, so the row does not reflow on hover.
    settled && h(
      "span",
      { className: "loom-actions" },
      originLabel && h(
        "span",
        { className: "loom-origin-pill", title: tooltipHint || originLabel },
        silkColor && h("span", { className: "loom-silk-dot", "aria-hidden": "true" }),
        h("span", { className: "loom-origin-pill-label" }, originLabel)
      ),
      h(RowMenu, {
        lazy: true,
        label: t("sessionActions"),
        getItems,
        onOpenChange: setMenuOpen,
        onSelect: (id) => {
          if (id === "pin" && onTogglePin) onTogglePin(summary.id, pinned);
          if (id === "rename") onRename(summary.id, title);
          if (id === "fork") onFork(summary.id);
          if (id === "assign" && onAssignProject) onAssignProject(summary.id, title);
          if (id === "graduate" && onGraduate) onGraduate(summary.id, title);
          if (id === "migrate") onMigrate(summary.id, title);
          if (id === "archive") onArchive(summary.id);
        }
      })
    )
  );
}, sessionRowPropsEqual);
var LoomGroup = React.memo(function LoomGroup2({
  row,
  kind = "workspace",
  standaloneTag = false,
  silkColor = null,
  highlighted = false,
  actions,
  menu,
  isCollapsed,
  isExpanded,
  onToggleCollapse,
  onToggleExpand,
  onOpen,
  onNew,
  onStartSession,
  onRename,
  onFork,
  onArchive,
  onMigrate,
  onTogglePin,
  onAssignProject,
  pinnedIds,
  searched = false,
  workspaceTitleByPath,
  onPreflightProject,
  onEditProject,
  onDeleteProject,
  onConvertWorkspace,
  onRenameWorkspace,
  onDeleteWorkspace,
  currentId,
  t
}) {
  const open = !isCollapsed;
  const showAll = isExpanded;
  const PREVIEW = 5;
  const HISTORY_PREVIEW = 10;
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [historyShowAll, setHistoryShowAll] = React.useState(false);
  const GroupIconNode = kind === "project" ? ICON_LAYERS_14 : ICON_FOLDER_14;
  const effectiveMenu = menu !== void 0 ? menu : kind === "project" ? {
    label: t("projectActions"),
    items: [
      { id: "preflight", label: t("preflight"), icon: ICON_LIST_PEN },
      { id: "edit", label: t("edit"), icon: ICON_EDIT },
      { id: "delete", label: t("delete"), icon: ICON_TRASH, danger: true }
    ],
    onSelect: (id) => {
      if (id === "preflight" && onPreflightProject) onPreflightProject(row.project);
      if (id === "edit" && onEditProject) onEditProject(row.project);
      if (id === "delete" && onDeleteProject) onDeleteProject(row.project);
    }
  } : {
    label: t("workspaceActions"),
    items: [
      { id: "convert", label: t("convertToProject"), icon: ICON_LAYERS_16 },
      { id: "rename", label: t("renameWorkspace"), icon: ICON_EDIT },
      { id: "delete", label: t("deleteWorkspace"), icon: ICON_TRASH, danger: true }
    ],
    onSelect: (id) => {
      if (id === "convert" && onConvertWorkspace) onConvertWorkspace(row);
      if (id === "rename" && onRenameWorkspace) onRenameWorkspace(row.key, row.title);
      if (id === "delete" && onDeleteWorkspace) onDeleteWorkspace(row.key);
    }
  };
  const handleNew = () => {
    if (onNew) {
      onNew(row);
      return;
    }
    if (!onStartSession) return;
    if (kind === "project") {
      onStartSession(row.startWorkspaceId, row.project.id);
    } else {
      const hasClaims = Array.isArray(row.claimedBy) && row.claimedBy.length > 0;
      onStartSession(row.startWorkspaceId, hasClaims ? null : void 0);
    }
  };
  const buckets = partitionSessionBuckets(row.sessions, { pinnedIds });
  const renderSession = (summary) => {
    const tooltipHint = kind === "project" && workspaceTitleByPath && typeof summary.cwd === "string" ? workspaceTitleByPath.get(summary.cwd) : void 0;
    return h(SessionRow, {
      key: summary.id,
      summary,
      current: summary.id === currentId,
      pinned: pinnedIds?.has(summary.id) === true,
      tooltipHint,
      onOpen,
      onRename,
      onFork,
      onArchive,
      onMigrate,
      onTogglePin,
      onAssignProject,
      t
    });
  };
  const recentShown = showAll || searched ? buckets.recent : buckets.recent.slice(0, PREVIEW);
  const recentHidden = searched ? 0 : Math.max(0, buckets.recent.length - PREVIEW);
  const historyAll = [...buckets.month, ...buckets.older];
  const historyCount = historyAll.length;
  const showHistory = searched || historyOpen;
  const historyShown = searched || historyShowAll ? historyAll : historyAll.slice(0, HISTORY_PREVIEW);
  const historyHidden = searched || historyShowAll ? 0 : Math.max(0, historyCount - HISTORY_PREVIEW);
  const groupClasses = [
    "loom-group",
    kind === "project" ? "loom-group-project" : "loom-group-workspace",
    open && row.sessions.length > 0 ? "loom-group-open" : "",
    highlighted ? "loom-group-highlight" : ""
  ].filter(Boolean).join(" ");
  return h(
    "div",
    {
      className: groupClasses,
      style: silkColor ? { "--loom-silk": silkColor } : void 0
    },
    h(
      "div",
      {
        className: menuOpen ? "loom-group-head loom-menu-open" : "loom-group-head",
        role: "treeitem",
        tabIndex: 0,
        "aria-expanded": open,
        onClick: () => onToggleCollapse(row.key),
        onKeyDown: (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onToggleCollapse(row.key);
          }
        }
      },
      h(
        "span",
        { className: "loom-slot" },
        h("span", {
          className: kind === "project" ? "loom-group-glyph loom-group-glyph-project" : "loom-group-glyph",
          "aria-hidden": "true"
        }, GroupIconNode),
        h("span", {
          className: open ? "loom-group-chevron" : "loom-group-chevron loom-twisty-collapsed",
          "aria-hidden": "true"
        }, ICON_CHEVRON_DOWN_14)
      ),
      h("span", { className: "loom-group-name" }, row.title),
      standaloneTag && h("span", { className: "loom-standalone-badge" }, t("standaloneBadge")),
      h(
        "span",
        { className: "loom-actions" },
        ...actions ?? [],
        effectiveMenu !== void 0 && h(RowMenu, {
          label: effectiveMenu.label,
          items: effectiveMenu.items,
          onOpenChange: setMenuOpen,
          onSelect: effectiveMenu.onSelect
        }),
        h("button", {
          type: "button",
          className: "loom-icon-btn",
          title: t("newChat"),
          "aria-label": `${t("newChat")} \u2014 ${row.title}`,
          onClick: (event) => {
            event.stopPropagation();
            handleNew();
          }
        }, ICON_PLUS_16)
      )
    ),
    open && h(
      "div",
      { className: "loom-children" },
      row.sessions.length === 0 ? h("div", { className: "loom-empty-section" }, t("noSessions")) : !buckets.useBuckets ? [...buckets.pinnedAndBlank, ...buckets.recent].map(renderSession) : h(
        React.Fragment,
        null,
        buckets.pinnedAndBlank.map(renderSession),
        recentShown.map(renderSession),
        recentHidden > 0 && h("button", {
          type: "button",
          className: "loom-more",
          onClick: () => onToggleExpand(row.key)
        }, showAll ? t("showLess") : interpolate(t("showMore"), { count: recentHidden })),
        historyCount > 0 && h(
          React.Fragment,
          null,
          h(
            "button",
            {
              type: "button",
              className: "loom-bucket-toggle",
              "aria-expanded": showHistory,
              onClick: () => setHistoryOpen((prev) => !prev)
            },
            h("span", null, `${showHistory ? t("bucketCollapse") : t("bucketHistory")} \xB7 ${historyCount}`),
            h("span", {
              className: showHistory ? "loom-bucket-chevron" : "loom-bucket-chevron loom-bucket-chevron-closed",
              "aria-hidden": "true"
            }, ICON_CHEVRON_DOWN_11)
          ),
          showHistory && h(
            "div",
            { className: "loom-history-list" },
            historyShown.map(renderSession),
            historyHidden > 0 && h("button", {
              type: "button",
              className: "loom-history-more",
              onClick: () => setHistoryShowAll(true)
            }, interpolate(t("showMore"), { count: historyHidden }))
          )
        )
      )
    )
  );
});
function PreflightModal({ project, bridge, t, onClose, onEdit }) {
  const [plan, setPlan] = React.useState(void 0);
  const [busy, setBusy] = React.useState(true);
  const [failure, setFailure] = React.useState(void 0);
  const run = React.useCallback(async (refresh = false) => {
    setBusy(true);
    setFailure(void 0);
    try {
      const value = await bridge.preflight(project.id, void 0, refresh);
      if (!Array.isArray(value?.plan?.folders)) {
        setPlan(void 0);
        setFailure("preflightOlderHost");
        return;
      }
      setPlan(value.plan);
    } catch {
      setPlan(void 0);
      setFailure("preflightFailed");
    } finally {
      setBusy(false);
    }
  }, [bridge, project.id]);
  React.useEffect(() => {
    void run();
  }, [run]);
  return h(Modal, {
    open: true,
    onClose,
    title: t("preflight"),
    description: `${project.title} \xB7 ${interpolate(t("memberCount"), { count: plan?.memberCount ?? project.members?.length ?? 0 })}`,
    closeLabel: t("close"),
    // The wide card: a preflight lists skill paths and collision sources.
    className: "loom-editor"
  }, h(PreflightPanel, {
    plan,
    projectNote: project.note,
    accentColor: projectSilkColor(project.id),
    instructionMode: project.instructionMode,
    t,
    busy,
    failure,
    onRefresh: () => run(true),
    onEdit
  }));
}
function PanelSeatProbe({ usePanelInfo, onChange }) {
  const active = usePanelInfo((info) => (info?.activePanelId ?? null) !== null) === true;
  React.useEffect(() => {
    onChange(active);
  }, [active, onChange]);
  return null;
}
function SectionScrollerProbe({ useSectionScroller, onBind }) {
  const result = useSectionScroller();
  const bind = typeof result?.bindScrollerRef === "function" ? result.bindScrollerRef : void 0;
  React.useEffect(() => {
    onBind(bind);
    return () => onBind(void 0);
  }, [bind, onBind]);
  return null;
}
function createToolsCollapseAction(ctx, actionsRef) {
  const fallbackTranslate = localTranslate(ctx);
  return function ToolsCollapseAction(props) {
    const { children, wide, t: seatT } = props ?? {};
    const t = typeof seatT === "function" ? seatT : fallbackTranslate;
    const [collapsed, setCollapsed] = React.useState(
      () => readStorage(STORAGE_KEYS.toolsCollapsed, "false") === "true"
    );
    const [hasNav, setHasNav] = React.useState(false);
    React.useEffect(() => {
      if (typeof document === "undefined") return void 0;
      const findScrollport = () => document.querySelector("[data-sidebar-scrollport]");
      const findNav = (scrollport) => {
        if (!scrollport) return null;
        for (const child of scrollport.children) {
          if (child.tagName === "NAV") return child;
        }
        return null;
      };
      let observedScrollport = null;
      let observedNav = null;
      let scrollportObserver = null;
      let navObserver = null;
      let bodyObserver = null;
      const sync = () => {
        const scrollport = findScrollport();
        const nav = findNav(scrollport);
        const present = Boolean(nav && nav.children.length > 0);
        setHasNav(present);
        if (scrollport) {
          if (wide === true && collapsed && present) {
            scrollport.setAttribute("data-loom-tools-collapsed", "true");
          } else {
            scrollport.removeAttribute("data-loom-tools-collapsed");
          }
        }
        if (typeof MutationObserver === "function") {
          if (scrollport !== observedScrollport) {
            if (scrollportObserver) scrollportObserver.disconnect();
            observedScrollport = scrollport;
            if (scrollport) {
              if (bodyObserver) {
                bodyObserver.disconnect();
                bodyObserver = null;
              }
              scrollportObserver = new MutationObserver(sync);
              scrollportObserver.observe(scrollport, { childList: true });
            }
          }
          if (nav !== observedNav) {
            if (navObserver) navObserver.disconnect();
            observedNav = nav;
            if (nav) {
              navObserver = new MutationObserver(sync);
              navObserver.observe(nav, { childList: true });
            }
          }
        }
      };
      sync();
      if (typeof MutationObserver === "function" && !observedScrollport && document.body) {
        bodyObserver = new MutationObserver(sync);
        bodyObserver.observe(document.body, { childList: true });
      }
      return () => {
        if (scrollportObserver) scrollportObserver.disconnect();
        if (navObserver) navObserver.disconnect();
        if (bodyObserver) bodyObserver.disconnect();
        const current = findScrollport();
        if (current) current.removeAttribute("data-loom-tools-collapsed");
      };
    }, [wide, collapsed]);
    if (wide !== true) return children ?? null;
    const toggle = () => {
      setCollapsed((current) => {
        const next = !current;
        writeStorage(STORAGE_KEYS.toolsCollapsed, next ? "true" : "false");
        return next;
      });
    };
    const label = t(collapsed ? "pluginTools" : "collapsePluginTools");
    const toggleButton = h("button", {
      type: "button",
      className: "loom-tile-btn loom-tools-toggle",
      "aria-expanded": !collapsed,
      "aria-label": label,
      onClick: toggle
    }, ICON_APPS_ADD_15);
    const primaryNode = actionsRef !== void 0 ? h(
      "button",
      {
        type: "button",
        className: "loom-new-chat-cta",
        "aria-label": t("newChat"),
        onClick: () => {
          if (typeof actionsRef.startContextualNewSession === "function") {
            void actionsRef.startContextualNewSession();
          } else if (typeof actionsRef.startChat === "function") {
            actionsRef.selectChatsTab?.();
            void actionsRef.startChat();
          } else {
            ctx.get("uiWorkspace")?.startSession?.();
          }
        }
      },
      h(
        "span",
        { className: "loom-new-chat-cta-icon", "aria-hidden": "true" },
        ICON_NEW_CHAT_14
      ),
      h("span", { className: "loom-new-chat-cta-label" }, t("newChat"))
    ) : children;
    return h(
      React.Fragment,
      null,
      primaryNode,
      hasNav && (Tooltip ? h(Tooltip, { label, delayMs: 300, side: "bottom" }, toggleButton) : toggleButton)
    );
  };
}
var VALID_TABS = /* @__PURE__ */ new Set(["recent", "projects", "chats"]);
var RECENT_INITIAL_LIMIT = 24;
var CHATS_INITIAL_LIMIT = 30;
var LIST_PAGE_STEP = 40;
function stabilizeSet(prevRef, nextSet) {
  const prev = prevRef.current;
  if (prev && prev.size === nextSet.size) {
    let same = true;
    for (const value of nextSet) {
      if (!prev.has(value)) {
        same = false;
        break;
      }
    }
    if (same) return prev;
  }
  prevRef.current = nextSet;
  return nextSet;
}
function sameSessionsArray(prev, next) {
  if (prev === next) return true;
  if (!prev || !next || prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    if (prev[i] !== next[i]) return false;
  }
  return true;
}
function sameStringsArray(prev, next) {
  if (prev === next) return true;
  if (!prev || !next || prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    if (prev[i] !== next[i]) return false;
  }
  return true;
}
function stabilizeDerivedSections(prevRef, next) {
  const prev = prevRef.current;
  if (!prev) {
    prevRef.current = next;
    return next;
  }
  const prevProjByKey = new Map(prev.projectRows.map((row) => [row.key, row]));
  const projectRows = next.projectRows.map((row) => {
    const old = prevProjByKey.get(row.key);
    if (old && old.project === row.project && old.title === row.title && old.folders === row.folders && old.startWorkspaceId === row.startWorkspaceId && sameSessionsArray(old.sessions, row.sessions)) {
      return old;
    }
    return row;
  });
  const prevWsByKey = new Map(prev.workspaceRows.map((row) => [row.key, row]));
  const workspaceRows = next.workspaceRows.map((row) => {
    const old = prevWsByKey.get(row.key);
    if (old && old.title === row.title && old.startWorkspaceId === row.startWorkspaceId && sameStringsArray(old.claimedBy, row.claimedBy) && sameSessionsArray(old.sessions, row.sessions)) {
      return old;
    }
    return row;
  });
  const chatSessions = sameSessionsArray(prev.chatSessions, next.chatSessions) ? prev.chatSessions : next.chatSessions;
  const unchanged = projectRows.length === prev.projectRows.length && projectRows.every((row, i) => row === prev.projectRows[i]) && workspaceRows.length === prev.workspaceRows.length && workspaceRows.every((row, i) => row === prev.workspaceRows[i]) && chatSessions === prev.chatSessions && prev.current === next.current && prev.highlighted === next.highlighted;
  const stabilized = unchanged ? prev : {
    projectRows,
    workspaceRows,
    chatSessions,
    current: next.current,
    highlighted: next.highlighted
  };
  prevRef.current = stabilized;
  return stabilized;
}
var LoomSidebar = React.memo(function LoomSidebar2({
  projects,
  snapshot,
  sessionState,
  sessionBindings,
  panelActive,
  t,
  manifestReady = true,
  bindScrollerRef,
  jumpRequest,
  actionsRef,
  loomStore,
  hiddenWorkspaceIds,
  onOpenSession,
  onStartSession,
  onNewProject,
  onEditProject,
  onDeleteProject,
  onPreflightProject,
  onConvertWorkspace,
  onOpenOrganize,
  onOpenManageFolders,
  onRenameSession,
  onForkSession,
  onArchiveSession,
  onMigrateSession,
  onGraduateSession,
  onTogglePin,
  onAssignProject,
  onRenameWorkspace,
  onDeleteWorkspace,
  chatsCwd,
  chatMode = "scratch",
  chatRootPath,
  onNewChat,
  onSetChatsCwd,
  onChangeChatStorage,
  onManageTempFiles,
  onToggleChatMode,
  sandboxSessionIds,
  sandboxPaths,
  onAdvancedSearch,
  searchEntryLabel
}) {
  const [query, setQuery] = React.useState("");
  const [activeTab, setActiveTabState] = React.useState(() => {
    const saved = readStorage(STORAGE_KEYS.activeTab, "projects");
    if (saved === "workspaces") return "projects";
    return VALID_TABS.has(saved) ? saved : "projects";
  });
  const [collapsed, setCollapsed] = React.useState(() => readSetStorage(STORAGE_KEYS.collapsedGroups));
  const [expanded, setExpanded] = React.useState(() => readSetStorage(STORAGE_KEYS.expandedGroups));
  const [inactiveOpen, setInactiveOpen] = React.useState(false);
  const [bannerDismissed, setBannerDismissed] = React.useState(
    () => readStorage(STORAGE_KEYS.organizeBannerDismissed, "false") === "true"
  );
  const [recentLimit, setRecentLimit] = React.useState(RECENT_INITIAL_LIMIT);
  const [chatsLimit, setChatsLimit] = React.useState(CHATS_INITIAL_LIMIT);
  const [recentFilter, setRecentFilter] = React.useState("all");
  const [recentPinnedOnly, setRecentPinnedOnly] = React.useState(false);
  const [manageOpen, setManageOpen] = React.useState(false);
  const [hoveredRecentProject, setHoveredRecentProject] = React.useState(null);
  const [highlightedProjectKey, setHighlightedProjectKey] = React.useState(null);
  const derivedPrevRef = React.useRef(null);
  const pinnedPrevRef = React.useRef(null);
  const setActiveTab = React.useCallback((tab) => {
    setActiveTabState(tab);
    setManageOpen(false);
    setRecentLimit(RECENT_INITIAL_LIMIT);
    setChatsLimit(CHATS_INITIAL_LIMIT);
    writeStorage(STORAGE_KEYS.activeTab, tab);
  }, []);
  React.useEffect(() => {
    if (!actionsRef) return void 0;
    const selectChatsTab = () => setActiveTab("chats");
    actionsRef.selectChatsTab = selectChatsTab;
    return () => {
      if (actionsRef.selectChatsTab === selectChatsTab) actionsRef.selectChatsTab = null;
    };
  }, [actionsRef, setActiveTab]);
  React.useEffect(() => {
    if (!jumpRequest?.key) return void 0;
    const key = jumpRequest.key;
    setCollapsed((current) => {
      if (!current.has(key)) return current;
      const next = new Set(current);
      next.delete(key);
      writeSetStorage(STORAGE_KEYS.collapsedGroups, next);
      return next;
    });
    setActiveTab("projects");
    setHighlightedProjectKey(key);
    const timer = setTimeout(() => {
      setHighlightedProjectKey((cur) => cur === key ? null : cur);
    }, 1400);
    return () => clearTimeout(timer);
  }, [jumpRequest, setActiveTab]);
  const derived = React.useMemo(
    () => stabilizeDerivedSections(
      derivedPrevRef,
      deriveSections({ projects, snapshot, sessionState, sessionBindings, panelActive, hiddenWorkspaceIds })
    ),
    [projects, snapshot, sessionState, sessionBindings, panelActive, hiddenWorkspaceIds]
  );
  React.useEffect(() => {
    loomStore?.setState({ activeTab, currentSessionId: derived.current });
  }, [loomStore, activeTab, derived.current]);
  React.useEffect(() => {
    if (!actionsRef) return void 0;
    const startContextualNewSession = () => {
      const target = resolveContextualNewTarget({
        activeTab,
        derived,
        sessionBindings,
        sandboxWorkspaceIds: hiddenWorkspaceIds
      });
      if (target.kind === "project") {
        onStartSession(target.workspaceId, target.projectId);
        return;
      }
      if (target.kind === "workspace") {
        onStartSession(target.workspaceId, target.explicitStandalone ? null : void 0);
        return;
      }
      setActiveTab("chats");
      onNewChat?.();
    };
    actionsRef.startContextualNewSession = startContextualNewSession;
    return () => {
      if (actionsRef.startContextualNewSession === startContextualNewSession) {
        actionsRef.startContextualNewSession = null;
      }
    };
  }, [actionsRef, activeTab, derived, sessionBindings, hiddenWorkspaceIds, onStartSession, onNewChat, setActiveTab]);
  const pinnedIds = React.useMemo(
    () => stabilizeSet(pinnedPrevRef, new Set(snapshot && snapshot.pinnedSessionIds || [])),
    [snapshot?.pinnedSessionIds]
  );
  const workspaceTitleByPath = React.useMemo(() => {
    const map = /* @__PURE__ */ new Map();
    for (const ws of snapshot && snapshot.items || []) {
      if (typeof ws?.path === "string" && ws.path.length > 0) {
        map.set(ws.path, ws.title || ws.path);
      }
    }
    return map;
  }, [snapshot?.items]);
  const needle = query.trim().toLowerCase();
  const searched = needle !== "";
  const projectTabView = React.useMemo(
    () => activeTab === "projects" || searched ? partitionProjectTabEntries({
      projectRows: derived.projectRows,
      workspaceRows: derived.workspaceRows,
      pinnedIds,
      currentSessionId: derived.current,
      query
    }) : null,
    [activeTab, searched, derived.projectRows, derived.workspaceRows, pinnedIds, derived.current, query]
  );
  const projectsTabCount = React.useMemo(
    () => projectTabView ? searched ? projectTabView.totalMatchCount : projectTabView.visibleCount : countProjectTabEntries({
      projectRows: derived.projectRows,
      workspaceRows: derived.workspaceRows,
      pinnedIds,
      currentSessionId: derived.current
    }),
    [projectTabView, searched, derived.projectRows, derived.workspaceRows, pinnedIds, derived.current]
  );
  const unclaimedWorkspaces = React.useMemo(
    () => derived.workspaceRows.filter((row) => !Array.isArray(row.claimedBy) || row.claimedBy.length === 0),
    [derived.workspaceRows]
  );
  const allRecentSessions = React.useMemo(
    () => activeTab === "recent" || searched ? deriveRecentSessions({
      projectRows: derived.projectRows,
      workspaceRows: derived.workspaceRows,
      chatSessions: derived.chatSessions,
      snapshot
    }) : null,
    [activeTab, searched, derived.projectRows, derived.workspaceRows, derived.chatSessions, snapshot]
  );
  const recentTabBaseCount = React.useMemo(
    () => allRecentSessions ? allRecentSessions.length : countVisibleSessions(derived),
    [allRecentSessions, derived]
  );
  const recentSessions = React.useMemo(
    () => {
      if (!allRecentSessions) return [];
      if (needle === "") return allRecentSessions;
      return allRecentSessions.filter((summary) => String(summary.displayTitle ?? "").toLowerCase().includes(needle) || String(summary.projectTitle ?? "").toLowerCase().includes(needle) || String(summary.workspaceTitle ?? "").toLowerCase().includes(needle));
    },
    [allRecentSessions, needle]
  );
  const chatSessions = React.useMemo(
    () => {
      if (needle === "") return derived.chatSessions;
      return derived.chatSessions.filter((summary) => String(summary.displayTitle ?? "").toLowerCase().includes(needle));
    },
    [derived.chatSessions, needle]
  );
  const toggleCollapse = React.useCallback((key) => setCollapsed((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    writeSetStorage(STORAGE_KEYS.collapsedGroups, next);
    return next;
  }), []);
  const toggleExpand = React.useCallback((key) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    writeSetStorage(STORAGE_KEYS.expandedGroups, next);
    return next;
  }), []);
  const handleSilkFilter = React.useCallback((target) => {
    setRecentFilter((prev) => prev === target ? "all" : target);
    setRecentLimit(RECENT_INITIAL_LIMIT);
  }, []);
  const recentProjectPills = React.useMemo(() => {
    const seen = /* @__PURE__ */ new Map();
    let hasStandalone = false;
    for (const item of recentSessions) {
      if (item.projectId && item.projectTitle) {
        if (!seen.has(item.projectId)) {
          seen.set(item.projectId, {
            id: item.projectId,
            title: item.projectTitle,
            silkColor: projectSilkColor(item.projectId)
          });
        }
      } else {
        hasStandalone = true;
      }
    }
    return { projects: [...seen.values()].slice(0, 6), hasStandalone };
  }, [recentSessions]);
  const effectiveRecentFilter = React.useMemo(() => {
    if (recentFilter === "all") return "all";
    if (recentFilter === "__other__") return recentProjectPills.hasStandalone ? "__other__" : "all";
    return recentProjectPills.projects.some((p) => p.id === recentFilter) ? recentFilter : "all";
  }, [recentFilter, recentProjectPills]);
  const filteredRecentSessions = React.useMemo(() => {
    let list = recentSessions;
    if (effectiveRecentFilter === "__other__") list = list.filter((s) => !s.projectId);
    else if (effectiveRecentFilter !== "all") list = list.filter((s) => s.projectId === effectiveRecentFilter);
    if (recentPinnedOnly) list = list.filter((s) => s.pinned === true);
    return list;
  }, [recentSessions, effectiveRecentFilter, recentPinnedOnly]);
  const recentShown = React.useMemo(
    () => searched ? filteredRecentSessions : filteredRecentSessions.slice(0, recentLimit),
    [searched, filteredRecentSessions, recentLimit]
  );
  const recentWeftGroups = React.useMemo(
    () => activeTab === "recent" ? groupSessionsByWeft(recentShown) : [],
    [activeTab, recentShown]
  );
  const chatShown = React.useMemo(
    () => searched ? chatSessions : chatSessions.slice(0, chatsLimit),
    [searched, chatSessions, chatsLimit]
  );
  const chatWeftGroups = React.useMemo(
    () => activeTab === "chats" ? groupSessionsByWeft(chatShown) : [],
    [activeTab, chatShown]
  );
  const activeFilterProjectRow = React.useMemo(() => {
    if (effectiveRecentFilter === "all" || effectiveRecentFilter === "__other__") return null;
    return derived.projectRows.find((row) => row.project.id === effectiveRecentFilter) ?? null;
  }, [derived.projectRows, effectiveRecentFilter]);
  const collapsibleGroupKeys = React.useMemo(
    () => projectTabView ? projectTabView.mainItems.filter((item) => item.row.sessions.length > 0).map((item) => item.row.key) : [],
    [projectTabView]
  );
  const anyGroupExpanded = collapsibleGroupKeys.some((key) => !collapsed.has(key));
  const toggleCollapseAll = React.useCallback(() => {
    setCollapsed((current) => {
      const hasOpen = collapsibleGroupKeys.some((key) => !current.has(key));
      const next = new Set(current);
      for (const key of collapsibleGroupKeys) {
        if (hasOpen) next.add(key);
        else next.delete(key);
      }
      writeSetStorage(STORAGE_KEYS.collapsedGroups, next);
      return next;
    });
  }, [collapsibleGroupKeys]);
  const hasRecentFilters = effectiveRecentFilter !== "all" || recentPinnedOnly || searched;
  const tabs = [
    {
      id: "recent",
      label: t("sectionRecent"),
      count: activeTab === "recent" || searched ? filteredRecentSessions.length : recentTabBaseCount
    },
    {
      id: "projects",
      label: t("sectionProjects"),
      count: projectsTabCount
    },
    { id: "chats", label: t("sectionChats"), count: chatSessions.length }
  ];
  const activeTabIndex = Math.max(0, tabs.findIndex((item) => item.id === activeTab));
  const activeTabMeta = tabs.find((item) => item.id === activeTab) ?? tabs[0];
  const otherMatches = searched ? tabs.filter((item) => item.id !== activeTab && item.count > 0) : [];
  const renderProjectRow = (row) => h(LoomGroup, {
    key: row.key,
    row,
    kind: "project",
    silkColor: projectSilkColor(row.project.id),
    highlighted: highlightedProjectKey === row.key,
    isCollapsed: collapsed.has(row.key),
    isExpanded: expanded.has(row.key),
    onToggleCollapse: toggleCollapse,
    onToggleExpand: toggleExpand,
    onOpen: onOpenSession,
    onStartSession,
    onPreflightProject,
    onEditProject,
    onDeleteProject,
    onRename: onRenameSession,
    onFork: onForkSession,
    onArchive: onArchiveSession,
    onMigrate: onMigrateSession,
    onTogglePin,
    onAssignProject,
    pinnedIds,
    searched,
    workspaceTitleByPath,
    currentId: derived.highlighted,
    t
  });
  const renderWorkspaceRow = (row, standaloneTag = false) => h(LoomGroup, {
    key: row.key,
    row,
    kind: "workspace",
    standaloneTag,
    isCollapsed: collapsed.has(row.key),
    isExpanded: expanded.has(row.key),
    onToggleCollapse: toggleCollapse,
    onToggleExpand: toggleExpand,
    onOpen: onOpenSession,
    onStartSession,
    onConvertWorkspace,
    onRenameWorkspace,
    onDeleteWorkspace,
    onRename: onRenameSession,
    onFork: onForkSession,
    onArchive: onArchiveSession,
    onMigrate: onMigrateSession,
    onTogglePin,
    onAssignProject,
    pinnedIds,
    searched,
    workspaceTitleByPath,
    currentId: derived.highlighted,
    t
  });
  const manageLabel = activeTab === "projects" ? t("manageProjects") : activeTab === "chats" ? t("manageChats") : t("manageRecent");
  const manageItems = activeTab === "projects" ? [
    { type: "label", id: "grp-projects", text: t("manageGroupProjects") },
    { id: "newProject", label: t("newProject"), icon: h(IconPlusOutlineRegular, { size: 16 }) },
    { id: "organize", label: t("organizeExisting"), icon: h(IconLayersOutlineRegular, { size: 16 }) },
    { id: "manageFolders", label: t("manageFolders"), icon: h(IconFolderCloseRegular, { size: 16 }) },
    { type: "separator", id: "sep-projects-view" },
    { type: "label", id: "grp-view", text: t("manageGroupView") },
    {
      id: "toggleCollapseAll",
      label: t(anyGroupExpanded ? "collapseAllGroups" : "expandAllGroups"),
      icon: h(anyGroupExpanded ? IconChevronUpOutlineRegular : IconChevronDownOutlineRegular, { size: 16 }),
      disabled: collapsibleGroupKeys.length === 0
    }
  ] : activeTab === "chats" ? [
    { type: "label", id: "grp-chats", text: t("manageGroupChats") },
    { id: "newChat", label: t("newChat"), icon: h(IconPlusOutlineRegular, { size: 16 }) },
    { id: "changeStorage", label: t("changeChatStorage"), icon: h(IconFolderCloseRegular, { size: 16 }) },
    { id: "manageTemp", label: t("manageTempFiles"), icon: h(IconTrashOutlineRegular, { size: 16 }) },
    { type: "separator", id: "sep-chats-mode" },
    { type: "label", id: "grp-mode", text: t("manageGroupMode") },
    {
      id: "toggleMode",
      label: t(chatMode === "fixed" ? "switchToScratchMode" : "switchToFixedMode"),
      icon: h(IconSlidersTwoOutlineRegular, { size: 16 })
    },
    ...chatMode === "fixed" ? [
      { id: "set", label: t("setChatsFolder"), icon: h(IconEditOutlineRegular, null) },
      ...chatsCwd === void 0 ? [] : [{ id: "clear", label: t("clearChatsFolder"), icon: h(IconTrashOutlineRegular, null), danger: true }]
    ] : []
  ] : [
    { type: "label", id: "grp-recent", text: t("manageGroupRecent") },
    ...activeFilterProjectRow ? [{
      id: "newProjectSession",
      label: interpolate(t("newProjectSession"), { title: activeFilterProjectRow.title }),
      icon: h(IconPlusOutlineRegular, { size: 16 })
    }] : [],
    { id: "togglePinnedOnly", label: t("onlyPinnedSessions"), icon: h(IconChevronUpOutlineRegular, { size: 16 }) },
    { id: "resetFilters", label: t("resetFilters"), icon: h(IconCloseOutlineRegular, { size: 14 }), disabled: !hasRecentFilters },
    { type: "separator", id: "sep-recent-quick" },
    { type: "label", id: "grp-quick", text: t("manageGroupQuick") },
    { id: "newProject", label: t("newProject"), icon: h(IconPlusOutlineRegular, { size: 16 }) },
    { id: "manageFolders", label: t("manageFolders"), icon: h(IconFolderCloseRegular, { size: 16 }) },
    { id: "manageTemp", label: t("manageTempFiles"), icon: h(IconTrashOutlineRegular, { size: 16 }) }
  ];
  const handleManageSelect = (id) => {
    setManageOpen(false);
    if (id === "newProject" && onNewProject) onNewProject();
    if (id === "organize" && onOpenOrganize) onOpenOrganize();
    if (id === "manageFolders" && onOpenManageFolders) onOpenManageFolders();
    if (id === "toggleCollapseAll") toggleCollapseAll();
    if (id === "newChat" && onNewChat) onNewChat();
    if (id === "changeStorage" && onChangeChatStorage) onChangeChatStorage();
    if (id === "manageTemp" && onManageTempFiles) onManageTempFiles();
    if (id === "toggleMode" && onToggleChatMode) onToggleChatMode();
    if (id === "set" && onSetChatsCwd) onSetChatsCwd("pick");
    if (id === "clear" && onSetChatsCwd) onSetChatsCwd("clear");
    if (id === "newProjectSession" && activeFilterProjectRow && onStartSession) {
      onStartSession(activeFilterProjectRow.startWorkspaceId, activeFilterProjectRow.project.id);
    }
    if (id === "togglePinnedOnly") setRecentPinnedOnly((prev) => !prev);
    if (id === "resetFilters") {
      setRecentFilter("all");
      setRecentPinnedOnly(false);
      setQuery("");
    }
  };
  const renderActiveContent = () => {
    if (searched && activeTabMeta.count === 0) {
      if (otherMatches.length === 0) {
        return h("div", { className: "loom-empty-section" }, t("noMatches"));
      }
      return h(
        "div",
        { className: "loom-empty-section" },
        h("div", null, t("noMatchesInTab")),
        ...otherMatches.map((other) => h("button", {
          key: other.id,
          type: "button",
          className: "loom-switch-hint",
          onClick: () => setActiveTab(other.id)
        }, interpolate(t("switchToMatches"), { tab: other.label, count: other.count })))
      );
    }
    if (activeTab === "recent") {
      if (recentSessions.length === 0) {
        return h("div", { className: "loom-empty-section" }, t("recentEmpty"));
      }
      const hidden = searched ? 0 : Math.max(0, filteredRecentSessions.length - recentLimit);
      const canCollapseRecent = !searched && filteredRecentSessions.length > RECENT_INITIAL_LIMIT && hidden === 0;
      const showFilters = recentProjectPills.projects.length > 0;
      const hoverActive = effectiveRecentFilter === "all" && hoveredRecentProject !== null;
      return h(
        "div",
        { className: "loom-children-flat", onMouseLeave: () => setHoveredRecentProject(null) },
        showFilters && h(
          "div",
          { className: "loom-silk-filters", role: "toolbar" },
          h("button", {
            type: "button",
            className: effectiveRecentFilter === "all" ? "loom-silk-pill loom-silk-pill-active" : "loom-silk-pill",
            onClick: () => {
              setRecentFilter("all");
              setRecentLimit(RECENT_INITIAL_LIMIT);
            }
          }, t("filterAll")),
          ...recentProjectPills.projects.map((pill) => {
            const active = effectiveRecentFilter === pill.id;
            const echo = hoverActive && hoveredRecentProject === pill.id;
            return h(
              "button",
              {
                key: pill.id,
                type: "button",
                style: pill.silkColor ? { "--loom-silk": pill.silkColor } : void 0,
                className: [
                  "loom-silk-pill",
                  active ? "loom-silk-pill-active" : "",
                  echo ? "loom-silk-pill-echo" : ""
                ].filter(Boolean).join(" "),
                onClick: () => {
                  setRecentFilter((prev) => prev === pill.id ? "all" : pill.id);
                  setRecentLimit(RECENT_INITIAL_LIMIT);
                }
              },
              h("span", { className: "loom-silk-dot", "aria-hidden": "true" }),
              h("span", null, pill.title)
            );
          }),
          recentProjectPills.hasStandalone && h("button", {
            type: "button",
            className: effectiveRecentFilter === "__other__" ? "loom-silk-pill loom-silk-pill-active" : "loom-silk-pill",
            onClick: () => {
              setRecentFilter((prev) => prev === "__other__" ? "all" : "__other__");
              setRecentLimit(RECENT_INITIAL_LIMIT);
            }
          }, t("filterOther"))
        ),
        recentPinnedOnly && h("div", { className: "loom-pinned-banner" }, t("pinnedOnlyActive")),
        ...recentWeftGroups.map((group) => h(
          React.Fragment,
          { key: group.key },
          h("div", { className: "loom-weft-divider" }, t(group.labelKey)),
          ...group.items.map((summary) => {
            const silkColor = projectSilkColor(summary.projectId);
            const originLabel = summary.projectTitle || summary.workspaceTitle || t("sectionChats");
            const tooltipHint = summary.projectTitle && summary.workspaceTitle ? `${summary.projectTitle} \xB7 ${summary.workspaceTitle}` : originLabel;
            const isLinked = hoverActive && summary.projectId === hoveredRecentProject;
            const isSoftDim = hoverActive && summary.projectId !== hoveredRecentProject;
            const filterTarget = summary.projectId || "__other__";
            const isSandbox = sandboxSessionIds && sandboxSessionIds.has(summary.id) || sandboxPaths && typeof summary.cwd === "string" && sandboxPaths.has(comparablePath(summary.cwd));
            return h(SessionRow, {
              key: summary.id,
              summary,
              current: summary.id === derived.highlighted,
              pinned: summary.pinned === true,
              tooltipHint,
              showSilk: true,
              silkColor,
              originLabel,
              linked: isLinked,
              softDim: isSoftDim,
              silkFilterTarget: filterTarget,
              onSilkFilter: handleSilkFilter,
              onHoverProject: setHoveredRecentProject,
              onOpen: onOpenSession,
              onRename: onRenameSession,
              onFork: onForkSession,
              onArchive: onArchiveSession,
              onMigrate: onMigrateSession,
              onGraduate: isSandbox ? onGraduateSession : void 0,
              onTogglePin,
              onAssignProject,
              t
            });
          })
        )),
        (hidden > 0 || canCollapseRecent) && h("button", {
          type: "button",
          className: "loom-more",
          onClick: () => setRecentLimit((prev) => hidden > 0 ? prev + LIST_PAGE_STEP : RECENT_INITIAL_LIMIT)
        }, hidden > 0 ? interpolate(t("showMore"), { count: hidden }) : t("showLess"))
      );
    }
    if (activeTab === "projects") {
      const showOrganizeBanner = !searched && manifestReady && projects.length === 0 && unclaimedWorkspaces.length > 0 && !bannerDismissed;
      const mainItems = projectTabView?.mainItems ?? [];
      const inactiveWorkspaces = projectTabView?.inactiveWorkspaces ?? [];
      const hasMain = mainItems.length > 0;
      const hasInactive = !searched && inactiveWorkspaces.length > 0;
      if (!hasMain && !hasInactive) {
        return h("div", { className: "loom-empty-section" }, t("noMatchingProjectsOrFolders"));
      }
      const renderEntry = (item) => item.kind === "project" ? renderProjectRow(item.row) : renderWorkspaceRow(item.row, item.standaloneTag);
      return h(
        React.Fragment,
        null,
        showOrganizeBanner && h(
          "div",
          { className: "loom-organize-banner" },
          h(
            "div",
            { className: "loom-organize-banner-text" },
            interpolate(t("organizeBannerText"), { count: unclaimedWorkspaces.length })
          ),
          h(
            "div",
            { className: "loom-organize-banner-actions" },
            h(Button, {
              variant: "primary",
              size: "sm",
              onClick: () => {
                if (onOpenOrganize) onOpenOrganize();
              }
            }, t("organizeBannerAction")),
            h(Button, {
              variant: "ghost",
              size: "sm",
              onClick: () => {
                setBannerDismissed(true);
                writeStorage(STORAGE_KEYS.organizeBannerDismissed, "true");
              }
            }, t("organizeBannerDismiss"))
          )
        ),
        ...mainItems.map(renderEntry),
        hasInactive && h(
          React.Fragment,
          null,
          h(
            "button",
            {
              type: "button",
              className: "loom-bucket-toggle loom-inactive-toggle",
              "aria-expanded": inactiveOpen,
              onClick: () => setInactiveOpen((prev) => !prev)
            },
            h("span", null, `${t("inactiveFolders")} \xB7 ${inactiveWorkspaces.length}`),
            h("span", {
              className: inactiveOpen ? "loom-bucket-chevron" : "loom-bucket-chevron loom-bucket-chevron-closed",
              "aria-hidden": "true"
            }, ICON_CHEVRON_DOWN_11)
          ),
          inactiveOpen && inactiveWorkspaces.map(renderEntry)
        )
      );
    }
    if (chatSessions.length === 0) {
      const storageLabel = chatMode === "fixed" ? chatsCwd === void 0 ? t("chatsFolderHint") : `${t("chatsFolder")}\uFF1A${chatsCwd}` : `${t("chatStorageRoot")}\uFF1A${chatsCwd || chatRootPath || t("chatDefaultSandboxRoot")}`;
      return h(
        "div",
        { className: "loom-chat-empty" },
        h("div", null, t("noChats")),
        h("div", { className: "loom-chat-empty-path" }, storageLabel),
        onChangeChatStorage && h("button", {
          type: "button",
          className: "loom-chat-empty-link",
          onClick: onChangeChatStorage
        }, t("changeChatStorageShort"))
      );
    }
    const chatHidden = searched ? 0 : Math.max(0, chatSessions.length - chatsLimit);
    const canCollapseChats = !searched && chatSessions.length > CHATS_INITIAL_LIMIT && chatHidden === 0;
    return h(
      "div",
      { className: "loom-children-flat" },
      ...chatWeftGroups.map((group) => h(
        React.Fragment,
        { key: group.key },
        h("div", { className: "loom-weft-divider" }, t(group.labelKey)),
        ...group.items.map((summary) => h(SessionRow, {
          key: summary.id,
          summary,
          current: summary.id === derived.highlighted,
          pinned: pinnedIds.has(summary.id),
          onOpen: onOpenSession,
          onRename: onRenameSession,
          onFork: onForkSession,
          onArchive: onArchiveSession,
          onMigrate: onMigrateSession,
          onGraduate: onGraduateSession,
          onTogglePin,
          onAssignProject,
          t
        }))
      )),
      (chatHidden > 0 || canCollapseChats) && h("button", {
        type: "button",
        className: "loom-more",
        onClick: () => setChatsLimit((prev) => chatHidden > 0 ? prev + LIST_PAGE_STEP : CHATS_INITIAL_LIMIT)
      }, chatHidden > 0 ? interpolate(t("showMore"), { count: chatHidden }) : t("showLess"))
    );
  };
  const advSearchButton = onAdvancedSearch && h("button", {
    type: "button",
    className: "loom-tile-btn loom-adv-btn",
    disabled: !manifestReady,
    "aria-label": searchEntryLabel,
    onClick: () => onAdvancedSearch(query, derived.projectRows.filter((row) => row.sessions.some((session) => session.id === derived.current)).map((row) => row.project.id))
  }, ICON_SLIDERS_OR_SEARCH);
  const manageButton = h("button", {
    type: "button",
    className: "loom-tile-btn loom-manage-btn",
    "aria-expanded": manageOpen,
    "aria-haspopup": "menu",
    "aria-label": manageLabel,
    onClick: (event) => {
      event.stopPropagation();
      setManageOpen((prev) => !prev);
    }
  }, h(
    "span",
    { className: "loom-gear-icon", "aria-hidden": "true" },
    ICON_SETTINGS_15
  ));
  return h(
    "div",
    { className: "loom-sidebar" },
    h(
      "div",
      { className: "loom-sidebar-top" },
      h(
        "div",
        { className: onAdvancedSearch ? "loom-search-row" : "loom-search-row loom-search-row-solo" },
        h(
          "div",
          { className: "loom-search" },
          h("span", { className: "loom-search-icon" }, ICON_SEARCH_14),
          h("input", {
            type: "search",
            className: "loom-search-input",
            value: query,
            placeholder: t("searchPlaceholder"),
            "aria-label": t("searchPlaceholder"),
            onChange: (event) => {
              setQuery(event.target.value);
              setRecentLimit(RECENT_INITIAL_LIMIT);
              setChatsLimit(CHATS_INITIAL_LIMIT);
            },
            onKeyDown: (event) => {
              if (event.key === "Escape") setQuery("");
            }
          }),
          query.length > 0 && h("button", {
            type: "button",
            className: "loom-search-clear",
            "aria-label": t("clearSearch"),
            onClick: () => setQuery("")
          }, ICON_CLOSE_12)
        ),
        advSearchButton && (Tooltip ? h(Tooltip, { label: searchEntryLabel, delayMs: 300, side: "bottom" }, advSearchButton) : advSearchButton)
      ),
      h(
        "div",
        { className: "loom-tabs-row" },
        h(
          "div",
          {
            className: "loom-tabs",
            role: "tablist",
            style: { "--loom-tab-idx": activeTabIndex }
          },
          h("span", { className: "loom-tab-thumb", "aria-hidden": "true" }),
          tabs.map((tab) => {
            const active = tab.id === activeTab;
            return h("button", {
              key: tab.id,
              type: "button",
              role: "tab",
              "aria-selected": active,
              className: active ? "loom-tab loom-tab-active" : "loom-tab",
              title: `${tab.label} (${tab.count})`,
              onClick: () => setActiveTab(tab.id)
            }, tab.label);
          })
        ),
        h(Menu, {
          open: manageOpen,
          onClose: () => setManageOpen(false),
          items: manageItems,
          selectedIds: activeTab === "recent" && recentPinnedOnly ? ["togglePinnedOnly"] : void 0,
          onSelect: handleManageSelect,
          align: "end",
          side: "bottom",
          portal: true,
          closeOnPointerLeave: false,
          anchor: Tooltip && !manageOpen ? h(Tooltip, { label: manageLabel, delayMs: 300, side: "bottom" }, manageButton) : manageButton
        })
      )
    ),
    h("div", {
      className: "loom-sidebar-scroll",
      role: "tabpanel",
      ref: bindScrollerRef
    }, renderActiveContent())
  );
});
function QuickOrganizeModal({
  workspaces = [],
  projects = [],
  snapshot,
  sessionState,
  sessionBindings,
  onConvertEach,
  onMergeSelected,
  onClose,
  t
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const rows = React.useMemo(() => {
    const claimedIds = /* @__PURE__ */ new Set();
    for (const proj of projects || []) {
      for (const member of proj?.members || []) {
        if (typeof member?.workspaceId === "string") claimedIds.add(member.workspaceId);
      }
    }
    const archived = new Set(snapshot && snapshot.archivedSessionIds || []);
    const byId = sessionState && sessionState.byId || {};
    const list = [];
    for (const ws of workspaces || []) {
      if (claimedIds.has(ws.workspaceId)) continue;
      const sessionIds = collectWorkspaceSessionIds(ws, sessionState, archived);
      let latestAt = -1;
      for (const id of sessionIds) {
        const ts = byId[id]?.updatedAt;
        if (typeof ts === "number" && ts > latestAt) latestAt = ts;
      }
      const legacyIds = legacyStandaloneSessionIds([ws.workspaceId], {
        snapshot,
        sessionState,
        sessionBindings,
        projects
      });
      list.push({
        workspace: ws,
        workspaceId: ws.workspaceId,
        title: ws.title || folderBaseName(ws.path) || ws.workspaceId,
        path: ws.path || "",
        sessionCount: sessionIds.length,
        latestAt,
        legacyIds
      });
    }
    return list.sort((a, b) => {
      if (b.latestAt !== a.latestAt) return b.latestAt - a.latestAt;
      return String(a.title).localeCompare(String(b.title));
    });
  }, [workspaces, projects, snapshot, sessionState, sessionBindings]);
  const [selectedIds, setSelectedIds] = React.useState(() => new Set(rows.map((row) => row.workspaceId)));
  const toggle = (workspaceId) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(workspaceId)) next.delete(workspaceId);
      else next.add(workspaceId);
      return next;
    });
    setError("");
  };
  const selectedRows = rows.filter((row) => selectedIds.has(row.workspaceId));
  const convertEach = () => {
    if (busy || selectedRows.length === 0) return;
    setBusy(true);
    setError("");
    Promise.resolve(onConvertEach(selectedRows)).then((outcome) => {
      if (outcome === false || outcome?.ok === false) {
        setError(outcome?.error || interpolate(t("saveFailed"), { message: "unknown error" }));
        return;
      }
      onClose();
    }).catch((cause) => {
      setError(interpolate(t("saveFailed"), { message: cause?.message ?? String(cause) }));
    }).finally(() => setBusy(false));
  };
  const mergeSelected = () => {
    if (busy || selectedRows.length === 0) return;
    onMergeSelected(selectedRows);
  };
  return h(
    Modal,
    {
      open: true,
      onClose: busy ? () => {
      } : onClose,
      title: t("organizeTitle"),
      description: t("organizeDescription"),
      closeLabel: t("cancel"),
      className: "loom-editor",
      footer: h(
        React.Fragment,
        null,
        h(Button, { variant: "outline", disabled: busy, onClick: onClose }, t("cancel")),
        h(Button, {
          variant: "outline",
          disabled: busy || selectedRows.length === 0,
          onClick: mergeSelected
        }, t("organizeMergeIntoOne")),
        h(Button, {
          variant: "primary",
          disabled: busy || selectedRows.length === 0,
          onClick: convertEach
        }, busy ? t("saving") : t("organizeConvertEach"))
      )
    },
    rows.length === 0 ? h("div", { className: "loom-muted" }, t("organizeEmpty")) : h(
      React.Fragment,
      null,
      h(
        "div",
        { className: "loom-organize-toolbar" },
        h("span", null, interpolate(t("organizeSelectedCount"), { count: selectedRows.length })),
        h(
          "span",
          { className: "loom-organize-toolbar-btns" },
          h(Button, {
            variant: "ghost",
            size: "sm",
            onClick: () => setSelectedIds(new Set(rows.map((row) => row.workspaceId)))
          }, t("organizeSelectAll")),
          h(Button, {
            variant: "ghost",
            size: "sm",
            onClick: () => setSelectedIds(/* @__PURE__ */ new Set())
          }, t("organizeSelectNone"))
        )
      ),
      h(
        "div",
        { className: "loom-picker" },
        rows.map((row) => {
          const checked = selectedIds.has(row.workspaceId);
          const relative = row.latestAt > 0 ? interpolate(t("organizeLastActive"), { time: sessionTime({ updatedAt: row.latestAt }, t) }) : t("noActiveActivity");
          return h(
            "div",
            {
              key: row.workspaceId,
              className: "loom-pick",
              onClick: () => toggle(row.workspaceId)
            },
            h("input", {
              type: "checkbox",
              checked,
              onClick: (event) => event.stopPropagation(),
              onChange: () => toggle(row.workspaceId)
            }),
            h(
              "span",
              { className: "loom-pick-text" },
              h(
                "span",
                { className: "loom-pick-name" },
                h("span", { className: "loom-pick-title", title: row.title }, row.title),
                h(
                  "span",
                  { className: "loom-organize-meta" },
                  `${interpolate(t("organizeSessionCount"), { count: row.sessionCount })} \xB7 ${relative}`
                )
              ),
              h("span", { className: "loom-pick-path", title: row.path }, row.path)
            )
          );
        })
      )
    ),
    error.length > 0 && h("div", { className: "loom-warn-note" }, error)
  );
}
function ManageFoldersModal({
  snapshot,
  projects = [],
  sessionState,
  open = true,
  onJumpToProject,
  onRenameWorkspace,
  onDeleteWorkspace,
  onClose,
  t
}) {
  const items = snapshot?.items ?? [];
  const archived = React.useMemo(
    () => new Set(snapshot && snapshot.archivedSessionIds || []),
    [snapshot]
  );
  const claimsByWs = React.useMemo(() => {
    const map = /* @__PURE__ */ new Map();
    for (const proj of projects || []) {
      const entry = {
        id: proj.id,
        key: proj.id,
        title: proj.title || proj.id,
        silkColor: projectSilkColor(proj.id)
      };
      for (const member of proj?.members || []) {
        if (typeof member?.workspaceId !== "string") continue;
        const list = map.get(member.workspaceId) || [];
        list.push(entry);
        map.set(member.workspaceId, list);
      }
    }
    return map;
  }, [projects]);
  return h(
    Modal,
    {
      open,
      onClose: open ? onClose : () => {
      },
      title: t("manageFoldersTitle"),
      description: t("manageFoldersDescription"),
      closeLabel: t("close"),
      className: "loom-editor",
      footer: h(Button, { variant: "outline", onClick: onClose }, t("close"))
    },
    items.length === 0 ? h("div", { className: "loom-muted" }, t("manageFoldersEmpty")) : h(
      "div",
      { className: "loom-manage-list" },
      items.map((ws) => {
        const claims = claimsByWs.get(ws.workspaceId) || [];
        const sessionCount = collectWorkspaceSessionIds(ws, sessionState, archived).length;
        const isMissing = ws.missing === true || typeof ws.status === "string" && ws.status !== "ready" && ws.status !== "ok";
        const isUnclaimed = claims.length === 0;
        const isZero = sessionCount === 0;
        const title = ws.title || folderBaseName(ws.path) || ws.workspaceId;
        return h(
          "div",
          { key: ws.workspaceId, className: "loom-manage-row" },
          h(
            "div",
            { className: "loom-manage-head" },
            h(
              "div",
              { className: "loom-manage-title-wrap" },
              h("span", { className: "loom-manage-title" }, title),
              h(
                "span",
                { className: "loom-manage-tags" },
                isMissing && h("span", { className: "loom-manage-tag loom-manage-tag-warn" }, t("folderStatusMissing")),
                (isUnclaimed || isZero) && h(
                  "span",
                  { className: "loom-manage-meta-inline" },
                  [
                    isUnclaimed ? t("folderStatusUnclaimed") : null,
                    isZero ? t("folderStatusZeroSessions") : null
                  ].filter(Boolean).join(" \xB7 ")
                )
              )
            ),
            h(
              "div",
              { className: "loom-manage-actions" },
              h(Button, {
                variant: "ghost",
                size: "sm",
                onClick: () => onRenameWorkspace(ws.workspaceId, title)
              }, t("rename")),
              h(Button, {
                variant: "outline",
                size: "sm",
                onClick: () => onDeleteWorkspace(ws.workspaceId)
              }, t("removeFolder"))
            )
          ),
          ws.path && h("div", { className: "loom-manage-path", title: ws.path }, ws.path),
          h(
            "div",
            { className: "loom-manage-foot" },
            h(
              "div",
              { className: "loom-manage-claims" },
              claims.length === 0 ? h("span", { className: "loom-muted" }, t("folderNoClaims")) : claims.map((proj) => h(
                "button",
                {
                  key: proj.id,
                  type: "button",
                  className: "loom-claimed-pill",
                  style: proj.silkColor ? { "--loom-silk": proj.silkColor } : void 0,
                  title: interpolate(t("jumpToProject"), { title: proj.title }),
                  onClick: () => {
                    onClose();
                    if (onJumpToProject) onJumpToProject(proj);
                  }
                },
                h("span", { className: "loom-silk-dot", "aria-hidden": "true" }),
                h("span", { className: "loom-claimed-pill-label" }, proj.title)
              ))
            )
          )
        );
      })
    )
  );
}
function ChatStorageModal({
  currentRoot = "",
  defaultRoot = "",
  open = true,
  onPickFolder,
  bridge,
  t,
  onMigrated,
  onClose
}) {
  const [targetRoot, setTargetRoot] = React.useState("");
  const [createSubfolder, setCreateSubfolder] = React.useState(false);
  const [plan, setPlan] = React.useState(void 0);
  const [busy, setBusy] = React.useState(false);
  const [migrating, setMigrating] = React.useState(false);
  const [error, setError] = React.useState("");
  const [result, setResult] = React.useState(void 0);
  const [migrateActive, setMigrateActive] = React.useState(true);
  const [skipCaches, setSkipCaches] = React.useState(true);
  const [cleanupArchived, setCleanupArchived] = React.useState(false);
  const runPlan = React.useCallback(async (root, withSub) => {
    setBusy(true);
    setError("");
    setPlan(void 0);
    try {
      const value = await bridge.planChatStorageMigration({ targetRoot: root, createSubfolder: withSub });
      setPlan(value);
      setCreateSubfolder(withSub);
    } catch (cause) {
      setError(String(cause?.message ?? cause));
    } finally {
      setBusy(false);
    }
  }, [bridge]);
  const handlePick = async () => {
    if (typeof onPickFolder !== "function" || busy || migrating) return;
    setError("");
    try {
      const picked = await onPickFolder();
      if (!picked || picked.cancelled === true) return;
      if (picked.unavailable === true) {
        setError(t("pickFolderUnavailable"));
        return;
      }
      if (typeof picked.path !== "string" || picked.path.trim().length === 0) return;
      const next = picked.path.trim();
      setTargetRoot(next);
      setResult(void 0);
      await runPlan(next, false);
    } catch (cause) {
      setError(String(cause?.message ?? cause));
    }
  };
  const confirm = async () => {
    if (plan?.valid !== true || migrating) return;
    setMigrating(true);
    setError("");
    try {
      const res = await bridge.migrateChatStorage({
        targetRoot,
        createSubfolder,
        migrateActive,
        skipCaches,
        cleanupArchived
      });
      setResult(res);
      if (typeof onMigrated === "function") await onMigrated(res);
    } catch (cause) {
      setError(String(cause?.message ?? cause));
    } finally {
      setMigrating(false);
    }
  };
  const invalidReason = () => {
    if (!plan || plan.valid !== false) return "";
    if (plan.code === "overlaps-workspace") return t("chatStorageErrorOverlap");
    if (plan.code === "nested-root") return t("chatStorageErrorNested");
    if (plan.code === "same-root") return t("chatStorageErrorSame");
    if (plan.code === "not-empty") return t("chatStorageNotEmpty");
    return interpolate(t("chatStorageErrorInvalid"), { message: plan.message || plan.code || "" });
  };
  return h(
    Modal,
    {
      open,
      onClose: open && !migrating ? onClose : () => {
      },
      title: result ? t("chatStorageDoneTitle") : t("chatStorageTitle"),
      description: result ? void 0 : t("chatStorageDescription"),
      closeLabel: t("close"),
      className: "loom-editor",
      footer: result ? h(Button, { variant: "primary", onClick: onClose }, t("close")) : h(
        React.Fragment,
        null,
        h(Button, { variant: "outline", disabled: migrating, onClick: onClose }, t("cancel")),
        h(Button, {
          variant: "primary",
          disabled: plan?.valid !== true || busy || migrating,
          onClick: () => {
            void confirm();
          }
        }, migrating ? t("chatStorageMigrating") : t("chatStorageConfirm"))
      )
    },
    result ? h(
      "div",
      { className: "loom-storage-box" },
      h("div", null, interpolate(t("chatStorageDoneSummary"), {
        active: result.migratedActive ?? 0,
        archived: result.migratedArchived ?? 0,
        cleaned: result.cleanedArchived ?? 0,
        freed: formatBytes(result.freedBytes ?? 0)
      })),
      result.targetRoot && h("div", { className: "loom-storage-path" }, result.targetRoot),
      Array.isArray(result.skipped) && result.skipped.length > 0 && h("div", { className: "loom-muted" }, interpolate(t("chatStorageDoneSkipped"), { count: result.skipped.length })),
      Array.isArray(result.failed) && result.failed.length > 0 && h("div", { className: "loom-warn" }, interpolate(t("chatStorageDoneFailed"), { count: result.failed.length }))
    ) : h(
      "div",
      { className: "loom-storage-box" },
      h(
        "div",
        { className: "loom-field" },
        h("span", { className: "loom-field-label" }, t("chatStorageCurrent")),
        h("div", { className: "loom-storage-path" }, currentRoot || defaultRoot || t("chatDefaultSandboxRoot"))
      ),
      h(
        "div",
        { className: "loom-field" },
        h(
          "div",
          { className: "loom-storage-row" },
          h("span", { className: "loom-field-label" }, t("chatStorageTarget")),
          h(Button, {
            variant: "outline",
            size: "sm",
            disabled: busy || migrating,
            onClick: () => {
              void handlePick();
            }
          }, t("chatStoragePick"))
        ),
        targetRoot && h("div", { className: "loom-storage-path" }, plan?.targetRoot || targetRoot)
      ),
      busy && h("div", { className: "loom-muted", role: "status" }, t("running")),
      plan && plan.valid === false && plan.code === "not-empty" && plan.suggestedSubfolder && h(
        "div",
        { className: "loom-preflight-callout loom-preflight-callout-warn" },
        h("div", null, t("chatStorageNotEmpty")),
        h("div", { className: "loom-storage-path" }, interpolate(t("chatStorageSuggested"), { path: plan.suggestedSubfolder })),
        h(
          "div",
          { className: "loom-organize-banner-actions", style: { marginTop: "8px" } },
          h(Button, {
            variant: "primary",
            size: "sm",
            disabled: busy,
            onClick: () => {
              void runPlan(targetRoot, true);
            }
          }, t("chatStorageUseSubfolder")),
          h(Button, {
            variant: "outline",
            size: "sm",
            disabled: busy,
            onClick: () => {
              void handlePick();
            }
          }, t("chatStorageRepick"))
        )
      ),
      plan && plan.valid === false && !(plan.code === "not-empty" && plan.suggestedSubfolder) && h("div", { className: "loom-warn", role: "alert" }, invalidReason()),
      plan && plan.valid === true && h(
        "div",
        { className: "loom-plan" },
        h("div", { className: "loom-field-label" }, t("chatStoragePlanTitle")),
        h(
          "ul",
          { className: "loom-plan-list" },
          h("li", null, interpolate(t("chatStoragePlanActive"), {
            count: plan.activeCount ?? 0,
            size: formatBytes(plan.activeBytes ?? 0)
          })),
          h("li", null, interpolate(t("chatStoragePlanArchived"), {
            count: plan.archivedCount ?? 0,
            size: formatBytes(plan.archivedBytes ?? 0)
          })),
          plan.hasCaches && h("li", null, interpolate(t("chatStoragePlanCaches"), {
            size: formatBytes(plan.cacheBytes ?? 0)
          })),
          ((plan.runningCount ?? 0) > 0 || (plan.noTurnCount ?? 0) > 0) && h("li", null, interpolate(t("chatStoragePlanSkipped"), {
            running: plan.runningCount ?? 0,
            noTurn: plan.noTurnCount ?? 0
          }))
        ),
        h(
          "div",
          { className: "loom-check-list" },
          (plan.activeCount ?? 0) > 0 && h(
            "label",
            { className: "loom-check-row" },
            h("input", {
              type: "checkbox",
              checked: migrateActive,
              onChange: (event) => setMigrateActive(event.target.checked)
            }),
            h("span", null, interpolate(t("chatStorageOptMigrateActive"), {
              count: plan.activeCount ?? 0,
              size: formatBytes(plan.activeBytes ?? 0)
            }))
          ),
          plan.hasCaches && h(
            "label",
            { className: "loom-check-row" },
            h("input", {
              type: "checkbox",
              checked: skipCaches,
              onChange: (event) => setSkipCaches(event.target.checked)
            }),
            h("span", null, interpolate(t("chatStorageOptSkipCaches"), {
              size: formatBytes(plan.cacheBytes ?? 0)
            }))
          ),
          (plan.archivedCount ?? 0) > 0 && h(
            "label",
            { className: "loom-check-row" },
            h("input", {
              type: "checkbox",
              checked: cleanupArchived,
              onChange: (event) => setCleanupArchived(event.target.checked)
            }),
            h("span", null, interpolate(t("chatStorageOptCleanupArchived"), {
              count: plan.archivedCount ?? 0,
              size: formatBytes(plan.archivedBytes ?? 0)
            }))
          )
        )
      ),
      error.length > 0 && h("div", { className: "loom-warn", role: "alert" }, error)
    )
  );
}
function GraduateChatModal({
  sessionId,
  sessionTitle,
  projects = [],
  snapshot,
  selectedProjectId,
  open = true,
  bridge,
  t,
  onCreateProject,
  onGraduated,
  onOpenSession,
  onClose
}) {
  const [targetProjectId, setTargetProjectId] = React.useState(
    selectedProjectId || projects[0]?.id || ""
  );
  React.useEffect(() => {
    if (selectedProjectId) setTargetProjectId(selectedProjectId);
    else if (!targetProjectId && projects.length > 0) setTargetProjectId(projects[0].id);
  }, [selectedProjectId, projects]);
  const targetProject = React.useMemo(
    () => (projects ?? []).find((item) => item.id === targetProjectId),
    [projects, targetProjectId]
  );
  const wsById = React.useMemo(
    () => new Map((snapshot?.items ?? []).map((ws) => [ws.workspaceId, ws])),
    [snapshot]
  );
  const writableMembers = React.useMemo(
    () => (targetProject?.members ?? []).filter((member) => member.role !== "readonly").map((member) => ({ member, ws: wsById.get(member.workspaceId) })).filter((entry) => entry.ws !== void 0),
    [targetProject, wsById]
  );
  const isAllReadonly = targetProject !== void 0 && writableMembers.length === 0;
  const preferredWritableId = React.useMemo(() => {
    if (writableMembers.length === 0) {
      return targetProject?.defaultWorkspaceId || targetProject?.members?.[0]?.workspaceId || "";
    }
    const def = writableMembers.find((entry) => entry.member.workspaceId === targetProject?.defaultWorkspaceId);
    return (def ?? writableMembers[0]).member.workspaceId;
  }, [writableMembers, targetProject]);
  const [targetWorkspaceId, setTargetWorkspaceId] = React.useState(preferredWritableId);
  React.useEffect(() => {
    setTargetWorkspaceId((prev) => writableMembers.some((entry) => entry.member.workspaceId === prev) ? prev : preferredWritableId);
  }, [writableMembers, preferredWritableId]);
  const [targetSubdir, setTargetSubdir] = React.useState("");
  const [plan, setPlan] = React.useState(void 0);
  const [selectedFiles, setSelectedFiles] = React.useState(() => /* @__PURE__ */ new Set());
  const [noiseOpen, setNoiseOpen] = React.useState(false);
  const [conflictStrategy, setConflictStrategy] = React.useState("rename");
  const [fileAction, setFileAction] = React.useState("move");
  const [busy, setBusy] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState("");
  const [result, setResult] = React.useState(void 0);
  React.useEffect(() => {
    let live = true;
    if (!sessionId || !targetProjectId || !targetWorkspaceId) {
      setPlan(void 0);
      return () => {
        live = false;
      };
    }
    setBusy(true);
    setError("");
    bridge.planChatGraduation({
      sessionId,
      targetProjectId,
      targetWorkspaceId,
      targetSubdir
    }).then((value) => {
      if (!live) return;
      setPlan(value);
      const files2 = Array.isArray(value?.files) ? value.files : [];
      setSelectedFiles(new Set(files2.map((file) => file.relativePath ?? file.path).filter(Boolean)));
    }).catch((cause) => {
      if (live) setError(String(cause?.message ?? cause));
    }).finally(() => {
      if (live) setBusy(false);
    });
    return () => {
      live = false;
    };
  }, [bridge, sessionId, targetProjectId, targetWorkspaceId, targetSubdir]);
  const files = Array.isArray(plan?.files) ? plan.files : [];
  const hasFiles = !isAllReadonly && files.length > 0;
  const hasConflict = hasFiles && files.some((file) => file.conflict === true && selectedFiles.has(file.relativePath ?? file.path));
  const noiseInfo = summarizeNoiseDirs(plan?.noiseSummary);
  const toggleFile = (rel) => {
    setSelectedFiles((current) => {
      const next = new Set(current);
      if (next.has(rel)) next.delete(rel);
      else next.add(rel);
      return next;
    });
  };
  const confirm = async () => {
    if (!targetProjectId || !targetWorkspaceId || submitting || plan?.subdirError) return;
    setSubmitting(true);
    setError("");
    try {
      const effectiveFileAction = isAllReadonly || files.length > 0 && selectedFiles.size === 0 ? "copy" : fileAction;
      const res = await bridge.graduateChatToProject({
        sessionId,
        targetProjectId,
        targetWorkspaceId,
        targetSubdir: isAllReadonly ? "" : targetSubdir,
        selectedFiles: isAllReadonly ? [] : [...selectedFiles],
        conflictStrategy,
        fileAction: effectiveFileAction
      });
      setResult(res);
      if (typeof onGraduated === "function") await onGraduated(res);
    } catch (cause) {
      setError(String(cause?.message ?? cause));
    } finally {
      setSubmitting(false);
    }
  };
  return h(
    Modal,
    {
      open,
      onClose: open && !submitting ? onClose : () => {
      },
      title: result ? t("graduateDoneTitle") : t("graduateTitle"),
      description: result ? void 0 : `${sessionTitle} \xB7 ${t("graduateDescription")}`,
      closeLabel: t("close"),
      className: "loom-editor",
      footer: result ? h(
        React.Fragment,
        null,
        h(Button, { variant: "outline", onClick: onClose }, t("close")),
        h(Button, {
          variant: "primary",
          onClick: () => {
            const nextId = result.newSessionId;
            onClose();
            if (onOpenSession && nextId) onOpenSession(nextId);
          }
        }, t("graduateOpenSession"))
      ) : h(
        React.Fragment,
        null,
        h(Button, { variant: "outline", disabled: submitting, onClick: onClose }, t("cancel")),
        h(Button, {
          variant: "primary",
          disabled: !targetProjectId || !targetWorkspaceId || Boolean(plan?.subdirError) || busy || submitting,
          onClick: () => {
            void confirm();
          }
        }, submitting ? t("graduateConfirming") : isAllReadonly || files.length === 0 ? t("graduateConfirmDialogue") : t("graduateConfirm"))
      )
    },
    result ? h(
      "div",
      { className: "loom-storage-box" },
      h("div", null, interpolate(t("graduateDoneSummary"), {
        copied: Array.isArray(result.copiedFiles) ? result.copiedFiles.length : result.copiedFiles ?? 0,
        skipped: Array.isArray(result.skippedConflicts) ? result.skippedConflicts.length : result.skippedConflicts ?? 0
      })),
      h(
        "div",
        { className: "loom-muted" },
        t(result.cleanedSandbox ? "graduateDoneCleaned" : "graduateDoneKept")
      )
    ) : h(
      "div",
      { className: "loom-storage-box" },
      h(
        "div",
        { className: "loom-field" },
        h("span", { className: "loom-field-label" }, t("graduateTargetProject")),
        h(
          "div",
          { className: "loom-graduate-select-row" },
          h(
            "select",
            {
              className: "loom-select",
              value: targetProjectId,
              "aria-label": t("graduateTargetProject"),
              onChange: (event) => setTargetProjectId(event.target.value)
            },
            projects.length === 0 ? h("option", { value: "" }, t("graduateNoProjects")) : projects.map((proj) => h("option", { key: proj.id, value: proj.id }, proj.title || proj.id))
          ),
          typeof onCreateProject === "function" && h(Button, {
            variant: "outline",
            size: "sm",
            onClick: onCreateProject
          }, t("graduateNewProject"))
        )
      ),
      plan?.willUpgradePreset === true && h("div", { className: "loom-preflight-callout" }, t("graduateChatPresetNotice")),
      targetProject && isAllReadonly ? h("div", { className: "loom-preflight-callout loom-preflight-callout-warn" }, t("graduateAllReadonlyNotice")) : targetProject && h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "loom-field" },
          h("span", { className: "loom-field-label" }, t("graduateTargetFolder")),
          h("select", {
            className: "loom-select",
            value: targetWorkspaceId,
            "aria-label": t("graduateTargetFolder"),
            onChange: (event) => setTargetWorkspaceId(event.target.value)
          }, writableMembers.map(({ member, ws }) => h("option", {
            key: member.workspaceId,
            value: member.workspaceId
          }, `${ws.title || ws.path} \u2014 ${ws.path}`)))
        ),
        h(
          "div",
          { className: "loom-field" },
          h("label", { className: "loom-field-label", htmlFor: "loom-grad-subdir" }, t("graduateSubdirLabel")),
          h(Input, {
            id: "loom-grad-subdir",
            className: "loom-input",
            value: targetSubdir,
            placeholder: t("graduateSubdirPlaceholder"),
            "aria-label": t("graduateSubdirLabel"),
            onChange: (event) => setTargetSubdir(event.target.value)
          }),
          plan?.subdirError && h("div", { className: "loom-warn", role: "alert" }, plan.subdirError)
        )
      ),
      busy && h("div", { className: "loom-muted", role: "status" }, t("running")),
      !isAllReadonly && plan && files.length === 0 && h("div", { className: "loom-muted" }, t("graduateDialogueOnly")),
      hasFiles && h(
        "div",
        { className: "loom-field" },
        h("div", { className: "loom-field-label" }, interpolate(t("graduateFilesTitle"), {
          selected: selectedFiles.size,
          total: files.length
        })),
        h(
          "div",
          { className: "loom-graduate-files" },
          files.map((file) => {
            const rel = file.relativePath ?? file.path;
            const checked = selectedFiles.has(rel);
            return h(
              "label",
              { key: rel, className: "loom-graduate-file" },
              h("input", {
                type: "checkbox",
                checked,
                onChange: () => toggleFile(rel)
              }),
              h("span", { className: "loom-graduate-file-name", title: rel }, rel),
              file.conflict === true && h(
                "span",
                { className: "loom-manage-tag loom-manage-tag-warn" },
                interpolate(t("graduateConflictBadge"), { next: file.renamedRelativePath || rel })
              ),
              h("span", { className: "loom-graduate-file-size" }, formatBytes(file.bytes ?? file.size ?? 0))
            );
          })
        ),
        plan?.truncated === true && h("div", { className: "loom-muted" }, t("graduateFilesTruncated")),
        noiseInfo.count > 0 && h(
          "div",
          null,
          h(
            "button",
            {
              type: "button",
              className: "loom-reuse-toggle",
              "aria-expanded": noiseOpen,
              onClick: () => setNoiseOpen((prev) => !prev)
            },
            interpolate(t("graduateNoiseToggle"), {
              count: noiseInfo.count,
              size: formatBytes(noiseInfo.bytes)
            })
          ),
          noiseOpen && h(
            "ul",
            { className: "loom-plan-list" },
            noiseInfo.entries.map((item) => h(
              "li",
              { key: item.name },
              `${item.name} \xB7 ${formatBytes(item.bytes)}`
            ))
          )
        )
      ),
      hasConflict && h(
        "div",
        { className: "loom-field" },
        h("div", { className: "loom-field-label" }, t("graduateConflictStrategy")),
        h(
          "div",
          { className: "loom-seg-group", role: "radiogroup", "aria-label": t("graduateConflictStrategy") },
          h("button", {
            type: "button",
            role: "radio",
            "aria-checked": conflictStrategy === "rename",
            className: conflictStrategy === "rename" ? "loom-seg-btn loom-seg-btn-active" : "loom-seg-btn",
            onClick: () => setConflictStrategy("rename")
          }, t("graduateConflictRename")),
          h("button", {
            type: "button",
            role: "radio",
            "aria-checked": conflictStrategy === "skip",
            className: conflictStrategy === "skip" ? "loom-seg-btn loom-seg-btn-active" : "loom-seg-btn",
            onClick: () => setConflictStrategy("skip")
          }, t("graduateConflictSkip"))
        )
      ),
      hasFiles && h(
        "div",
        { className: "loom-field" },
        h("div", { className: "loom-field-label" }, t("graduateFileAction")),
        h(
          "div",
          { className: "loom-seg-group", role: "radiogroup", "aria-label": t("graduateFileAction") },
          h("button", {
            type: "button",
            role: "radio",
            "aria-checked": fileAction === "move",
            className: fileAction === "move" ? "loom-seg-btn loom-seg-btn-active" : "loom-seg-btn",
            onClick: () => setFileAction("move")
          }, t("graduateActionMove")),
          h("button", {
            type: "button",
            role: "radio",
            "aria-checked": fileAction === "copy",
            className: fileAction === "copy" ? "loom-seg-btn loom-seg-btn-active" : "loom-seg-btn",
            onClick: () => setFileAction("copy")
          }, t("graduateActionCopy"))
        )
      ),
      error.length > 0 && h("div", { className: "loom-warn", role: "alert" }, error)
    )
  );
}
function ManageTempFilesModal({ open = true, bridge, sessionState, t, onChangeStorage, onDeletedWorkspaces, onClose }) {
  const [data, setData] = React.useState(void 0);
  const [busy, setBusy] = React.useState(true);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const load = React.useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const value = await bridge.listChatSandboxes({});
      setData(value);
    } catch (cause) {
      setError(String(cause?.message ?? cause));
    } finally {
      setBusy(false);
    }
  }, [bridge]);
  React.useEffect(() => {
    if (open) void load();
  }, [open, load]);
  const clean = async (payload) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await bridge.cleanupChatSandboxes(payload);
      if (typeof onDeletedWorkspaces === "function") onDeletedWorkspaces(res?.deletedWorkspaceIds);
      setNotice(interpolate(t("tempCleanDone"), {
        count: res.removedCount ?? 0,
        size: formatBytes(res.freedBytes ?? 0)
      }));
      await load();
    } catch (cause) {
      setError(String(cause?.message ?? cause));
      setBusy(false);
    }
  };
  const sandboxes = Array.isArray(data?.sandboxes) ? data.sandboxes : [];
  const withFiles = sandboxes.filter((entry) => entry.hasFiles === true || (entry.fileCount ?? 0) > 0 || (entry.bytes ?? 0) > 0);
  const archivedCount = withFiles.filter((entry) => entry.isArchived === true || entry.status === "archived").length;
  const showSysTip = data?.isSystemDrive === true && (data?.totalBytes ?? 0) >= 100 * 1024 * 1024;
  const statusLabel = (entry) => {
    if (entry.status === "graduated") return t("tempStatusGraduated");
    if (entry.isArchived === true || entry.status === "archived") return t("tempStatusArchived");
    return t("tempStatusActive");
  };
  return h(
    Modal,
    {
      open,
      onClose: open ? onClose : () => {
      },
      title: t("tempTitle"),
      description: t("tempDescription"),
      closeLabel: t("close"),
      className: "loom-editor",
      footer: h(
        React.Fragment,
        null,
        h(Button, {
          variant: "outline",
          disabled: busy || archivedCount === 0,
          onClick: () => {
            void clean({ mode: "archived" });
          }
        }, t("tempCleanArchived")),
        h(Button, { variant: "primary", onClick: onClose }, t("close"))
      )
    },
    h(
      "div",
      { className: "loom-storage-box" },
      data && h(
        "div",
        { className: "loom-temp-summary" },
        h(
          "div",
          null,
          h("div", { className: "loom-manage-title" }, interpolate(t("tempSummary"), {
            count: data.totalCount ?? sandboxes.length,
            size: formatBytes(data.totalBytes ?? 0)
          })),
          h("div", { className: "loom-storage-path" }, data.rootPath || data.defaultRootPath || t("chatDefaultSandboxRoot"))
        ),
        typeof onChangeStorage === "function" && h(Button, {
          variant: "outline",
          size: "sm",
          onClick: () => {
            onClose();
            onChangeStorage();
          }
        }, t("changeChatStorageShort"))
      ),
      showSysTip && h("div", { className: "loom-preflight-callout loom-preflight-callout-warn" }, t("tempSystemDriveTip")),
      h("div", { className: "loom-safety-note" }, t("tempSafetyNote")),
      notice.length > 0 && h("div", { className: "loom-muted", role: "status" }, notice),
      error.length > 0 && h("div", { className: "loom-warn", role: "alert" }, error),
      busy && !data ? h("div", { className: "loom-muted", role: "status" }, t("tempLoading")) : withFiles.length === 0 ? h("div", { className: "loom-muted" }, t("tempEmpty")) : h(
        "div",
        { className: "loom-manage-list" },
        withFiles.map((entry) => {
          const title = sessionState?.byId?.[entry.sessionId]?.displayTitle || entry.dirName || entry.sessionId;
          return h(
            "div",
            { key: entry.sessionId || entry.path, className: "loom-manage-row" },
            h(
              "div",
              { className: "loom-manage-head" },
              h(
                "div",
                { className: "loom-manage-title-wrap" },
                h("span", { className: "loom-manage-title" }, title),
                h("span", { className: "loom-manage-meta-inline" }, `\xB7 ${statusLabel(entry)}`)
              ),
              h(Button, {
                variant: "outline",
                size: "sm",
                disabled: busy || !entry.sessionId,
                onClick: () => {
                  void clean({ mode: "ids", sessionIds: [entry.sessionId] });
                }
              }, t("tempCleanRow"))
            ),
            h("div", { className: "loom-manage-path", title: entry.path }, entry.path),
            h(
              "div",
              { className: "loom-organize-meta" },
              `${interpolate(t("tempFileCount"), { count: entry.fileCount ?? 0, size: formatBytes(entry.bytes ?? 0) })}` + (typeof entry.updatedAt === "number" ? ` \xB7 ${sessionTime({ updatedAt: entry.updatedAt }, t)}` : "")
            )
          );
        })
      )
    )
  );
}
function AssignProjectModal({ sessionTitle, currentBinding, projects, onSelect, onClose, t }) {
  return h(
    Modal,
    {
      open: true,
      onClose,
      title: t("assignProjectTitle"),
      description: sessionTitle,
      closeLabel: t("cancel"),
      footer: h(Button, { variant: "outline", onClick: onClose }, t("cancel"))
    },
    h(
      "div",
      { className: "loom-assign-list" },
      ...(projects ?? []).map((project) => h(
        "button",
        {
          key: project.id,
          type: "button",
          className: currentBinding === project.id ? "loom-assign-option loom-assign-option-active" : "loom-assign-option",
          onClick: () => onSelect(project.id)
        },
        h("span", null, project.title || project.id),
        h("span", { className: "loom-muted" }, interpolate(t("folderCount"), { count: (project.members || []).length }))
      )),
      h("button", {
        type: "button",
        className: currentBinding === null ? "loom-assign-option loom-assign-option-active" : "loom-assign-option",
        onClick: () => onSelect(null)
      }, t("assignStandalone")),
      h("button", {
        type: "button",
        className: currentBinding === void 0 ? "loom-assign-option loom-assign-option-active" : "loom-assign-option",
        onClick: () => onSelect(void 0)
      }, t("assignAuto"))
    )
  );
}
function FolderPickerModal({ initialPath, browse, t, onClose, onPicked }) {
  const [listing, setListing] = React.useState(void 0);
  const [failure, setFailure] = React.useState("");
  const [manual, setManual] = React.useState("");
  const [showManual, setShowManual] = React.useState(false);
  const open = React.useCallback(async (path) => {
    setFailure("");
    try {
      const value = await browse.list(path);
      setListing(value);
    } catch (cause) {
      setFailure(interpolate(t("pickFolderFailedLoad"), { message: String(cause.message ?? cause) }));
    }
  }, [browse, t]);
  React.useEffect(() => {
    void open(initialPath);
  }, [open, initialPath]);
  const entries = listing?.entries ?? [];
  return h(
    Modal,
    {
      open: true,
      onClose,
      title: t("pickFolderTitle"),
      description: listing === void 0 ? void 0 : listing.path,
      closeLabel: t("close"),
      footer: h(
        React.Fragment,
        null,
        h(Button, { variant: "ghost", onClick: () => setShowManual((value) => !value) }, t("pickFolderManual")),
        h(Button, { variant: "outline", onClick: onClose }, t("cancel")),
        // Committing takes the folder being VIEWED, which is what a browser-shaped
        // dialog implies — the alternative (select-then-confirm) needs a selection
        // state that adds nothing to choosing a single directory.
        h(Button, {
          variant: "primary",
          disabled: listing === void 0,
          onClick: () => onPicked(listing.path)
        }, t("pickFolderSelect"))
      )
    },
    failure.length > 0 && h("div", { className: "loom-warn" }, failure),
    showManual && h(
      "div",
      { className: "loom-plan" },
      h(Input, {
        value: manual,
        placeholder: "C:\\path\\to\\folder",
        "aria-label": t("pickFolderManual"),
        onChange: (event) => setManual(event.target.value)
      }),
      h(Button, {
        variant: "primary",
        disabled: manual.trim().length === 0,
        onClick: () => onPicked(manual.trim())
      }, t("pickFolderManualApply"))
    ),
    listing === void 0 ? h("div", { className: "loom-empty-section" }, t("pickFolderLoading")) : h(
      React.Fragment,
      null,
      // Every ancestor is a jump target, so the user can walk up without a
      // dedicated ".." row. The list comes from the host, which is the only
      // side that knows how to spell a path on this platform.
      h(
        "div",
        { className: "loom-plan-list" },
        ...(listing.crumbs ?? []).map((crumb) => h("button", {
          key: crumb.path,
          type: "button",
          className: "loom-crumb",
          onClick: () => {
            void open(crumb.path);
          }
        }, crumb.name))
      ),
      entries.length === 0 ? h("div", { className: "loom-empty-section" }, t("pickFolderEmpty")) : h(
        "div",
        { className: "loom-plan-list" },
        ...entries.map((entry) => h("button", {
          key: entry.path,
          type: "button",
          className: "loom-folder-row",
          onClick: () => {
            void open(entry.path);
          }
        }, entry.name))
      ),
      listing.truncated === true && h("div", { className: "loom-empty-section" }, t("pickFolderTruncated"))
    )
  );
}
function MigrateModal({ sessionId, sessionTitle, snapshot, projects = [], bridge, t, onClose, onDone, onArchive }) {
  const workspaces = (snapshot?.items ?? []).filter((item) => item.path !== void 0);
  const source = (snapshot?.items ?? []).find((item) => Array.isArray(item.sessionIds) && item.sessionIds.includes(sessionId));
  const candidates = workspaces.filter((item) => item.workspaceId !== source?.workspaceId);
  const [targetId, setTargetId] = React.useState(candidates[0]?.workspaceId);
  const [plan, setPlan] = React.useState(void 0);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState("");
  React.useEffect(() => {
    let live = true;
    if (targetId === void 0) {
      setPlan(void 0);
      return () => {
        live = false;
      };
    }
    setBusy(true);
    setFailure("");
    bridge.planMigration(sessionId, targetId).then((value) => {
      if (live) setPlan(value.plan);
    }).catch((cause) => {
      if (live) setFailure(String(cause.message ?? cause));
    }).finally(() => {
      if (live) setBusy(false);
    });
    return () => {
      live = false;
    };
  }, [bridge, sessionId, targetId]);
  const reasonText = (reason, message) => {
    const known = {
      "source-missing": t("migrateSourceMissing"),
      "no-cwd": t("migrateNoCwd"),
      "no-completed-turn": t("migrateNoTurn"),
      "session-running": t("migrateRunning"),
      "same-workspace": t("migrateSame"),
      "no-target": t("migrateNoTarget"),
      "migration-unavailable": interpolate(t("migrateUnavailable"), { message: message ?? "" }),
      "migration-target-missing": t("migrateWorkspaceMissing"),
      "migration-source-unreadable": t("migrateSourceMissing")
    }[reason];
    return known ?? interpolate(t("migrateFailed"), { message: reason ?? "" });
  };
  const confirm = async () => {
    if (plan?.available !== true || targetId === void 0) return;
    setBusy(true);
    setFailure("");
    try {
      const value = await bridge.migrateSession(sessionId, targetId);
      let archiveError;
      try {
        await onArchive(sessionId);
      } catch (cause) {
        archiveError = String(cause?.message ?? cause);
      }
      onDone({
        sessionId: value.sessionId,
        sourceSessionId: sessionId,
        targetWorkspaceId: targetId,
        targetTitle: plan.title,
        copiedEvents: value.copiedEvents,
        droppedEvents: value.droppedEvents,
        archiveError,
        attached: value.attached
      });
    } catch (cause) {
      setFailure(String(cause.message ?? cause));
    } finally {
      setBusy(false);
    }
  };
  return h(
    Modal,
    {
      open: true,
      onClose,
      title: t("migrateTitle"),
      description: sessionTitle,
      closeLabel: t("cancel"),
      className: "loom-editor",
      // The Modal atom owns the footer's layout, so the actions are passed as its
      // `footer` prop rather than wrapped in a container of our own — the same
      // shape every other dialog here uses. The confirm button is DISABLED while
      // the plan refuses, and the refusal is stated in the body above it, so a
      // greyed-out button never has to explain itself.
      footer: h(
        React.Fragment,
        null,
        h(Button, { variant: "outline", onClick: onClose }, t("cancel")),
        h(Button, {
          variant: "primary",
          disabled: plan?.available !== true || busy,
          onClick: () => {
            void confirm();
          }
        }, t("migrate"))
      )
    },
    candidates.length === 0 ? h("div", { className: "loom-muted" }, t("migrateNoTarget")) : h(
      "div",
      { className: "loom-migrate" },
      h(
        "div",
        { className: "loom-field" },
        h("span", { className: "loom-field-label" }, t("migrateTarget")),
        h("select", {
          className: "loom-select",
          value: targetId ?? "",
          "aria-label": t("migrateTarget"),
          onChange: (event) => setTargetId(event.target.value)
        }, candidates.map((item) => {
          const claiming = (projects ?? []).filter((proj) => (proj?.members ?? []).some((m) => m.workspaceId === item.workspaceId)).map((proj) => proj.title || proj.id);
          const label = claiming.length > 0 ? `${item.title || item.path} [${claiming.join(", ")}] \u2014 ${item.path}` : `${item.title || item.path} \u2014 ${item.path}`;
          return h("option", {
            key: item.workspaceId,
            value: item.workspaceId
          }, label);
        }))
      ),
      busy && plan === void 0 && h("div", { className: "loom-muted" }, t("running")),
      plan !== void 0 && h(
        "div",
        { className: "loom-plan" },
        h("div", { className: "loom-field-label" }, t("migratePlan")),
        plan.available === true ? h(
          "ul",
          { className: "loom-plan-list" },
          h("li", null, interpolate(t("migrateWillCopy"), { count: plan.copiedEvents }) + (plan.droppedEvents > 0 ? interpolate(t("migrateWillDrop"), { count: plan.droppedEvents }) : "")),
          h("li", null, t("migrateKeepsSource")),
          h("li", null, t("migrateNotBranch")),
          h("li", null, t("migrateContextFollows")),
          h("li", null, t("migrateSameTitle"))
        ) : h("div", { className: "loom-warn" }, reasonText(plan.reason, plan.message))
      ),
      failure.length > 0 && h("div", { className: "loom-warn" }, failure)
    )
  );
}
function LoomSidebarHost({ bridge, ctx, search, actionsRef, loomStore }) {
  function LoomSidebarSeated({ useWorkspaces, useSessions, usePanelInfo, useSectionScroller, bridge: bridge2, ctx: ctx2, t }) {
    const snapshot = useWorkspaces((state) => state);
    const snapshotRef = React.useRef(snapshot);
    snapshotRef.current = snapshot;
    const sessionState = useSessions((state) => state);
    const sidebarSessionState = React.useDeferredValue(sessionState);
    const sessionStateRef = React.useRef(sessionState);
    sessionStateRef.current = sessionState;
    const sessionsPending = sessionState?.phase === "pending";
    const [sessionsSlow, setSessionsSlow] = React.useState(false);
    const refreshSessions = React.useCallback(async () => {
      const sessions = ctx2.get("sessions");
      try {
        await sessions?.refresh?.();
      } catch {
      }
    }, [ctx2]);
    React.useEffect(() => {
      if (!sessionsPending) {
        setSessionsSlow(false);
        return;
      }
      const retry = setTimeout(() => {
        void refreshSessions();
      }, 1500);
      const slow = setTimeout(() => setSessionsSlow(true), 8e3);
      if (typeof retry?.unref === "function") retry.unref();
      if (typeof slow?.unref === "function") slow.unref();
      return () => {
        clearTimeout(retry);
        clearTimeout(slow);
      };
    }, [sessionsPending, refreshSessions]);
    React.useEffect(() => {
      report(bridge2, { event: "sessions-catalog", phase: sessionState?.phase, count: sessionState?.ids?.length ?? 0 });
    }, [bridge2, sessionsPending]);
    const [panelActive, setPanelActive] = React.useState(false);
    const [bindScrollerRef, setBindScrollerRef] = React.useState(void 0);
    const handleBindScroller = React.useCallback((bind) => {
      setBindScrollerRef(() => typeof bind === "function" ? bind : void 0);
    }, []);
    const [manifest, setManifest] = React.useState(void 0);
    const manifestRef = React.useRef(void 0);
    const revisionRef = React.useRef(void 0);
    const [error, setError] = React.useState("");
    const [notice, setNotice] = React.useState("");
    const [bindings, setBindings] = React.useState({});
    const bindingsRef = React.useRef({});
    const [sandboxInfo, setSandboxInfo] = React.useState({
      loaded: false,
      rootPath: "",
      defaultRootPath: "",
      isSystemDrive: false,
      totalBytes: 0,
      totalCount: 0,
      workspaceIds: [],
      sandboxes: []
    });
    const sandboxInfoRef = React.useRef(sandboxInfo);
    const [editing, setEditing] = React.useState(null);
    const [organizing, setOrganizing] = React.useState(false);
    const [managingFolders, setManagingFolders] = React.useState(false);
    const [storageOpen, setStorageOpen] = React.useState(false);
    const [tempOpen, setTempOpen] = React.useState(false);
    const [graduating, setGraduating] = React.useState(null);
    const [jumpRequest, setJumpRequest] = React.useState(null);
    const [deleting, setDeleting] = React.useState(null);
    const [deletingWorkspace, setDeletingWorkspace] = React.useState(null);
    const [renaming, setRenaming] = React.useState(null);
    const [assigning, setAssigning] = React.useState(null);
    const [preflighting, setPreflighting] = React.useState(null);
    const [migrating, setMigrating] = React.useState(null);
    const [migrated, setMigrated] = React.useState(null);
    const [picking, setPicking] = React.useState(null);
    const folderResolve = React.useRef(void 0);
    const pendingBindRef = React.useRef(null);
    const pendingSandboxRef = React.useRef(null);
    const healedWsIdsRef = React.useRef(/* @__PURE__ */ new Set());
    const sandboxWorkspaceIdsRef = React.useRef(/* @__PURE__ */ new Set());
    const sandboxWorkspaceIdsPrevRef = React.useRef(null);
    const cleanupTimerRef = React.useRef(null);
    const refreshBindings = React.useCallback(async () => {
      try {
        const value = await bridge2.getBindings();
        const next = value && typeof value.bindings === "object" && value.bindings !== null ? value.bindings : {};
        bindingsRef.current = next;
        setBindings(next);
      } catch {
      }
    }, [bridge2]);
    const setSessionBinding = React.useCallback(async (sessionId, projectId) => {
      if (typeof sessionId !== "string" || sessionId.length === 0) return;
      try {
        const value = await bridge2.putBinding(sessionId, projectId);
        if (value && typeof value.bindings === "object" && value.bindings !== null) {
          bindingsRef.current = value.bindings;
          setBindings(value.bindings);
        } else {
          const next = { ...bindingsRef.current };
          if (projectId === void 0) delete next[sessionId];
          else next[sessionId] = { projectId, boundAt: Date.now() };
          bindingsRef.current = next;
          setBindings(next);
        }
      } catch {
      }
    }, [bridge2]);
    const setSessionBindingsBatch = React.useCallback(async (entries) => {
      const list = Array.isArray(entries) ? entries.filter((entry) => typeof entry?.sessionId === "string" && entry.sessionId.trim().length > 0) : [];
      if (list.length === 0) return { ok: true, bindings: bindingsRef.current };
      try {
        if (typeof bridge2.putBindings === "function") {
          const value = await bridge2.putBindings(list);
          if (value && typeof value.bindings === "object" && value.bindings !== null) {
            bindingsRef.current = value.bindings;
            setBindings(value.bindings);
            return { ok: true, bindings: value.bindings };
          }
        } else if (typeof bridge2.putBinding === "function") {
          for (const entry of list) {
            await bridge2.putBinding(entry.sessionId, entry.projectId);
          }
          await refreshBindings();
          return { ok: true, bindings: bindingsRef.current };
        }
      } catch {
      }
      const next = { ...bindingsRef.current };
      const now = Date.now();
      for (const entry of list) {
        const id = entry.sessionId.trim();
        if (entry.projectId === void 0 || entry.projectId === "") delete next[id];
        else next[id] = { projectId: entry.projectId, boundAt: now };
      }
      bindingsRef.current = next;
      setBindings(next);
      return { ok: true, bindings: next };
    }, [bridge2, refreshBindings]);
    const refreshSandboxes = React.useCallback(async () => {
      try {
        if (typeof bridge2.listChatSandboxes !== "function") return sandboxInfoRef.current;
        const value = await bridge2.listChatSandboxes({ includeStats: false });
        if (value && typeof value === "object") {
          const next = {
            loaded: true,
            ...value,
            workspaceIds: Array.isArray(value.workspaceIds) ? value.workspaceIds : [],
            sandboxes: Array.isArray(value.sandboxes) ? value.sandboxes : []
          };
          sandboxInfoRef.current = next;
          setSandboxInfo(next);
          return next;
        }
      } catch {
      }
      return sandboxInfoRef.current;
    }, [bridge2]);
    const deleteBackingWorkspaces = React.useCallback((ids) => {
      if (!Array.isArray(ids) || ids.length === 0) return;
      if (!ctx2.workspaces || typeof ctx2.workspaces.delete !== "function") return;
      const seen = /* @__PURE__ */ new Set();
      for (const wsId of ids) {
        if (typeof wsId !== "string" || wsId.length === 0 || seen.has(wsId)) continue;
        seen.add(wsId);
        void Promise.resolve(ctx2.workspaces.delete(wsId)).catch(() => {
        });
      }
    }, [ctx2]);
    const reload = React.useCallback(async () => {
      const [manifestRes, bindingsRes, sandboxesRes] = await Promise.allSettled([
        bridge2.getManifest(),
        typeof bridge2.getBindings === "function" ? bridge2.getBindings() : Promise.resolve(void 0),
        typeof bridge2.listChatSandboxes === "function" ? bridge2.listChatSandboxes({ includeStats: false }) : Promise.resolve(void 0)
      ]);
      if (manifestRes.status === "fulfilled") {
        const value = manifestRes.value;
        manifestRef.current = value.manifest;
        revisionRef.current = typeof value.revision === "string" ? value.revision : void 0;
        setManifest(value.manifest);
        setError(value.ok === false ? String(value.error ?? "") : "");
      } else {
        setError(manifestRes.reason?.message ?? String(manifestRes.reason));
      }
      if (bindingsRes.status === "fulfilled" && bindingsRes.value) {
        const next = typeof bindingsRes.value.bindings === "object" && bindingsRes.value.bindings !== null ? bindingsRes.value.bindings : {};
        bindingsRef.current = next;
        setBindings(next);
      }
      if (sandboxesRes.status === "fulfilled" && sandboxesRes.value && typeof sandboxesRes.value === "object") {
        const value = sandboxesRes.value;
        const next = {
          loaded: true,
          ...value,
          workspaceIds: Array.isArray(value.workspaceIds) ? value.workspaceIds : [],
          sandboxes: Array.isArray(value.sandboxes) ? value.sandboxes : []
        };
        sandboxInfoRef.current = next;
        setSandboxInfo(next);
      }
    }, [bridge2]);
    React.useEffect(() => {
      void reload();
      if (typeof bridge2.cleanupChatSandboxes === "function" && typeof setTimeout === "function") {
        cleanupTimerRef.current = setTimeout(() => {
          cleanupTimerRef.current = null;
          void bridge2.cleanupChatSandboxes({ mode: "empty" }).then((res) => deleteBackingWorkspaces(res?.deletedWorkspaceIds)).catch(() => {
          });
        }, 4e3);
        if (typeof cleanupTimerRef.current?.unref === "function") cleanupTimerRef.current.unref();
      }
      return () => {
        if (cleanupTimerRef.current !== null) {
          clearTimeout(cleanupTimerRef.current);
          cleanupTimerRef.current = null;
        }
      };
    }, [reload, bridge2, deleteBackingWorkspaces]);
    const put = React.useCallback(async (patch) => {
      try {
        const current = manifestRef.current ?? {};
        const value = await bridge2.putManifest({
          schemaVersion: 2,
          ...current,
          ...patch,
          projects: patch.projects ?? current.projects ?? []
        }, revisionRef.current);
        manifestRef.current = value.manifest;
        if (typeof value.revision === "string") revisionRef.current = value.revision;
        setManifest(value.manifest);
        setError("");
        return { ok: true, manifest: value.manifest, revision: value.revision };
      } catch (cause) {
        const isConflict = cause?.code === "manifest-conflict" || String(cause?.message ?? "").includes("manifest-conflict") || String(cause?.message ?? "").includes("manifest changed on disk");
        if (isConflict) {
          const message2 = t("manifestConflict");
          try {
            if (cause?.details?.manifest) {
              manifestRef.current = cause.details.manifest;
              if (typeof cause.details.revision === "string") revisionRef.current = cause.details.revision;
              setManifest(cause.details.manifest);
            } else {
              const latest = await bridge2.getManifest();
              manifestRef.current = latest.manifest;
              revisionRef.current = typeof latest.revision === "string" ? latest.revision : void 0;
              setManifest(latest.manifest);
            }
          } catch {
            void reload();
          }
          setError(message2);
          return { ok: false, conflict: true, error: message2 };
        }
        const message = interpolate(t("saveFailed"), { message: cause.message });
        setError(message);
        return { ok: false, error: message };
      }
    }, [bridge2, reload, t]);
    const projects = manifest?.projects ?? [];
    const chatsCwd = typeof manifest?.chatsCwd === "string" ? manifest.chatsCwd : void 0;
    const chatMode = manifest?.chatMode === "fixed" ? "fixed" : "scratch";
    const sandboxSessionIds = React.useMemo(() => {
      const set = /* @__PURE__ */ new Set();
      for (const entry of sandboxInfo.sandboxes || []) {
        if (entry?.status !== "graduated" && typeof entry?.sessionId === "string" && entry.sessionId.length > 0) {
          set.add(entry.sessionId);
        }
      }
      return set;
    }, [sandboxInfo]);
    const sandboxPaths = React.useMemo(() => {
      const set = /* @__PURE__ */ new Set();
      for (const entry of sandboxInfo.sandboxes || []) {
        if (entry?.status !== "graduated" && typeof entry?.path === "string" && entry.path.length > 0) {
          set.add(comparablePath(entry.path));
        }
      }
      return set;
    }, [sandboxInfo]);
    const sandboxWorkspaceIds = React.useMemo(() => {
      const set = /* @__PURE__ */ new Set();
      const pathSet = /* @__PURE__ */ new Set();
      for (const wsId of sandboxInfo.workspaceIds || []) {
        if (typeof wsId === "string" && wsId.length > 0) set.add(wsId);
      }
      for (const entry of sandboxInfo.sandboxes || []) {
        if (typeof entry?.workspaceId === "string" && entry.workspaceId.length > 0) {
          set.add(entry.workspaceId);
        }
        if (typeof entry?.path === "string" && entry.path.length > 0) {
          pathSet.add(comparablePath(entry.path));
        }
      }
      const rootRaw = chatsCwd || sandboxInfo.rootPath;
      const rootComp = typeof rootRaw === "string" ? comparablePath(rootRaw) : "";
      for (const ws of snapshot && snapshot.items || []) {
        if (!ws || typeof ws.workspaceId !== "string" || ws.workspaceId.length === 0) continue;
        if (typeof ws.path !== "string" || ws.path.length === 0) continue;
        const wsComp = comparablePath(ws.path);
        if (pathSet.has(wsComp)) {
          set.add(ws.workspaceId);
          continue;
        }
        if (rootComp.length > 0 && wsComp.startsWith(`${rootComp}/`)) {
          const rest = wsComp.slice(rootComp.length + 1);
          if (rest.length > 0 && !rest.includes("/") && SANDBOX_DIR_PATTERN.test(rest)) {
            set.add(ws.workspaceId);
          }
        }
      }
      return stabilizeSet(sandboxWorkspaceIdsPrevRef, set);
    }, [sandboxInfo, snapshot?.items, chatsCwd]);
    const visibleWorkspaces = React.useMemo(
      () => (snapshot?.items ?? []).filter((item) => !sandboxWorkspaceIds.has(item?.workspaceId)),
      [snapshot, sandboxWorkspaceIds]
    );
    sandboxWorkspaceIdsRef.current = sandboxWorkspaceIds;
    const visibleSnapshot = React.useMemo(
      () => snapshot ? { ...snapshot, items: visibleWorkspaces } : snapshot,
      [snapshot, visibleWorkspaces]
    );
    const workspaceForPath = (path) => (snapshot?.items ?? []).find((item) => comparablePath(item.path) === comparablePath(path));
    const pickFolder = React.useCallback(async (initialPath) => {
      const navigation = ctx2.get("uiWorkspace");
      if (navigation === void 0) return { unavailable: true };
      try {
        const picked = await navigation.pickDirectory();
        return typeof picked === "string" && picked.length > 0 ? { path: picked } : { cancelled: true };
      } catch (cause) {
        if (!String(cause?.message ?? cause).includes("native capability")) throw cause;
      }
      return await new Promise((resolve) => {
        folderResolve.current = resolve;
        setPicking({ initialPath });
      });
    }, [ctx2]);
    const settlePicking = React.useCallback((outcome) => {
      folderResolve.current?.(outcome);
      folderResolve.current = void 0;
      setPicking(null);
    }, []);
    const ensureChatWorkspace = React.useCallback(async ({ forHeroPick = false } = {}) => {
      if (chatMode === "scratch" && typeof bridge2.createChatSandbox === "function") {
        const info = sandboxInfoRef.current.loaded ? sandboxInfoRef.current : await refreshSandboxes();
        const currentSnapshot = snapshotRef.current;
        const currentSessionState = sessionStateRef.current;
        const reusableId = findReusableBlankSandbox(currentSessionState, currentSnapshot, info);
        if (reusableId !== void 0) {
          const allWorkspaces = currentSnapshot?.items ?? [];
          let backingWsId2 = allWorkspaces.find(
            (ws) => Array.isArray(ws?.sessionIds) && ws.sessionIds.includes(reusableId)
          )?.workspaceId;
          if (!backingWsId2) {
            backingWsId2 = (info?.sandboxes ?? []).find(
              (entry) => entry?.status !== "graduated" && entry?.sessionId === reusableId
            )?.workspaceId;
          }
          if (!backingWsId2) {
            const reusableCwd = currentSessionState?.byId?.[reusableId]?.cwd;
            if (typeof reusableCwd === "string" && reusableCwd.length > 0) {
              backingWsId2 = allWorkspaces.find(
                (ws) => typeof ws?.path === "string" && comparablePath(ws.path) === comparablePath(reusableCwd)
              )?.workspaceId;
            }
          }
          if (backingWsId2) {
            await ensureChatBackingTitle({
              ctx: ctx2,
              targetWorkspaceId: backingWsId2,
              workspaces: allWorkspaces,
              sandboxWorkspaceIds: sandboxWorkspaceIdsRef.current,
              chatTitle: t("sectionChats"),
              fallbackTitle: t("heroPureChat")
            });
          }
          return forHeroPick ? backingWsId2 : { sessionId: reusableId, workspaceId: backingWsId2 };
        }
        const alloc = await bridge2.createChatSandbox({});
        const registerLocalSandbox = (entry) => {
          const prev = sandboxInfoRef.current;
          const prevIds = Array.isArray(prev.workspaceIds) ? prev.workspaceIds : [];
          const nextIds = entry.workspaceId && !prevIds.includes(entry.workspaceId) ? [...prevIds, entry.workspaceId] : prevIds;
          const prevList = Array.isArray(prev.sandboxes) ? prev.sandboxes : [];
          const nextList = entry.sessionId ? [...prevList.filter((item) => item?.sessionId !== entry.sessionId), entry] : prevList;
          const next = { ...prev, workspaceIds: nextIds, sandboxes: nextList };
          sandboxInfoRef.current = next;
          setSandboxInfo(next);
          if (entry.workspaceId) {
            const mergedIds = new Set(sandboxWorkspaceIdsRef.current);
            mergedIds.add(entry.workspaceId);
            sandboxWorkspaceIdsRef.current = mergedIds;
            loomStore?.setState({ sandboxInfo: next, sandboxWorkspaceIds: mergedIds });
          }
        };
        let backingWsId;
        try {
          if (ctx2.workspaces && typeof ctx2.workspaces.create === "function") {
            const createdWs = await ctx2.workspaces.create({ path: alloc.path });
            const rawId = typeof createdWs === "string" ? createdWs : createdWs?.workspaceId ?? createdWs?.id ?? createdWs?.workspace?.workspaceId;
            if (typeof rawId === "string" && rawId.length > 0) {
              backingWsId = rawId;
              registerLocalSandbox({ workspaceId: backingWsId, path: alloc.path });
              const knownWorkspaces = [...snapshotRef.current?.items ?? []];
              if (!knownWorkspaces.some((ws) => ws?.workspaceId === backingWsId)) {
                knownWorkspaces.push({
                  workspaceId: backingWsId,
                  path: alloc.path,
                  title: folderBaseName(alloc.path)
                });
              }
              await ensureChatBackingTitle({
                ctx: ctx2,
                targetWorkspaceId: backingWsId,
                workspaces: knownWorkspaces,
                sandboxWorkspaceIds: sandboxWorkspaceIdsRef.current,
                chatTitle: t("sectionChats"),
                fallbackTitle: t("heroPureChat")
              });
            }
          }
          if (forHeroPick && backingWsId) {
            pendingSandboxRef.current = {
              workspaceId: backingWsId,
              path: alloc.path,
              rootPath: alloc.rootPath || sandboxInfoRef.current.rootPath,
              createdAt: Date.now()
            };
            return backingWsId;
          }
          const sessionId = backingWsId ? await ctx2.sessions.create({ workspaceId: backingWsId }) : await ctx2.sessions.create({ cwd: alloc.path });
          registerLocalSandbox({
            sessionId,
            path: alloc.path,
            rootPath: alloc.rootPath || sandboxInfoRef.current.rootPath,
            ...backingWsId ? { workspaceId: backingWsId } : {},
            status: "active",
            createdAt: Date.now()
          });
          await bridge2.createChatSandbox({
            sessionId,
            path: alloc.path,
            ...backingWsId ? { workspaceId: backingWsId } : {}
          });
          const nextBindings = {
            ...bindingsRef.current,
            [sessionId]: { projectId: null, boundAt: Date.now() }
          };
          bindingsRef.current = nextBindings;
          setBindings(nextBindings);
          return forHeroPick ? backingWsId : { sessionId, workspaceId: backingWsId };
        } catch (innerError) {
          if (backingWsId) deleteBackingWorkspaces([backingWsId]);
          throw innerError;
        }
      }
      if (forHeroPick) {
        if (chatsCwd !== void 0) {
          const match = (snapshotRef.current?.items ?? []).find(
            (item) => comparablePath(item.path) === comparablePath(chatsCwd)
          );
          if (match) return match.workspaceId;
        }
        return void 0;
      }
      return void 0;
    }, [bridge2, ctx2, chatMode, chatsCwd, deleteBackingWorkspaces, loomStore, refreshBindings, refreshSandboxes, t]);
    const startChat = React.useCallback(async () => {
      const navigation = ctx2.get("uiWorkspace");
      if (navigation === void 0) return;
      try {
        if (chatMode === "scratch" && typeof bridge2.createChatSandbox === "function") {
          const result = await ensureChatWorkspace({ forHeroPick: false });
          if (result?.sessionId) navigation.openSession(result.sessionId);
          return;
        }
        let target = chatsCwd;
        if (target === void 0) {
          const picked = await pickFolder(void 0);
          if (picked.path === void 0) return;
          target = picked.path;
          await put({ chatsCwd: picked.path });
        }
        const workspace = workspaceForPath(target);
        if (workspace !== void 0) {
          navigation.startSession(workspace.workspaceId);
          return;
        }
        const sessionId = await ctx2.sessions.create({ cwd: target });
        navigation.openSession(sessionId);
      } catch (cause) {
        setError(interpolate(t("saveFailed"), { message: cause.message }));
      }
    }, [bridge2, ctx2, chatMode, chatsCwd, ensureChatWorkspace, pickFolder, put, t]);
    const setChatsFolder = React.useCallback(async (explicit) => {
      try {
        const picked = explicit ?? (await pickFolder(chatsCwd)).path;
        if (typeof picked !== "string" || picked.length === 0) return;
        await put({ chatsCwd: picked });
        setNotice(workspaceForPath(picked) === void 0 ? "" : t("chatsFolderIsWorkspace"));
      } catch (cause) {
        setError(interpolate(t("saveFailed"), { message: cause.message }));
      }
    }, [pickFolder, chatsCwd, put, t]);
    const clearChatsFolder = React.useCallback(() => {
      setNotice("");
      void put({ chatsCwd: void 0 });
    }, [put]);
    const recordPendingBind = React.useCallback((entry) => {
      if (!entry || typeof entry.workspaceId !== "string" || entry.workspaceId.length === 0) return;
      const stamped = { workspaceId: entry.workspaceId, projectId: entry.projectId, createdAt: Date.now() };
      pendingBindRef.current = stamped;
      loomStore?.setState({ pendingBind: stamped });
      const byId = sessionStateRef.current?.byId ?? {};
      const current = Object.values(byId).find((item) => (item?.retainedBy?.mainView ?? 0) > 0);
      if (current && current.blank === true) {
        const ws = (snapshotRef.current?.items ?? []).find((item) => item.workspaceId === entry.workspaceId);
        const matchesWs = Boolean(
          ws && (Array.isArray(ws.sessionIds) && ws.sessionIds.includes(current.id) || typeof ws.path === "string" && typeof current.cwd === "string" && comparablePath(ws.path) === comparablePath(current.cwd))
        );
        if (matchesWs) {
          void setSessionBinding(current.id, entry.projectId).then(() => {
            if (pendingBindRef.current === stamped) {
              pendingBindRef.current = null;
              loomStore?.setState({ pendingBind: null });
            }
          });
        }
      }
    }, [loomStore, setSessionBinding]);
    React.useEffect(() => {
      loomStore?.setState({
        projects,
        bindings,
        sandboxInfo,
        sandboxWorkspaceIds,
        workspaces: snapshot?.items ?? []
      });
    }, [projects, bindings, sandboxInfo, sandboxWorkspaceIds, snapshot?.items, loomStore]);
    React.useEffect(() => {
      const hasPendingBind = pendingBindRef.current !== null;
      const hasPendingSandbox = pendingSandboxRef.current !== null;
      const currentId = currentSessionId(sessionState);
      const current = currentId ? sessionState?.byId?.[currentId] : void 0;
      if (!hasPendingBind && !hasPendingSandbox && (!current || current.blank !== true)) {
        return;
      }
      const allWorkspaces = snapshot?.items ?? [];
      const now = Date.now();
      const sessionInWorkspace = (ws) => Boolean(
        currentId && ws && (Array.isArray(ws.sessionIds) && ws.sessionIds.includes(currentId) || typeof ws.path === "string" && typeof current?.cwd === "string" && comparablePath(ws.path) === comparablePath(current.cwd))
      );
      const pendingBind = pendingBindRef.current;
      if (pendingBind) {
        if (now - pendingBind.createdAt >= 15e3) {
          pendingBindRef.current = null;
          loomStore?.setState({ pendingBind: null });
        } else if (currentId) {
          const targetWs = allWorkspaces.find((item) => item.workspaceId === pendingBind.workspaceId);
          if (sessionInWorkspace(targetWs)) {
            pendingBindRef.current = null;
            loomStore?.setState({ pendingBind: null });
            void setSessionBinding(currentId, pendingBind.projectId);
          }
        }
      }
      const pendingSandbox = pendingSandboxRef.current;
      if (pendingSandbox) {
        if (now - pendingSandbox.createdAt >= 15e3) {
          pendingSandboxRef.current = null;
        } else if (currentId) {
          const targetWs = allWorkspaces.find((item) => item.workspaceId === pendingSandbox.workspaceId);
          if (sessionInWorkspace(targetWs)) {
            pendingSandboxRef.current = null;
            const prev = sandboxInfoRef.current;
            const prevIds = Array.isArray(prev.workspaceIds) ? prev.workspaceIds : [];
            const nextIds = prevIds.includes(pendingSandbox.workspaceId) ? prevIds : [...prevIds, pendingSandbox.workspaceId];
            const prevList = Array.isArray(prev.sandboxes) ? prev.sandboxes : [];
            const entry = {
              sessionId: currentId,
              path: pendingSandbox.path,
              rootPath: pendingSandbox.rootPath,
              workspaceId: pendingSandbox.workspaceId,
              status: "active",
              createdAt: now
            };
            const next = {
              ...prev,
              workspaceIds: nextIds,
              sandboxes: [...prevList.filter((item) => item?.sessionId !== currentId), entry]
            };
            sandboxInfoRef.current = next;
            setSandboxInfo(next);
            void bridge2.createChatSandbox({
              sessionId: currentId,
              path: pendingSandbox.path,
              workspaceId: pendingSandbox.workspaceId
            }).then(() => {
              const nextBindings = {
                ...bindingsRef.current,
                [currentId]: { projectId: null, boundAt: Date.now() }
              };
              bindingsRef.current = nextBindings;
              setBindings(nextBindings);
            }).catch(() => {
            });
          }
        }
      }
      if (current && current.blank === true) {
        const ws = allWorkspaces.find((item) => sandboxWorkspaceIds.has(item.workspaceId) && sessionInWorkspace(item));
        if (ws && SANDBOX_DIR_PATTERN.test(String(ws.title ?? "")) && !healedWsIdsRef.current.has(ws.workspaceId)) {
          healedWsIdsRef.current.add(ws.workspaceId);
          void ensureChatBackingTitle({
            ctx: ctx2,
            targetWorkspaceId: ws.workspaceId,
            workspaces: allWorkspaces,
            sandboxWorkspaceIds,
            chatTitle: t("sectionChats"),
            fallbackTitle: t("heroPureChat")
          });
        }
      }
    }, [sandboxWorkspaceIds, snapshot?.items, sessionState, loomStore, bridge2, ctx2, setSessionBinding, t]);
    const handleOpenSession = React.useCallback((sessionId) => {
      const navigation = ctx2.get("uiWorkspace");
      if (navigation !== void 0) navigation.openSession(sessionId);
    }, [ctx2]);
    const handleStartSession = React.useCallback((workspaceId, projectId) => {
      const navigation = ctx2.get("uiWorkspace");
      if (navigation === void 0 || workspaceId === void 0) return;
      if (projectId !== void 0 && typeof navigation.connectWorkspace === "function") {
        void (async () => {
          try {
            const sessionId = await navigation.connectWorkspace(workspaceId);
            if (typeof sessionId === "string" && sessionId.length > 0) {
              const nextBindings = {
                ...bindingsRef.current,
                [sessionId]: { projectId, boundAt: Date.now() }
              };
              bindingsRef.current = nextBindings;
              setBindings(nextBindings);
              navigation.openSession(sessionId);
              void setSessionBinding(sessionId, projectId);
            }
          } catch {
            navigation.startSession(workspaceId);
          }
        })();
        return;
      }
      navigation.startSession(workspaceId);
    }, [ctx2, setSessionBinding]);
    const handleAdvancedSearch = React.useMemo(
      () => search ? (query, currentProjects) => search.open(query, manifestRef.current?.projects ?? [], currentProjects) : void 0,
      [search]
    );
    const handleNewProject = React.useCallback(() => setEditing({}), []);
    const handleEditProject = React.useCallback((project) => setEditing(project), []);
    const handleConvertWorkspace = React.useCallback((row) => setEditing({
      initialTitle: row.title,
      initialWorkspaceIds: [row.key]
    }), []);
    const handleOpenOrganize = React.useCallback(() => setOrganizing(true), []);
    const handleOpenManageFolders = React.useCallback(() => setManagingFolders(true), []);
    const handleDeleteProject = React.useCallback((project) => setDeleting(project), []);
    const handlePreflightProject = React.useCallback((project) => setPreflighting(project), []);
    const handleNewChat = React.useCallback(() => {
      void startChat();
    }, [startChat]);
    const handleChangeChatStorage = React.useCallback(() => setStorageOpen(true), []);
    const handleManageTempFiles = React.useCallback(() => setTempOpen(true), []);
    const handleToggleChatMode = React.useCallback(() => {
      const nextMode = chatMode === "fixed" ? "scratch" : "fixed";
      setNotice("");
      void put({ chatMode: nextMode });
    }, [chatMode, put]);
    const handleSetChatsCwd = React.useCallback((verb) => {
      if (verb === "clear") clearChatsFolder();
      else void setChatsFolder(void 0);
    }, [clearChatsFolder, setChatsFolder]);
    const handleMigrateSession = React.useCallback((id, title) => setMigrating({ id, title }), []);
    const handleGraduateSession = React.useCallback((id, title) => setGraduating({ id, title, selectedProjectId: "" }), []);
    const handleAssignProject = React.useCallback((id, title) => setAssigning({ id, title }), []);
    const handleTogglePin = React.useCallback((sessionId, currentlyPinned) => {
      const navigation = ctx2.get("uiWorkspace");
      if (navigation === void 0) return;
      const fn = currentlyPinned ? navigation.unpinSession : navigation.pinSession;
      if (typeof fn === "function") void fn(sessionId).catch(() => {
      });
    }, [ctx2]);
    const handleRenameSession = React.useCallback((sessionId, currentTitle) => {
      setRenaming({ kind: "session", id: sessionId, title: currentTitle });
    }, []);
    const handleForkSession = React.useCallback((sessionId) => {
      const navigation = ctx2.get("uiWorkspace");
      if (navigation === void 0) return;
      const parentEntry = bindingsRef.current?.[sessionId];
      navigation.forkSession(sessionId).then((forkedId) => {
        if (typeof forkedId === "string" && forkedId.length > 0 && parentEntry !== void 0) {
          void setSessionBinding(forkedId, parentEntry.projectId);
        }
      }).catch(() => {
      });
    }, [ctx2, setSessionBinding]);
    React.useEffect(() => {
      if (!actionsRef) return void 0;
      actionsRef.startChat = startChat;
      actionsRef.ensureChatWorkspace = ensureChatWorkspace;
      actionsRef.openNewProject = handleNewProject;
      actionsRef.openPreflight = handlePreflightProject;
      actionsRef.recordPendingBind = recordPendingBind;
      return () => {
        if (actionsRef.startChat === startChat) actionsRef.startChat = null;
        if (actionsRef.ensureChatWorkspace === ensureChatWorkspace) actionsRef.ensureChatWorkspace = null;
        if (actionsRef.openNewProject === handleNewProject) actionsRef.openNewProject = null;
        if (actionsRef.openPreflight === handlePreflightProject) actionsRef.openPreflight = null;
        if (actionsRef.recordPendingBind === recordPendingBind) actionsRef.recordPendingBind = null;
      };
    }, [actionsRef, startChat, ensureChatWorkspace, handleNewProject, handlePreflightProject, recordPendingBind]);
    const handleArchiveSession = React.useCallback((sessionId) => {
      const navigation = ctx2.get("uiWorkspace");
      if (navigation !== void 0) {
        void Promise.resolve(navigation.archiveSession(sessionId)).then(() => {
          if (typeof bridge2.cleanupChatSandboxes === "function") {
            void bridge2.cleanupChatSandboxes({ mode: "empty" }).then((res) => deleteBackingWorkspaces(res?.deletedWorkspaceIds)).catch(() => {
            });
          }
        }).catch(() => {
        });
      }
    }, [bridge2, ctx2, deleteBackingWorkspaces]);
    const handleRenameWorkspace = React.useCallback((workspaceId, currentTitle) => {
      setRenaming({ kind: "workspace", id: workspaceId, title: currentTitle });
    }, []);
    const handleDeleteWorkspace = React.useCallback((workspaceId) => {
      const currentManifest = manifestRef.current ?? { projects: [] };
      const impact = pruneWorkspaceFromManifest(currentManifest, workspaceId);
      if (impact.updatedProjects.length === 0 && impact.removedProjects.length === 0) {
        void ctx2.workspaces.delete(workspaceId).catch((cause) => {
          setError(interpolate(t("saveFailed"), { message: cause?.message ?? String(cause) }));
        });
        return;
      }
      const ws = (snapshotRef.current?.items ?? []).find((item) => item.workspaceId === workspaceId);
      setDeletingWorkspace({
        workspaceId,
        title: ws?.title || workspaceId,
        updatedProjects: impact.updatedProjects,
        removedProjects: impact.removedProjects
      });
    }, [ctx2, t]);
    return h(
      React.Fragment,
      null,
      usePanelInfo !== void 0 && h(PanelSeatProbe, { usePanelInfo, onChange: setPanelActive }),
      useSectionScroller !== void 0 && h(SectionScrollerProbe, { useSectionScroller, onBind: handleBindScroller }),
      error.length > 0 && h("div", { className: "loom-empty-section loom-warn" }, error),
      notice.length > 0 && h("div", { className: "loom-empty-section loom-muted" }, notice),
      sessionsPending && !sessionState?.ids?.length ? h(
        "div",
        { className: "loom-empty-section" },
        h("div", { role: "status" }, t(sessionsSlow ? "sessionsUnavailable" : "sessionsLoading")),
        h("button", { type: "button", className: "loom-more", onClick: refreshSessions }, t("retrySessions"))
      ) : h(LoomSidebar, {
        projects,
        manifestReady: manifest !== void 0,
        snapshot,
        sessionState: sidebarSessionState,
        sessionBindings: bindings,
        panelActive,
        bindScrollerRef,
        jumpRequest,
        actionsRef,
        loomStore,
        hiddenWorkspaceIds: sandboxWorkspaceIds,
        t,
        onAdvancedSearch: handleAdvancedSearch,
        searchEntryLabel: t("advancedSearch"),
        // Open through the navigation face, NOT `ctx.sessions.open` directly.
        onOpenSession: handleOpenSession,
        onStartSession: handleStartSession,
        onNewProject: handleNewProject,
        onEditProject: handleEditProject,
        onConvertWorkspace: handleConvertWorkspace,
        onOpenOrganize: handleOpenOrganize,
        onOpenManageFolders: handleOpenManageFolders,
        onDeleteProject: handleDeleteProject,
        onPreflightProject: handlePreflightProject,
        // The 聊天 section's own entry point and its storage / mode menu.
        chatsCwd,
        chatMode,
        chatRootPath: sandboxInfo.rootPath || sandboxInfo.defaultRootPath,
        sandboxSessionIds,
        sandboxPaths,
        onNewChat: handleNewChat,
        onChangeChatStorage: handleChangeChatStorage,
        onManageTempFiles: handleManageTempFiles,
        onToggleChatMode: handleToggleChatMode,
        onSetChatsCwd: handleSetChatsCwd,
        onMigrateSession: handleMigrateSession,
        onGraduateSession: handleGraduateSession,
        onAssignProject: handleAssignProject,
        onTogglePin: handleTogglePin,
        // Session verbs. `rename` is a per-session property, not a list verb, so
        // it resolves the session binding first — the list store has no rename.
        onRenameSession: handleRenameSession,
        onForkSession: handleForkSession,
        onArchiveSession: handleArchiveSession,
        onRenameWorkspace: handleRenameWorkspace,
        onDeleteWorkspace: handleDeleteWorkspace
      }),
      picking !== null && h(FolderPickerModal, {
        initialPath: picking.initialPath,
        // The two BROWSE verbs. Bound to `ctx` rather than to the roomier
        // `listDirectory`/`createDirectory` on the navigation face for the same
        // reason: they are the primitive pair the wire actually exposes.
        browse: {
          list: (path) => {
            const navigation = ctx2.get("uiWorkspace");
            if (navigation === void 0 || typeof navigation.listDirectory !== "function") {
              return Promise.reject(new Error("no directory browser"));
            }
            return navigation.listDirectory(path);
          }
        },
        t,
        onClose: () => settlePicking({ cancelled: true }),
        onPicked: (path) => settlePicking({ path })
      }),
      preflighting !== null && h(PreflightModal, {
        project: preflighting,
        bridge: bridge2,
        t,
        onClose: () => setPreflighting(null),
        onEdit: () => {
          const target = preflighting;
          setPreflighting(null);
          setEditing(target);
        }
      }),
      renaming !== null && h(
        Modal,
        {
          open: true,
          onClose: () => setRenaming(null),
          // One dialog serves both verbs: a session rename and a workspace rename
          // ask for exactly the same thing — a new name.
          title: t(renaming.kind === "session" ? "renameSession" : "renameWorkspace"),
          closeLabel: t("cancel"),
          footer: h(
            React.Fragment,
            null,
            h(Button, { variant: "outline", onClick: () => setRenaming(null) }, t("cancel")),
            h(Button, {
              variant: "primary",
              onClick: () => {
                const target = renaming;
                const next = target.title.trim();
                setRenaming(null);
                if (next.length === 0) return;
                if (target.kind === "session") {
                  const session = ctx2.sessions?.binding(target.id)?.session;
                  if (session !== void 0) void session.rename(next);
                } else {
                  void ctx2.workspaces.rename(target.id, next).catch(() => {
                  });
                }
              }
            }, t("save"))
          )
        },
        h(Input, {
          className: "loom-input",
          value: renaming.title,
          maxLength: 120,
          "aria-label": t(renaming.kind === "session" ? "renameSession" : "renameWorkspace"),
          onChange: (event) => setRenaming((current) => ({ ...current, title: event.target.value }))
        })
      ),
      editing !== null && h(ProjectEditor, {
        project: editing.id === void 0 ? void 0 : editing,
        initialTitle: editing.initialTitle ?? "",
        initialWorkspaceIds: editing.initialWorkspaceIds ?? [],
        workspaces: visibleWorkspaces,
        snapshot: visibleSnapshot,
        sessionState,
        sessionBindings: bindings,
        projects,
        open: picking === null,
        onPickFolder: () => pickFolder(void 0),
        onCreateWorkspace: (path) => ctx2.workspaces.create({ path }),
        onSave: async (project, adoptSessionIds) => {
          const currentProjects = manifestRef.current?.projects ?? projects;
          const result = await put({
            projects: [...currentProjects.filter((item) => item.id !== project.id), project]
          });
          if (!result.ok) return result;
          if (Array.isArray(adoptSessionIds) && adoptSessionIds.length > 0) {
            await setSessionBindingsBatch(adoptSessionIds.map((sessionId) => ({
              sessionId,
              projectId: project.id
            })));
          }
          if (editing?.returnToGraduate) {
            setGraduating((prev) => prev ? { ...prev, selectedProjectId: project.id } : prev);
          }
          return result;
        },
        onClose: () => setEditing(null),
        t
      }),
      storageOpen && h(ChatStorageModal, {
        currentRoot: chatsCwd || sandboxInfo.rootPath,
        defaultRoot: sandboxInfo.defaultRootPath,
        open: picking === null,
        onPickFolder: () => pickFolder(chatsCwd || sandboxInfo.rootPath || void 0),
        bridge: bridge2,
        t,
        onClose: () => setStorageOpen(false),
        onMigrated: async (res) => {
          if (res?.manifest) {
            manifestRef.current = res.manifest;
            if (typeof res.revision === "string") revisionRef.current = res.revision;
            setManifest(res.manifest);
          }
          const navigation = ctx2.get("uiWorkspace");
          const pinned = new Set(snapshot && snapshot.pinnedSessionIds || []);
          const currentId = Object.values(sessionState && sessionState.byId || {}).find((s) => (s?.retainedBy?.mainView ?? 0) > 0)?.id;
          for (const pair of res?.migratedSessions || []) {
            if (!pair?.oldSessionId || !pair?.newSessionId) continue;
            if (navigation) {
              try {
                await navigation.archiveSession(pair.oldSessionId);
              } catch {
              }
              if (pinned.has(pair.oldSessionId) && typeof navigation.pinSession === "function") {
                try {
                  await navigation.pinSession(pair.newSessionId);
                } catch {
                }
              }
              if (currentId === pair.oldSessionId) {
                navigation.openSession(pair.newSessionId);
              }
            }
          }
          deleteBackingWorkspaces(res?.deletedWorkspaceIds);
          await refreshBindings();
          await refreshSandboxes();
        }
      }),
      tempOpen && h(ManageTempFilesModal, {
        open: true,
        bridge: bridge2,
        sessionState,
        t,
        onChangeStorage: () => setStorageOpen(true),
        onDeletedWorkspaces: deleteBackingWorkspaces,
        onClose: () => {
          setTempOpen(false);
          void refreshSandboxes();
        }
      }),
      graduating !== null && h(GraduateChatModal, {
        sessionId: graduating.id,
        sessionTitle: graduating.title,
        projects,
        snapshot,
        selectedProjectId: graduating.selectedProjectId,
        open: editing === null,
        bridge: bridge2,
        t,
        onCreateProject: () => setEditing({ returnToGraduate: true }),
        onOpenSession: (sessionId) => {
          const navigation = ctx2.get("uiWorkspace");
          if (navigation !== void 0) navigation.openSession(sessionId);
        },
        onGraduated: async (res) => {
          const navigation = ctx2.get("uiWorkspace");
          const pinned = new Set(snapshot && snapshot.pinnedSessionIds || []);
          if (navigation && res?.sourceSessionId) {
            try {
              await navigation.archiveSession(res.sourceSessionId);
            } catch {
            }
            if (pinned.has(res.sourceSessionId) && res?.newSessionId && typeof navigation.pinSession === "function") {
              try {
                await navigation.pinSession(res.newSessionId);
              } catch {
              }
            }
          }
          deleteBackingWorkspaces(res?.deletedWorkspaceIds);
          await refreshBindings();
          await refreshSandboxes();
        },
        onClose: () => setGraduating(null)
      }),
      organizing && h(QuickOrganizeModal, {
        workspaces: visibleWorkspaces,
        projects,
        snapshot: visibleSnapshot,
        sessionState,
        sessionBindings: bindings,
        t,
        onClose: () => setOrganizing(false),
        onConvertEach: async (selectedRows) => {
          const nowIso = (/* @__PURE__ */ new Date()).toISOString();
          const currentProjects = manifestRef.current?.projects ?? projects;
          const created = [];
          const bindingEntries = [];
          for (const row of selectedRows) {
            const id = `loom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${created.length}`;
            created.push({
              id,
              title: row.title,
              members: [{ workspaceId: row.workspaceId, role: "writable" }],
              defaultWorkspaceId: row.workspaceId,
              createdAt: nowIso,
              updatedAt: nowIso
            });
            for (const sessionId of row.legacyIds || []) {
              bindingEntries.push({ sessionId, projectId: id });
            }
          }
          const result = await put({ projects: [...currentProjects, ...created] });
          if (!result.ok) return result;
          if (bindingEntries.length > 0) {
            await setSessionBindingsBatch(bindingEntries);
          }
          return result;
        },
        onMergeSelected: (selectedRows) => {
          setOrganizing(false);
          setEditing({
            initialTitle: selectedRows.length === 1 ? selectedRows[0].title : "",
            initialWorkspaceIds: selectedRows.map((row) => row.workspaceId)
          });
        }
      }),
      managingFolders && h(ManageFoldersModal, {
        snapshot: visibleSnapshot,
        projects,
        sessionState,
        open: renaming === null && deletingWorkspace === null,
        t,
        onClose: () => setManagingFolders(false),
        onJumpToProject: (proj) => {
          setManagingFolders(false);
          setJumpRequest({ key: proj.key, nonce: Date.now() });
        },
        onRenameWorkspace: (workspaceId, currentTitle) => setRenaming({ kind: "workspace", id: workspaceId, title: currentTitle }),
        onDeleteWorkspace: (workspaceId) => {
          const currentManifest = manifestRef.current ?? { projects };
          const impact = pruneWorkspaceFromManifest(currentManifest, workspaceId);
          if (impact.updatedProjects.length === 0 && impact.removedProjects.length === 0) {
            void ctx2.workspaces.delete(workspaceId).catch((cause) => {
              setError(interpolate(t("saveFailed"), { message: cause?.message ?? String(cause) }));
            });
            return;
          }
          const ws = (snapshot?.items ?? []).find((item) => item.workspaceId === workspaceId);
          setDeletingWorkspace({
            workspaceId,
            title: ws?.title || workspaceId,
            updatedProjects: impact.updatedProjects,
            removedProjects: impact.removedProjects
          });
        }
      }),
      deleting !== null && h(Modal, {
        open: true,
        onClose: () => setDeleting(null),
        title: t("deleteProjectTitle"),
        closeLabel: t("cancel"),
        description: interpolate(t("deleteProjectConfirm"), { title: deleting.title }),
        footer: h(
          React.Fragment,
          null,
          h(Button, { variant: "outline", onClick: () => setDeleting(null) }, t("cancel")),
          h(Button, {
            variant: "primary",
            onClick: () => {
              const target = deleting;
              setDeleting(null);
              void put({ projects: projects.filter((item) => item.id !== target.id) }).then(() => refreshBindings());
            }
          }, t("confirmDelete"))
        )
      }),
      deletingWorkspace !== null && h(
        Modal,
        {
          open: true,
          onClose: () => setDeletingWorkspace(null),
          title: t("deleteWorkspaceTitle"),
          closeLabel: t("cancel"),
          description: interpolate(t("deleteWorkspaceConfirm"), { title: deletingWorkspace.title }),
          footer: h(
            React.Fragment,
            null,
            h(Button, { variant: "outline", onClick: () => setDeletingWorkspace(null) }, t("cancel")),
            h(Button, {
              variant: "primary",
              onClick: () => {
                const target = deletingWorkspace;
                setDeletingWorkspace(null);
                void (async () => {
                  try {
                    await ctx2.workspaces.delete(target.workspaceId);
                    const latest = pruneWorkspaceFromManifest(manifestRef.current ?? { projects }, target.workspaceId);
                    if (latest.updatedProjects.length > 0 || latest.removedProjects.length > 0) {
                      await put({ projects: latest.manifest.projects });
                      if (latest.removedProjects.length > 0) void refreshBindings();
                    }
                  } catch (cause) {
                    setError(interpolate(t("saveFailed"), { message: cause?.message ?? String(cause) }));
                  }
                })();
              }
            }, t("confirmDelete"))
          )
        },
        h(
          "div",
          { className: "loom-preflight" },
          deletingWorkspace.removedProjects.length > 0 && h(
            "div",
            { className: "loom-preflight-callout loom-preflight-callout-warn" },
            interpolate(t("deleteWorkspaceDeletesProjects"), {
              projects: deletingWorkspace.removedProjects.map((item) => item.title).join("\u3001")
            })
          ),
          deletingWorkspace.updatedProjects.length > 0 && h(
            "div",
            { className: "loom-preflight-callout" },
            interpolate(t("deleteWorkspaceUpdatesProjects"), {
              projects: deletingWorkspace.updatedProjects.map((item) => item.title).join("\u3001")
            })
          ),
          h("div", { className: "loom-muted" }, t("deleteWorkspaceKeepsFiles"))
        )
      ),
      assigning !== null && h(AssignProjectModal, {
        sessionTitle: assigning.title,
        currentBinding: bindings[assigning.id] === void 0 ? void 0 : bindings[assigning.id].projectId,
        projects,
        t,
        onClose: () => setAssigning(null),
        onSelect: (projectId) => {
          const target = assigning;
          setAssigning(null);
          void setSessionBinding(target.id, projectId);
        }
      }),
      migrating !== null && h(MigrateModal, {
        sessionId: migrating.id,
        sessionTitle: migrating.title,
        snapshot: visibleSnapshot,
        projects,
        bridge: bridge2,
        t,
        onClose: () => setMigrating(null),
        // Archiving is attempted by the dialog so a failure is reported beside
        // the copy that DID succeed, rather than discarding that fact.
        onArchive: (sessionId) => {
          const navigation = ctx2.get("uiWorkspace");
          if (navigation === void 0) throw new Error("uiWorkspace is unavailable");
          return navigation.archiveSession(sessionId);
        },
        onDone: (result) => {
          setMigrating(null);
          setMigrated(result);
          const sourceEntry = bindingsRef.current?.[result.sourceSessionId];
          if (sourceEntry && typeof sourceEntry.projectId === "string" && typeof result.sessionId === "string") {
            const boundProject = projects.find((item) => item.id === sourceEntry.projectId);
            const staysInProject = boundProject?.members?.some((member) => member.workspaceId === result.targetWorkspaceId);
            if (staysInProject) {
              void setSessionBinding(result.sessionId, sourceEntry.projectId);
            }
          }
        }
      }),
      // The result is a dialog of its own, because the two things it must
      // report — "the new session exists" and "the original may still be
      // listed" — are true together and need more than a toast's worth of room.
      migrated !== null && h(
        Modal,
        {
          open: true,
          onClose: () => setMigrated(null),
          title: t("migrateTitle"),
          description: interpolate(t("migrateDone"), { title: migrated.targetTitle }),
          closeLabel: t("close"),
          footer: h(
            React.Fragment,
            null,
            h(Button, { variant: "outline", onClick: () => setMigrated(null) }, t("close")),
            h(Button, {
              variant: "primary",
              onClick: () => {
                const navigation = ctx2.get("uiWorkspace");
                const target = migrated.sessionId;
                setMigrated(null);
                if (navigation !== void 0) navigation.openSession(target);
              }
            }, t("migrateOpen"))
          )
        },
        h(
          "div",
          { className: "loom-plan" },
          h("div", null, interpolate(t("migrateWillCopy"), { count: migrated.copiedEvents }) + (migrated.droppedEvents > 0 ? interpolate(t("migrateWillDrop"), { count: migrated.droppedEvents }) : "")),
          h("div", null, t("migrateSameTitle")),
          h("div", null, t("migrateContextFollows")),
          // Partial successes are stated, never swallowed: both sessions exist.
          migrated.archiveError !== void 0 && h(
            "div",
            { className: "loom-warn" },
            interpolate(t("migratePartialArchive"), { message: migrated.archiveError })
          ),
          // Attaching failed, but the copy exists AND its cwd already equals
          // the target path — so Loom's own "resident" rule still lists it
          // under that workspace. Saying what is true beats either silence or
          // the plan's generic sentence, which was here before and described
          // the wrong thing entirely.
          migrated.attached === false && h("div", { className: "loom-warn-note" }, t("migrateAttachFailed"))
        )
      )
    );
  }
  return function LoomSidebarBound(props) {
    const { useWorkspaces, useSessions, usePanelInfo, useSectionScroller, t: seatT } = props ?? {};
    if (typeof useWorkspaces !== "function" || typeof useSessions !== "function") return null;
    return h(LoomSidebarSeated, {
      useWorkspaces,
      useSessions,
      // Undefined when absent, never a substitute hook: the substitute used to
      // live here and its hook count differed from the real seat's, so a seat
      // that appeared later reshaped the caller's hook list and crashed it.
      usePanelInfo: typeof usePanelInfo === "function" ? usePanelInfo : void 0,
      useSectionScroller: typeof useSectionScroller === "function" ? useSectionScroller : void 0,
      bridge,
      ctx,
      // The panel owns its dictionaries, so a missing seat still translates.
      t: typeof seatT === "function" ? seatT : localTranslate(ctx)
    });
  };
}
function createLoomClientStore() {
  let state = {
    projects: [],
    bindings: {},
    sandboxInfo: {
      loaded: false,
      rootPath: "",
      defaultRootPath: "",
      isSystemDrive: false,
      totalBytes: 0,
      totalCount: 0,
      workspaceIds: [],
      sandboxes: []
    },
    sandboxWorkspaceIds: /* @__PURE__ */ new Set(),
    workspaces: [],
    activeTab: "projects",
    currentSessionId: void 0,
    pendingBind: null
  };
  const listeners = /* @__PURE__ */ new Set();
  return {
    getState: () => state,
    setState: (patch) => {
      if (!patch || typeof patch !== "object") return;
      let changed = false;
      for (const key of Object.keys(patch)) {
        if (!Object.is(state[key], patch[key])) {
          changed = true;
          break;
        }
      }
      if (!changed) return;
      state = { ...state, ...patch };
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }
  };
}
function useLoomStore(store) {
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    if (!store || typeof store.subscribe !== "function") return void 0;
    return store.subscribe(() => setTick((tick) => tick + 1));
  }, [store]);
  return store ? store.getState() : void 0;
}
async function ensureChatBackingTitle({
  ctx,
  targetWorkspaceId,
  workspaces = [],
  sandboxWorkspaceIds,
  chatTitle,
  fallbackTitle
} = {}) {
  if (!ctx?.workspaces || typeof ctx.workspaces.rename !== "function") return;
  if (typeof targetWorkspaceId !== "string" || targetWorkspaceId.length === 0) return;
  const list = Array.isArray(workspaces) ? workspaces : [];
  const usedTitles = new Set(list.map((ws) => ws?.title).filter((title) => typeof title === "string" && title.length > 0));
  const occupiers = list.filter((ws) => ws && ws.workspaceId !== targetWorkspaceId && ws.title === chatTitle);
  let desiredTitle = chatTitle;
  const renameTasks = [];
  for (const ws of occupiers) {
    const base = folderBaseName(ws.path);
    const isSandbox = Boolean(sandboxWorkspaceIds?.has(ws.workspaceId)) || SANDBOX_DIR_PATTERN.test(base);
    if (!isSandbox) {
      desiredTitle = typeof fallbackTitle === "string" && fallbackTitle.length > 0 ? fallbackTitle : chatTitle;
      continue;
    }
    const parts = base.split("-");
    const rawSuffix = SANDBOX_DIR_PATTERN.test(base) && parts.length > 1 ? parts[parts.length - 1] : ws.workspaceId.slice(-6);
    let archivalTitle = `${chatTitle} \xB7 ${rawSuffix}`;
    let counter = 2;
    while (usedTitles.has(archivalTitle)) {
      archivalTitle = `${chatTitle} \xB7 ${rawSuffix}-${counter}`;
      counter += 1;
    }
    usedTitles.add(archivalTitle);
    renameTasks.push(Promise.resolve(ctx.workspaces.rename(ws.workspaceId, archivalTitle)).catch(() => {
    }));
  }
  if (renameTasks.length > 0) await Promise.all(renameTasks);
  const targetWs = list.find((ws) => ws?.workspaceId === targetWorkspaceId);
  if (targetWs?.title !== desiredTitle) {
    await Promise.resolve(ctx.workspaces.rename(targetWorkspaceId, desiredTitle)).catch(() => {
    });
  }
}
function latestRowUpdatedAt(row) {
  let max = -1;
  for (const session of row?.sessions ?? []) {
    const ts = typeof session?.updatedAt === "number" ? session.updatedAt : 0;
    if (ts > max) max = ts;
  }
  return max;
}
function resolveContextualNewTarget({ activeTab, derived, sessionBindings, sandboxWorkspaceIds } = {}) {
  if (activeTab === "chats") return { kind: "chat" };
  const projectRows = Array.isArray(derived?.projectRows) ? derived.projectRows : [];
  const workspaceRows = Array.isArray(derived?.workspaceRows) ? derived.workspaceRows : [];
  const chatSessions = Array.isArray(derived?.chatSessions) ? derived.chatSessions : [];
  const currentId = derived?.current;
  const bindings = sessionBindings && typeof sessionBindings === "object" ? sessionBindings : {};
  const isSandbox = (id) => Boolean(sandboxWorkspaceIds?.has(id));
  const rowHasSession = (row, id) => Array.isArray(row?.sessions) && row.sessions.some((session) => session?.id === id);
  if (typeof currentId === "string" && currentId.length > 0) {
    if (chatSessions.some((session) => session?.id === currentId)) {
      return { kind: "chat" };
    }
    const binding = bindings[currentId];
    if (binding?.projectId === null) {
      const wsRow = workspaceRows.find((row) => rowHasSession(row, currentId) && !isSandbox(row.key));
      if (wsRow) {
        return {
          kind: "workspace",
          workspaceId: wsRow.key,
          explicitStandalone: Array.isArray(wsRow.claimedBy) && wsRow.claimedBy.length > 0
        };
      }
    } else if (typeof binding?.projectId === "string" && binding.projectId.length > 0) {
      const projRow = projectRows.find((row) => row?.project?.id === binding.projectId && row?.startWorkspaceId);
      if (projRow) {
        return { kind: "project", projectId: projRow.project.id, workspaceId: projRow.startWorkspaceId };
      }
    }
    const currentProj = projectRows.find((row) => rowHasSession(row, currentId) && row?.startWorkspaceId);
    if (currentProj) {
      return { kind: "project", projectId: currentProj.project.id, workspaceId: currentProj.startWorkspaceId };
    }
    const currentWs = workspaceRows.find((row) => rowHasSession(row, currentId) && !isSandbox(row.key));
    if (currentWs) {
      return {
        kind: "workspace",
        workspaceId: currentWs.key,
        explicitStandalone: Array.isArray(currentWs.claimedBy) && currentWs.claimedBy.length > 0
      };
    }
  }
  let bestProj = null;
  let bestProjTs = -1;
  for (const row of projectRows) {
    if (!row?.startWorkspaceId) continue;
    const ts = latestRowUpdatedAt(row);
    if (bestProj === null || ts > bestProjTs) {
      bestProj = row;
      bestProjTs = ts;
    }
  }
  if (bestProj) {
    return { kind: "project", projectId: bestProj.project.id, workspaceId: bestProj.startWorkspaceId };
  }
  let bestWs = null;
  let bestWsTs = -1;
  for (const row of workspaceRows) {
    if (isSandbox(row?.key)) continue;
    const ts = latestRowUpdatedAt(row);
    if (bestWs === null || ts > bestWsTs) {
      bestWs = row;
      bestWsTs = ts;
    }
  }
  if (bestWs) {
    return {
      kind: "workspace",
      workspaceId: bestWs.key,
      explicitStandalone: Array.isArray(bestWs.claimedBy) && bestWs.claimedBy.length > 0
    };
  }
  return { kind: "chat" };
}
function resolveHeroProject({
  sessionId,
  workspaceId,
  projects = [],
  bindings = {},
  pendingBind = null,
  sandboxWorkspaceIds,
  now = Date.now()
} = {}) {
  if (workspaceId && sandboxWorkspaceIds?.has(workspaceId)) return null;
  const list = Array.isArray(projects) ? projects : [];
  const binding = sessionId && bindings && typeof bindings === "object" ? bindings[sessionId] : void 0;
  if (binding?.projectId === null) return null;
  if (typeof binding?.projectId === "string" && binding.projectId.length > 0) {
    return list.find((project) => project?.id === binding.projectId) ?? null;
  }
  if (pendingBind && pendingBind.workspaceId === workspaceId && now - pendingBind.createdAt < 15e3) {
    if (pendingBind.projectId === null || pendingBind.projectId === void 0) return null;
    return list.find((project) => project?.id === pendingBind.projectId) ?? null;
  }
  if (typeof workspaceId === "string" && workspaceId.length > 0) {
    const matches = list.filter((project) => Array.isArray(project?.members) && project.members.some((member) => member?.workspaceId === workspaceId));
    if (matches.length === 1) return matches[0];
  }
  return null;
}
function effectiveHeroSandboxIds(workspaces, sandboxWorkspaceIds) {
  const effective = new Set(sandboxWorkspaceIds || []);
  for (const ws of workspaces || []) {
    if (!ws || typeof ws.workspaceId !== "string" || ws.workspaceId.length === 0) continue;
    if (SANDBOX_DIR_PATTERN.test(folderBaseName(ws.path))) effective.add(ws.workspaceId);
  }
  return effective;
}
function renderHeroMenuLabel(title, meta) {
  if (!meta) return title;
  return h(
    "span",
    { className: "loom-hero-menu-label" },
    h("span", { className: "loom-hero-menu-title" }, title),
    h("span", { className: "loom-hero-menu-meta" }, meta)
  );
}
function buildHeroPickerEntries({ projects = [], workspaces = [], sandboxWorkspaceIds, query = "", t } = {}) {
  const wsList = Array.isArray(workspaces) ? workspaces : [];
  const effectiveSandboxIds = effectiveHeroSandboxIds(wsList, sandboxWorkspaceIds);
  const workspaceById = new Map(wsList.map((ws) => [ws.workspaceId, ws]));
  const claimedIds = /* @__PURE__ */ new Set();
  for (const project of projects || []) {
    for (const member of project?.members ?? []) {
      if (typeof member?.workspaceId === "string" && member.workspaceId.length > 0) {
        claimedIds.add(member.workspaceId);
      }
    }
  }
  const needle = String(query ?? "").trim().toLowerCase();
  const targetMap = /* @__PURE__ */ new Map();
  const projectEntries = [];
  let totalResolvableProjects = 0;
  for (const project of projects || []) {
    const rawMembers = [];
    const seenMemberIds = /* @__PURE__ */ new Set();
    for (const member of project?.members ?? []) {
      const wsId = member?.workspaceId;
      if (typeof wsId !== "string" || wsId.length === 0 || seenMemberIds.has(wsId)) continue;
      if (effectiveSandboxIds.has(wsId)) continue;
      const ws = workspaceById.get(wsId);
      if (!ws) continue;
      seenMemberIds.add(wsId);
      rawMembers.push({ member, ws });
    }
    if (rawMembers.length === 0) continue;
    totalResolvableProjects += 1;
    const startWsId = projectStartWorkspaceId(project, workspaceById) ?? rawMembers[0].ws.workspaceId;
    const members = [...rawMembers].sort((left, right) => {
      const leftStart = left.ws.workspaceId === startWsId ? 0 : 1;
      const rightStart = right.ws.workspaceId === startWsId ? 0 : 1;
      return leftStart - rightStart;
    });
    const silk = projectSilkColor(project.id);
    const projIcon = h("span", {
      className: "loom-hero-menu-proj-icon",
      style: silk ? { color: silk } : void 0,
      "aria-hidden": "true"
    }, h(IconLayersOutlineRegular, { size: 15 }));
    const projectTitle = project.title || project.id;
    if (needle === "") {
      if (members.length === 1) {
        const entryId = `project:${project.id}:${startWsId}`;
        targetMap.set(entryId, { kind: "project", projectId: project.id, workspaceId: startWsId });
        projectEntries.push({ id: entryId, label: projectTitle, icon: projIcon });
      } else {
        const submenu = members.map(({ member, ws }) => {
          const entryId = `project:${project.id}:${ws.workspaceId}`;
          targetMap.set(entryId, { kind: "project", projectId: project.id, workspaceId: ws.workspaceId });
          const wsTitle = ws.title || ws.path || ws.workspaceId;
          const metaParts = [];
          if (ws.workspaceId === startWsId) metaParts.push(t("defaultStart"));
          if (member.role === "readonly") metaParts.push(t("readonly"));
          return {
            id: entryId,
            label: renderHeroMenuLabel(wsTitle, metaParts.join(" \xB7 ")),
            icon: h(IconFolderCloseRegular, { size: 15 })
          };
        });
        projectEntries.push({
          id: `project-group:${project.id}`,
          label: renderHeroMenuLabel(projectTitle, interpolate(t("heroFolderCount"), { count: members.length })),
          icon: projIcon,
          submenu
        });
      }
    } else {
      const projectMatches = String(projectTitle).toLowerCase().includes(needle);
      const matchingMembers = projectMatches ? members : members.filter(({ ws }) => String(ws.title ?? "").toLowerCase().includes(needle) || String(ws.path ?? "").toLowerCase().includes(needle));
      for (const { member, ws } of matchingMembers) {
        const entryId = `project:${project.id}:${ws.workspaceId}`;
        targetMap.set(entryId, { kind: "project", projectId: project.id, workspaceId: ws.workspaceId });
        const wsTitle = ws.title || ws.path || ws.workspaceId;
        const metaParts = [];
        if (members.length > 1 && ws.workspaceId === startWsId) metaParts.push(t("defaultStart"));
        if (member.role === "readonly") metaParts.push(t("readonly"));
        const labelText = members.length === 1 ? projectTitle : `${projectTitle} \xB7 ${wsTitle}`;
        projectEntries.push({
          id: entryId,
          label: renderHeroMenuLabel(labelText, metaParts.join(" \xB7 ")),
          icon: projIcon
        });
      }
    }
  }
  const standaloneAll = wsList.filter((ws) => ws && typeof ws.workspaceId === "string" && ws.workspaceId.length > 0 && !effectiveSandboxIds.has(ws.workspaceId) && !claimedIds.has(ws.workspaceId));
  const standaloneMatching = needle === "" ? standaloneAll : standaloneAll.filter((ws) => String(ws.title ?? "").toLowerCase().includes(needle) || String(ws.path ?? "").toLowerCase().includes(needle));
  const standaloneEntries = standaloneMatching.map((ws) => {
    const entryId = `ws:${ws.workspaceId}`;
    targetMap.set(entryId, { kind: "workspace", workspaceId: ws.workspaceId });
    return {
      id: entryId,
      label: ws.title || ws.path || ws.workspaceId,
      icon: h(IconFolderCloseRegular, { size: 15 })
    };
  });
  const items = [];
  if (projectEntries.length > 0) {
    items.push({ type: "label", id: "::label-projects", text: t("heroGroupProjects") });
    items.push(...projectEntries);
  }
  if (standaloneEntries.length > 0) {
    items.push({ type: "label", id: "::label-folders", text: t("heroGroupFolders") });
    items.push(...standaloneEntries);
  }
  const pureChatLabel = t("heroPureChat");
  const includeChat = needle === "" || pureChatLabel.toLowerCase().includes(needle) || String(t("sectionChats")).toLowerCase().includes(needle) || "chat".includes(needle);
  if (includeChat) {
    if (items.length > 0) items.push({ type: "separator", id: "::sep-chat" });
    items.push({
      id: "::loom-chat",
      label: pureChatLabel,
      icon: h(IconNewChatOutlineRegular, { size: 15 })
    });
  }
  const footer = [{
    id: "::loom-new-project",
    label: t("heroNewProject"),
    icon: h(IconPlusOutlineRegular, { size: 15 })
  }];
  return {
    items,
    footer,
    targetMap,
    showSearch: totalResolvableProjects + standaloneAll.length > 1,
    effectiveSandboxIds
  };
}
function createHeroWorkspacePicker({ ctx, loomStore, actionsRef }) {
  const fallbackTranslate = localTranslate(ctx);
  function HeroWorkspacePickerBody({ open, anchorRef, selectedId, onPick, onClose, workspaces, t }) {
    const fallbackRef = React.useRef(null);
    const storeState = useLoomStore(loomStore) ?? {};
    const [query, setQuery] = React.useState("");
    const menuData = React.useMemo(
      () => buildHeroPickerEntries({
        projects: storeState.projects,
        workspaces,
        sandboxWorkspaceIds: storeState.sandboxWorkspaceIds,
        query,
        t
      }),
      [storeState.projects, workspaces, storeState.sandboxWorkspaceIds, query, t]
    );
    React.useEffect(() => {
      if ((!open || !menuData.showSearch) && query !== "") setQuery("");
    }, [open, menuData.showSearch, query]);
    let menuSelectedId;
    if (typeof selectedId === "string" && selectedId.length > 0) {
      if (menuData.effectiveSandboxIds.has(selectedId)) {
        menuSelectedId = "::loom-chat";
      } else {
        const activeProject = resolveHeroProject({
          sessionId: storeState.currentSessionId,
          workspaceId: selectedId,
          projects: storeState.projects,
          bindings: storeState.bindings,
          pendingBind: storeState.pendingBind,
          sandboxWorkspaceIds: menuData.effectiveSandboxIds
        });
        menuSelectedId = activeProject ? `project:${activeProject.id}:${selectedId}` : `ws:${selectedId}`;
      }
    }
    const handleSelect = React.useCallback((id) => {
      if (id === "::loom-new-project") {
        onClose?.();
        actionsRef?.openNewProject?.();
        return;
      }
      if (id === "::loom-chat") {
        onClose?.();
        void (async () => {
          try {
            if (typeof actionsRef?.ensureChatWorkspace === "function") {
              const wsId = await actionsRef.ensureChatWorkspace({ forHeroPick: true });
              if (typeof wsId === "string" && wsId.length > 0) {
                onPick?.(wsId);
                return;
              }
            }
          } catch {
          }
          void actionsRef?.startChat?.();
        })();
        return;
      }
      const target = menuData.targetMap.get(id);
      if (!target) return;
      if (target.kind === "project") {
        actionsRef?.recordPendingBind?.({ workspaceId: target.workspaceId, projectId: target.projectId });
        onPick?.(target.workspaceId);
      } else if (target.kind === "workspace") {
        actionsRef?.recordPendingBind?.({ workspaceId: target.workspaceId, projectId: void 0 });
        onPick?.(target.workspaceId);
      }
    }, [menuData.targetMap, onClose, onPick]);
    return h(Menu, {
      open: Boolean(open),
      anchor: null,
      anchorRef: anchorRef ?? fallbackRef,
      items: menuData.items,
      footer: menuData.footer,
      search: menuData.showSearch ? {
        label: t("heroSearchPlaceholder"),
        value: query,
        onChange: setQuery,
        emptyMessage: t("heroNoResults"),
        skipAutoFocusOnTouch: true
      } : void 0,
      maxVisibleRows: 8,
      selectedId: menuSelectedId,
      onSelect: handleSelect,
      onClose,
      side: "bottom",
      portal: true,
      listClassName: "loom-hero-picker-menu"
    });
  }
  function HeroWorkspacePickerSeated(props) {
    const workspaces = props.useWorkspaces((state) => state?.items ?? []);
    return h(HeroWorkspacePickerBody, { ...props, workspaces });
  }
  function HeroWorkspacePickerUnseated(props) {
    const storeState = useLoomStore(loomStore);
    return h(HeroWorkspacePickerBody, { ...props, workspaces: storeState?.workspaces ?? [] });
  }
  return function LoomHeroWorkspacePicker(props) {
    const t = typeof props?.t === "function" ? props.t : fallbackTranslate;
    if (typeof props?.useWorkspaces === "function") {
      return h(HeroWorkspacePickerSeated, { ...props, t });
    }
    return h(HeroWorkspacePickerUnseated, { ...props, t });
  };
}
function createHeroProjectBadge({ ctx, loomStore, actionsRef }) {
  const fallbackTranslate = localTranslate(ctx);
  function HeroProjectBadgeBody({ sessionId, workspaces, t }) {
    const storeState = useLoomStore(loomStore) ?? {};
    const wsList = Array.isArray(workspaces) ? workspaces : [];
    const effectiveSandboxIds = effectiveHeroSandboxIds(wsList, storeState.sandboxWorkspaceIds);
    const ws = typeof sessionId === "string" && sessionId.length > 0 ? wsList.find((item) => Array.isArray(item?.sessionIds) && item.sessionIds.includes(sessionId)) : void 0;
    const project = resolveHeroProject({
      sessionId,
      workspaceId: ws?.workspaceId,
      projects: storeState.projects,
      bindings: storeState.bindings,
      pendingBind: storeState.pendingBind,
      sandboxWorkspaceIds: effectiveSandboxIds
    });
    if (!project) return null;
    const silk = projectSilkColor(project.id);
    const memberCount = Array.isArray(project.members) ? project.members.length : 0;
    const button = h(
      "button",
      {
        type: "button",
        className: "loom-hero-project-chip",
        style: silk ? { "--loom-silk": silk } : void 0,
        "aria-label": t("heroPreflightTip"),
        onClick: () => actionsRef?.openPreflight?.(project)
      },
      h(
        "span",
        { className: "loom-hero-project-chip-icon", "aria-hidden": "true" },
        h(IconLayersOutlineRegular, { size: 13 })
      ),
      h("span", { className: "loom-hero-project-chip-title" }, project.title || project.id),
      memberCount > 1 && h(
        "span",
        { className: "loom-hero-project-chip-count" },
        `\xB7 ${interpolate(t("heroFolderCount"), { count: memberCount })}`
      )
    );
    return Tooltip ? h(Tooltip, { label: t("heroPreflightTip"), delayMs: 300, side: "bottom" }, button) : button;
  }
  function HeroProjectBadgeSeated(props) {
    const workspaces = props.useWorkspaces((state) => state?.items ?? []);
    return h(HeroProjectBadgeBody, { ...props, workspaces });
  }
  function HeroProjectBadgeUnseated(props) {
    const storeState = useLoomStore(loomStore);
    return h(HeroProjectBadgeBody, { ...props, workspaces: storeState?.workspaces ?? [] });
  }
  return function LoomHeroProjectBadge(props) {
    const t = typeof props?.t === "function" ? props.t : fallbackTranslate;
    if (typeof props?.useWorkspaces === "function") {
      return h(HeroProjectBadgeSeated, { ...props, t });
    }
    return h(HeroProjectBadgeUnseated, { ...props, t });
  };
}
function apply(ctx) {
  ctx.effect(installStyles, "dsh-loom: styles");
  ctx.effect(() => ctx.locale.register(NS, dictionaries), "dsh-loom: dictionaries");
  const bridge = createBridge(ctx);
  const search = createSearchPanel({ bridge, ctx, translate: localTranslate(ctx) });
  const loomStore = createLoomClientStore();
  const actionsRef = {
    startChat: null,
    ensureChatWorkspace: null,
    startContextualNewSession: null,
    selectChatsTab: null,
    openNewProject: null,
    openPreflight: null,
    recordPendingBind: null
  };
  const probe = (read) => {
    try {
      return read();
    } catch (error) {
      return `unavailable: ${error instanceof Error ? error.message : String(error)}`;
    }
  };
  report(bridge, {
    event: "apply",
    ok: true,
    hasSlots: ctx.slots !== void 0,
    hasInject: typeof ctx.slots?.inject === "function",
    hasRegister: typeof ctx.slots?.register === "function",
    // A slot that is not yet DECLARED makes `slots.inject` return early, so this
    // records whether the declaration had already landed when Loom applied.
    sidebarSpec: probe(() => ctx.slots.spec("sidebar") !== void 0),
    workspacesSpec: probe(() => ctx.slots.spec("sidebar.workspaces") !== void 0)
  });
  ctx.slots.inject("main", contribute(
    ctx,
    bridge,
    "main",
    { name: "main", key: PANEL_ID, locale: NS },
    search.SearchPanel
  ));
  const landingSlot = "conversation.session.header.utilities";
  ctx.slots.inject(landingSlot, contribute(
    ctx,
    bridge,
    landingSlot,
    { name: landingSlot, id: PANEL_ID, locale: NS },
    search.SearchLanding
  ));
  try {
    ctx.slots.inject("sidebar.workspaces", contribute(
      ctx,
      bridge,
      "sidebar.workspaces",
      { name: "sidebar.workspaces", priority: -100, locale: NS },
      LoomSidebarHost({ bridge, ctx, search, actionsRef, loomStore })
    ));
    report(bridge, { event: "inject", slot: "sidebar.workspaces", ok: true });
  } catch (error) {
    report(bridge, {
      event: "inject",
      slot: "sidebar.workspaces",
      ok: false,
      message: String(error?.message ?? error),
      stack: String(error?.stack ?? "").slice(0, 1200)
    });
  }
  try {
    ctx.slots.inject("conversation.hero.workspace", contribute(
      ctx,
      bridge,
      "conversation.hero.workspace",
      { name: "conversation.hero.workspace", priority: -100, locale: NS },
      createHeroWorkspacePicker({ ctx, loomStore, actionsRef })
    ));
    report(bridge, { event: "inject", slot: "conversation.hero.workspace", ok: true });
  } catch (error) {
    report(bridge, {
      event: "inject",
      slot: "conversation.hero.workspace",
      ok: false,
      message: String(error?.message ?? error),
      stack: String(error?.stack ?? "").slice(0, 1200)
    });
  }
  try {
    ctx.slots.inject("conversation.hero.options", contribute(
      ctx,
      bridge,
      "conversation.hero.options",
      { name: "conversation.hero.options", id: "dsh-loom:hero-project", locale: NS },
      createHeroProjectBadge({ ctx, loomStore, actionsRef })
    ));
    report(bridge, { event: "inject", slot: "conversation.hero.options", ok: true });
  } catch (error) {
    report(bridge, {
      event: "inject",
      slot: "conversation.hero.options",
      ok: false,
      message: String(error?.message ?? error),
      stack: String(error?.stack ?? "").slice(0, 1200)
    });
  }
  try {
    ctx.slots.inject("sidebar.session.action", contribute(
      ctx,
      bridge,
      "sidebar.session.action",
      { name: "sidebar.session.action", id: "dsh-loom:tools-collapse", locale: NS },
      createToolsCollapseAction(ctx, actionsRef)
    ));
    report(bridge, { event: "inject", slot: "sidebar.session.action", ok: true });
  } catch (error) {
    report(bridge, {
      event: "inject",
      slot: "sidebar.session.action",
      ok: false,
      message: String(error?.message ?? error),
      stack: String(error?.stack ?? "").slice(0, 1200)
    });
  }
}
module.exports = {
  ChatStorageModal,
  GraduateChatModal,
  LoomSidebar,
  LoomSidebarHost,
  ManageFoldersModal,
  ManageTempFilesModal,
  MigrateModal,
  PreflightModal,
  PreflightPanel,
  ProjectEditor,
  QuickOrganizeModal,
  apply,
  buildHeroPickerEntries,
  createBridge,
  createHeroProjectBadge,
  createHeroWorkspacePicker,
  createLoomClientStore,
  createToolsCollapseAction,
  deriveSections,
  ensureChatBackingTitle,
  inject,
  name,
  renderPlanText,
  resolveContextualNewTarget,
  resolveHeroProject
};
return module.exports; } });
