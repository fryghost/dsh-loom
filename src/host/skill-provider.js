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
