/**
 * Render the SHIPPED bundle and assert what the sidebar actually produces.
 *
 * The pure-core tests cannot see the client's own row handling, and that is
 * exactly where a real regression lived: the section rows were narrowed by
 * "keep me if I have sessions", which deleted every row whose session list was
 * legitimately empty — a folder claimed by a project (its sessions live under
 * the project) and a project with no sessions yet. Both are the disappearance
 * the section rule exists to prevent, and both rendered as an empty section.
 *
 * So this test renders the committed `dist/client.js` through the real
 * module-loader banner against a primitives module that exposes ONLY the names
 * the host really exports, and asserts the resulting markup.
 *
 * It SKIPS rather than fails when React or the DSH checkout cannot be resolved:
 * neither is a Loom dependency, and a bare checkout must still be verifiable.
 * The bundle itself is committed, so nothing has to be built first.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync, readdirSync } = require('node:fs');
const { createRequire } = require('node:module');
const { join, resolve } = require('node:path');
const vm = require('node:vm');
const { buildContextPlan } = require('../src/core/context-plan.cjs');

const ROOT = join(__dirname, '..');
const BUNDLE = join(ROOT, 'dist', 'client.js');
const CHECKOUT = process.env.DSH_CHECKOUT ?? 'D:/deepseek/deepseek-harness';

/** Where a real react / react-dom pair may live, most specific first. */
const MODULE_ROOTS = [
  process.env.DSH_HOME === undefined ? undefined : join(process.env.DSH_HOME, 'profiles', 'node_modules'),
  join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.dsh', 'profiles', 'node_modules'),
  join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.dsh', 'profiles', 'web', 'node_modules'),
  join(ROOT, 'node_modules'),
  // The DSH checkout itself: its hoisted pnpm store is where a react/react-dom
  // pair actually lives when no profile has installed one.
  join(CHECKOUT, 'node_modules'),
].filter(root => typeof root === 'string' && root.length > 0);

function findPackage(name) {
  for (const root of MODULE_ROOTS) {
    const direct = join(root, name);
    if (existsSync(join(direct, 'package.json'))) return direct;
  }
  for (const root of MODULE_ROOTS) {
    const store = join(root, '.pnpm');
    if (!existsSync(store)) continue;
    const hit = readdirSync(store).find(entry => entry === name || entry.startsWith(`${name}@`));
    if (hit !== undefined) {
      const candidate = join(store, hit, 'node_modules', name);
      if (existsSync(join(candidate, 'package.json'))) return candidate;
    }
  }
  // The hoisted store is a flat directory rather than a set of versioned ones.
  for (const root of MODULE_ROOTS) {
    const hoisted = join(root, '.pnpm', 'node_modules', name);
    if (existsSync(join(hoisted, 'package.json'))) return hoisted;
  }
  return undefined;
}

function primitivesArtifact() {
  return [
    join(CHECKOUT, 'packages', 'client', 'ui-primitives', 'lib', 'client.js'),
    join(CHECKOUT, 'node_modules', '.pnpm', 'node_modules', '@deepseek-ai', 'dsh-client-ui-primitives', 'lib', 'client.js'),
    join(CHECKOUT, 'node_modules', '@deepseek-ai', 'dsh-client-ui-primitives', 'lib', 'client.js'),
    join(CHECKOUT, 'node_modules', '.pnpm', 'node_modules', '@deepseek-ai', 'dsh-client-ui-primitives', 'lib', 'index.js'),
    join(CHECKOUT, 'packages', 'client', 'ui-primitives', 'lib', 'index.js'),
    join(CHECKOUT, 'node_modules', '@deepseek-ai', 'dsh-client-ui-primitives', 'lib', 'index.js'),
  ].find(candidate => existsSync(candidate));
}

const reactDir = findPackage('react');
const reactDomDir = findPackage('react-dom');
const artifact = primitivesArtifact();
const happyDomDir = findPackage('happy-dom');
const ready = reactDir !== undefined && reactDomDir !== undefined && artifact !== undefined;

/**
 * A require rooted at a package that can actually resolve `names`.
 *
 * `findPackage('react')` returns a directory where REACT resolves — it does not
 * promise that react's SIBLINGS do. On this machine it returns a junction into
 * the checkout's nested node_modules, and requiring `happy-dom` from there walks
 * up a tree that has no happy-dom and no .pnpm store, so the interaction tests
 * died with MODULE_NOT_FOUND while happy-dom sat resolvable from the repo root.
 *
 * So each package gets its own root, and only the roots that resolve everything
 * asked of them are eligible.
 */
function requireRootFor(names) {
  const candidates = [];
  for (const name of names) {
    const dir = findPackage(name);
    if (dir !== undefined) candidates.push(createRequire(join(dir, 'package.json')));
  }
  // The repo's own node_modules is the fallback anchor: it resolves whatever the
  // project installed directly, including a devDependency-only DOM library.
  candidates.push(createRequire(join(ROOT, 'package.json')));
  for (const req of candidates) {
    try {
      for (const name of names) req.resolve(name);
      return req;
    } catch {
      // Try the next anchor.
    }
  }
  return undefined;
}

const domReq = requireRootFor(['react', 'react-dom/client', 'happy-dom']);
// Interaction tests need a real DOM; a static render does not.
const domReady = ready && domReq !== undefined;

/** Load the real React pair once, the way a Node consumer would. */
function loadReact() {
  const req = createRequire(join(reactDir, 'index.js'));
  return { React: req('react'), server: req('react-dom/server') };
}

/**
 * A DOM with the real React pair, for tests that must CLICK something.
 *
 * The globals are installed BEFORE `react-dom/client` is required, because
 * React decides `canUseDOM` at require time: with the globals arriving later,
 * every synthetic event is silently dropped and the assertions pass vacuously.
 */
let domGlobalsInstalled = false;
function loadDom() {
  const req = domReq;
  if (!domGlobalsInstalled) {
    const { Window } = req('happy-dom');
    const window = new Window({ url: 'http://localhost/' });
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.navigator = window.navigator;
    globalThis.HTMLElement = window.HTMLElement;
    globalThis.Element = window.Element;
    globalThis.Node = window.Node;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    domGlobalsInstalled = true;
  }
  const React = req('react');
  return { React, ReactDOM: req('react-dom/client'), act: React.act };
}

/** The host's real export names (DSH 0.3 client.js CJS or 0.2 index.js ESM). */
function hostExportNames() {
  const source = readFileSync(artifact, 'utf8');
  const cjsNames = new Set();
  for (const match of source.matchAll(/\bexports\.([A-Za-z_$][A-Za-z0-9_$]*)\s*=/g)) {
    cjsNames.add(match[1]);
  }
  if (cjsNames.size > 0) return cjsNames;
  const declaration = /^export \{([\s\S]*?)\};?\s*$/m.exec(source);
  assert.ok(declaration, 'could not parse the host primitives export list');
  return new Set(declaration[1].split(',').map(entry => entry.trim().split(/\s+as\s+/).pop().trim()).filter(Boolean));
}

/** Load the bundle against a primitives stub holding only the host's real names. */
function loadBundle(React, { activeTab } = {}) {
  const names = hostExportNames();
  const source = readFileSync(BUNDLE, 'utf8');
  const stub = {};
  for (const match of source.matchAll(/\b(Icon[A-Za-z0-9]*(?:Regular|Medium))\b/g)) {
    stub[match[1]] = props => React.createElement('span', { 'data-atom': match[1] }, props?.children ?? null);
  }
  for (const atom of ['Button', 'Tag', 'StateDot', 'Modal', 'Input', 'Menu', 'Tooltip']) {
    stub[atom] = atom === 'Tooltip'
      ? props => props?.children ?? null
      : atom === 'Menu'
      // The menu's ITEMS are rendered too, not dropped. A real Menu portals them
      // on open; the stub is closed, so without this the labels a menu offers
      // are unreadable here and a menu that lost a row would look identical to
      // one that kept it.
      ? props => {
          const renderEntry = entry => (
            entry.type === 'separator'
              ? React.createElement('span', { key: entry.id, 'data-menu-sep': entry.id })
              : entry.type === 'label'
                ? React.createElement('span', { key: entry.id, 'data-menu-label': entry.id }, entry.text)
                : React.createElement(React.Fragment, { key: entry.id },
                    React.createElement('button', {
                      type: 'button',
                      'data-menu-item': entry.id,
                      ...(entry.disabled === true ? { disabled: true } : {}),
                      ...(Array.isArray(entry.submenu) && entry.submenu.length > 0 ? { 'data-has-submenu': 'true' } : {}),
                      onClick: () => {
                        if (entry.disabled === true) return;
                        if (Array.isArray(entry.submenu) && entry.submenu.length > 0) return;
                        props?.onSelect?.(entry.id);
                      },
                    }, entry.label),
                    Array.isArray(entry.submenu) && entry.submenu.length > 0
                      ? React.createElement('span', { 'data-menu-submenu': entry.id }, entry.submenu.map(renderEntry))
                      : null)
          );
          return React.createElement('span', {
            'data-atom': atom,
            ...(props?.selectedId ? { 'data-menu-selected': props.selectedId } : {}),
          },
            props?.anchor ?? null,
            props?.search
              ? React.createElement('input', {
                  type: 'search',
                  'data-menu-search': 'true',
                  value: props.search.value ?? '',
                  placeholder: props.search.label ?? '',
                  onChange: event => props.search.onChange?.(event.target.value),
                })
              : null,
            (props?.items ?? []).map(renderEntry),
            Array.isArray(props?.footer) && props.footer.length > 0
              ? React.createElement('span', { 'data-menu-footer': 'true' }, props.footer.map(renderEntry))
              : null);
        }
      // Modal must render its FOOTER (where Save lives) and Button must be a real
      // clickable element: a stub that drops the control under test would make
      // the interaction tests pass vacuously.
      : atom === 'Modal'
        ? props => (props?.open === false ? null : React.createElement('span', { 'data-atom': atom },
            props?.children ?? null, props?.footer ?? null))
        : atom === 'Button'
          ? props => React.createElement('button', {
              type: 'button',
              'data-atom': atom,
              onClick: props?.onClick,
              // `disabled` is carried through: whether a confirm button can be
              // pressed is itself under test, and a stub that dropped it would
              // report every dialog as ready to submit.
              ...(props?.disabled === true ? { disabled: true } : {}),
            }, props?.children ?? null)
          : atom === 'Input'
            ? props => React.createElement('input', {
                id: props?.id,
                className: props?.className,
                value: props?.value ?? '',
                placeholder: props?.placeholder,
                'aria-label': props?.['aria-label'],
                maxLength: props?.maxLength,
                onChange: props?.onChange ?? (() => {}),
              })
          : props => React.createElement('span', { 'data-atom': atom }, props?.children ?? null);
  }
  // Names the host does not export remain absent, which is what makes a stale
  // rename throw here exactly as it does in the browser.
  for (const name of Object.keys(stub)) if (!names.has(name)) delete stub[name];

  const storage = new Map();
  if (activeTab !== undefined) storage.set('dsh-loom:active-tab', activeTab);
  const localStorage = {
    getItem: key => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => { storage.set(key, String(value)); },
  };
  const fakeRequire = spec => {
    if (spec === 'react') return React;
    if (spec === '@deepseek-ai/dsh-client-ui-primitives') return stub;
    throw new Error(`unexpected require: ${spec}`);
  };
  let registration;
  const sandbox = {
    window: { __ModuleLoader__: { load: r => { registration = r; } }, localStorage },
    require: fakeRequire,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'client.js' });
  assert.ok(registration, 'the bundle must register through __ModuleLoader__.load');
  return registration.factory(fakeRequire);
}

