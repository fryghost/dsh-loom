const test = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');

const {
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
} = require('../src/core/chat-sandbox.cjs');

test('defaultScratchRoot and makeSandboxDirName follow the expected layout and pattern', () => {
  assert.equal(defaultScratchRoot('/home/u/.dsh'), join('/home/u/.dsh', 'chats', 'scratch'));

  const fixed = new Date(2026, 11, 24, 15, 30, 12);
  assert.equal(makeSandboxDirName(fixed, 'A1B2'), '20261224-153012-a1b2');
  assert.match(makeSandboxDirName(fixed), SANDBOX_DIR_PATTERN);
  assert.match(makeSandboxDirName(fixed, 'x'), SANDBOX_DIR_PATTERN);
  assert.ok(NOISE_DIR_NAMES.has('node_modules'));
  assert.ok(NOISE_DIR_NAMES.has('dist'));
  assert.ok(CACHE_SKIP_DIR_NAMES.has('node_modules'));
  assert.ok(CACHE_SKIP_DIR_NAMES.has('.venv'));
  assert.ok(CACHE_SKIP_DIR_NAMES.has('__pycache__'));
  assert.equal(CACHE_SKIP_DIR_NAMES.has('dist'), false);
});

test('isManagedSandboxPath enforces all four safety conditions strictly', () => {
  const rootPath = 'D:/dsh-chats';
  const valid = 'D:/dsh-chats/20261224-153012-a1b2';
  const registeredPaths = [valid, rootPath, 'D:/dsh-chats/not-a-sandbox', 'D:/dsh-chats/sub/20261224-153012-b2c3', 'D:/work/proj'];

  assert.equal(isManagedSandboxPath({ targetPath: valid, rootPath, registeredPaths, workspacePaths: ['D:/work/proj'] }), true);
  // Case & separator normalization on Windows-style paths.
  assert.equal(isManagedSandboxPath({
    targetPath: 'd:\\dsh-chats\\20261224-153012-a1b2\\',
    rootPath: 'D:\\dsh-chats\\',
    registeredPaths,
    workspacePaths: ['D:/work/proj'],
  }), true);

  // Condition 1: must be registered.
  assert.equal(isManagedSandboxPath({
    targetPath: 'D:/dsh-chats/20261224-153012-cccc',
    rootPath,
    registeredPaths,
  }), false);

  // Condition 2: never rootPath itself, no nested grandchild, no traversal.
  assert.equal(isManagedSandboxPath({ targetPath: rootPath, rootPath, registeredPaths }), false);
  assert.equal(isManagedSandboxPath({
    targetPath: 'D:/dsh-chats/sub/20261224-153012-b2c3',
    rootPath,
    registeredPaths,
  }), false);
  assert.equal(isManagedSandboxPath({
    targetPath: 'D:/dsh-chats/../dsh-chats/20261224-153012-a1b2',
    rootPath,
    registeredPaths,
  }), false);

  // Condition 3: basename must match SANDBOX_DIR_PATTERN.
  assert.equal(isManagedSandboxPath({
    targetPath: 'D:/dsh-chats/not-a-sandbox',
    rootPath,
    registeredPaths,
  }), false);

  // Condition 4: must not equal, live inside, or contain any workspace path.
  assert.equal(isManagedSandboxPath({
    targetPath: valid,
    rootPath,
    registeredPaths,
    workspacePaths: [valid],
  }), false);
  assert.equal(isManagedSandboxPath({
    targetPath: valid,
    rootPath,
    registeredPaths,
    workspacePaths: ['D:/dsh-chats'],
  }), false);
  assert.equal(isManagedSandboxPath({
    targetPath: valid,
    rootPath,
    registeredPaths,
    workspacePaths: [`${valid}/nested`],
  }), false);
});

