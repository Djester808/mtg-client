const test = require('node:test');
const assert = require('node:assert/strict');
const { check, registry } = require('./check-shared-parts');

const registered = [
  ['app-card-modal', 'deck/detail'],
  ['app-load-error', 'deck/detail'],
  ['.empty-state', 'deck/detail'],
];

test('a row with no page and no reason cannot silence a use', () => {
  assert.throws(
    () => registry("host('app-card-modal', 'deck/detail');"),
    /app-card-modal in deck\/detail needs a page in host\(\) or a reason in omit\(\)/,
  );
  assert.throws(() => registry("omit('app-card-modal', 'deck/detail', '');"), /needs a page/);
  assert.deepEqual(registry("host('a', 'b', 'deck'); omit('c', 'd', 'Wraps the window above');"), [
    ['a', 'b'],
    ['c', 'd'],
  ]);
});

test('a new host is reported even if its filename is already used in another folder', () => {
  assert.deepEqual(
    check(registered, [
      { file: 'deck/detail.component.html', text: '<app-card-modal />' },
      { file: 'other/detail.component.html', text: '<app-card-modal\n [card]="card" />' },
    ]),
    ['other/detail.component.html uses app-card-modal but is missing from shared-parts.ts'],
  );
});

test('finds inline templates and whole class names, ignoring comments and lookalikes', () => {
  assert.deepEqual(
    check(registered, [
      {
        file: 'new.component.ts',
        text: "// <app-card-modal>\n@Component({template: `<app-load-error/><div class='box empty-state'>`})",
      },
      {
        file: 'new.html',
        text: '<!-- <app-card-modal> --><app-load-error-extra class="not-empty-state"/>',
      },
    ]),
    [
      'new.component.ts uses app-load-error but is missing from shared-parts.ts',
      'new.component.ts uses .empty-state but is missing from shared-parts.ts',
    ],
  );
});

test('a conditional class on a new Angular host also needs a registry entry', () => {
  assert.deepEqual(
    check(registered, [{ file: 'new.html', text: '<div [class.empty-state]="empty"></div>' }]),
    ['new.html uses .empty-state but is missing from shared-parts.ts'],
  );
});