/** The host's live shapes, with one folder claimed by one project. */
const SNAPSHOT = {
  items: [{ workspaceId: 'ws-a', path: '/repo/app', title: 'ws-a', sessionIds: ['blank', 'old'] }],
  archivedSessionIds: [],
  phase: 'ready',
  state: 'ready',
};
const SESSIONS = {
  ids: ['blank', 'old'],
  byId: {
    // The provisional New Session row: `blank`, retained by the main view.
    blank: { id: 'blank', displayTitle: '新会话', running: false, blank: true, updatedAt: 300, retainedBy: { mainView: 1 } },
    old: { id: 'old', displayTitle: '重构解析器', running: false, blank: false, updatedAt: 200, retainedBy: {} },
  },
  phase: 'ready',
};

const NOOP = () => {};

test('new-session preview names the writable folder and groups empty results by folder', t => {
  if (!ready) return t.skip('React or DSH primitives build unavailable');
  const { React, server } = loadReact();
  const { PreflightPanel } = loadBundle(React);
  const plan = buildContextPlan({
    project: { title: 'ai阿宝', members: [{ workspaceId: 'opaque-a' }, { workspaceId: 'opaque-b' }] },
    pathsByWorkspaceId: { 'opaque-a': 'D:/work/code', 'opaque-b': 'D:/work/tools' },
    namesByWorkspaceId: { 'opaque-a': '项目代码', 'opaque-b': '公共工具' },
    activeWorkspaceId: 'opaque-a',
    sandboxMode: 'workspace-write',
  });
  const labels = {
    startFolder: '起点目录',
    startFolderBadge: '默认起点',
    preflightWriteCounts: '可写 {writable} · 只读 {readonly}',
    preflightTabFolders: '文件夹',
    preflightTabSkills: '技能',
    preflightTabRules: '规则',
    folderSkillCount: '{count} 技能',
    folderRuleCount: '{count} 规则',
    writable: '可写',
    readonly: '只读',
  };
  const html = server.renderToStaticMarkup(React.createElement(PreflightPanel, {
    plan, t: key => labels[key] ?? key, onRefresh: NOOP,
  }));
  assert.match(html, /起点目录:[\s\S]*?项目代码/);
  assert.match(html, /可写 \{writable\} · 只读 \{readonly\}|可写 1 · 只读 1/);
  assert.equal((html.match(/role="tab"/g) ?? []).length, 3, 'renders 3 preflight tabs');
  assert.equal((html.match(/<li /g) ?? []).length, 2, 'lists both member folders');
  assert.match(html, /<strong>项目代码<\/strong>[\s\S]*?默认起点[\s\S]*?可写/);
  assert.match(html, /<strong>公共工具<\/strong>[\s\S]*?只读/);
  assert.doesNotMatch(html, /opaque-[ab]|folderProblems/);
});

/**
 * Compare only the ids.
 *
 * `saved.members` is built inside the `vm` sandbox, so its Array prototype is a
 * different realm's: `assert.deepEqual` reports "same structure but not
 * reference-equal" for identical contents. Copying through JSON puts both sides
 * in this realm and keeps the assertion meaningful.
 */
const memberIds = saved => JSON.parse(JSON.stringify(saved.members.map(m => m.workspaceId)));

/** Render `LoomSidebar` with every prop known, so no effect has to run. */
function renderSidebar({
  projects, sessions = SESSIONS, snapshot = SNAPSHOT, sessionBindings, panelActive = false,
  activeTab, chatsCwd = undefined, chatMode = 'scratch', onNewChat = NOOP, onSetChatsCwd = NOOP, onMigrateSession = NOOP,
}) {
  const { React, server } = loadReact();
  const loom = loadBundle(React, { activeTab });
  const element = React.createElement(loom.LoomSidebar, {
    projects, snapshot, sessionState: sessions, sessionBindings, panelActive, t: key => key,
    onOpenSession: NOOP, onStartSession: NOOP, onNewProject: NOOP, onEditProject: NOOP,
    onDeleteProject: NOOP, onPreflightProject: NOOP, onRenameSession: NOOP, onForkSession: NOOP,
    onArchiveSession: NOOP, onMigrateSession,
    onRenameWorkspace: NOOP, onDeleteWorkspace: NOOP,
    chatsCwd, chatMode, onNewChat, onSetChatsCwd,
  });
  return server.renderToStaticMarkup(element);
}

const CLAIMING_PROJECT = {
  id: 'p1', title: 'example-project', members: [{ workspaceId: 'ws-a', role: 'readonly' }],
};

test('the shipped bundle registers and its sidebar renders the three tabs', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  const html = renderSidebar({ projects: [] });
  for (const section of ['sectionRecent', 'sectionProjects', 'sectionChats']) {
    assert.ok(html.includes(section), `${section} must render`);
  }
  assert.ok(!html.includes('sectionWorkspaces'), 'workspaces tab must not be rendered');
});

test('the provisional New Session row renders for the retained session', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  // Regression: `sessionState.current` never existed, so this row was filtered
  // out of every section while the registration still reported success.
  const html = renderSidebar({ projects: [] });
  assert.ok(html.includes('新会话'), 'the blank session the main view retains must be visible');
});

test('a selected main panel clears the highlight but keeps the row', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  // The host's guard covers the HIGHLIGHT only: `tree.ts:340` feeds visibility
  // from the unguarded `mainSessionId`, so the New Session row survives an open
  // panel. Deleting it was a regression introduced while adding the guard.
  const closed = renderSidebar({ projects: [], panelActive: false });
  const open = renderSidebar({ projects: [], panelActive: true });

  assert.ok(closed.includes('loom-row-current'), 'with no panel the current row is highlighted');
  assert.ok(!open.includes('loom-row-current'), 'with a panel open nothing is highlighted');
  assert.ok(open.includes('新会话'), 'but the provisional New Session row is still listed');
});

test('a claimed folder with explicit standalone sessions stays visible with standaloneBadge', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  const sessions = {
    ids: ['proj-s', 'solo-s'],
    byId: {
      'proj-s': { id: 'proj-s', displayTitle: '项目会话', running: false, blank: false, updatedAt: Date.now() },
      'solo-s': { id: 'solo-s', displayTitle: '独立会话', running: false, blank: false, updatedAt: Date.now() - 1000 },
    },
    phase: 'ready',
  };
  const snapshot = {
    items: [{ workspaceId: 'ws-a', path: '/repo/app', title: 'ws-a', sessionIds: ['proj-s', 'solo-s'] }],
    archivedSessionIds: [],
    phase: 'ready',
    state: 'ready',
  };
  const html = renderSidebar({
    projects: [CLAIMING_PROJECT],
    snapshot,
    sessions,
    sessionBindings: { 'solo-s': { projectId: null, boundAt: 1 } },
  });
  assert.ok(html.includes('loom-group-project'), 'claiming project renders as formal project');
  assert.ok(html.includes('loom-group-workspace'), 'standalone row remains visible for explicit null binding');
  assert.ok(html.includes('loom-standalone-badge'), 'standalone row carries the standalone badge');
  assert.ok(html.includes('standaloneBadge'), 'standalone badge renders its label');
});

test('a claimed folder with no standalone sessions does not repeat sessions under projects tab', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  const html = renderSidebar({ projects: [CLAIMING_PROJECT] });

  const rows = html.match(/class="loom-row[^"]*"[^>]*title="[^"]*"/g) ?? [];
  const sessionRows = rows.filter(row => row.includes('重构解析器'));
  assert.equal(sessionRows.length, 1,
    'the session must appear as exactly one row, under the claiming project');
  assert.ok(html.includes('loom-group-project'), 'formal project group renders');
  assert.ok(!html.includes('loom-group-workspace'),
    'a claimed folder with zero standalone sessions is omitted from the projects tab');
});

test('an unclaimed folder still lists its own sessions and collapses when inactive', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  const activeHtml = renderSidebar({ projects: [] });
  assert.ok(activeHtml.includes('重构解析器'), 'nothing claims ws-a, so its active session is listed under the folder');
  assert.ok(activeHtml.includes('loom-group-workspace'), 'unclaimed active folder renders as workspace row');
  assert.ok(!activeHtml.includes('loom-standalone-badge'), 'unclaimed folder has no standalone badge');

  const staleTs = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const staleHtml = renderSidebar({
    projects: [],
    snapshot: {
      items: [{ workspaceId: 'ws-stale', path: '/repo/stale', title: 'stale-folder', sessionIds: ['stale-1'] }],
      archivedSessionIds: [],
      phase: 'ready',
      state: 'ready',
    },
    sessions: {
      ids: ['stale-1'],
      byId: {
        'stale-1': { id: 'stale-1', displayTitle: '旧会话', running: false, blank: false, updatedAt: staleTs },
      },
      phase: 'ready',
    },
  });
  assert.ok(staleHtml.includes('inactiveFolders'), 'stale unclaimed folder collapses into inactiveFolders toggle');
  assert.ok(staleHtml.includes('loom-inactive-toggle'), 'renders borderless inactive toggle');
  assert.ok(!staleHtml.includes('stale-folder'), 'collapsed inactive folder stays hidden until expanded');
});

test('an empty project still appears in its section', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  // Same row-filtering bug as the claimed folder: a project with no sessions yet
  // is still a project the user made, and must not vanish from 项目.
  const html = renderSidebar({ projects: [{ id: 'empty', title: 'empty-project', members: [] }] });
  assert.ok(html.includes('empty-project'), 'a project with no sessions must still be listed');
});

