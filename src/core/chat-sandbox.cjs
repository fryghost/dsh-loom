/**
 * Pure rules for per-chat scratchpad sandboxes, storage root validation, and
 * graduation conflict handling (zero filesystem I/O).
 */

const { randomBytes } = require('node:crypto');
const { join } = require('node:path');
const { normalizeComparablePath } = require('./manifest.cjs');

const SANDBOX_DIR_PATTERN = /^\d{8}-\d{6}-[a-z0-9]{4,8}$/i;

const NOISE_DIR_NAMES = new Set([
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.cache',
  'dist',
  'build',
]);

const CACHE_SKIP_DIR_NAMES = new Set([
  'node_modules',
  '.venv',
  '__pycache__',
]);

function defaultScratchRoot(dshHome) {
  return join(dshHome, 'chats', 'scratch');
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function makeSandboxDirName(now = Date.now(), suffix) {
  const date = now instanceof Date ? now : new Date(now);
  const stamp = `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`
    + `-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
  const cleanSuffix = typeof suffix === 'string'
    ? suffix.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6)
    : '';
  const tag = cleanSuffix.length >= 4 ? cleanSuffix : randomBytes(3).toString('hex');
  return `${stamp}-${tag}`;
}

function hasTraversalSegment(rawPath) {
  if (typeof rawPath !== 'string') return true;
  return rawPath.split(/[\\/]+/).some(segment => segment === '..');
}

function isAbsolutePath(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.length === 0) return false;
  return rawPath.startsWith('/') || /^[A-Za-z]:[\\/]/.test(rawPath) || /^\\\\[^\\]+\\[^\\]+/.test(rawPath);
}

function isSameOrInsideComparable(child, base) {
  if (!child || !base) return false;
  return child === base || child.startsWith(`${base}/`);
}

function parentAndBaseComparable(comparable) {
  const index = comparable.lastIndexOf('/');
  if (index < 0) return { parent: '', base: comparable };
  return {
    parent: comparable.slice(0, index),
    base: comparable.slice(index + 1),
  };
}

/**
 * Guard every destructive or relocating sandbox operation.
 *
 * Returns true ONLY when ALL four hold:
 *   1. `targetPath` is registered in `registeredPaths`;
 *   2. `targetPath` is a direct child strictly inside `rootPath` (no `..`);
 *   3. its basename matches `SANDBOX_DIR_PATTERN`;
 *   4. it does not equal, live inside, or contain any path in `workspacePaths`.
 */
function isManagedSandboxPath({ targetPath, rootPath, registeredPaths, workspacePaths = [] } = {}) {
  if (typeof targetPath !== 'string' || typeof rootPath !== 'string') return false;
  if (hasTraversalSegment(targetPath) || hasTraversalSegment(rootPath)) return false;
  const target = normalizeComparablePath(targetPath);
  const root = normalizeComparablePath(rootPath);
  if (target.length === 0 || root.length === 0 || target === root) return false;

  const registered = new Set();
  for (const item of registeredPaths || []) {
    const norm = normalizeComparablePath(item);
    if (norm.length > 0) registered.add(norm);
  }
  if (!registered.has(target)) return false;

  const { parent, base } = parentAndBaseComparable(target);
  if (parent !== root || base.length === 0) return false;
  if (!SANDBOX_DIR_PATTERN.test(base)) return false;

  for (const wsPath of workspacePaths || []) {
    const ws = normalizeComparablePath(wsPath);
    if (ws.length === 0) continue;
    if (isSameOrInsideComparable(target, ws) || isSameOrInsideComparable(ws, target)) {
      return false;
    }
  }
  return true;
}

/**
 * Validate a candidate chat sandbox root directory.
 *
 * Workspace overlap is always hard-blocked without suggesting a subfolder.
 * Non-empty non-overlapping directories suggest `<candidate>/dsh-chats`.
 */
function validateScratchRootCandidate({
  candidatePath,
  currentRootPath,
  workspacePaths = [],
  exists,
  isEmpty,
} = {}) {
  if (typeof candidatePath !== 'string') return { ok: false, code: 'invalid-path' };
  const trimmed = candidatePath.trim();
  if (trimmed.length === 0 || hasTraversalSegment(trimmed) || !isAbsolutePath(trimmed)) {
    return { ok: false, code: 'invalid-path' };
  }
  const candidate = normalizeComparablePath(trimmed);
  if (candidate.length === 0) return { ok: false, code: 'invalid-path' };

  for (const wsPath of workspacePaths || []) {
    const ws = normalizeComparablePath(wsPath);
    if (ws.length === 0) continue;
    if (isSameOrInsideComparable(candidate, ws) || isSameOrInsideComparable(ws, candidate)) {
      return { ok: false, code: 'overlaps-workspace' };
    }
  }

  const current = typeof currentRootPath === 'string' ? normalizeComparablePath(currentRootPath) : '';
  if (current.length > 0) {
    if (candidate === current) return { ok: false, code: 'same-root' };
    if (isSameOrInsideComparable(candidate, current) || isSameOrInsideComparable(current, candidate)) {
      return { ok: false, code: 'nested-root' };
    }
  }

  if (exists === true && isEmpty === false) {
    return {
      ok: false,
      code: 'not-empty',
      suggestedSubfolder: join(trimmed, 'dsh-chats'),
    };
  }

  return { ok: true };
}

function normalizeRelativeSubdir(value) {
  if (value === undefined || value === null) return { ok: true, subdir: '' };
  if (typeof value !== 'string') return { ok: false, error: 'targetSubdir must be a string' };
  const trimmed = value.trim();
  if (trimmed.length === 0) return { ok: true, subdir: '' };
  if (trimmed.includes('\0')) return { ok: false, error: 'targetSubdir contains invalid characters' };
  if (trimmed.startsWith('/') || trimmed.startsWith('\\')) {
    return { ok: false, error: 'targetSubdir must be relative (no leading slash)' };
  }
  if (/^[A-Za-z]:/.test(trimmed)) {
    return { ok: false, error: 'targetSubdir must not include a drive letter' };
  }

  const segments = [];
  for (const segment of trimmed.split(/[\\/]+/)) {
    if (segment.length === 0 || segment === '.') continue;
    if (segment === '..') {
      return { ok: false, error: 'targetSubdir must not contain ".."' };
    }
    segments.push(segment);
  }
  return { ok: true, subdir: segments.join('/') };
}

function resolveConflictFileName(relativePath, existingComparableSet) {
  const existing = existingComparableSet instanceof Set
    ? existingComparableSet
    : new Set(existingComparableSet || []);
  const normalized = String(relativePath ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!existing.has(normalized.toLowerCase())) return normalized;

  const slashIdx = normalized.lastIndexOf('/');
  const dir = slashIdx >= 0 ? normalized.slice(0, slashIdx + 1) : '';
  const base = slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized;
  const dotIdx = base.lastIndexOf('.');
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  const ext = dotIdx > 0 ? base.slice(dotIdx) : '';

  const first = `${dir}${stem}-from-chat${ext}`;
  if (!existing.has(first.toLowerCase())) return first;

  let counter = 2;
  for (;;) {
    const candidate = `${dir}${stem}-from-chat-${counter}${ext}`;
    if (!existing.has(candidate.toLowerCase())) return candidate;
    counter += 1;
  }
}

function isSystemDrivePath(targetPath, platform = process.platform, env = process.env) {
  if (platform !== 'win32' || typeof targetPath !== 'string') return false;
  const targetMatch = /^([A-Za-z]):/.exec(targetPath.trim());
  if (targetMatch === null) return false;
  const systemMatch = /^([A-Za-z])/.exec(String(env?.SystemDrive || 'C:').trim());
  const systemLetter = systemMatch ? systemMatch[1] : 'C';
  return targetMatch[1].toLowerCase() === systemLetter.toLowerCase();
}

function formatGraduationNote({ fromPath, migratedFiles = [] } = {}) {
  const files = (Array.isArray(migratedFiles) ? migratedFiles : [])
    .filter(item => typeof item === 'string' && item.trim().length > 0)
    .map(item => item.trim());
  if (files.length === 0) {
    return `Graduated from chat sandbox ${fromPath}; no files were migrated — work inside the project directories above.`;
  }
  return `Graduated from chat sandbox ${fromPath}; migrated files are now located at: ${files.join(', ')} — edit files at their new project paths.`;
}

module.exports = {
  CACHE_SKIP_DIR_NAMES,
  NOISE_DIR_NAMES,
  SANDBOX_DIR_PATTERN,
  defaultScratchRoot,
  formatGraduationNote,
  isManagedSandboxPath,
  isSystemDrivePath,
  makeSandboxDirName,
  normalizeRelativeSubdir,
  resolveConflictFileName,
  validateScratchRootCandidate,
};
