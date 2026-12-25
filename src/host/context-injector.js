/**
 * Host-side runtime project context injector (`agent/pre-step`).
 *
 * Hooks into DSH 0.3's `agent/pre-step` middleware (mirroring DSH's native
 * `agent-instructions` plugin) so any session whose `cwd` belongs to one or
 * more Loom projects automatically receives a single `<loom-project-context>`
 * message with:
 *   - full project topology (member folders, roles, active `*` marker, sandbox
 *     write boundary);
 *   - sibling `AGENTS.md` / `CLAUDE.md` index (Option A default, `index` mode)
 *     or budgeted scoped bodies (Option B opt-in, `inline` mode).
 *
 * Non-project sessions are skipped with zero injected messages and zero extra
 * tokens. Repeated steps and resumed sessions are deduplicated via a SHA-256
 * digest stored on `message.source`.
 */

import { createHash, randomUUID } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';

import projectContext from '../core/project-context.cjs';
import skillRoots from '../core/skill-roots.cjs';
import manifestMod from '../core/manifest.cjs';
import { scanFolderProfile } from './folder-scanner.js';

const {
  CONTEXT_SOURCE_KIND,
  buildProjectContext,
  isSameOrInsidePath,
  resolveEffectiveInstructionMode,
} = projectContext;
const { instructionCandidatesForProject } = skillRoots;
const { INSTRUCTION_MODE_INLINE, ROLE_READONLY, ROLE_WRITABLE, normalizeComparablePath } = manifestMod;

/** Safety cap for hashing/reading a single instruction file on disk (2 MB). */
const MAX_READ_BYTES = 2 * 1024 * 1024;
const MAX_INSTRUCTION_CACHE = 256;
const instructionCache = new Map();

function setInstructionCache(filePath, entry) {
  instructionCache.delete(filePath);
  while (instructionCache.size >= MAX_INSTRUCTION_CACHE) {
    instructionCache.delete(instructionCache.keys().next().value);
  }
  instructionCache.set(filePath, entry);
}

function createContextUserMessage(text, digest) {
  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: Object.freeze([Object.freeze({ type: 'text', text })]),
    source: Object.freeze({ kind: CONTEXT_SOURCE_KIND, digest }),
  });
}

/**
 * Find the digest of the most recently injected `<loom-project-context>`
 * message in either the current `decision.messages` batch or durable session
 * history (`agent.session.surface.nodes`).
 */
function latestInjectedDigest(decisionMessages, agent) {
  if (Array.isArray(decisionMessages)) {
    for (let i = decisionMessages.length - 1; i >= 0; i -= 1) {
      const source = decisionMessages[i]?.source;
      if (source?.kind === CONTEXT_SOURCE_KIND && typeof source.digest === 'string') {
        return source.digest;
      }
    }
  }

  const session = agent?.session;
  const nodes = session?.surface?.nodes;
  if (Array.isArray(nodes) && typeof session?.eventAt === 'function') {
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      let event;
      try {
        event = session.eventAt(nodes[i]);
      } catch {
        continue;
      }
      if (event?.type !== 'user/message') continue;
      const source = event.data?.source;
      if (source?.kind === CONTEXT_SOURCE_KIND && typeof source.digest === 'string') {
        return source.digest;
      }
    }
  }

  return undefined;
}

/** Resolve the session's active cwd, matching DSH's `agent-instructions` plugin. */
async function resolveSessionCwd(ctx, agent, signal) {
  const workingDirectory = typeof ctx?.get === 'function' ? ctx.get('workingDirectory') : undefined;
  const host = workingDirectory?.host?.(agent?.session);
  if (typeof host?.cwd === 'string' && host.cwd.length > 0) return host.cwd;
  if (host === undefined && typeof workingDirectory?.ensure === 'function') {
    try {
      const ensured = await workingDirectory.ensure(agent, signal);
      if (typeof ensured === 'string' && ensured.length > 0) return ensured;
    } catch {
      // Fall through to header.cwd.
    }
  }
  const headerCwd = agent?.session?.header?.cwd;
  return typeof headerCwd === 'string' && headerCwd.length > 0 ? headerCwd : undefined;
}

async function safeRealpath(path, realpathImpl = realpath) {
  if (typeof path !== 'string' || path.length === 0) return path;
  try {
    return await realpathImpl(path);
  } catch {
    return path;
  }
}

