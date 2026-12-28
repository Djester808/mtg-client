const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkOpenState } = require('./check-open-state');

const check = (text, file = 'src/example.html') => checkOpenState([{ file, text }], []);

for (const binding of [
  '[class.open]="shown"',
  '[class.active]="chosen"',
  `[ngClass]="{ open: shown, muted: busy }"`,
  `[ngClass]="{ 'is-active': chosen }"`,
  `[ngClass]="chosen ? 'active' : ''"`,
  '(click)="open.set(!open())"',
  '(click)="row.open.set( !row.open() )"',
  '(click)="x.update(v => !v)"',
  '(click)="row.open.update((value) => !value)"',
  '(click)="panel = panel === 1 ? null : 1"',
  `(click)="row.panel = row.panel === 'stats' ? null : 'stats'"`,
  '[class.is-open]="shown"',
  '[class.is-active]="chosen"',
  '[class.selected]="chosen"',
  '[class.is-selected]="chosen"',
  '[class.is-flipped]="back"',
  '(click)="toggle()"',
  '(click)="state.toggleCard(item)"',
  '(click)="openSetDrop()"',
  '(click)="openMenu($event)"',
  '(click)="openSidePanel()"',
  '(click)="x = !x"',
  '(click)="row.visible = !row.visible"',
]) {
  test('reports a missing state for ' + binding, () => {
    assert.deepEqual(check('\n<button [disabled]="n > 2"\n ' + binding + '>'), [
      'src/example.html:2: button needs an ARIA state',
    ]);
  });
}

test('a menu command can open a panel, but explicit button state still needs ARIA', () => {
  const action = 'role="menuitem" (click)="openSidePanel()"';
  assert.deepEqual(check(`<button ${action}>`), []);
  assert.deepEqual(check(`<button ${action} [class.open]="shown">`), [
    'src/example.html:1: button needs an ARIA state',
  ]);
});

test('a direction change has no on state, but its exception cannot hide a state class', () => {
  const file = 'src/sort.html';
  const allow = [[file, 'toggleX()']];
  const button = '<button (click)="toggleX()"';
  for (const state of ['open', 'active']) {
    const text = button + '>Reverse direction</button>\n' + button + ` [class.${state}]="shown">`;
    assert.deepEqual(checkOpenState([{ file, text }], allow), [
      file + ':2: button needs an ARIA state',
    ]);
  }
});

test('only inverting the same value or restoring the same panel is a toggle', () => {
  for (const click of [
    'open.set(!other())',
    'row.open.set(!open())',
    'row.panel = panel === 1 ? null : 1',
    'x.update(v => !visible)',
    'panel = other === 1 ? null : 1',
    'panel = panel === 1 ? null : 10',
    'panel = panel === 1 ? 2 : 1',
  ]) {
    assert.deepEqual(check(`<button (click)="${click}">`), [], click);
  }
  assert.deepEqual(check(`<button [ngClass]="{ inactive: busy, 'open-icon': icon }">`), []);
  assert.deepEqual(check('<button (click)="open.set(!open())" [attr.aria-expanded]="open()">'), []);
  assert.deepEqual(check('<button (click)="panel = panel === 10 ? null : 10">'), [
    'src/example.html:1: button needs an ARIA state',
  ]);
});

for (const attr of ['expanded', 'pressed', 'checked', 'selected', 'current']) {
  test('accepts static and bound aria-' + attr, () => {
    for (const key of ['aria-' + attr, '[attr.aria-' + attr + ']']) {
      assert.deepEqual(check(`<button (click)="toggleX()" ${key}="false">`), []);
    }
  });
}

test('checks inline templates with original lines, ignoring comments, specs and other strings', () => {
  const button = '<button (click)="toggleX()">';
  const text =
    "const demo = '" + button + "';\ntemplate: `<!-- " + button + ' -->\n' + button + '`';
  assert.deepEqual(check(text, 'src/a.ts'), ['src/a.ts:3: button needs an ARIA state']);
  assert.deepEqual(check(text, 'src/a.spec.ts'), []);
  assert.deepEqual(check('<div [class.is-open]="x"></div><button (click)="openModal()">'), []);
});

for (const property of ['background', 'border-color', 'color', 'box-shadow']) {
  test('rejects nested local ' + property + ' for both open states', () => {
    for (const selector of ["[aria-expanded='true']", '[aria-pressed="true"]']) {
      const scss = `&${selector} {\n &:hover { ${property}: var(--accent); } }`;
      assert.deepEqual(check(scss, 'src/local.scss'), [
        'src/local.scss:2: move ' + property + ' to ctl-open-states',
      ]);
      assert.deepEqual(check(scss, 'src/styles/_controls.scss'), []);
    }
  });
}

test('ignores closed hover, transforms, sibling rules and comments', () => {
  assert.deepEqual(
    check(
      `
    &:not([aria-expanded=true]) { color: inherit; }
    &[aria-pressed=true] { transform: rotate(180deg); /* background: none */ }
    .next { color: inherit; }
  `,
      'src/test.css',
    ),
    [],
  );
});

test('an exception must still match an otherwise failing button', () => {
  const file = 'src/demo.html';
  const allow = [[file, 'setView(v)']];
  const button = '<button [class.is-active]="a" (click)="setView(v)"';
  assert.deepEqual(checkOpenState([{ file, text: button + '>' }], allow), []);
  assert.deepEqual(checkOpenState([{ file, text: button + ' aria-checked="true">' }], allow), [
    'src/demo.html: stale exception for setView(v)',
  ]);
});

test('reads escaped template quotes and every inline stylesheet', () => {
  const text = [
    'template: ' + JSON.stringify('<button (click)="toggleX()">') + ',',
    'styles: [".off {}",',
    '  "[aria-expanded=true] { color: inherit }"]',
  ].join('\n');
  assert.deepEqual(check('@Component({' + text + '}) class X {}', 'src/a.ts'), [
    'src/a.ts:1: button needs an ARIA state',
    'src/a.ts:3: move color to ctl-open-states',
  ]);
});

test('a static unquoted ARIA value counts, a mention in another attribute does not', () => {
  assert.deepEqual(check('<button (click)="toggle()" aria-expanded=false>'), []);
  assert.deepEqual(check('<button title="aria-expanded" (click)="toggle()">'), [
    'src/example.html:1: button needs an ARIA state',
  ]);
});
