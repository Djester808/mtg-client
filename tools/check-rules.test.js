const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('typescript');
const {
  rawMedia,
  ngDeep,
  untracked,
  computed,
  ownMembers,
  scan,
  errors,
} = require('./check-rules');

/** The template-bound members of `class C { <body> }` that compute without a memo. */
const flagged = (html, body) => {
  const source = ts.createSourceFile('c.ts', `class C { ${body} }`, ts.ScriptTarget.Latest, true);
  return computed(ownMembers(source.statements[0]), html);
};
const rows = 'get rows() { return this.all.filter((r) => r); }';

test('a raw media query about a width or height counts', () => {
  assert.equal(rawMedia('@media (max-width: 900px) { a {} }'), 1);
  assert.equal(rawMedia('@media (max-height: $bp-short) { a {} }'), 1);
  assert.equal(rawMedia('@media (min-height: #{$bp-short + 1px}), (orientation: portrait) {}'), 1);
  assert.equal(rawMedia('@media (width <= 480px) {}'), 1);
});

test('other media queries, container queries, mixins and comments do not count', () => {
  assert.equal(rawMedia('@media (hover: none) {} @media (prefers-reduced-motion: reduce) {}'), 0);
  assert.equal(rawMedia('@container (max-width: 200px) {} @include upto($bp-phone) {}'), 0);
  assert.equal(rawMedia('// @media (max-width: 1px)\n/* @media (min-width: 2px) */'), 0);
});

test('::ng-deep counts, a mention in a comment does not', () => {
  assert.equal(ngDeep(':host ::ng-deep .a {} ::ng-deep .b {}'), 2);
  assert.equal(ngDeep('// no ::ng-deep here'), 0);
});

test('*ngFor without trackBy counts, with it or in a comment it does not', () => {
  assert.equal(untracked('<li *ngFor="let a of b"></li><!-- <i *ngFor="let c of d"> -->'), 1);
  assert.equal(untracked('<li *ngFor="let a of b; trackBy: byId"></li>'), 0);
});

test('a getter or method that a binding reads and that does array work is flagged', () => {
  for (const html of [
    '<li *ngFor="let r of rows"></li>',
    '{{ rows.length }}',
    '<a [title]="rows[0]"></a>',
    '@for (r of rows; track r) {}',
    '@if (rows.length) {}',
    '<app-x [(value)]="this.rows"></app-x>',
  ])
    assert.deepEqual(flagged(html, rows), ['rows'], html);
  assert.deepEqual(flagged('{{ total(1) }}', 'total(n) { return this.a.reduce(add, n); }'), [
    'total',
  ]);
  for (const call of ['filter', 'sort', 'map', 'find', 'reduce', 'some', 'every', 'flatMap'])
    assert.deepEqual(flagged('{{ x }}', `get x() { return this.a.${call}(f); }`), ['x'], call);
});

test('what runs only on an event, or is only a word in the template, is not flagged', () => {
  for (const html of [
    '<b (click)="rows.length"></b>',
    '<b [title]="\'rows\'"></b>',
    '<b [ngClass]="{ rows: on }"></b>',
    '{{ other.rows }}',
    '<li *ngFor="let rows of groups">{{ rows }}</li>',
    '<input #rows />{{ rows.value }}',
    '<!-- {{ rows }} --> plain rows text',
  ])
    assert.deepEqual(flagged(html, rows), [], html);
  assert.deepEqual(flagged('<b (click)="save()"></b>', 'save() { this.a.filter(f); }'), []);
  assert.deepEqual(flagged('{{ name }}', 'get name() { return map(this.a); }'), []);
});