test('the shipped bundle references no primitives name the host lacks', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  // The icon rename (0.1.7) turned every size-suffixed icon into `undefined`,
  // and `React.createElement(undefined)` throws — which abdicates the slot entry.
  const names = hostExportNames();
  const source = readFileSync(BUNDLE, 'utf8');
  const referenced = new Set();
  for (const match of source.matchAll(/\b(Icon[A-Za-z0-9]*(?:Regular|Medium))\b/g)) referenced.add(match[1]);
  const stale = [...referenced].filter(name => !names.has(name));
  assert.deepEqual(stale, [], `the bundle uses names the host does not export: ${stale.join(', ')}`);
});

/*
 * The project editor. Both properties here were violated on every save, and
 * neither is visible to a host-side or pure-core test — the damage happened in
 * the component's own member list before the core ever saw it.
 */
function renderEditor({ project, workspaces }) {
  const { React, server } = loadReact();
  const loom = loadBundle(React);
  const element = React.createElement(loom.ProjectEditor, {
    project, workspaces, t: key => key,
    onSave: () => {}, onClose: () => {},
  });
  return server.renderToStaticMarkup(element);
}

/**
 * Mount the editor in a DOM and return what Save actually hands to `onSave`.
 *
 * A static render cannot do this: `save()` reads component state and is only
 * reachable through the Save button's click handler. Without this test the R3
 * fix is covered only at the CORE level (`mergeMembers`), so the WIRING — the
 * single line that calls it — could be inverted or replaced with a pruning
 * filter and every test would still pass.
 */
function savedMembers({ project, workspaces, add = [], remove = [] }) {
  const { React, ReactDOM, act } = loadDom();

  const loom = loadBundle(React);
  let saved;
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  act(() => {
    root.render(React.createElement(loom.ProjectEditor, {
      project, workspaces, t: key => key,
      onSave: value => { saved = value; },
      onClose: () => {},
    }));
  });

  for (const workspaceId of remove) {
    const removeButton = container.querySelector(`button[data-remove-member="${workspaceId}"]`);
    assert.ok(removeButton !== null, `remove button for ${workspaceId} must exist`);
    act(() => { removeButton.click(); });
  }
  if (add.length > 0) {
    const toggle = container.querySelector('.loom-reuse-toggle');
    assert.ok(toggle !== null, 'collapsed reuse shortcut must exist when adding existing folders');
    act(() => { toggle.click(); });
    for (const workspaceId of add) {
      const reuseButton = container.querySelector(`button[data-reuse-workspace="${workspaceId}"]`);
      assert.ok(reuseButton !== null, `reuse row for ${workspaceId} must exist`);
      act(() => { reuseButton.click(); });
    }
  }
  const saveButton = [...container.querySelectorAll('button')]
    .find(button => button.textContent === 'save');
  act(() => { saveButton.click(); });

  act(() => { root.unmount(); });
  container.remove();
  return saved;
}

test('saving an edited project keeps every role and every unresolved member', t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  // THE end-to-end R3 proof: click Save and inspect the payload. The editor's
  // membership list must come from the manifest rule, not from the live registry
  // — deriving it from the registry promoted every readonly folder and deleted
  // any member the registry could not resolve, both silently.
  const saved = savedMembers({
    project: {
      id: 'p1', title: 'P',
      members: [
        { workspaceId: 'ws-ro', role: 'readonly', note: 'schema source' },
        { workspaceId: 'ws-gone', role: 'readonly' },
      ],
    },
    // 'ws-gone' deliberately absent: the registry cannot resolve it right now.
    workspaces: [{ workspaceId: 'ws-ro', title: 'ws-ro', path: '/repo/ro' }],
  });

  assert.equal(saved.title, 'P');
  assert.deepEqual(memberIds(saved), ['ws-ro', 'ws-gone'],
    'an unresolvable member must survive a save, not be pruned');
  assert.equal(saved.members[0].role, 'readonly', 'and the role the user recorded must not be rewritten');
  assert.equal(saved.members[0].note, 'schema source', 'nor the note');
  assert.equal(saved.members[1].role, 'readonly');
  assert.equal(saved.defaultWorkspaceId, 'ws-ro', 'the starting folder must still be a member');
});

test('removing a folder in the editor is what removes it', t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  const saved = savedMembers({
    project: {
      id: 'p1', title: 'P',
      members: [{ workspaceId: 'ws-keep', role: 'writable' }, { workspaceId: 'ws-drop', role: 'writable' }],
    },
    workspaces: [
      { workspaceId: 'ws-keep', title: 'ws-keep', path: '/repo/keep' },
      { workspaceId: 'ws-drop', title: 'ws-drop', path: '/repo/drop' },
    ],
    remove: ['ws-drop'],
  });

  assert.deepEqual(memberIds(saved), ['ws-keep']);
});

test('a folder added in the editor joins the project as writable', t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  const saved = savedMembers({
    project: { id: 'p1', title: 'P', members: [{ workspaceId: 'ws-a', role: 'readonly' }] },
    workspaces: [
      { workspaceId: 'ws-a', title: 'ws-a', path: '/repo/a' },
      { workspaceId: 'ws-new', title: 'ws-new', path: '/repo/new' },
    ],
    add: ['ws-new'],
  });

  const byId = new Map(saved.members.map(m => [m.workspaceId, m.role]));
  assert.equal(byId.get('ws-new'), 'writable', 'a newly added member defaults to writable');
  assert.equal(byId.get('ws-a'), 'readonly', 'and the existing member keeps its role');
});

test('the editor lists a member the registry cannot resolve', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  // Rendering only resolvable workspaces hid these members from the dialog, so
  // the sole way to touch one was to save and silently lose it.
  const html = renderEditor({
    project: { id: 'p1', title: 'P', members: [{ workspaceId: 'ws-gone', role: 'readonly' }] },
    workspaces: [{ workspaceId: 'ws-live', title: 'ws-live', path: '/repo/live' }],
  });

  assert.ok(html.includes('ws-gone'), 'an unresolved member must still be listed');
  assert.match(html, /loom-pick-missing/, 'and marked so the user knows it cannot be reached');
  assert.ok(html.includes('missingHint'), 'with the reason, not just a blank path');
});

test('the editor reports each member role instead of rewriting it', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  // The role is the recorded reason a folder is in the project; writing
  // `'writable'` unconditionally promoted every readonly member on save.
  const html = renderEditor({
    project: {
      id: 'p1', title: 'P',
      members: [{ workspaceId: 'ws-ro', role: 'readonly' }, { workspaceId: 'ws-rw', role: 'writable' }],
    },
    workspaces: [
      { workspaceId: 'ws-ro', title: 'ws-ro', path: '/repo/ro' },
      { workspaceId: 'ws-rw', title: 'ws-rw', path: '/repo/rw' },
    ],
  });

  assert.match(html, /loom-pick-role[^>]*>readonly</, 'a readonly member must be shown as readonly');
  assert.match(html, /loom-pick-role[^>]*>writable</, 'and a writable one as writable');
});

test('the editor hides unselected pool folders behind the collapsed quick-add shortcut', t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  const { React, ReactDOM, act } = loadDom();
  const loom = loadBundle(React);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  try {
    act(() => {
      root.render(React.createElement(loom.ProjectEditor, {
        project: { id: 'p1', title: 'P', members: [{ workspaceId: 'ws-member', role: 'readonly' }] },
        workspaces: [
          { workspaceId: 'ws-member', title: 'ws-member', path: '/repo/member' },
          { workspaceId: 'ws-available', title: 'ws-available', path: '/repo/available' },
        ],
        onSave: () => {},
        onClose: () => {},
        t: key => key,
      }));
    });

    assert.equal(container.querySelectorAll('.loom-pick').length, 1,
      'main list shows only currently selected members');
    assert.ok(container.innerHTML.includes('ws-member'), 'existing member stays listed');
    assert.ok(!container.innerHTML.includes('ws-available'),
      'unselected pool folder stays collapsed until quick-add is expanded');
    assert.ok(!container.innerHTML.includes('writable'),
      'no role label is rendered for unselected pool folders');

    const toggle = container.querySelector('.loom-reuse-toggle');
    assert.ok(toggle !== null, 'collapsed reuse shortcut renders when pool has unused folders');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    act(() => { toggle.click(); });

    const reuseRow = container.querySelector('button[data-reuse-workspace="ws-available"]');
    assert.ok(reuseRow !== null, 'expanding quick-add reveals unused pool folders');
    assert.ok(!reuseRow.textContent.includes('writable'),
      'quick-add rows show title and path only, with no role label');
  } finally {
    act(() => { root.unmount(); });
    container.remove();
  }
});

test('the bundle under test is the one this repository builds', () => {
  // Guards the same invariant the CI `bundle-freshness` job does, locally.
  assert.ok(existsSync(BUNDLE), 'dist/client.js is committed and must exist');
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.exports['./client'], './dist/client.js', 'the client export points at this bundle');
  assert.ok(resolve(BUNDLE).startsWith(resolve(ROOT)), 'and it lives in this repository');
});

/* ------------------------------------------------------------------ *
 * 聊天: an entry point of its own
 * ------------------------------------------------------------------ */

/**
 * Render the active tab panels for `projects` and `chats` in order.
 */
function sectionBands(opts) {
  return [
    renderSidebar({ ...opts, activeTab: 'projects' }),
    renderSidebar({ ...opts, activeTab: 'chats' }),
  ];
}

test('the 项目, 聊天, and 最近 tabs expose context-aware Manage menus in Row 3 with no 4th bar', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  const [projects, chats] = sectionBands({ projects: [] });
  const recent = renderSidebar({ projects: [], activeTab: 'recent' });

  for (const [name, band, expectedLabel] of [
    ['项目', projects, 'manageProjects'],
    ['聊天', chats, 'manageChats'],
    ['最近', recent, 'manageRecent'],
  ]) {
    assert.ok(!band.includes('loom-tab-bar'), `${name} must not render the redundant 4th bar`);
    assert.ok(band.includes('loom-tabs-row'), `${name} renders the Row 3 tabs+Manage grid`);
    assert.ok(band.includes('loom-tab-thumb'), `${name} renders the GPU sliding tab thumb`);
    assert.ok(band.includes('loom-manage-btn'), `${name} renders the Manage gear tile`);
    assert.match(band, new RegExp(`aria-label="${expectedLabel}"`), `${name} Manage tile uses context-aware aria-label`);
  }
  assert.match(projects, /data-menu-item="newProject"/);
  assert.match(projects, /data-menu-item="organize"/);
  assert.match(projects, /data-menu-item="manageFolders"/);
  assert.match(projects, /data-menu-item="toggleCollapseAll"/);
  assert.match(chats, /data-menu-item="newChat"/);
  assert.match(recent, /data-menu-item="togglePinnedOnly"/);
  assert.match(recent, /data-menu-item="resetFilters"/);
  assert.match(recent, /data-menu-item="newProject"/);
  assert.match(recent, /data-menu-item="manageFolders"/);
  assert.match(recent, /data-menu-item="manageTemp"/);
});

