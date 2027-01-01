const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fieldSelectors, scan, errors, fullWidthErrors, fitFieldErrors } = require('./check-fields');

const one = (html, scss = '', global = '', selector = 'app-a') =>
  scan([{ file: 'a.html', html, scss, selector }], global)['a.html'];
const include = '{ @include ctl-field; }';
const styled = '.wrap .box ' + include;
const bad = { 'input name=q': 1 };

test('a native select and a datalist fail even when ctl-field styles them', () => {
  assert.deepEqual(
    one('<select name="s"></select><datalist id="d"></datalist>', 'select, datalist ' + include),
    { 'select name=s': 1, 'datalist id=d': 1 },
  );
});

test('a text input fails unless a rule of its own component includes ctl-field', () => {
  assert.deepEqual(one('<input name="q" />'), bad);
  assert.equal(one('<div class="wrap"><input class="box" /></div>', styled), undefined);
  assert.deepEqual(one('<input class="box" />', '.box { color: red; }'), { 'input class=box': 1 });
});

test('every class of a compound and its tag must be on the element', () => {
  assert.ok(one('<input name="q" class="a" />', '.a.b ' + include));
  assert.equal(one('<input name="q" class="a b" />', '.a.b ' + include), undefined);
  assert.deepEqual(one('<input name="q" class="a" />', 'textarea.a ' + include), bad);
  assert.equal(one('<input name="q" [class.a]="on" />', '.a ' + include), undefined);
});

test('every ancestor in the selector must be in the template', () => {
  const rule = 'app-panel .search ' + include;
  const input = '<input name="q" class="search" />';
  assert.equal(one(input, '', rule, 'app-panel'), undefined);
  assert.deepEqual(one(input, '', rule, 'app-settings'), bad);
  assert.deepEqual(one(input, styled), { 'input name=q': 1 });
  assert.deepEqual(one('<div class="wrap"></div><input name="q" class="box" />', styled), bad);
  // A class the parent writes on the component's tag is on its host.
  const parts = [
    { file: 'a.html', html: input, scss: '', selector: 'app-panel' },
    { file: 'p.html', html: '<app-panel class="wide" />', scss: '', selector: 'app-page' },
  ];
  assert.deepEqual(scan(parts, 'app-panel.wide .search ' + include), {});
  assert.deepEqual(scan(parts, 'app-panel.narrow .search ' + include)['a.html'], bad);
});

test('a child rule needs the parent itself, and :host is the component', () => {
  const html = '<div class="a"><span><input name="q" /></span></div>';
  assert.equal(one(html, '.a input ' + include), undefined);
  assert.deepEqual(one(html, '.a > input ' + include), bad);
  assert.equal(one('<input name="q" />', ':host > input ' + include), undefined);
  assert.deepEqual(one('<input name="q" />', 'app-a input ' + include), bad);
});

