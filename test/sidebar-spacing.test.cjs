/**
 * Spacing, layout, and DSH 0.3 alignment contracts for the Phase 1 (v0.2.8)
 * sidebar redesign (Scheme A toolbar collapse + Scheme 2B icon segmented tabs).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const source = readFileSync(join(__dirname, '..', 'src', 'client.cjs'), 'utf8');
const styles = /const STYLES = `([\s\S]*?)`;/.exec(source)[1];

function ruleFor(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(styles);
  assert.ok(match !== null, `no rule for ${selector}`);
  return match[1];
}

test('Scheme A: top toolbar collapse CSS and slot registration exist', () => {
  assert.match(
    styles,
    /\[data-sidebar-scrollport\]\[data-loom-tools-collapsed="true"\]\s*>\s*nav\s*\{/,
    'collapsing the host toolbar requires the data-loom-tools-collapsed selector',
  );
  assert.match(styles, /\.loom-tools-toggle\s*\{/, 'toolbar toggle button style is present');
  assert.match(styles, /\.loom-tools-badge\s*\{/, 'collapsed item count badge style is present');
  assert.match(source, /ctx\.slots\.inject\('sidebar\.session\.action'/, 'registers sidebar.session.action HOC');
  assert.match(source, /name:\s*'sidebar\.session\.action',\s*id:\s*'dsh-loom:tools-collapse'/, 'hoc slot registration provides required options.id');
});

test('Scheme 2B: three-way compact segmented tabs and cross-tab search hint exist', () => {
  const tabsRule = ruleFor('.loom-tabs');
  assert.match(tabsRule, /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/, 'three equal-width tabs');
  assert.match(styles, /\.loom-tab\s*\{/, 'tab button style is present');
  assert.match(styles, /\.loom-tab-active\s*\{/, 'active tab style is present');
  assert.match(styles, /\.loom-tab-bar\s*\{/, 'per-tab action bar style is present');
  assert.match(styles, /\.loom-switch-hint\s*\{/, 'cross-tab search switch hint style is present');
  assert.match(source, /role:\s*'tablist'/, 'tabs expose ARIA tablist role');
  assert.match(source, /role:\s*'tab'/, 'each tab exposes ARIA tab role');
});

test('sidebar search uses 32px tinted surface with clear control and Escape', () => {
  const searchRule = ruleFor('.loom-search');
  assert.match(searchRule, /height:\s*32px/, 'sidebar search is 32px tall');
  assert.match(searchRule, /border-radius:\s*var\(--dsw-radius-md/, 'uses host radius-md');
  assert.doesNotMatch(source, /className: 'loom-input',\s*\n\s*value: query/,
    'sidebar search does not use the dialog Input atom');
  assert.match(source, /loom-search-clear/, 'a filled field needs a way to empty it');
  assert.match(source, /key === 'Escape'/, 'Escape must clear the query');
});

test('DSH 0.3 alignment: L2 group rows and L3 session rows share 32px geometry and paint-inset clip', () => {
  const groupRule = ruleFor('.loom-group-head');
  const rowRule = ruleFor('.loom-row');
  assert.match(groupRule, /height:\s*32px/, 'L2 group row is 32px tall');
  assert.match(rowRule, /min-height:\s*32px/, 'L3 session row has 32px min-height');
  assert.match(groupRule, /--dsh-sidebar-paint-inset/, 'L2 group uses host paint-inset');
  assert.match(rowRule, /--dsh-sidebar-paint-inset/, 'L3 row uses host paint-inset');
  assert.match(groupRule, /background-clip:\s*padding-box/, 'L2 group clips hover background inside paint-inset');
  assert.match(rowRule, /background-clip:\s*padding-box/, 'L3 row clips hover background inside paint-inset');
});

test('L2 group rows swap type glyph to chevron on hover/focus/menu-open and pin open menus', () => {
  assert.match(styles, /\.loom-group-head:hover\s+\.loom-group-glyph/, 'hides type glyph on hover');
  assert.match(styles, /\.loom-group-head:hover\s+\.loom-group-chevron/, 'shows chevron on hover');
  assert.match(styles, /\.loom-row\.loom-menu-open\s+\.loom-actions/, 'pins session row actions when menu is open');
  assert.match(styles, /\.loom-group-head\.loom-menu-open\s+\.loom-actions/, 'pins group row actions when menu is open');
});

test('sidebar uses localStorage persistence and optional useSectionScroller probe', () => {
  assert.match(source, /dsh-loom:tools-collapsed/, 'persists toolbar collapse state');
  assert.match(source, /dsh-loom:active-tab/, 'persists active tab');
  assert.match(source, /dsh-loom:collapsed-groups/, 'persists collapsed groups');
  assert.match(source, /SectionScrollerProbe/, 'isolates optional useSectionScroller hook in a probe component');
});
