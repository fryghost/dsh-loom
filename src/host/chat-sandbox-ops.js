/**
 * Host-side execution layer for P5 per-chat sandboxes, cross-drive storage
 * migration, graduation with artifacts, and safe cleanup.
 *
 * Every destructive or relocating operation enforces `isManagedSandboxPath`
 * from `../core/chat-sandbox.cjs` and NEVER touches DSH session logs or writes
 * hidden dotfiles inside user sandbox folders.
 */

import { randomUUID } from 'node:crypto';
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  rm,
  stat,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import chatSandboxCore from '../core/chat-sandbox.cjs';
import manifestCore from '../core/manifest.cjs';
import migrationCore from '../core/migration-plan.cjs';
import {
  attachSandboxSession,
  defaultSandboxesPath,
  loadSandboxes,
  loadSandboxesCached,
  registerPendingSandbox,
  removeSandbox,
  removeSandboxesBatch,
  setGraduationNote,
  updateSandbox,
  upsertSandbox,
} from './chat-sandbox-store.js';
import { loadManifest, loadManifestCached, saveManifest } from './manifest-store.js';
import { defaultBindingsPath, setBinding } from './session-bindings-store.js';

const {
  CACHE_SKIP_DIR_NAMES,
  NOISE_DIR_NAMES,
  defaultScratchRoot,
  formatGraduationNote,
  isManagedSandboxPath,
  isSystemDrivePath,
  makeSandboxDirName,
  normalizeRelativeSubdir,
  resolveConflictFileName,
  validateScratchRootCandidate,
} = chatSandboxCore;
const {
  ROLE_READONLY,
  chatModeOf,
  chatsFolderOf,
  normalizeComparablePath,
  setChatsFolder,
} = manifestCore;
const { buildMigrationPlan, lastCompletedTurnBoundary } = migrationCore;

const DEFAULT_FS = Object.freeze({
  copyFile,
  lstat,
  mkdir,
  readdir,
  rm,
  stat,
});

const PENDING_GC_GRACE_MS = 30_000;
const MAX_SCAN_FILES = 2000;
const MAX_CACHE_FILES = 4000;
const MAX_GRADUATION_FILES = 500;
const MAX_NOISE_SCAN_FILES = 10_000;
const MAX_SCAN_DEPTH = 16;

async function runBounded(items, concurrency, worker) {
  const list = Array.isArray(items) ? items : [...items];
  if (list.length === 0) return [];
  const results = new Array(list.length);
  const limit = Math.max(1, Math.min(concurrency, list.length));
  let nextIndex = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    for (;;) {
      const index = nextIndex;
      if (index >= list.length) return;
      nextIndex += 1;
      results[index] = await worker(list[index], index);
    }
  }));
  return results;
}

function isMissingError(error) {
  return error?.code === 'ENOENT' || error?.code === 'ENOTDIR';
}

function collectAllWorkspacePaths(ctx, manifest, sandboxStore) {
  const excludedWorkspaceIds = new Set();
  const excludedPaths = new Set();
  if (sandboxStore && sandboxStore.sandboxes && typeof sandboxStore.sandboxes === 'object') {
    for (const entry of Object.values(sandboxStore.sandboxes)) {
      if (typeof entry?.workspaceId === 'string' && entry.workspaceId.trim().length > 0) {
        excludedWorkspaceIds.add(entry.workspaceId.trim());
      }
      if (typeof entry?.path === 'string' && entry.path.trim().length > 0) {
        const comp = normalizeComparablePath(entry.path);
        if (comp.length > 0) excludedPaths.add(comp);
      }
    }
  }

  const seen = new Set();
  const paths = [];
  const add = value => {
    if (typeof value !== 'string' || value.trim().length === 0) return;
    const key = normalizeComparablePath(value);
    if (key.length === 0 || seen.has(key)) return;
    seen.add(key);
    paths.push(value);
  };

  const registry = ctx?.get?.('workspaceRegistry');
  if (registry !== undefined) {
    try {
      const items = typeof registry.list === 'function'
        ? registry.list()
        : Array.isArray(registry.items)
          ? registry.items
          : Array.isArray(registry.snapshot?.items)
            ? registry.snapshot.items
            : [];
      for (const item of items || []) {
        if (typeof item?.workspaceId === 'string' && excludedWorkspaceIds.has(item.workspaceId)) continue;
        if (typeof item?.path === 'string' && excludedPaths.has(normalizeComparablePath(item.path))) continue;
        add(item?.path);
      }
    } catch {
      // Best-effort collection; member lookups below also run.
    }
    for (const project of manifest?.projects || []) {
      for (const member of project?.members || []) {
        try {
          add(registry.get?.(member.workspaceId)?.path);
        } catch {
          // Unresolvable member stays absent.
        }
      }
    }
  }
  return paths;
}

async function tryDeleteBackingWorkspace(ctx, workspaceId) {
  if (typeof workspaceId !== 'string' || workspaceId.trim().length === 0) return false;
  const registry = ctx?.get?.('workspaceRegistry');
  if (!registry) return false;
  const fn = typeof registry.delete === 'function'
    ? registry.delete.bind(registry)
    : (typeof registry.remove === 'function' ? registry.remove.bind(registry) : undefined);
  if (!fn) return false;
  try {
    await fn(workspaceId);
    return true;
  } catch {
    return false;
  }
}

function archivedSessionSet(ctx) {
  return new Set(ctx?.get?.('workspaceRegistry')?.archivedSessionIds ?? []);
}

function isSessionRunning(ctx, sessionId) {
  return ctx?.get?.('agents')?.get?.(sessionId)?.status === 'running';
}

/**
 * Copy one conversation into `targetPath`, optionally attaching it to a DSH
 * `Workspace`. Chat sandboxes pass `{ attachWorkspace: false }` so they are
 * never registered as workspaces in the 项目 tab.
 */
