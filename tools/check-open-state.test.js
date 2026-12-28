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

test('a button that marks its pick with is-chosen is reported', () => {
  assert.deepEqual(check('<button [class.is-chosen]="p" (click)="pick()">'), [
    'src/example.html:1: button needs an ARIA state',
  ]);
});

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

test('an exception covers only a name-only opener that still fails', () => {
  const file = 'src/demo.html';
  const allow = [[file, 'toggleSortDir()']];
  const button = '<button (click)="toggleSortDir()"';
  const stale = ['src/demo.html: stale exception for toggleSortDir()'];
  assert.deepEqual(checkOpenState([{ file, text: button + '>' }], allow), []);
  assert.deepEqual(
    checkOpenState([{ file, text: button + ' aria-checked="true">' }], allow),
    stale,
  );
  assert.deepEqual(checkOpenState([{ file, text: button + ' [class.is-active]="a">' }], allow), [
    'src/demo.html:1: button needs an ARIA state',
    ...stale,
  ]);
});

test('a chosen class bound to the same expression as aria-expanded has its state', () => {
  const error = ['src/example.html:1: button needs an ARIA state'];
  const open = '<button [attr.aria-expanded]="a && b === \'x\'" (click)="openSidePanel(\'x\')"';
  for (const name of ['is-active', 'is-selected'])
    assert.deepEqual(check(`${open} [class.${name}]="a && b === 'x'">`), []);
  assert.deepEqual(check(`${open} [class.is-active]="a">`), error);
  // A second chosen class that says something else still needs its own state.
  assert.deepEqual(check(`${open} [class.is-active]="a && b === 'x'" [class.picked]="c">`), error);
  assert.deepEqual(check(`${open} [ngClass]="{ 'is-active': a && b === 'x' }">`), error);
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

for (const state of [
  'active',
  'is-active',
  'selected',
  'is-selected',
  'picked',
  'is-picked',
  'current',
  'is-current',
  'on',
  'is-on',
  'chosen',
  'is-chosen',
  'checked',
  'is-checked',
  'open',
  'is-open',
  'is-flipped',
  'flipped',
  'shown',
  'is-shown',
]) {
  test('recognises ' + state + ' in every class binding', () => {
    const disclosure = ['open', 'is-open', 'shown', 'is-shown'].includes(state);
    for (const binding of [
      '[class.' + state + ']="yes"',
      '[ngClass]="{ muted: busy, ' + state + ': yes }"',
      `[ngClass]="{ 'extra ${state} bold': yes }"`,
      `[ngClass]="yes ? 'extra ${state}' : ''"`,
      `[class]="yes ? '' : '${state} extra'"`,
    ]) {
      const button = '<button ' + binding;
      const error = ['src/example.html:1: button needs an ARIA state'];
      assert.deepEqual(check(button + '>'), error, binding);
      assert.deepEqual(check(button + ' aria-pressed="true">'), [], binding);
      assert.deepEqual(check(button + ' aria-expanded="true">'), disclosure ? [] : error, binding);
    }
  });
}

for (const click of [
  'x.set(x() === 1 ? null : 1)',
  "row.x.set(row.x() === 'a' ? undefined : 'a')",
  'x = x === item.id ? undefined : item.id',
  'open = open ? false : true',
  'row.open.set(row.open() ? false : true)',
]) {
  test('recognises a conditional toggle ' + click, () => {
    assert.deepEqual(check(`<button (click)="${click}">`), [
      'src/example.html:1: button needs an ARIA state',
    ]);
    assert.deepEqual(check(`<button (click)="${click}" [attr.aria-expanded]="visible">`), []);
    for (const other of [
      'x.set(y() === 1 ? null : 1)',
      'x.set(x() === 1 ? undefined : 10)',
      'open = other ? false : true',
      'open = open ? true : false',
    ]) {
      assert.deepEqual(check(`<button (click)="${other}">`), []);
    }
  });
}

test('checks non-router anchors and ignores unrelated class names', () => {
  assert.deepEqual(check('<a [class.on]="x">'), ['src/example.html:1: a needs an ARIA state']);
  for (const attr of ['aria-current="page"', 'routerLink="/"', '[routerLink]="route"'])
    assert.deepEqual(check('<a [class.on]="x" ' + attr + '>'), []);
  assert.deepEqual(
    check(`<button [ngClass]="{ 'inactive icon-on': active }" [class]="chosen ? 'wide' : 'off'">`),
    [],
  );
});

for (const [role, state] of [
  ['radio', 'checked'],
  ['tab', 'selected'],
  ['option', 'selected'],
]) {
  test('requires aria-' + state + ' on a ' + role, () => {
    const tag = '<div role="' + role + '"';
    for (const attr of ['', ' aria-expanded="true"', ' aria-pressed="true"'])
      assert.deepEqual(check(tag + attr + '>'), ['src/example.html:1: div needs aria-' + state]);
    assert.deepEqual(check(tag + ' [attr.aria-' + state + ']="yes">'), []);
  });
}
