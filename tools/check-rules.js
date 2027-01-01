#!/usr/bin/env node
// MtgEngine#1210. The written rules of CLAUDE.md that a script can see. Each is counted per
// file; tools/baselines/rules.json names what already broke them and only shrinks. There is no
// exception list: a new hit is refused, and a count that dropped must be lowered.
//
//   media      a raw @media with a width or height outside src/styles/_breakpoints.scss
//              (@container is not a media query)
//   ng-deep    `::ng-deep` in a stylesheet or a component's `styles`
//   viewport   `.setViewportSize(` in playwright/, outside the capture kit (playwright/support/):
//              use the kit's `resize`
//   ctl-height a hand-written `? 44 : 36` (or `? 36 : 44`) in playwright/, outside the kit: use
//              `ctlHeight`. Karma specs cannot import the kit, so src/ is not read.
//   trackby    `*ngFor` without `trackBy`
//   computed   a getter or method that the component's own template binds, which filters, sorts,
//              maps, finds, reduces, some()s, every()s or flatMap()s on something, itself or
//              through `this.` members of its class (base classes in src/ included), and holds no
//              memo. A member holds a memo when its body names something with `memo` or `cache`
//              in it, or stores into a `this.` field and compares with === or !== (or stores
//              with ??=). Such a member is not followed further. Event handlers are not bindings.
//
// Static. It does not see: a computation in a service or a function the member calls, a loop
// written with `for`, a method on a child's template, `@HostBinding`, or a memo that is wrong.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { stripComments } = require('./strip-comments');

const BASELINE = 'tools/baselines/rules.json';
const WHY = {
  media: 'use upto() / from() / short() from styles/_breakpoints.scss',
  'ng-deep': 'take the size from the host (a custom property), do not reach into a child',
  viewport: 'use resize() from playwright/support/kit',
  'ctl-height': 'use ctlHeight() from playwright/support/kit',
  trackby: 'give *ngFor a trackBy',
  computed: 'memoize on the input identity (a field or helper named memo or cache)',
};
const ARRAY_WORK = /^(filter|sort|map|find|reduce|some|every|flatMap)$/;

const count = (text, pattern) => (text.match(pattern) ?? []).length;