async function seedSessionCopyToPath(ctx, sessionId, targetPath, { attachWorkspace, upgradeChatPreset = false } = {}) {
  const agents = ctx?.get?.('agents');
  if (agents === undefined || typeof agents.create !== 'function') {
    return { ok: false, code: 'migration-unavailable', message: 'the Host mounts no agents service' };
  }
  const query = ctx?.get?.('sessionQuery');
  if (query === undefined || typeof query.readSession !== 'function') {
    return { ok: false, code: 'migration-unavailable', message: 'the Host mounts no sessionQuery service' };
  }
  if (typeof targetPath !== 'string' || targetPath.trim().length === 0) {
    return { ok: false, code: 'migration-target-missing', message: 'targetPath is required' };
  }

  let snapshot;
  try {
    snapshot = await query.readSession(sessionId);
  } catch (reason) {
    return {
      ok: false,
      code: 'migration-source-unreadable',
      message: reason instanceof Error ? reason.message : String(reason),
    };
  }

  const workspaceObj = attachWorkspace && typeof attachWorkspace === 'object' ? attachWorkspace : undefined;
  if (workspaceObj && typeof workspaceObj.status === 'function') {
    const targetStatus = await workspaceObj.status();
    if (targetStatus !== 'ok') {
      return {
        ok: false,
        code: 'migration-target-missing',
        message: `the folder for workspace "${workspaceObj.title ?? targetPath}" does not exist right now`,
      };
    }
  } else {
    try {
      const info = await stat(targetPath);
      if (!info.isDirectory()) {
        return { ok: false, code: 'migration-target-missing', message: `target path "${targetPath}" is not a directory` };
      }
    } catch {
      return { ok: false, code: 'migration-target-missing', message: `target path "${targetPath}" does not exist right now` };
    }
  }

  const running = isSessionRunning(ctx, sessionId);
  const plan = buildMigrationPlan({
    header: snapshot.session,
    events: snapshot.events,
    targetPath,
    targetTitle: workspaceObj?.title ?? targetPath,
    running,
    normalizePath: normalizeComparablePath,
  });
  if (!plan.available) {
    return { ok: false, code: `migration/${plan.reason}`, message: plan.reason, details: { reason: plan.reason } };
  }

  const seed = snapshot.events.slice(0, plan.boundary + 1);
  const sourcePreset = snapshot.session.agentPreset;
  const upgradingFromChat = upgradeChatPreset === true && sourcePreset === 'chat';
  const presets = ctx.get('agentPresets');
  let agentPreset;
  let setup;
  if (presets !== undefined && typeof presets.resolve === 'function' && typeof presets.mount === 'function') {
    try {
      if (upgradingFromChat) {
        try {
          agentPreset = (await presets.resolve('standard')).id;
        } catch {
          agentPreset = (await presets.resolve(undefined)).id;
        }
      } else {
        agentPreset = (await presets.resolve(sourcePreset)).id;
      }
      setup = async (agentCtx) => { await presets.mount(agentCtx, agentPreset); };
    } catch (reason) {
      return {
        ok: false,
        code: 'migration-preset-unavailable',
        message: reason instanceof Error ? reason.message : String(reason),
      };
    }
  } else if (upgradingFromChat) {
    agentPreset = 'standard';
  }

  const model = ctx.get('agentDefaultModel')?.currentSelection?.();
  const newSessionId = `session-${randomUUID()}`;
  try {
    await agents.create({
      sessionId: newSessionId,
      seed,
      inheritedEventCount: seed.length,
      meta: {
        cwd: targetPath,
        // Mandatory so inherited delivery-accepted watermarks validate against parentSession.
        parentSession: snapshot.session.id,
        isSeeded: true,
        ...agentPreset === undefined ? {} : { agentPreset },
      },
      ...model === undefined ? {} : { agentOptions: model },
      ...setup === undefined ? {} : { setup },
    });
  } catch (reason) {
    return {
      ok: false,
      code: 'migration-create-failed',
      message: reason instanceof Error ? reason.message : String(reason),
    };
  }

  let attached = false;
  let attachError;
  if (workspaceObj && typeof workspaceObj.attachSession === 'function') {
    attached = true;
    try {
      await workspaceObj.attachSession(newSessionId);
    } catch (reason) {
      attached = false;
      attachError = reason instanceof Error ? reason.message : String(reason);
    }
  }

  return {
    ok: true,
    value: {
      sessionId: newSessionId,
      copiedEvents: plan.copiedEvents,
      droppedEvents: plan.droppedEvents,
      attached,
      upgradedFromChat: upgradingFromChat && agentPreset !== 'chat',
      ...agentPreset === undefined ? {} : { agentPreset },
      ...attachError === undefined ? {} : { attachError },
    },
  };
}

async function measureDirBounded(dirPath, fsOps, maxFiles = MAX_NOISE_SCAN_FILES, maxDepth = MAX_SCAN_DEPTH) {
  let fileCount = 0;
  let bytes = 0;
  let updatedAt = 0;
  let truncated = false;
  const stack = [{ abs: dirPath, depth: 0 }];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = await fsOps.readdir(current.abs, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const abs = join(current.abs, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (current.depth < maxDepth) stack.push({ abs, depth: current.depth + 1 });
        continue;
      }
      if (!entry.isFile()) continue;
      if (fileCount >= maxFiles) {
        truncated = true;
        return { fileCount, bytes, updatedAt, truncated };
      }
      try {
        const info = await fsOps.lstat(abs);
        fileCount += 1;
        bytes += info.size;
        if (info.mtimeMs > updatedAt) updatedAt = info.mtimeMs;
      } catch {
        // Ignore transient unreadable file during stats scan.
      }
    }
  }
  return { fileCount, bytes, updatedAt, truncated };
}

