/**
 * Bounded top-level folder scanner for lightweight member profiling (Option A).
 *
 * Reads ONLY the immediate directory entries (depth 1) plus at most 4 KB from
 * `package.json`, `pyproject.toml`, and `README.md` when present. Any I/O error
 * degrades silently so profiling never blocks `agent/pre-step` or preflight.
 */

import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import folderProfile from '../core/folder-profile.cjs';

const { buildFolderProfile } = folderProfile;

const MAX_SNIPPET_BYTES = 4096;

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

  let dirents;
  try {
    dirents = await readdirImpl(folderPath, { withFileTypes: true });
  } catch {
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

  const [packageJson, pyprojectToml, readme] = await Promise.all([
    packageJsonName ? readSnippet(join(folderPath, packageJsonName)) : Promise.resolve(undefined),
    pyprojectName ? readSnippet(join(folderPath, pyprojectName)) : Promise.resolve(undefined),
    readmeName ? readSnippet(join(folderPath, readmeName)) : Promise.resolve(undefined),
  ]);

  return buildFolderProfile({
    entries,
    packageJson,
    pyprojectToml,
    readme,
    note,
  });
}

export {
  MAX_SNIPPET_BYTES,
  readHead,
  scanFolderProfile,
};
