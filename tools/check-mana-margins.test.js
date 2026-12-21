// node --test tools/check-mana-margins.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const postcss = require('postcss');
const tailwindcss = require('tailwindcss');
const config = require('../tailwind.config.js');
const { findManaMargins, builtStylesheet } = require('./check-mana-margins');

// What mana-font itself ships for two generic symbols, minified as the production build is.
const MANA_FONT =
  '.ms-2{margin-left:inherit!important}.ms-2:before{content:"\\e602"}.ms-3:before{content:"\\e603"}';

test('the rule Tailwind shipped for ms-3 is found', () => {
  assert.deepEqual(findManaMargins(`${MANA_FONT}.ms-3{margin-inline-start:.75rem}`), [
    '.ms-3 { margin-inline-start:.75rem }',
  ]);
});

test("mana-font's own rules, the app's scoped rules and other classes' margins pass", () => {
  const css =
    MANA_FONT +
    '.cost .ms-3{margin-inline-start:2px}' +
    '.seat-name{margin-inline-start:auto}' +
    '.ms-\\[a-z0-9-\\]{margin-inline-start:a-z0-9-}';
  assert.deepEqual(findManaMargins(css), []);
});

test('a rule inside a media query, or one name of a selector list, is found', () => {
  const css =
    '@media (min-width:640px){.sm\\:p-2{padding:.5rem}.ms-20{margin-inline-start:5rem}}' +
    '.mt-1,.ms-0{color:red;margin-inline-start:0}';
  assert.deepEqual(findManaMargins(css), [
    '.ms-20 { margin-inline-start:5rem }',
    '.ms-0 { color:red;margin-inline-start:0 }',
  ]);
});

/** The utilities the repo's Tailwind config generates for one template. */
const utilities = async (html) =>
  (
    await postcss([
      tailwindcss({ ...config, content: [{ raw: html, extension: 'html' }] }),
    ]).process('@tailwind utilities;', { from: undefined })
  ).css;

test('the Tailwind config gives no mana symbol class a margin, and still builds margin utilities', async () => {
  const css = await utilities(
    '<i class="ms ms-0 ms-1 ms-3 ms-12 ms-20 ms-auto ms-px ms-0.5"></i><p class="mb-2 ml-1"></p>',
  );
  assert.deepEqual(findManaMargins(css), []);
  assert.doesNotMatch(css, /\.ms-/);
  assert.match(css, /\.mb-2 \{\s*margin-bottom: 0\.5rem/);
  assert.match(css, /\.ml-1 \{\s*margin-left: 0\.25rem/);
});

test('the CLI fails on a stylesheet with the rule and passes one without it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-margins-'));
  const run = (css) => {
    const file = path.join(dir, 'styles-ABC123.css');
    fs.writeFileSync(file, css);
    return spawnSync(process.execPath, [path.join(__dirname, 'check-mana-margins.js'), file], {
      encoding: 'utf8',
    });
  };
  const bad = run(`${MANA_FONT}.ms-3{margin-inline-start:.75rem}`);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /\.ms-3 \{ margin-inline-start:\.75rem \}/);
  const good = run(MANA_FONT);
  assert.equal(good.status, 0, good.stderr);
  assert.equal(builtStylesheet(dir), path.join(dir, 'styles-ABC123.css'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the CLI fails when there is no build to read', () => {
  const missing = path.join(os.tmpdir(), 'no-such-build', 'styles.css');
  const result = spawnSync(
    process.execPath,
    [path.join(__dirname, 'check-mana-margins.js'), missing],
    {
      encoding: 'utf8',
    },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /not found; run ng build --configuration production first/);
});