async function scanDirectoryStats(dirPath, {
  maxFiles = MAX_SCAN_FILES,
  maxCacheFiles = MAX_CACHE_FILES,
  maxDepth = MAX_SCAN_DEPTH,
  collectNoiseSummary = false,
  fsOps = DEFAULT_FS,
} = {}) {
  let rootEntries;
  try {
    rootEntries = await fsOps.readdir(dirPath, { withFileTypes: true });
  } catch (error) {
    if (isMissingError(error)) {
      return {
        exists: false,
        entryCount: 0,
        fileCount: 0,
        bytes: 0,
        hasFiles: false,
        cacheBytes: 0,
        updatedAt: 0,
        truncated: false,
        files: [],
        noiseSummary: {},
      };
    }
    throw error;
  }

  let fileCount = 0;
  let bytes = 0;
  let cacheBytes = 0;
  let cacheScanned = 0;
  let updatedAt = 0;
  let truncated = false;
  const files = [];
  const noiseSummary = {};
  const stack = [{ abs: dirPath, rel: '', depth: 0, inCache: false, entries: rootEntries }];

  while (stack.length > 0) {
    const current = stack.pop();
    let entries = current.entries;
    if (entries === undefined) {
      try {
        entries = await fsOps.readdir(current.abs, { withFileTypes: true });
      } catch {
        continue;
      }
    }
    const toStat = [];
    for (const entry of entries) {
      const abs = join(current.abs, entry.name);
      const rel = current.rel ? `${current.rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) continue;

      if (entry.isDirectory()) {
        if (collectNoiseSummary && NOISE_DIR_NAMES.has(entry.name)) {
          const measured = await measureDirBounded(abs, fsOps);
          const bucket = noiseSummary[entry.name] || { fileCount: 0, bytes: 0 };
          bucket.fileCount += measured.fileCount;
          bucket.bytes += measured.bytes;
          noiseSummary[entry.name] = bucket;
          bytes += measured.bytes;
          if (CACHE_SKIP_DIR_NAMES.has(entry.name)) cacheBytes += measured.bytes;
          if (measured.updatedAt > updatedAt) updatedAt = measured.updatedAt;
          continue;
        }
        const childInCache = current.inCache || CACHE_SKIP_DIR_NAMES.has(entry.name);
        if (childInCache && cacheScanned >= maxCacheFiles) {
          truncated = true;
          continue;
        }
        if (current.depth < maxDepth) {
          stack.push({ abs, rel, depth: current.depth + 1, inCache: childInCache });
        }
        continue;
      }

      if (!entry.isFile()) continue;
      if (current.inCache) {
        if (cacheScanned >= maxCacheFiles) {
          truncated = true;
          continue;
        }
        cacheScanned += 1;
      } else if (fileCount + toStat.length >= maxFiles) {
        truncated = true;
        continue;
      }
      toStat.push({ abs, rel, inCache: current.inCache });
    }

    if (toStat.length > 0) {
      const statResults = await runBounded(toStat, 16, async item => {
        try {
          return { item, info: await fsOps.lstat(item.abs) };
        } catch {
          return undefined;
        }
      });
      for (const result of statResults) {
        if (!result) continue;
        const { item, info } = result;
        bytes += info.size;
        if (item.inCache) cacheBytes += info.size;
        if (info.mtimeMs > updatedAt) updatedAt = info.mtimeMs;
        if (!item.inCache) {
          fileCount += 1;
          files.push({
            relativePath: item.rel,
            size: info.size,
            mtimeMs: info.mtimeMs,
          });
        }
      }
    }
  }

  return {
    exists: true,
    entryCount: rootEntries.length,
    fileCount,
    bytes,
    hasFiles: rootEntries.length > 0,
    cacheBytes,
    updatedAt,
    truncated,
    files,
    noiseSummary,
  };
}

async function copyDirectoryVerified(sourceDir, targetDir, { skipDirNames = new Set(), fsOps = DEFAULT_FS } = {}) {
  const dirs = [];
  const files = [];
  const stack = [{ abs: sourceDir, rel: '' }];

  while (stack.length > 0) {
    const current = stack.pop();
    const entries = await fsOps.readdir(current.abs, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const abs = join(current.abs, entry.name);
      const rel = current.rel ? `${current.rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (skipDirNames.has(entry.name)) continue;
        dirs.push(rel);
        stack.push({ abs, rel });
      } else if (entry.isFile()) {
        const info = await fsOps.lstat(abs);
        files.push({ rel, src: abs, size: info.size });
      }
    }
  }

  await fsOps.mkdir(targetDir, { recursive: true });
  for (const rel of dirs) {
    await fsOps.mkdir(join(targetDir, rel), { recursive: true });
  }

  let expectedBytes = 0;
  let copiedCount = 0;
  let copiedBytes = 0;
  for (const file of files) {
    expectedBytes += file.size;
    const dst = join(targetDir, file.rel);
    await fsOps.mkdir(dirname(dst), { recursive: true });
    await fsOps.copyFile(file.src, dst);
    const dstInfo = await fsOps.stat(dst);
    if (dstInfo.size !== file.size) {
      throw new Error(`copy verification size mismatch for "${file.rel}": expected ${file.size}, got ${dstInfo.size}`);
    }
    copiedCount += 1;
    copiedBytes += dstInfo.size;
  }

  if (copiedCount !== files.length || copiedBytes !== expectedBytes) {
    throw new Error(`copy verification mismatch: files ${copiedCount}/${files.length}, bytes ${copiedBytes}/${expectedBytes}`);
  }
  return { copiedCount, copiedBytes };
}

async function inspectTargetRoot(resolvedTarget, sourceRoot, workspacePaths, fsOps = DEFAULT_FS) {
  let exists = false;
  let isEmpty = true;
  try {
    const info = await fsOps.stat(resolvedTarget);
    if (!info.isDirectory()) {
      return { ok: false, code: 'invalid-path', message: 'target path is not a directory' };
    }
    exists = true;
    const entries = await fsOps.readdir(resolvedTarget);
    isEmpty = entries.length === 0;
  } catch (error) {
    if (!isMissingError(error)) {
      return { ok: false, code: 'invalid-path', message: error instanceof Error ? error.message : String(error) };
    }
  }
  const validation = validateScratchRootCandidate({
    candidatePath: resolvedTarget,
    currentRootPath: sourceRoot,
    workspacePaths,
    exists,
    isEmpty,
  });
  if (!validation.ok) {
    const messages = {
      'invalid-path': 'target directory path is invalid',
      'same-root': 'target directory is already the active chat storage root',
      'nested-root': 'target directory cannot be nested inside or contain the current chat storage root',
      'overlaps-workspace': 'target directory cannot equal, live inside, or contain a registered workspace/project directory',
      'not-empty': 'target directory is not empty; choose an empty folder or create a dsh-chats subfolder',
    };
    return {
      ok: false,
      code: validation.code,
      message: messages[validation.code] ?? validation.code,
      ...validation.suggestedSubfolder === undefined ? {} : { suggestedSubfolder: validation.suggestedSubfolder },
    };
  }
  return { ok: true };
}

function isBlankOrEmptySnapshot(ctx, sessionId, snapshot) {
  const live = ctx?.get?.('sessions')?.get?.(sessionId);
  if (live?.blank === true) return true;
  if (!snapshot) return true;
  if (snapshot.session?.blank === true) return true;
  const events = Array.isArray(snapshot.events) ? snapshot.events : [];
  if (events.length === 0) return true;
  return !events.some(event => event?.type === 'user/message' || event?.type === 'turn/start');
}

function resolveWorkspacePaths(ctx, workspaceId) {
  const registry = ctx?.get?.('workspaceRegistry');
  if (!registry) return undefined;
  try {
    return registry.get(workspaceId);
  } catch {
    return undefined;
  }
}

