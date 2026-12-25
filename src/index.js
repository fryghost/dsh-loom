/**
 * dsh-loom host half.
 *
 * Responsibilities:
 *   1. persist the project manifest under `$DSH_HOME/projects/manifest.json`;
 *   2. expose manifest reads/writes plus a context-plan preflight on the
 *      carrier's shared `/api` channel (see `./core/bridge.cjs` for why the
 *      channel is shared rather than private);
 *   3. register the skill provider that lets sibling folders contribute.
 *
 * Optional services are read with `ctx.get()` rather than declared in `inject`,
 * because Loom must remain loadable in compositions that lack a workspace
 * registry or a skills registry — degrading to "display only" is acceptable,
 * refusing to load is not.
 */

import { homedir } from 'node:os';
import { join } from 'node:path';
import { appendFile, lstat, mkdir, readFile, realpath, rename, stat } from 'node:fs/promises';

import { loadManifest, loadManifestCached, saveManifest } from './host/manifest-store.js';
import {
  defaultSandboxesPath,
  getGraduationNote,
  isManagedPathInStore,
} from './host/chat-sandbox-store.js';
import {
  cleanupChatSandboxesOp,
  createChatSandboxOp,
  graduateChatToProjectOp,
  listChatSandboxesOp,
  migrateChatStorageOp,
  planChatGraduationOp,
  planChatStorageMigrationOp,
  seedSessionCopyToPath,
} from './host/chat-sandbox-ops.js';
import {
  defaultBindingsPath,
  getSessionBinding,
  loadBindings,
  loadBindingsCached,
  pruneProjectBindings,
  setBinding,
  setBindingsBatch,
} from './host/session-bindings-store.js';
import { createSkillProvider, listSkillFiles } from './host/skill-provider.js';
import { registerProjectContextInjector } from './host/context-injector.js';
import { clearFolderProfileCache, scanFolderProfile } from './host/folder-scanner.js';
import skillRootsCore from './core/skill-roots.cjs';
import contextPlanCore from './core/context-plan.cjs';
import frontmatterCore from './core/frontmatter.cjs';
import bridgeCore from './core/bridge.cjs';
import migrationCore from './core/migration-plan.cjs';
import manifestCore from './core/manifest.cjs';

import { createSessionSearchCache, searchSessionPage } from './host/session-search.js';

const { skillRootsForProject, instructionCandidatesForProject } = skillRootsCore;
const { buildContextPlan } = contextPlanCore;
const { parseSkillMetadata } = frontmatterCore;
const { BRIDGE_CHANNEL, BRIDGE_ENDPOINTS, bridgeEndpoint, bridgePath } = bridgeCore;
const { buildMigrationPlan } = migrationCore;
const { normalizeComparablePath, projectStartWorkspaceId } = manifestCore;

const CLIENT_LOG_MAX_BYTES = 1024 * 1024;
const CANONICAL_PATH_TTL_MS = 15_000;
const MAX_CANONICAL_PATH_CACHE = 512;

const canonicalPathCache = new Map();
const inFlightCanonicalPaths = new Map();
const ensuredLogDirs = new Set();

function clearCanonicalPathCache() {
  canonicalPathCache.clear();
}

const name = 'dsh-loom';
const inject = ['connection'];

function resolveDshHome(explicit) {
  if (typeof explicit === 'string' && explicit.length > 0) return explicit;
  if (typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.length > 0) return process.env.DSH_HOME;
  return join(homedir(), '.dsh');
}

/**
 * Resolve workspaceId → folder path using the optional workspace registry.
 *
 * Returns only what it can resolve. Unresolved ids are deliberately absent
 * rather than filled with a guess, so the context plan can report them as
 * gaps instead of inventing a path.
 */
function resolveWorkspaces(ctx, workspaceIds) {
  const registry = ctx.get('workspaceRegistry');
  const workspaces = new Map();
  if (registry === undefined) return workspaces;
  for (const workspaceId of workspaceIds) {
    try {
      const workspace = registry.get(workspaceId);
      if (workspace !== undefined && typeof workspace.path === 'string') {
        workspaces.set(workspaceId, workspace);
      }
    } catch {
      // An unresolvable workspace stays absent; the plan reports it.
    }
  }
  return workspaces;
}

async function resolvePaths(ctx, workspaceIds) {
  return Object.fromEntries([...resolveWorkspaces(ctx, workspaceIds)]
    .map(([id, workspace]) => [id, workspace.path]));
}

function isMissingPath(error) {
  return error?.code === 'ENOENT' || error?.code === 'ENOTDIR';
}

async function workspaceFolderStatus(path) {
  try {
    return (await stat(path)).isDirectory() ? 'ready' : 'missing';
  } catch (error) {
    return isMissingPath(error) ? 'missing' : 'unreadable';
  }
}