test('Row 3 Manage gear tile stays visible at rest without :hover or .loom-actions', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  const styles = readFileSync(join(ROOT, 'src', 'client.cjs'), 'utf8');
  const rule = /\.loom-tile-btn\s*\{([^}]*)\}/.exec(styles);
  assert.ok(rule !== null, 'the unified right-rail tile needs a rule of its own');
  assert.doesNotMatch(rule[1], /display:\s*none/, 'and it must not be hidden at rest');

  const [, chats] = sectionBands({ projects: [] });
  assert.doesNotMatch(chats, /class="[^"]*loom-actions[^"]*loom-manage-btn/,
    'the Manage tile must not reuse the row-hover class');
  assert.match(chats, /loom-tile-btn loom-manage-btn/);
});

test('the 聊天 band states where a new chat will start in scratch and fixed modes', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  const [, scratch] = sectionBands({ projects: [] });
  assert.match(scratch, /chatDefaultSandboxRoot/, 'default scratch mode reports the isolated root');

  const [, unset] = sectionBands({ projects: [], chatMode: 'fixed' });
  assert.match(unset, /chatsFolderHint/, 'fixed mode with no folder explains the pick step');

  const [, set] = sectionBands({ projects: [], chatMode: 'fixed', chatsCwd: 'D:\\work\\chat' });
  assert.ok(set.includes('D:\\work\\chat'), 'with a folder chosen the band names it');
  assert.doesNotMatch(set, /chatsFolderHint/, 'and stops asking the user to pick one');
});

test('the 聊天 band menu exposes P5 storage actions and fixed-mode folder actions', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  const [, scratch] = sectionBands({ projects: [] });
  assert.match(scratch, /data-menu-item="changeStorage"/);
  assert.match(scratch, /data-menu-item="manageTemp"/);
  assert.match(scratch, /data-menu-item="toggleMode"/);
  assert.doesNotMatch(scratch, /data-menu-item="set"/, 'fixed-folder items stay hidden in scratch mode');

  const [, unset] = sectionBands({ projects: [], chatMode: 'fixed' });
  assert.match(unset, /data-menu-item="set"/, 'setting is available in fixed mode');
  assert.doesNotMatch(unset, /data-menu-item="clear"/, 'there is nothing to clear yet');

  const [, set] = sectionBands({ projects: [], chatMode: 'fixed', chatsCwd: '/work/chat' });
  assert.match(set, /data-menu-item="set"/, 'setting stays available');
  assert.match(set, /data-menu-item="clear"/, 'and clearing appears once a folder is set');
});

test('the Manage tile does not hide inside :hover or .loom-actions on chats tab', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  const styles = readFileSync(join(ROOT, 'src', 'client.cjs'), 'utf8');
  const rule = /\.loom-tabs-row\s*\{([^}]*)\}/.exec(styles);
  assert.ok(rule !== null, 'the Row 3 tabs+Manage container needs a rule of its own');
  assert.doesNotMatch(rule[1], /display:\s*none/, 'and it must not be hidden at rest');

  const [, chats] = sectionBands({ projects: [] });
  assert.match(chats, /aria-label="manageChats"/);
  assert.match(chats, /data-menu-item="newChat"/);
});

/* ------------------------------------------------------------------ *
 * The session row's migration verb
 * ------------------------------------------------------------------ */

test('every session row offers the migration verb', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  // The row menu is built as data, so the verb is present in the markup even
  // before the menu opens. What matters is that the row carries it at all.
  const html = renderSidebar({ projects: [] });
  assert.ok(html.includes('sessionActions'), 'the row still owns its menu');
  const source = readFileSync(BUNDLE, 'utf8');
  assert.ok(source.includes("id: 'migrate'") || source.includes('"migrate"'),
    'the row menu must carry a migrate entry');
});

test('a session row routes the migration verb to its handler', t => {
  if (!ready) return t.skip('react / react-dom / DSH checkout unavailable');
  // Render-level: the handler must reach the row, or clicking the verb would
  // call nothing. `SessionRow` receives `onMigrate` from BOTH section call
  // sites, so this asserts the prop is threaded rather than optional.
  const source = readFileSync(BUNDLE, 'utf8');
  assert.match(source, /onMigrate/, 'the row must receive the migration handler');
  assert.match(source, /onMigrate:\s*onMigrateSession|onMigrate,/,
    'and both the group call site and the chat call site must pass it');
});

/**
 * Render `MigrateModal` through its REAL effect, with a bridge that answers.
 *
 * Not a static render with an injected plan: the dialog's whole job is to ask
 * the host what a move would do and then report the answer, so stubbing the
 * effect away would test a component that never runs. The plan arrives from the
 * fake bridge exactly as it does from the host.
 */
async function renderMigrate({ plan, candidates = MIGRATE_SNAPSHOT }) {
  const { React, ReactDOM, act } = loadDom();
  const loom = loadBundle(React);

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  const bridge = {
    planMigration: async () => ({ plan }),
    migrateSession: async () => { throw new Error('confirm is not exercised here'); },
  };

  await act(async () => {
    root.render(React.createElement(loom.MigrateModal, {
      sessionId: 'old',
      sessionTitle: 'a conversation',
      snapshot: candidates,
      bridge,
      t: key => key,
      onClose: () => {},
      onDone: () => {},
      onArchive: () => {},
    }));
  });
  const html = container.innerHTML;
  await act(async () => { root.unmount(); });
  container.remove();
  return html;
}

/** Two folders, so a migration target exists that is not the source. */
const MIGRATE_SNAPSHOT = {
  items: [
    { workspaceId: 'ws-a', path: '/repo/alpha', title: 'alpha', sessionIds: ['old'] },
    { workspaceId: 'ws-b', path: '/repo/beta', title: 'beta', sessionIds: [] },
  ],
  archivedSessionIds: [],
};

test('the migration dialog states what a move will and will not do', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  // The dialog is what makes "move" honest: DSH cannot rewrite a session's
  // folder, so the host copies the history and the original is archived. Each
  // of those facts is a promise in the rendered body, not a footnote.
  const html = await renderMigrate({
    plan: { available: true, copiedEvents: 12, droppedEvents: 3, sameFolder: false, title: 'beta' },
  });

  assert.match(html, /migrateWillCopy/, 'it says how much history is copied');
  assert.match(html, /migrateWillDrop/, 'and how much is left behind');
  assert.match(html, /migrateKeepsSource/, 'it says the original is archived, not deleted');
  assert.match(html, /migrateNotBranch/, 'it says the copy is not a branch');
  assert.match(html, /migrateContextFollows/, 'it says the context follows the new folder');
});

test('the migration dialog names its refusal instead of disabling silently', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  // A greyed-out button with no explanation is the failure mode this avoids.
  for (const [reason, key] of [
    ['session-running', 'migrateRunning'],
    ['no-completed-turn', 'migrateNoTurn'],
    ['same-workspace', 'migrateSame'],
  ]) {
    const html = await renderMigrate({
      plan: { available: false, reason, copiedEvents: 0, droppedEvents: 0, sameFolder: false, title: 'beta' },
    });
    assert.ok(html.includes(key), `${reason} must render as ${key}`);
    assert.match(html, /disabled/, 'and the confirm button must be disabled');
  }
});

test('the migration dialog hides the copy counts when it refuses', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  // "Copies 0 events" next to "this session has no history" is noise that reads
  // like a partial operation; a refusal shows the reason and nothing else.
  const html = await renderMigrate({
    plan: { available: false, reason: 'no-completed-turn', copiedEvents: 0, droppedEvents: 0, sameFolder: false, title: 'beta' },
  });
  assert.ok(!html.includes('migrateWillCopy'), 'a refusal must not advertise copy counts');
  assert.ok(!html.includes('migrateKeepsSource'), 'or the archive promise it will not honour');
});

test('the migration dialog offers only folders other than the source', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  // Moving into the folder it is already in is a refusal the host reports, and
  // offering it would waste the user's click. The source is `ws-a`.
  const html = await renderMigrate({
    plan: { available: true, copiedEvents: 1, droppedEvents: 0, sameFolder: false, title: 'beta' },
  });
  assert.ok(html.includes('ws-b'), 'the other folder is offered as a target');
  assert.ok(!html.includes('value="ws-a"'), 'the source folder is not offered as a target');
});

test('the migration dialog is disabled until a plan arrives', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  // Confirming before the host has answered would send the client's guess
  // instead of the plan the user was shown.
  const html = await renderMigrate({ plan: undefined });
  assert.match(html, /disabled/, 'with no plan the confirm button cannot be pressed');
  assert.ok(!html.includes('migrateWillCopy'), 'and nothing is promised yet');
});

test('a partly-attached result says so instead of describing the plan again', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  // The copy exists, but registering it in the target workspace failed. That
  // is a real outcome with a real consequence — it is listed anyway, because
  // its log lives in that folder — and it must NOT be reported by repeating
  // the plan's "context follows the new folder" line, which describes a
  // different thing entirely. That was the bug: the branch rendered the
  // written-plan sentence, so a failed attach read as a normal success.
  const { React, ReactDOM, act } = loadDom();
  const loom = loadBundle(React);

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  const Bound = loom.LoomSidebarHost({
    bridge: { getManifest: async () => ({ manifest: { projects: [] } }) },
    ctx: { effect: () => () => {}, get: () => undefined },
  });
  await act(async () => {
    root.render(React.createElement(Bound, {}));
  });
  await act(async () => { root.unmount(); });
  container.remove();

  // The message itself is asserted at the SOURCE level, because reaching the
  // result dialog requires a full migration round trip. What matters is that
  // the attach branch names its own key rather than borrowing the plan's.
  const client = readFileSync(join(ROOT, 'src', 'client.cjs'), 'utf8');
  const branch = /migrated\.attached === false\s*\n\s*&& h\([^)]*t\('([A-Za-z]+)'\)/.exec(client);
  assert.ok(branch !== null, 'the attach-failure branch must render a message');
  assert.equal(branch[1], 'migrateAttachFailed',
    'a failed attach needs its own sentence, not the plan\'s context line');
});

/* ------------------------------------------------------------------ *
 * P4 interactive flows: Commit-on-Save, modal stack guard, modals
 * ------------------------------------------------------------------ */