async function createChatSandboxOp({ ctx, dshHome, fsOps = DEFAULT_FS }, payload = {}) {
  const sandboxesPath = defaultSandboxesPath(dshHome);
  const bindingsPath = defaultBindingsPath(dshHome);
  const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId.trim() : '';
  const explicitPath = typeof payload?.path === 'string' ? payload.path.trim() : '';

  if (sessionId.length > 0 && explicitPath.length > 0) {
    const attached = await attachSandboxSession(sandboxesPath, {
      sessionId,
      path: explicitPath,
      rootPath: typeof payload?.rootPath === 'string' ? payload.rootPath : undefined,
      workspaceId: typeof payload?.workspaceId === 'string' ? payload.workspaceId : undefined,
    });
    await setBinding(bindingsPath, sessionId, null);
    return { ok: true, value: { entry: attached.entry, path: attached.entry.path } };
  }

  const loaded = await loadManifest(dshHome);
  const rootPath = chatsFolderOf(loaded.manifest) ?? defaultScratchRoot(dshHome);
  await fsOps.mkdir(rootPath, { recursive: true });

  let dirName = '';
  let sandboxPath = '';
  for (let attempt = 0; attempt < 8; attempt += 1) {
    dirName = makeSandboxDirName();
    sandboxPath = join(rootPath, dirName);
    try {
      await fsOps.stat(sandboxPath);
    } catch (error) {
      if (isMissingError(error)) break;
    }
  }
  await fsOps.mkdir(sandboxPath, { recursive: true });
  await registerPendingSandbox(sandboxesPath, {
    key: `pending:${dirName}`,
    path: sandboxPath,
    rootPath,
  });
  return { ok: true, value: { path: sandboxPath, rootPath, dirName } };
}

async function cleanupChatSandboxesOp({ ctx, dshHome, fsOps = DEFAULT_FS }, payload = {}) {
  const mode = payload?.mode;
  if (mode !== 'archived' && mode !== 'empty' && mode !== 'ids') {
    return {
      ok: false,
      code: 'gateway/bad-request',
      message: 'cleanupChatSandboxes mode must be "archived", "empty", or "ids"',
    };
  }
  const targetIds = mode === 'ids'
    ? new Set((Array.isArray(payload?.sessionIds) ? payload.sessionIds : []).filter(id => typeof id === 'string' && id.length > 0))
    : undefined;

  const loaded = fsOps === DEFAULT_FS ? await loadManifestCached(dshHome) : await loadManifest(dshHome);
  const activeRoot = chatsFolderOf(loaded.manifest) ?? defaultScratchRoot(dshHome);
  const sandboxesPath = defaultSandboxesPath(dshHome);
  const store = fsOps === DEFAULT_FS ? (await loadSandboxesCached(sandboxesPath)).result : await loadSandboxes(sandboxesPath);
  const archivedSet = archivedSessionSet(ctx);
  const workspacePaths = collectAllWorkspacePaths(ctx, loaded.manifest, store);
  const registeredPaths = Object.values(store.sandboxes).map(entry => entry.path);
  const sessions = ctx?.get?.('sessions');

  let removedCount = 0;
  let freedBytes = 0;
  const removedKeys = [];
  const deletedWorkspaceIds = [];
  const skipped = [];
  const failed = [];
  const now = Date.now();

  const entries = Object.entries(store.sandboxes);
  const candidates = [];
  for (const [key, entry] of entries) {
    if (mode === 'archived' && !(archivedSet.has(key) || entry.status === 'archived')) continue;
    if (mode === 'ids' && !targetIds.has(key)) continue;
    if (mode === 'empty' && entry.status === 'pending' && now - entry.createdAt < PENDING_GC_GRACE_MS) {
      skipped.push({ sessionId: key, reason: 'pending-recent' });
      continue;
    }

    const effectiveRoot = entry.rootPath || activeRoot;
    if (!isManagedSandboxPath({ targetPath: entry.path, rootPath: effectiveRoot, registeredPaths, workspacePaths })) {
      skipped.push({ sessionId: key, reason: 'unmanaged-path' });
      continue;
    }

    if (isSessionRunning(ctx, key)) {
      skipped.push({ sessionId: key, reason: 'session-running' });
      continue;
    }
    candidates.push([key, entry]);
  }

  await runBounded(candidates, mode === 'empty' ? 8 : 6, async ([key, entry]) => {
    try {
      if (mode === 'empty') {
        const live = sessions?.get?.(key);
        if (live?.blank === true && live?.retainedBy?.mainView > 0) {
          skipped.push({ sessionId: key, reason: 'active-blank' });
          return;
        }
        let dirEntries;
        try {
          dirEntries = await fsOps.readdir(entry.path);
        } catch (error) {
          if (isMissingError(error)) {
            removedKeys.push(key);
            if (entry.workspaceId) deletedWorkspaceIds.push(entry.workspaceId);
            removedCount += 1;
            return;
          }
          throw error;
        }
        if (dirEntries.length > 0) return;
        await fsOps.rm(entry.path, { recursive: true, force: true });
        removedKeys.push(key);
        if (entry.workspaceId) deletedWorkspaceIds.push(entry.workspaceId);
        removedCount += 1;
        return;
      }

      const stats = await scanDirectoryStats(entry.path, { fsOps });
      if (stats.exists) {
        await fsOps.rm(entry.path, { recursive: true, force: true });
      }
      removedKeys.push(key);
      if (entry.workspaceId) deletedWorkspaceIds.push(entry.workspaceId);
      removedCount += 1;
      freedBytes += stats.bytes;
    } catch (error) {
      failed.push({ sessionId: key, error: error instanceof Error ? error.message : String(error) });
    }
  });

  if (removedKeys.length > 0) {
    await removeSandboxesBatch(sandboxesPath, removedKeys);
  }
  if (deletedWorkspaceIds.length > 0) {
    await Promise.all(deletedWorkspaceIds.map(wsId => tryDeleteBackingWorkspace(ctx, wsId)));
  }

  return { ok: true, value: { removedCount, freedBytes, deletedWorkspaceIds, skipped, failed } };
}

