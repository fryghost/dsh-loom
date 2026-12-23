/**
 * Pure folder profiling helpers (zero I/O, zero DSH dependencies).
 *
 * Classifies one project member folder from its top-level entries plus tiny
 * metadata snippets (`package.json`, `pyproject.toml`, `README.md`), and
 * resolves the effective one-line purpose summary using:
 *
 *   1. Saved `member.note` (manual edit or AI-generated via loom-profile-project)
 *   2. Manifest description (`package.json` / `pyproject.toml`)
 *   3. First non-badge `# Heading` or prose line of `README.md`
 *   4. Compact top-level entry summary (`top-level: src/, test/, docs/`)
 */

const SUMMARY_MAX_CHARS = 120;
const TOP_LEVEL_PREVIEW_LIMIT = 5;

const NOISE_ENTRIES = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '.nuxt',
  '.cache',
  '.turbo',
  'coverage',
  '__pycache__',
  '.pytest_cache',
  '.venv',
  'venv',
  '.DS_Store',
  'Thumbs.db',
  'desktop.ini',
]);

const DOC_DIR_NAMES = new Set(['docs', 'doc', 'notes', 'specs', 'wiki', '.obsidian']);
const DATA_DIR_NAMES = new Set(['data', 'datasets', 'assets', 'exports', 'reports', 'output']);
const MONOREPO_MARKERS = new Set(['pnpm-workspace.yaml', 'turbo.json', 'nx.json', 'lerna.json']);

const DOC_EXTENSIONS = new Set(['.md', '.mdx', '.txt', '.rst', '.adoc']);
const DATA_EXTENSIONS = new Set([
  '.xlsx', '.xls', '.csv', '.tsv', '.pdf', '.pptx', '.ppt', '.docx', '.doc', '.json', '.parquet', '.sqlite',
]);