async function canonicalWorkspacePath(path) {
  if (typeof path !== 'string' || path.length === 0) return path;
  const cached = canonicalPathCache.get(path);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const inFlight = inFlightCanonicalPaths.get(path);
  if (inFlight !== undefined) return inFlight;
  const promise = (async () => {
    let resolved = path;
    try {
      resolved = await realpath(path);
    } catch {
      resolved = path;
    }
    canonicalPathCache.delete(path);
    while (canonicalPathCache.size >= MAX_CANONICAL_PATH_CACHE) {
      canonicalPathCache.delete(canonicalPathCache.keys().next().value);
    }
    canonicalPathCache.set(path, { value: resolved, expiresAt: Date.now() + CANONICAL_PATH_TTL_MS });
    return resolved;
  })().finally(() => {
    if (inFlightCanonicalPaths.get(path) === promise) inFlightCanonicalPaths.delete(path);
  });
  inFlightCanonicalPaths.set(path, promise);
  return promise;
}

async function configuredWritableFolders(sandboxPolicy) {
  const roots = sandboxPolicy?.additionalWritableRoots ?? [];
  const checked = await Promise.all(roots.map(async root => {
    try {
      if ((await lstat(root)).isDirectory()) return await realpath(root);
    } catch {
      // The file sandbox also omits unusable configured roots.
    }
    return undefined;
  }));
  return checked.filter(root => root !== undefined);
}

/** Gather on-disk skill inventories for every root of a project. */
async function gatherSkills(roots) {
  const rootStates = {};
  const skillsByRoot = {};
  const entries = await Promise.all(roots.map(async root => {
    const state = { exists: true };
    const recordReadError = error => {
      if (!isMissingPath(error)) state.readError = true;
    };
    const files = await listSkillFiles(root.path, {
      onReadError: error => {
        if (isMissingPath(error)) state.exists = false;
        else recordReadError(error);
      },
    });
    const parsedFiles = await Promise.all(files.map(async file => {
      try {
        const raw = await readFile(file.path, { encoding: 'utf8' });
        const parsed = parseSkillMetadata(raw);
        return parsed === undefined ? undefined : { ...parsed, path: file.path };
      } catch (error) {
        recordReadError(error);
        return undefined;
      }
    }));
    return [root.path, state, parsedFiles.filter(Boolean)];
  }));
  for (const [rootPath, state, found] of entries) {
    rootStates[rootPath] = state;
    skillsByRoot[rootPath] = found;
  }
  return { skillsByRoot, rootStates };
}

/** Gather instruction-file facts (existence + size + excerpt) for a project. */
async function gatherInstructions(candidates) {
  return Promise.all(candidates.map(async candidate => {
    try {
      const info = await stat(candidate.path);
      if (!info.isFile()) {
        return { ...candidate, exists: false, bytes: 0 };
      }
      let excerpt;
      let readError;
      try {
        const raw = await readFile(candidate.path, { encoding: 'utf8' });
        excerpt = raw.slice(0, 400);
      } catch {
        readError = true;
      }
      return {
        ...candidate,
        exists: true,
        bytes: info.size,
        ...readError === undefined ? {} : { readError },
        ...excerpt === undefined ? {} : { excerpt },
      };
    } catch (error) {
      return { ...candidate, exists: false, bytes: 0, readError: !isMissingPath(error) };
    }
  }));
}

/**
 * Gather the facts a migration plan needs from live services.
 *
 * Everything is read through `ctx.get(...)` for the reason this file's header
 * gives: the host half cannot import a single `@deepseek-ai/*` package — a
 * `link:`-installed plugin resolves none of them — so a missing capability must
 * degrade into a NAMED reason rather than a load-time failure.
 *
 * @returns `{ ok: true, plan }`, or `{ ok: false, code, message }`.
 */
async function planMigrationWith(ctx, sessionId, targetWorkspaceId) {
  const query = ctx.get('sessionQuery');
  if (query === undefined || typeof query.readSession !== 'function') {
    return { ok: false, code: 'migration-unavailable', message: 'the Host mounts no sessionQuery service' };
  }
  const registry = ctx.get('workspaceRegistry');
  if (registry === undefined) {
    return { ok: false, code: 'migration-unavailable', message: 'the Host mounts no workspaceRegistry service' };
  }

  const target = registry.get(targetWorkspaceId);
  if (target === undefined) {
    return { ok: false, code: 'workspace/not-found', message: `no workspace "${String(targetWorkspaceId)}"` };
  }

  let snapshot;
  try {
    // `readSession` returns a detached, replay-validated snapshot: no lease to
    // dispose, and it works for both a live and a cold session.
    snapshot = await query.readSession(sessionId);
  } catch (reason) {
    return {
      ok: false,
      code: 'migration-source-unreadable',
      message: reason instanceof Error ? reason.message : String(reason),
    };
  }

  // A copied session whose target folder is gone would attach to nothing and
  // sit in 聊天 looking like a failed move, so this is refused up front.
  const targetStatus = typeof target.status === 'function' ? await target.status() : 'ok';
  if (targetStatus !== 'ok') {
    return {
      ok: false,
      code: 'migration-target-missing',
      message: `the folder for workspace "${target.title}" does not exist right now`,
    };
  }

  const running = ctx.get('agents')?.get?.(sessionId)?.status === 'running';
  const plan = buildMigrationPlan({
    header: snapshot.session,
    events: snapshot.events,
    targetPath: target.path,
    targetTitle: target.title,
    running,
    normalizePath: normalizeComparablePath,
  });
  return { ok: true, plan };
}

