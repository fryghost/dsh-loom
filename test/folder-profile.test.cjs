const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, mkdir, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const {
  buildFolderProfile,
  detectKind,
  parseReadmeSummary,
} = require('../src/core/folder-profile.cjs');
const { scanFolderProfile } = require('../src/host/folder-scanner.js');

test('detectKind classifies monorepo, code languages, docs, data, collection, and workspace', () => {
  assert.equal(detectKind([
    { name: 'package.json', isDirectory: false },
    { name: 'pnpm-workspace.yaml', isDirectory: false },
    { name: 'packages', isDirectory: true },
  ], { hasWorkspaces: false }), 'monorepo/node');

  assert.equal(detectKind([
    { name: 'package.json', isDirectory: false },
    { name: 'src', isDirectory: true },
  ], { hasWorkspaces: true }), 'monorepo/node');

  assert.equal(detectKind([
    { name: 'package.json', isDirectory: false },
    { name: 'src', isDirectory: true },
  ]), 'code/node');

  assert.equal(detectKind([
    { name: 'pyproject.toml', isDirectory: false },
  ]), 'code/python');

  assert.equal(detectKind([
    { name: 'Cargo.toml', isDirectory: false },
  ]), 'code/rust');

  assert.equal(detectKind([
    { name: 'go.mod', isDirectory: false },
  ]), 'code/go');

  assert.equal(detectKind([
    { name: 'pom.xml', isDirectory: false },
  ]), 'code/java');

  assert.equal(detectKind([
    { name: 'app.sln', isDirectory: false },
  ]), 'code/dotnet');

  assert.equal(detectKind([
    { name: 'docs', isDirectory: true },
    { name: 'notes.md', isDirectory: false },
  ]), 'docs');

  assert.equal(detectKind([
    { name: 'report.pdf', isDirectory: false },
    { name: 'metrics.xlsx', isDirectory: false },
  ]), 'data');

  assert.equal(detectKind([
    { name: 'plugin-a', isDirectory: true },
    { name: 'plugin-b', isDirectory: true },
  ]), 'collection');

  assert.equal(detectKind([]), 'workspace');
});

test('buildFolderProfile applies summary priority: saved note > package.json > pyproject > README > top-level', () => {
  const saved = buildFolderProfile({
    entries: [{ name: 'package.json', isDirectory: false }],
    packageJson: JSON.stringify({ description: 'pkg desc' }),
    readme: '# Readme Heading\n',
    note: '  Saved business role  ',
  });
  assert.equal(saved.source, 'saved');
  assert.equal(saved.summary, 'Saved business role');

  const fromPkg = buildFolderProfile({
    entries: [{ name: 'package.json', isDirectory: false }],
    packageJson: JSON.stringify({ description: 'Weave many folders into one DSH project' }),
    readme: '# Ignored Heading\n',
  });
  assert.equal(fromPkg.source, 'auto');
  assert.equal(fromPkg.summary, 'Weave many folders into one DSH project');

  const fromPy = buildFolderProfile({
    entries: [{ name: 'pyproject.toml', isDirectory: false }],
    pyprojectToml: '[project]\nname = "demo"\ndescription = "Python analytics pipeline"\n',
    readme: '# Ignored\n',
  });
  assert.equal(fromPy.kind, 'code/python');
  assert.equal(fromPy.summary, 'Python analytics pipeline');

  const fromReadme = buildFolderProfile({
    entries: [{ name: 'README.md', isDirectory: false }, { name: 'notes.md', isDirectory: false }],
    readme: '![badge](badge.svg)\n# Shared Architecture Docs\n',
  });
  assert.equal(fromReadme.kind, 'docs');
  assert.equal(fromReadme.summary, 'Shared Architecture Docs');

  const fromTop = buildFolderProfile({
    entries: [
      { name: '.git', isDirectory: true },
      { name: 'node_modules', isDirectory: true },
      { name: 'src', isDirectory: true },
      { name: 'test', isDirectory: true },
      { name: 'index.js', isDirectory: false },
    ],
  });
  assert.equal(fromTop.summary, 'top-level: src/, test/, index.js');
});

test('parseReadmeSummary skips code fences and badge lines', () => {
  const md = [
    '<!-- comment -->',
    '![banner](banner.png)',
    '```sh',
    'echo ignore me',
    '```',
    'Architecture notes for multi-folder projects.',
  ].join('\n');
  assert.equal(parseReadmeSummary(md), 'Architecture notes for multi-folder projects.');
});

test('scanFolderProfile reads bounded metadata on disk and degrades gracefully on missing folders', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-profile-'));
  try {
    const repo = join(root, 'repo');
    await mkdir(join(repo, 'src'), { recursive: true });
    await mkdir(join(repo, '.git'), { recursive: true });
    await writeFile(join(repo, 'package.json'), JSON.stringify({ name: 'repo', description: 'Core plugin package' }), 'utf8');
    await writeFile(join(repo, 'README.md'), '# Repo\n', 'utf8');

    const profile = await scanFolderProfile(repo);
    assert.equal(profile.kind, 'code/node');
    assert.equal(profile.summary, 'Core plugin package');
    assert.equal(profile.source, 'auto');

    const overridden = await scanFolderProfile(repo, { note: '主开发仓' });
    assert.equal(overridden.source, 'saved');
    assert.equal(overridden.summary, '主开发仓');

    const missing = await scanFolderProfile(join(root, 'does-not-exist'));
    assert.equal(missing.kind, 'workspace');
    assert.equal(missing.summary, '');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('buildFolderProfile strips leading UTF-8 BOM from package.json, pyproject.toml, and README.md', () => {
  const nodeProfile = buildFolderProfile({
    entries: [{ name: 'package.json', isDirectory: false }],
    packageJson: '\uFEFF{"name":"demo","description":"Web frontend with BOM"}',
  });
  assert.equal(nodeProfile.kind, 'code/node');
  assert.equal(nodeProfile.summary, 'Web frontend with BOM');

  const docProfile = buildFolderProfile({
    entries: [{ name: 'README.md', isDirectory: false }],
    readme: '\uFEFF# BOM Docs\n',
  });
  assert.equal(docProfile.kind, 'docs');
  assert.equal(docProfile.summary, 'BOM Docs');
});
