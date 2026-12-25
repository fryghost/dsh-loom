/**
 * Host-side skill provider: makes every member folder contribute skills.
 *
 * This is the fix for the core defect. DSH's filesystem provider resolves
 * project skills from a single `options.cwd`; a session whose cwd is one member
 * folder can never see a sibling's `.dsh/skills`. Loom registers an ADDITIONAL
 * provider (DSH's registry supports many) that answers the same question for
 * every member of the project that contains the cwd.
 */

import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';

import skillRoots from '../core/skill-roots.cjs';
import frontmatter from '../core/frontmatter.cjs';
import manifestMod from '../core/manifest.cjs';

const { LOOM_SKILL_RANK, resolveSkillCollisions } = skillRoots;
const { parseSkillMetadata } = frontmatter;
const { ROLE_READONLY, ROLE_WRITABLE, normalizeComparablePath } = manifestMod;

const PROVIDER_NAME = 'loom-project';
const PROFILE_SKILL_NAME = 'loom-profile-project';
const PROFILE_SKILL_DESCRIPTION = '深度巡检当前 Loom 项目的各个成员文件夹，生成业务分工说明与产物落盘约定，并经确认后持久化到 manifest.json。';
const PROFILE_SKILL_BODY = [
  '分析 `<loom-project-context>` 中当前激活的 Loom 项目，为各个成员目录生成简洁、可复用的业务画像，并沉淀到 `$DSH_HOME/projects/manifest.json`：',
  '',
  '1. 巡检每个成员目录（读取顶层目录结构、关键 README / 项目配置元数据，或非代码文档/数据目录的代表性文件名）。',
  '2. 起草两类中文说明：',
  '   - 项目级 `note`（不超过 240 字）：说明整体分工，以及新建产物（文档、报告、代码、导出文件等）默认应该落盘到哪个目录。',
  '   - 成员级 `note`（每个不超过 120 字）：说明该文件夹存放什么内容、在项目中承担什么职责。',
  '3. 先以紧凑的预览表格向用户展示拟写入的内容，并征求用户确认后再修改文件。',
  '4. 用户确认后，仅更新 `$DSH_HOME/projects/manifest.json` 中对应项目的 `note` 以及各成员的 `note`，不要改动或删除其他无关字段、项目或权限角色。',
  '   完成后提醒用户：后续新会话会自动加载这些已保存的目录画像，无需重复扫描。',
].join('\n');

const PROFILE_SKILL_LOCATOR = Object.freeze({ kind: 'virtual-loom-profile' });

/** Directory entries that identify a project root, matching DSH's default. */
const PROJECT_ROOT_MARKERS = ['.git'];
const PROJECT_ROOT_CACHE_TTL_MS = 10_000;
const MAX_PROJECT_ROOT_CACHE = 512;
const MAX_SKILL_META_CACHE = 512;

const projectRootCache = new Map();
const skillMetaCache = new Map();

function setBounded(map, key, value, maxSize) {
  map.delete(key);
  while (map.size >= maxSize) {
    map.delete(map.keys().next().value);
  }
  map.set(key, value);
}

async function runBounded(items, concurrency, worker) {
  if (items.length === 0) return [];
  const results = new Array(items.length);
  const limit = Math.max(1, Math.min(concurrency, items.length));
  let nextIndex = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    for (;;) {
      const index = nextIndex;
      if (index >= items.length) return;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  }));
  return results;
}

async function findProjectRoot(cwd, options = {}) {
  const useCache = options.stat === undefined;
  if (useCache) {
    const cached = projectRootCache.get(cwd);
    if (cached && cached.expiresAt > Date.now()) return cached.root;
  }
  const statImpl = options.stat ?? stat;
  let current = cwd;
  let resolved = cwd;
  for (;;) {
    for (const marker of PROJECT_ROOT_MARKERS) {
      try {
        await statImpl(join(current, marker));
        resolved = current;
        if (useCache) {
          setBounded(projectRootCache, cwd, { root: resolved, expiresAt: Date.now() + PROJECT_ROOT_CACHE_TTL_MS }, MAX_PROJECT_ROOT_CACHE);
        }
        return resolved;
      } catch {
        // Marker absent at this level; keep walking up.
      }
    }
    const parent = dirnameOf(current);
    if (parent === current) {
      resolved = cwd;
      break;
    }
    current = parent;
  }
  if (useCache) {
    setBounded(projectRootCache, cwd, { root: resolved, expiresAt: Date.now() + PROJECT_ROOT_CACHE_TTL_MS }, MAX_PROJECT_ROOT_CACHE);
  }
  return resolved;
}