async function listChatSandboxesOp({ ctx, dshHome, fsOps = DEFAULT_FS }, payload = {}) {
  const includeStats = payload?.includeStats !== false;
  if (payload?.gcEmpty === true) {
    await cleanupChatSandboxesOp({ ctx, dshHome, fsOps }, { mode: 'empty' });
  }
  const loaded = fsOps === DEFAULT_FS ? await loadManifestCached(dshHome) : await loadManifest(dshHome);
  const defaultRootPath = defaultScratchRoot(dshHome);
  const rootPath = chatsFolderOf(loaded.manifest) ?? defaultRootPath;
  const chatMode = chatModeOf(loaded.manifest);
  const sandboxesPath = defaultSandboxesPath(dshHome);
  const store = fsOps === DEFAULT_FS ? (await loadSandboxesCached(sandboxesPath)).result : await loadSandboxes(sandboxesPath);
  const archivedSet = archivedSessionSet(ctx);
  const workspacePaths = collectAllWorkspacePaths(ctx, loaded.manifest, store);
  const registeredPaths = Object.values(store.sandboxes).map(entry => entry.path);
  const workspaceIds = [...new Set(
    Object.values(store.sandboxes)
      .map(entry => entry?.workspaceId)
      .filter(id => typeof id === 'string' && id.length > 0),
  )];

  const entries = Object.entries(store.sandboxes);
  const sandboxes = [];
  let totalBytes = 0;
  let totalCount = 0;

  if (!includeStats) {
    for (const [key, entry] of entries) {
      if (entry.status === 'pending') continue;
      const isArchived = archivedSet.has(key) || entry.status === 'archived';
      const isRunning = isSessionRunning(ctx, key);
      const isManaged = isManagedSandboxPath({
        targetPath: entry.path,
        rootPath: entry.rootPath || rootPath,
        registeredPaths,
        workspacePaths,
      });
      const status = entry.status === 'graduated'
        ? 'graduated'
        : (isArchived ? 'archived' : entry.status);

      totalCount += 1;
      sandboxes.push({
        sessionId: key,
        path: entry.path,
        rootPath: entry.rootPath,
        status,
        createdAt: entry.createdAt,
        fileCount: 0,
        bytes: 0,
        hasFiles: false,
        cacheBytes: 0,
        updatedAt: entry.createdAt,
        statsLoaded: false,
        isArchived,
        isRunning,
        isSystemDrive: isSystemDrivePath(entry.path),
        isManaged,
        ...entry.workspaceId === undefined ? {} : { workspaceId: entry.workspaceId },
        ...entry.graduatedToProjectId === undefined ? {} : { graduatedToProjectId: entry.graduatedToProjectId },
        ...entry.graduatedSessionId === undefined ? {} : { graduatedSessionId: entry.graduatedSessionId },
      });
    }
  } else {
    const scanned = await runBounded(entries, 6, async ([key, entry]) => {
      const stats = await scanDirectoryStats(entry.path, { fsOps });
      return { key, entry, stats };
    });
    for (const { key, entry, stats } of scanned) {
      if (entry.status === 'pending' && !stats.hasFiles) continue;
      const isArchived = archivedSet.has(key) || entry.status === 'archived';
      const isRunning = isSessionRunning(ctx, key);
      const isManaged = isManagedSandboxPath({
        targetPath: entry.path,
        rootPath: entry.rootPath || rootPath,
        registeredPaths,
        workspacePaths,
      });
      const status = entry.status === 'graduated'
        ? 'graduated'
        : (isArchived ? 'archived' : entry.status);

      totalCount += 1;
      totalBytes += stats.bytes;
      sandboxes.push({
        sessionId: key,
        path: entry.path,
        rootPath: entry.rootPath,
        status,
        createdAt: entry.createdAt,
        fileCount: stats.fileCount,
        bytes: stats.bytes,
        hasFiles: stats.hasFiles,
        cacheBytes: stats.cacheBytes,
        updatedAt: stats.updatedAt || entry.createdAt,
        isArchived,
        isRunning,
        isSystemDrive: isSystemDrivePath(entry.path),
        isManaged,
        ...entry.workspaceId === undefined ? {} : { workspaceId: entry.workspaceId },
        ...entry.graduatedToProjectId === undefined ? {} : { graduatedToProjectId: entry.graduatedToProjectId },
        ...entry.graduatedSessionId === undefined ? {} : { graduatedSessionId: entry.graduatedSessionId },
      });
    }
  }

  sandboxes.sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));
  return {
    ok: true,
    value: {
      rootPath,
      defaultRootPath,
      chatMode,
      isSystemDrive: isSystemDrivePath(rootPath),
      totalBytes,
      totalCount,
      workspaceIds,
      sandboxes,
    },
  };
}

async function planChatStorageMigrationOp({ ctx, dshHome, fsOps = DEFAULT_FS }, payload = {}) {
  const rawTarget = typeof payload?.targetRoot === 'string' ? payload.targetRoot.trim() : '';
  if (rawTarget.length === 0) {
    return {
      ok: true,
      value: { valid: false, code: 'invalid-path', message: 'targetRoot is required' },
    };
  }
  const resolvedTarget = payload?.createSubfolder === true ? join(rawTarget, 'dsh-chats') : rawTarget;
  const loaded = await loadManifest(dshHome);
  const sourceRoot = chatsFolderOf(loaded.manifest) ?? defaultScratchRoot(dshHome);
  const sandboxesPath = defaultSandboxesPath(dshHome);
  const store = await loadSandboxes(sandboxesPath);
  const workspacePaths = collectAllWorkspacePaths(ctx, loaded.manifest, store);

  const check = await inspectTargetRoot(resolvedTarget, sourceRoot, workspacePaths, fsOps);
  if (!check.ok) {
    return {
      ok: true,
      value: {
        valid: false,
        code: check.code,
        message: check.message,
        ...check.suggestedSubfolder === undefined ? {} : { suggestedSubfolder: check.suggestedSubfolder },
      },
    };
  }

  const archivedSet = archivedSessionSet(ctx);
  const registeredPaths = Object.values(store.sandboxes).map(entry => entry.path);
  const sourceRootComp = normalizeComparablePath(sourceRoot);
  const query = ctx?.get?.('sessionQuery');

  let activeCount = 0;
  let activeBytes = 0;
  let archivedCount = 0;
  let archivedBytes = 0;
  let cacheBytes = 0;
  let runningCount = 0;
  let noTurnCount = 0;
  const skippedSessions = [];

  for (const [key, entry] of Object.entries(store.sandboxes)) {
    if (entry.status === 'pending' || entry.status === 'graduated') continue;
    if (normalizeComparablePath(entry.rootPath || sourceRoot) !== sourceRootComp) continue;
    if (!isManagedSandboxPath({ targetPath: entry.path, rootPath: entry.rootPath || sourceRoot, registeredPaths, workspacePaths })) {
      continue;
    }
    const stats = await scanDirectoryStats(entry.path, { fsOps });
    if (!stats.exists) continue;
    cacheBytes += stats.cacheBytes;

    const isArchived = archivedSet.has(key) || entry.status === 'archived';
    if (isArchived) {
      archivedCount += 1;
      archivedBytes += stats.bytes;
      continue;
    }

    activeCount += 1;
    activeBytes += stats.bytes;
    if (isSessionRunning(ctx, key)) {
      runningCount += 1;
      skippedSessions.push({ sessionId: key, reason: 'session-running' });
      continue;
    }

    if (query && typeof query.readSession === 'function') {
      try {
        const snapshot = await query.readSession(key);
        const hasTurn = lastCompletedTurnBoundary(snapshot.events) !== undefined;
        if (!hasTurn && !(stats.entryCount === 0 && isBlankOrEmptySnapshot(ctx, key, snapshot))) {
          noTurnCount += 1;
          skippedSessions.push({ sessionId: key, reason: 'no-completed-turn' });
        }
      } catch {
        noTurnCount += 1;
        skippedSessions.push({ sessionId: key, reason: 'no-completed-turn' });
      }
    }
  }

  return {
    ok: true,
    value: {
      valid: true,
      sourceRoot,
      targetRoot: resolvedTarget,
      activeCount,
      activeBytes,
      archivedCount,
      archivedBytes,
      cacheBytes,
      hasCaches: cacheBytes > 0,
      runningCount,
      noTurnCount,
      skippedSessions,
    },
  };
}

