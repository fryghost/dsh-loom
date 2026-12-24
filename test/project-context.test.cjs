const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, mkdir, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const {
  CONTEXT_SOURCE_KIND,
  buildProjectContext,
  formatBytes,
  truncateUtf8,
} = require('../src/core/project-context.cjs');
const {
  INSTRUCTION_MODE_INDEX,
  INSTRUCTION_MODE_INLINE,
  normalizeManifest,
  projectInstructionMode,
} = require('../src/core/manifest.cjs');

let contextInjector;
async function loadInjector() {
  if (contextInjector === undefined) {
    contextInjector = await import('../src/host/context-injector.js');
  }
  return contextInjector;
}

test('manifest preserves optional instructionMode while keeping legacy manifests unchanged', () => {
  const legacy = normalizeManifest({
    schemaVersion: 2,
    projects: [{ id: 'p1', title: 'Legacy', members: ['ws-a'] }],
  });
  assert.equal('instructionMode' in legacy.projects[0], false);
  assert.equal(projectInstructionMode(legacy.projects[0]), INSTRUCTION_MODE_INDEX);

  const inline = normalizeManifest({
    schemaVersion: 2,
    projects: [{ id: 'p2', title: 'Inline', members: ['ws-a'], instructionMode: 'inline' }],
  });
  assert.equal(inline.projects[0].instructionMode, INSTRUCTION_MODE_INLINE);
  assert.equal(projectInstructionMode(inline.projects[0]), INSTRUCTION_MODE_INLINE);

  const bogus = normalizeManifest({
    schemaVersion: 2,
    projects: [{ id: 'p3', title: 'Bogus', members: ['ws-a'], instructionMode: 'invalid' }],
  });
  assert.equal('instructionMode' in bogus.projects[0], false);
  assert.equal(projectInstructionMode(bogus.projects[0]), INSTRUCTION_MODE_INDEX);
});

test('buildProjectContext returns undefined when no projects match', () => {
  assert.equal(buildProjectContext({ cwd: '/tmp/foo', projects: [] }), undefined);
});

