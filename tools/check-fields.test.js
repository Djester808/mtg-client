const test = require('node:test');
const assert = require('node:assert/strict');
const { fieldSelectors, scan, errors } = require('./check-fields');

const one = (html, scss = '', global = '') =>
  scan([{ file: 'a.html', html, scss }], global)['a.html'];
const styled = '.wrap .box { @include ctl-field; }';

test('a native select and a datalist fail even when ctl-field styles them', () => {
  assert.deepEqual(
    one(
      '<select name="s"></select><datalist id="d"></datalist>',
      'select, datalist { @include ctl-field; }',
    ),
    { 'select name=s': 1, 'datalist id=d': 1 },
  );
});

test('a text input fails unless a rule of its own component includes ctl-field', () => {
  assert.deepEqual(one('<input name="q" />'), { 'input name=q': 1 });
  assert.equal(one('<input class="box" />', styled), undefined);
  assert.deepEqual(one('<input class="other" />', styled), { 'input class=other': 1 });
  assert.deepEqual(one('<input class="box" />', '.box { color: red; }'), { 'input class=box': 1 });
});

test('every text type is judged, and no other type', () => {
  const inputs = ['', 'text', 'search', 'email', 'password', 'number', 'url']
    .map((type, i) => `<input name="t${i}" type="${type}" />`)
    .join('');
  assert.equal(Object.keys(one(inputs + '<input name="d" [type]="kind" />')).length, 8);
  const others = ['checkbox', 'radio', 'file', 'range', 'color', 'hidden', 'submit', 'button']
    .map((type) => `<input type="${type}" />`)
    .join('');
  assert.equal(one(others), undefined);
});

test('a global rule counts only when the template has all its classes', () => {
  const global = '.bar { input { @include ctl-field; } }';
  assert.deepEqual(one('<input name="q" />', '', global), { 'input name=q': 1 });
  assert.equal(one('<div class="bar"><input name="q" /></div>', '', global), undefined);
});

test('selectors are flattened through nesting, lists, & and :is', () => {
  const scss = `.a, .b { @include can-hover { & :is(select, input).c { @include ctl-field; } } }`;
  assert.deepEqual(fieldSelectors(scss).sort(), [
    '.a input.c',
    '.a select.c',
    '.b input.c',
    '.b select.c',
  ]);
  assert.deepEqual(fieldSelectors('// .x { @include ctl-field; }\n.y { color: red; }'), []);
});

const baseline = (source, browser = {}) => ({ source, browser });

test('the baseline must match: a new control and a stale entry both fail', () => {
  const found = { 'a.html': { 'input name=q': 1 } };
  assert.deepEqual(errors(found, baseline(found)), []);
  assert.match(errors(found, baseline({}))[0], /use app-select-menu or ctl-field/);
  assert.match(errors({}, baseline(found))[0], /stale baseline entry, lower it .* to 0/);
  assert.match(
    errors(found, baseline({ 'a.html': { 'input name=q': 2 } }))[0],
    /stale baseline entry/,
  );
});

test('against the base neither the source nor the browser section may grow', () => {
  const found = { 'a.html': { 'input name=q': 1 } };
  const old = { desktop: { home: ['input q: height'] } };
  assert.deepEqual(errors(found, baseline(found, old), baseline(found, old)), []);
  assert.match(errors(found, baseline(found), baseline({}))[0], /may only shrink/);
  const grown = { desktop: { home: ['input q: height', 'input q: contrast'] } };
  assert.deepEqual(errors(found, baseline(found, grown), baseline(found, old)), [
    'browser desktop home: input q: contrast: the baseline may only shrink',
  ]);
});