/**
 * Copy one conversation into another workspace's folder.
 *
 * The new session's cwd IS the target folder, so DSH stores its log under that
 * folder's project directory and the workspace's own attachment validates —
 * this is the only mechanism DSH 0.2 offers, because a session's cwd is written
 * into an immutable header (see `./core/migration-plan.cjs`).
 *
 * The copy is seeded with the source's completed prefix and an exact
 * `inheritedEventCount`; DSH appends the tagged `session/end-seed` marker
 * itself when a seeded header's inherited count is shorter than its log, so
 * nothing here synthesizes events.
 *
 * `meta.parentSession` IS set, and it is not optional. A seeded copy carries
 * the source's `delivery-accepted` watermarks verbatim, and each one names the
 * SOURCE session. DSH admits a foreign-named watermark only while the header
 * says the history was inherited — `assertReleasedV4Relationships` in
 * `session-format-v3-to-v4/src/validation.ts` exempts it when
 * `parentSession !== undefined && seq < inheritedEventCount`. With the field
 * absent, all 105 watermarks read as "this session produced these, and they
 * name someone else", the artifact is rejected as
 * `current-generation delivery marker names the wrong Session`, and the session
 * cannot be opened at all.
 *
 * An earlier version omitted it to dodge Loom's own section filter, which hid
 * any session whose parent differed from itself. That traded a display problem
 * for a CORRUPTION problem, and it is the wrong way round: the fix belongs in
 * the filter (`./core/sections.cjs` now keys on `origin` alone, matching DSH),
 * never in the artifact. `origin` stays unset — this is a copy of a
 * conversation, not a delegate of it, so the copy is an ordinary session.
 *
 * @returns `{ ok: true, value }`, or `{ ok: false, code, message }`.
 */
async function migrateSessionWith(ctx, sessionId, targetWorkspaceId) {
  const agents = ctx.get('agents');
  if (agents === undefined || typeof agents.create !== 'function') {
    return { ok: false, code: 'migration-unavailable', message: 'the Host mounts no agents service' };
  }

  // Re-planned here, not reused from the preview: the session could have
  // started running, or been deleted, between the dialog rendering and the
  // click. A stale plan would copy a prefix the user never agreed to.
  const planned = await planMigrationWith(ctx, sessionId, targetWorkspaceId);
  if (!planned.ok) return planned;
  const { plan } = planned;
  if (!plan.available) {
    return { ok: false, code: `migration/${plan.reason}`, message: plan.reason, details: { reason: plan.reason } };
  }

  const target = ctx.get('workspaceRegistry').get(targetWorkspaceId);
  return seedSessionCopyToPath(ctx, sessionId, target.path, { attachWorkspace: target });
}

