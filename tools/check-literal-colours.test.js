// node --test tools/check-literal-colours.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { findLiteralColours, TOKENISED } = require('./check-literal-colours');

const src = (text, file = 'a.scss') => [{ file, text }];
const lines = (text) => findLiteralColours(src(text)).map((p) => p.line);

test('a hex colour is reported with its file, line and text', () => {
  assert.deepEqual(findLiteralColours(src('.a {\n  color: red;\n  background: #131210;\n}')), [
    { file: 'a.scss', line: 3, text: '#131210' },
  ]);
});

test('short, long and alpha hex forms are all reported', () => {
  assert.deepEqual(lines('a: #fff;\nb: #ffff;\nc: #ffffff;\nd: #ffffffff;'), [1, 2, 3, 4]);
});

test('rgb, rgba, hsl and hsla functions are reported, spaced or not', () => {
  assert.deepEqual(
    lines('a: rgb(1 2 3 / 4%);\nb: rgba(0,0,0,.5);\nc: hsl(0 0% 0%);\nd: HSLA (0 0% 0% / 1);'),
    [1, 2, 3, 4],
  );
});

test('a literal inside a var() fallback is still a literal', () => {
  assert.deepEqual(lines('a: var(--x, #ffffff);'), [1]);
});

test('tokens, transparent, currentColor and Sass interpolation pass', () => {
  assert.deepEqual(
    lines(
      'a: var(--bg-surface);\nb: transparent;\nc: #{$name};\nd: 1px solid var(--border-dim);\ne: currentColor;',
    ),
    [],
  );
});

test('a comment may name the colour it replaced', () => {
  assert.deepEqual(lines('// was #131210 and rgba(0, 0, 0, 0.5)\n/* #fff */\na: var(--x);'), []);
});

test('code after a comment on an earlier line is still scanned', () => {
  assert.deepEqual(lines('// note\n.a { color: #abc; }'), [2]);
});

test('every stylesheet on the list is clean today', () => {
  const sources = TOKENISED.map((file) => ({
    file,
    text: fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8'),
  }));
  assert.deepEqual(findLiteralColours(sources), []);
});
