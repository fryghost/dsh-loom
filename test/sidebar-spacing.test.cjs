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

test('Scheme A: zero-reflow toolbar collapse CSS, B2 CTA, and direct-child observer exist', () => {
  assert.match(
    styles,
    /\[data-sidebar-scrollport\]\[data-loom-tools-collapsed="true"\]\s*>\s*nav\s*\{[^}]*display:\s*none\s*!important/,
    'collapsing the host toolbar uses display: none !important without max-height reflow',
  );
  assert.match(
    styles,
    /\[data-sidebar-scrollport\]\[data-loom-tools-collapsed="true"\][^\{]*\{[^}]*grid-template-rows:\s*0px\s+max-content\s+0px\s+max-content\s*!important/,
    'collapsing the host toolbar also collapses empty grid spacer tracks',
  );
  assert.match(styles, /\.loom-new-chat-cta\s*\{/, 'soft-tinted Row 1 New Chat CTA style is present');
  assert.match(styles, /\.loom-tools-toggle\s*\{/, 'toolbar toggle button style is present');
  assert.doesNotMatch(styles, /\.loom-tools-badge\s*\{/, 'collapsed item count badge is removed');
  assert.doesNotMatch(styles, /\.loom-tools-chevron\s*\{/, 'tools chevron is removed');
  assert.doesNotMatch(
    source.slice(source.indexOf('function createToolsCollapseAction'), source.indexOf('const VALID_TABS')),
    /subtree:\s*true/,
    'createToolsCollapseAction must observe direct children only, never subtree: true',
  );
  assert.match(source, /ctx\.slots\.inject\('sidebar\.session\.action'/, 'registers sidebar.session.action HOC');
  assert.match(source, /name:\s*'sidebar\.session\.action',\s*id:\s*'dsh-loom:tools-collapse'/, 'hoc slot registration provides required options.id');
});

test('Scheme B2: three-bar tabs row with GPU thumb, unified 36px tiles, and cross-tab search hint exist', () => {
  const tabsRule = ruleFor('.loom-tabs');
  assert.match(tabsRule, /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/, 'three equal-width tabs');
  assert.match(styles, /\.loom-tabs-row\s*\{/, 'Row 3 tabs + Manage grid exists');
  assert.match(styles, /\.loom-tab-thumb\s*\{/, 'GPU-composited sliding tab thumb exists');
  assert.match(styles, /\.loom-tile-btn\s*\{/, 'unified 36px right-rail tile style exists');
  assert.match(styles, /\.loom-manage-btn\[aria-expanded="true"\]\s+\.loom-gear-icon/, 'gear rotates when Manage opens');
  assert.doesNotMatch(styles, /\.loom-tab-bar\s*\{/, 'redundant 4th bar (.loom-tab-bar) is removed');
  assert.match(styles, /\.loom-tab\s*\{/, 'tab button style is present');
  assert.match(styles, /\.loom-tab-active\s*\{/, 'active tab style is present');
  assert.match(styles, /\.loom-switch-hint\s*\{/, 'cross-tab search switch hint style is present');
  assert.match(source, /role:\s*'tablist'/, 'tabs expose ARIA tablist role');
  assert.match(source, /role:\s*'tab'/, 'each tab exposes ARIA tab role');
});

test('sidebar search uses 34px tinted surface inside .loom-search-row with clear control and Escape', () => {
  const searchRowRule = ruleFor('.loom-search-row');
  assert.match(searchRowRule, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+36px/, 'aligns with 36px right tile column');
  const searchRule = ruleFor('.loom-search');
  assert.match(searchRule, /height:\s*34px/, 'sidebar search is 34px tall');
  assert.match(searchRule, /border-radius:\s*var\(--dsw-radius-md/, 'uses host radius-md');
  assert.doesNotMatch(source, /className: 'loom-input',\s*\n\s*value: query/,
    'sidebar search does not use the dialog Input atom');
  assert.match(source, /loom-search-clear/, 'a filled field needs a way to empty it');
  assert.match(
    styles,
    /\.loom-search-input::-webkit-search-cancel-button[\s\S]*?appearance:\s*none/,
    'hides native WebKit search cancel button so only .loom-search-clear renders',
  );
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

test('visual polish: 3-size type discipline, tabular-nums, silk current anchor, form controls, focus-visible, perf, and reduced motion', () => {
  assert.doesNotMatch(styles, /font-size:\s*(10|10\.5|11|11\.5|12\.5|13|14)px/, 'no drifted intermediate font sizes remain');
  assert.doesNotMatch(styles, /box-shadow\s+\d+ms/, 'no expensive box-shadow transitions remain');
  assert.match(ruleFor('.loom-sidebar-scroll'), /contain:\s*layout\s+style/, 'sidebar scroll area isolates layout and style');
  assert.match(styles, /\.loom-children\s+\.loom-row-current:not\(\.loom-row-with-silk\)::before/, 'tree child current session lights up tree stem without double vertical line');
  assert.match(styles, /font-variant-numeric:\s*tabular-nums/, 'counts/timestamps/sizes use tabular-nums');
  assert.match(styles, /\.loom-row-current:not\(\.loom-row-with-silk\)::before/, 'current session shows silk indicator bar');
  assert.match(styles, /\.loom-select\s*\{/, 'styled select control exists');
  assert.match(styles, /\.loom-seg-group\s*\{/, 'segmented radio group style exists');
  for (const sel of ['.loom-new-chat-cta:focus-visible', '.loom-tile-btn:focus-visible', '.loom-tab:focus-visible', '.loom-row:focus-visible', '.loom-group-head:focus-visible', '.loom-icon-btn:focus-visible', '.loom-silk-pill:focus-visible']) {
    assert.ok(styles.includes(sel), `missing focus-visible ring for ${sel}`);
  }
  const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{([^}]*\{[^}]*\})\s*\}/.exec(styles);
  assert.ok(reduced, 'prefers-reduced-motion block exists');
  assert.match(reduced[1], /\.loom-row/, 'reduced motion covers session rows');
  assert.match(reduced[1], /\.loom-tab-thumb/, 'reduced motion covers sliding tab thumb');
  assert.match(reduced[1], /\.loom-gear-icon/, 'reduced motion covers manage gear rotation');
  assert.match(reduced[1], /\.loom-tile-btn/, 'reduced motion covers icon tiles');
  assert.match(reduced[1], /\.loom-tab\b/, 'reduced motion covers tabs');
  assert.match(reduced[1], /\.loom-seg-btn/, 'reduced motion covers segmented controls');
  assert.match(reduced[1], /animation:\s*none/, 'reduced motion disables nav fade animation');
});
