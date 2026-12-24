/**
 * Host-side persistence for explicit `sessionId -> projectId` bindings.
 *
 * Stored separately from `manifest.json` (`$DSH_HOME/projects/session-bindings.json`)
 * so high-frequency session creation never collides with project-edit manifest
 * revisions.
 *
 * Semantics:
 *   - `{ projectId: "<id>", boundAt }` -> session belongs strictly to that project.
 *   - `{ projectId: null, boundAt }`   -> standalone workspace session (never claimed by any project).
 *   - absent key                       -> legacy/unbound session (falls back to cwd matching).
 */

import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const BINDINGS_SCHEMA_VERSION = 1;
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

function defaultBindingsPath(dshHome) {
  return join(dshHome, 'projects', 'session-bindings.json');
}

function normalizeBindings(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw.bindings && typeof raw.bindings === 'object' && !Array.isArray(raw.bindings) ? raw.bindings : {})
    : {};
  const bindings = {};
  for (const [rawId, entry] of Object.entries(source)) {
    const sessionId = typeof rawId === 'string' ? rawId.trim() : '';
    if (sessionId.length === 0 || entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue;
    let projectId;
    if (entry.projectId === null) {
      projectId = null;
    } else if (typeof entry.projectId === 'string' && entry.projectId.trim().length > 0) {
      projectId = entry.projectId.trim();
    } else {
      continue;
    }
    const boundAt = typeof entry.boundAt === 'number' && Number.isFinite(entry.boundAt)
      ? entry.boundAt
      : 0;
    bindings[sessionId] = { projectId, boundAt };
  }
  return bindings;
}

async function loadBindings(filePath) {
  try {
    const text = await readFile(filePath, { encoding: 'utf8' });
    const parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    return { bindings: normalizeBindings(parsed), path: filePath };
  } catch (error) {
    if (error?.code === 'ENOENT') return { bindings: {}, path: filePath };
    return { bindings: {}, path: filePath, corrupted: true };
  }
}

async function saveBindingsAtomic(filePath, bindings) {
  const normalized = normalizeBindings({ bindings });
  const payload = `${JSON.stringify({ schemaVersion: BINDINGS_SCHEMA_VERSION, bindings: normalized }, null, 2)}\n`;
  await mkdir(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, payload, { encoding: 'utf8' });
    await rename(tmp, filePath);
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
  return { bindings: normalized, path: filePath };
}

async function setBinding(filePath, sessionId, projectId, now = () => Date.now()) {
  const id = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (id.length === 0) throw new TypeError('sessionId is required');
  return enqueue(filePath, async () => {
    const current = await loadBindings(filePath);
    const next = { ...current.bindings };
    if (projectId === undefined || projectId === '') {
      delete next[id];
    } else if (projectId === null) {
      next[id] = { projectId: null, boundAt: now() };
    } else if (typeof projectId === 'string' && projectId.trim().length > 0) {
      next[id] = { projectId: projectId.trim(), boundAt: now() };
    } else {
      throw new TypeError('projectId must be a string, null, or undefined');
    }
    return saveBindingsAtomic(filePath, next);
  });
}

function validateBindingEntry(entry) {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new TypeError('binding entry must be an object');
  }
  const sessionId = typeof entry.sessionId === 'string' ? entry.sessionId.trim() : '';
  if (sessionId.length === 0) throw new TypeError('sessionId is required');
  const { projectId } = entry;
  if (projectId === undefined || projectId === '') {
    return { sessionId, projectId: undefined };
  }
  if (projectId === null) {
    return { sessionId, projectId: null };
  }
  if (typeof projectId === 'string' && projectId.trim().length > 0) {
    return { sessionId, projectId: projectId.trim() };
  }
  throw new TypeError('projectId must be a string, null, or undefined');
}

async function setBindingsBatch(filePath, entries, now = () => Date.now()) {
  if (!Array.isArray(entries)) throw new TypeError('entries must be an array');
  const normalizedEntries = entries.map(validateBindingEntry);
  if (normalizedEntries.length === 0) return loadBindings(filePath);
  return enqueue(filePath, async () => {
    const current = await loadBindings(filePath);
    const next = { ...current.bindings };
    for (const { sessionId, projectId } of normalizedEntries) {
      if (projectId === undefined) {
        delete next[sessionId];
      } else {
        next[sessionId] = { projectId, boundAt: now() };
      }
    }
    return saveBindingsAtomic(filePath, next);
  });
}

async function pruneProjectBindings(filePath, deletedProjectIds) {
  const targets = new Set((deletedProjectIds || []).filter(id => typeof id === 'string' && id.length > 0));
  if (targets.size === 0) return { removed: 0, path: filePath };
  return enqueue(filePath, async () => {
    const current = await loadBindings(filePath);
    let removed = 0;
    const next = {};
    for (const [sessionId, entry] of Object.entries(current.bindings)) {
      if (typeof entry.projectId === 'string' && targets.has(entry.projectId)) {
        removed += 1;
        continue;
      }
      next[sessionId] = entry;
    }
    if (removed === 0) return { removed: 0, bindings: current.bindings, path: filePath };
    const saved = await saveBindingsAtomic(filePath, next);
    return { removed, ...saved };
  });
}

export {
  BINDINGS_SCHEMA_VERSION,
  defaultBindingsPath,
  loadBindings,
  normalizeBindings,
  pruneProjectBindings,
  setBinding,
  setBindingsBatch,
};
