/**
 * Runtime project context builder (pure, zero I/O, zero DSH dependencies).
 *
 * Produces the structured `<loom-project-context>` payload injected on
 * `agent/pre-step` so the model knows:
 *   1. Which Loom project(s) this session belongs to and all member folders;
 *   2. Which folder is the active `cwd` and the real sandbox write boundary;
 *   3. Sibling `AGENTS.md` / `CLAUDE.md` files — by default as a compact
 *      on-demand index (Option A, `instructionMode: 'index'`), or optionally
 *      inlined with scoped headers and byte budgets (Option B, `'inline'`).
 *
 * Anti-conflict invariants enforced here:
 *   - Never re-inject instructions from the active `cwd` (or its ancestors):
 *     DSH's native `agent-instructions` already owns the active folder.
 *   - Deduplicate identical `AGENTS.md` and `CLAUDE.md` in the same folder
 *     (by content hash, keeping `AGENTS.md`), and deduplicate shared folders
 *     when multiple projects match the same `cwd`.
 *   - State explicit scope & precedence:
 *     current cwd (DSH native) > writable members > readonly members > declared order.
 */

const { createHash } = require('node:crypto');
const { normalizePath } = require('./skill-roots.cjs');
const {
  INSTRUCTION_MODE_INDEX,
  INSTRUCTION_MODE_INLINE,
  ROLE_READONLY,
  ROLE_WRITABLE,
  normalizeComparablePath,
  projectInstructionMode,
} = require('./manifest.cjs');

const CONTEXT_SOURCE_KIND = 'loom-project-context';
const INLINE_FILE_BUDGET_BYTES = 16 * 1024;
const INLINE_TOTAL_BUDGET_BYTES = 48 * 1024;

function isSameOrInsidePath(child, base) {
  const c = normalizeComparablePath(child);
  const b = normalizeComparablePath(base);
  if (c.length === 0 || b.length === 0) return false;
  return c === b || c.startsWith(`${b}/`);
}

function formatBytes(bytes) {
  const value = Number.isFinite(bytes) && bytes > 0 ? Math.floor(bytes) : 0;
  if (value < 1024) return `${value} B`;
  return `${(value / 1024).toFixed(1)} KB`;
}

function truncateUtf8(text, maxBytes) {
  const raw = typeof text === 'string' ? text : '';
  const totalBytes = Buffer.byteLength(raw, 'utf8');
  if (totalBytes <= maxBytes) return { text: raw, truncated: false, bytes: totalBytes };
  if (maxBytes <= 0) return { text: '', truncated: true, bytes: 0 };
  const buf = Buffer.from(raw, 'utf8');
  let end = maxBytes;
  // Back off from UTF-8 continuation bytes (10xxxxxx) so we never split a codepoint.
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end -= 1;
  return {
    text: buf.subarray(0, end).toString('utf8'),
    truncated: true,
    bytes: end,
  };
}

function displayNameFor(workspaceId, path, namesByWorkspaceId) {
  const explicit = namesByWorkspaceId?.[workspaceId];
  if (typeof explicit === 'string' && explicit.trim().length > 0) return explicit.trim();
  const normalized = normalizePath(path);
  return normalized.split('/').pop() || workspaceId;
}

function pathKeysOf(path, canonicalPath) {
  const keys = new Set();
  const a = normalizeComparablePath(path);
  const b = normalizeComparablePath(canonicalPath);
  if (a.length > 0) keys.add(a);
  if (b.length > 0) keys.add(b);
  return keys;
}

function isMemberActiveForCwd(memberPath, memberCanonicalPath, cwd, canonicalCwd) {
  const cwds = [cwd, canonicalCwd].filter(v => typeof v === 'string' && v.length > 0);
  const bases = [memberPath, memberCanonicalPath].filter(v => typeof v === 'string' && v.length > 0);
  for (const c of cwds) {
    for (const b of bases) {
      if (isSameOrInsidePath(c, b)) return true;
    }
  }
  return false;
}

