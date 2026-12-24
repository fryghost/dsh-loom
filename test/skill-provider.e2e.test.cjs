/**
 * End-to-end proof of Loom's core claim: a session whose cwd is ONE member
 * folder can see a skill that lives ONLY in a SIBLING member folder — while
 * leaving the active `cwd` folder to DSH's native filesystem provider and
 * resolving sibling collisions identically to preflight (`writable > readonly`).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, mkdir, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const { createSkillProvider } = require('../src/host/skill-provider.js');
const { normalizeManifest, projectsContaining } = require('../src/core/manifest.cjs');
const { skillRootsForProject } = require('../src/core/skill-roots.cjs');

async function makeSkill(dir, name, description, body = 'Do the thing.') {
  const skillDir = join(dir, name);
  await mkdir(skillDir, { recursive: true });
  await writeFile(
    join(skillDir, 'SKILL.md'),
    ['---', `name: ${name}`, `description: ${description}`, '---', body, ''].join('\n'),
    { encoding: 'utf8' },
  );
}

test('a sibling folder skill is visible to a session rooted in another member while active cwd is left to DSH native', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-e2e-'));
  try {
    const alpha = join(root, 'alpha');
    const beta = join(root, 'beta');
    await mkdir(join(alpha, '.dsh', 'skills'), { recursive: true });
    await mkdir(join(beta, '.dsh', 'skills'), { recursive: true });

    await makeSkill(join(alpha, '.dsh', 'skills'), 'alpha-only', 'lives in alpha', 'Alpha body.');
    await makeSkill(join(beta, '.dsh', 'skills'), 'beta-only', 'lives in beta', 'Beta body.');

    const manifest = normalizeManifest({
      schemaVersion: 2,
      projects: [{ id: 'p1', title: 'Weave', members: ['ws-a', 'ws-b'] }],
    });
    const pathsByWorkspaceId = { 'ws-a': alpha, 'ws-b': beta };

    const provider = createSkillProvider({
      getProjectsForPath: async () => {
        const owning = projectsContaining(manifest, 'ws-a');
        return { projects: owning.map(project => ({ project, pathsByWorkspaceId })) };
      },
    });

    const candidates = await provider.list({ cwd: alpha });
    const names = candidates.map(c => c.name).sort();
    assert.deepEqual(names, ['beta-only'],
      'sibling beta is contributed while active cwd alpha is skipped for DSH native provider');

    // The beta skill must load its body from the REAL beta path.
    const betaCandidate = candidates.find(c => c.name === 'beta-only');
    assert.deepEqual(betaCandidate.invocation, { modelInvocable: true, userInvocable: true });
    const definition = await provider.get(betaCandidate);
    assert.equal(definition.content, 'Beta body.');
    assert.equal(definition.resourceBase.path, join(beta, '.dsh', 'skills', 'beta-only'));
    assert.ok(definition.path.startsWith(beta), 'the loaded path must be inside beta');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('active cwd inside a subdirectory of a git-rooted member skips that member', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-gitroot-'));
  try {
    const alpha = join(root, 'alpha');
    const alphaSub = join(alpha, 'packages', 'web');
    const beta = join(root, 'beta');
    await mkdir(join(alpha, '.git'), { recursive: true });
    await mkdir(alphaSub, { recursive: true });
    await makeSkill(join(alpha, '.agents', 'skills'), 'alpha-agent-skill', 'native owned');
    await makeSkill(join(beta, '.agents', 'skills'), 'beta-agent-skill', 'sibling owned');

    const project = {
      id: 'p1',
      title: 'P',
      members: [{ workspaceId: 'ws-a', role: 'writable' }, { workspaceId: 'ws-b', role: 'writable' }],
    };
    const provider = createSkillProvider({
      getProjectsForPath: async () => ({
        projects: [{ project, pathsByWorkspaceId: { 'ws-a': alpha, 'ws-b': beta } }],
      }),
    });

    const names = (await provider.list({ cwd: alphaSub })).map(c => c.name);
    assert.deepEqual(names, ['beta-agent-skill'],
      'member matching findProjectRoot(cwd) must be skipped so native .agents/skills keeps its rank');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a session outside any project gets an empty contribution', async () => {
  const provider = createSkillProvider({
    getProjectsForPath: async () => ({ projects: [] }),
  });
  assert.deepEqual(await provider.list({ cwd: '/somewhere/else' }), []);
});

test('listing and loading preserve skill invocation restrictions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-policy-'));
  try {
    const active = join(root, 'active');
    const sibling = join(root, 'sibling');
    await mkdir(active, { recursive: true });
    await makeSkill(join(sibling, '.dsh', 'skills'), 'restricted', 'restricted skill');
    const path = join(sibling, '.dsh', 'skills', 'restricted', 'SKILL.md');
    await writeFile(path, '---\nname: restricted\ndescription: restricted skill\ndisable-model-invocation: true\nuser-invocable: false\n---\nBody.');
    const project = {
      members: [
        { workspaceId: 'ws-active', role: 'writable' },
        { workspaceId: 'ws-sibling', role: 'writable' },
      ],
    };
    const provider = createSkillProvider({
      getProjectsForPath: async () => ({
        projects: [{ project, pathsByWorkspaceId: { 'ws-active': active, 'ws-sibling': sibling } }],
      }),
    });
    const [candidate] = await provider.list({ cwd: active });
    assert.deepEqual(candidate.invocation, { modelInvocable: false, userInvocable: false });
    assert.deepEqual((await provider.get(candidate)).invocation, candidate.invocation);
    await writeFile(path, '---\nname: restricted\ndescription: restricted skill\nuser-invocable: invalid\n---\nBody.');
    assert.deepEqual(await provider.list({ cwd: active }), []);
    assert.equal(await provider.get(candidate), undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a missing cwd contributes nothing rather than throwing', async () => {
  const provider = createSkillProvider({ getProjectsForPath: async () => ({ projects: [] }) });
  assert.deepEqual(await provider.list({}), []);
  assert.deepEqual(await provider.list({ cwd: '' }), []);
});

test('an unparseable skill file is skipped, not advertised', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-e2e-'));
  try {
    const active = join(root, 'active');
    const sibling = join(root, 'sibling');
    await mkdir(active, { recursive: true });
    await mkdir(join(sibling, '.dsh', 'skills', 'broken'), { recursive: true });
    await writeFile(join(sibling, '.dsh', 'skills', 'broken', 'SKILL.md'), 'no frontmatter at all', { encoding: 'utf8' });
    await makeSkill(join(sibling, '.dsh', 'skills'), 'good', 'valid skill');

    const project = {
      id: 'p1',
      title: 'P',
      members: [
        { workspaceId: 'ws-active', role: 'writable' },
        { workspaceId: 'ws-sibling', role: 'writable' },
      ],
    };
    const provider = createSkillProvider({
      getProjectsForPath: async () => ({
        projects: [{ project, pathsByWorkspaceId: { 'ws-active': active, 'ws-sibling': sibling } }],
      }),
    });

    const names = (await provider.list({ cwd: active })).map(c => c.name);
    assert.deepEqual(names, ['good'], 'DSH would reject the broken file, so Loom must not offer it');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the same skill name across sibling members follows writable > readonly then declared order', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-e2e-'));
  try {
    const active = join(root, 'active');
    const readonlySibling = join(root, 'readonly-lib');
    const writableSibling = join(root, 'writable-app');
    const secondWritable = join(root, 'writable-extra');
    await mkdir(active, { recursive: true });
    await makeSkill(join(readonlySibling, '.dsh', 'skills'), 'shared', 'from readonly', 'Readonly.');
    await makeSkill(join(writableSibling, '.dsh', 'skills'), 'shared', 'from writable', 'Writable.');
    await makeSkill(join(secondWritable, '.dsh', 'skills'), 'shared', 'from second writable', 'Second.');

    // Readonly member is declared BEFORE writable members — writable must still win!
    const project = {
      id: 'p1',
      title: 'P',
      members: [
        { workspaceId: 'ws-active', role: 'writable' },
        { workspaceId: 'ws-ro', role: 'readonly' },
        { workspaceId: 'ws-w1', role: 'writable' },
        { workspaceId: 'ws-w2', role: 'writable' },
      ],
    };
    const provider = createSkillProvider({
      getProjectsForPath: async () => ({
        projects: [{
          project,
          pathsByWorkspaceId: {
            'ws-active': active,
            'ws-ro': readonlySibling,
            'ws-w1': writableSibling,
            'ws-w2': secondWritable,
          },
        }],
      }),
    });

    const candidates = await provider.list({ cwd: active });
    assert.equal(candidates.length, 1, 'the registry must not receive duplicate entries for one name');
    assert.equal(candidates[0].description, 'from writable',
      'writable sibling must beat earlier-declared readonly sibling, and beat later-declared writable');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the provider contributes the Loom rank and a usable locator', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-e2e-'));
  try {
    const active = join(root, 'active');
    const sibling = join(root, 'sibling');
    await mkdir(active, { recursive: true });
    await makeSkill(join(sibling, '.dsh', 'skills'), 'ranked', 'desc');
    const project = {
      id: 'p1',
      title: 'P',
      members: [
        { workspaceId: 'ws-active', role: 'writable' },
        { workspaceId: 'ws-sibling', role: 'writable' },
      ],
    };
    const provider = createSkillProvider({
      getProjectsForPath: async () => ({
        projects: [{ project, pathsByWorkspaceId: { 'ws-active': active, 'ws-sibling': sibling } }],
      }),
    });

    const [candidate] = await provider.list({ cwd: active });
    assert.equal(candidate.rank, 150);
    assert.equal(candidate.provider, 'loom-project');
    assert.equal(candidate.source, 'project-loom');
    assert.ok(candidate.locator.path.endsWith('SKILL.md'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('both .dsh/skills and .agents/skills are scanned per sibling member', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-e2e-'));
  try {
    const active = join(root, 'active');
    const sibling = join(root, 'sibling');
    await mkdir(active, { recursive: true });
    await makeSkill(join(sibling, '.dsh', 'skills'), 'from-dsh', 'dsh root');
    await makeSkill(join(sibling, '.agents', 'skills'), 'from-agents', 'agents root');

    const project = {
      id: 'p1',
      title: 'P',
      members: [
        { workspaceId: 'ws-active', role: 'writable' },
        { workspaceId: 'ws-sibling', role: 'writable' },
      ],
    };
    const { roots } = skillRootsForProject(project, { 'ws-active': active, 'ws-sibling': sibling });
    assert.equal(roots.length, 4);

    const provider = createSkillProvider({
      getProjectsForPath: async () => ({
        projects: [{ project, pathsByWorkspaceId: { 'ws-active': active, 'ws-sibling': sibling } }],
      }),
    });
    const names = (await provider.list({ cwd: active })).map(c => c.name).sort();
    assert.deepEqual(names, ['from-agents', 'from-dsh']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('loom-profile-project virtual skill appears only in Loom project sessions and is user-invocable only', async () => {
  const provider = createSkillProvider({
    includeProfileSkill: true,
    getProjectsForPath: async cwd => (cwd === '/in-project'
      ? { projects: [{ project: { id: 'p1', title: 'P', members: [{ workspaceId: 'ws-a', role: 'writable' }] }, pathsByWorkspaceId: { 'ws-a': '/in-project' } }] }
      : { projects: [] }),
  });

  assert.deepEqual(await provider.list({ cwd: '/outside' }), []);

  const candidates = await provider.list({ cwd: '/in-project' });
  const profileSkill = candidates.find(c => c.name === 'loom-profile-project');
  assert.ok(profileSkill, 'virtual profiling skill should be exposed inside a Loom project session');
  assert.deepEqual(profileSkill.invocation, { modelInvocable: false, userInvocable: true });

  const loaded = await provider.get(profileSkill);
  assert.equal(loaded.name, 'loom-profile-project');
  assert.match(loaded.content, /manifest\.json/);
});

test('isChatSandboxPath short-circuits skill discovery before querying projects', async () => {
  let queried = 0;
  const provider = createSkillProvider({
    includeProfileSkill: true,
    isChatSandboxPath: async cwd => cwd.startsWith('/scratch/'),
    getProjectsForPath: async () => {
      queried += 1;
      return {
        projects: [{
          project: { id: 'p1', title: 'P', members: [{ workspaceId: 'ws-a', role: 'writable' }] },
          pathsByWorkspaceId: { 'ws-a': '/scratch/chat-1' },
        }],
      };
    },
  });

  assert.deepEqual(await provider.list({ cwd: '/scratch/chat-1' }), []);
  assert.equal(queried, 0, 'chat sandbox cwd must return [] before querying projects');
});
