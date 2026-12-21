// node --test tools/check-z-index.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { findLiteralZIndex, SCALE } = require('./check-z-index');

const found = (text, file = 'app/a.component.scss') =>
  findLiteralZIndex([{ file, text }]).map((p) => p.text);

test('a number in a stylesheet is reported with its file, line and text', () => {
  assert.deepEqual(
    findLiteralZIndex([
      { file: 'app/a.scss', text: '.a {\n  position: fixed;\n  z-index: 300;\n}' },
    ]),
    [{ file: 'app/a.scss', line: 3, text: 'z-index: 300' }],
  );
});

test('negative numbers, zero and !important numbers are numbers too', () => {
  assert.deepEqual(found('a { z-index: -1; }\nb { z-index: 0 }\nc { z-index: 999 !important; }'), [
    'z-index: -1',
    'z-index: 0',
    'z-index: 999 !important',
  ]);
});

test('a layer, a layer with an offset, a local order and the keywords pass', () => {
  assert.deepEqual(
    found(
      [
        'a { z-index: layers.$z-dialog; }',
        'b { z-index: $z-navbar - 1; }',
        'c { z-index: layers.local(2); }',
        'd { z-index: layers.$z-stack-lift !important; }',
        'e { z-index: auto; }',
        'f { z-index: inherit; }',
        'g { z-index: unset; }',
      ].join('\n'),
    ),
    [],
  );
});

test('a z-index written in a TypeScript string is reported', () => {
  assert.deepEqual(
    found("ghost.style.cssText = ['position: fixed', 'z-index: 1250'].join(';');", 'app/fly.ts'),
    ['z-index: 1250'],
  );
});

test('a z-index in a component styles array is reported', () => {
  assert.deepEqual(found('styles: [`.skip { z-index: 1100; }`]', 'app/app.component.ts'), [
    'z-index: 1100',
  ]);
});

test('a number written to style.zIndex or a style object is reported; a computed one is not', () => {
  assert.deepEqual(
    found(
      [
        "ghost.style.zIndex = '9999';",
        'el.style.zIndex = 5;',
        'const s = { zIndex: 12 };',
        "menu.style.zIndex = layer !== null ? String(layer + 1) : '';",
        "if (el.style.zIndex === '3') return;",
        'const z = parseInt(style.zIndex, 10);',
      ].join('\n'),
      'app/x.ts',
    ),
    ["zIndex = '9999'", 'zIndex = 5', 'zIndex: 12'],
  );
});

test('a style binding with a number is reported; an index expression is not', () => {
  assert.deepEqual(
    found('<div [style.z-index]="5"></div>\n<div [style.z-index]="i + 1"></div>', 'app/a.html'),
    ['[style.z-index]="5"'],
  );
});

test('a style attribute with a number is reported', () => {
  assert.deepEqual(found('<div style="position: fixed; z-index: 40"></div>', 'app/a.html'), [
    'z-index: 40',
  ]);
});

test('Tailwind z classes in a template are reported, with or without brackets or a variant', () => {
  assert.deepEqual(
    found(
      '<div class="top-bar fixed z-[1000] flex"></div>\n<p class="z-10 md:z-50"></p>',
      'app/a.html',
    ),
    ['z-[1000]', 'z-10', 'z-50'],
  );
});

test('a z class is not read out of a stylesheet, where it would be a selector or a name', () => {
  assert.deepEqual(found('.size-z-10 { color: red; }\n$x: " z-10 ";'), []);
});

test('comments may name the number a layer replaced', () => {
  assert.deepEqual(
    found(
      '// was z-index: 300 under the navbar\n/* z-index: 200 */\na { z-index: layers.$z-dialog; }',
    ),
    [],
  );
});

test('the scale itself is where numbers belong, and is not scanned', () => {
  assert.deepEqual(found('$z-dialog: 1200;\n.x { z-index: 5; }', SCALE), []);
  assert.deepEqual(found('.x { z-index: 5; }', 'styles/_layers-copy.scss'), ['z-index: 5']);
});

test('problems come back by file, then by line', () => {
  const sources = [
    { file: 'b.scss', text: 'a { z-index: 1; }' },
    { file: 'a.scss', text: 'a { z-index: 1; }\nb { z-index: 2; }' },
  ];
  assert.deepEqual(
    findLiteralZIndex(sources).map((p) => `${p.file}:${p.line}`),
    ['a.scss:1', 'a.scss:2', 'b.scss:1'],
  );
});

test('src/ has no literal z-index today', () => {
  const src = path.join(__dirname, '..', 'src');
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) return walk(full);
      return /\.(scss|css|ts|html)$/.test(e.name) && !/\.spec\.ts$/.test(e.name) ? [full] : [];
    });
  const sources = walk(src).map((full) => ({
    file: path.relative(src, full).replace(/\\/g, '/'),
    text: fs.readFileSync(full, 'utf8'),
  }));
  assert.deepEqual(findLiteralZIndex(sources), []);
});