function isMemberWritableInSandbox(member, sandboxMode, additionalWritableRoots) {
  if (sandboxMode === 'danger-full-access') return 'writable';
  if (sandboxMode === 'read-only') return 'readonly';
  if (sandboxMode === 'workspace-write') {
    if (member.isCurrent) return 'writable';
    const roots = Array.isArray(additionalWritableRoots) ? additionalWritableRoots : [];
    const candidates = [member.canonicalPath, member.path].filter(v => typeof v === 'string' && v.length > 0);
    for (const candidate of candidates) {
      for (const root of roots) {
        if (isSameOrInsidePath(candidate, root)) return 'writable';
      }
    }
    return 'readonly';
  }
  return 'unknown';
}

function describeSandboxBoundaryLine(sandboxMode, hasExtraWritableSiblings, platform) {
  switch (sandboxMode) {
    case 'danger-full-access':
      return 'Sandbox mode: danger-full-access. Direct edits are allowed across all project member directories.';
    case 'workspace-write': {
      const base = 'Sandbox mode: workspace-write. Direct edits are allowed only inside the writable paths marked above; treat other sibling directories as read-only references unless granted.';
      if (hasExtraWritableSiblings && platform === 'win32') {
        return `${base} On Windows, extra sibling writable grants apply to file tools only; sandboxed shell commands remain scoped to the starting directory.`;
      }
      return base;
    }
    case 'read-only':
      return 'Sandbox mode: read-only. All project directories are read-only; file writes will be rejected by the sandbox.';
    default:
      return `Sandbox mode: ${sandboxMode || 'unknown'}. Verify write permissions before editing sibling directories.`;
  }
}

function sandboxAccessNote(access) {
  if (access === 'writable') return 'writable in current sandbox';
  if (access === 'readonly') return 'read-only reference under current sandbox';
  return 'sandbox write access unconfirmed';
}

function instructionFilePriority(fileName) {
  const upper = String(fileName || '').toUpperCase();
  if (upper === 'AGENTS.MD') return 0;
  if (upper === 'CLAUDE.MD') return 1;
  return 2;
}

/**
 * Deduplicate and order sibling instruction entries.
 *
 * Rules:
 *   1. Skip non-existent entries and entries belonging to the active cwd member.
 *   2. Order: writable > readonly > memberIndex > AGENTS.md before CLAUDE.md.
 *   3. Deduplicate identical normalized file paths (multi-project overlap).
 *   4. Deduplicate identical non-empty `contentHash` within the same folder
 *      (e.g. symlinked or mirrored AGENTS.md & CLAUDE.md -> keep AGENTS.md).
 */