function createRpcHandler(ctx, dshHome, invalidateSkillCatalog = () => {}) {
  const searchCache = createSessionSearchCache();
  const readManifestFromDisk = async () => await loadManifest(dshHome);

  return async (endpoint, payload, signal) => {
    try {
      switch (endpoint) {
        case 'searchSessions': {
          const loaded = await loadManifestCached(dshHome);
          if (!loaded.ok) throw new Error(loaded.error ?? 'Could not read Loom projects');
          const bindingsLoaded = await loadBindingsCached(defaultBindingsPath(dshHome));
          const projects = loaded.manifest.projects;
          const ids = new Set(projects.flatMap(project => project.members.map(member => member.workspaceId)));
          const value = await searchSessionPage({
            queryService: ctx.get('sessionQuery'),
            persistence: ctx.get('sessionPersistence'),
            sessions: ctx.get('sessions'),
            cache: searchCache,
            projects,
            paths: await resolvePaths(ctx, ids),
            archivedIds: ctx.get('workspaceRegistry')?.archivedSessionIds ?? [],
            sessionBindings: bindingsLoaded.bindings,
            signal,
          }, payload);
          return { ok: true, value };
        }
        case 'getManifest': {
          const loaded = await readManifestFromDisk();
          return {
            ok: true,
            value: {
              manifest: loaded.manifest,
              ok: loaded.ok,
              revision: loaded.revision,
              ...loaded.error === undefined ? {} : { error: loaded.error },
              path: loaded.path,
            },
          };
        }

        case 'putManifest': {
          const bindingsPath = defaultBindingsPath(dshHome);
          const before = await readManifestFromDisk();
          const previousIds = new Set((before?.manifest?.projects ?? []).map(project => project.id));
          const saved = await saveManifest(dshHome, payload?.manifest, {
            expectedRevision: typeof payload?.expectedRevision === 'string' ? payload.expectedRevision : undefined,
          });
          if (!saved.ok) {
            return {
              ok: false,
              error: {
                code: saved.code ?? 'write-failed',
                message: saved.error,
                details: saved.code === 'manifest-conflict'
                  ? { revision: saved.revision, manifest: saved.manifest }
                  : {},
              },
            };
          }
          const nextIds = new Set((saved.manifest?.projects ?? []).map(project => project.id));
          const deletedIds = [...previousIds].filter(id => !nextIds.has(id));
          if (deletedIds.length > 0) {
            await pruneProjectBindings(bindingsPath, deletedIds).catch(() => {});
          }
          clearCanonicalPathCache();
          return { ok: true, value: { manifest: saved.manifest, path: saved.path, revision: saved.revision } };
        }

        case 'getBindings': {
          const loaded = await loadBindings(defaultBindingsPath(dshHome));
          return { ok: true, value: { bindings: loaded.bindings, path: loaded.path } };
        }

        case 'putBinding': {
          const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId.trim() : '';
          if (sessionId.length === 0) {
            return {
              ok: false,
              error: { code: 'gateway/bad-request', message: 'putBinding requires a non-empty sessionId', details: {} },
            };
          }
          const hasProjectId = payload !== null && typeof payload === 'object'
            && Object.prototype.hasOwnProperty.call(payload, 'projectId');
          const projectId = hasProjectId ? payload.projectId : undefined;
          if (projectId !== undefined && projectId !== null && typeof projectId !== 'string') {
            return {
              ok: false,
              error: { code: 'gateway/bad-request', message: 'putBinding projectId must be string, null, or undefined', details: {} },
            };
          }
          const saved = await setBinding(defaultBindingsPath(dshHome), sessionId, projectId);
          return { ok: true, value: { bindings: saved.bindings, path: saved.path } };
        }

        case 'putBindings': {
          if (!Array.isArray(payload?.entries)) {
            return {
              ok: false,
              error: { code: 'gateway/bad-request', message: 'putBindings requires an entries array', details: {} },
            };
          }
          for (const entry of payload.entries) {
            if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
              return {
                ok: false,
                error: { code: 'gateway/bad-request', message: 'putBindings entries must be objects', details: {} },
              };
            }
            const sessionId = typeof entry.sessionId === 'string' ? entry.sessionId.trim() : '';
            if (sessionId.length === 0) {
              return {
                ok: false,
                error: { code: 'gateway/bad-request', message: 'putBindings requires a non-empty sessionId for each entry', details: {} },
              };
            }
            const hasProjectId = Object.prototype.hasOwnProperty.call(entry, 'projectId');
            const projectId = hasProjectId ? entry.projectId : undefined;
            if (projectId !== undefined && projectId !== null
              && (typeof projectId !== 'string' || (projectId.length > 0 && projectId.trim().length === 0))) {
              return {
                ok: false,
                error: { code: 'gateway/bad-request', message: 'putBindings projectId must be string, null, or undefined', details: {} },
              };
            }
          }
          const saved = await setBindingsBatch(defaultBindingsPath(dshHome), payload.entries);
          return { ok: true, value: { bindings: saved.bindings, path: saved.path } };
        }

        case 'report': {
          // Client-side diagnostics land here (supports single events and batched flushes).
          const now = new Date().toISOString();
          const items = payload !== null && typeof payload === 'object'
            && payload.event === 'batch' && Array.isArray(payload.events)
            ? payload.events
            : [payload];
          const text = items
            .map(item => JSON.stringify({
              at: now,
              ...(item !== null && typeof item === 'object' ? item : { value: item }),
            }))
            .join('\n') + (items.length > 0 ? '\n' : '');
          if (text.length === 0) return { ok: true, value: { path: join(dshHome, 'loom-client.log') } };
          const file = join(dshHome, 'loom-client.log');
          if (!ensuredLogDirs.has(dshHome)) {
            await mkdir(dshHome, { recursive: true });
            ensuredLogDirs.add(dshHome);
          }
          try {
            const info = await stat(file);
            if (info.size >= CLIENT_LOG_MAX_BYTES) {
              await rename(file, `${file}.1`);
            }
          } catch {
            // Log does not exist yet (or rotate raced); proceed with append.
          }
          try {
            await appendFile(file, text, 'utf8');
          } catch (error) {
            if (isMissingPath(error)) {
              ensuredLogDirs.delete(dshHome);
              await mkdir(dshHome, { recursive: true });
              ensuredLogDirs.add(dshHome);
              await appendFile(file, text, 'utf8');
            } else {
              throw error;
            }
          }
          return { ok: true, value: { path: file } };
        }

        case 'preflight': {
          if (payload?.refresh === true) {
            invalidateSkillCatalog();
            clearCanonicalPathCache();
            clearFolderProfileCache();
          }
          const loaded = await loadManifestCached(dshHome);
          const projectId = typeof payload?.projectId === 'string' ? payload.projectId : '';
          const project = loaded.manifest.projects.find(item => item.id === projectId);
          if (project === undefined) {
            return {
              ok: false,
              error: { code: 'unknown-project', message: `no project "${projectId}"`, details: {} },
            };
          }

          const workspaces = resolveWorkspaces(ctx, project.members.map(member => member.workspaceId));
          const pathsByWorkspaceId = Object.fromEntries([...workspaces].map(([id, workspace]) => [id, workspace.path]));
          const namesByWorkspaceId = Object.fromEntries([...workspaces].map(([id, workspace]) => [id, workspace.title]));
          const requestedStart = payload?.activeWorkspaceId;
          const activeWorkspaceId = project.members.some(member => member.workspaceId === requestedStart)
            ? requestedStart
            : projectStartWorkspaceId(project);
          const { roots } = skillRootsForProject(project, pathsByWorkspaceId);
          const { candidates } = instructionCandidatesForProject(project, pathsByWorkspaceId);
          const [{ skillsByRoot, rootStates }, instructions, folderStatuses, canonicalPaths, scannedProfiles] = await Promise.all([
            gatherSkills(roots),
            gatherInstructions(candidates),
            Promise.all([...workspaces].map(async ([id, workspace]) => [id, await workspaceFolderStatus(workspace.path)])),
            Promise.all([...workspaces].map(async ([id, workspace]) => [id, await canonicalWorkspacePath(workspace.path)])),
            Promise.all(project.members.map(async member => {
              const folderPath = pathsByWorkspaceId[member.workspaceId];
              if (typeof folderPath !== 'string' || folderPath.length === 0) return undefined;
              return [member.workspaceId, await scanFolderProfile(folderPath, { note: member.note })];
            })),
          ]);
          const statusesByWorkspaceId = Object.fromEntries(folderStatuses);
          const canonicalPathsByWorkspaceId = Object.fromEntries(canonicalPaths);
          const scannedByWorkspaceId = new Map(scannedProfiles.filter(Boolean));
          const skills = ctx.get('skills');
          // The new session does not have an agent scope yet. Preview the same
          // registry catalogue at its starting directory, including native providers.
          let effectiveSkills;
          if (statusesByWorkspaceId[activeWorkspaceId] === 'ready'
            && Object.values(skillsByRoot).some(entries => entries.length > 0)) {
            const lookup = { cwd: pathsByWorkspaceId[activeWorkspaceId], signal };
            if (typeof skills?.snapshot === 'function') {
              const snapshot = await skills.snapshot(lookup);
              if (snapshot.complete) effectiveSkills = snapshot.skills;
            } else if (typeof skills?.list === 'function') {
              effectiveSkills = await skills.list(lookup);
            }
          }

          const sandboxPolicy = ctx.get('sandboxPolicy');
          const sandboxMode = sandboxPolicy?.defaultMode ?? payload?.sandboxMode ?? 'unknown';
          const supportsSessionWritableGrants = typeof sandboxPolicy?.registerWritableRoot === 'function';
          const sessionGrantedRoots = sandboxMode === 'workspace-write' && supportsSessionWritableGrants
            ? project.members
              .filter(member => member.role !== 'readonly'
                && statusesByWorkspaceId[member.workspaceId] === 'ready'
                && typeof (canonicalPathsByWorkspaceId[member.workspaceId] ?? pathsByWorkspaceId[member.workspaceId]) === 'string')
              .map(member => canonicalPathsByWorkspaceId[member.workspaceId] ?? pathsByWorkspaceId[member.workspaceId])
            : [];
          const profileEntries = project.members.map(member => {
            const folderPath = pathsByWorkspaceId[member.workspaceId];
            const status = statusesByWorkspaceId[member.workspaceId];
            if (status !== 'ready' || typeof folderPath !== 'string' || folderPath.length === 0) {
              return member.note ? [member.workspaceId, { kind: 'workspace', summary: member.note, topLevel: [], source: 'saved' }] : undefined;
            }
            return [member.workspaceId, scannedByWorkspaceId.get(member.workspaceId)];
          }).filter(entry => entry && entry[1]);
          const profilesByWorkspaceId = Object.fromEntries(profileEntries);
          const plan = buildContextPlan({
            project,
            pathsByWorkspaceId,
            canonicalPathsByWorkspaceId,
            namesByWorkspaceId,
            statusesByWorkspaceId,
            profilesByWorkspaceId,
            skillsByRoot,
            rootStates,
            instructions,
            effectiveSkills,
            sandboxMode,
            additionalWritableRoots: sandboxMode === 'workspace-write'
              ? [...await configuredWritableFolders(sandboxPolicy), ...sessionGrantedRoots]
              : [],
            activeWorkspaceId,
            platform: process.platform,
          });
          return { ok: true, value: { plan } };
        }

        case 'planMigration': {
          const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId : '';
          const targetWorkspaceId = typeof payload?.targetWorkspaceId === 'string' ? payload.targetWorkspaceId : '';
          if (sessionId.length === 0 || targetWorkspaceId.length === 0) {
            return {
              ok: false,
              error: {
                code: 'gateway/bad-request',
                message: 'planMigration needs both sessionId and targetWorkspaceId',
                details: {},
              },
            };
          }
          const planned = await planMigrationWith(ctx, sessionId, targetWorkspaceId);
          if (!planned.ok) {
            return {
              ok: false,
              error: { code: planned.code, message: planned.message, details: {} },
            };
          }
          return { ok: true, value: { plan: planned.plan } };
        }

        case 'migrateSession': {
          const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId : '';
          const targetWorkspaceId = typeof payload?.targetWorkspaceId === 'string' ? payload.targetWorkspaceId : '';
          if (sessionId.length === 0 || targetWorkspaceId.length === 0) {
            return {
              ok: false,
              error: {
                code: 'gateway/bad-request',
                message: 'migrateSession needs both sessionId and targetWorkspaceId',
                details: {},
              },
            };
          }
          const migrated = await migrateSessionWith(ctx, sessionId, targetWorkspaceId);
          if (!migrated.ok) {
            return {
              ok: false,
              error: { code: migrated.code, message: migrated.message, details: migrated.details ?? {} },
            };
          }
          return { ok: true, value: migrated.value };
        }

        case 'createChatSandbox': {
          const result = await createChatSandboxOp({ ctx, dshHome }, payload);
          return result.ok
            ? { ok: true, value: result.value }
            : { ok: false, error: { code: result.code, message: result.message, details: result.details ?? {} } };
        }

        case 'listChatSandboxes': {
          const result = await listChatSandboxesOp({ ctx, dshHome }, payload);
          return result.ok
            ? { ok: true, value: result.value }
            : { ok: false, error: { code: result.code, message: result.message, details: result.details ?? {} } };
        }

        case 'planChatStorageMigration': {
          const result = await planChatStorageMigrationOp({ ctx, dshHome }, payload);
          return result.ok
            ? { ok: true, value: result.value }
            : { ok: false, error: { code: result.code, message: result.message, details: result.details ?? {} } };
        }

        case 'migrateChatStorage': {
          const result = await migrateChatStorageOp({ ctx, dshHome }, payload);
          return result.ok
            ? { ok: true, value: result.value }
            : { ok: false, error: { code: result.code, message: result.message, details: result.details ?? {} } };
        }

        case 'planChatGraduation': {
          const result = await planChatGraduationOp({ ctx, dshHome }, payload);
          return result.ok
            ? { ok: true, value: result.value }
            : { ok: false, error: { code: result.code, message: result.message, details: result.details ?? {} } };
        }

        case 'graduateChatToProject': {
          const result = await graduateChatToProjectOp({ ctx, dshHome }, payload);
          return result.ok
            ? { ok: true, value: result.value }
            : { ok: false, error: { code: result.code, message: result.message, details: result.details ?? {} } };
        }

        case 'cleanupChatSandboxes': {
          const result = await cleanupChatSandboxesOp({ ctx, dshHome }, payload);
          return result.ok
            ? { ok: true, value: result.value }
            : { ok: false, error: { code: result.code, message: result.message, details: result.details ?? {} } };
        }

        default:
          return {
            ok: false,
            error: { code: 'unknown-endpoint', message: `dsh-loom: unknown endpoint ${JSON.stringify(endpoint)}`, details: {} },
          };
      }
    } catch (reason) {
      return {
        ok: false,
        error: { code: 'internal', message: reason instanceof Error ? reason.message : String(reason), details: {} },
      };
    }
  };
}