/**
 * Inspect sibling `AGENTS.md` / `CLAUDE.md` files on disk for matched projects.
 *
 * In `index` mode, reads only enough to compute a trimmed-content hash for
 * deduplicating mirrored `AGENTS.md`/`CLAUDE.md` pairs without retaining body
 * prose. In `inline` mode, also attaches the text body for budgeted rendering.
 * Any single stat/read failure is skipped cleanly so pre-step never crashes.
 */
async function gatherRuntimeInstructions(matchedProjects, instructionMode, deps = {}) {
  const useCache = deps.stat === undefined && deps.readText === undefined;
  const statImpl = deps.stat ?? (filePath => stat(filePath, { bigint: true }));
  const readText = deps.readText ?? (async filePath => await readFile(filePath, { encoding: 'utf8' }));
  const tasks = [];

  let globalMemberIndex = 0;
  for (const entry of matchedProjects) {
    const project = entry?.project;
    if (!project) continue;
    const pathsByWorkspaceId = entry.pathsByWorkspaceId ?? {};
    const canonicalPathsByWorkspaceId = entry.canonicalPathsByWorkspaceId ?? {};
    const namesByWorkspaceId = entry.namesByWorkspaceId ?? {};

    const memberMeta = new Map();
    for (const member of project.members ?? []) {
      const memberPath = pathsByWorkspaceId[member.workspaceId];
      if (typeof memberPath !== 'string' || memberPath.length === 0) continue;
      memberMeta.set(member.workspaceId, {
        memberPath,
        memberCanonicalPath: canonicalPathsByWorkspaceId[member.workspaceId] || memberPath,
        memberName: namesByWorkspaceId[member.workspaceId],
        role: member.role === ROLE_READONLY ? ROLE_READONLY : ROLE_WRITABLE,
        memberIndex: globalMemberIndex++,
      });
    }

    const { candidates } = instructionCandidatesForProject(project, pathsByWorkspaceId);
    for (const candidate of candidates) {
      const meta = memberMeta.get(candidate.workspaceId);
      if (meta === undefined) continue;
      tasks.push({ candidate, meta });
    }
  }

  const settled = await Promise.all(tasks.map(async ({ candidate, meta }) => {
    let info;
    try {
      info = await statImpl(candidate.path);
    } catch {
      if (useCache) instructionCache.delete(candidate.path);
      return undefined;
    }
    if (!info || (typeof info.isFile === 'function' && !info.isFile())) {
      if (useCache) instructionCache.delete(candidate.path);
      return undefined;
    }

    const size = Number(info.size);
    let contentHash;
    let content;
    if (size <= MAX_READ_BYTES) {
      const sig = useCache ? `${info.mtimeNs}:${info.size}` : undefined;
      const cached = useCache ? instructionCache.get(candidate.path) : undefined;
      if (cached && cached.sig === sig
        && (instructionMode !== INSTRUCTION_MODE_INLINE || cached.content !== undefined)) {
        contentHash = cached.contentHash;
        if (instructionMode === INSTRUCTION_MODE_INLINE) content = cached.content;
      } else {
        try {
          const raw = await readText(candidate.path);
          if (typeof raw === 'string') {
            contentHash = createHash('sha256').update(raw.trim(), 'utf8').digest('hex');
            if (useCache) {
              setInstructionCache(candidate.path, {
                sig,
                contentHash,
                content: instructionMode === INSTRUCTION_MODE_INLINE ? raw : undefined,
              });
            }
            if (instructionMode === INSTRUCTION_MODE_INLINE) {
              content = raw;
            }
          }
        } catch {
          // Unreadable file is skipped rather than failing the whole step.
          if (useCache) instructionCache.delete(candidate.path);
          return undefined;
        }
      }
    }

    return {
      workspaceId: candidate.workspaceId,
      memberName: meta.memberName,
      memberPath: meta.memberPath,
      memberCanonicalPath: meta.memberCanonicalPath,
      role: meta.role,
      memberIndex: meta.memberIndex,
      path: candidate.path,
      fileName: candidate.fileName,
      bytes: size,
      exists: true,
      contentHash,
      ...content === undefined ? {} : { content },
    };
  }));

  return settled.filter(Boolean);
}

/**
 * Scan lightweight top-level folder profiles for every member of the matched
 * projects (Option A baseline). Saved `member.note` values override auto
 * summaries inside `buildProjectContext`.
 */