function dedupeSiblingInstructions(instructions, activeMemberPathKeys, cwd, canonicalCwd) {
  const candidates = [];
  for (const entry of Array.isArray(instructions) ? instructions : []) {
    if (!entry || entry.exists === false) continue;
    if (typeof entry.path !== 'string' || entry.path.length === 0) continue;
    const memberKeys = pathKeysOf(entry.memberPath, entry.memberCanonicalPath);
    const isActive = [...memberKeys].some(k => activeMemberPathKeys.has(k))
      || isMemberActiveForCwd(entry.memberPath, entry.memberCanonicalPath, cwd, canonicalCwd);
    if (isActive) continue;
    const fileName = entry.fileName || normalizePath(entry.path).split('/').pop() || '';
    candidates.push({
      workspaceId: entry.workspaceId,
      memberName: entry.memberName || normalizePath(entry.memberPath || '').split('/').pop() || entry.workspaceId || '',
      memberPath: normalizePath(entry.memberPath || ''),
      memberCanonicalKey: normalizeComparablePath(entry.memberCanonicalPath || entry.memberPath || ''),
      role: entry.role === ROLE_READONLY ? ROLE_READONLY : ROLE_WRITABLE,
      memberIndex: Number.isInteger(entry.memberIndex) ? entry.memberIndex : 0,
      path: normalizePath(entry.path),
      pathKey: normalizeComparablePath(entry.path),
      fileName,
      bytes: Number.isFinite(entry.bytes) ? entry.bytes : 0,
      contentHash: typeof entry.contentHash === 'string' && entry.contentHash.length > 0 ? entry.contentHash : undefined,
      content: typeof entry.content === 'string' ? entry.content : undefined,
    });
  }

  candidates.sort((a, b) => {
    const roleDiff = (a.role === ROLE_WRITABLE ? 0 : 1) - (b.role === ROLE_WRITABLE ? 0 : 1);
    if (roleDiff !== 0) return roleDiff;
    const indexDiff = a.memberIndex - b.memberIndex;
    if (indexDiff !== 0) return indexDiff;
    return instructionFilePriority(a.fileName) - instructionFilePriority(b.fileName);
  });

  const seenFilePaths = new Set();
  const seenFolderHashes = new Set();
  const result = [];

  for (const item of candidates) {
    if (seenFilePaths.has(item.pathKey)) continue;
    if (item.contentHash !== undefined && item.memberCanonicalKey.length > 0) {
      const folderHashKey = `${item.memberCanonicalKey}::${item.contentHash}`;
      if (seenFolderHashes.has(folderHashKey)) continue;
      seenFolderHashes.add(folderHashKey);
    }
    seenFilePaths.add(item.pathKey);
    result.push(item);
  }

  return result;
}

function resolveEffectiveInstructionMode(matchedProjects, override) {
  if (override === INSTRUCTION_MODE_INLINE || override === INSTRUCTION_MODE_INDEX) return override;
  for (const entry of matchedProjects) {
    if (projectInstructionMode(entry?.project) === INSTRUCTION_MODE_INLINE) {
      return INSTRUCTION_MODE_INLINE;
    }
  }
  return INSTRUCTION_MODE_INDEX;
}

/**
 * Build the `<loom-project-context>` block and its content digest.
 *
 * Returns `undefined` when no Loom projects match the session `cwd`.
 */