/**
 * Correlation id used when the carrier cannot read one from the request.
 *
 * Mirrors the carrier's own placeholder (`rpc-host.ts`,
 * `INVALID_REQUEST_RPC_ID`): the client matches the id it sent and fails the
 * call on a mismatch, so a malformed request still has to answer with the
 * response envelope rather than a bare status.
 */
const INVALID_REQUEST_RPC_ID = 'invalid-request';

/** Carrier code for an envelope the endpoint cannot accept. */
const BAD_REQUEST_CODE = 'gateway/bad-request';

/** One `server-response` envelope, in the shape the carrier's client parses. */
function bridgeResponse(rpcId, result) {
  return Response.json({ type: 'server-response', rpcId, result });
}

/**
 * Answer one request on a Loom endpoint.
 *
 * The envelope is Connection's protocol, not Loom's — `client-request` in,
 * `server-response` out, correlation id echoed back. Loom re-implements it
 * (instead of borrowing the carrier's internal framing) because an exact Fetch
 * route hands back a raw `Response`; the rules below are the carrier's own, so
 * a client that works against `/api` works against Loom:
 *
 *   - a body that is not JSON is a 400 and no envelope at all;
 *   - a malformed or misaddressed envelope is a 200 with `ok: false`, NOT an
 *     HTTP error, so the reason survives to the caller instead of collapsing
 *     into a status code the UI cannot explain;
 *   - a thrown handler is caught inside {@link createRpcHandler} and travels the
 *     same way.
 *
 * @param request - request the carrier already fenced and authenticated.
 * @param endpoint - the endpoint this route owns.
 * @param handler - Loom's endpoint handler.
 * @returns the response envelope, or 400 when the body is unreadable.
 */
