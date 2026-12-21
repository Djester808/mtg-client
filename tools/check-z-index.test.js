// node --test tools/check-z-index.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { findLiteralZIndex, walk, SCALE } = require('./check-z-index');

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
        'e2 { z-index: auto !important; }',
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

test('a camelCase or host style binding with a number is reported; an expression is not', () => {
  assert.deepEqual(
    found(
      [
        '<div [style.zIndex]="5"></div>',
        `<div [style.z-index]="'7'"></div>`,
        `host: { '[style.z-index]': '3', '[style.zIndex]': 'layer + 1' },`,
      ].join('\n'),
      'app/a.component.ts',
    ),
    [`[style.zIndex]="5"`, `[style.z-index]="'7'"`, `[style.z-index]': '3'`],
  );
});

test('a quoted z-index key, setProperty and a HostBinding with a number are reported', () => {
  assert.deepEqual(
    found(
      [
        `<div [ngStyle]="{'z-index': 5}"></div>`,
        "el.style.setProperty('z-index', '9');",
        "@HostBinding('style.z-index') z = 2;",
        "el.style.setProperty('z-index', String(layer + 1));",
        "@HostBinding('style.z-index') get z() { return this.i; }",
        `const s = { 'z-index': this.order };`,
      ].join('\n'),
      'app/a.component.ts',
    ),
    [`'z-index': 5`, `'z-index', '9'`, `'style.z-index') z = 2`],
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
    // Rules are matched one after another: the Tailwind class on line 1 is found after the
    // declaration on line 2, and still comes back first.
    { file: 'c.html', text: '<div class="z-10"></div>\n<p style="z-index: 3"></p>' },
  ];
  assert.deepEqual(
    findLiteralZIndex(sources).map((p) => `${p.file}:${p.line}`),
    ['a.scss:1', 'a.scss:2', 'b.scss:1', 'c.html:1', 'c.html:2'],
  );
});

test('the walk reads stylesheets, templates and code, and skips specs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-z-index-'));
  try {
    fs.mkdirSync(path.join(dir, 'app'));
    for (const name of ['a.scss', 'b.css', 'app/c.ts', 'app/c.html', 'app/c.spec.ts', 'd.md']) {
      fs.writeFileSync(path.join(dir, name), '');
    }
    const files = walk(dir).map((f) => path.relative(dir, f).replace(/\\/g, '/'));
    assert.deepEqual(files.sort(), ['a.scss', 'app/c.html', 'app/c.ts', 'b.css']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('src/ has no literal z-index today', () => {
  const src = path.join(__dirname, '..', 'src');
  const sources = walk(src).map((full) => ({
    file: path.relative(src, full).replace(/\\/g, '/'),
    text: fs.readFileSync(full, 'utf8'),
  }));
  assert.deepEqual(findLiteralZIndex(sources), []);
});
