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
const PROFILE_SKILL_DESCRIPTION = 'Deep-profile the active Loom project folders and persist business roles plus artifact placement rules to manifest.json.';
const PROFILE_SKILL_BODY = [
  'Analyze the active Loom project listed in `<loom-project-context>` and propose concise, durable folder profiles stored in `$DSH_HOME/projects/manifest.json`:',
  '',
  '1. Inspect each member directory (read top-level structure, key README/package metadata, or representative filenames — for both code repos and non-code doc/data folders).',
  '2. Draft:',
  '   - A project-level `note` (<= 240 chars): overall division of labor and where new artifacts (docs, reports, code, exports) should be written by default.',
  '   - A per-member `note` (<= 120 chars each): what lives in that folder and its concrete role in the project.',
  '3. Present a compact preview table to the user and ask for confirmation before writing.',
  '4. Once confirmed, update ONLY the matching project\'s `note` and each member\'s `note` inside `$DSH_HOME/projects/manifest.json` without removing unrelated fields, projects, or roles.',
  '   Remind the user that future sessions will automatically load these saved profiles with zero rescanning cost.',
].join('\n');

const PROFILE_SKILL_LOCATOR = Object.freeze({ kind: 'virtual-loom-profile' });

/** Directory entries that identify a project root, matching DSH's default. */
const PROJECT_ROOT_MARKERS = ['.git'];

async function findProjectRoot(cwd, options = {}) {
  const statImpl = options.stat ?? stat;
  let current = cwd;
  for (;;) {
    for (const marker of PROJECT_ROOT_MARKERS) {
      try {
        await statImpl(join(current, marker));
        return current;
      } catch {
        // Marker absent at this level; keep walking up.
      }
    }
    const parent = dirnameOf(current);
    if (parent === current) return cwd;
    current = parent;
  }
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
  const readText = deps.readText ?? (async path => await readFile(path, { encoding: 'utf8' }));
  const realpathImpl = deps.realpath ?? realpath;

  return {
    name: PROVIDER_NAME,

    async list(options = {}) {
      const cwd = options.cwd;
      if (typeof cwd !== 'string' || cwd.length === 0) return [];

      const located = await deps.getProjectsForPath(cwd);
      if (located === undefined || located.projects.length === 0) return [];

      const activeKeys = new Set();
      const addActiveKey = (value) => {
        const key = normalizeComparablePath(value);
        if (key.length > 0) activeKeys.add(key);
      };
      addActiveKey(cwd);
      addActiveKey(await safeRealpath(cwd, realpathImpl));
      const cwdRoot = await findProjectRoot(cwd, deps);
      addActiveKey(cwdRoot);
      addActiveKey(await safeRealpath(cwdRoot, realpathImpl));

      const rawCandidates = [];
      let globalMemberIndex = 0;

      for (const { project, pathsByWorkspaceId } of located.projects) {
        const memberMeta = new Map();
        for (const member of project?.members ?? []) {
          const base = pathsByWorkspaceId?.[member.workspaceId];
          const canonicalBase = typeof base === 'string' && base.length > 0
            ? await safeRealpath(base, realpathImpl)
            : base;
          memberMeta.set(member.workspaceId, {
            role: member.role === ROLE_READONLY ? ROLE_READONLY : ROLE_WRITABLE,
            memberIndex: globalMemberIndex++,
            base,
            canonicalBase,
          });
        }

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

          for (const file of await listSkillFiles(root.path, deps)) {
            const raw = await safeRead(readText, file.path);
            if (raw === undefined) continue;
            const parsed = parseSkillMetadata(raw);
            if (parsed === undefined) continue;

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
        }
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
