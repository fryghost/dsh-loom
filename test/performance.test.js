import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadManifest, loadManifestCached, saveManifest, manifestPath } from '../src/host/manifest-store.js';
import {
  defaultBindingsPath,
  getSessionBinding,
  loadBindings,
  loadBindingsCached,
  setBinding,
} from '../src/host/session-bindings-store.js';
import {
  defaultSandboxesPath,
  getGraduationNote,
  isManagedPathInStore,
  loadSandboxes,
  loadSandboxesCached,
  removeSandboxesBatch,
  setGraduationNote,
  upsertSandbox,
} from '../src/host/chat-sandbox-store.js';
import { listChatSandboxesOp, scanDirectoryStats } from '../src/host/chat-sandbox-ops.js';
import { clearFolderProfileCache, scanFolderProfile } from '../src/host/folder-scanner.js';
import { createSkillProvider } from '../src/host/skill-provider.js';
import { createProjectContextMiddleware } from '../src/host/context-injector.js';
import { createSessionSearchCache, searchSessionPage } from '../src/host/session-search.js';
import { createRpcHandler } from '../src/index.js';
import sectionsCore from '../src/core/sections.cjs';

const {
  countProjectTabEntries,
  countVisibleSessions,
  deriveRecentSessions,
  deriveSections,
  partitionProjectTabEntries,
} = sectionsCore;

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