test('work through this. members is followed; a member with a memo ends it', () => {
  const helper = 'private one() { return this.a.find(f); }';
  assert.deepEqual(flagged('{{ x }}', `get x() { return this.one(); } ${helper}`), ['x']);
  assert.deepEqual(flagged('{{ x }}', 'get x() { return this.y; } get y() { return this.x; }'), []);
  for (const body of [
    'get x() { if (this.memo?.a !== this.a) this.memo = this.a.map(f); return this.memo; }',
    'get x() { return computed(() => this.a.map(f)); }',
    'get x() { let v = this.byKey.get(this.a); if (!v) this.byKey.set(this.a, (v = this.a.map(f))); return v; }',
    'get x() { if (this.seen.a !== this.a) this.seen = { a: this.a, n: this.a.map(f) }; return 1; }',
    'get x() { return (this.once ??= this.a.map(f)); }',
    'get x() { const k = [...this.a].sort().join(); let v = this.byKey.get(k); if (!v) this.byKey.set(k, (v = this.a.map(f))); return v; }',
  ])
    assert.deepEqual(flagged('{{ x }}', body), [], body);
  // Storing without comparing is not a memo, nor is comparing without storing.
  assert.deepEqual(flagged('{{ x }}', 'get x() { this.n = this.a.map(f); return this.n; }'), ['x']);
  assert.deepEqual(flagged('{{ x }}', 'get x() { return this.a.find((v) => v === 1); }'), ['x']);
});

test('a cache lookup that comes after the array work is not a memo', () => {
  const body =
    'get x() { const k = this.a.filter(f).join(); let v = this.byKey.get(k); ' +
    'if (!v) this.byKey.set(k, (v = k)); return v; }';
  assert.deepEqual(flagged('{{ x }}', body), ['x']);
});

test('a word such as memo or cache in a name is not a memo', () => {
  for (const body of [
    'get x() { return this.cachedCards.filter(f); }',
    'get x() { return this.cacheService.all().sort(); }',
    'get x() { return this.memory.filter(f); }',
    'get x() { return this.cache.get(this.a) ?? this.a.map(f); }',
  ])
    assert.deepEqual(flagged('{{ x }}', body), ['x'], body);
});

test('the other array methods and Array.from are array work', () => {
  for (const call of [
    'this.a.toSorted()',
    'this.a.toReversed()',
    'this.a.findIndex(f)',
    'this.a.findLast(f)',
    'this.a.findLastIndex(f)',
    'this.a.reduceRight(f)',
    'Array.from(this.a, f)',
    'Array.from(this.a)',
  ])
    assert.deepEqual(flagged('{{ x }}', `get x() { return ${call}; }`), ['x'], call);
});

test('other spellings of the same breaks count', () => {
  assert.equal(rawMedia('@media #{$query} { a {} }'), 1);
  assert.equal(rawMedia('@media (max-inline-size: 400px) {}'), 1);
  assert.equal(ngDeep(':host /deep/ .a {}'), 1);
  assert.equal(untracked('<ng-template ngFor let-a [ngForOf]="b"></ng-template>'), 1);
  assert.equal(untracked('<ng-template ngFor [ngForOf]="b" [ngForTrackBy]="id"></ng-template>'), 0);
  const root = tree({ 'playwright/x.spec.ts': "await page['setViewportSize'](s);" });
  assert.deepEqual(scan(root).viewport, { 'playwright/x.spec.ts': 1 });
});

test('moved carries a count within one file or along a git rename, and nowhere else', () => {
  const base = { ...clean, trackby: { 'fixed.html': 1 } };
  const now = { ...clean, trackby: { 'new.html': 1 } };
  const moved = { ...now, moved: { trackby: { 'new.html': 'fixed.html' } } };
  assert.match(errors(now, moved, base).join('\n'), /not the same file or a git rename/);
  assert.deepEqual(errors(now, moved, base, { 'new.html': 'fixed.html' }), []);
  const member = { ...clean, computed: { 'a.ts#y': 1 } };
  assert.deepEqual(
    errors(
      member,
      { ...member, moved: { computed: { 'a.ts#y': 'a.ts#x' } } },
      { ...clean, computed: { 'a.ts#x': 1 } },
    ),
    [],
  );
});

test('the command takes a git rename from the base', () => {
  const html = '<li *ngFor="let a of b"></li>\n<p>one</p>\n<p>two</p>\n';
  const entry = (name) => JSON.stringify({ ...clean, trackby: { ['src/app/' + name]: 1 } });
  const root = tree({ 'src/app/old.html': html, 'tools/baselines/rules.json': entry('old.html') });
  const git = (...args) =>
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], {
      cwd: root,
    });
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'base');
  git('mv', 'src/app/old.html', 'src/app/new.html');
  fs.writeFileSync(
    path.join(root, 'tools/baselines/rules.json'),
    JSON.stringify({
      ...JSON.parse(entry('new.html')),
      moved: { trackby: { 'src/app/new.html': 'src/app/old.html' } },
    }),
  );
  const run = spawnSync(
    process.execPath,
    [path.join(__dirname, 'check-rules.js'), '--root', root, '--base', 'HEAD'],
    { encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr);
});

