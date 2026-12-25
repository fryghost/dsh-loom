/**
 * Bounded top-level folder scanner for lightweight member profiling (Option A).
 *
 * Reads ONLY the immediate directory entries (depth 1) plus at most 4 KB from
 * `package.json`, `pyproject.toml`, and `README.md` when present. Any I/O error
 * degrades silently so profiling never blocks `agent/pre-step` or preflight.
 */

import { open, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import folderProfile from '../core/folder-profile.cjs';

const { buildFolderProfile, normalizeSummary } = folderProfile;

const MAX_SNIPPET_BYTES = 4096;
const MAX_PROFILE_CACHE_ENTRIES = 256;
const profileCache = new Map();

function clearFolderProfileCache() {
  profileCache.clear();
}

async function statSig(filePath, includeSize) {
  try {
    const info = await stat(filePath, { bigint: true });
    return includeSize
      ? `${info.mtimeNs}:${info.size}`
      : `${info.mtimeNs}:${info.ctimeNs}:${info.ino}`;
  } catch {
    return null;
  }
}

function applyNoteOverride(baseProfile, note) {
  const savedNote = typeof note === 'string' ? normalizeSummary(note, 200) : '';
  if (savedNote.length > 0) {
    return { ...baseProfile, summary: savedNote, source: 'saved' };
  }
  return { ...baseProfile };
}

function setProfileCache(folderPath, entry) {
  profileCache.delete(folderPath);
  while (profileCache.size >= MAX_PROFILE_CACHE_ENTRIES) {
    profileCache.delete(profileCache.keys().next().value);
  }
  profileCache.set(folderPath, entry);
}

async function readHead(filePath, maxBytes = MAX_SNIPPET_BYTES, openImpl = open) {
  let handle;
  try {
    handle = await openImpl(filePath, 'r');
    const buffer = Buffer.alloc(maxBytes);
    const { bytesRead } = await handle.read(buffer, 0, maxBytes, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } catch {
    return undefined;
  } finally {
    await handle?.close?.().catch(() => {});
  }
}

/**
 * Scan one directory at depth 1 and compute its `{ kind, summary, topLevel, source }`.
 */
async function scanFolderProfile(folderPath, options = {}) {
  const note = typeof options.note === 'string' ? options.note : undefined;
  if (typeof folderPath !== 'string' || folderPath.length === 0) {
    return buildFolderProfile({ entries: [], note });
  }

  const readdirImpl = options.readdir ?? readdir;
  const readSnippet = options.readSnippet ?? (path => readHead(path, MAX_SNIPPET_BYTES, options.open));
  const useCache = options.readdir === undefined && options.open === undefined && options.readSnippet === undefined;

  let dirSig = null;
  if (useCache) {
    dirSig = await statSig(folderPath, false);
    if (dirSig !== null) {
      const cached = profileCache.get(folderPath);
      if (cached && cached.dirSig === dirSig) {
        const currentSigs = await Promise.all(cached.snippets.map(item => statSig(item.path, true)));
        const unchanged = currentSigs.every((sig, idx) => sig === cached.snippets[idx].sig);
        if (unchanged) {
          profileCache.delete(folderPath);
          profileCache.set(folderPath, cached);
          return applyNoteOverride(cached.baseProfile, note);
        }
      }
    }
  }

  let dirents;
  try {
    dirents = await readdirImpl(folderPath, { withFileTypes: true });
  } catch {
    if (useCache) profileCache.delete(folderPath);
    return buildFolderProfile({ entries: [], note });
  }

  const entries = [];
  let packageJsonName;
  let pyprojectName;
  let readmeName;

  for (const dirent of dirents) {
    const name = typeof dirent?.name === 'string' ? dirent.name : '';
    if (!name) continue;
    const isDirectory = typeof dirent.isDirectory === 'function' ? dirent.isDirectory() : Boolean(dirent.isDirectory);
    entries.push({ name, isDirectory });
    if (isDirectory) continue;
    const lower = name.toLowerCase();
    if (lower === 'package.json' && packageJsonName === undefined) packageJsonName = name;
    else if (lower === 'pyproject.toml' && pyprojectName === undefined) pyprojectName = name;
    else if (lower === 'readme.md' && readmeName === undefined) readmeName = name;
  }

  const packageJsonPath = packageJsonName ? join(folderPath, packageJsonName) : undefined;
  const pyprojectPath = pyprojectName ? join(folderPath, pyprojectName) : undefined;
  const readmePath = readmeName ? join(folderPath, readmeName) : undefined;

  const [packageJson, pyprojectToml, readme, snippetSigs] = await Promise.all([
    packageJsonPath ? readSnippet(packageJsonPath) : Promise.resolve(undefined),
    pyprojectPath ? readSnippet(pyprojectPath) : Promise.resolve(undefined),
    readmePath ? readSnippet(readmePath) : Promise.resolve(undefined),
    useCache && dirSig !== null
      ? Promise.all([packageJsonPath, pyprojectPath, readmePath].filter(Boolean).map(async path => ({
          path,
          sig: await statSig(path, true),
        })))
      : Promise.resolve([]),
  ]);

  const baseProfile = buildFolderProfile({
    entries,
    packageJson,
    pyprojectToml,
    readme,
  });
  if (useCache && dirSig !== null) {
    setProfileCache(folderPath, { dirSig, snippets: snippetSigs, baseProfile });
  }
  return applyNoteOverride(baseProfile, note);
}

export {
  MAX_SNIPPET_BYTES,
  clearFolderProfileCache,
  readHead,
  scanFolderProfile,
};
