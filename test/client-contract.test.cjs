/**
 * Client-half contract checks.
 *
 * These guard two failures that actually shipped:
 *
 *  1. The panel registered and then crashed on its first render, so the slot
 *     machinery ABDICATED the entry and the panel never appeared — with no
 *     visible error. The cause was calling a translate helper as a locale
 *     service method: the locale service has no such method. `t` is
 *     synthesized from the `locale` namespace on the registration and handed
 *     to the component as a PROP.
 *
 *  2. The panel claimed `sidebar.workspaces`, which is `kind: "single"` with
 *     `replaceRisk: "shadows-shipped-ui"`. Claiming it REPLACES the shipped
 *     workspace/session browser, so the user lost their session list. The
 *     additive shape is a `sidebar.panellist` entry whose id addresses a
 *     `main` key.
 *
 * These are source assertions, which is the right shape: both bugs are wrong
 * service/slot surfaces, and neither is visible to a host-side test. Comments
 * are stripped first so prose describing a pitfall is not read as the pitfall.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const CLIENT = join(__dirname, '..', 'src', 'client.cjs');
const BUILD = join(__dirname, '..', 'build.mjs');

/** Remove comments so a mention in prose is not read as a call. */
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/([^:])\/\/.*$/gm, '$1');
}

const source = readFileSync(CLIENT, 'utf8');
const code = stripComments(source);