function buildProjectContext(input = {}) {
  const matchedProjects = Array.isArray(input.projects) ? input.projects.filter(Boolean) : [];
  if (matchedProjects.length === 0) return undefined;

  const cwd = typeof input.cwd === 'string' ? input.cwd : '';
  const canonicalCwd = typeof input.canonicalCwd === 'string' && input.canonicalCwd.length > 0
    ? input.canonicalCwd
    : cwd;
  const sandboxMode = typeof input.sandboxMode === 'string' && input.sandboxMode.length > 0
    ? input.sandboxMode
    : 'unknown';
  const additionalWritableRoots = Array.isArray(input.additionalWritableRoots)
    ? input.additionalWritableRoots
    : [];
  const instructionMode = resolveEffectiveInstructionMode(matchedProjects, input.instructionMode);
  const fileBudget = Number.isInteger(input.inlineFileBudgetBytes) && input.inlineFileBudgetBytes > 0
    ? input.inlineFileBudgetBytes
    : INLINE_FILE_BUDGET_BYTES;
  const totalBudget = Number.isInteger(input.inlineTotalBudgetBytes) && input.inlineTotalBudgetBytes > 0
    ? input.inlineTotalBudgetBytes
    : INLINE_TOTAL_BUDGET_BYTES;

  const projectTitles = [];
  const seenTitleKeys = new Set();
  const membersByKey = new Map();
  const memberOrder = [];
  const activeMemberPathKeys = new Set();

  const projectBriefs = [];
  const profilesByKey = input.profilesByKey && typeof input.profilesByKey === 'object'
    ? input.profilesByKey
    : {};
  let globalMemberIndex = 0;
  for (const entry of matchedProjects) {
    const project = entry.project;
    if (!project) continue;
    const title = typeof project.title === 'string' && project.title.length > 0 ? project.title : project.id;
    if (title && !seenTitleKeys.has(title)) {
      seenTitleKeys.add(title);
      projectTitles.push(title);
    }
    const projectNote = typeof project.note === 'string' ? project.note.trim() : '';
    if (projectNote.length > 0 && !projectBriefs.includes(projectNote)) {
      projectBriefs.push(projectNote);
    }

    const paths = entry.pathsByWorkspaceId ?? {};
    const canonicalPaths = entry.canonicalPathsByWorkspaceId ?? {};
    const names = entry.namesByWorkspaceId ?? {};

    for (const member of project.members ?? []) {
      const rawPath = paths[member.workspaceId];
      if (typeof rawPath !== 'string' || rawPath.length === 0) continue;
      const canonicalPath = canonicalPaths[member.workspaceId] || rawPath;
      const dedupeKey = normalizeComparablePath(canonicalPath) || normalizeComparablePath(rawPath);
      const role = member.role === ROLE_READONLY ? ROLE_READONLY : ROLE_WRITABLE;
      const isCurrent = isMemberActiveForCwd(rawPath, canonicalPath, cwd, canonicalCwd);
      if (isCurrent) {
        for (const key of pathKeysOf(rawPath, canonicalPath)) activeMemberPathKeys.add(key);
      }

      const rawKey = normalizeComparablePath(rawPath);
      const detectedProfile = profilesByKey[dedupeKey] ?? profilesByKey[rawKey];
      const memberNote = typeof member.note === 'string' ? member.note.trim() : '';
      const resolvedProfile = detectedProfile
        ? {
          kind: detectedProfile.kind || undefined,
          summary: memberNote.length > 0 ? memberNote : (detectedProfile.summary || ''),
          source: memberNote.length > 0 ? 'saved' : (detectedProfile.source || 'auto'),
        }
        : (memberNote.length > 0 ? { kind: undefined, summary: memberNote, source: 'saved' } : undefined);

      const existing = membersByKey.get(dedupeKey);
      if (existing !== undefined) {
        if (role === ROLE_WRITABLE) existing.role = ROLE_WRITABLE;
        if (isCurrent) existing.isCurrent = true;
        if (resolvedProfile !== undefined && (!existing.profile || (resolvedProfile.source === 'saved' && existing.profile.source !== 'saved'))) {
          existing.profile = resolvedProfile;
        }
        continue;
      }

      const record = {
        workspaceId: member.workspaceId,
        name: displayNameFor(member.workspaceId, rawPath, names),
        path: normalizePath(rawPath),
        canonicalPath: normalizePath(canonicalPath),
        role,
        isCurrent,
        memberIndex: globalMemberIndex++,
        ...resolvedProfile === undefined ? {} : { profile: resolvedProfile },
      };
      membersByKey.set(dedupeKey, record);
      memberOrder.push(record);
    }
  }

  if (memberOrder.length === 0) return undefined;

  for (const member of memberOrder) {
    member.sandboxAccess = isMemberWritableInSandbox(member, sandboxMode, additionalWritableRoots);
  }

  const siblingInstructions = dedupeSiblingInstructions(
    input.instructions,
    activeMemberPathKeys,
    cwd,
    canonicalCwd,
  );

  // ---- Render <loom-project-context> --------------------------------------
  const lines = ['<loom-project-context>'];
  if (projectTitles.length === 1) {
    lines.push(`This session belongs to Loom project "${projectTitles[0]}".`);
  } else {
    lines.push(`This session belongs to Loom projects: ${projectTitles.map(t => `"${t}"`).join(', ')}.`);
  }
  const graduationNote = typeof input.graduationNote === 'string' ? input.graduationNote.trim() : '';
  if (projectBriefs.length > 0) {
    lines.push(`Project brief: ${projectBriefs.join(' | ')}`);
  }
  if (graduationNote.length > 0) {
    lines.push(`Graduation note: ${graduationNote}`);
  }
  lines.push('');
  lines.push('Members (current working directory marked with *):');
  for (const member of memberOrder) {
    const marker = member.isCurrent ? '* ' : '';
    const roleTag = member.profile?.kind ? `${member.role} | ${member.profile.kind}` : member.role;
    lines.push(`- ${marker}${member.name} [${roleTag}] (${sandboxAccessNote(member.sandboxAccess)}): ${member.path}`);
    if (member.profile?.summary) {
      lines.push(`    Purpose: ${member.profile.summary}`);
    }
  }
  const hasExtraWritableSiblings = memberOrder.some(m => !m.isCurrent && m.sandboxAccess === 'writable');
  lines.push('');
  lines.push('Write boundary:');
  lines.push(`- ${describeSandboxBoundaryLine(sandboxMode, hasExtraWritableSiblings, input.platform)}`);
  lines.push('');
  lines.push('Artifact placement rules:');
  lines.push('1. Edits to existing files always stay in place inside their owning directory.');
  lines.push('2. Follow the Project brief and each member\'s Purpose when choosing where new files belong.');
  lines.push('3. For new standalone docs, specs, or reports without an explicit destination: use the unambiguous writable `docs` directory if present; otherwise default to the current working directory (*).');
  lines.push('4. If multiple writable directories could equally own a new file, inspect their README.md/AGENTS.md first; if still ambiguous, ask the user before creating the file.');

  if (siblingInstructions.length > 0) {
    lines.push('');
    if (instructionMode === INSTRUCTION_MODE_INLINE) {
      lines.push('Sibling instruction files (scoped to each directory; do not apply across unrelated directories):');
      let remaining = totalBudget;
      const skipped = [];
      for (const item of siblingInstructions) {
        if (typeof item.content !== 'string') {
          skipped.push(item);
          continue;
        }
        const allowed = Math.min(fileBudget, remaining);
        if (allowed <= 0) {
          skipped.push(item);
          continue;
        }
        const { text, truncated, bytes } = truncateUtf8(item.content.trim(), allowed);
        remaining = Math.max(0, remaining - bytes);
        lines.push('');
        lines.push(`### ${item.memberName} (${item.path}) [applies only to ${item.memberPath}]`);
        lines.push(text);
        if (truncated) {
          lines.push(`... [truncated to ${formatBytes(bytes)} of ${formatBytes(item.bytes)}; read ${item.path} for full instructions]`);
        }
      }
      if (skipped.length > 0) {
        lines.push('');
        lines.push('Additional sibling instruction files omitted due to budget (read on demand):');
        for (const item of skipped) {
          lines.push(`- ${item.memberName}: ${item.path} (${formatBytes(item.bytes)})`);
        }
      }
    } else {
      lines.push('Sibling instruction files (not preloaded; read before modifying or closely following conventions of that directory):');
      for (const item of siblingInstructions) {
        lines.push(`- ${item.memberName}: ${item.path} (${formatBytes(item.bytes)})`);
      }
    }
    lines.push('');
    lines.push('Precedence when rules conflict:');
    lines.push('1. Current working directory instructions (loaded natively by DSH) take highest precedence.');
    lines.push('2. Each sibling instruction file applies only to work under its own directory.');
    lines.push('3. For overlapping project-wide rules: writable members > readonly members > declared order.');
  }

  lines.push('</loom-project-context>');

  const text = lines.join('\n');
  const digest = createHash('sha256').update(text, 'utf8').digest('hex');

  return {
    text,
    digest,
    instructionMode,
    projectTitles,
    members: memberOrder,
    siblingInstructions,
  };
}

module.exports = {
  CONTEXT_SOURCE_KIND,
  INLINE_FILE_BUDGET_BYTES,
  INLINE_TOTAL_BUDGET_BYTES,
  buildProjectContext,
  dedupeSiblingInstructions,
  formatBytes,
  isSameOrInsidePath,
  resolveEffectiveInstructionMode,
  truncateUtf8,
};