async function migrateChatStorageOp({ ctx, dshHome, fsOps = DEFAULT_FS }, payload = {}) {
  const rawTarget = typeof payload?.targetRoot === 'string' ? payload.targetRoot.trim() : '';
  if (rawTarget.length === 0) {
    return { ok: false, code: 'invalid-path', message: 'targetRoot is required' };
  }
  const migrateActive = payload?.migrateActive !== false;
  const skipCaches = payload?.skipCaches !== false;
  const cleanupArchived = payload?.cleanupArchived === true;
  const resolvedTarget = payload?.createSubfolder === true ? join(rawTarget, 'dsh-chats') : rawTarget;

  const loaded = await loadManifest(dshHome);
  const sourceRoot = chatsFolderOf(loaded.manifest) ?? defaultScratchRoot(dshHome);
  const sandboxesPath = defaultSandboxesPath(dshHome);
  const bindingsPath = defaultBindingsPath(dshHome);
  const store = await loadSandboxes(sandboxesPath);
  const workspacePaths = collectAllWorkspacePaths(ctx, loaded.manifest, store);

  const check = await inspectTargetRoot(resolvedTarget, sourceRoot, workspacePaths, fsOps);
  if (!check.ok) {
    return {
      ok: false,
      code: check.code,
      message: check.message,
      details: check.suggestedSubfolder === undefined ? {} : { suggestedSubfolder: check.suggestedSubfolder },
    };
  }

  await fsOps.mkdir(resolvedTarget, { recursive: true });
  const nextManifest = setChatsFolder(loaded.manifest, resolvedTarget);
  const saved = await saveManifest(dshHome, nextManifest);
  if (!saved.ok) {
    return { ok: false, code: saved.code ?? 'write-failed', message: saved.error };
  }

  const archivedSet = archivedSessionSet(ctx);
  const registeredPaths = Object.values(store.sandboxes).map(entry => entry.path);
  const sourceRootComp = normalizeComparablePath(sourceRoot);
  const skipDirNames = skipCaches ? CACHE_SKIP_DIR_NAMES : new Set();
  const query = ctx?.get?.('sessionQuery');

  let migratedActive = 0;
  let migratedArchived = 0;
  let cleanedArchived = 0;
  let freedBytes = 0;
  const deletedWorkspaceIds = [];
  const migratedSessions = [];
  const skipped = [];
  const failed = [];

  for (const [key, entry] of Object.entries(store.sandboxes)) {
    if (entry.status === 'pending') continue;
    if (entry.status === 'graduated') {
      skipped.push({ sessionId: key, reason: 'graduated' });
      continue;
    }
    if (normalizeComparablePath(entry.rootPath || sourceRoot) !== sourceRootComp) {
      skipped.push({ sessionId: key, reason: 'different-root' });
      continue;
    }
    if (!isManagedSandboxPath({ targetPath: entry.path, rootPath: entry.rootPath || sourceRoot, registeredPaths, workspacePaths })) {
      skipped.push({ sessionId: key, reason: 'unmanaged-path' });
      continue;
    }

    try {
      const stats = await scanDirectoryStats(entry.path, { fsOps });
      if (!stats.exists) {
        skipped.push({ sessionId: key, reason: 'source-missing' });
        continue;
      }

      const isArchived = archivedSet.has(key) || entry.status === 'archived';
      if (isArchived) {
        if (cleanupArchived) {
          await fsOps.rm(entry.path, { recursive: true, force: true });
          await removeSandbox(sandboxesPath, key);
          if (entry.workspaceId) {
            deletedWorkspaceIds.push(entry.workspaceId);
            await tryDeleteBackingWorkspace(ctx, entry.workspaceId);
          }
          cleanedArchived += 1;
          freedBytes += stats.bytes;
        } else {
          const newPath = join(resolvedTarget, basename(entry.path));
          await copyDirectoryVerified(entry.path, newPath, { skipDirNames, fsOps });
          await updateSandbox(sandboxesPath, key, { path: newPath, rootPath: resolvedTarget, status: 'archived' });
          await fsOps.rm(entry.path, { recursive: true, force: true });
          migratedArchived += 1;
          freedBytes += stats.bytes;
        }
        continue;
      }

      if (!migrateActive) {
        skipped.push({ sessionId: key, reason: 'migrate-active-disabled' });
        continue;
      }
      if (isSessionRunning(ctx, key)) {
        skipped.push({ sessionId: key, reason: 'session-running' });
        continue;
      }

      let snapshot;
      let hasTurn = false;
      if (query && typeof query.readSession === 'function') {
        try {
          snapshot = await query.readSession(key);
          hasTurn = lastCompletedTurnBoundary(snapshot.events) !== undefined;
        } catch {
          snapshot = undefined;
          hasTurn = false;
        }
      }

      const newPath = join(resolvedTarget, basename(entry.path));
      if (!hasTurn) {
        if (stats.entryCount === 0 && isBlankOrEmptySnapshot(ctx, key, snapshot)) {
          await fsOps.mkdir(newPath, { recursive: true });
          await updateSandbox(sandboxesPath, key, { path: newPath, rootPath: resolvedTarget, status: 'active' });
          await fsOps.rm(entry.path, { recursive: true, force: true });
          migratedActive += 1;
        } else {
          skipped.push({ sessionId: key, reason: 'no-completed-turn' });
        }
        continue;
      }

      await copyDirectoryVerified(entry.path, newPath, { skipDirNames, fsOps });
      const seeded = await seedSessionCopyToPath(ctx, key, newPath, { attachWorkspace: false });
      if (!seeded.ok) {
        await fsOps.rm(newPath, { recursive: true, force: true }).catch(() => {});
        failed.push({ sessionId: key, code: seeded.code, error: seeded.message });
        continue;
      }
      await setBinding(bindingsPath, seeded.value.sessionId, null);
      await upsertSandbox(sandboxesPath, seeded.value.sessionId, {
        path: newPath,
        rootPath: resolvedTarget,
        createdAt: entry.createdAt,
        status: 'active',
      });
      await removeSandbox(sandboxesPath, key);
      if (entry.workspaceId) {
        deletedWorkspaceIds.push(entry.workspaceId);
        await tryDeleteBackingWorkspace(ctx, entry.workspaceId);
      }
      // Delete the old sandbox dir ONLY after copy + verify + seed + binding + store ALL succeeded.
      await fsOps.rm(entry.path, { recursive: true, force: true });
      migratedActive += 1;
      freedBytes += stats.bytes;
      migratedSessions.push({
        oldSessionId: key,
        newSessionId: seeded.value.sessionId,
        oldPath: entry.path,
        newPath,
      });
    } catch (error) {
      failed.push({ sessionId: key, error: error instanceof Error ? error.message : String(error) });
    }
  }

  return {
    ok: true,
    value: {
      sourceRoot,
      targetRoot: resolvedTarget,
      migratedActive,
      migratedArchived,
      cleanedArchived,
      freedBytes,
      deletedWorkspaceIds,
      migratedSessions,
      skipped,
      failed,
      manifest: saved.manifest,
      revision: saved.revision,
    },
  };
}