async function gatherFolderProfiles(matchedProjects, deps = {}) {
  const scanner = deps.scanFolderProfile ?? scanFolderProfile;
  const profilesByKey = {};
  const tasks = [];
  const seen = new Set();

  for (const entry of matchedProjects) {
    const project = entry?.project;
    if (!project) continue;
    const pathsByWorkspaceId = entry.pathsByWorkspaceId ?? {};
    const canonicalPathsByWorkspaceId = entry.canonicalPathsByWorkspaceId ?? {};
    for (const member of project.members ?? []) {
      const folderPath = pathsByWorkspaceId[member.workspaceId];
      if (typeof folderPath !== 'string' || folderPath.length === 0) continue;
      const canonicalPath = canonicalPathsByWorkspaceId[member.workspaceId] || folderPath;
      const key = normalizeComparablePath(canonicalPath) || normalizeComparablePath(folderPath);
      if (key.length === 0 || seen.has(key)) continue;
      seen.add(key);
      tasks.push((async () => {
        try {
          const profile = await scanner(folderPath, { note: member.note });
          if (profile !== undefined) {
            profilesByKey[key] = profile;
            const rawKey = normalizeComparablePath(folderPath);
            if (rawKey.length > 0 && rawKey !== key) profilesByKey[rawKey] = profile;
          }
        } catch {
          // Single-folder scan errors degrade cleanly.
        }
      })());
    }
  }

  await Promise.all(tasks);
  return profilesByKey;
}

/**
 * Create the `agent/pre-step` middleware function.
 *
 * Separated from `ctx.on(...)` so tests can exercise the full middleware
 * lifecycle directly without a live Cordis host.
 */
/**
 * Collect sibling member folders whose project role is `writable` and that are
 * distinct from the active `cwd` member.
 */
function collectDesiredWritableSiblings(matchedProjects, cwd, canonicalCwd) {
  const desired = new Map();
  for (const entry of matchedProjects) {
    const project = entry?.project;
    const paths = entry?.pathsByWorkspaceId ?? {};
    const canonicalPaths = entry?.canonicalPathsByWorkspaceId ?? {};
    for (const member of project?.members ?? []) {
      if (member.role === ROLE_READONLY) continue;
      const rawPath = paths[member.workspaceId];
      if (typeof rawPath !== 'string' || rawPath.length === 0) continue;
      const canonicalPath = canonicalPaths[member.workspaceId] || rawPath;
      const isActive = isSameOrInsidePath(cwd, rawPath)
        || isSameOrInsidePath(canonicalCwd, canonicalPath);
      if (isActive) continue;
      const key = normalizeComparablePath(canonicalPath) || normalizeComparablePath(rawPath);
      if (key.length > 0 && !desired.has(key)) {
        desired.set(key, rawPath);
      }
    }
  }
  return desired;
}

/**
 * Reconcile DSH 0.3 session-scoped writable roots (`sandboxPolicy.registerWritableRoot`)
 * for all `writable` sibling members. Grants are runtime-only in DSH and must be
 * re-registered after session resume/fork, so this runs before the digest skip.
 */
function reconcileSessionWritableRoots(sessionGrants, session, registerWritableRoot, desiredByKey) {
  if (!session || typeof registerWritableRoot !== 'function') return [];
  let active = sessionGrants.get(session);
  if (active === undefined) {
    active = new Map();
    sessionGrants.set(session, active);
  }

  // Revoke grants for members that were removed or switched to readonly.
  for (const [key, entry] of [...active.entries()]) {
    if (!desiredByKey.has(key)) {
      try {
        entry.dispose?.();
      } catch {
        // Ignore disposer errors on stale registrations.
      }
      active.delete(key);
    }
  }

  // Grant newly desired writable sibling directories.
  for (const [key, directory] of desiredByKey.entries()) {
    if (active.has(key)) continue;
    try {
      const dispose = registerWritableRoot(session, directory);
      active.set(key, { directory, dispose });
    } catch {
      // Invalid or non-absolute path: skip this member rather than blocking pre-step.
    }
  }

  return [...active.values()].map(entry => entry.directory);
}