test('the client half never calls a translate method on the locale service', () => {
  assert.doesNotMatch(
    code,
    /ctx\.locale\.t\s*\(/,
    'the locale service has no translate method; the slot synthesizes t and passes it as a prop',
  );
});

test('the client half registers the locale namespace so t is synthesized', () => {
  assert.match(code, /ctx\.locale\.register\(\s*NS/, 'the namespace must be registered');
  assert.match(code, /locale:\s*NS/, 'the sidebar entry renders through a localized label');
});

test('the panel translates from its own dictionaries when no t seat is supplied', () => {
  // The main registration deliberately carries no `locale`, so the panel must
  // be able to label itself without the synthesized seat.
  assert.match(code, /function localTranslate\(/, 'must own a fallback translator');
  assert.match(code, /dictionaries\[active\]/, 'the fallback reads the active locale table');
});

test('the panel reads its seats from props rather than reaching for services', () => {
  assert.match(code, /useWorkspaces\s*[,}]/, 'the panel must use the seated useWorkspaces prop');
  assert.doesNotMatch(
    code,
    /ctx\.workspaces\.useWorkspaces/,
    'useWorkspaces arrives as a prop; the service path is not the contract',
  );
});

test('a missing seat renders nothing instead of throwing', () => {
  // A render throw abdicates the entry, so this guard is load-bearing.
  assert.match(code, /typeof useWorkspaces !== 'function'/, 'must guard the seat before using it');
});

test('opens sessions through the navigation face, not the sessions service', () => {
  // `uiWorkspace.openSession` also calls `layout.selectPanel(null)`, which is
  // what returns the centre column to the Conversation. Calling
  // `ctx.sessions.open` directly sets the current session but leaves the
  // selected panel in place, stranding the user on the Loom panel with no way
  // back — which is exactly how it failed.
  assert.doesNotMatch(code, /ctx\.sessions\?\.open\s*\(/,
    'the sessions service alone does not clear the selected panel');
  assert.match(code, /navigation\.openSession\s*\(/, 'open through the navigation face');
  assert.match(code, /navigation\.startSession\s*\(/, 'and start new chats through it too');
});

test('declares uiWorkspace so navigation cannot silently no-op', () => {
  assert.match(code, /'uiWorkspace'/, 'navigation is essential, so it belongs in inject');
});

test('claims sidebar.workspaces so the three tabs unify projects, folders, and chats', () => {
  // This seat IS the browsing region, and claiming it shadows the shipped
  // browser. That is correct HERE: the three tabs (最近 / 项目 / 聊天) unify
  // formal projects, active/inactive standalone folders, and unattributed chats.
  assert.match(code, /name:\s*'sidebar\.workspaces'/,
    'the sidebar browser is where the three tabs live');
  assert.match(code, /priority:\s*-100/, 'lowest priority renders; this must beat the shipped 0');
  assert.match(code, /LoomSidebarHost/, 'the sections come from the Loom sidebar host');
});

test('claims conversation.hero.workspace and registers conversation.hero.options', () => {
  assert.match(code, /ctx\.slots\.inject\('conversation\.hero\.workspace'/,
    'Hero workspace selector must be replaced so raw sandboxes and claimed folders stay hidden');
  assert.match(code, /name:\s*'conversation\.hero\.workspace',\s*priority:\s*-100/,
    'Hero workspace picker claims priority -100 to shadow the shipped picker');
  assert.match(code, /ctx\.slots\.inject\('conversation\.hero\.options'/,
    'Hero project badge rides conversation.hero.options');
  assert.match(code, /name:\s*'conversation\.hero\.options',\s*id:\s*'dsh-loom:hero-project'/,
    'list entry provides an explicit id');
});

test('registers an advanced search page reached from the sidebar browser', () => {
  assert.doesNotMatch(code, /name:\s*'sidebar\.panellist'/,
    'a global navigation row is too expensive for a duplicate project list');
  assert.match(code, /name:\s*'main', key: PANEL_ID/,
    'advanced search is registered as a main panel');
  assert.match(code, /PreflightModal/, 'the preflight must still be reachable');
});

test('the sidebar label follows the active locale without re-registering', () => {
  // A thunk is re-read on every projection; a static string would freeze at
  // registration time and ignore a later locale switch. The thunk may be
  // inline or a named value, so this asserts the semantics, not the syntax.
  assert.match(code, /\blabel\b/, 'the panellist entry must carry a label');
  assert.doesNotMatch(code, /label:\s*['"]/, 'a static string would not follow a locale switch');
  assert.match(code, /getLocale\(\)/, 'the label must read the active locale');
});

/*
 * Stylesheet invariants. Both of these shipped as real bugs — twice each — and
 * neither is visible to any host-side test, so they are asserted here.
 */
test('the injected stylesheet survives its own template literal', () => {
  // The whole CSS block is ONE backtick-delimited template literal, so a stray
  // backtick inside a comment ends it early and the file stops parsing. That
  // mistake shipped FOUR times.
  //
  // This must be checked the way the JS engine reads it: the literal ends at the
  // FIRST following backtick, whatever the author intended. An earlier version
  // of this test looked for a backtick followed by a semicolon, which silently
  // skipped every stray one — it could not fail for the bug it was written for.
  const opener = 'const STYLES = `';
  const start = source.indexOf(opener);
  assert.ok(start >= 0, 'STYLES must be a backtick-delimited template');
  const rest = source.slice(start + opener.length);
  const end = rest.indexOf('`');
  assert.equal(rest[end + 1], ';',
    'the first backtick after the opening one must close the literal — anything else is a stray backtick inside the stylesheet');
});

test('bordered boxes count their border inside their width', () => {
  // width: 100% on a box that has padding or a border, without border-box,
  // overflows its container. That single omission produced three separate
  // visible bugs before it was found — the search field, the project-name
  // field, and every session row (which pushed the timestamps off the right
  // edge and gave the sidebar a horizontal scrollbar).
  //
  // The fix is a SCOPED RESET rather than per-element rules, because patching
  // one element at a time is what let it come back. This asserts the reset
  // exists and covers every descendant of the sidebar.
  const styles = /const STYLES = `([\s\S]*?)`;/.exec(source);
  assert.match(styles[1], /\.loom-sidebar,\s*\n\.loom-sidebar \*\s*\{\s*box-sizing:\s*border-box/,
    'the sidebar must reset box-sizing for itself and every descendant');
});

/*
 * Design-system conformance.
 *
 * The panel first shipped with hand-rolled buttons, badges, and status dots:
 * rectangular 8px-radius controls at 13px text, against a shell whose language
 * is 14px/22px text with capsule r18/h36 buttons and 11px tag capsules. It read
 * as a foreign widget. The fix is to consume the shipped atoms, whose geometry
 * comes from the Figma component and whose styling is token-only — not to
 * approximate them locally.
 */
test('the client builds on the shell design system, not look-alike atoms', () => {
  assert.match(code, /require\(\s*'@deepseek-ai\/dsh-client-ui-primitives'\s*\)/,
    'controls must be the shipped atoms');
  for (const atom of ['Button', 'Tag', 'StateDot', 'Modal', 'Input']) {
    assert.match(code, new RegExp(`\\b${atom}\\b`), `must use the ${atom} atom`);
  }
});

test('the panel does not re-implement control geometry', () => {
  for (const local of ['loom-btn', 'loom-badge', 'loom-dot', 'loom-modal', 'loom-overlay']) {
    assert.doesNotMatch(code, new RegExp(`\\.${local}\\b`),
      `${local} is a hand-rolled control; the design system owns that geometry`);
  }
});

test('the design system stays external so the shell instance is shared', () => {
  const buildScript = stripComments(readFileSync(BUILD, 'utf8'));
  assert.match(buildScript, /@deepseek-ai\/dsh-client-ui-primitives/,
    'build.mjs must keep the platform module external rather than bundling a second copy');
  assert.match(buildScript, /react-dom/, 'react and react-dom are platform modules too');
});

/*
 * The adaptation to DSH 0.1.7. Each of these guards a bug that shipped and was
 * INVISIBLE: a rename that yields `undefined` (so the first render throws and the
 * slot abdicates), and a store field that never existed (so a whole class of
 * rows was filtered out while every test stayed green).
 */
test('the client reads the current session from retention, not from a store field', () => {
  // `SessionListState` has no `current` field in 0.1.6-alpha.2 or 0.1.7-rc.1, so
  // this read was permanently `undefined` and every blank session — including the
  // provisional New Session row — was filtered out of all three sections.
  assert.doesNotMatch(code, /sessionState\s*\??\.\s*current/,
    'the session list store has no `current` field; derive it from retainedBy.mainView');
  assert.match(code, /derived\.highlighted/, 'rows read the value that decides the HIGHLIGHT');
});

test('the highlight and the row set come from two different derived values', () => {
  // The host separates them: `tree.ts:340` decides VISIBILITY from the unguarded
  // `mainSessionId`, while `WorkspaceBrowser.tsx:294-296` decides the HIGHLIGHT
  // from the guarded value. Routing the guarded value into visibility deletes
  // the New Session row whenever a panel opens — a row the host keeps.
  assert.match(code, /usePanelInfo/, 'the panel-selection hook is the highlight guard\'s source');
  assert.match(code, /activePanelId/, 'the guard tests for a selected main panel');
  assert.match(code, /PanelSeatProbe/, 'the seat\'s hooks belong to a child, not to the sidebar');
  assert.doesNotMatch(code, /currentId:\s*derived\.current|summary\.id === derived\.current/,
    'a highlight must never be driven by the visibility value');
});

test('the optional seat never changes the host component\'s hook order', () => {
  // The seat IS a hook. Calling it from the sidebar made the sidebar's hook list
  // depend on the seat's presence; the framework re-renders the whole slot tree
  // whenever a root source is registered or released, so a seat that appeared
  // later reshaped the list and React threw. The fix puts the seat's hooks in a
  // CHILD, whose mount/unmount is the seat's own lifetime.
  assert.match(code, /function PanelSeatProbe\s*\(/, 'the seat is called from a dedicated child');
  assert.match(code, /typeof usePanelInfo === 'function'/, 'the optional seat is checked before use');
  assert.doesNotMatch(code, /function useNoPanelInfo\s*\(/,
    'a substitute hook with a different hook count is what caused the crash');
});

test('the project editor rebuilds members through the manifest rule', () => {
  // Deriving `members` from the live workspace registry and hard-coding
  // `role: 'writable'` did two things at once on every save: it promoted every
  // readonly folder, and it deleted any member the registry could not resolve —
  // contradicting the manifest's promise that unresolved members are retained.
  assert.match(code, /mergeMembers\s*\(/, 'the editor must use the shared membership rule');
  assert.doesNotMatch(code, /workspaces\.filter\([\s\S]{0,80}role:\s*'writable'/,
    'a role written while filtering the live registry is how readonly members were silently promoted, '
    + 'and how members the registry could not resolve were pruned on save');
});

test('project-tab partitioning uses standaloneBadge and ManageFoldersModal keeps claimed pills', () => {
  // P4 folds unclaimed standalone folders and claimed folders with explicit
  // `projectId: null` sessions into the Projects tab via partitionProjectTabEntries,
  // marks the latter with `loom-standalone-badge`, and exposes full `claimedBy`
  // project pills inside ManageFoldersModal.
  assert.match(code, /partitionProjectTabEntries\s*\(/, 'projects tab uses the shared partitioning helper');
  assert.match(code, /claimedBy/, 'claimed status drives standalone + behavior and folder management');
  assert.match(code, /loom-claimed/, 'ManageFoldersModal keeps claiming project silk pills');
  assert.match(code, /loom-standalone-badge/, 'explicit standalone rows render the standalone badge');
});

test('the two dictionaries carry exactly the same keys', () => {
  // A key present in one table and missing from the other renders as the RAW KEY
  // STRING in that locale — the panel silently shows `claimedElsewhere` to a
  // user. Nothing else in the suite compares the tables, so a key added to `zh`
  // alone (or removed from `en`) would ship unnoticed.
  const table = /const dictionaries = \{([\s\S]*?)\n\};/.exec(code);
  assert.ok(table, 'the dictionaries must be found');
  const body = table[1];
  const zhPart = body.slice(body.indexOf('zh: {'), body.indexOf('en: {'));
  const enPart = body.slice(body.indexOf('en: {'));
  const keysOf = text => new Set([...text.matchAll(/^\s{4}([A-Za-z][A-Za-z0-9_]*):/gm)].map(m => m[1]));

  const zh = keysOf(zhPart);
  const en = keysOf(enPart);
  assert.ok(zh.size >= 50, `expected the full dictionary, found ${zh.size} keys`);

  const onlyZh = [...zh].filter(key => !en.has(key));
  const onlyEn = [...en].filter(key => !zh.has(key));
  assert.deepEqual(onlyZh, [], `these keys exist only in zh and would render raw in en: ${onlyZh.join(', ')}`);
  assert.deepEqual(onlyEn, [], `these keys exist only in en and would render raw in zh: ${onlyEn.join(', ')}`);
});

test('every key the client asks a translator for exists', () => {
  // Covers the other direction: a `t('typo')` call has no entry in EITHER table,
  // so it renders as the literal key.
  const table = /const dictionaries = \{([\s\S]*?)\n\};/.exec(code)[1];
  const zhPart = table.slice(0, table.indexOf('en: {'));
  const known = new Set([...zhPart.matchAll(/^\s{4}([A-Za-z][A-Za-z0-9_]*):/gm)].map(m => m[1]));

  const asked = new Set([...code.matchAll(/\bt\(\s*'([A-Za-z][A-Za-z0-9_]*)'/g)].map(m => m[1]));
  const missing = [...asked].filter(key => !known.has(key));
  assert.deepEqual(missing, [], `these translation keys do not exist: ${missing.join(', ')}`);
});