test('ProjectEditor stages picked folders until Save and cancels without side effects', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  const { React, ReactDOM, act } = loadDom();
  const loom = loadBundle(React);
  const createdPaths = [];
  let closed = 0;

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  try {
    act(() => {
      root.render(React.createElement(loom.ProjectEditor, {
        workspaces: [],
        onPickFolder: async () => ({ path: 'D:/work/new-dir' }),
        onCreateWorkspace: async path => {
          createdPaths.push(path);
          return { workspaceId: 'ws-created' };
        },
        onSave: () => ({ ok: true }),
        onClose: () => { closed += 1; },
        t: key => key,
      }));
    });

    const pickButton = [...container.querySelectorAll('button')]
      .find(button => button.textContent === 'addLocalFolder');
    assert.ok(pickButton !== undefined, 'empty state must render the local folder add button');

    await act(async () => {
      pickButton.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });

    assert.equal(container.querySelector('#loom-title').value, 'new-dir',
      'picking the first folder auto-fills the project title');
    assert.ok(container.innerHTML.includes('pendingFolderBadge'),
      'staged folder is marked as added on save');
    assert.deepEqual(createdPaths, [],
      'Commit-on-Save must not call onCreateWorkspace when picking');

    const cancelButton = [...container.querySelectorAll('button')]
      .find(button => button.textContent === 'cancel');
    act(() => { cancelButton.click(); });
    assert.equal(closed, 1);
    assert.deepEqual(createdPaths, [],
      'cancelling after picking must create zero workspaces');
  } finally {
    act(() => { root.unmount(); });
    container.remove();
  }
});