test('a state rule or an unmet attribute is not the shared style', () => {
  const input = '<input name="q" />';
  assert.deepEqual(one(input, 'input { &:focus ' + include + ' }'), bad);
  assert.deepEqual(one(input, 'input::placeholder ' + include), bad);
  assert.deepEqual(one(input, 'input[type=search] ' + include), bad);
  assert.equal(one('<input name="q" type="search" />', 'input[type=search] ' + include), undefined);
  assert.equal(one('<input name="q" [type]="kind" />', 'input[type=search] ' + include), undefined);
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

test('comments hide nothing and style nothing; /* in an attribute is no comment', () => {
  assert.equal(one('<!-- <input name="q" /> -->'), undefined);
  assert.deepEqual(one('<input name="f" accept="image/*" /><input name="q" /><i title="*/"></i>'), {
    'input name=f': 1,
    'input name=q': 1,
  });
  assert.deepEqual(one('<input name="q" />', 'input { /* old; @include ctl-field; */ }'), bad);
  assert.deepEqual(one('<input name="q" />', 'input { // old; @include ctl-field;\n }'), bad);
});

test('selectors are flattened through nesting, lists, & and :is', () => {
  const scss = `.a, .b { @include can-hover { & :is(select, input).c { @include ctl-field; } } }`;
  assert.deepEqual(fieldSelectors(scss).sort(), [
    '.a input.c',
    '.a select.c',
    '.b input.c',
    '.b select.c',
  ]);
});

const baseline = (source, browser = {}, more = {}) => ({ source, browser, ...more });
const found = { 'a.html': { 'input name=q': 1 } };

test('the baseline must match: a new control, a stale or an empty entry all fail', () => {
  assert.deepEqual(errors(found, baseline(found)), []);
  assert.match(errors(found, baseline({}))[0], /use app-select-menu or ctl-field/);
  assert.match(errors({}, baseline(found))[0], /stale baseline entry, lower it .* to 0/);
  assert.match(errors(found, baseline({ 'a.html': { 'input name=q': 2 } }))[0], /stale/);
  assert.deepEqual(errors({}, baseline({ 'a.html': {} })), ['Empty baseline entry: a.html']);
});

test('against the base neither section may grow, and the message names the way out', () => {
  assert.match(errors(found, baseline(found), baseline({}))[0], /may only shrink/);
  const old = { desktop: { home: ['input q: height'] } };
  assert.deepEqual(errors(found, baseline(found, old), baseline(found, old)), []);
  // The same fault on a second field of the same name is one more.
  const twice = { desktop: { home: ['input q: height', 'input q: height'] } };
  const problems = errors(found, baseline(found, twice), baseline(found, old));
  assert.match(problems[0], /browser desktop home input q: height: the baseline may only shrink/);
  assert.match(problems.at(-1), /"moved".*"screens"/);
});

test('a moved control passes; a move cannot add one', () => {
  const to = { 'b.html': { 'input name=r': 1 } };
  const moved = { 'source|b.html|input name=r': 'source|a.html|input name=q' };
  assert.deepEqual(errors(to, baseline(to, {}, { moved }), baseline(found)), []);
  // The old entry is still there, so nothing was freed for the new one.
  const both = { ...found, ...to };
  assert.match(errors(both, baseline(both, {}, { moved }), baseline(found))[0], /may only shrink/);
  const wrong = { 'source|b.html|select name=r': 'source|a.html|input name=q' };
  const select = { 'b.html': { 'select name=r': 1 } };
  assert.match(
    errors(select, baseline(select, {}, { moved: wrong }), baseline(found))[0],
    /not the same control and rule/,
  );
});

test('a newly covered screen may record its faults; a renamed or old screen may not', () => {
  const before = baseline({}, {}, { screens: ['home'] });
  const added = (screens, screen) =>
    errors({}, baseline({}, { desktop: { [screen]: ['input q: height'] } }, { screens }), before);
  assert.deepEqual(added(['home', 'kb'], 'kb'), []);
  assert.match(added(['home', 'kb'], 'home')[0], /may only shrink/);
  assert.match(added(['start'], 'start')[0], /may only shrink/);
});

/** A field that wears the style only where its caller asks, and the pages that call it. */
const called = (...callers) =>
  scan(
    [
      {
        file: 'f/search-box.component.ts',
        html: '<input name="q" />',
        scss: ':host(.is-field) input ' + include,
        selector: 'app-search-box',
      },
      ...callers.map((html, i) => ({ file: `p${i}.html`, html, scss: '', selector: 'app-p' + i })),
    ],
    '',
  );
const opted = '<app-search-box class="is-field" />';
const plain = '<app-search-box placeholder="Find" />';

test('a style a caller opts into is counted at each caller that does not', () => {
  assert.deepEqual(called(opted), {});
  assert.deepEqual(called(opted, plain + plain, opted), {
    'p1.html': { 'input app-search-box placeholder=Find': 2 },
  });
  // No caller opts in, or nothing calls it: the field itself is the old one.
  const own = { 'f/search-box.component.ts': { 'input name=q': 1 } };
  assert.deepEqual(called(plain), own);
  assert.deepEqual(called(), own);
});

test('one entry may be split between the callers of its own component, and no other', () => {
  const old = 'source|f/search-box.component.ts|input name=q';
  const before = baseline({ 'f/search-box.component.ts': { 'input name=q': 1 } });
  const against = (name, from = old, base = before, more = {}) => {
    const now = { 'a.html': { [name]: 1 }, 'b.html': { [name]: 1 }, ...more };
    const split = Object.fromEntries(
      ['a.html', 'b.html'].map((file) => [`source|${file}|${name}`, from]),
    );
    return errors(now, baseline(now, {}, { split }), base);
  };
  const caller = 'input app-search-box placeholder=Find';
  assert.deepEqual(against(caller), []);
  // Another component, a field of its own, an entry that was never there, or one still there.
  assert.match(against('input app-other placeholder=Find')[0], /may only shrink/);
  assert.match(against('input name=r')[0], /may only shrink/);
  assert.match(against(caller, old, baseline({}))[0], /may only shrink/);
  const kept = { 'f/search-box.component.ts': { 'input name=q': 1 } };
  assert.match(against(caller, old, before, kept)[0], /may only shrink/);
});

/** A repository with one component, whose styles are a partial beside it. */
function repository(t, html) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fields-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  write('src/styles/global.scss', '');
  write(
    'src/app/x/x.component.ts',
    "@Component({ selector: 'app-x', templateUrl: './x.html', styleUrls: ['./x.scss'] })",
  );
  write('src/app/x/x.scss', "@use './part' as *;");
  write('src/app/x/_part.scss', '.ok ' + include);
  write('src/app/x/x.html', html);
  write('tools/baselines/fields.json', JSON.stringify(baseline({})));
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  git('config', 'user.email', 'a@b.test');
  git('config', 'user.name', 'a');
  git('add', '-A');
  git('commit', '-qm', 'base');
  git('update-ref', 'refs/remotes/origin/master', 'HEAD');
  const run = () =>
    spawnSync(process.execPath, [path.join(__dirname, 'check-fields.js'), '--root', root], {
      encoding: 'utf8',
    });
  return { write, run };
}

const WINDOW = 'src/app/components/collection-bulk-tools/collection-bulk-tools.component.scss';
const HOME = 'src/styles/_form-controls.scss';
const sheet = (file, scss) => ({ file, scss });
const takes = '.bulk-body { @include owner-full-width; }';

test('the full-width opt-out is allowed in the bulk edit window alone', () => {
  const home = sheet(HOME, '@mixin owner-full-width { --owner-full-width: 100%; }');
  assert.deepEqual(fullWidthErrors([home, sheet(WINDOW, takes)]), []);
  for (const scss of [
    takes,
    '.a { @include forms.owner-full-width; }',
    '.a { --owner-full-width: 100%; }',
  ]) {
    const problems = fullWidthErrors([sheet(WINDOW, takes), sheet('src/app/x/x.scss', scss)]);
    assert.equal(problems.length, 1, scss);
    assert.match(problems[0], /^src\/app\/x\/x\.scss: owner-full-width is for the bulk edit/);
  }
  assert.deepEqual(
    fullWidthErrors([sheet('src/app/x/x.scss', '// @include owner-full-width;')]),
    [],
  );
});

test('a window that stops using the opt-out must drop the exception', () => {
  const problems = fullWidthErrors([sheet(WINDOW, '.bulk-body { color: red; }')]);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /no longer uses owner-full-width/);
});

