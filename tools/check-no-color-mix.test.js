// node --test tools/check-no-color-mix.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { findColorMix } = require('./check-no-color-mix');

const src = (text, file = 'a.scss') => [{ file, text }];

test('a color-mix() declaration is reported with its file and line', () => {
  const found = findColorMix(
    src('.a {\n  color: red;\n  background: color-mix(in srgb, red 10%, transparent);\n}'),
  );
  assert.deepEqual(found, [{ file: 'a.scss', line: 3 }]);
});

test('every use is reported, in templates and component styles too', () => {
  const found = findColorMix([
    ...src('.a { background: color-mix(in srgb, red 10%, blue); }', 'a.scss'),
    ...src('<i style="color: color-mix(in srgb, red, blue)"></i>', 'a.html'),
    ...src("styles: ['.a { color: COLOR-MIX(in srgb, red, blue) }']", 'a.ts'),
  ]);
  assert.deepEqual(
    found.map((p) => p.file),
    ['a.scss', 'a.html', 'a.ts'],
  );
});

test('whitespace before the parenthesis does not hide a use', () => {
  const found = findColorMix(
    src(
      '.a { background: color-mix (in srgb, red, blue); }\n.b { x: Color-Mix\n(in srgb, red, blue); }',
    ),
  );
  assert.deepEqual(
    found.map((p) => p.line),
    [1, 2],
  );
});

test('code after a trailing comment on another line is still scanned', () => {
  const found = findColorMix(
    src('.a { color: red; } // note\n.b { color: color-mix(in srgb, red, blue); }'),
  );
  assert.deepEqual(found, [{ file: 'a.scss', line: 2 }]);
});

test('a comment that names color-mix() is not a use', () => {
  const text =
    '// not color-mix(): iOS 15\n/* color-mix( */\n<!-- color-mix( -->\n.a { color: red; }';
  assert.deepEqual(findColorMix(src(text)), []);
});

test('a fixed translucent colour is not a use', () => {
  assert.deepEqual(findColorMix(src('.a { background: rgb(184 0 224 / 12%); }')), []);
});