test('validateScratchRootCandidate blocks invalid, workspace overlap, same/nested roots, and suggests dsh-chats on non-empty dirs', () => {
  const current = 'C:/Users/me/.dsh/chats/scratch';
  const workspaces = ['D:/Work/Repo'];

  assert.equal(validateScratchRootCandidate({ candidatePath: '', currentRootPath: current }).code, 'invalid-path');
  assert.equal(validateScratchRootCandidate({ candidatePath: 'relative/path', currentRootPath: current }).code, 'invalid-path');
  assert.equal(validateScratchRootCandidate({ candidatePath: 'D:relative', currentRootPath: current }).code, 'invalid-path');
  assert.equal(validateScratchRootCandidate({ candidatePath: 'D:/x/../y', currentRootPath: current }).code, 'invalid-path');

  // Workspace overlap (equal, inside, contains) is always hard-blocked without suggestedSubfolder.
  for (const candidatePath of ['D:/Work/Repo', 'D:/Work/Repo/sub', 'D:/Work']) {
    const res = validateScratchRootCandidate({ candidatePath, currentRootPath: current, workspacePaths: workspaces, exists: true, isEmpty: false });
    assert.deepEqual(res, { ok: false, code: 'overlaps-workspace' });
  }

  assert.equal(validateScratchRootCandidate({ candidatePath: current, currentRootPath: current }).code, 'same-root');
  assert.equal(validateScratchRootCandidate({ candidatePath: `${current}/sub`, currentRootPath: current }).code, 'nested-root');
  assert.equal(validateScratchRootCandidate({ candidatePath: 'C:/Users/me/.dsh/chats', currentRootPath: current }).code, 'nested-root');

  const nonEmpty = validateScratchRootCandidate({
    candidatePath: 'D:/Personal',
    currentRootPath: current,
    workspacePaths: workspaces,
    exists: true,
    isEmpty: false,
  });
  assert.equal(nonEmpty.ok, false);
  assert.equal(nonEmpty.code, 'not-empty');
  assert.equal(nonEmpty.suggestedSubfolder, join('D:/Personal', 'dsh-chats'));

  assert.deepEqual(validateScratchRootCandidate({
    candidatePath: 'D:/dsh-chats',
    currentRootPath: current,
    workspacePaths: workspaces,
    exists: true,
    isEmpty: true,
  }), { ok: true });
  assert.deepEqual(validateScratchRootCandidate({
    candidatePath: 'D:/new-empty',
    currentRootPath: current,
    workspacePaths: workspaces,
    exists: false,
    isEmpty: true,
  }), { ok: true });

  // POSIX absolute paths behave identically on every OS runner.
  const posixCurrent = '/home/me/.dsh/chats/scratch';
  const posixWorkspaces = ['/work/repo'];
  assert.deepEqual(validateScratchRootCandidate({
    candidatePath: '/work/repo/sub',
    currentRootPath: posixCurrent,
    workspacePaths: posixWorkspaces,
    exists: true,
    isEmpty: false,
  }), { ok: false, code: 'overlaps-workspace' });
  assert.equal(validateScratchRootCandidate({
    candidatePath: '/home/me/.dsh/chats/scratch/sub',
    currentRootPath: posixCurrent,
  }).code, 'nested-root');
  assert.deepEqual(validateScratchRootCandidate({
    candidatePath: '/data/dsh-chats',
    currentRootPath: posixCurrent,
    workspacePaths: posixWorkspaces,
    exists: true,
    isEmpty: true,
  }), { ok: true });
});

test('normalizeRelativeSubdir allows clean relative paths and rejects absolute/traversal inputs', () => {
  assert.deepEqual(normalizeRelativeSubdir(''), { ok: true, subdir: '' });
  assert.deepEqual(normalizeRelativeSubdir(undefined), { ok: true, subdir: '' });
  assert.deepEqual(normalizeRelativeSubdir('scripts/'), { ok: true, subdir: 'scripts' });
  assert.deepEqual(normalizeRelativeSubdir('docs\\drafts\\.\\v1'), { ok: true, subdir: 'docs/drafts/v1' });

  assert.equal(normalizeRelativeSubdir('/abs/path').ok, false);
  assert.equal(normalizeRelativeSubdir('\\abs\\path').ok, false);
  assert.equal(normalizeRelativeSubdir('D:/abs').ok, false);
  assert.equal(normalizeRelativeSubdir('../escape').ok, false);
  assert.equal(normalizeRelativeSubdir('docs/../../escape').ok, false);
});

test('resolveConflictFileName appends -from-chat and increments without collisions', () => {
  assert.equal(resolveConflictFileName('scripts/run.py', new Set()), 'scripts/run.py');
  assert.equal(
    resolveConflictFileName('scripts/run.py', new Set(['scripts/run.py'])),
    'scripts/run-from-chat.py',
  );
  assert.equal(
    resolveConflictFileName('scripts/run.py', new Set(['scripts/run.py', 'scripts/run-from-chat.py'])),
    'scripts/run-from-chat-2.py',
  );
  assert.equal(
    resolveConflictFileName('.env', new Set(['.env'])),
    '.env-from-chat',
  );
  assert.equal(
    resolveConflictFileName('README', new Set(['readme'])),
    'README-from-chat',
  );
});

test('isSystemDrivePath and formatGraduationNote match expected platform and wording contracts', () => {
  assert.equal(isSystemDrivePath('C:\\Users\\me\\.dsh', 'win32', { SystemDrive: 'C:' }), true);
  assert.equal(isSystemDrivePath('c:/foo', 'win32', { SystemDrive: 'C:' }), true);
  assert.equal(isSystemDrivePath('D:\\dsh-chats', 'win32', { SystemDrive: 'C:' }), false);
  assert.equal(isSystemDrivePath('D:\\dsh-chats', 'win32', { SystemDrive: 'D:' }), true);
  assert.equal(isSystemDrivePath('C:\\Users\\me', 'linux', { SystemDrive: 'C:' }), false);

  assert.equal(
    formatGraduationNote({ fromPath: 'D:/chats/s1', migratedFiles: ['D:/proj/a.py', 'D:/proj/b.md'] }),
    'Graduated from chat sandbox D:/chats/s1; migrated files are now located at: D:/proj/a.py, D:/proj/b.md — edit files at their new project paths.',
  );
  assert.match(formatGraduationNote({ fromPath: 'D:/chats/s1', migratedFiles: [] }), /Graduated from chat sandbox D:\/chats\/s1/);
});