async function buildExistingComparableSet(targetDir, relativePaths, fsOps = DEFAULT_FS) {
  const existing = new Set();
  const checkedDirs = new Map();
  const readDirEntries = async (relDir) => {
    if (checkedDirs.has(relDir)) return checkedDirs.get(relDir);
    const absDir = relDir ? join(targetDir, relDir) : targetDir;
    let names = [];
    try {
      names = await fsOps.readdir(absDir);
    } catch {
      names = [];
    }
    const lowered = new Set(names.map(name => name.toLowerCase()));
    checkedDirs.set(relDir, lowered);
    return lowered;
  };

  for (const rel of relativePaths) {
    const normalized = String(rel).replace(/\\/g, '/').replace(/^\/+/, '');
    const slash = normalized.lastIndexOf('/');
    const relDir = slash >= 0 ? normalized.slice(0, slash) : '';
    const base = slash >= 0 ? normalized.slice(slash + 1) : normalized;
    const lowered = await readDirEntries(relDir);
    if (lowered.has(base.toLowerCase())) {
      existing.add(normalized.toLowerCase());
      for (const name of lowered) {
        existing.add(relDir ? `${relDir.toLowerCase()}/${name}` : name);
      }
    }
  }
  return existing;
}

async function planChatGraduationOp({ ctx, dshHome, fsOps = DEFAULT_FS }, payload = {}) {
  const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId.trim() : '';
  if (sessionId.length === 0) {
    return { ok: false, code: 'gateway/bad-request', message: 'planChatGraduation requires sessionId' };
  }

  const loaded = await loadManifest(dshHome);
  const activeRoot = chatsFolderOf(loaded.manifest) ?? defaultScratchRoot(dshHome);
  const sandboxesPath = defaultSandboxesPath(dshHome);
  const store = await loadSandboxes(sandboxesPath);
  const entry = store.sandboxes[sessionId];
  let sandboxPath = entry?.path;
  let sessionSnapshot;
  const query = ctx?.get?.('sessionQuery');
  if (query && typeof query.readSession === 'function') {
    try {
      sessionSnapshot = await query.readSession(sessionId);
    } catch {
      sessionSnapshot = undefined;
    }
  }
  if (!sandboxPath) {
    sandboxPath = sessionSnapshot?.session?.cwd;
  }
  if (!sandboxPath) {
    return { ok: false, code: 'sandbox-not-found', message: `no sandbox path for session "${sessionId}"` };
  }

  const workspacePaths = collectAllWorkspacePaths(ctx, loaded.manifest, store);
  const registeredPaths = Object.values(store.sandboxes).map(item => item.path);
  const isManagedSandbox = entry !== undefined && isManagedSandboxPath({
    targetPath: sandboxPath,
    rootPath: entry.rootPath || activeRoot,
    registeredPaths,
    workspacePaths,
  });

  const subdirCheck = normalizeRelativeSubdir(payload?.targetSubdir);
  const targetWorkspace = typeof payload?.targetWorkspaceId === 'string' && payload.targetWorkspaceId.length > 0
    ? resolveWorkspacePaths(ctx, payload.targetWorkspaceId)
    : undefined;
  const targetDirectory = targetWorkspace && subdirCheck.ok
    ? (subdirCheck.subdir ? join(targetWorkspace.path, subdirCheck.subdir) : targetWorkspace.path)
    : '';

  const stats = await scanDirectoryStats(sandboxPath, {
    maxFiles: MAX_GRADUATION_FILES,
    collectNoiseSummary: true,
    fsOps,
  });

  let files = stats.files;
  if (targetDirectory) {
    const existingSet = await buildExistingComparableSet(
      targetDirectory,
      stats.files.map(file => file.relativePath),
      fsOps,
    );
    files = stats.files.map(file => {
      const normalized = file.relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
      const conflict = existingSet.has(normalized.toLowerCase());
      return {
        ...file,
        conflict,
        ...conflict ? { renamedRelativePath: resolveConflictFileName(normalized, existingSet) } : {},
      };
    });
  } else {
    files = stats.files.map(file => ({ ...file, conflict: false }));
  }

  const sourceAgentPreset = typeof sessionSnapshot?.session?.agentPreset === 'string'
    ? sessionSnapshot.session.agentPreset
    : undefined;
  const willUpgradePreset = sourceAgentPreset === 'chat';

  return {
    ok: true,
    value: {
      sessionId,
      sandboxPath,
      isManagedSandbox,
      ...sourceAgentPreset === undefined ? {} : { sourceAgentPreset },
      willUpgradePreset,
      truncated: stats.truncated,
      totalFiles: stats.fileCount,
      files,
      noiseSummary: stats.noiseSummary,
      targetDirectory,
      ...subdirCheck.ok ? {} : { subdirError: subdirCheck.error },
    },
  };
}