/** Raw media queries that ask about a width or a height. */
function rawMedia(scss) {
  return (stripComments(scss).match(/@media\b[^{;]*/g) ?? []).filter((query) =>
    /\b(width|height)\b/.test(query.replace(/#\{[^}]*\}/g, '')),
  ).length;
}

const ngDeep = (scss) => count(stripComments(scss), /::ng-deep/g);

/** `*ngFor` attributes that name no trackBy. */
function untracked(html) {
  return [...stripComments(html).matchAll(/\*ngFor\s*=\s*(["'])([\s\S]*?)\1/g)].filter(
    ([, , value]) => !/\btrackBy\s*:/.test(value),
  ).length;
}

/** The text between the parentheses that open at `at`. */
function parenthesised(text, at) {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === '(') depth++;
    if (text[i] === ')' && !--depth) return text.slice(at + 1, i);
  }
  return '';
}

/** Every expression a template evaluates on each change detection pass, and the names it declares. */
function bindings(html) {
  const source = stripComments(html);
  const found = [];
  const declared = new Set();
  for (const [, expression] of source.matchAll(/\{\{([\s\S]*?)\}\}/g)) found.push(expression);
  for (const [tag] of source.matchAll(/<[a-zA-Z][\w-]*(?:"[^"]*"|'[^']*'|[^"'>])*>/g)) {
    for (const [, name, , value] of tag.matchAll(/([^\s"'=<>/]+)(?:\s*=\s*(["'])([\s\S]*?)\2)?/g)) {
      if (name.startsWith('#')) declared.add(name.slice(1));
      if (name.startsWith('let-')) declared.add(name.slice(4));
      // `[x]` and `[(x)]` read a value; `(x)` runs once, on the event.
      if (value !== undefined && /^[[*]/.test(name)) found.push(value);
    }
  }
  for (const match of source.matchAll(/@(?:else\s+if|if|for|switch|case|defer)\b[^({]*\(/g))
    found.push(parenthesised(source, match.index + match[0].length - 1));
  for (const [, name, expression] of source.matchAll(/@let\s+(\w+)\s*=([^;]*);/g)) {
    declared.add(name);
    found.push(expression);
  }
  for (const expression of found) {
    for (const [, name] of expression.matchAll(/\blet\s+(\w+)/g)) declared.add(name);
    for (const [, name] of expression.matchAll(/^\s*(\w+)\s+of\s/g)) declared.add(name);
  }
  const text = found
    .join('\n;\n')
    // Words in strings, object keys and pipe names read nothing of the component.
    .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''")
    .replace(/([{,]\s*)[A-Za-z_$][\w$-]*\s*:/g, '$1')
    .replace(/(?<!\|)\|(?!\|)\s*\w+/g, '|');
  return { text, declared };
}

/** The members of a class that run code when read or called. */
function ownMembers(node) {
  const members = new Map();
  for (const member of node.members) {
    const name = member.name?.getText();
    if (!name) continue;
    if (ts.isGetAccessorDeclaration(member) && member.body)
      members.set(name, { getter: true, body: member.body });
    else if (ts.isMethodDeclaration(member) && member.body)
      members.set(name, { getter: false, body: member.body });
    else if (
      ts.isPropertyDeclaration(member) &&
      member.initializer &&
      (ts.isArrowFunction(member.initializer) || ts.isFunctionExpression(member.initializer))
    )
      members.set(name, { getter: false, body: member.initializer.body });
  }
  return members;
}

/** Whether `body` does array work or names a memo, and which `this.` members it uses. */
function inspect(body) {
  let works = false;
  let memo = false;
  let stores = false;
  let compares = false;
  const uses = new Set();
  const visit = (node) => {
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node))
      memo ||= /memo|cache/i.test(node.text);
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ARRAY_WORK.test(node.expression.name.text)
    )
      works = true;
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      compares ||=
        operator === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        operator === ts.SyntaxKind.ExclamationEqualsEqualsToken;
      const field = node.left.getText().startsWith('this.');
      stores ||= field && operator === ts.SyntaxKind.EqualsToken;
      memo ||= field && operator === ts.SyntaxKind.QuestionQuestionEqualsToken;
    }
    if (ts.isPropertyAccessExpression(node) && node.expression.kind === ts.SyntaxKind.ThisKeyword)
      uses.add(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(body);
  return { works, memo: memo || (stores && compares), uses };
}

/** The template's own getters and method calls that compute without a memo. */
function computed(members, html) {
  const { text, declared } = bindings(html);
  const works = (name, seen) => {
    const member = members.get(name);
    if (!member || seen.has(name)) return false;
    seen.add(name);
    const found = inspect(member.body);
    return !found.memo && (found.works || [...found.uses].some((use) => works(use, seen)));
  };
  return [...members]
    .filter(([name, { getter }]) => {
      if (declared.has(name)) return false;
      const escaped = name.replace(/[$]/g, '\\$&');
      const read = `(?<![\\w$.]|\\bthis\\.)(?:this\\.)?${escaped}(?![\\w$])`;
      return new RegExp(getter ? read : read + '\\s*\\(').test(text) && works(name, new Set());
    })
    .map(([name]) => name);
}

const slash = (file) => file.split(path.sep).join('/');

/** The classes of a TypeScript file, with what their @Component decorator says. */
function classes(file) {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const imports = new Map();
  const found = [];
  for (const node of source.statements) {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier.text.startsWith('.'))
      for (const element of node.importClause?.namedBindings?.elements ?? [])
        imports.set(element.name.text, node.moduleSpecifier.text);
    if (!ts.isClassDeclaration(node)) continue;
    let component;
    for (const decorator of ts.getDecorators(node) ?? []) {
      const call = decorator.expression;
      if (!ts.isCallExpression(call) || call.expression.getText() !== 'Component') continue;
      component = new Map(
        call.arguments[0].properties
          .filter(ts.isPropertyAssignment)
          .map((property) => [property.name.getText(), property.initializer]),
      );
    }
    const base = node.heritageClauses?.find((c) => c.token === ts.SyntaxKind.ExtendsKeyword)
      ?.types[0].expression.text;
    found.push({ node, name: node.name?.text, component, base, from: imports.get(base) });
  }
  return found;
}

/** A class's members with those it inherits; its own win. */
function membersOf(file, found, all) {
  const own = ownMembers(found.node);
  if (!found.base) return own;
  const parentFile = found.from ? path.resolve(path.dirname(file), found.from) + '.ts' : file;
  if (!fs.existsSync(parentFile)) return own;
  const parent = (all.get(parentFile) ?? classes(parentFile)).find((c) => c.name === found.base);
  return parent ? new Map([...membersOf(parentFile, parent, all), ...own]) : own;
}

const stringOf = (node) => (node && ts.isStringLiteralLike(node) ? node.text : undefined);
const stringsOf = (node) =>
  node && ts.isArrayLiteralExpression(node)
    ? node.elements.map(stringOf).filter((s) => s !== undefined)
    : [stringOf(node)].filter((s) => s !== undefined);

const files = (dir) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir, { recursive: true })
        .map((name) => path.join(dir, name))
        .filter((file) => fs.statSync(file).isFile())
        .sort()
    : [];

/** { rule: { "file" or "file#member": count } } for the tree under `root`. */
function scan(root) {
  const found = Object.fromEntries(Object.keys(WHY).map((rule) => [rule, {}]));
  const add = (rule, key, n) => {
    if (n) found[rule][key] = (found[rule][key] ?? 0) + n;
  };
  const relative = (file) => slash(path.relative(root, file));
  const read = (file) => fs.readFileSync(file, 'utf8');
  const source = files(path.join(root, 'src'));

  for (const file of source.filter((f) => /\.(scss|css)$/.test(f))) {
    const name = relative(file);
    if (name !== 'src/styles/_breakpoints.scss') add('media', name, rawMedia(read(file)));
    add('ng-deep', name, ngDeep(read(file)));
  }
  for (const file of source.filter((f) => f.endsWith('.html')))
    add('trackby', relative(file), untracked(read(file)));

  const all = new Map(
    source.filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts')).map((f) => [f, classes(f)]),
  );
  for (const [file, list] of all) {
    for (const item of list) {
      if (!item.component) continue;
      const inline = stringsOf(item.component.get('styles')).join('\n');
      add('media', relative(file), rawMedia(inline));
      add('ng-deep', relative(file), ngDeep(inline));
      const url = stringOf(item.component.get('templateUrl'));
      let html = stringOf(item.component.get('template'));
      if (html !== undefined) add('trackby', relative(file), untracked(html));
      else if (url) html = read(path.resolve(path.dirname(file), url));
      else continue;
      for (const member of computed(membersOf(file, item, all), html))
        add('computed', relative(file) + '#' + member, 1);
    }
  }

  const specs = files(path.join(root, 'playwright')).filter(
    (f) => f.endsWith('.ts') && !relative(f).startsWith('playwright/support/'),
  );
  for (const file of specs) {
    const code = stripComments(read(file));
    add('viewport', relative(file), count(code, /\.setViewportSize\s*\(/g));
    add('ctl-height', relative(file), count(code, /\?\s*(44\s*:\s*36|36\s*:\s*44)(?![\w.])/g));
  }
  return found;
}

/** The baseline must equal what was found, and no count may pass what `base` allowed. */
function errors(found, baseline, base) {
  const problems = [];
  for (const rule of Object.keys(WHY)) {
    const have = found[rule] ?? {};
    const allowed = baseline[rule] ?? {};
    for (const key of new Set([...Object.keys(have), ...Object.keys(allowed)])) {
      const n = have[key] ?? 0;
      const max = allowed[key] ?? 0;
      if (n > max)
        problems.push(`${rule}: ${key}: ${n} found, ${max} allowed. Rule: ${WHY[rule]}.`);
      if (n < max)
        problems.push(`${rule}: ${key}: stale baseline entry, lower it in ${BASELINE} to ${n}`);
    }
    if (!base?.[rule]) continue;
    // A renamed file or member takes its count with it; only what left the old key moves.
    const before = { ...base[rule] };
    for (const [to, from] of Object.entries(baseline.moved?.[rule] ?? {})) {
      const freed = Math.max(0, (before[from] ?? 0) - (allowed[from] ?? 0));
      before[from] = (before[from] ?? 0) - freed;
      before[to] = (before[to] ?? 0) + freed;
    }
    for (const [key, max] of Object.entries(allowed))
      if (max > (before[key] ?? 0))
        problems.push(
          `${rule}: ${key}: the baseline may only shrink. A renamed file or member is declared ` +
            `as "moved": { "${rule}": { "<new>": "<old>" } }.`,
        );
  }
  return problems;
}

/** The baseline at `ref` (or where this branch left it); undefined when there is none. */
function readBase(root, ref, explicit) {
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8', cwd: root, stdio: 'pipe' }).trim();
  try {
    const from = explicit ? ref : git('merge-base', 'HEAD', ref);
    if (!git('ls-tree', '--name-only', from, '--', BASELINE)) return;
    return JSON.parse(git('show', from + ':' + BASELINE));
  } catch (error) {
    // Locally origin/master may not be there; CI names its base and must be able to read it.
    if (!explicit) return;
    console.error('Cannot read base ' + ref + ': ' + error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  const option = (name) => {
    const index = process.argv.indexOf(name);
    return index === -1 ? undefined : process.argv[index + 1];
  };
  const here = path.join(__dirname, '..');
  const root = path.resolve(option('--root') ?? here);
  const found = scan(root);
  if (process.argv.includes('--list')) {
    console.log(JSON.stringify(found, null, 2));
  } else {
    const file = option('--baseline') ?? path.join(root, BASELINE);
    const ref = option('--base');
    const base = readBase(root, ref ?? 'origin/master', !!ref);
    const problems = errors(found, JSON.parse(fs.readFileSync(file, 'utf8')), base);
    if (problems.length) {
      console.error('check-rules:\n' + problems.join('\n'));
      process.exitCode = 1;
    } else {
      const totals = Object.entries(found).map(
        ([rule, keys]) => rule + ' ' + Object.values(keys).reduce((a, b) => a + b, 0),
      );
      console.log('check-rules: left in the baseline: ' + totals.join(', '));
    }
  }
}
module.exports = { rawMedia, ngDeep, untracked, bindings, computed, ownMembers, scan, errors };
