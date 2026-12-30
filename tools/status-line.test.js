// The standing status line lies over every window (MtgEngine#1098). A backdrop or full-screen
// sheet that does not use `below-status-line` has its title and Close under it. Every
// `position: fixed` rule that covers the screen (`inset: 0`) is in one of the lists below, so
// a new one has to be put in one.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { stripComments } = require('./strip-comments');

const SRC = path.join(__dirname, '..', 'src');

// Files whose full-screen rules take the shared rule.
const SHARED = [
  'app/components/card-modal/card-modal.component.scss',
  'app/components/card-search-panel/build-search-tools.component.scss',
  'app/components/collection-import/collection-import.component.scss',
  'app/components/deck-suggestions-panel/deck-suggestions-panel.component.scss',
  'app/components/keyword-sheet/keyword-sheet.component.scss',
  'app/explore/explore.component.scss',
  'app/tools/life-counter/background-picker/background-picker.component.scss',
  'app/tools/life-counter/seat-sheet/seat-sheet.component.scss',
  'styles/_dialog.scss',
  'styles/global.scss',
];

// Files whose full-screen rules need none, and why.
const EXEMPT = {
  'app/app.component.ts': 'the shell, which starts at --nav-top',
  'app/deck/deck-build/deck-build.component.scss':
    'the Build host; its workspace pads by --status-h',
  'app/community/players-list/players-list.component.scss': 'decoration behind the page',
  'app/forum/forum-detail/forum-detail.component.scss': 'decoration behind the page',
  'app/forum/forum-list/forum-list.component.scss': 'decoration behind the page',
  'app/components/brand-intro/brand-intro.component.scss': 'the splash, with nothing to press',
  'app/components/card-grid-filters/card-grid-filters.component.scss':
    'a scrim; its sheet hangs from the foot, no taller than what --nav-top leaves',
  'app/components/collection-filters/collection-filters.component.scss':
    'a popover sheet at the foot, in the top layer over the line',
  'app/components/navbar/navbar.component.scss': 'the bar and its menus, around the line',
  'app/testing/xss-payloads.ts': 'test data',
  'styles/_workspace-responsive.scss': 'side panels that start at --nav-top',
};

const files = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return files(full);
    return /\.(scss|css|ts)$/.test(e.name) && !e.name.endsWith('.spec.ts') ? [full] : [];
  });

/** Whether some rule is both `position: fixed` and pinned to all four edges. */
const coversScreen = (source) =>
  stripComments(source)
    .split(/[{}]/)
    .some((block) => /position:\s*fixed/.test(block) && /inset:\s*[^;]*\b0(px)?\b/.test(block));

test('every full-screen fixed window is below the status line or says why not', () => {
  const found = files(SRC)
    .filter((f) => coversScreen(fs.readFileSync(f, 'utf8')))
    .map((f) => path.relative(SRC, f).replaceAll('\\', '/'));
  assert.deepStrictEqual(
    found.filter((f) => !SHARED.includes(f) && !(f in EXEMPT)),
    [],
  );
  for (const f of SHARED)
    assert.match(fs.readFileSync(path.join(SRC, f), 'utf8'), /@include below-status-line/, f);
});
