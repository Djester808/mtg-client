const { test } = require('node:test');
const assert = require('node:assert/strict');
const file = 'src/example.scss';
const entry = { count: 1, reason: 'Existing caption' };
const baseline = { [file]: { 'font-size: 11px': entry } };
function check(text, allowed = {}, name = file) {
  const { scan, errors } = require('./check-small-text');
  return errors(scan(name, text), allowed);
}
for (const size of ['11px', '0.7rem', 'calc(11px * var(--text-scale, 1))', '.74em']) {
  test(size + ' fails', () =>
    assert.deepEqual(check('.x { font-size: ' + size + '; }'), [
      file + ' font-size: ' + size + ' (found 1, allowed 0)',
    ]),
  );
}
test('12px and comments pass', () =>
  assert.deepEqual(
    check('/* font-size:9px */ .x {font-size:12px;font: .75rem/10px Arial;} // font-size: 8px'),
    [],
  ));
test('missing entry fails', () =>
  assert.deepEqual(check('', baseline), [file + ' font-size: 11px (found 0, allowed 1)']));
test('extra copy fails', () =>
  assert.deepEqual(check('font-size:11px;font-size: 11px;', baseline), [
    file + ' font-size: 11px (found 2, allowed 1)',
  ]));
test('matching count passes', () => assert.deepEqual(check('font-size:11px;', baseline), []));
test('component shorthand', () =>
  assert.deepEqual(check('styles: [\x60.a {font:bold 10px/14px Arial}\x60]', {}, 'src/a.ts'), [
    'src/a.ts font: bold 10px/14px Arial (found 1, allowed 0)',
  ]));
test('inline styles excluding HTML comments', () =>
  assert.deepEqual(check('<!-- font-size:8px --><p style="font-size:9px">', {}, 'src/a.html'), [
    'src/a.html font-size: 9px (found 1, allowed 0)',
  ]));
test('a subtraction is not a literal size', () =>
  assert.deepEqual(check('font-size:calc(var(--size) - 1px);'), []));
test('Angular inline pixel binding', () =>
  assert.deepEqual(check('<p [style.fontSize.px]="11">', {}, 'src/a.html'), [
    'src/a.html font-size: 11px (found 1, allowed 0)',
  ]));
test('a stale count fails even when one copy remains', () =>
  assert.deepEqual(
    check('font-size:11px;', { [file]: { 'font-size: 11px': { ...entry, count: 2 } } }),
    [file + ' font-size: 11px (found 1, allowed 2)'],
  ));
test('a spacing fallback inside a clamped size is not text', () =>
  assert.deepEqual(
    check('font-size:clamp(var(--type-min), calc(100cqi - var(--inset, 10px)), 1em);'),
    [],
  ));
test('comments adjacent to a rule are ignored', () =>
  assert.deepEqual(check('.x {//font-size:10px;\n}'), []));
test('shorthand with a variable size ignores literal line height', () =>
  assert.deepEqual(check('font: bold var(--size)/10px Arial;'), []));
test('inline Angular string bindings count too', () =>
  assert.deepEqual(check(`<b [style.font-size]="'0.6em'">`, {}, 'src/a.html'), [
    'src/a.html font-size: 0.6em (found 1, allowed 0)',
  ]));
test('an empty file entry is stale', () =>
  assert.deepEqual(check('', { [file]: {} }), ['Empty exception list: ' + file]));

for (const size of [
  'min(14px, .7em)',
  'max(calc(16px * .3), .6rem)',
  'clamp(1vw, 16px, 11px)',
  'min(calc(1rem - 1px), 10pt, 8pt) !important',
  '8pt',
  'small',
  'x-small',
  'xx-small',
  'smaller',
]) {
  test(size + ' is below the floor', () =>
    assert.deepEqual(check('font-size:' + size + ';'), [
      file + ' font-size: ' + size + ' (found 1, allowed 0)',
    ]),
  );
}
for (const [source, expected] of [
  ['font: bold min(1rem, 10px)/1.5 Arial;', 'font: bold min(1rem, 10px)/1.5 Arial'],
  ['--caption: 10px; font-size:var(--caption, 1em);', 'font-size: var(--caption, 1em)'],
  ['$caption: 10px; font: bold $caption Arial;', 'font: bold $caption Arial'],
  ['--caption: 8pt; font-size:var(--caption);', 'font-size: var(--caption)'],
  [`<b [ngStyle]="{'font-size':'10px'}">`, 'font-size: 10px'],
  [`<b [ngStyle]="{fontSize: 'small'}">`, 'font-size: small'],
  ['<b [style.font-size.rem]=".7">', 'font-size: .7rem'],
  ['<b [style.font-size.em]="0.5">', 'font-size: 0.5em'],
])
  test(source, () =>
    assert.deepEqual(check(source), [file + ' ' + expected + ' (found 1, allowed 0)']),
  );
test('ignore safe floors, unused variables and offsets', () =>
  assert.deepEqual(
    check(
      'font: bold max(10px, 1rem) Arial; $gap:5px;--gap:6px;font-size:max(10px,12px);font-size:clamp(9pt,1em,10px);font-size:max(var(--type-min),10px);font-size:min(1rem,calc(100% - 1px));',
    ),
    [],
  ));
for (const count of [0, 1])
  test('reject growth from ' + count, () => {
    const { errors, scan } = require('./check-small-text');
    const next = { [file]: { 'font-size: 11px': { ...entry, count: count + 1 } } };
    assert.deepEqual(
      errors(scan(file, 'font-size:11px;'.repeat(count + 1)), next, count ? baseline : {}),
      ['Increased exception: ' + file + ' font-size: 11px'],
    );
  });