function normalizeSummary(text, maxChars = SUMMARY_MAX_CHARS) {
  if (typeof text !== 'string') return '';
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxChars) return singleLine;
  return `${singleLine.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function extensionOf(name) {
  const index = name.lastIndexOf('.');
  return index <= 0 ? '' : name.slice(index).toLowerCase();
}

function isNoiseEntry(name) {
  if (!name || NOISE_ENTRIES.has(name)) return true;
  if (name.startsWith('.') && name !== '.obsidian') return true;
  return false;
}

function stripBom(text) {
  return typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '';
}

function parsePackageJsonMeta(raw) {
  const cleaned = stripBom(raw);
  if (cleaned.trim().length === 0) return undefined;
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    const description = typeof parsed.description === 'string' ? normalizeSummary(parsed.description) : '';
    const hasWorkspaces = Array.isArray(parsed.workspaces)
      ? parsed.workspaces.length > 0
      : (parsed.workspaces !== null && typeof parsed.workspaces === 'object');
    return { description, hasWorkspaces };
  } catch {
    return undefined;
  }
}

function parsePyprojectDescription(raw) {
  const cleaned = stripBom(raw);
  if (cleaned.trim().length === 0) return '';
  const match = /^\s*description\s*=\s*(["'])([\s\S]*?)\1/m.exec(cleaned);
  return match ? normalizeSummary(match[2]) : '';
}

function parseReadmeSummary(raw) {
  const cleaned = stripBom(raw);
  if (cleaned.trim().length === 0) return '';
  const lines = cleaned.split(/\r?\n/);
  let inFence = false;
  for (const original of lines) {
    const line = original.trim();
    if (/^(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || line.length === 0) continue;
    // Skip HTML comments, badge images, and shield links.
    if (/^<!--/.test(line) || /^!\[/.test(line) || /^\[!\[/.test(line)) continue;
    if (/^#{1,6}\s+/.test(line)) {
      const heading = line.replace(/^#{1,6}\s+/, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
      const cleaned = normalizeSummary(heading);
      if (cleaned.length > 0) return cleaned;
      continue;
    }
    if (/^[-*_]{3,}$/.test(line)) continue;
    const prose = line
      .replace(/^>\s*/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim();
    const cleaned = normalizeSummary(prose);
    if (cleaned.length > 0) return cleaned;
  }
  return '';
}

function detectKind(entries, pkgMeta) {
  const namesLower = new Set();
  const dirsLower = new Set();
  let visibleDirs = 0;
  let visibleFiles = 0;
  let docFiles = 0;
  let dataFiles = 0;
  let hasDotnet = false;

  for (const entry of entries) {
    const name = typeof entry?.name === 'string' ? entry.name : '';
    if (!name) continue;
    const lower = name.toLowerCase();
    namesLower.add(lower);
    if (entry.isDirectory) dirsLower.add(lower);

    if (isNoiseEntry(name)) continue;
    if (entry.isDirectory) {
      visibleDirs += 1;
    } else {
      visibleFiles += 1;
      const ext = extensionOf(name);
      if (DOC_EXTENSIONS.has(ext)) docFiles += 1;
      if (DATA_EXTENSIONS.has(ext)) dataFiles += 1;
      if (ext === '.sln' || ext === '.csproj') hasDotnet = true;
    }
  }

  // 1. Monorepo signals
  for (const marker of MONOREPO_MARKERS) {
    if (namesLower.has(marker)) {
      return namesLower.has('package.json') ? 'monorepo/node' : 'monorepo';
    }
  }
  if (pkgMeta?.hasWorkspaces) return 'monorepo/node';
  if ((dirsLower.has('packages') || dirsLower.has('apps')) && namesLower.has('package.json')) {
    return 'monorepo/node';
  }

  // 2. Single code repository signals
  if (namesLower.has('package.json')) return 'code/node';
  if (namesLower.has('pyproject.toml') || namesLower.has('requirements.txt') || namesLower.has('setup.py')) {
    return 'code/python';
  }
  if (namesLower.has('cargo.toml')) return 'code/rust';
  if (namesLower.has('go.mod')) return 'code/go';
  if (namesLower.has('pom.xml') || namesLower.has('build.gradle') || namesLower.has('build.gradle.kts')) {
    return 'code/java';
  }
  if (hasDotnet) return 'code/dotnet';

  // 3. Docs signals
  for (const marker of DOC_DIR_NAMES) {
    if (dirsLower.has(marker)) return 'docs';
  }
  if (visibleFiles > 0 && docFiles / visibleFiles >= 0.5) return 'docs';

  // 4. Data / assets / office deliverables
  let hasDataDir = false;
  for (const marker of DATA_DIR_NAMES) {
    if (dirsLower.has(marker)) {
      hasDataDir = true;
      break;
    }
  }
  if (hasDataDir || (visibleFiles > 0 && dataFiles / visibleFiles >= 0.5)) return 'data';

  // 5. Parent workspace collection (2+ subdirectories and no root build manifest)
  if (visibleDirs >= 2 && visibleFiles <= visibleDirs) return 'collection';

  return 'workspace';
}

function topLevelPreview(entries) {
  const dirs = [];
  const files = [];
  for (const entry of entries) {
    const name = typeof entry?.name === 'string' ? entry.name : '';
    if (isNoiseEntry(name)) continue;
    if (entry.isDirectory) dirs.push(`${name}/`);
    else files.push(name);
  }
  dirs.sort((a, b) => a.localeCompare(b));
  files.sort((a, b) => a.localeCompare(b));
  return [...dirs, ...files].slice(0, TOP_LEVEL_PREVIEW_LIMIT);
}

/**
 * Compute a lightweight profile for one member folder.
 *
 * @param input.entries - top-level entries (`{ name, isDirectory }`).
 * @param input.packageJson - optional UTF-8 text of `package.json`.
 * @param input.pyprojectToml - optional UTF-8 text of `pyproject.toml`.
 * @param input.readme - optional UTF-8 text of `README.md`.
 * @param input.note - optional saved `member.note` (manual or AI-profiled).
 */
function buildFolderProfile(input = {}) {
  const entries = Array.isArray(input.entries) ? input.entries : [];
  const pkgMeta = parsePackageJsonMeta(input.packageJson);
  const kind = detectKind(entries, pkgMeta);
  const topLevel = topLevelPreview(entries);

  const savedNote = typeof input.note === 'string' ? normalizeSummary(input.note, 200) : '';
  if (savedNote.length > 0) {
    return { kind, summary: savedNote, topLevel, source: 'saved' };
  }

  if (pkgMeta?.description) {
    return { kind, summary: pkgMeta.description, topLevel, source: 'auto' };
  }

  const pyDesc = parsePyprojectDescription(input.pyprojectToml);
  if (pyDesc.length > 0) {
    return { kind, summary: pyDesc, topLevel, source: 'auto' };
  }

  const readmeSummary = parseReadmeSummary(input.readme);
  if (readmeSummary.length > 0) {
    return { kind, summary: readmeSummary, topLevel, source: 'auto' };
  }

  if (topLevel.length > 0) {
    return {
      kind,
      summary: normalizeSummary(`top-level: ${topLevel.join(', ')}`),
      topLevel,
      source: 'auto',
    };
  }

  return { kind, summary: '', topLevel: [], source: 'auto' };
}

module.exports = {
  SUMMARY_MAX_CHARS,
  buildFolderProfile,
  detectKind,
  normalizeSummary,
  parsePackageJsonMeta,
  parsePyprojectDescription,
  parseReadmeSummary,
  topLevelPreview,
};