test('Option A (index mode) renders topology, write boundary, and sibling instruction index without body prose', () => {
  const project = {
    id: 'p1',
    title: 'dsh插件',
    members: [
      { workspaceId: 'ws-a', role: 'writable' },
      { workspaceId: 'ws-b', role: 'writable' },
      { workspaceId: 'ws-c', role: 'readonly' },
    ],
  };
  const pathsByWorkspaceId = {
    'ws-a': 'D:/deepseek/dsh-project/dsh-loom',
    'ws-b': 'D:/deepseek/dsh-project/dsh-auto-upgrade',
    'ws-c': 'D:/deepseek/dsh-project/shared-docs',
  };
  const namesByWorkspaceId = {
    'ws-a': 'dsh-loom',
    'ws-b': 'dsh-auto-upgrade',
    'ws-c': 'shared-docs',
  };

  const result = buildProjectContext({
    cwd: 'd:\\deepseek\\dsh-project\\dsh-loom',
    projects: [{ project, pathsByWorkspaceId, namesByWorkspaceId }],
    sandboxMode: 'workspace-write',
    instructions: [
      {
        workspaceId: 'ws-a',
        memberName: 'dsh-loom',
        memberPath: pathsByWorkspaceId['ws-a'],
        role: 'writable',
        memberIndex: 0,
        path: 'D:/deepseek/dsh-project/dsh-loom/AGENTS.md',
        fileName: 'AGENTS.md',
        bytes: 1200,
        contentHash: 'hash-a',
        content: 'ACTIVE CWD SECRET BODY',
      },
      {
        workspaceId: 'ws-b',
        memberName: 'dsh-auto-upgrade',
        memberPath: pathsByWorkspaceId['ws-b'],
        role: 'writable',
        memberIndex: 1,
        path: 'D:/deepseek/dsh-project/dsh-auto-upgrade/AGENTS.md',
        fileName: 'AGENTS.md',
        bytes: 3277,
        contentHash: 'hash-b',
        content: 'SIBLING BODY MUST NOT BE INLINED IN INDEX MODE',
      },
      {
        workspaceId: 'ws-c',
        memberName: 'shared-docs',
        memberPath: pathsByWorkspaceId['ws-c'],
        role: 'readonly',
        memberIndex: 2,
        path: 'D:/deepseek/dsh-project/shared-docs/AGENTS.md',
        fileName: 'AGENTS.md',
        bytes: 1843,
        contentHash: 'hash-c',
      },
    ],
  });

  assert.equal(result.instructionMode, 'index');
  assert.match(result.text, /<loom-project-context>/);
  assert.match(result.text, /This session belongs to Loom project "dsh插件"\./);
  assert.match(result.text, /- \* dsh-loom \[writable\] \(writable in current sandbox\): D:\/deepseek\/dsh-project\/dsh-loom/);
  assert.match(result.text, /- dsh-auto-upgrade \[writable\] \(read-only reference under current sandbox\):/);
  assert.match(result.text, /- shared-docs \[readonly\] \(read-only reference under current sandbox\):/);
  assert.match(result.text, /Sandbox mode: workspace-write\./);
  assert.match(result.text, /Sibling instruction files \(not preloaded;/);
  assert.match(result.text, /- dsh-auto-upgrade: D:\/deepseek\/dsh-project\/dsh-auto-upgrade\/AGENTS\.md \(3\.2 KB\)/);
  assert.match(result.text, /- shared-docs: D:\/deepseek\/dsh-project\/shared-docs\/AGENTS\.md \(1\.8 KB\)/);
  assert.equal(result.text.includes('dsh-loom/AGENTS.md'), false, 'active cwd AGENTS.md must be skipped');
  assert.equal(result.text.includes('ACTIVE CWD SECRET BODY'), false);
  assert.equal(result.text.includes('SIBLING BODY MUST NOT BE INLINED'), false);
  assert.equal(result.siblingInstructions.length, 2);
  assert.equal(result.digest.length, 64);
});

test('skips active cwd via canonical realpath and deduplicates identical AGENTS.md/CLAUDE.md and multi-project overlaps', () => {
  const project1 = {
    id: 'p1',
    title: 'Alpha',
    members: [
      { workspaceId: 'ws-a', role: 'writable' },
      { workspaceId: 'ws-b', role: 'readonly' },
    ],
  };
  const project2 = {
    id: 'p2',
    title: 'Beta',
    members: [
      { workspaceId: 'ws-a', role: 'writable' },
      { workspaceId: 'ws-b', role: 'writable' },
    ],
  };

  const result = buildProjectContext({
    cwd: '/var/folders/tmp/app',
    canonicalCwd: '/private/var/folders/tmp/app',
    projects: [
      {
        project: project1,
        pathsByWorkspaceId: { 'ws-a': '/var/folders/tmp/app', 'ws-b': '/var/folders/tmp/lib' },
        canonicalPathsByWorkspaceId: { 'ws-a': '/private/var/folders/tmp/app', 'ws-b': '/private/var/folders/tmp/lib' },
      },
      {
        project: project2,
        pathsByWorkspaceId: { 'ws-a': '/private/var/folders/tmp/app', 'ws-b': '/private/var/folders/tmp/lib' },
        canonicalPathsByWorkspaceId: { 'ws-a': '/private/var/folders/tmp/app', 'ws-b': '/private/var/folders/tmp/lib' },
      },
    ],
    sandboxMode: 'danger-full-access',
    instructions: [
      {
        workspaceId: 'ws-a',
        memberPath: '/var/folders/tmp/app',
        memberCanonicalPath: '/private/var/folders/tmp/app',
        role: 'writable',
        memberIndex: 0,
        path: '/var/folders/tmp/app/AGENTS.md',
        fileName: 'AGENTS.md',
        bytes: 100,
        contentHash: 'same-a',
      },
      {
        workspaceId: 'ws-b',
        memberPath: '/var/folders/tmp/lib',
        memberCanonicalPath: '/private/var/folders/tmp/lib',
        role: 'writable',
        memberIndex: 1,
        path: '/var/folders/tmp/lib/CLAUDE.md',
        fileName: 'CLAUDE.md',
        bytes: 200,
        contentHash: 'mirrored-hash',
      },
      {
        workspaceId: 'ws-b',
        memberPath: '/var/folders/tmp/lib',
        memberCanonicalPath: '/private/var/folders/tmp/lib',
        role: 'writable',
        memberIndex: 1,
        path: '/var/folders/tmp/lib/AGENTS.md',
        fileName: 'AGENTS.md',
        bytes: 200,
        contentHash: 'mirrored-hash',
      },
      {
        workspaceId: 'ws-b',
        memberPath: '/var/folders/tmp/lib',
        memberCanonicalPath: '/private/var/folders/tmp/lib',
        role: 'writable',
        memberIndex: 1,
        path: '/var/folders/tmp/lib/AGENTS.md',
        fileName: 'AGENTS.md',
        bytes: 200,
        contentHash: 'mirrored-hash',
      },
    ],
  });

  assert.equal(result.members.length, 2, 'shared members across projects must be deduplicated');
  assert.equal(result.members[1].role, 'writable', 'higher-precedence writable role wins across projects');
  assert.equal(result.siblingInstructions.length, 1, 'mirrored AGENTS.md and CLAUDE.md must dedupe to one');
  assert.equal(result.siblingInstructions[0].fileName, 'AGENTS.md', 'AGENTS.md wins over CLAUDE.md when identical');
  assert.match(result.text, /This session belongs to Loom projects: "Alpha", "Beta"\./);
  assert.match(result.text, /Sandbox mode: danger-full-access\./);
});

test('Option B (inline mode) includes scoped headers and enforces per-file and total byte budgets', () => {
  const project = {
    id: 'p1',
    title: 'Tight',
    instructionMode: 'inline',
    members: [
      { workspaceId: 'ws-a', role: 'writable' },
      { workspaceId: 'ws-b', role: 'writable' },
      { workspaceId: 'ws-c', role: 'readonly' },
    ],
  };
  const paths = { 'ws-a': '/work/a', 'ws-b': '/work/b', 'ws-c': '/work/c' };

  const bigB = 'B'.repeat(200);
  const bigC = 'C'.repeat(200);

  const result = buildProjectContext({
    cwd: '/work/a',
    projects: [{ project, pathsByWorkspaceId: paths }],
    sandboxMode: 'read-only',
    inlineFileBudgetBytes: 100,
    inlineTotalBudgetBytes: 120,
    instructions: [
      {
        workspaceId: 'ws-b',
        memberName: 'b',
        memberPath: '/work/b',
        role: 'writable',
        memberIndex: 1,
        path: '/work/b/AGENTS.md',
        fileName: 'AGENTS.md',
        bytes: 200,
        contentHash: 'h-b',
        content: bigB,
      },
      {
        workspaceId: 'ws-c',
        memberName: 'c',
        memberPath: '/work/c',
        role: 'readonly',
        memberIndex: 2,
        path: '/work/c/AGENTS.md',
        fileName: 'AGENTS.md',
        bytes: 200,
        contentHash: 'h-c',
        content: bigC,
      },
    ],
  });

  assert.equal(result.instructionMode, 'inline');
  assert.match(result.text, /### b \(\/work\/b\/AGENTS\.md\) \[applies only to \/work\/b\]/);
  assert.match(result.text, /\[truncated to 100 B of 200 B; read \/work\/b\/AGENTS\.md for full instructions\]/);
  assert.match(result.text, /### c \(\/work\/c\/AGENTS\.md\) \[applies only to \/work\/c\]/);
  assert.match(result.text, /\[truncated to 20 B of 200 B; read \/work\/c\/AGENTS\.md for full instructions\]/);
});

test('formatBytes and truncateUtf8 handle multi-byte UTF-8 characters safely', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  const sample = '你好世界'; // 12 UTF-8 bytes (3 bytes each)
  const cut = truncateUtf8(sample, 7);
  assert.equal(cut.text, '你好');
  assert.equal(cut.truncated, true);
  assert.equal(cut.bytes, 6);
});

test('agent/pre-step middleware skips non-project sessions, injects once per digest, and re-injects on change', async () => {
  const { createProjectContextMiddleware } = await loadInjector();
  const root = await mkdtemp(join(tmpdir(), 'loom-ctx-'));
  try {
    const alpha = join(root, 'alpha');
    const beta = join(root, 'beta');
    await mkdir(alpha, { recursive: true });
    await mkdir(beta, { recursive: true });
    await writeFile(join(alpha, 'AGENTS.md'), 'Alpha native rules\n', 'utf8');
    await writeFile(join(beta, 'AGENTS.md'), 'Beta sibling rules v1\n', 'utf8');

    const project = {
      id: 'p1',
      title: 'Workspace',
      members: [
        { workspaceId: 'ws-a', role: 'writable' },
        { workspaceId: 'ws-b', role: 'readonly' },
      ],
    };

    const middleware = createProjectContextMiddleware({
      getProjectsForPath: async (cwd) => {
        if (cwd === alpha) {
          return {
            projects: [{
              project,
              pathsByWorkspaceId: { 'ws-a': alpha, 'ws-b': beta },
              namesByWorkspaceId: { 'ws-a': 'alpha', 'ws-b': 'beta' },
            }],
          };
        }
        return { projects: [] };
      },
      getSandboxInfo: async () => ({ sandboxMode: 'workspace-write', additionalWritableRoots: [] }),
    });

    const userMsg = { id: 'u1', role: 'user', content: [{ type: 'text', text: 'hello' }] };

    // 1. Non-project single-folder session -> untouched
    const outsideDecision = await middleware(
      {
        agent: { session: { header: { cwd: join(root, 'other') }, surface: { nodes: [] }, eventAt: () => undefined } },
        messages: [userMsg],
        step: 1,
        signal: new AbortController().signal,
      },
      async () => ({ kind: 'proceed', messages: [userMsg] }),
    );
    assert.equal(outsideDecision.messages.length, 1);

    // 2. Project session step 1 -> injects right after userMsg
    const events = new Map();
    const session = {
      header: { cwd: alpha },
      surface: { nodes: [] },
      eventAt: seq => events.get(seq),
    };
    const step1 = await middleware(
      {
        agent: { session },
        messages: [userMsg],
        step: 1,
        signal: new AbortController().signal,
      },
      async () => ({ kind: 'proceed', messages: [userMsg] }),
    );
    assert.equal(step1.messages.length, 2);
    const injected = step1.messages[1];
    assert.equal(injected.role, 'user');
    assert.equal(injected.source.kind, CONTEXT_SOURCE_KIND);
    assert.match(injected.content[0].text, /This session belongs to Loom project "Workspace"\./);
    assert.match(injected.content[0].text, /beta.*AGENTS\.md/);
    assert.equal(injected.content[0].text.includes('Beta sibling rules v1'), false, 'index mode omits prose');

    // Record injected message into session history as DSH would.
    events.set(1, { type: 'user/message', data: injected });
    session.surface.nodes.push(1);

    // 3. Step 2 with unchanged digest -> idempotent skip
    const userMsg2 = { id: 'u2', role: 'user', content: [{ type: 'text', text: 'follow up' }] };
    const step2 = await middleware(
      {
        agent: { session },
        messages: [userMsg2],
        step: 2,
        signal: new AbortController().signal,
      },
      async () => ({ kind: 'proceed', messages: [userMsg2] }),
    );
    assert.equal(step2.messages.length, 1, 'identical digest must not re-inject');

    // 4. Sibling AGENTS.md size changes -> digest changes -> re-injects updated snapshot
    await writeFile(join(beta, 'AGENTS.md'), 'Beta sibling rules v2 with much longer content '.repeat(40), 'utf8');
    const step3 = await middleware(
      {
        agent: { session },
        messages: [userMsg2],
        step: 3,
        signal: new AbortController().signal,
      },
      async () => ({ kind: 'proceed', messages: [userMsg2] }),
    );
    assert.equal(step3.messages.length, 2, 'changed sibling file must trigger fresh context snapshot');
    assert.notEqual(step3.messages[1].source.digest, injected.source.digest);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('agent/pre-step registers writable sibling roots via sandboxPolicy.registerWritableRoot, re-grants on resume, and revokes on role change', async () => {
  const { createProjectContextMiddleware } = await loadInjector();
  const root = await mkdtemp(join(tmpdir(), 'loom-grant-'));
  try {
    const alpha = join(root, 'alpha');
    const beta = join(root, 'beta');
    const gamma = join(root, 'gamma');
    await Promise.all([mkdir(alpha), mkdir(beta), mkdir(gamma)]);

    let betaRole = 'writable';
    const granted = [];
    const revoked = [];

    const middleware = createProjectContextMiddleware({
      platform: 'win32',
      getProjectsForPath: async () => ({
        projects: [{
          project: {
            id: 'p1',
            title: 'MultiWrite',
            members: [
              { workspaceId: 'ws-a', role: 'writable' },
              { workspaceId: 'ws-b', role: betaRole },
              { workspaceId: 'ws-c', role: 'readonly' },
            ],
          },
          pathsByWorkspaceId: { 'ws-a': alpha, 'ws-b': beta, 'ws-c': gamma },
          namesByWorkspaceId: { 'ws-a': 'alpha', 'ws-b': 'beta', 'ws-c': 'gamma' },
        }],
      }),
      getSandboxInfo: async () => ({ sandboxMode: 'workspace-write', additionalWritableRoots: [] }),
      registerWritableRoot: (session, dir) => {
        granted.push({ session, dir });
        return () => revoked.push({ session, dir });
      },
    });

    const userMsg = { id: 'u1', role: 'user', content: [{ type: 'text', text: 'edit beta' }] };
    const events = new Map();
    const session1 = { header: { cwd: alpha }, surface: { nodes: [] }, eventAt: seq => events.get(seq) };

    // Step 1: grants beta (writable sibling), does NOT grant alpha (active cwd) or gamma (readonly)
    const step1 = await middleware(
      { agent: { session: session1 }, messages: [userMsg], step: 1, signal: new AbortController().signal },
      async () => ({ kind: 'proceed', messages: [userMsg] }),
    );
    assert.deepEqual(granted.map(g => g.dir), [beta]);
    const injected = step1.messages[1];
    assert.match(injected.content[0].text, /- beta \[writable \| [^\]]+\] \(writable in current sandbox\):/);
    assert.match(injected.content[0].text, /- gamma \[readonly \| [^\]]+\] \(read-only reference under current sandbox\):/);
    assert.match(injected.content[0].text, /On Windows, extra sibling writable grants apply to file tools only/);

    // Record injected message in session log.
    events.set(1, { type: 'user/message', data: injected });
    session1.surface.nodes.push(1);

    // Step 2 on same live session: idempotent (no duplicate registerWritableRoot, no duplicate message)
    const step2 = await middleware(
      { agent: { session: session1 }, messages: [userMsg], step: 2, signal: new AbortController().signal },
      async () => ({ kind: 'proceed', messages: [userMsg] }),
    );
    assert.equal(step2.messages.length, 1);
    assert.equal(granted.length, 1, 'same live session must not double-register');

    // Resumed session (new Session object with existing surface log): MUST re-register grant even when digest skips message!
    const resumedSession = { header: { cwd: alpha }, surface: { nodes: [1] }, eventAt: seq => events.get(seq) };
    const resumed = await middleware(
      { agent: { session: resumedSession }, messages: [userMsg], step: 2, signal: new AbortController().signal },
      async () => ({ kind: 'proceed', messages: [userMsg] }),
    );
    assert.equal(resumed.messages.length, 1, 'resumed session keeps existing context without duplicating');
    assert.equal(granted.length, 2, 'resumed session must re-register runtime-only writable grant');
    assert.equal(granted[1].session, resumedSession);

    // Role change on live session1: beta switched to readonly -> disposer called and updated context injected!
    betaRole = 'readonly';
    const step3 = await middleware(
      { agent: { session: session1 }, messages: [userMsg], step: 3, signal: new AbortController().signal },
      async () => ({ kind: 'proceed', messages: [userMsg] }),
    );
    assert.deepEqual(revoked.map(r => r.dir), [beta], 'switching member to readonly must revoke grant');
    assert.equal(step3.messages.length, 2, 'write boundary change must re-inject updated snapshot');
    assert.match(step3.messages[1].content[0].text, /- beta \[readonly \| [^\]]+\] \(read-only reference under current sandbox\):/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('buildProjectContext renders project brief, member kind/purpose profiles, and artifact placement rules', () => {
  const project = {
    id: 'p-brief',
    title: 'dsh插件',
    note: 'Standalone docs go to shared-docs; keep code inside its repo.',
    members: [
      { workspaceId: 'ws-a', role: 'writable', note: 'Main plugin source code' },
      { workspaceId: 'ws-b', role: 'writable' },
    ],
  };
  const built = buildProjectContext({
    cwd: '/work/dsh-loom',
    projects: [{
      project,
      pathsByWorkspaceId: { 'ws-a': '/work/dsh-loom', 'ws-b': '/work/shared-docs' },
      namesByWorkspaceId: { 'ws-a': 'dsh-loom', 'ws-b': 'shared-docs' },
    }],
    sandboxMode: 'workspace-write',
    profilesByKey: {
      '/work/dsh-loom': { kind: 'code/node', summary: 'auto ignored', source: 'auto' },
      '/work/shared-docs': { kind: 'docs', summary: 'Design specs and reviews', source: 'auto' },
    },
  });

  assert.match(built.text, /Project brief: Standalone docs go to shared-docs; keep code inside its repo\./);
  assert.match(built.text, /- \* dsh-loom \[writable \| code\/node\]/);
  assert.match(built.text, /Purpose: Main plugin source code/);
  assert.match(built.text, /- shared-docs \[writable \| docs\]/);
  assert.match(built.text, /Purpose: Design specs and reviews/);
  assert.match(built.text, /Artifact placement rules:/);
  assert.match(built.text, /1\. Edits to existing files always stay in place inside their owning directory\./);

  const updated = buildProjectContext({
    cwd: '/work/dsh-loom',
    projects: [{
      project: { ...project, note: 'Updated brief for placement.' },
      pathsByWorkspaceId: { 'ws-a': '/work/dsh-loom', 'ws-b': '/work/shared-docs' },
      namesByWorkspaceId: { 'ws-a': 'dsh-loom', 'ws-b': 'shared-docs' },
    }],
    sandboxMode: 'workspace-write',
  });
  assert.notEqual(updated.digest, built.digest, 'changing project.note must refresh digest');
});

test('graduationNote renders inside <loom-project-context> and deduplicates idempotently via digest', async () => {
  const { createProjectContextMiddleware } = await loadInjector();
  const root = await mkdtemp(join(tmpdir(), 'loom-grad-note-'));
  try {
    const projectDir = join(root, 'proj');
    await mkdir(projectDir, { recursive: true });
    const note = 'Graduated from chat sandbox D:/chats/s1; migrated files are now located at: D:/proj/a.py — edit files at their new project paths.';

    const built = buildProjectContext({
      cwd: projectDir,
      projects: [{
        project: { id: 'p1', title: 'P', members: [{ workspaceId: 'ws-a', role: 'writable' }] },
        pathsByWorkspaceId: { 'ws-a': projectDir },
        namesByWorkspaceId: { 'ws-a': 'proj' },
      }],
      sandboxMode: 'danger-full-access',
      graduationNote: note,
    });
    assert.match(built.text, new RegExp(`Graduation note: ${note.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));

    const events = new Map();
    const session = {
      id: 'grad-session',
      header: { cwd: projectDir },
      surface: { nodes: [] },
      eventAt: seq => events.get(seq),
    };
    const middleware = createProjectContextMiddleware({
      getProjectsForPath: async () => ({
        projects: [{
          project: { id: 'p1', title: 'P', members: [{ workspaceId: 'ws-a', role: 'writable' }] },
          pathsByWorkspaceId: { 'ws-a': projectDir },
          namesByWorkspaceId: { 'ws-a': 'proj' },
        }],
      }),
      getSandboxInfo: async () => ({ sandboxMode: 'danger-full-access', additionalWritableRoots: [] }),
      getGraduationNote: async id => (id === 'grad-session' ? note : undefined),
    });

    const userMsg = { id: 'u1', role: 'user', content: [{ type: 'text', text: 'edit a.py' }] };
    const step1 = await middleware(
      { agent: { session }, messages: [userMsg], step: 1, signal: new AbortController().signal },
      async () => ({ kind: 'proceed', messages: [userMsg] }),
    );
    assert.equal(step1.messages.length, 2);
    assert.match(step1.messages[1].content[0].text, /Graduation note: Graduated from chat sandbox/);

    events.set(1, { type: 'user/message', data: step1.messages[1] });
    session.surface.nodes.push(1);

    const step2 = await middleware(
      { agent: { session }, messages: [userMsg], step: 2, signal: new AbortController().signal },
      async () => ({ kind: 'proceed', messages: [userMsg] }),
    );
    assert.equal(step2.messages.length, 1, 'identical graduationNote digest must deduplicate on subsequent turns');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
