// node --test tools/check-csp-build.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { findInlineCode } = require('./check-csp-build');

const page = (head) =>
  `<!doctype html><html><head>${head}</head><body><app-root></app-root></body></html>`;
const CLEAN = page(
  '<link rel="stylesheet" href="styles.css"><script src="main.js" type="module"></script>' +
    '<noscript><link rel="stylesheet" href="styles.css"></noscript>',
);

test('a page that loads only files passes', () => {
  assert.deepEqual(findInlineCode(CLEAN), []);
});

test('the critical-CSS onload handler is found', () => {
  const found = findInlineCode(
    page(`<link rel="stylesheet" href="styles.css" media="print" onload="this.media='all'">`),
  );
  assert.equal(found.length, 1);
  assert.match(found[0], /^inline handler onload in <link rel="stylesheet"/);
});

test('an inline script is found, a script with src is not', () => {
  const found = findInlineCode(page('<script src="a.js"></script><script>window.x = 1</script>'));
  assert.deepEqual(found, ['inline <script>']);
});

test('a javascript: URL is found', () => {
  assert.equal(findInlineCode(page('<a href="javascript:alert(1)">x</a>')).length, 1);
});

test('a data- attribute or a value containing "on" is not a handler', () => {
  assert.deepEqual(
    findInlineCode(page('<div data-onload="1" class="online" title="on=1"></div>')),
    [],
  );
});

test('the command fails on a blocked page and passes a clean one', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-csp-build-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (html) => {
    const file = path.join(dir, 'index.html');
    fs.writeFileSync(file, html);
    return spawnSync(process.execPath, [path.join(__dirname, 'check-csp-build.js'), file], {
      encoding: 'utf8',
    });
  };

  const blocked = run(page('<link rel="stylesheet" href="s.css" onload="x()">'));
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /inline handler onload/);
  assert.equal(run(CLEAN).status, 0);
});

test('a missing build fails rather than passing unchecked', () => {
  const missing = path.join(os.tmpdir(), 'check-csp-build-missing', 'index.html');
  const result = spawnSync(
    process.execPath,
    [path.join(__dirname, 'check-csp-build.js'), missing],
    {
      encoding: 'utf8',
    },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /not found/);
});
