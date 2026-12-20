// node --test tools/check-undefined-tokens.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { findUndefined, findDefinitions, stripComments } = require('./check-undefined-tokens');

const src = (text, file = 'a.scss') => [{ file, text }];
const names = (sources) => findUndefined(sources).map((p) => p.name);

test('a var() with no fallback and no definition is reported with its line', () => {
  const found = findUndefined(src('.a {\n  color: var(--text);\n}'));
  assert.deepEqual(found, [{ file: 'a.scss', name: 'text', line: 2 }]);
});

test('a token declared in a stylesheet is defined', () => {
  assert.deepEqual(names(src(':root { --text: #fff; }\n.a { color: var(--text); }')), []);
});

test('a var() with a fallback is never reported', () => {
  assert.deepEqual(names(src('.a { color: var(--nope, #fff); }')), []);
});

test('the inner var() of a fallback chain is reported when it is undefined', () => {
  assert.deepEqual(names(src('.a { color: var(--nope, var(--also-nope)); }')), ['also-nope']);
});

test('a token set with style.setProperty is defined', () => {
  const ts = "el.style.setProperty('--left', left + 'px');";
  assert.deepEqual(names([...src(ts, 'a.ts'), ...src('.a { left: var(--left); }')]), []);
});

test('a token bound with [style.--x] is defined', () => {
  const html = '<div [style.--card-zoom]="zoom"></div>';
  assert.deepEqual(names([...src(html, 'a.html'), ...src('.a { zoom: var(--card-zoom); }')]), []);
});

test('a token set in an inline style attribute or a quoted TypeScript key is defined', () => {
  assert.deepEqual(findDefinitions('<i style="--n: 3"></i>'), new Set(['n']));
  assert.deepEqual(findDefinitions("const s = { '--w': '4px' };"), new Set(['w']));
});

test('a registered @property is defined', () => {
  assert.deepEqual(
    names(src('@property --angle { syntax: "<angle>"; }\n.a { x: var(--angle); }')),
    [],
  );
});

test('a definition in one file satisfies a use in another', () => {
  const sources = [
    ...src(':host { --gap: 4px; }', 'a.scss'),
    ...src('.b { gap: var(--gap); }', 'b.scss'),
  ];
  assert.deepEqual(names(sources), []);
});

test('a use of a name that only a longer name defines is still reported', () => {
  assert.deepEqual(names(src(':root { --text-primary: #fff; }\n.a { color: var(--text); }')), [
    'text',
  ]);
});

test('a commented-out use is ignored and does not shift line numbers', () => {
  const text = '/* var(--ghost)\n   var(--ghost) */\n.a { color: var(--real); }';
  assert.equal(stripComments(text).split('\n').length, 3);
  assert.deepEqual(findUndefined(src(text)), [{ file: 'a.scss', name: 'real', line: 3 }]);
});

test('a // line comment is neither a use nor a definition', () => {
  const text = '// was var(--ghost)\n// Not --gone: it counts the inset\n.a { top: var(--gone); }';
  assert.deepEqual(findUndefined(src(text)), [{ file: 'a.scss', name: 'gone', line: 3 }]);
});

test('an HTML comment is not a definition', () => {
  const sources = [...src('<!--gone: x -->', 'a.html'), ...src('.a { top: var(--gone); }')];
  assert.deepEqual(names(sources), ['gone']);
});

test('a // that does not open a comment keeps the rest of the line', () => {
  const text = '.a { background: url(//cdn.example/x.png); color: var(--real); }';
  assert.deepEqual(names(src(text)), ['real']);
});

test('a computed TypeScript key is a definition', () => {
  assert.deepEqual(findDefinitions("const s = { ['--w']: '4px' };"), new Set(['w']));
});

test('a name built by interpolation is not resolved, so it is not reported', () => {
  assert.deepEqual(names(src('.a { padding: var(--safe-#{$edge}); }')), []);
});
