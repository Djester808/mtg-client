// node --test tools/check-may-truncate.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { findMarks } = require('./check-may-truncate');

const src = (text, file = 'a.html') => [{ file, text }];
const WHY = 'wraps first; the sheet title reads it whole';

test('small type needs its own comment, even beside an allowed ellipsis', () => {
  const marks = findMarks(
    src(`<!-- may-truncate: ${WHY} -->
<b data-may-be-small data-may-truncate>x</b>
<!-- data-may-be-small -->
<!-- may-be-small: the neighbouring list repeats every label -->
<i
  class="tick"
  data-may-be-small>y</i>
<i data-may-be-small>z</i>
<i data-may-be-small title="may-be-small: this is not a comment">a</i>
<i data-may-be-small>b</i> <!-- may-be-small: tiny -->`),
  );
  assert.deepEqual(
    marks.map(({ mark, line, reason }) => [mark, line, reason]),
    [
      ['may-be-small', 2, ''],
      ['may-truncate', 2, WHY],
      ['may-be-small', 7, 'the neighbouring list repeats every label'],
      ['may-be-small', 8, ''],
      ['may-be-small', 9, ''],
      ['may-be-small', 10, ''],
    ],
  );
});

test('a mark with no reason is listed with an empty reason, with its file and line', () => {
  assert.deepEqual(findMarks(src('<p>\n  <span data-may-truncate>Name</span>\n</p>')), [
    { file: 'a.html', line: 2, mark: 'may-truncate', reason: '' },
  ]);
});

test('a reason in an HTML comment up to three lines above the mark is read', () => {
  const text = `<!-- may-truncate: ${WHY} -->\n<span\n  class="name"\n  data-may-truncate\n>x</span>`;
  assert.deepEqual(findMarks(src(text)), [
    { file: 'a.html', line: 4, mark: 'may-truncate', reason: WHY },
  ]);
});

test('a reason four lines above the mark belongs to something else', () => {
  const text = `<!-- may-truncate: ${WHY} -->\n<i></i>\n<i></i>\n<i></i>\n<b data-may-truncate>x</b>`;
  assert.equal(findMarks(src(text))[0].reason, '');
});

test('a reason on the mark line, or in a line comment of a component, is read', () => {
  const marks = findMarks([
    ...src(`<b data-may-truncate>x</b> <!-- may-truncate: ${WHY} -->`),
    ...src(`// may-truncate: ${WHY}\nhost: { 'data-may-truncate': '' },`, 'a.ts'),
  ]);
  assert.deepEqual(
    marks.map((m) => m.reason),
    [WHY, WHY],
  );
});

test('a reason over several lines of one comment is read whole, its line breaks closed up', () => {
  const text =
    '<!-- may-truncate: wraps first;\n     the sheet title\n     reads it whole -->\n<b data-may-truncate>x</b>';
  assert.equal(findMarks(src(text))[0].reason, WHY);
});

test('the reason nearest the mark is its own, not one further up', () => {
  const text = `<!-- may-truncate: the mark above has this reason -->\n<!-- may-truncate: ${WHY} -->\n<b data-may-truncate>x</b>`;
  assert.equal(findMarks(src(text))[0].reason, WHY);
});

test('a placeholder reason is no reason', () => {
  assert.equal(
    findMarks(src('<!-- may-truncate: ok -->\n<b data-may-truncate>x</b>'))[0].reason,
    '',
  );
});

test('a mark inside a comment is not a use, and text without one has none', () => {
  assert.deepEqual(findMarks(src('<!-- data-may-truncate -->\n<b title="x">x</b>')), []);
});