async function graduateChatToProjectOp({ ctx, dshHome, fsOps = DEFAULT_FS }, payload = {}) {
  const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId.trim() : '';
  const targetProjectId = typeof payload?.targetProjectId === 'string' ? payload.targetProjectId.trim() : '';
  const targetWorkspaceId = typeof payload?.targetWorkspaceId === 'string' ? payload.targetWorkspaceId.trim() : '';
  const conflictStrategy = payload?.conflictStrategy === 'skip' ? 'skip' : 'rename';
  const fileAction = payload?.fileAction === 'copy' ? 'copy' : 'move';
  const selectedFiles = Array.isArray(payload?.selectedFiles) ? payload.selectedFiles : [];

  if (!sessionId || !targetProjectId || !targetWorkspaceId) {
    return {
      ok: false,
      code: 'gateway/bad-request',
      message: 'graduateChatToProject requires sessionId, targetProjectId, and targetWorkspaceId',
    };
  }

  const subdirCheck = normalizeRelativeSubdir(payload?.targetSubdir);
  if (!subdirCheck.ok) {
    return { ok: false, code: 'gateway/bad-request', message: subdirCheck.error };
  }

  const loaded = await loadManifest(dshHome);
  const project = loaded.manifest.projects.find(item => item.id === targetProjectId);
  if (project === undefined) {
    return { ok: false, code: 'unknown-project', message: `no project "${targetProjectId}"` };
  }
  const member = project.members.find(item => item.workspaceId === targetWorkspaceId);
  if (member === undefined) {
    return { ok: false, code: 'workspace/not-in-project', message: `workspace "${targetWorkspaceId}" is not in project "${targetProjectId}"` };
  }
  const targetWorkspace = resolveWorkspacePaths(ctx, targetWorkspaceId);
  if (targetWorkspace === undefined) {
    return { ok: false, code: 'workspace/not-found', message: `no workspace "${targetWorkspaceId}"` };
  }
  if (selectedFiles.length > 0 && member.role === ROLE_READONLY) {
    return { ok: false, code: 'readonly-target', message: 'cannot copy files into a readonly project directory' };
  }

  const activeRoot = chatsFolderOf(loaded.manifest) ?? defaultScratchRoot(dshHome);
  const sandboxesPath = defaultSandboxesPath(dshHome);
  const bindingsPath = defaultBindingsPath(dshHome);
  const store = await loadSandboxes(sandboxesPath);
  const entry = store.sandboxes[sessionId];
  let sandboxPath = entry?.path;
  if (!sandboxPath) {
    const query = ctx?.get?.('sessionQuery');
    if (query && typeof query.readSession === 'function') {
      try {
        sandboxPath = (await query.readSession(sessionId)).session?.cwd;
      } catch {
        sandboxPath = undefined;
      }
    }
  }
  if (!sandboxPath) {
    return { ok: false, code: 'sandbox-not-found', message: `no sandbox path for session "${sessionId}"` };
  }

  const normalizedSelected = [];
  for (const rawRel of selectedFiles) {
    const check = normalizeRelativeSubdir(rawRel);
    if (!check.ok || check.subdir.length === 0) {
      return { ok: false, code: 'gateway/bad-request', message: `invalid selected file path: ${String(rawRel)}` };
    }
    normalizedSelected.push(check.subdir);
  }

  const targetDirectory = subdirCheck.subdir
    ? join(targetWorkspace.path, subdirCheck.subdir)
    : targetWorkspace.path;
  const existingSet = normalizedSelected.length > 0
    ? await buildExistingComparableSet(targetDirectory, normalizedSelected, fsOps)
    : new Set();

  const copiedFiles = [];
  const skippedConflicts = [];

  for (const rel of normalizedSelected) {
    const src = join(sandboxPath, rel);
    const srcInfo = await fsOps.stat(src);
    if (!srcInfo.isFile()) {
      return { ok: false, code: 'invalid-source-file', message: `selected path is not a file: "${rel}"` };
    }
    const lowerRel = rel.toLowerCase();
    const isConflict = existingSet.has(lowerRel);
    if (isConflict && conflictStrategy === 'skip') {
      skippedConflicts.push(rel);
      continue;
    }
    const finalRel = isConflict ? resolveConflictFileName(rel, existingSet) : rel;
    const dst = join(targetDirectory, finalRel);
    await fsOps.mkdir(dirname(dst), { recursive: true });
    await fsOps.copyFile(src, dst);
    const dstInfo = await fsOps.stat(dst);
    if (dstInfo.size !== srcInfo.size) {
      return {
        ok: false,
        code: 'copy-verify-failed',
        message: `size mismatch copying "${rel}": expected ${srcInfo.size}, got ${dstInfo.size}`,
      };
    }
    existingSet.add(finalRel.toLowerCase());
    copiedFiles.push({ from: src, to: dst, relativePath: finalRel, renamed: finalRel !== rel });
  }

  const seeded = await seedSessionCopyToPath(ctx, sessionId, targetWorkspace.path, {
    attachWorkspace: targetWorkspace,
    upgradeChatPreset: true,
  });
  if (!seeded.ok) {
    return { ok: false, code: seeded.code, message: seeded.message, details: seeded.details ?? {} };
  }

  await setBinding(bindingsPath, seeded.value.sessionId, targetProjectId);
  const graduationNote = formatGraduationNote({
    fromPath: sandboxPath,
    migratedFiles: copiedFiles.map(file => file.to),
  });
  await setGraduationNote(sandboxesPath, seeded.value.sessionId, graduationNote);

  const workspacePaths = collectAllWorkspacePaths(ctx, loaded.manifest, store);
  const registeredPaths = Object.values(store.sandboxes).map(item => item.path);
  const isManaged = entry !== undefined && isManagedSandboxPath({
    targetPath: sandboxPath,
    rootPath: entry.rootPath || activeRoot,
    registeredPaths,
    workspacePaths,
  });

  if (entry !== undefined) {
    await updateSandbox(sandboxesPath, sessionId, {
      status: 'graduated',
      graduatedToProjectId: targetProjectId,
      graduatedSessionId: seeded.value.sessionId,
    });
  }

  let cleanedSandbox = false;
  const deletedWorkspaceIds = [];
  if (fileAction === 'move' && isManaged && skippedConflicts.length === 0) {
    const canRemove = copiedFiles.length > 0
      || (await scanDirectoryStats(sandboxPath, { fsOps })).entryCount === 0;
    if (canRemove) {
      await fsOps.rm(sandboxPath, { recursive: true, force: true });
      await removeSandbox(sandboxesPath, sessionId);
      if (entry?.workspaceId) {
        deletedWorkspaceIds.push(entry.workspaceId);
        await tryDeleteBackingWorkspace(ctx, entry.workspaceId);
      }
      cleanedSandbox = true;
    }
  }

  return {
    ok: true,
    value: {
      newSessionId: seeded.value.sessionId,
      sourceSessionId: sessionId,
      targetProjectId,
      targetWorkspaceId,
      copiedFiles,
      skippedConflicts,
      cleanedSandbox,
      deletedWorkspaceIds,
      upgradedFromChat: seeded.value.upgradedFromChat === true,
      ...seeded.value.agentPreset === undefined ? {} : { agentPreset: seeded.value.agentPreset },
      copiedEvents: seeded.value.copiedEvents,
      droppedEvents: seeded.value.droppedEvents,
    },
  };
}

export {
  cleanupChatSandboxesOp,
  collectAllWorkspacePaths,
  copyDirectoryVerified,
  createChatSandboxOp,
  graduateChatToProjectOp,
  listChatSandboxesOp,
  migrateChatStorageOp,
  planChatGraduationOp,
  planChatStorageMigrationOp,
  scanDirectoryStats,
  seedSessionCopyToPath,
};
