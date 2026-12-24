import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  cleanupChatSandboxesOp,
  createChatSandboxOp,
  graduateChatToProjectOp,
  listChatSandboxesOp,
  migrateChatStorageOp,
  planChatGraduationOp,
  planChatStorageMigrationOp,
  seedSessionCopyToPath,
} from '../src/host/chat-sandbox-ops.js';
import {
  defaultSandboxesPath,
  getGraduationNote,
  isManagedPathInStore,
  loadSandboxes,
  upsertSandbox,
} from '../src/host/chat-sandbox-store.js';
import { loadManifest, saveManifest } from '../src/host/manifest-store.js';
import {
  defaultBindingsPath,
  loadBindings,
} from '../src/host/session-bindings-store.js';
import { createRpcHandler } from '../src/index.js';

function makeCompletedEvents(title = 'Chat') {
  return [
    { seq: 0, type: 'session/title', data: { title } },
    { seq: 1, type: 'user/message', surfaceOp: 'append', data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] } },
    { seq: 2, type: 'turn/end', data: {} },
  ];
}

function makeFakeCtx({ workspaces = [], sessions = {}, runningIds = [], archivedIds = [], created = [], attached = [] } = {}) {
  const wsMap = new Map(workspaces.map(ws => [ws.workspaceId, {
    ...ws,
    status: async () => ws.statusValue ?? 'ok',
    attachSession: async id => { attached.push({ workspaceId: ws.workspaceId, sessionId: id }); },
  }]));
  const runningSet = new Set(runningIds);
  const services = {
    workspaceRegistry: {
      archivedSessionIds: archivedIds,
      list: () => [...wsMap.values()],
      get: id => wsMap.get(id),
    },
    sessionQuery: {
      readSession: async id => {
        const entry = sessions[id];
        if (!entry) throw new Error(`missing session ${id}`);
        return entry;
      },
    },
    agents: {
      get: id => (runningSet.has(id) ? { status: 'running' } : { status: 'idle' }),
      create: async payload => {
        created.push(payload);
        sessions[payload.sessionId] = {
          session: { id: payload.sessionId, cwd: payload.meta.cwd },
          events: payload.seed,
        };
      },
    },
    sessions: {
      get: id => sessions[id]?.live,
    },
  };
  return { get: name => services[name] };
}

test('createChatSandbox creates an empty dir with zero dotfiles and binds projectId: null on attach', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'loom-p5-create-'));
  try {
    const ctx = makeFakeCtx();
    const alloc = await createChatSandboxOp({ ctx, dshHome });
    assert.equal(alloc.ok, true);
    assert.deepEqual(await readdir(alloc.value.path), [], 'sandbox directory must contain zero hidden dotfiles');

    const attached = await createChatSandboxOp({ ctx, dshHome }, { sessionId: 'sess-1', path: alloc.value.path });
    assert.equal(attached.ok, true);

    const store = await loadSandboxes(defaultSandboxesPath(dshHome));
    assert.equal(store.sandboxes['sess-1'].status, 'active');
    assert.equal(Object.keys(store.sandboxes).length, 1, 'pending entry must be promoted, not duplicated');

    const bindings = await loadBindings(defaultBindingsPath(dshHome));
    assert.equal(bindings.bindings['sess-1'].projectId, null);
    assert.equal(await isManagedPathInStore(defaultSandboxesPath(dshHome), alloc.value.path), true);
  } finally {
    await rm(dshHome, { recursive: true, force: true });
  }
});