function dirnameOf(path) {
  const normalized = String(path).replace(/[\\/]+$/, '');
  const index = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  if (index < 0) return normalized;
  if (index === 0) return normalized.slice(0, 1);
  const parent = normalized.slice(0, index);
  return /^[A-Za-z]:$/.test(parent) ? `${parent}\\` : parent;
}

async function listSkillFiles(rootPath, options = {}) {
  const readdirImpl = options.readdir ?? readdir;
  const statImpl = options.stat ?? stat;
  let entries;
  try {
    entries = await readdirImpl(rootPath, { withFileTypes: true });
  } catch (error) {
    options.onReadError?.(error);
    return [];
  }

  const files = [];
  for (const entry of entries) {
    if (entry.name === '.system') continue;
    const entryPath = join(rootPath, entry.name);
    if (entry.isDirectory()) {
      files.push({ path: join(entryPath, 'SKILL.md'), directory: entryPath });
      continue;
    }
    if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push({ path: entryPath, directory: rootPath });
      continue;
    }
    if (entry.isSymbolicLink()) {
      try {
        const info = await statImpl(entryPath);
        if (info.isDirectory()) files.push({ path: join(entryPath, 'SKILL.md'), directory: entryPath });
        else if (info.isFile() && entry.name.endsWith('.md')) files.push({ path: entryPath, directory: rootPath });
      } catch {
        // A broken symlink is skipped, not fatal.
      }
    }
  }
  return files;
}

