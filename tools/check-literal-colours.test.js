// node --test tools/check-literal-colours.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { findLiteralColours, TOKENISED } = require('./check-literal-colours');

const src = (text, file = 'a.scss') => [{ file, text }];
const lines = (text) => findLiteralColours(src(text)).map((p) => p.line);
const found = (text) => findLiteralColours(src(text)).map((p) => p.text);

test('a hex colour is reported with its file, line and text', () => {
  assert.deepEqual(findLiteralColours(src('.a {\n  display: flex;\n  background: #131210;\n}')), [
    { file: 'a.scss', line: 3, text: '#131210' },
  ]);
});

test('short, long and alpha hex forms are all reported', () => {
  assert.deepEqual(lines('a: #fff;\nb: #ffff;\nc: #ffffff;\nd: #aabbcc80;'), [1, 2, 3, 4]);
});

test('rgb, rgba, hsl, hsla and color() are reported, spaced or not', () => {
  assert.deepEqual(
    lines(
      'a: rgb(1 2 3 / 4%);\nb: rgba(0,0,0,.5);\nc: hsl(0 0% 0%);\nd: HSLA (0 0% 0% / 1);\ne: color(srgb 1 0 0);',
    ),
    [1, 2, 3, 4, 5],
  );
});

test('a named colour is reported as the value of a colour property', () => {
  assert.deepEqual(
    found(
      'a { color: red; }\nb { border: 1px solid White; }\nc { box-shadow: 0 0 4px black; }\nd { fill: rebeccapurple; }',
    ),
    ['red', 'White', 'black', 'rebeccapurple'],
  );
});

test('a column rule and a Sass function that only ends in color( are judged correctly', () => {
  assert.deepEqual(found('a { column-rule: 1px solid red; }\nb { margin: tint-color(1) }'), [
    'red',
  ]);
});

test('problems come back by file, then by line, whichever kind found them', () => {
  const sources = [
    { file: 'b.scss', text: 'a { color: red; }' },
    { file: 'a.scss', text: 'a { color: red; }\nb { color: #fff; }' },
  ];
  assert.deepEqual(
    findLiteralColours(sources).map((p) => `${p.file}:${p.line}`),
    ['a.scss:1', 'a.scss:2', 'b.scss:1'],
  );
});

test('a named colour on the right line of a multi-line value', () => {
  assert.deepEqual(
    lines('a {\n  background:\n    linear-gradient(to right, #fff, navy);\n}'),
    [3, 3],
  );
});

test('a literal inside a var() fallback is still a literal', () => {
  assert.deepEqual(found('a: var(--x, #ffffff);\nb { color: var(--x, red); }'), ['#ffffff', 'red']);
});

test('tokens, transparent, currentColor, system colours and Sass names pass', () => {
  assert.deepEqual(
    lines(
      [
        'a: var(--bg-surface);',
        'b { background: transparent; }',
        'c: #{$name};',
        'd { border: 1px solid var(--border-dim); }',
        'e { color: currentColor; }',
        'f { color: var(--accent-red); background: var(--red-accent-pressed); }',
        'g { color: $red; }',
        'h { outline: 2px solid Highlight; border-color: CanvasText; }',
      ].join('\n'),
    ),
    [],
  );
});

test('a colour word outside a colour property or inside url() is not a colour', () => {
  assert.deepEqual(
    lines(
      '.red { display: flex; }\n.a:not(.white) { padding: 0; }\nb { background: url(red.png) no-repeat; }\nc { font-family: Tan; }',
    ),
    [],
  );
});

test('a comment may name the colour it replaced', () => {
  assert.deepEqual(
    lines('// was #131210 and rgba(0, 0, 0, 0.5)\n/* #fff and color: red */\na: var(--x);'),
    [],
  );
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