test('listChatSandboxesOp({ includeStats: false }) skips disk crawling while keeping metadata', async () => {
  const root = makeTempDir('loom-perf-sb-');
  try {
    const scratchRoot = join(root, 'chats', 'scratch');
    mkdirSync(scratchRoot, { recursive: true });
    const sbPath = defaultSandboxesPath(root);
    for (let i = 0; i < 15; i += 1) {
      const dir = join(scratchRoot, `20261225-0100${String(i).padStart(2, '0')}-aa${String(i).padStart(2, '0')}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'file.txt'), 'hello world\n');
      if (i === 0) {
        const nm = join(dir, 'node_modules');
        for (let p = 0; p < 50; p += 1) {
          const pd = join(nm, `pkg-${p}`);
          mkdirSync(pd, { recursive: true });
          for (let k = 0; k < 20; k += 1) {
            writeFileSync(join(pd, `f-${k}.js`), 'export const x = 1;\n');
          }
        }
      }
      await upsertSandbox(sbPath, `sess-${i}`, {
        path: dir,
        rootPath: scratchRoot,
        workspaceId: `ws-sb-${i}`,
        createdAt: 1000 + i,
        status: 'active',
      });
    }

    const t0 = performance.now();
    const fast = await listChatSandboxesOp({ ctx: { get: () => undefined }, dshHome: root }, { includeStats: false });
    const fastMs = performance.now() - t0;

    assert.equal(fast.ok, true);
    assert.equal(fast.value.totalCount, 15);
    assert.equal(fast.value.totalBytes, 0);
    assert.equal(fast.value.workspaceIds.length, 15);
    assert.equal(fast.value.sandboxes.length, 15);
    assert.equal(fast.value.sandboxes[0].statsLoaded, false);
    assert.equal(fast.value.sandboxes[0].fileCount, 0);
    assert.equal(fast.value.sandboxes[0].bytes, 0);
    assert.equal(fast.value.chatMode, 'scratch');
    assert.ok(fastMs < 100, `expected includeStats: false to finish promptly, got ${fastMs.toFixed(1)}ms`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('scanDirectoryStats enforces maxCacheFiles cap on oversized node_modules trees', async () => {
  const dir = makeTempDir('loom-perf-cachecap-');
  try {
    const nm = join(dir, 'node_modules');
    for (let p = 0; p < 10; p += 1) {
      const pd = join(nm, `pkg-${p}`);
      mkdirSync(pd, { recursive: true });
      for (let k = 0; k < 15; k += 1) {
        writeFileSync(join(pd, `f-${k}.js`), 'x'.repeat(32));
      }
    }
    writeFileSync(join(dir, 'keep.txt'), 'ok');

    const stats = await scanDirectoryStats(dir, { maxCacheFiles: 25 });
    assert.equal(stats.truncated, true);
    assert.equal(stats.fileCount, 1);
    assert.ok(stats.cacheBytes <= 25 * 32 + 128, `expected bounded cache scan, got ${stats.cacheBytes} bytes`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('host store caches hit on repeated reads, invalidate on external edit, and batch-remove sandboxes', async () => {
  const root = makeTempDir('loom-perf-stores-');
  try {
    // 1. manifest-store
    await saveManifest(root, { schemaVersion: 2, projects: [{ id: 'p1', title: 'Alpha', members: [] }] });
    const m1 = await loadManifestCached(root);
    const m2 = await loadManifestCached(root);
    assert.strictEqual(m1, m2, 'repeated loadManifestCached returns the cached object');
    const mCopy = await loadManifest(root);
    assert.notStrictEqual(mCopy, m1, 'loadManifest returns a shallow copy');

    writeFileSync(
      manifestPath(root),
      JSON.stringify({ schemaVersion: 2, projects: [{ id: 'p1', title: 'Alpha Updated Externally', members: [] }] }),
      'utf8',
    );
    const m3 = await loadManifestCached(root);
    assert.equal(m3.manifest.projects[0].title, 'Alpha Updated Externally');

    // 2. session-bindings-store
    const bPath = defaultBindingsPath(root);
    await setBinding(bPath, 's1', 'p1');
    const b1 = await loadBindingsCached(bPath);
    const b2 = await loadBindingsCached(bPath);
    assert.strictEqual(b1, b2, 'repeated loadBindingsCached hits cache');
    assert.equal((await getSessionBinding(bPath, 's1'))?.projectId, 'p1');
    assert.equal(await getSessionBinding(bPath, 'toString'), undefined);

    writeFileSync(bPath, JSON.stringify({ schemaVersion: 1, bindings: { s2: { projectId: null, boundAt: 9 } } }), 'utf8');
    assert.equal((await getSessionBinding(bPath, 's2'))?.projectId, null);
    assert.equal(await getSessionBinding(bPath, 's1'), undefined);
    const bCopy = await loadBindings(bPath);
    bCopy.bindings.s2 = { projectId: 'mutated', boundAt: 1 };
    assert.equal((await getSessionBinding(bPath, 's2'))?.projectId, null, 'mutating loadBindings copy never poisons cache');

    // 3. chat-sandbox-store
    const sbPath = defaultSandboxesPath(root);
    const dirA = join(root, 'chats', 'scratch', '20261225-010000-aaaa');
    const dirB = join(root, 'chats', 'scratch', '20261225-010001-bbbb');
    const dirC = join(root, 'chats', 'scratch', '20261225-010002-cccc');
    await upsertSandbox(sbPath, 'a', { path: dirA, rootPath: join(root, 'chats', 'scratch'), status: 'active' });
    await upsertSandbox(sbPath, 'b', { path: dirB, rootPath: join(root, 'chats', 'scratch'), status: 'active' });
    await upsertSandbox(sbPath, 'c', { path: dirC, rootPath: join(root, 'chats', 'scratch'), status: 'active' });
    await setGraduationNote(sbPath, 'c', 'Moved to project C');

    const s1 = await loadSandboxesCached(sbPath);
    const s2 = await loadSandboxesCached(sbPath);
    assert.strictEqual(s1.result, s2.result, 'repeated loadSandboxesCached hits cache');
    assert.equal(await isManagedPathInStore(sbPath, join(dirA, 'nested')), true);
    assert.equal(await isManagedPathInStore(sbPath, join(root, 'other')), false);
    assert.equal(await getGraduationNote(sbPath, 'c'), 'Moved to project C');

    const removed = await removeSandboxesBatch(sbPath, ['a', 'b', 'missing', 'a']);
    assert.equal(removed.removedCount, 2);
    assert.deepEqual(removed.removedKeys.sort(), ['a', 'b']);
    const afterBatch = await loadSandboxes(sbPath);
    assert.deepEqual(Object.keys(afterBatch.sandboxes), ['c']);
    assert.equal(await isManagedPathInStore(sbPath, dirA), false);
    assert.equal(await isManagedPathInStore(sbPath, dirC), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('folder scanner, skill provider, and context injector invalidate caches when disk files change', async () => {
  const root = makeTempDir('loom-perf-rt-');
  try {
    clearFolderProfileCache();
    const folderA = join(root, 'alpha');
    const folderB = join(root, 'beta');
    mkdirSync(join(folderA, '.dsh', 'skills', 'demo'), { recursive: true });
    mkdirSync(folderB, { recursive: true });
    const pkgPath = join(folderA, 'package.json');
    const skillPath = join(folderA, '.dsh', 'skills', 'demo', 'SKILL.md');
    const agentsPath = join(folderA, 'AGENTS.md');

    writeFileSync(pkgPath, JSON.stringify({ name: 'alpha', description: 'First description' }), 'utf8');
    writeFileSync(skillPath, '---\nname: demo\ndescription: First skill desc\n---\nBody.\n', 'utf8');
    writeFileSync(agentsPath, '# First rules\n', 'utf8');

    const p1 = await scanFolderProfile(folderA);
    const p2 = await scanFolderProfile(folderA);
    assert.equal(p1.summary, 'First description');
    assert.equal(p2.summary, 'First description');
    const pNoted = await scanFolderProfile(folderA, { note: 'Custom saved note' });
    assert.equal(pNoted.summary, 'Custom saved note');
    assert.equal(pNoted.source, 'saved');
    // Modify package.json with different size so mtimeNs:size changes even within same tick
    writeFileSync(pkgPath, JSON.stringify({ name: 'alpha', description: 'Updated package description text' }), 'utf8');
    const p3 = await scanFolderProfile(folderA);
    assert.equal(p3.summary, 'Updated package description text');

    const project = {
      id: 'p1',
      title: 'PerfProj',
      members: [
        { workspaceId: 'ws-a', role: 'writable' },
        { workspaceId: 'ws-b', role: 'writable' },
      ],
    };
    const getProjectsForPath = async () => ({
      projects: [{
        project,
        pathsByWorkspaceId: { 'ws-a': folderA, 'ws-b': folderB },
        canonicalPathsByWorkspaceId: { 'ws-a': folderA, 'ws-b': folderB },
        namesByWorkspaceId: { 'ws-a': 'Alpha', 'ws-b': 'Beta' },
      }],
    });

    const provider = createSkillProvider({ getProjectsForPath });
    const sk1 = await provider.list({ cwd: folderB });
    assert.equal(sk1[0].description, 'First skill desc');
    writeFileSync(skillPath, '---\nname: demo\ndescription: Updated skill description v2!\n---\nBody.\n', 'utf8');
    const sk2 = await provider.list({ cwd: folderB });
    assert.equal(sk2[0].description, 'Updated skill description v2!');

    const mw = createProjectContextMiddleware({
      getProjectsForPath,
      resolveCwd: async () => folderB,
      getSandboxInfo: async () => ({ sandboxMode: 'workspace-write', additionalWritableRoots: [] }),
    });
    const baseMsg = [{ id: 'u1', role: 'user', content: [{ type: 'text', text: 'hi' }] }];
    const agent = { session: { id: 's1', surface: { nodes: [] }, eventAt: () => undefined } };
    const d1 = await mw({ agent, messages: baseMsg, step: 1 }, async () => ({ kind: 'proceed', messages: [...baseMsg] }));
    assert.match(d1.messages[1].content[0].text, /AGENTS\.md \(14 B\)/);

    writeFileSync(agentsPath, '# Updated longer rules document!\n', 'utf8');
    const d2 = await mw({ agent, messages: baseMsg, step: 2 }, async () => ({ kind: 'proceed', messages: [...baseMsg] }));
    assert.match(d2.messages[1].content[0].text, /AGENTS\.md \(33 B\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('countVisibleSessions and countProjectTabEntries match full derivations on 2000 sessions', () => {
  const N = 2000;
  const W = 40;
  const P = 15;
  const workspaces = Array.from({ length: W }, (_, i) => ({
    workspaceId: `ws-${i}`,
    path: `D:/work/repo-${i}`,
    title: `repo-${i}`,
    sessionIds: [],
  }));
  const projects = Array.from({ length: P }, (_, i) => ({
    id: `proj-${i}`,
    title: `Project ${i}`,
    members: [
      { workspaceId: `ws-${i * 2}`, role: 'writable' },
      { workspaceId: `ws-${i * 2 + 1}`, role: 'writable' },
    ],
    defaultWorkspaceId: `ws-${i * 2}`,
  }));
  const ids = [];
  const byId = {};
  const projectionsBySession = {};
  const bindings = {};
  const now = Date.now();
  for (let i = 0; i < N; i += 1) {
    const id = `sess-${i}`;
    ids.push(id);
    const wsIdx = i % W;
    const isChat = i % 10 === 0;
    byId[id] = {
      id,
      title: `Conversation ${i}`,
      displayTitle: `Conversation ${i}`,
      cwd: isChat ? `D:/dsh-chats/20261225-000000-aa${i % 99}` : workspaces[wsIdx].path,
      running: i === 0,
      blank: false,
      updatedAt: now - i * 3600_000,
      retainedBy: i === 0 ? { mainView: 1 } : {},
    };
    projectionsBySession[id] = { state: 'ready' };
    if (!isChat) workspaces[wsIdx].sessionIds.push(id);
    if (i % 3 === 0 && !isChat) bindings[id] = { projectId: `proj-${i % P}`, boundAt: now };
  }
  const snapshot = { items: workspaces, archivedSessionIds: [], pinnedSessionIds: ['sess-1', 'sess-2'] };
  const sessionState = { ids, byId, projectionsBySession, phase: 'ready' };
  const pinnedIds = new Set(snapshot.pinnedSessionIds);

  const derived = deriveSections({ projects, snapshot, sessionState, sessionBindings: bindings, panelActive: false });
  const recent = deriveRecentSessions({
    projectRows: derived.projectRows,
    workspaceRows: derived.workspaceRows,
    chatSessions: derived.chatSessions,
    snapshot,
  });
  const projView = partitionProjectTabEntries({
    projectRows: derived.projectRows,
    workspaceRows: derived.workspaceRows,
    pinnedIds,
    currentSessionId: derived.current,
    query: '',
    now,
  });

  assert.equal(countVisibleSessions(derived), recent.length);
  assert.equal(countProjectTabEntries({
    projectRows: derived.projectRows,
    workspaceRows: derived.workspaceRows,
    pinnedIds,
    currentSessionId: derived.current,
    now,
  }), projView.visibleCount);
  assert.deepEqual(
    Object.keys(deriveSections()).sort(),
    ['chatSessions', 'current', 'highlighted', 'projectRows', 'workspaceRows'],
  );
});

test('host report endpoint writes both single events and batched events in one append', async () => {
  const root = makeTempDir('loom-perf-report-');
  try {
    const handler = createRpcHandler({ get: () => undefined }, root);
    const r1 = await handler('report', { event: 'single', ok: true });
    assert.equal(r1.ok, true);
    const r2 = await handler('report', {
      event: 'batch',
      events: [
        { event: 'apply', ok: true },
        { event: 'register', slot: 'sidebar.workspaces', ok: true },
      ],
    });
    assert.equal(r2.ok, true);
    const lines = readFileSync(join(root, 'loom-client.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    assert.equal(lines.length, 3);
    assert.deepEqual(lines.map(l => l.event), ['single', 'apply', 'register']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('searchSessionPage supports batchSize override and caches title-only searches', async () => {
  const records = Array.from({ length: 40 }, (_, i) => ({
    header: { id: `s-${i}`, createdAt: i + 1, cwd: 'D:/main' },
  }));
  let observeCalls = 0;
  const cache = createSessionSearchCache();
  const persistence = {
    identity: Symbol('p'),
    stat: async id => ({ revision: `rev-${id}` }),
  };
  const liveTitle = 'Live Alpha Title';
  const sessions = {
    get: id => (id === 's-39' ? { title: liveTitle, updatedAt: 999 } : undefined),
  };
  const env = {
    queryService: {
      listSessions: async () => records,
      observeSession: async id => {
        observeCalls += 1;
        return {
          source: 'prepared',
          revision: `rev-${id}`,
          events: [{ type: 'session/title', time: 100, data: { title: `Cold Title ${id}` } }],
          [Symbol.dispose]() {},
        };
      },
    },
    persistence,
    sessions,
    cache,
    projects: [],
    paths: {},
    archivedIds: [],
  };

  const first = await searchSessionPage(env, { text: 'Cold Title', scope: 'title', batchSize: 32 });
  assert.equal(first.items.length, 31, 'live session s-39 uses live title and skips observeSession');
  assert.equal(observeCalls, 31);
  assert.ok(first.next !== null);

  const second = await searchSessionPage(env, { text: 'Cold Title s-38', scope: 'title', batchSize: 32 });
  assert.equal(second.items.length, 1);
  assert.equal(observeCalls, 31, 'second title search hits the title cache with zero extra observeSession calls');

  const liveHit = await searchSessionPage(env, { text: 'Live Alpha', scope: 'title', batchSize: 32 });
  assert.deepEqual(liveHit.items.map(i => i.id), ['s-39']);
  assert.equal(observeCalls, 31, 'live session title match never calls observeSession');
});