test('the script fails a second window that takes the opt-out', (t) => {
  const repo = repository(t, '<input class="ok" />');
  repo.write('src/app/x/y.scss', takes);
  const result = repo.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /y\.scss: owner-full-width is for the bulk edit window alone/);
});

const WINDOW_HTML = WINDOW.replace(/scss$/, 'html');
const FIELD_HTML = 'src/app/components/suggest-field/suggest-field.component.html';
const page = (file, html) => ({ file, html });
const fits = '<app-suggest-field inputId="a" [fitField]="true" (valueChange)="x = $event" />';

test('the list as wide as its field is for the bulk edit window alone', () => {
  const own = page(FIELD_HTML, '<div [class.fit-field]="fitField"></div>');
  assert.deepEqual(fitFieldErrors([own, page(WINDOW_HTML, fits)]), []);
  for (const html of [fits, '<app-suggest-field [placeholder]="a > b" fitField />']) {
    const problems = fitFieldErrors([page(WINDOW_HTML, fits), page('src/app/x/x.html', html)]);
    assert.equal(problems.length, 1, html);
    assert.match(problems[0], /^src\/app\/x\/x\.html: fitField is for the bulk edit window alone/);
  }
  const plain = page('src/app/x/x.html', '<app-suggest-field inputId="fitField" />');
  assert.deepEqual(fitFieldErrors([page(WINDOW_HTML, fits), plain]), []);
});

test('a window that stops using fitField must drop the exception', () => {
  const problems = fitFieldErrors([page(WINDOW_HTML, '<app-suggest-field />')]);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /no longer uses fitField/);
});

test('the script fails a second window that takes fitField', (t) => {
  const repo = repository(t, fits);
  const result = repo.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /x\.html: fitField is for the bulk edit window alone/);
});

test('the script reads local partials, fails with exit 1 and checks the base by itself', (t) => {
  const repo = repository(t, '<input class="ok" />');
  const clean = repo.run();
  assert.equal(clean.status, 0, clean.stderr);
  repo.write('src/app/x/x.html', '<input name="q" />');
  assert.equal(repo.run().status, 1);
  // Recording the new fault is not a way out, even without --base.
  repo.write('tools/baselines/fields.json', JSON.stringify(baseline({ 'src/app/x/x.html': bad })));
  const result = repo.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /may only shrink/);
});