async function respondToBridge(request, endpoint, handler) {
  let body;
  try {
    body = await request.json();
  } catch {
    return new Response('body is not JSON', { status: 400 });
  }

  const rpcId = typeof body?.rpcId === 'string' ? body.rpcId : INVALID_REQUEST_RPC_ID;
  // The envelope's `method` is the FULL endpoint name the caller asked for
  // (`dsh-loom/getManifest`), not the bare endpoint this route owns. That is the
  // carrier's own rule: its client puts the string it was handed into `method`
  // (`client/rpc.ts`: `method: endpoint`), and its server compares it against
  // `endpointFromPath(channel, pathname)` — which is the endpoint WITH the
  // namespace, because the path is `/api/dsh-loom/getManifest`. Comparing
  // against the bare name rejected every well-formed call, which is how this
  // shipped once already.
  const method = bridgeEndpoint(endpoint);
  const rejection = body === null || typeof body !== 'object' || Array.isArray(body)
    ? 'message is not an object'
    : body.type !== 'client-request'
      ? `type is not "client-request"`
      : typeof body.rpcId !== 'string'
        ? 'rpcId is not a string'
        : body.method !== method
          ? `method ${JSON.stringify(body.method)} does not match endpoint ${JSON.stringify(method)}`
          : undefined;
  if (rejection !== undefined) {
    return bridgeResponse(rpcId, {
      ok: false,
      error: { code: BAD_REQUEST_CODE, message: rejection, details: {} },
    });
  }

  return bridgeResponse(rpcId, await handler(endpoint, body.payload, request.signal));
}

