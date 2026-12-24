/**
 * Host-side persistence for Loom-managed chat sandboxes and graduation notes.
 *
 * Stored at `$DSH_HOME/projects/chat-sandboxes.json` with atomic temp+rename
 * writes and a per-file async queue (matching `session-bindings-store.js`).
 *
 * Invariant: Loom NEVER writes `.loom-scratch` or any hidden dotfile inside
 * user sandbox folders — this JSON file is the single source of truth.
 */

import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import manifestCore from '../core/manifest.cjs';

const { normalizeComparablePath } = manifestCore;

const SANDBOXES_SCHEMA_VERSION = 1;
const VALID_STATUSES = new Set(['pending', 'active', 'graduated', 'archived']);
const writeQueues = new Map();

function enqueue(filePath, task) {
  const previous = writeQueues.get(filePath) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  const tail = next.finally(() => {
    if (writeQueues.get(filePath) === tail) writeQueues.delete(filePath);
  });
  writeQueues.set(filePath, tail);
  return next;
}

function defaultSandboxesPath(dshHome) {
  return join(dshHome, 'projects', 'chat-sandboxes.json');
}

function normalizeEntry(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const path = typeof raw.path === 'string' ? raw.path.trim() : '';
  const rootPath = typeof raw.rootPath === 'string' ? raw.rootPath.trim() : '';
  if (path.length === 0 || rootPath.length === 0) return undefined;
  const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
    ? raw.createdAt
    : 0;
  const status = VALID_STATUSES.has(raw.status) ? raw.status : 'active';
  const entry = { path, rootPath, createdAt, status };
  if (typeof raw.workspaceId === 'string' && raw.workspaceId.trim().length > 0) {
    entry.workspaceId = raw.workspaceId.trim();
  }
  if (typeof raw.graduatedToProjectId === 'string' && raw.graduatedToProjectId.trim().length > 0) {
    entry.graduatedToProjectId = raw.graduatedToProjectId.trim();
  }
  if (typeof raw.graduatedSessionId === 'string' && raw.graduatedSessionId.trim().length > 0) {
    entry.graduatedSessionId = raw.graduatedSessionId.trim();
  }
  return entry;
}

function normalizeStore(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const sandboxes = {};
  if (source.sandboxes && typeof source.sandboxes === 'object' && !Array.isArray(source.sandboxes)) {
    for (const [rawKey, rawEntry] of Object.entries(source.sandboxes)) {
      const key = typeof rawKey === 'string' ? rawKey.trim() : '';
      if (key.length === 0) continue;
      const entry = normalizeEntry(rawEntry);
      if (entry !== undefined) sandboxes[key] = entry;
    }
  }
  const graduationNotes = {};
  if (source.graduationNotes && typeof source.graduationNotes === 'object' && !Array.isArray(source.graduationNotes)) {
    for (const [rawId, rawNote] of Object.entries(source.graduationNotes)) {
      const id = typeof rawId === 'string' ? rawId.trim() : '';
      const note = typeof rawNote === 'string' ? rawNote.trim() : '';
      if (id.length > 0 && note.length > 0) graduationNotes[id] = note;
    }
  }
  return { sandboxes, graduationNotes };
}

async function loadSandboxes(filePath) {
  try {
    const text = await readFile(filePath, { encoding: 'utf8' });
    const parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    return { ...normalizeStore(parsed), path: filePath };
  } catch (error) {
    if (error?.code === 'ENOENT') return { sandboxes: {}, graduationNotes: {}, path: filePath };
    return { sandboxes: {}, graduationNotes: {}, path: filePath, corrupted: true };
  }
}

async function saveStoreAtomic(filePath, data) {
  const normalized = normalizeStore(data);
  const payload = `${JSON.stringify({ schemaVersion: SANDBOXES_SCHEMA_VERSION, ...normalized }, null, 2)}\n`;
  await mkdir(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, payload, { encoding: 'utf8' });
    await rename(tmp, filePath);
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
  return { ...normalized, path: filePath };
}

async function registerPendingSandbox(filePath, { key, path, rootPath, workspaceId, createdAt = Date.now() } = {}) {
  const entryKey = typeof key === 'string' && key.trim().length > 0
    ? key.trim()
    : `pending:${normalizeComparablePath(path)}`;
  const entry = normalizeEntry({ path, rootPath, workspaceId, createdAt, status: 'pending' });
  if (entry === undefined) throw new TypeError('valid sandbox path and rootPath are required');
  return enqueue(filePath, async () => {
    const current = await loadSandboxes(filePath);
    const saved = await saveStoreAtomic(filePath, {
      sandboxes: { ...current.sandboxes, [entryKey]: entry },
      graduationNotes: current.graduationNotes,
    });
    return { key: entryKey, entry, ...saved };
  });
}