function createSkillProvider(deps) {
  const useMetaCache = deps.readText === undefined && deps.stat === undefined;
  const readText = deps.readText ?? (async path => await readFile(path, { encoding: 'utf8' }));
  const realpathImpl = deps.realpath ?? realpath;

  const readSkillMetadata = async (filePath) => {
    if (useMetaCache) {
      let sig;
      try {
        const info = await stat(filePath, { bigint: true });
        if (!info.isFile()) return undefined;
        sig = `${info.mtimeNs}:${info.size}`;
      } catch {
        skillMetaCache.delete(filePath);
        return undefined;
      }
      const cached = skillMetaCache.get(filePath);
      if (cached && cached.sig === sig) return cached.parsed;
      const raw = await safeRead(readText, filePath);
      if (raw === undefined) {
        skillMetaCache.delete(filePath);
        return undefined;
      }
      const parsed = parseSkillMetadata(raw);
      setBounded(skillMetaCache, filePath, { sig, parsed }, MAX_SKILL_META_CACHE);
      return parsed;
    }
    const raw = await safeRead(readText, filePath);
    if (raw === undefined) return undefined;
    return parseSkillMetadata(raw);
  };

  return {
    name: PROVIDER_NAME,

    async list(options = {}) {
      const cwd = options.cwd;
      if (typeof cwd !== 'string' || cwd.length === 0) return [];
      if (typeof deps.isChatSandboxPath === 'function' && await deps.isChatSandboxPath(cwd)) {
        return [];
      }

      const located = await deps.getProjectsForPath(cwd);
      if (located === undefined || located.projects.length === 0) return [];

      const activeKeys = new Set();
      const addActiveKey = (value) => {
        const key = normalizeComparablePath(value);
        if (key.length > 0) activeKeys.add(key);
      };
      const [canonicalCwd, cwdRoot] = await Promise.all([
        safeRealpath(cwd, realpathImpl),
        findProjectRoot(cwd, deps),
      ]);
      addActiveKey(cwd);
      addActiveKey(canonicalCwd);
      addActiveKey(cwdRoot);
      const canonicalRoot = cwdRoot === cwd ? canonicalCwd : await safeRealpath(cwdRoot, realpathImpl);
      addActiveKey(canonicalRoot);

      const pendingRoots = [];
      let globalMemberIndex = 0;

      for (const { project, pathsByWorkspaceId, canonicalPathsByWorkspaceId } of located.projects) {
        const memberMeta = new Map();
        const canonicalJobs = [];
        for (const member of project?.members ?? []) {
          const base = pathsByWorkspaceId?.[member.workspaceId];
          const providedCanonical = canonicalPathsByWorkspaceId?.[member.workspaceId];
          const meta = {
            role: member.role === ROLE_READONLY ? ROLE_READONLY : ROLE_WRITABLE,
            memberIndex: globalMemberIndex++,
            base,
            canonicalBase: typeof providedCanonical === 'string' && providedCanonical.length > 0
              ? providedCanonical
              : base,
          };
          memberMeta.set(member.workspaceId, meta);
          if (!(typeof providedCanonical === 'string' && providedCanonical.length > 0)
            && typeof base === 'string' && base.length > 0) {
            canonicalJobs.push(safeRealpath(base, realpathImpl).then(resolved => {
              meta.canonicalBase = resolved;
            }));
          }
        }
        if (canonicalJobs.length > 0) await Promise.all(canonicalJobs);

        const { roots } = skillRoots.skillRootsForProject(project, pathsByWorkspaceId);
        for (const root of roots) {
          const meta = memberMeta.get(root.workspaceId);
          if (meta === undefined) continue;
          const baseKey = normalizeComparablePath(meta.base);
          const canonicalKey = normalizeComparablePath(meta.canonicalBase);
          if ((baseKey.length > 0 && activeKeys.has(baseKey))
            || (canonicalKey.length > 0 && activeKeys.has(canonicalKey))) {
            continue;
          }
          pendingRoots.push({ root, meta });
        }
      }

      const listedByRoot = await Promise.all(
        pendingRoots.map(item => listSkillFiles(item.root.path, deps)),
      );
      const fileItems = [];
      for (let i = 0; i < pendingRoots.length; i += 1) {
        const { meta } = pendingRoots[i];
        for (const file of listedByRoot[i]) {
          fileItems.push({ file, meta });
        }
      }

      const parsedEntries = await runBounded(fileItems, 16, async ({ file, meta }) => {
        const parsed = await readSkillMetadata(file.path);
        return parsed === undefined ? undefined : { parsed, file, meta };
      });

      const rawCandidates = [];
      for (const entry of parsedEntries) {
        if (entry === undefined) continue;
        const { parsed, file, meta } = entry;
        rawCandidates.push({
          name: parsed.name,
          description: parsed.description,
          invocation: parsed.invocation,
          ...parsed.whenToUse === undefined ? {} : { whenToUse: parsed.whenToUse },
          role: meta.role,
          memberIndex: meta.memberIndex,
          path: file.path,
          directory: file.directory,
        });
      }

      const { winners } = resolveSkillCollisions(rawCandidates);
      const candidates = winners.map(winner => ({
        name: winner.name,
        description: winner.description,
        invocation: winner.invocation,
        ...winner.whenToUse === undefined ? {} : { whenToUse: winner.whenToUse },
        source: 'project-loom',
        provider: PROVIDER_NAME,
        rank: LOOM_SKILL_RANK,
        path: winner.path,
        resourceBase: { kind: 'directory', path: winner.directory },
        locator: { path: winner.path, directory: winner.directory },
      }));

      // Expose the built-in profiling skill only inside Loom project sessions,
      // and only for explicit user invocation so the model never auto-triggers it.
      if (deps.includeProfileSkill === true && !candidates.some(item => item.name === PROFILE_SKILL_NAME)) {
        candidates.push({
          name: PROFILE_SKILL_NAME,
          description: PROFILE_SKILL_DESCRIPTION,
          invocation: { modelInvocable: false, userInvocable: true },
          source: 'project-loom',
          provider: PROVIDER_NAME,
          rank: LOOM_SKILL_RANK,
          locator: PROFILE_SKILL_LOCATOR,
        });
      }
      return candidates;
    },

    async get(candidate) {
      const locator = candidate?.locator;
      if (locator?.kind === 'virtual-loom-profile') {
        return {
          name: PROFILE_SKILL_NAME,
          description: PROFILE_SKILL_DESCRIPTION,
          invocation: { modelInvocable: false, userInvocable: true },
          source: 'project-loom',
          provider: PROVIDER_NAME,
          content: PROFILE_SKILL_BODY,
        };
      }
      if (locator === undefined || typeof locator.path !== 'string') return undefined;
      const raw = await safeRead(readText, locator.path);
      if (raw === undefined) return undefined;
      const parsed = parseSkillMetadata(raw);
      if (parsed === undefined) return undefined;

      const body = extractBody(raw);
      return {
        name: parsed.name,
        description: parsed.description,
        ...parsed.whenToUse === undefined ? {} : { whenToUse: parsed.whenToUse },
        invocation: parsed.invocation,
        source: 'project-loom',
        provider: PROVIDER_NAME,
        resourceBase: { kind: 'directory', path: locator.directory },
        path: locator.path,
        content: body,
      };
    },
  };
}

async function safeRead(readText, path) {
  try {
    return await readText(path);
  } catch {
    return undefined;
  }
}

async function safeRealpath(path, realpathImpl = realpath) {
  if (typeof path !== 'string' || path.length === 0) return path;
  try {
    return await realpathImpl(path);
  } catch {
    return path;
  }
}

function extractBody(raw) {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(raw);
  return (match === null ? raw : raw.slice(match[0].length)).trim();
}

export {
  PROFILE_SKILL_BODY,
  PROFILE_SKILL_DESCRIPTION,
  PROFILE_SKILL_LOCATOR,
  PROFILE_SKILL_NAME,
  PROJECT_ROOT_MARKERS,
  PROVIDER_NAME,
  createSkillProvider,
  dirnameOf,
  extractBody,
  findProjectRoot,
  listSkillFiles,
  safeRead,
};