function createProjectContextMiddleware(deps) {
  const realpathImpl = deps.realpath ?? realpath;
  const platform = deps.platform ?? process.platform;
  const sessionGrants = new WeakMap();

  return async function loomProjectContextPreStep({ agent, messages, step, signal }, next) {
    const decision = await next();
    if (decision === undefined || decision === null || decision.kind === 'reject') {
      return decision;
    }
    if (!Array.isArray(decision.messages) || (step === 1 && decision.messages.length === 0)) {
      return decision;
    }
    if (signal?.aborted) return decision;

    try {
      const cwd = typeof deps.resolveCwd === 'function'
        ? await deps.resolveCwd(agent, signal)
        : await resolveSessionCwd(deps.ctx, agent, signal);
      if (typeof cwd !== 'string' || cwd.length === 0) return decision;

      const sessionId = typeof agent?.session?.id === 'string' && agent.session.id.length > 0
        ? agent.session.id
        : (typeof agent?.session?.header?.id === 'string' && agent.session.header.id.length > 0
          ? agent.session.header.id
          : undefined);
      const binding = (sessionId !== undefined && typeof deps.getSessionBinding === 'function')
        ? await deps.getSessionBinding(sessionId)
        : undefined;

      const registerWritableRoot = typeof deps.registerWritableRoot === 'function'
        ? deps.registerWritableRoot
        : undefined;

      // Explicit standalone workspace session (`projectId: null`): skip project
      // context injection and revoke any prior extra writable root grants.
      if (binding !== undefined && binding !== null && binding.projectId === null) {
        reconcileSessionWritableRoots(sessionGrants, agent?.session, registerWritableRoot, new Map());
        return decision;
      }

      const [located, sandboxInfo] = await Promise.all([
        deps.getProjectsForPath(cwd),
        typeof deps.getSandboxInfo === 'function'
          ? deps.getSandboxInfo(agent, cwd)
          : Promise.resolve({}),
      ]);
      if (!located || !Array.isArray(located.projects) || located.projects.length === 0) {
        return decision;
      }

      let matchedProjects = located.projects;
      if (binding && typeof binding.projectId === 'string') {
        const bound = located.projects.filter(entry => entry?.project?.id === binding.projectId);
        if (bound.length > 0) matchedProjects = bound;
      }

      const canonicalCwd = await safeRealpath(cwd, realpathImpl);
      const sandboxMode = sandboxInfo?.sandboxMode ?? 'unknown';
      const configuredRoots = Array.isArray(sandboxInfo?.additionalWritableRoots)
        ? sandboxInfo.additionalWritableRoots
        : [];

      // Grant live session write access to all `writable` sibling folders when
      // the host exposes DSH 0.3's `sandboxPolicy.registerWritableRoot`.
      const desiredSiblings = sandboxMode === 'workspace-write'
        ? collectDesiredWritableSiblings(matchedProjects, cwd, canonicalCwd)
        : new Map();
      const grantedSiblings = reconcileSessionWritableRoots(
        sessionGrants,
        agent?.session,
        registerWritableRoot,
        desiredSiblings,
      );
      const additionalWritableRoots = [...configuredRoots, ...grantedSiblings];

      const instructionMode = resolveEffectiveInstructionMode(matchedProjects);
      const [instructions, profilesByKey, graduationNote] = await Promise.all([
        gatherRuntimeInstructions(matchedProjects, instructionMode, deps),
        gatherFolderProfiles(matchedProjects, deps),
        sessionId !== undefined && typeof deps.getGraduationNote === 'function'
          ? deps.getGraduationNote(sessionId)
          : Promise.resolve(undefined),
      ]);

      const built = buildProjectContext({
        cwd,
        canonicalCwd,
        projects: matchedProjects,
        sandboxMode,
        additionalWritableRoots,
        instructions,
        instructionMode,
        profilesByKey,
        graduationNote,
        platform,
      });
      if (built === undefined) return decision;

      if (latestInjectedDigest(decision.messages, agent) === built.digest) {
        return decision;
      }

      const desired = createContextUserMessage(built.text, built.digest);
      const claimed = Array.isArray(messages) ? messages : [];
      let lastClaimedIndex = -1;
      for (let i = decision.messages.length - 1; i >= 0; i -= 1) {
        if (claimed.includes(decision.messages[i])) {
          lastClaimedIndex = i;
          break;
        }
      }
      const entered = decision.messages.toSpliced(lastClaimedIndex + 1, 0, desired);
      return { ...decision, messages: entered };
    } catch {
      // Never block an agent step if Loom context assembly encounters an error.
      return decision;
    }
  };
}

/**
 * Register the runtime project context injector on a DSH plugin context.
 * No-ops safely on hosts that do not expose `ctx.on`.
 */
function registerProjectContextInjector(ctx, deps) {
  if (typeof ctx?.on !== 'function') return undefined;
  return ctx.on('agent/pre-step', createProjectContextMiddleware({ ...deps, ctx }));
}

export {
  CONTEXT_SOURCE_KIND,
  createContextUserMessage,
  createProjectContextMiddleware,
  gatherFolderProfiles,
  gatherRuntimeInstructions,
  latestInjectedDigest,
  registerProjectContextInjector,
  resolveSessionCwd,
};
