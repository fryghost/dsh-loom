/**
 * Host-side manifest store.
 *
 * dsh-projects kept its grouping in browser localStorage, which has three
 * consequences Loom rejects:
 *   1. Desktop and Web profiles cannot see each other's projects;
 *   2. clearing site data destroys the grouping;
 *   3. a host-side consumer (a skill provider, an instruction aggregator)
 *      cannot read it at all — and without host-side reads, sibling folders
 *      can never contribute to a session.
 *
 * So the manifest lives in `$DSH_HOME/projects/manifest.json` and the client
 * reaches it over the existing loopback RPC channel.
 *
 * Writes are atomic (temp file + rename) because a half-written manifest would
 * silently redefine the user's projects on next start.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import manifest from '../core/manifest.cjs';

const { chatsFolderOf, createEmptyManifest, normalizeChatMode, readManifest, normalizeManifest, SCHEMA_VERSION } = manifest;

const MANIFEST_DIR = 'projects';
const MANIFEST_FILE = 'manifest.json';
const MANIFEST_VERSION = 1;

function computeRevision(rawText) {
  if (typeof rawText !== 'string' || rawText.length === 0) return '';
  return createHash('sha256').update(rawText, 'utf8').digest('hex').slice(0, 12);
}

/**
 * Resolve the manifest path under a DSH home.
 * @param dshHome - absolute `$DSH_HOME`.
 * @returns absolute path to `manifest.json`.
 */
function manifestPath(dshHome) {
  return join(dshHome, MANIFEST_DIR, MANIFEST_FILE);
}

/**
 * Read and normalize the manifest from disk.
 *
 * Every failure mode degrades to an empty manifest rather than throwing: a
 * corrupt or unreadable manifest must not prevent the plugin from loading, and
 * must not cause the on-disk file to be overwritten with an empty one before
 * the user has had a chance to see the problem.
 *
 * @returns `{ manifest, ok, path, revision, error? }`.
 */
async function loadManifest(dshHome, options = {}) {
  const path = manifestPath(dshHome);
  const readFileImpl = options.readFile ?? readFile;
  let raw;
  try {
    raw = await readFileImpl(path, { encoding: 'utf8' });
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { manifest: createEmptyManifest(), ok: true, path, revision: '' };
    }
    return { manifest: createEmptyManifest(), ok: false, path, revision: '', error: String(error?.message ?? error) };
  }

  const revision = computeRevision(raw);
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return { manifest: createEmptyManifest(), ok: false, path, revision, error: `invalid JSON: ${String(error?.message ?? error)}` };
  }

  const result = readManifest(parsed, options);
  if (result.supported === false) {
    return {
      manifest: createEmptyManifest(),
      ok: false,
      path,
      revision,
      error: `manifest schemaVersion ${result.foundVersion} is newer than supported ${SCHEMA_VERSION}; refusing to reinterpret it`,
    };
  }
  return { manifest: result, ok: true, path, revision };
}

/**
 * Persist a manifest atomically.
 *
 * When `options.expectedRevision` is provided, verifies the on-disk revision
 * matches before writing so two open windows cannot silently overwrite each
 * other's edits.
 *
 * @param dshHome - absolute `$DSH_HOME`.
 * @param value - the manifest to write; re-normalized first so an invalid
 *   client payload cannot reach disk.
 * @returns `{ ok, path, manifest?, revision?, code?, error? }`.
 */
async function saveManifest(dshHome, value, options = {}) {
  const path = manifestPath(dshHome);
  const expectedRevision = typeof options.expectedRevision === 'string'
    ? options.expectedRevision
    : undefined;

  if (expectedRevision !== undefined) {
    const current = await loadManifest(dshHome, options);
    if (current.ok && current.revision !== expectedRevision) {
      return {
        ok: false,
        code: 'manifest-conflict',
        path,
        revision: current.revision,
        manifest: current.manifest,
        error: 'manifest changed on disk; reload before saving',
      };
    }
  }

  const normalized = normalizeManifest(value, options);
  const chatsCwd = chatsFolderOf(normalized);
  const chatMode = normalizeChatMode(normalized.chatMode);
  const payload = {
    schemaVersion: SCHEMA_VERSION,
    manifestVersion: MANIFEST_VERSION,
    // Whole-manifest preferences live beside `projects` rather than inside one.
    // Omitted when unset/default, keeping existing manifests byte-identical.
    ...(chatsCwd === undefined ? {} : { chatsCwd }),
    ...(chatMode === undefined ? {} : { chatMode }),
    projects: normalized.projects,
  };
  const mkdirImpl = options.mkdir ?? mkdir;
  const writeFileImpl = options.writeFile ?? writeFile;
  const renameImpl = options.rename ?? rename;
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;

  const temporary = `${path}.${process.pid}.tmp`;
  try {
    await mkdirImpl(dirname(path), { recursive: true });
    await writeFileImpl(temporary, serialized, { encoding: 'utf8' });
    await renameImpl(temporary, path);
  } catch (error) {
    return { ok: false, path, error: String(error?.message ?? error) };
  }
  return { ok: true, path, manifest: normalized, revision: computeRevision(serialized) };
}

export {
  MANIFEST_DIR,
  MANIFEST_FILE,
  MANIFEST_VERSION,
  computeRevision,
  loadManifest,
  manifestPath,
  saveManifest,
};
