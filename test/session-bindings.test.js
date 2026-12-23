import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defaultBindingsPath,
  loadBindings,
  setBinding,
  pruneProjectBindings,
} from '../src/host/session-bindings-store.js';
import { createProjectContextMiddleware } from '../src/host/context-injector.js';

test('session-bindings store: missing file yields empty bindings and setBinding persists project, standalone, and clear', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'loom-bindings-'));
  try {
    const filePath = defaultBindingsPath(dir);
    const initial = await loadBindings(filePath);
    assert.equal(initial.corrupted, undefined);
    assert.deepEqual(initial.bindings, {});

    await setBinding(filePath, 's1', 'proj-a');
    await setBinding(filePath, 's2', null);
    const afterSet = await loadBindings(filePath);
    assert.equal(afterSet.bindings.s1.projectId, 'proj-a');
    assert.equal(afterSet.bindings.s2.projectId, null);

    // Clearing removes the entry completely.
    await setBinding(filePath, 's1', undefined);
    const afterClear = await loadBindings(filePath);
    assert.equal(afterClear.bindings.s1, undefined);
    assert.equal(afterClear.bindings.s2.projectId, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('session-bindings store: pruneProjectBindings removes only deleted project bindings and keeps standalone/other projects', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'loom-bindings-prune-'));
  try {
    const filePath = defaultBindingsPath(dir);
    await setBinding(filePath, 's1', 'proj-deleted');
    await setBinding(filePath, 's2', 'proj-keep');
    await setBinding(filePath, 's3', null);

    const pruned = await pruneProjectBindings(filePath, ['proj-deleted']);
    assert.equal(pruned.bindings.s1, undefined);
    assert.equal(pruned.bindings.s2.projectId, 'proj-keep');
    assert.equal(pruned.bindings.s3.projectId, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('session-bindings store: corrupt JSON degrades safely to empty bindings', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'loom-bindings-corrupt-'));
  try {
    const filePath = join(dir, 'session-bindings.json');
    await writeFile(filePath, '{not valid json', 'utf8');
    const loaded = await loadBindings(filePath);
    assert.equal(loaded.corrupted, true);
    assert.deepEqual(loaded.bindings, {});
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('context-injector routes strictly by session binding when shared folders belong to two projects', async () => {
  const dirA = await mkdtemp(join(tmpdir(), 'loom-ctx-a-'));
  const dirB = await mkdtemp(join(tmpdir(), 'loom-ctx-b-'));
  const dirC = await mkdtemp(join(tmpdir(), 'loom-ctx-c-'));
  try {
    const projAA = {
      id: 'proj-aa',
      title: 'Project AA',
      members: [{ workspaceId: 'ws-a', role: 'writable' }, { workspaceId: 'ws-b', role: 'writable' }],
    };
    const projBB = {
      id: 'proj-bb',
      title: 'Project BB',
      members: [{ workspaceId: 'ws-b', role: 'writable' }, { workspaceId: 'ws-c', role: 'writable' }],
    };
    const bindings = {
      'sess-aa': { projectId: 'proj-aa', boundAt: 100 },
      'sess-standalone': { projectId: null, boundAt: 200 },
    };

    const middleware = createProjectContextMiddleware({
      getProjectsForPath: async () => ({
        projects: [
          {
            project: projAA,
            pathsByWorkspaceId: { 'ws-a': dirA, 'ws-b': dirB },
            canonicalPathsByWorkspaceId: { 'ws-a': dirA, 'ws-b': dirB },
            namesByWorkspaceId: { 'ws-a': 'Alpha', 'ws-b': 'Beta' },
          },
          {
            project: projBB,
            pathsByWorkspaceId: { 'ws-b': dirB, 'ws-c': dirC },
            canonicalPathsByWorkspaceId: { 'ws-b': dirB, 'ws-c': dirC },
            namesByWorkspaceId: { 'ws-b': 'Beta', 'ws-c': 'Gamma' },
          },
        ],
      }),
      getSessionBinding: async id => bindings[id],
      getSandboxInfo: async () => ({ sandboxMode: 'workspace-write', additionalWritableRoots: [] }),
    });

    const baseMessages = [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }];

    // Session bound to proj-aa at shared folder dirB gets ONLY Project AA context.
    const decisionAA = await middleware(
      { agent: { session: { id: 'sess-aa', header: { cwd: dirB } } }, messages: baseMessages, step: 1 },
      async () => ({ kind: 'continue', messages: [...baseMessages] }),
    );
    const textAA = JSON.stringify(decisionAA.messages);
    assert.match(textAA, /Project AA/);
    assert.doesNotMatch(textAA, /Project BB/);

    // Standalone session (projectId: null) at dirB gets NO Loom project context injected.
    const decisionSolo = await middleware(
      { agent: { session: { id: 'sess-standalone', header: { cwd: dirB } } }, messages: baseMessages, step: 1 },
      async () => ({ kind: 'continue', messages: [...baseMessages] }),
    );
    assert.equal(decisionSolo.messages.length, baseMessages.length);
  } finally {
    await rm(dirA, { recursive: true, force: true });
    await rm(dirB, { recursive: true, force: true });
    await rm(dirC, { recursive: true, force: true });
  }
});