function apply(ctx, config = {}) {
  const dshHome = resolveDshHome(config.dshHome);

  /**
   * Mount the client bridge: one exact Fetch route per endpoint, on the shared
   * `/api` channel.
   *
   * This REPLACES `connection.rpc.handle(BRIDGE_CHANNEL, handler)`, which DSH
   * 0.2 cannot honour from a plugin context — `register` reads
   * `owner.webServer` off Context's own fiber and throws
   * `cannot get property "webServer" without inject` while the plugin is still
   * loading. `./core/bridge.cjs` carries the full argument, including why the
   * previous two fixes for this same channel (the dropped `{ authority }`
   * argument, which produced `HTTP 405`) were both about the same mistake:
   * a private channel Loom cannot actually mount.
   *
   * Registration is an effect owned by this plugin's context, so unloading Loom
   * withdraws the routes; the carrier rejects a duplicate path, so a second
   * registration would be a hard error rather than a silent shadow.
   */
  const connection = ctx.connection;
  if (typeof connection?.fetch?.register !== 'function') {
    // Loud on purpose. Both earlier failures of this channel were silent: the
    // routes never mounted, every call answered 404/405, and the only visible
    // symptom was an empty sidebar section. Refusing to load is recoverable and
    // diagnosable; a half-mounted plugin is neither.
    throw new Error(
      'dsh-loom requires the Connection Fetch registry (DSH >= 0.2): '
      + 'ctx.connection.fetch.register is not available in this composition',
    );
  }
  let invalidateSkillCatalog;
  const handler = createRpcHandler(ctx, dshHome, () => invalidateSkillCatalog?.());
  for (const endpoint of BRIDGE_ENDPOINTS) {
    connection.fetch.register({
      path: bridgePath(endpoint),
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => respondToBridge(request, endpoint, handler),
    });
  }

  const getProjectsForPath = async (cwd) => {
    const loaded = await loadManifestCached(dshHome);
    const projects = loaded.manifest.projects;
    if (projects.length === 0) return { projects: [] };
    const uniqueWorkspaceIds = new Set();
    for (const project of projects) {
      for (const member of project.members) {
        uniqueWorkspaceIds.add(member.workspaceId);
      }
    }
    const allWorkspaces = resolveWorkspaces(ctx, uniqueWorkspaceIds);
    const [canonicalCwd, canonicalEntries] = await Promise.all([
      canonicalWorkspacePath(cwd),
      Promise.all([...allWorkspaces].map(async ([id, ws]) => [id, await canonicalWorkspacePath(ws.path)])),
    ]);
    const allCanonical = new Map(canonicalEntries);

    // Match on resolved (and canonical realpath) member paths so a session
    // whose cwd is any member folder (or a subdirectory of one) sees the whole project.
    const matched = [];
    for (const project of projects) {
      const pathsByWorkspaceId = {};
      const namesByWorkspaceId = {};
      const canonicalPathsByWorkspaceId = {};
      let owns = false;
      for (const member of project.members) {
        const id = member.workspaceId;
        const ws = allWorkspaces.get(id);
        if (ws === undefined) continue;
        const base = ws.path;
        const canonicalBase = allCanonical.get(id) ?? base;
        pathsByWorkspaceId[id] = base;
        namesByWorkspaceId[id] = ws.title;
        canonicalPathsByWorkspaceId[id] = canonicalBase;
        if (!owns && (
          (typeof base === 'string' && base.length > 0 && isSameOrInside(cwd, base))
          || (typeof canonicalBase === 'string' && canonicalBase.length > 0 && isSameOrInside(canonicalCwd, canonicalBase))
        )) {
          owns = true;
        }
      }
      if (owns) {
        matched.push({ project, pathsByWorkspaceId, namesByWorkspaceId, canonicalPathsByWorkspaceId });
      }
    }
    return { projects: matched };
  };

  // Register the sibling-folder skill provider. `inject` keeps Loom loadable
  // when no skills registry exists in this composition.
  const sandboxesPath = defaultSandboxesPath(dshHome);
  ctx.inject(['skills'], (scope) => {
    const provider = createSkillProvider({
      getProjectsForPath,
      isChatSandboxPath: cwd => isManagedPathInStore(sandboxesPath, cwd),
      includeProfileSkill: true,
    });
    const dispose = scope.skills.registerProvider(control => {
      invalidateSkillCatalog = control?.invalidate;
      return provider;
    });
    scope.effect(() => dispose, 'dsh-loom skill provider');
  });

  // Register the runtime project context injector (`agent/pre-step`).
  // No-ops safely on hosts that do not expose `ctx.on`.
  const bindingsPath = defaultBindingsPath(dshHome);
  registerProjectContextInjector(ctx, {
    getProjectsForPath,
    getSessionBinding: sessionId => getSessionBinding(bindingsPath, sessionId),
    getGraduationNote: async (sessionId) => await getGraduationNote(sandboxesPath, sessionId),
    getSandboxInfo: async () => {
      const sandboxPolicy = typeof ctx.get === 'function' ? ctx.get('sandboxPolicy') : undefined;
      const sandboxMode = sandboxPolicy?.defaultMode ?? 'unknown';
      const additionalWritableRoots = sandboxMode === 'workspace-write'
        ? await configuredWritableFolders(sandboxPolicy)
        : [];
      return { sandboxMode, additionalWritableRoots };
    },
    registerWritableRoot: (session, directory) => {
      const sandboxPolicy = typeof ctx.get === 'function' ? ctx.get('sandboxPolicy') : undefined;
      if (typeof sandboxPolicy?.registerWritableRoot !== 'function') return undefined;
      return sandboxPolicy.registerWritableRoot(session, directory);
    },
  });
}

/** Whether `child` is `base` itself or nested beneath it. */
function isSameOrInside(child, base) {
  const normalize = value => String(value).replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
  const c = normalize(child);
  const b = normalize(base);
  return c === b || c.startsWith(`${b}/`);
}

export {
  BRIDGE_CHANNEL,
  BRIDGE_ENDPOINTS,
  apply,
  bridgeEndpoint,
  bridgePath,
  createRpcHandler,
  gatherInstructions,
  gatherSkills,
  inject,
  isSameOrInside,
  migrateSessionWith,
  name,
  planMigrationWith,
  resolveDshHome,
  resolvePaths,
  respondToBridge,
  seedSessionCopyToPath,
};