test('planChatStorageMigration blocks workspace overlap and suggests dsh-chats on non-empty folders', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-p5-plan-'));
  try {
    const dshHome = join(root, 'dsh');
    const wsDir = join(root, 'project-repo');
    const nonEmpty = join(root, 'personal');
    await mkdir(wsDir, { recursive: true });
    await mkdir(nonEmpty, { recursive: true });
    await writeFile(join(nonEmpty, 'notes.txt'), 'keep me', 'utf8');

    await saveManifest(dshHome, {
      schemaVersion: 2,
      projects: [{ id: 'p1', title: 'P1', members: [{ workspaceId: 'ws-1', role: 'writable' }] }],
    });
    const ctx = makeFakeCtx({ workspaces: [{ workspaceId: 'ws-1', title: 'Repo', path: wsDir }] });

    const overlap = await planChatStorageMigrationOp({ ctx, dshHome }, { targetRoot: wsDir });
    assert.equal(overlap.value.valid, false);
    assert.equal(overlap.value.code, 'overlaps-workspace');

    const busy = await planChatStorageMigrationOp({ ctx, dshHome }, { targetRoot: nonEmpty });
    assert.equal(busy.value.valid, false);
    assert.equal(busy.value.code, 'not-empty');
    assert.equal(busy.value.suggestedSubfolder, join(nonEmpty, 'dsh-chats'));

    const createdSub = await planChatStorageMigrationOp({ ctx, dshHome }, { targetRoot: nonEmpty, createSubfolder: true });
    assert.equal(createdSub.value.valid, true);
    assert.equal(createdSub.value.targetRoot, join(nonEmpty, 'dsh-chats'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('migrateChatStorage copies verified files, skips caches, seeds without workspace attach, preserves source on failure, and skips running/no-turn', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-p5-migrate-'));
  try {
    const dshHome = join(root, 'dsh');
    const targetRoot = join(root, 'new-chats');
    const ctx = makeFakeCtx();
    const created = [];
    const attached = [];

    // Prepare 4 managed sandboxes: active-ok (with cache), active-running, active-noturn, archived.
    const aOk = await createChatSandboxOp({ ctx, dshHome });
    await createChatSandboxOp({ ctx, dshHome }, { sessionId: 's-ok', path: aOk.value.path });
    await writeFile(join(aOk.value.path, 'script.py'), 'print(1)\n', 'utf8');
    await mkdir(join(aOk.value.path, 'node_modules', 'pkg'), { recursive: true });
    await writeFile(join(aOk.value.path, 'node_modules', 'pkg', 'index.js'), 'x'.repeat(100), 'utf8');

    const aRun = await createChatSandboxOp({ ctx, dshHome });
    await createChatSandboxOp({ ctx, dshHome }, { sessionId: 's-run', path: aRun.value.path });
    await writeFile(join(aRun.value.path, 'wip.txt'), 'running', 'utf8');

    const aNoTurn = await createChatSandboxOp({ ctx, dshHome });
    await createChatSandboxOp({ ctx, dshHome }, { sessionId: 's-noturn', path: aNoTurn.value.path });
    await writeFile(join(aNoTurn.value.path, 'draft.txt'), 'no turn', 'utf8');

    const aArch = await createChatSandboxOp({ ctx, dshHome });
    await createChatSandboxOp({ ctx, dshHome }, { sessionId: 's-arch', path: aArch.value.path });
    await writeFile(join(aArch.value.path, 'old.txt'), 'archived', 'utf8');

    await saveManifest(dshHome, { schemaVersion: 2, chatMode: 'fixed', projects: [] });
    const fullCtx = makeFakeCtx({
      sessions: {
        's-ok': { session: { id: 's-ok', cwd: aOk.value.path }, events: makeCompletedEvents('OK') },
        's-run': { session: { id: 's-run', cwd: aRun.value.path }, events: makeCompletedEvents('Run') },
        's-noturn': {
          session: { id: 's-noturn', cwd: aNoTurn.value.path },
          events: [{ seq: 0, type: 'user/message', surfaceOp: 'append', data: { source: { kind: 'user' }, content: [] } }],
        },
        's-arch': { session: { id: 's-arch', cwd: aArch.value.path }, events: makeCompletedEvents('Arch') },
      },
      runningIds: ['s-run'],
      archivedIds: ['s-arch'],
      created,
      attached,
    });

    const plan = await planChatStorageMigrationOp({ ctx: fullCtx, dshHome }, { targetRoot });
    assert.equal(plan.value.valid, true);
    assert.equal(plan.value.activeCount, 3);
    assert.equal(plan.value.archivedCount, 1);
    assert.equal(plan.value.hasCaches, true);
    assert.equal(plan.value.runningCount, 1);
    assert.equal(plan.value.noTurnCount, 1);

    const res = await migrateChatStorageOp({ ctx: fullCtx, dshHome }, {
      targetRoot,
      migrateActive: true,
      skipCaches: true,
      cleanupArchived: false,
    });
    assert.equal(res.ok, true);
    assert.equal(res.value.migratedActive, 1);
    assert.equal(res.value.migratedArchived, 1);
    assert.equal(res.value.failed.length, 0);
    assert.equal(res.value.migratedSessions.length, 1);
    assert.equal(attached.length, 0, 'chat sandboxes must never be attached as Workspaces');

    const { newSessionId, newPath, oldPath } = res.value.migratedSessions[0];
    assert.equal(await readFile(join(newPath, 'script.py'), 'utf8'), 'print(1)\n');
    await assert.rejects(access(join(newPath, 'node_modules')), 'skipCaches must omit node_modules');
    await assert.rejects(access(oldPath), 'source must be deleted after copy+verify+seed succeed');
    // Running and no-completed-turn sandboxes must stay untouched on disk.
    assert.equal(await readFile(join(aRun.value.path, 'wip.txt'), 'utf8'), 'running');
    assert.equal(await readFile(join(aNoTurn.value.path, 'draft.txt'), 'utf8'), 'no turn');

    const bindings = await loadBindings(defaultBindingsPath(dshHome));
    assert.equal(bindings.bindings[newSessionId].projectId, null);

    const manifestAfter = await loadManifest(dshHome);
    assert.equal(manifestAfter.manifest.chatsCwd, targetRoot);
    assert.equal(manifestAfter.manifest.chatMode, 'fixed', 'chatMode must survive storage migration');

    // Verify failure leaves source untouched when copy verification throws.
    const failRoot = join(root, 'fail-target');
    const aFail = await createChatSandboxOp({ ctx: fullCtx, dshHome });
    await createChatSandboxOp({ ctx: fullCtx, dshHome }, { sessionId: 's-fail', path: aFail.value.path });
    await writeFile(join(aFail.value.path, 'precious.txt'), 'do not delete', 'utf8');
    const failCtx = makeFakeCtx({
      sessions: {
        's-fail': { session: { id: 's-fail', cwd: aFail.value.path }, events: makeCompletedEvents('Fail') },
      },
    });
    const { lstat, mkdir: fsMkdir, readdir: fsReaddir, rm: fsRm, stat: fsStat } = await import('node:fs/promises');
    const failRes = await migrateChatStorageOp({
      ctx: failCtx,
      dshHome,
      fsOps: {
        copyFile: async () => { throw new Error('EBUSY: file locked'); },
        lstat,
        mkdir: fsMkdir,
        readdir: fsReaddir,
        rm: fsRm,
        stat: fsStat,
      },
    }, { targetRoot: failRoot });
    // Both migrated s-arch and s-fail live under targetRoot; both fail cleanly and keep sources intact.
    assert.ok(failRes.value.failed.some(item => item.sessionId === 's-fail'));
    assert.equal(await readFile(join(aFail.value.path, 'precious.txt'), 'utf8'), 'do not delete');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('graduateChatToProject handles conflict rename, subdir, move cleanup, copy backup, graduationNote, and all-readonly fallback', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-p5-grad-'));
  try {
    const dshHome = join(root, 'dsh');
    const wsWrite = join(root, 'proj-write');
    const wsRo = join(root, 'proj-ro');
    await mkdir(join(wsWrite, 'scripts'), { recursive: true });
    await mkdir(wsRo, { recursive: true });
    await writeFile(join(wsWrite, 'scripts', 'sync.py'), 'original project file', 'utf8');

    await saveManifest(dshHome, {
      schemaVersion: 2,
      projects: [
        { id: 'p-rw', title: 'RW Project', members: [{ workspaceId: 'ws-rw', role: 'writable' }] },
        { id: 'p-ro', title: 'RO Project', members: [{ workspaceId: 'ws-ro', role: 'readonly' }] },
      ],
    });

    const created = [];
    const attached = [];
    const baseCtx = makeFakeCtx({
      workspaces: [
        { workspaceId: 'ws-rw', title: 'WriteDir', path: wsWrite },
        { workspaceId: 'ws-ro', title: 'ReadOnlyDir', path: wsRo },
      ],
      created,
      attached,
    });

    // Sandbox 1: move + conflict rename + noise folded.
    const s1 = await createChatSandboxOp({ ctx: baseCtx, dshHome });
    await createChatSandboxOp({ ctx: baseCtx, dshHome }, { sessionId: 'chat-1', path: s1.value.path });
    await writeFile(join(s1.value.path, 'sync.py'), 'chat version', 'utf8');
    await mkdir(join(s1.value.path, '__pycache__'), { recursive: true });
    await writeFile(join(s1.value.path, '__pycache__', 'sync.pyc'), 'byte', 'utf8');

    // Sandbox 2: copy backup (retain sandbox).
    const s2 = await createChatSandboxOp({ ctx: baseCtx, dshHome });
    await createChatSandboxOp({ ctx: baseCtx, dshHome }, { sessionId: 'chat-2', path: s2.value.path });
    await writeFile(join(s2.value.path, 'helper.py'), 'helper', 'utf8');

    // Sandbox 3: dialogue-only graduation onto all-readonly project (keeps unmigrated files on disk).
    const s3 = await createChatSandboxOp({ ctx: baseCtx, dshHome });
    await createChatSandboxOp({ ctx: baseCtx, dshHome }, { sessionId: 'chat-3', path: s3.value.path });
    await writeFile(join(s3.value.path, 'keep-ro.py'), 'do not lose me', 'utf8');

    // Sandbox 4: conflict skipped under fileAction: 'move' (keeps skipped file on disk).
    const s4 = await createChatSandboxOp({ ctx: baseCtx, dshHome });
    await createChatSandboxOp({ ctx: baseCtx, dshHome }, { sessionId: 'chat-4', path: s4.value.path });
    await writeFile(join(s4.value.path, 'sync.py'), 'skipped chat version', 'utf8');

    const ctx = makeFakeCtx({
      workspaces: [
        { workspaceId: 'ws-rw', title: 'WriteDir', path: wsWrite },
        { workspaceId: 'ws-ro', title: 'ReadOnlyDir', path: wsRo },
      ],
      sessions: {
        'chat-1': { session: { id: 'chat-1', cwd: s1.value.path }, events: makeCompletedEvents('Sync') },
        'chat-2': { session: { id: 'chat-2', cwd: s2.value.path }, events: makeCompletedEvents('Helper') },
        'chat-3': { session: { id: 'chat-3', cwd: s3.value.path }, events: makeCompletedEvents('RO') },
        'chat-4': { session: { id: 'chat-4', cwd: s4.value.path }, events: makeCompletedEvents('Skip') },
      },
      created,
      attached,
    });

    const plan = await planChatGraduationOp({ ctx, dshHome }, {
      sessionId: 'chat-1',
      targetProjectId: 'p-rw',
      targetWorkspaceId: 'ws-rw',
      targetSubdir: 'scripts/',
    });
    assert.equal(plan.ok, true);
    assert.equal(plan.value.files.length, 1);
    assert.equal(plan.value.files[0].conflict, true);
    assert.equal(plan.value.files[0].renamedRelativePath, 'sync-from-chat.py');
    assert.ok(plan.value.noiseSummary.__pycache__);

    const grad1 = await graduateChatToProjectOp({ ctx, dshHome }, {
      sessionId: 'chat-1',
      targetProjectId: 'p-rw',
      targetWorkspaceId: 'ws-rw',
      targetSubdir: 'scripts/',
      selectedFiles: ['sync.py'],
      conflictStrategy: 'rename',
      fileAction: 'move',
    });
    assert.equal(grad1.ok, true);
    assert.equal(grad1.value.cleanedSandbox, true);
    assert.equal(await readFile(join(wsWrite, 'scripts', 'sync.py'), 'utf8'), 'original project file');
    assert.equal(await readFile(join(wsWrite, 'scripts', 'sync-from-chat.py'), 'utf8'), 'chat version');
    await assert.rejects(access(s1.value.path));
    assert.equal((await loadBindings(defaultBindingsPath(dshHome))).bindings[grad1.value.newSessionId].projectId, 'p-rw');
    assert.match(await getGraduationNote(defaultSandboxesPath(dshHome), grad1.value.newSessionId), /sync-from-chat\.py/);
    assert.equal(attached.some(a => a.sessionId === grad1.value.newSessionId && a.workspaceId === 'ws-rw'), true);

    const grad2 = await graduateChatToProjectOp({ ctx, dshHome }, {
      sessionId: 'chat-2',
      targetProjectId: 'p-rw',
      targetWorkspaceId: 'ws-rw',
      selectedFiles: ['helper.py'],
      fileAction: 'copy',
    });
    assert.equal(grad2.ok, true);
    assert.equal(grad2.value.cleanedSandbox, false);
    assert.equal(await readFile(join(s2.value.path, 'helper.py'), 'utf8'), 'helper');
    assert.equal((await loadSandboxes(defaultSandboxesPath(dshHome))).sandboxes['chat-2'].status, 'graduated');

    // All-readonly fallback: copying files refused, dialogue-only allowed.
    const refused = await graduateChatToProjectOp({ ctx, dshHome }, {
      sessionId: 'chat-3',
      targetProjectId: 'p-ro',
      targetWorkspaceId: 'ws-ro',
      selectedFiles: ['x.py'],
    });
    assert.equal(refused.ok, false);
    assert.equal(refused.code, 'readonly-target');

    const dialogueOnly = await graduateChatToProjectOp({ ctx, dshHome }, {
      sessionId: 'chat-3',
      targetProjectId: 'p-ro',
      targetWorkspaceId: 'ws-ro',
      selectedFiles: [],
      fileAction: 'move',
    });
    assert.equal(dialogueOnly.ok, true);
    assert.equal(dialogueOnly.value.cleanedSandbox, false, 'unmigrated files must prevent sandbox deletion');
    assert.equal(await readFile(join(s3.value.path, 'keep-ro.py'), 'utf8'), 'do not lose me');
    assert.equal((await loadSandboxes(defaultSandboxesPath(dshHome))).sandboxes['chat-3'].status, 'graduated');

    const skipConflict = await graduateChatToProjectOp({ ctx, dshHome }, {
      sessionId: 'chat-4',
      targetProjectId: 'p-rw',
      targetWorkspaceId: 'ws-rw',
      targetSubdir: 'scripts/',
      selectedFiles: ['sync.py'],
      conflictStrategy: 'skip',
      fileAction: 'move',
    });
    assert.equal(skipConflict.ok, true);
    assert.deepEqual(skipConflict.value.skippedConflicts, ['sync.py']);
    assert.equal(skipConflict.value.cleanedSandbox, false, 'skipped conflicts must prevent sandbox deletion');
    assert.equal(await readFile(join(s4.value.path, 'sync.py'), 'utf8'), 'skipped chat version');
    assert.equal((await loadSandboxes(defaultSandboxesPath(dshHome))).sandboxes['chat-4'].status, 'graduated');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('cleanupChatSandboxes removes empty and archived managed sandboxes while refusing unmanaged directories', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-p5-clean-'));
  try {
    const dshHome = join(root, 'dsh');
    const foreignDir = join(root, 'user-docs');
    await mkdir(foreignDir, { recursive: true });
    await writeFile(join(foreignDir, 'important.txt'), 'safe', 'utf8');

    const ctx = makeFakeCtx({ archivedIds: ['s-arch'] });
    const empty = await createChatSandboxOp({ ctx, dshHome });
    await createChatSandboxOp({ ctx, dshHome }, { sessionId: 's-empty', path: empty.value.path });

    const arch = await createChatSandboxOp({ ctx, dshHome });
    await createChatSandboxOp({ ctx, dshHome }, { sessionId: 's-arch', path: arch.value.path });
    await writeFile(join(arch.value.path, 'temp.bin'), '12345', 'utf8');

    // Tamper store with a non-managed entry pointing at foreignDir.
    await upsertSandbox(defaultSandboxesPath(dshHome), 's-foreign', {
      path: foreignDir,
      rootPath: root,
      createdAt: 1,
      status: 'archived',
    });

    const listed = await listChatSandboxesOp({ ctx, dshHome }, { gcEmpty: true });
    assert.equal(listed.value.sandboxes.some(s => s.sessionId === 's-empty'), false, 'empty sandbox should be GCed');
    await assert.rejects(access(empty.value.path));

    const cleaned = await cleanupChatSandboxesOp({ ctx, dshHome }, { mode: 'archived' });
    assert.equal(cleaned.value.removedCount, 1);
    assert.equal(cleaned.value.freedBytes, 5);
    assert.equal(cleaned.value.skipped.some(s => s.sessionId === 's-foreign' && s.reason === 'unmanaged-path'), true);
    assert.equal(await readFile(join(foreignDir, 'important.txt'), 'utf8'), 'safe');
    await assert.rejects(access(arch.value.path));

    // Also confirm seedSessionCopyToPath does not attach when attachWorkspace is false.
    const targetDir = join(root, 'plain-dir');
    await mkdir(targetDir, { recursive: true });
    const created = [];
    const attached = [];
    const seedCtx = makeFakeCtx({
      sessions: { src: { session: { id: 'src', cwd: root }, events: makeCompletedEvents('Seed') } },
      created,
      attached,
    });
    const seeded = await seedSessionCopyToPath(seedCtx, 'src', targetDir, { attachWorkspace: false });
    assert.equal(seeded.ok, true);
    assert.equal(seeded.value.attached, false);
    assert.equal(attached.length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('createRpcHandler wires all 7 P5 chat sandbox endpoints end to end', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-p5-rpc-'));
  try {
    const dshHome = join(root, 'dsh');
    const wsDir = join(root, 'repo');
    const newRoot = join(root, 'alt-chats');
    await mkdir(wsDir, { recursive: true });
    await saveManifest(dshHome, {
      schemaVersion: 2,
      projects: [{ id: 'p1', title: 'P1', members: [{ workspaceId: 'ws1', role: 'writable' }] }],
    });
    const sessions = {};
    const ctx = makeFakeCtx({
      workspaces: [{ workspaceId: 'ws1', title: 'Repo', path: wsDir }],
      sessions,
    });
    const rpc = createRpcHandler(ctx, dshHome);

    const alloc = await rpc('createChatSandbox', {});
    assert.equal(alloc.ok, true);
    const attached = await rpc('createChatSandbox', { sessionId: 's1', path: alloc.value.path });
    assert.equal(attached.ok, true);
    sessions.s1 = { session: { id: 's1', cwd: alloc.value.path }, events: makeCompletedEvents('RPC') };
    await writeFile(join(alloc.value.path, 'out.txt'), 'hello', 'utf8');

    const listed = await rpc('listChatSandboxes', {});
    assert.equal(listed.ok, true);
    assert.equal(listed.value.totalCount, 1);

    const planMig = await rpc('planChatStorageMigration', { targetRoot: newRoot });
    assert.equal(planMig.ok, true);
    assert.equal(planMig.value.valid, true);

    const planGrad = await rpc('planChatGraduation', { sessionId: 's1', targetProjectId: 'p1', targetWorkspaceId: 'ws1' });
    assert.equal(planGrad.ok, true);
    assert.equal(planGrad.value.files.length, 1);

    const grad = await rpc('graduateChatToProject', {
      sessionId: 's1',
      targetProjectId: 'p1',
      targetWorkspaceId: 'ws1',
      selectedFiles: ['out.txt'],
    });
    assert.equal(grad.ok, true);
    assert.equal(grad.value.cleanedSandbox, true);

    const clean = await rpc('cleanupChatSandboxes', { mode: 'empty' });
    assert.equal(clean.ok, true);

    const mig = await rpc('migrateChatStorage', { targetRoot: newRoot });
    assert.equal(mig.ok, true);
    assert.equal(mig.value.targetRoot, newRoot);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('backing sandbox workspaces are excluded from overlap guards and deleted on cleanup, graduation, and migration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-p5-backing-ws-'));
  try {
    const dshHome = join(root, 'dsh');
    const wsDir = join(root, 'repo');
    const newRoot = join(root, 'alt-chats');
    await mkdir(wsDir, { recursive: true });
    await saveManifest(dshHome, {
      schemaVersion: 2,
      projects: [{ id: 'p1', title: 'P1', members: [{ workspaceId: 'ws-real', role: 'writable' }] }],
    });

    const deletedWs = [];
    const registeredWs = [
      { workspaceId: 'ws-real', title: 'Repo', path: wsDir },
    ];
    const sessions = {};
    const makeCtx = () => {
      const base = makeFakeCtx({ workspaces: registeredWs, sessions });
      const reg = base.get('workspaceRegistry');
      const liveReg = {
        ...reg,
        list: () => registeredWs,
        get: id => registeredWs.find(ws => ws.workspaceId === id),
        delete: async id => {
          deletedWs.push(id);
          const idx = registeredWs.findIndex(ws => ws.workspaceId === id);
          if (idx >= 0) registeredWs.splice(idx, 1);
        },
      };
      return { get: name => (name === 'workspaceRegistry' ? liveReg : base.get(name)) };
    };
    const ctx = makeCtx();

    // 1. Cleanup removes backing workspace.
    const c1 = await createChatSandboxOp({ ctx, dshHome });
    registeredWs.push({ workspaceId: 'ws-chat-1', title: '聊天', path: c1.value.path });
    await createChatSandboxOp({ ctx, dshHome }, { sessionId: 's-empty', path: c1.value.path, workspaceId: 'ws-chat-1' });
    const listed1 = await listChatSandboxesOp({ ctx, dshHome });
    assert.deepEqual(listed1.value.workspaceIds, ['ws-chat-1']);
    assert.equal(listed1.value.sandboxes[0].workspaceId, 'ws-chat-1');
    assert.equal(listed1.value.sandboxes[0].isManaged, true, 'backing workspace must not break isManaged');

    const cleaned = await cleanupChatSandboxesOp({ ctx, dshHome }, { mode: 'empty' });
    assert.equal(cleaned.value.removedCount, 1);
    assert.deepEqual(cleaned.value.deletedWorkspaceIds, ['ws-chat-1']);
    assert.equal(deletedWs.includes('ws-chat-1'), true);

    // 2. Graduation removes backing workspace when moving files.
    const c2 = await createChatSandboxOp({ ctx, dshHome });
    registeredWs.push({ workspaceId: 'ws-chat-2', title: '聊天', path: c2.value.path });
    await createChatSandboxOp({ ctx, dshHome }, { sessionId: 's-grad', path: c2.value.path, workspaceId: 'ws-chat-2' });
    await writeFile(join(c2.value.path, 'note.md'), 'hello', 'utf8');
    sessions['s-grad'] = { session: { id: 's-grad', cwd: c2.value.path }, events: makeCompletedEvents('Grad') };

    const grad = await graduateChatToProjectOp({ ctx, dshHome }, {
      sessionId: 's-grad',
      targetProjectId: 'p1',
      targetWorkspaceId: 'ws-real',
      selectedFiles: ['note.md'],
      fileAction: 'move',
    });
    assert.equal(grad.ok, true);
    assert.equal(grad.value.cleanedSandbox, true);
    assert.deepEqual(grad.value.deletedWorkspaceIds, ['ws-chat-2']);
    assert.equal(deletedWs.includes('ws-chat-2'), true);

    // 3. Migration removes backing workspace of migrated active sandbox and succeeds without overlap error.
    const c3 = await createChatSandboxOp({ ctx, dshHome });
    registeredWs.push({ workspaceId: 'ws-chat-3', title: '聊天', path: c3.value.path });
    await createChatSandboxOp({ ctx, dshHome }, { sessionId: 's-mig', path: c3.value.path, workspaceId: 'ws-chat-3' });
    await writeFile(join(c3.value.path, 'draft.txt'), 'world', 'utf8');
    sessions['s-mig'] = { session: { id: 's-mig', cwd: c3.value.path }, events: makeCompletedEvents('Mig') };

    const plan = await planChatStorageMigrationOp({ ctx, dshHome }, { targetRoot: newRoot });
    assert.equal(plan.value.valid, true);
    assert.equal(plan.value.activeCount, 1);

    const mig = await migrateChatStorageOp({ ctx, dshHome }, { targetRoot: newRoot });
    assert.equal(mig.ok, true);
    assert.equal(mig.value.migratedActive, 1);
    assert.deepEqual(mig.value.deletedWorkspaceIds, ['ws-chat-3']);
    assert.equal(deletedWs.includes('ws-chat-3'), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('graduation upgrades chat preset to standard (with host-default fallback) while storage migration preserves chat preset', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-p5-preset-upgrade-'));
  try {
    const dshHome = join(root, 'dsh');
    const wsDir = join(root, 'repo');
    const newRoot = join(root, 'alt-chats');
    await mkdir(wsDir, { recursive: true });
    await saveManifest(dshHome, {
      schemaVersion: 2,
      projects: [{ id: 'p1', title: 'P1', members: [{ workspaceId: 'ws-real', role: 'writable' }] }],
    });

    const created = [];
    const sessions = {};
    const makePresetCtx = resolveImpl => {
      const base = makeFakeCtx({
        workspaces: [{ workspaceId: 'ws-real', title: 'Repo', path: wsDir }],
        sessions,
        created,
      });
      const presets = {
        resolve: resolveImpl,
        mount: async () => {},
      };
      return { get: name => (name === 'agentPresets' ? presets : base.get(name)) };
    };

    const ctxStandard = makePresetCtx(async id => ({ id: id ?? 'cordis' }));

    // 1. Plan reports willUpgradePreset accurately for chat vs standard.
    const cChat = await createChatSandboxOp({ ctx: ctxStandard, dshHome });
    await createChatSandboxOp({ ctx: ctxStandard, dshHome }, { sessionId: 's-chat', path: cChat.value.path });
    sessions['s-chat'] = {
      session: { id: 's-chat', cwd: cChat.value.path, agentPreset: 'chat' },
      events: makeCompletedEvents('Chat Idea'),
    };
    const planChat = await planChatGraduationOp({ ctx: ctxStandard, dshHome }, {
      sessionId: 's-chat',
      targetProjectId: 'p1',
      targetWorkspaceId: 'ws-real',
    });
    assert.equal(planChat.value.sourceAgentPreset, 'chat');
    assert.equal(planChat.value.willUpgradePreset, true);

    const cStd = await createChatSandboxOp({ ctx: ctxStandard, dshHome });
    await createChatSandboxOp({ ctx: ctxStandard, dshHome }, { sessionId: 's-std', path: cStd.value.path });
    sessions['s-std'] = {
      session: { id: 's-std', cwd: cStd.value.path, agentPreset: 'standard' },
      events: makeCompletedEvents('Std Work'),
    };
    const planStd = await planChatGraduationOp({ ctx: ctxStandard, dshHome }, {
      sessionId: 's-std',
      targetProjectId: 'p1',
      targetWorkspaceId: 'ws-real',
    });
    assert.equal(planStd.value.sourceAgentPreset, 'standard');
    assert.equal(planStd.value.willUpgradePreset, false);

    // 2. Graduation upgrades chat -> standard.
    const grad = await graduateChatToProjectOp({ ctx: ctxStandard, dshHome }, {
      sessionId: 's-chat',
      targetProjectId: 'p1',
      targetWorkspaceId: 'ws-real',
    });
    assert.equal(grad.ok, true);
    assert.equal(grad.value.upgradedFromChat, true);
    assert.equal(grad.value.agentPreset, 'standard');
    const gradCreated = created.find(item => item.sessionId === grad.value.newSessionId);
    assert.equal(gradCreated.meta.agentPreset, 'standard');

    // 3. If standard is unavailable, fall back to host default preset.
    const ctxFallback = makePresetCtx(async id => {
      if (id === 'standard') throw new Error('missing standard');
      return { id: id ?? 'custom-default' };
    });
    const gradFb = await graduateChatToProjectOp({ ctx: ctxFallback, dshHome }, {
      sessionId: 's-chat',
      targetProjectId: 'p1',
      targetWorkspaceId: 'ws-real',
    });
    assert.equal(gradFb.ok, true);
    assert.equal(gradFb.value.upgradedFromChat, true);
    assert.equal(gradFb.value.agentPreset, 'custom-default');
    const fbCreated = created.find(item => item.sessionId === gradFb.value.newSessionId);
    assert.equal(fbCreated.meta.agentPreset, 'custom-default');

    // 4. Storage migration keeps chat preset unchanged.
    const cMig = await createChatSandboxOp({ ctx: ctxStandard, dshHome });
    await createChatSandboxOp({ ctx: ctxStandard, dshHome }, { sessionId: 's-mig-chat', path: cMig.value.path });
    sessions['s-mig-chat'] = {
      session: { id: 's-mig-chat', cwd: cMig.value.path, agentPreset: 'chat' },
      events: makeCompletedEvents('Keep Chat'),
    };
    const mig = await migrateChatStorageOp({ ctx: ctxStandard, dshHome }, { targetRoot: newRoot });
    assert.equal(mig.ok, true);
    const migEntry = mig.value.migratedSessions.find(item => item.oldSessionId === 's-mig-chat');
    assert.ok(migEntry);
    const migCreated = created.find(item => item.sessionId === migEntry.newSessionId);
    assert.equal(migCreated.meta.agentPreset, 'chat');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