function tree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}
const clean = {
  media: {},
  'ng-deep': {},
  viewport: {},
  'ctl-height': {},
  trackby: {},
  computed: {},
};

test('scan reads stylesheets, templates, inline styles, base classes and specs', () => {
  const root = tree({
    'src/styles/_breakpoints.scss': '@media (max-width: 1px) {}',
    'src/app/a.component.scss': '@media (max-width: 1px) {} ::ng-deep i {}',
    'src/app/base.ts': `export class Base { get names() { return this.a.map(f); } }`,
    'src/app/a.component.ts':
      `import { Base } from './base';\n` +
      `@Component({ templateUrl: './a.component.html', styles: ['::ng-deep b {}'] })\n` +
      `export class A extends Base {}`,
    'src/app/a.component.html': '<li *ngFor="let n of names"></li>',
    'src/app/b.component.ts': `@Component({ template: '<i *ngFor="let a of b"></i>' }) class B {}`,
    'playwright/x.spec.ts':
      'await page.setViewportSize(s); const h = touch ? 44 : 36;\n// page.setViewportSize(s)',
    'playwright/support/sweep.ts': 'await page.setViewportSize(s); const h = t ? 44 : 36;',
  });
  assert.deepEqual(scan(root), {
    media: { 'src/app/a.component.scss': 1 },
    'ng-deep': { 'src/app/a.component.scss': 1, 'src/app/a.component.ts': 1 },
    viewport: { 'playwright/x.spec.ts': 1 },
    'ctl-height': { 'playwright/x.spec.ts': 1 },
    trackby: { 'src/app/a.component.html': 1, 'src/app/b.component.ts': 1 },
    computed: { 'src/app/a.component.ts#names': 1 },
  });
});

test('a new break, and one more in a file that has some, are refused with the rule', () => {
  const found = { ...clean, trackby: { 'a.html': 2 } };
  assert.match(errors(found, clean)[0], /^trackby: a\.html: 2 found, 0 allowed.*trackBy/);
  assert.match(errors(found, { ...clean, trackby: { 'a.html': 1 } })[0], /2 found, 1 allowed/);
  assert.deepEqual(errors(found, found), []);
});

test('a paid-down count must be lowered, and the baseline cannot grow past the base', () => {
  const one = { ...clean, media: { 'a.scss': 1 } };
  const two = { ...clean, media: { 'a.scss': 2 } };
  assert.match(errors(one, two)[0], /stale baseline entry.*to 1$/);
  assert.match(errors(two, two, one)[0], /may only shrink/);
  assert.deepEqual(errors(one, one, two), []);
});

test('a rename declared in moved carries its count, and no more than left the old key', () => {
  const base = { ...clean, computed: { 'a.ts#x': 1 } };
  const now = { ...clean, computed: { 'b.ts#x': 1 } };
  const moved = { computed: { 'b.ts#x': 'a.ts#x' } };
  const renames = { 'b.ts': 'a.ts' };
  assert.match(errors(now, now, base)[0], /may only shrink/);
  assert.deepEqual(errors(now, { ...now, moved }, base, renames), []);
  const both = { ...clean, computed: { 'a.ts#x': 1, 'b.ts#x': 1 } };
  assert.match(errors(both, { ...both, moved }, base, renames)[0], /may only shrink/);
});

test('the command ends with 1 and names the break, with 0 when the baseline holds it', () => {
  const root = tree({
    'src/app/a.component.scss': '::ng-deep i {}',
    'tools/baselines/rules.json': JSON.stringify(clean),
  });
  const run = (...args) =>
    spawnSync(process.execPath, [path.join(__dirname, 'check-rules.js'), '--root', root, ...args], {
      encoding: 'utf8',
    });
  const refused = run();
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /ng-deep: src\/app\/a\.component\.scss: 1 found, 0 allowed/);
  const allowed = path.join(root, 'allowed.json');
  fs.writeFileSync(
    allowed,
    JSON.stringify({ ...clean, 'ng-deep': { 'src/app/a.component.scss': 1 } }),
  );
  assert.equal(run('--baseline', allowed).status, 0);
});