test('ProjectEditor commits staged folders, timestamps, and legacy bindings on Save', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  const { React, ReactDOM, act } = loadDom();
  const loom = loadBundle(React);
  const createdPaths = [];
  let savedProject;
  let savedAdoptIds;
  let closed = 0;

  const snapshot = {
    items: [{ workspaceId: 'ws-old', title: 'Old Folder', path: '/repo/old', sessionIds: ['s-legacy', 's-normal'] }],
    archivedSessionIds: [],
  };
  const sessionState = {
    ids: ['s-legacy', 's-normal'],
    byId: {
      's-legacy': { id: 's-legacy', cwd: '/repo/old' },
      's-normal': { id: 's-normal', cwd: '/repo/old' },
    },
  };
  const sessionBindings = { 's-legacy': { projectId: null, boundAt: 100 } };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  try {
    act(() => {
      root.render(React.createElement(loom.ProjectEditor, {
        workspaces: snapshot.items,
        snapshot,
        sessionState,
        sessionBindings,
        projects: [],
        onPickFolder: async () => ({ path: 'D:/work/fresh-dir' }),
        onCreateWorkspace: async path => {
          createdPaths.push(path);
          return { workspaceId: 'ws-fresh' };
        },
        onSave: async (proj, adoptIds) => {
          savedProject = proj;
          savedAdoptIds = adoptIds;
          return { ok: true };
        },
        onClose: () => { closed += 1; },
        t: key => key,
      }));
    });

    const reuseToggle = container.querySelector('.loom-reuse-toggle');
    assert.ok(reuseToggle !== null, 'collapsed reuse shortcut must render for existing unclaimed folders');
    assert.ok(!container.innerHTML.includes('Old Folder'),
      'unselected existing folder stays hidden in the collapsed quick-add shortcut');
    act(() => { reuseToggle.click(); });

    const oldRow = container.querySelector('button[data-reuse-workspace="ws-old"]');
    assert.ok(oldRow !== null, 'existing unclaimed folder row must render inside quick-add');
    act(() => { oldRow.click(); });

    assert.equal(container.querySelector('#loom-title').value, 'Old Folder',
      'adding the first folder auto-fills the empty project title');
    assert.ok(container.innerHTML.includes('adoptLegacySessions'),
      'legacy standalone sessions checkbox must appear for added unclaimed folder');
    const adoptBox = container.querySelector('.loom-adopt-row input[type="checkbox"]');
    assert.equal(adoptBox?.checked, true, 'legacy session adoption defaults to checked');

    const pickButton = [...container.querySelectorAll('button')]
      .find(button => button.textContent === 'addLocalFolder');
    await act(async () => {
      pickButton.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.deepEqual(createdPaths, [], 'staging a second folder must wait for Save');

    const saveButton = [...container.querySelectorAll('button')]
      .find(button => button.textContent === 'save');
    await act(async () => {
      saveButton.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });

    assert.deepEqual(createdPaths, ['D:/work/fresh-dir'],
      'Save calls onCreateWorkspace once for the staged folder');
    assert.equal(savedProject.title, 'Old Folder');
    assert.deepEqual(memberIds(savedProject), ['ws-old', 'ws-fresh'],
      'resolved workspaceId replaces pending tempId before onSave');
    assert.equal(typeof savedProject.createdAt, 'string');
    assert.ok(savedProject.createdAt.length > 0);
    assert.equal(typeof savedProject.updatedAt, 'string');
    assert.ok(savedProject.updatedAt.length > 0);
    assert.deepEqual(JSON.parse(JSON.stringify(savedAdoptIds)), ['s-legacy'],
      'only explicit projectId: null sessions are passed for adoption');
    assert.equal(closed, 1, 'dialog closes after successful save');
  } finally {
    act(() => { root.unmount(); });
    container.remove();
  }
});

test('ProjectEditor preserves form state while hidden behind FolderPickerModal', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  const { React, ReactDOM, act } = loadDom();
  const loom = loadBundle(React);
  const props = {
    workspaces: [],
    onPickFolder: async () => ({ path: 'D:/work/staged' }),
    onCreateWorkspace: async () => ({ workspaceId: 'ws-staged' }),
    onSave: () => ({ ok: true }),
    onClose: () => {},
    t: key => key,
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  try {
    act(() => { root.render(React.createElement(loom.ProjectEditor, { ...props, open: true })); });
    const pickButton = [...container.querySelectorAll('button')]
      .find(button => button.textContent === 'addLocalFolder');
    await act(async () => {
      pickButton.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.equal(container.querySelector('#loom-title').value, 'staged');

    act(() => { root.render(React.createElement(loom.ProjectEditor, { ...props, open: false })); });
    assert.equal(container.innerHTML, '', 'hidden ProjectEditor renders no modal while FolderPickerModal is open');

    act(() => { root.render(React.createElement(loom.ProjectEditor, { ...props, open: true })); });
    assert.equal(container.querySelector('#loom-title').value, 'staged',
      'auto-filled title survives open true -> false -> true');
    assert.ok(container.innerHTML.includes('pendingFolderBadge'),
      'staged pending folder survives open true -> false -> true');
  } finally {
    act(() => { root.unmount(); });
    container.remove();
  }
});

test('ManageFoldersModal shows status tags and clickable claiming project pills', t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  const { React, ReactDOM, act } = loadDom();
  const loom = loadBundle(React);
  let closed = 0;
  let jumped;

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  try {
    act(() => {
      root.render(React.createElement(loom.ManageFoldersModal, {
        snapshot: {
          items: [
            { workspaceId: 'ws-claimed', title: 'Repo A', path: '/repo/a', sessionIds: ['s1'] },
            { workspaceId: 'ws-bad', title: 'Dead Dir', path: '/repo/gone', status: 'missing', sessionIds: [] },
          ],
          archivedSessionIds: [],
        },
        projects: [
          { id: 'p1', title: 'Project Alpha', members: [{ workspaceId: 'ws-claimed', role: 'writable' }] },
        ],
        sessionState: { ids: ['s1'], byId: { s1: { id: 's1', cwd: '/repo/a' } } },
        onJumpToProject: proj => { jumped = proj; },
        onRenameWorkspace: () => {},
        onDeleteWorkspace: () => {},
        onClose: () => { closed += 1; },
        t: key => key,
      }));
    });

    const html = container.innerHTML;
    assert.ok(html.includes('folderStatusMissing'), 'missing status tag renders');
    assert.ok(html.includes('folderStatusUnclaimed'), 'unclaimed status tag renders');
    assert.ok(html.includes('folderStatusZeroSessions'), 'zero sessions status tag renders');
    assert.ok(html.includes('loom-claimed-pill'), 'claiming project pill renders');
    assert.ok(html.includes('Project Alpha'), 'claiming project title renders');

    const pill = container.querySelector('.loom-claimed-pill');
    act(() => { pill.click(); });
    assert.equal(closed, 1, 'clicking pill closes ManageFoldersModal');
    assert.equal(jumped?.id, 'p1', 'clicking pill jumps to the claiming project');
  } finally {
    act(() => { root.unmount(); });
    container.remove();
  }
});

test('QuickOrganizeModal lists unclaimed folders, toggles selection, and invokes batch convert', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  const { React, ReactDOM, act } = loadDom();
  const loom = loadBundle(React);
  let converted;

  const workspaces = [
    { workspaceId: 'ws-1', title: 'Newer', path: '/repo/newer', sessionIds: ['s1'] },
    { workspaceId: 'ws-2', title: 'Older', path: '/repo/older', sessionIds: ['s2'] },
    { workspaceId: 'ws-claimed', title: 'Claimed', path: '/repo/claimed', sessionIds: [] },
  ];
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  try {
    act(() => {
      root.render(React.createElement(loom.QuickOrganizeModal, {
        workspaces,
        projects: [{ id: 'p1', title: 'P1', members: [{ workspaceId: 'ws-claimed', role: 'writable' }] }],
        snapshot: { items: workspaces, archivedSessionIds: [] },
        sessionState: {
          ids: ['s1', 's2'],
          byId: {
            s1: { id: 's1', cwd: '/repo/newer', updatedAt: 2000 },
            s2: { id: 's2', cwd: '/repo/older', updatedAt: 1000 },
          },
        },
        sessionBindings: {},
        onConvertEach: async rows => {
          converted = rows.map(row => row.workspaceId);
          return { ok: true };
        },
        onMergeSelected: () => {},
        onClose: () => {},
        t: key => key,
      }));
    });

    assert.ok(container.innerHTML.includes('Newer'));
    assert.ok(container.innerHTML.includes('Older'));
    assert.ok(!container.innerHTML.includes('Claimed'), 'claimed folders must be excluded');

    const findButton = text => [...container.querySelectorAll('button')]
      .find(button => button.textContent === text);
    assert.equal(findButton('organizeConvertEach').disabled, false);
    assert.equal(findButton('organizeMergeIntoOne').disabled, false);

    act(() => { findButton('organizeSelectNone').click(); });
    assert.equal(findButton('organizeConvertEach').disabled, true, 'convert disabled when nothing selected');
    assert.equal(findButton('organizeMergeIntoOne').disabled, true, 'merge disabled when nothing selected');

    act(() => { findButton('organizeSelectAll').click(); });
    await act(async () => {
      findButton('organizeConvertEach').click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.deepEqual(JSON.parse(JSON.stringify(converted)), ['ws-1', 'ws-2'],
      'batch convert submits selected unclaimed folders sorted by latest activity desc');
  } finally {
    act(() => { root.unmount(); });
    container.remove();
  }
});

/* ------------------------------------------------------------------ *
 * P5 interactive flows: ChatStorageModal, GraduateChatModal, TempFiles
 * ------------------------------------------------------------------ */

test('ChatStorageModal handles overlap block, non-empty dsh-chats shortcut, and preflight bill', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  const { React, ReactDOM, act } = loadDom();
  const loom = loadBundle(React);
  const planCalls = [];
  let pickPath = 'D:/work/existing';

  const bridge = {
    planChatStorageMigration: async payload => {
      planCalls.push({ ...payload });
      if (payload.targetRoot === 'D:/repo/project') {
        return { valid: false, code: 'overlaps-workspace' };
      }
      if (!payload.createSubfolder) {
        return { valid: false, code: 'not-empty', suggestedSubfolder: 'D:/work/existing/dsh-chats' };
      }
      return {
        valid: true,
        sourceRoot: 'C:/Users/u/.dsh/chats/scratch',
        targetRoot: 'D:/work/existing/dsh-chats',
        activeCount: 2,
        activeBytes: 2048,
        archivedCount: 1,
        archivedBytes: 512,
        hasCaches: true,
        cacheBytes: 4096,
        runningCount: 1,
        noTurnCount: 0,
      };
    },
    migrateChatStorage: async () => ({
      migratedActive: 2, migratedArchived: 1, cleanedArchived: 0, freedBytes: 4096,
      targetRoot: 'D:/work/existing/dsh-chats', migratedSessions: [], skipped: [], failed: [],
    }),
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  const findButton = text => [...container.querySelectorAll('button')].find(b => b.textContent === text);
  try {
    act(() => {
      root.render(React.createElement(loom.ChatStorageModal, {
        currentRoot: 'C:/Users/u/.dsh/chats/scratch',
        onPickFolder: async () => ({ path: pickPath }),
        bridge,
        onMigrated: async () => {},
        onClose: () => {},
        t: key => (key === 'chatStorageSuggested' ? 'chatStorageSuggested:{path}' : key),
      }));
    });

    await act(async () => {
      findButton('chatStoragePick').click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.ok(container.innerHTML.includes('chatStorageNotEmpty'), 'non-empty warning renders');
    assert.ok(container.innerHTML.includes('D:/work/existing/dsh-chats'), 'suggested subfolder renders');
    assert.equal(findButton('chatStorageConfirm').disabled, true, 'confirm disabled on non-empty');

    await act(async () => {
      findButton('chatStorageUseSubfolder').click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.equal(planCalls.at(-1).createSubfolder, true, '1-click button re-plans with createSubfolder: true');
    assert.ok(container.innerHTML.includes('chatStoragePlanTitle'), 'preflight bill renders');
    assert.ok(container.innerHTML.includes('chatStorageOptMigrateActive'));
    assert.ok(container.innerHTML.includes('chatStorageOptSkipCaches'));
    assert.ok(container.innerHTML.includes('chatStorageOptCleanupArchived'));
    const checks = [...container.querySelectorAll('.loom-check-row input[type="checkbox"]')];
    assert.equal(checks[0].checked, true, 'migrateActive defaults to checked');
    assert.equal(checks[1].checked, true, 'skipCaches defaults to checked');
    assert.equal(checks[2].checked, false, 'cleanupArchived defaults to unchecked');
    assert.equal(findButton('chatStorageConfirm').disabled, false, 'confirm enabled on valid plan');

    pickPath = 'D:/repo/project';
    await act(async () => {
      findButton('chatStoragePick').click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.ok(container.innerHTML.includes('chatStorageErrorOverlap'), 'workspace overlap is hard-blocked');
    assert.equal(findButton('chatStorageConfirm').disabled, true, 'confirm disabled on overlap');
  } finally {
    act(() => { root.unmount(); });
    container.remove();
  }
});

test('GraduateChatModal supports all-readonly fallback, conflict rename, and default move', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  const { React, ReactDOM, act } = loadDom();
  const loom = loadBundle(React);
  let submitted;

  const projects = [
    { id: 'p-ro', title: 'ReadOnly Proj', members: [{ workspaceId: 'ws-ro', role: 'readonly' }] },
    { id: 'p-rw', title: 'Writable Proj', members: [{ workspaceId: 'ws-rw', role: 'writable' }] },
  ];
  const snapshot = {
    items: [
      { workspaceId: 'ws-ro', title: 'RO', path: '/repo/ro' },
      { workspaceId: 'ws-rw', title: 'RW', path: '/repo/rw' },
    ],
  };
  const bridge = {
    planChatGraduation: async () => ({
      sessionId: 'chat-1',
      sandboxPath: 'D:/dsh-chats/20261225-010000-ab12',
      sourceAgentPreset: 'chat',
      willUpgradePreset: true,
      files: [
        { relativePath: 'script.py', size: 120, conflict: true, renamedRelativePath: 'script-from-chat.py' },
        { relativePath: 'notes.md', size: 80, conflict: false },
      ],
      noiseSummary: { node_modules: { fileCount: 5, bytes: 50000 } },
      truncated: false,
    }),
    graduateChatToProject: async payload => {
      submitted = payload;
      return {
        newSessionId: 'proj-sess-1',
        sourceSessionId: 'chat-1',
        copiedFiles: [
          { from: 'D:/dsh-chats/20261225-010000-ab12/script.py', to: '/repo/rw/script-from-chat.py', relativePath: 'script-from-chat.py', renamed: true },
          { from: 'D:/dsh-chats/20261225-010000-ab12/notes.md', to: '/repo/rw/notes.md', relativePath: 'notes.md', renamed: false },
        ],
        skippedConflicts: [],
        cleanedSandbox: true,
      };
    },
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  const findButton = text => [...container.querySelectorAll('button')].find(b => b.textContent === text);
  try {
    await act(async () => {
      root.render(React.createElement(loom.GraduateChatModal, {
        sessionId: 'chat-1',
        sessionTitle: 'Draft Script',
        projects,
        snapshot,
        selectedProjectId: 'p-ro',
        bridge,
        onGraduated: async () => {},
        onOpenSession: () => {},
        onClose: () => {},
        t: key => (key === 'graduateConflictBadge' ? 'graduateConflictBadge:{next}' : key),
      }));
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.ok(container.innerHTML.includes('graduateChatPresetNotice'), 'chat preset upgrade notice renders');
    assert.ok(container.innerHTML.includes('graduateAllReadonlyNotice'), 'all-readonly fallback notice renders');
    assert.equal(container.querySelectorAll('.loom-graduate-file').length, 0, 'file checklist hidden when all-readonly');
    assert.ok(findButton('graduateConfirmDialogue') !== undefined, 'dialogue-only confirm button renders');

    await act(async () => {
      findButton('graduateConfirmDialogue').click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.equal(submitted.fileAction, 'copy', 'dialogue-only all-readonly graduation must never request sandbox deletion');
    assert.deepEqual(JSON.parse(JSON.stringify(submitted.selectedFiles)), []);

    submitted = undefined;
    await act(async () => {
      root.render(React.createElement(loom.GraduateChatModal, {
        key: 'rw-case',
        sessionId: 'chat-1',
        sessionTitle: 'Draft Script',
        projects,
        snapshot,
        selectedProjectId: 'p-rw',
        bridge,
        onGraduated: async () => {},
        onOpenSession: () => {},
        onClose: () => {},
        t: key => (key === 'graduateConflictBadge' ? 'graduateConflictBadge:{next}' : key),
      }));
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.equal(container.querySelectorAll('.loom-graduate-file').length, 2, 'file checklist renders all files');
    assert.ok(container.querySelectorAll('select.loom-select').length >= 2, 'styled .loom-select controls render');
    const radios = [...container.querySelectorAll('button[role="radio"]')];
    assert.equal(radios.length, 4, 'two binary segmented radio groups render');
    const skipRadio = radios.find(b => b.textContent === 'graduateConflictSkip');
    const renameRadio = radios.find(b => b.textContent === 'graduateConflictRename');
    assert.equal(renameRadio.getAttribute('aria-checked'), 'true');
    await act(async () => { skipRadio.click(); });
    assert.equal(skipRadio.getAttribute('aria-checked'), 'true');
    await act(async () => { renameRadio.click(); });
    assert.ok(container.innerHTML.includes('script-from-chat.py'), 'conflict rename target renders');
    assert.ok(container.innerHTML.includes('graduateNoiseToggle'), 'noise summary toggle renders');

    await act(async () => {
      findButton('graduateConfirm').click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.equal(submitted.targetProjectId, 'p-rw');
    assert.equal(submitted.targetWorkspaceId, 'ws-rw');
    assert.equal(submitted.conflictStrategy, 'rename', 'conflict strategy defaults to rename');
    assert.equal(submitted.fileAction, 'move', 'file action defaults to move');
    assert.deepEqual(JSON.parse(JSON.stringify(submitted.selectedFiles)), ['script.py', 'notes.md']);
    assert.ok(findButton('graduateOpenSession') !== undefined, 'result dialog offers opening the project session');
  } finally {
    act(() => { root.unmount(); });
    container.remove();
  }
});

test('ManageTempFilesModal shows summary, C-drive tip, safety note, and cleans archived sandboxes', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  const { React, ReactDOM, act } = loadDom();
  const loom = loadBundle(React);
  const cleanupCalls = [];

  const bridge = {
    listChatSandboxes: async () => ({
      rootPath: 'C:/Users/u/.dsh/chats/scratch',
      defaultRootPath: 'C:/Users/u/.dsh/chats/scratch',
      isSystemDrive: true,
      totalCount: 2,
      totalBytes: 120 * 1024 * 1024,
      sandboxes: [
        { sessionId: 's-act', path: 'C:/Users/u/.dsh/chats/scratch/20261225-010000-aa11', status: 'active', isArchived: false, hasFiles: true, fileCount: 3, bytes: 100 * 1024 * 1024 },
        { sessionId: 's-arc', path: 'C:/Users/u/.dsh/chats/scratch/20261224-010000-bb22', status: 'archived', isArchived: true, hasFiles: true, fileCount: 2, bytes: 20 * 1024 * 1024 },
      ],
    }),
    cleanupChatSandboxes: async payload => {
      cleanupCalls.push({ ...payload });
      return { removedCount: 1, freedBytes: 20 * 1024 * 1024, skipped: [], failed: [] };
    },
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  const findButton = text => [...container.querySelectorAll('button')].find(b => b.textContent === text);
  try {
    await act(async () => {
      root.render(React.createElement(loom.ManageTempFilesModal, {
        open: true,
        bridge,
        sessionState: { byId: { 's-act': { displayTitle: 'Active Chat' }, 's-arc': { displayTitle: 'Archived Chat' } } },
        onChangeStorage: () => {},
        onClose: () => {},
        t: key => key,
      }));
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.ok(container.innerHTML.includes('tempSummary'));
    assert.ok(container.innerHTML.includes('tempSystemDriveTip'), 'C-drive warning renders above 100 MB');
    assert.ok(container.innerHTML.includes('tempSafetyNote'), 'safety note renders');
    assert.ok(container.innerHTML.includes('Active Chat'));
    assert.ok(container.innerHTML.includes('Archived Chat'));

    await act(async () => {
      findButton('tempCleanArchived').click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.equal(cleanupCalls.length, 1);
    assert.equal(cleanupCalls[0].mode, 'archived');
    assert.ok(container.innerHTML.includes('tempCleanDone'));
  } finally {
    act(() => { root.unmount(); });
    container.remove();
  }
});

test('blank sandbox chat row renders newChat instead of raw sandbox dir name and hides backing workspace', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  const { React, ReactDOM, act } = loadDom();
  const loomChats = loadBundle(React, { activeTab: 'chats' });
  const loomProjects = loadBundle(React, { activeTab: 'projects' });
  const sharedProps = {
    projects: [],
    snapshot: {
      items: [
        { workspaceId: 'ws-chat-1', title: '聊天', path: 'D:/dsh-chats/20261225-022343-eecc01', sessionIds: ['s-blank'] },
        { workspaceId: 'ws-user', title: 'UserRepo', path: 'D:/work/repo', sessionIds: ['s-user'] },
      ],
      archivedSessionIds: [],
      pinnedSessionIds: [],
    },
    sessionState: {
      ids: ['s-blank', 's-user'],
      byId: {
        's-blank': {
          id: 's-blank',
          displayTitle: '20261225-022343-eecc01',
          cwd: 'D:/dsh-chats/20261225-022343-eecc01',
          running: false,
          blank: true,
          updatedAt: Date.now(),
          retainedBy: { mainView: 1 },
        },
        's-user': {
          id: 's-user',
          title: 'Active work',
          displayTitle: 'Active work',
          cwd: 'D:/work/repo',
          running: false,
          blank: false,
          updatedAt: Date.now(),
          retainedBy: {},
        },
      },
      projectionsBySession: {
        's-blank': { state: 'ready', values: {} },
        's-user': { state: 'ready', values: {} },
      },
    },
    hiddenWorkspaceIds: new Set(['ws-chat-1']),
    panelActive: false,
    onOpenSession: () => {},
    onStartSession: () => {},
    onNewProject: () => {},
    onEditProject: () => {},
    onDeleteProject: () => {},
    onPreflightProject: () => {},
    onRenameSession: () => {},
    onForkSession: () => {},
    onArchiveSession: () => {},
    onMigrateSession: () => {},
    onRenameWorkspace: () => {},
    onDeleteWorkspace: () => {},
    onNewChat: () => {},
    t: key => key,
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  try {
    await act(async () => {
      root.render(React.createElement(loomChats.LoomSidebar, sharedProps));
    });
    assert.ok(container.innerHTML.includes('newChat'), 'blank sandbox chat row should display newChat');
    assert.ok(!container.innerHTML.includes('20261225-022343-eecc01'), 'raw sandbox dir name must not leak into chat row');

    await act(async () => {
      root.render(React.createElement(loomProjects.LoomSidebar, sharedProps));
    });
    assert.ok(container.innerHTML.includes('UserRepo'), 'user workspace stays visible under projects tab');
    assert.ok(!container.innerHTML.includes('ws-chat-1'), 'hidden backing workspace stays hidden under projects tab');
    assert.ok(!container.innerHTML.includes('20261225-022343-eecc01'), 'backing workspace path must not appear under projects tab');
  } finally {
    act(() => { root.unmount(); });
    container.remove();
  }
});

test('recent tab pinned-only toggle and projects tab collapse-all menu actions work interactively', async t => {
  if (!domReady) return t.skip('react-dom/client (or a DOM) unavailable');
  const { React, ReactDOM, act } = loadDom();
  const loomRecent = loadBundle(React, { activeTab: 'recent' });
  const loomProjects = loadBundle(React, { activeTab: 'projects' });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  try {
    await act(async () => {
      root.render(React.createElement(loomRecent.LoomSidebar, {
        projects: [],
        snapshot: {
          items: [{ workspaceId: 'ws-a', title: 'Repo A', path: '/repo/a', sessionIds: ['s1', 's2'] }],
          archivedSessionIds: [],
          pinnedSessionIds: ['s1'],
        },
        sessionState: {
          ids: ['s1', 's2'],
          byId: {
            s1: { id: 's1', title: 'Pinned Chat', displayTitle: 'Pinned Chat', cwd: '/repo/a', running: false, blank: false, updatedAt: Date.now(), retainedBy: {} },
            s2: { id: 's2', title: 'Regular Chat', displayTitle: 'Regular Chat', cwd: '/repo/a', running: false, blank: false, updatedAt: Date.now() - 1000, retainedBy: {} },
          },
          projectionsBySession: {
            s1: { state: 'ready', values: {} },
            s2: { state: 'ready', values: {} },
          },
        },
        panelActive: false,
        onOpenSession: NOOP, onStartSession: NOOP, onNewProject: NOOP, onEditProject: NOOP,
        onDeleteProject: NOOP, onPreflightProject: NOOP, onRenameSession: NOOP, onForkSession: NOOP,
        onArchiveSession: NOOP, onMigrateSession: NOOP, onRenameWorkspace: NOOP, onDeleteWorkspace: NOOP,
        onNewChat: NOOP,
        t: key => key,
      }));
    });
    assert.equal(container.querySelector('.loom-tab-bar'), null, 'recent tab omits redundant .loom-tab-bar');
    assert.ok(container.innerHTML.includes('Pinned Chat'));
    assert.ok(container.innerHTML.includes('Regular Chat'));

    const pinnedBtn = container.querySelector('[data-menu-item="togglePinnedOnly"]');
    assert.ok(pinnedBtn !== null, 'recent Manage menu offers togglePinnedOnly');
    await act(async () => { pinnedBtn.click(); });
    assert.ok(container.innerHTML.includes('pinnedOnlyActive'), 'pinned-only banner appears');
    assert.ok(container.innerHTML.includes('Pinned Chat'), 'pinned chat remains visible');
    assert.ok(!container.innerHTML.includes('Regular Chat'), 'non-pinned chat is filtered out');

    const resetBtn = container.querySelector('[data-menu-item="resetFilters"]');
    assert.equal(resetBtn.disabled, false, 'resetFilters enables when pinnedOnly is active');
    await act(async () => { resetBtn.click(); });
    assert.ok(container.innerHTML.includes('Regular Chat'), 'resetFilters restores all sessions');

    await act(async () => {
      root.render(React.createElement(loomProjects.LoomSidebar, {
        key: 'proj-case',
        projects: [{ id: 'p1', title: 'Alpha', members: [{ workspaceId: 'ws-a', role: 'writable' }] }],
        snapshot: {
          items: [{ workspaceId: 'ws-a', title: 'Repo A', path: '/repo/a', sessionIds: ['s1'] }],
          archivedSessionIds: [],
          pinnedSessionIds: [],
        },
        sessionState: {
          ids: ['s1'],
          byId: {
            s1: { id: 's1', title: 'Alpha Task', displayTitle: 'Alpha Task', cwd: '/repo/a', running: false, blank: false, updatedAt: Date.now(), retainedBy: {} },
          },
          projectionsBySession: { s1: { state: 'ready', values: {} } },
        },
        panelActive: false,
        onOpenSession: NOOP, onStartSession: NOOP, onNewProject: NOOP, onEditProject: NOOP,
        onDeleteProject: NOOP, onPreflightProject: NOOP, onRenameSession: NOOP, onForkSession: NOOP,
        onArchiveSession: NOOP, onMigrateSession: NOOP, onRenameWorkspace: NOOP, onDeleteWorkspace: NOOP,
        onNewChat: NOOP,
        t: key => key,
      }));
    });
    assert.ok(container.innerHTML.includes('Alpha Task'), 'project session starts expanded');
    const collapseBtn = container.querySelector('[data-menu-item="toggleCollapseAll"]');
    assert.equal(collapseBtn.textContent, 'collapseAllGroups');
    await act(async () => { collapseBtn.click(); });
    assert.ok(!container.innerHTML.includes('Alpha Task'), 'collapseAllGroups collapses project sessions');
    assert.equal(container.querySelector('[data-menu-item="toggleCollapseAll"]').textContent, 'expandAllGroups');
    await act(async () => { container.querySelector('[data-menu-item="toggleCollapseAll"]').click(); });
    assert.ok(container.innerHTML.includes('Alpha Task'), 'expandAllGroups restores project sessions');
  } finally {
    act(() => { root.unmount(); });
    container.remove();
  }
});

test('resolveContextualNewTarget inherits active project, falls back to most recent project, and isolates chats tab', t => {
  if (!ready) return t.skip('react / react-dom / happy-dom / DSH checkout unavailable');
  const { React } = loadDom();
  const loom = loadBundle(React);

  const derivedBase = {
    current: undefined,
    projectRows: [
      { project: { id: 'p-old' }, startWorkspaceId: 'ws-old', sessions: [{ id: 's-old', updatedAt: 100 }] },
      { project: { id: 'p-new' }, startWorkspaceId: 'ws-new', sessions: [{ id: 's-new', updatedAt: 500 }] },
    ],
    workspaceRows: [
      { key: 'ws-stand', claimedBy: [], sessions: [{ id: 's-stand', updatedAt: 900 }] },
    ],
    chatSessions: [{ id: 's-chat', updatedAt: 1000 }],
  };

  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(
    plain(loom.resolveContextualNewTarget({ activeTab: 'chats', derived: derivedBase })),
    { kind: 'chat' },
  );
  assert.deepEqual(
    plain(loom.resolveContextualNewTarget({
      activeTab: 'projects',
      derived: { ...derivedBase, current: 's-old' },
      sessionBindings: {},
    })),
    { kind: 'project', projectId: 'p-old', workspaceId: 'ws-old' },
  );
  assert.deepEqual(
    plain(loom.resolveContextualNewTarget({
      activeTab: 'recent',
      derived: { ...derivedBase, current: 's-stand' },
      sessionBindings: {},
    })),
    { kind: 'workspace', workspaceId: 'ws-stand', explicitStandalone: false },
  );
  assert.deepEqual(
    plain(loom.resolveContextualNewTarget({
      activeTab: 'projects',
      derived: { ...derivedBase, current: undefined },
      sessionBindings: {},
    })),
    { kind: 'project', projectId: 'p-new', workspaceId: 'ws-new' },
    'cold start chooses the most recently active project rather than chat',
  );
  assert.deepEqual(
    plain(loom.resolveContextualNewTarget({
      activeTab: 'projects',
      derived: { current: undefined, projectRows: [], workspaceRows: derivedBase.workspaceRows, chatSessions: derivedBase.chatSessions },
      sessionBindings: {},
    })),
    { kind: 'workspace', workspaceId: 'ws-stand', explicitStandalone: false },
  );
  assert.deepEqual(
    plain(loom.resolveContextualNewTarget({
      activeTab: 'projects',
      derived: { current: undefined, projectRows: [], workspaceRows: [], chatSessions: [] },
      sessionBindings: {},
    })),
    { kind: 'chat' },
  );
});

test('ensureChatBackingTitle hands over unique chat title from older sandbox without renaming real folders', async t => {
  if (!ready) return t.skip('react / react-dom / happy-dom / DSH checkout unavailable');
  const { React } = loadDom();
  const loom = loadBundle(React);

  const renames = [];
  const ctx = {
    workspaces: {
      rename: async (id, title) => { renames.push([id, title]); },
    },
  };
  await loom.ensureChatBackingTitle({
    ctx,
    targetWorkspaceId: 'ws-new',
    workspaces: [
      { workspaceId: 'ws-old', path: 'D:/chats/20261224-010101-aaa111', title: '聊天' },
      { workspaceId: 'ws-new', path: 'D:/chats/20261225-024514-0e1c00', title: '20261225-024514-0e1c00' },
    ],
    sandboxWorkspaceIds: new Set(['ws-old', 'ws-new']),
    chatTitle: '聊天',
    fallbackTitle: '纯聊天',
  });
  assert.deepEqual(renames, [
    ['ws-old', '聊天 · aaa111'],
    ['ws-new', '聊天'],
  ]);

  const safeRenames = [];
  await loom.ensureChatBackingTitle({
    ctx: { workspaces: { rename: async (id, title) => { safeRenames.push([id, title]); } } },
    targetWorkspaceId: 'ws-new',
    workspaces: [
      { workspaceId: 'ws-user', path: 'D:/notes/聊天', title: '聊天' },
      { workspaceId: 'ws-new', path: 'D:/chats/20261225-024514-0e1c00', title: '20261225-024514-0e1c00' },
    ],
    sandboxWorkspaceIds: new Set(['ws-new']),
    chatTitle: '聊天',
    fallbackTitle: '纯聊天',
  });
  assert.deepEqual(safeRenames, [['ws-new', '纯聊天']],
    'genuine user workspace named 聊天 is never renamed');
});

test('HeroWorkspacePicker unifies projects with submenus, flattened search, pure chat, and new project footer', async t => {
  if (!ready) return t.skip('react / react-dom / happy-dom / DSH checkout unavailable');
  const { React, ReactDOM, act } = loadDom();
  const loom = loadBundle(React);

  const workspaces = [
    { workspaceId: 'ws-fe', title: 'frontend-app', path: 'D:/loom/frontend-app', sessionIds: ['s-fe'] },
    { workspaceId: 'ws-be', title: 'backend-api', path: 'D:/loom/backend-api', sessionIds: [] },
    { workspaceId: 'ws-solo', title: 'solo-proj', path: 'D:/loom/solo-proj', sessionIds: [] },
    { workspaceId: 'ws-free', title: 'scratch-notes', path: 'D:/notes/scratch-notes', sessionIds: [] },
    { workspaceId: 'ws-sb', title: '20261225-024514-0e1c00', path: 'D:/chats/20261225-024514-0e1c00', sessionIds: ['s-chat'] },
  ];
  const projects = [
    {
      id: 'p-multi',
      title: 'loom_test',
      defaultWorkspaceId: 'ws-fe',
      members: [
        { workspaceId: 'ws-be', role: 'readonly' },
        { workspaceId: 'ws-fe', role: 'writable' },
      ],
    },
    {
      id: 'p-solo',
      title: 'solo',
      members: [{ workspaceId: 'ws-solo', role: 'writable' }],
    },
  ];
  const store = loom.createLoomClientStore();
  store.setState({
    projects,
    workspaces,
    sandboxWorkspaceIds: new Set(['ws-sb']),
    bindings: { 's-fe': { projectId: 'p-multi', boundAt: 1 } },
    currentSessionId: 's-fe',
  });

  const events = [];
  const actionsRef = {
    openNewProject: () => events.push(['newProject']),
    recordPendingBind: entry => events.push(['pendingBind', entry.workspaceId, entry.projectId]),
    ensureChatWorkspace: async opts => {
      events.push(['ensureChat', opts]);
      return 'ws-sb';
    },
    startChat: async () => events.push(['startChat']),
  };
  const Picker = loom.createHeroWorkspacePicker({
    ctx: { locale: { register: () => () => {} } },
    loomStore: store,
    actionsRef,
  });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  const useWorkspaces = selector => selector({ items: workspaces });

  try {
    await act(async () => {
      root.render(React.createElement(Picker, {
        open: true,
        selectedId: 'ws-fe',
        useWorkspaces,
        onPick: wsId => events.push(['pick', wsId]),
        onClose: () => events.push(['close']),
        t: key => key,
      }));
    });

    const menu = container.querySelector('[data-atom="Menu"]');
    assert.equal(menu.getAttribute('data-menu-selected'), 'project:p-multi:ws-fe');
    assert.equal(container.querySelector('[data-menu-item="ws:ws-fe"]'), null, 'claimed folder hidden from standalone');
    assert.equal(container.querySelector('[data-menu-item="ws:ws-be"]'), null, 'claimed folder hidden from standalone');
    assert.equal(container.querySelector('[data-menu-item="ws:ws-sb"]'), null, 'chat sandbox hidden from standalone');
    assert.ok(container.querySelector('[data-menu-item="ws:ws-free"]') !== null, 'unclaimed folder visible');
    assert.ok(container.querySelector('[data-menu-item="project:p-solo:ws-solo"]') !== null, 'single-folder project is direct item');
    assert.ok(container.querySelector('[data-menu-item="project-group:p-multi"][data-has-submenu="true"]') !== null, 'multi-folder project uses native submenu');

    const submenuButtons = [...container.querySelectorAll('[data-menu-submenu="project-group:p-multi"] [data-menu-item]')];
    assert.equal(submenuButtons.length, 2);
    assert.equal(submenuButtons[0].getAttribute('data-menu-item'), 'project:p-multi:ws-fe', 'default start folder sorted first');
    assert.ok(submenuButtons[0].textContent.includes('defaultStart'), 'default start folder marked');
    assert.ok(submenuButtons[1].textContent.includes('readonly'), 'readonly member marked');

    await act(async () => { submenuButtons[1].click(); });
    assert.deepEqual(events.slice(-2), [
      ['pendingBind', 'ws-be', 'p-multi'],
      ['pick', 'ws-be'],
    ]);

    const searchInput = container.querySelector('[data-menu-search="true"]');
    assert.ok(searchInput !== null, 'search input renders');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    await act(async () => {
      setter.call(searchInput, 'backend-api');
      searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    assert.equal(container.querySelector('[data-menu-submenu="project-group:p-multi"]'), null, 'search flattens submenu');
    assert.ok(container.querySelector('[data-menu-item="project:p-multi:ws-be"]') !== null, 'search finds matching member folder');
    assert.equal(container.querySelector('[data-menu-item="::loom-chat"]'), null, 'unrelated pure chat filtered out during search');

    await act(async () => {
      setter.call(searchInput, '');
      searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await act(async () => { container.querySelector('[data-menu-item="::loom-chat"]').click(); });
    assert.deepEqual(JSON.parse(JSON.stringify(events.slice(-3))), [
      ['close'],
      ['ensureChat', { forHeroPick: true }],
      ['pick', 'ws-sb'],
    ]);

    await act(async () => { container.querySelector('[data-menu-footer="true"] [data-menu-item="::loom-new-project"]').click(); });
    assert.deepEqual(events.slice(-2), [['close'], ['newProject']]);
  } finally {
    act(() => { root.unmount(); });
    container.remove();
  }
});

test('HeroProjectBadge renders silk pill for bound project sessions and hides for chat or standalone', async t => {
  if (!ready) return t.skip('react / react-dom / happy-dom / DSH checkout unavailable');
  const { React, ReactDOM, act } = loadDom();
  const loom = loadBundle(React);

  const workspaces = [
    { workspaceId: 'ws-fe', title: 'frontend-app', path: 'D:/loom/frontend-app', sessionIds: ['s-proj', 's-stand'] },
    { workspaceId: 'ws-free', title: 'notes', path: 'D:/notes', sessionIds: ['s-free'] },
    { workspaceId: 'ws-sb', title: '聊天', path: 'D:/chats/20261225-024514-0e1c00', sessionIds: ['s-chat'] },
  ];
  const project = {
    id: 'p-multi',
    title: 'loom_test',
    members: [
      { workspaceId: 'ws-fe', role: 'writable' },
      { workspaceId: 'ws-be', role: 'readonly' },
    ],
  };
  const store = loom.createLoomClientStore();
  store.setState({
    projects: [project],
    workspaces,
    sandboxWorkspaceIds: new Set(['ws-sb']),
    bindings: {
      's-proj': { projectId: 'p-multi', boundAt: 1 },
      's-stand': { projectId: null, boundAt: 1 },
    },
  });

  const opened = [];
  const Badge = loom.createHeroProjectBadge({
    ctx: { locale: { register: () => () => {} } },
    loomStore: store,
    actionsRef: { openPreflight: proj => opened.push(proj.id) },
  });
  const useWorkspaces = selector => selector({ items: workspaces });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);

  try {
    await act(async () => {
      root.render(React.createElement(Badge, { sessionId: 's-proj', useWorkspaces, t: key => key }));
    });
    const chip = container.querySelector('.loom-hero-project-chip');
    assert.ok(chip !== null, 'project session renders silk badge');
    assert.ok(chip.textContent.includes('loom_test'));
    assert.ok(chip.textContent.includes('heroFolderCount'));
    await act(async () => { chip.click(); });
    assert.deepEqual(opened, ['p-multi']);

    for (const id of ['s-stand', 's-free', 's-chat']) {
      await act(async () => {
        root.render(React.createElement(Badge, { sessionId: id, useWorkspaces, t: key => key }));
      });
      assert.equal(container.querySelector('.loom-hero-project-chip'), null, `badge hidden for ${id}`);
    }
  } finally {
    act(() => { root.unmount(); });
    container.remove();
  }
});