async function attachSandboxSession(filePath, { sessionId, path, rootPath, workspaceId, createdAt = Date.now() } = {}) {
  const id = typeof sessionId === 'string' ? sessionId.trim() : '';
  const cleanPath = typeof path === 'string' ? path.trim() : '';
  if (id.length === 0 || cleanPath.length === 0) {
    throw new TypeError('sessionId and path are required');
  }
  const targetComp = normalizeComparablePath(cleanPath);
  return enqueue(filePath, async () => {
    const current = await loadSandboxes(filePath);
    const nextSandboxes = { ...current.sandboxes };
    let pending;
    for (const [existingKey, existingEntry] of Object.entries(nextSandboxes)) {
      if (existingEntry.status === 'pending' && normalizeComparablePath(existingEntry.path) === targetComp) {
        pending = existingEntry;
        delete nextSandboxes[existingKey];
      }
    }
    const resolvedRoot = (typeof rootPath === 'string' && rootPath.trim().length > 0)
      ? rootPath.trim()
      : (pending?.rootPath || dirname(cleanPath));
    const resolvedWorkspaceId = (typeof workspaceId === 'string' && workspaceId.trim().length > 0)
      ? workspaceId.trim()
      : pending?.workspaceId;
    const entry = normalizeEntry({
      path: cleanPath,
      rootPath: resolvedRoot,
      workspaceId: resolvedWorkspaceId,
      createdAt: pending?.createdAt || createdAt,
      status: 'active',
    });
    if (entry === undefined) throw new TypeError('valid sandbox path and rootPath are required');
    nextSandboxes[id] = entry;
    const saved = await saveStoreAtomic(filePath, {
      sandboxes: nextSandboxes,
      graduationNotes: current.graduationNotes,
    });
    return { entry, ...saved };
  });
}

async function upsertSandbox(filePath, key, entryInput) {
  const id = typeof key === 'string' ? key.trim() : '';
  if (id.length === 0) throw new TypeError('sandbox key is required');
  const entry = normalizeEntry(entryInput);
  if (entry === undefined) throw new TypeError('valid sandbox entry is required');
  return enqueue(filePath, async () => {
    const current = await loadSandboxes(filePath);
    const saved = await saveStoreAtomic(filePath, {
      sandboxes: { ...current.sandboxes, [id]: entry },
      graduationNotes: current.graduationNotes,
    });
    return { entry, ...saved };
  });
}

async function updateSandbox(filePath, key, patch) {
  const id = typeof key === 'string' ? key.trim() : '';
  if (id.length === 0) throw new TypeError('sandbox key is required');
  return enqueue(filePath, async () => {
    const current = await loadSandboxes(filePath);
    const existing = current.sandboxes[id];
    if (existing === undefined) return { entry: undefined, ...current };
    const merged = normalizeEntry({ ...existing, ...(patch && typeof patch === 'object' ? patch : {}) });
    if (merged === undefined) throw new TypeError('invalid sandbox patch');
    const saved = await saveStoreAtomic(filePath, {
      sandboxes: { ...current.sandboxes, [id]: merged },
      graduationNotes: current.graduationNotes,
    });
    return { entry: merged, ...saved };
  });
}

async function removeSandbox(filePath, key) {
  const id = typeof key === 'string' ? key.trim() : '';
  if (id.length === 0) return { removed: false, ...(await loadSandboxes(filePath)) };
  return enqueue(filePath, async () => {
    const current = await loadSandboxes(filePath);
    if (!(id in current.sandboxes)) return { removed: false, ...current };
    const nextSandboxes = { ...current.sandboxes };
    delete nextSandboxes[id];
    const saved = await saveStoreAtomic(filePath, {
      sandboxes: nextSandboxes,
      graduationNotes: current.graduationNotes,
    });
    return { removed: true, ...saved };
  });
}

async function setGraduationNote(filePath, sessionId, note) {
  const id = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (id.length === 0) throw new TypeError('sessionId is required');
  return enqueue(filePath, async () => {
    const current = await loadSandboxes(filePath);
    const nextNotes = { ...current.graduationNotes };
    const clean = typeof note === 'string' ? note.trim() : '';
    if (clean.length === 0) delete nextNotes[id];
    else nextNotes[id] = clean;
    return saveStoreAtomic(filePath, {
      sandboxes: current.sandboxes,
      graduationNotes: nextNotes,
    });
  });
}

async function getGraduationNote(filePath, sessionId) {
  const id = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (id.length === 0) return undefined;
  const current = await loadSandboxes(filePath);
  return current.graduationNotes[id];
}

async function isManagedPathInStore(filePath, cwd) {
  if (typeof cwd !== 'string' || cwd.trim().length === 0) return false;
  const currentCwd = normalizeComparablePath(cwd);
  if (currentCwd.length === 0) return false;
  const current = await loadSandboxes(filePath);
  for (const entry of Object.values(current.sandboxes)) {
    const sandbox = normalizeComparablePath(entry.path);
    if (sandbox.length === 0) continue;
    if (currentCwd === sandbox || currentCwd.startsWith(`${sandbox}/`)) return true;
  }
  return false;
}

export {
  SANDBOXES_SCHEMA_VERSION,
  attachSandboxSession,
  defaultSandboxesPath,
  getGraduationNote,
  isManagedPathInStore,
  loadSandboxes,
  registerPendingSandbox,
  removeSandbox,
  setGraduationNote,
  updateSandbox,
  upsertSandbox,
};
