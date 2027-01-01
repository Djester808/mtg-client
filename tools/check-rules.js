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
//              maps, finds, reduces, some()s, every()s or flatMap()s (or a sibling such as
//              toSorted, findIndex or Array.from), itself or through `this.` members of its class
//              (base classes in src/ included), and holds no memo. A member holds a memo when it
//              calls `computed`, or stores into a `this.` field and compares with === or !== (or
//              stores with ??=), or both looks a key up in a `this.` field and `set`s it. A name is
//              no memo. Such a member is not followed further. Event handlers are not bindings.
//
// Static. It does not see: a computation in a service or a function the member calls, a loop
// written with `for`, a method on a child's template, `@HostBinding`, or a memo that is wrong.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { readBase, renamed } = require('./read-base');
const { stripComments } = require('./strip-comments');

const BASELINE = 'tools/baselines/rules.json';
const WHY = {
  media: 'use upto() / from() / short() from styles/_breakpoints.scss',
  'ng-deep': 'take the size from the host (a custom property), do not reach into a child',
  viewport: 'use resize() from playwright/support/kit',
  'ctl-height': 'use ctlHeight() from playwright/support/kit',
  trackby: 'give *ngFor a trackBy',
  computed: 'keep the answer: a computed signal, or a field stored and compared with the input',
};
const ARRAY_WORK =
  /^(filter|sort|toSorted|toReversed|toSpliced|map|flatMap|find|findIndex|findLast|findLastIndex|reduce|reduceRight|some|every)$/;

const count = (text, pattern) => (text.match(pattern) ?? []).length;

/** Raw media queries about a width or a height, and those that are all interpolation. */
function rawMedia(scss) {
  return (stripComments(scss).match(/@media\b(?:#\{[^}]*\}|[^{;])*/g) ?? []).filter((query) => {
    const written = query.replace(/#\{[^}]*\}/g, '').trim();
    return written === '@media' || /\b(width|height|inline-size|block-size)\b/.test(written);
  }).length;
}

const ngDeep = (scss) => count(stripComments(scss), /::ng-deep|\/deep\//g);

/** `*ngFor` attributes, and `<ng-template ngFor>`s, that name no trackBy. */
function untracked(html) {
  const source = stripComments(html);
  const starred = [...source.matchAll(/\*ngFor\s*=\s*(["'])([\s\S]*?)\1/g)].filter(
    ([, , value]) => !/\btrackBy\s*:/.test(value),
  );
  const long = (
    source.match(
      /<ng-template\b(?:"[^"]*"|'[^']*'|[^"'>])*\sngFor\b(?:"[^"]*"|'[^']*'|[^"'>])*>/g,
    ) ?? []
  ).filter((tag) => !/ngForTrackBy/.test(tag));
  return starred.length + long.length;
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

/** Whether `body` does array work or holds a memo, and which `this.` members it uses. */
function inspect(body) {
  let works = false;
  let memo = false;
  let stores = false;
  let compares = false;
  const uses = new Set();
  // The `this.` fields it looks a key up in (and where), and those it puts one into. A lookup
  // saves nothing when a list was already searched or mapped to build its key.
  let worked = Infinity;
  const looked = new Map();
  const put = new Set();
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const call = node.expression;
      if (ts.isPropertyAccessExpression(call)) {
        const field = call.expression.getText();
        if (field.startsWith('this.')) {
          if (/^(get|has)$/.test(call.name.text) && !looked.has(field))
            looked.set(field, call.name.pos);
          if (call.name.text === 'set') put.add(field);
        }
      }
      // A signal's `computed` holds its answer until what it read changes.
      memo ||= ts.isIdentifier(call) && call.text === 'computed';
      if (
        ts.isPropertyAccessExpression(call) &&
        (ARRAY_WORK.test(call.name.text) ||
          (call.name.text === 'from' && call.expression.getText() === 'Array'))
      ) {
        works = true;
        // Sorting a set to spell its key is part of the lookup.
        if (!/^(sort|toSorted)$/.test(call.name.text)) worked = Math.min(worked, call.name.pos);
      }
    }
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
  const keyed = [...put].some((field) => looked.get(field) < worked);
  return { works, memo: memo || keyed || (stores && compares), uses };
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
    const resized = /\.setViewportSize\s*\(|\[\s*['"]setViewportSize['"]\s*\]/g;
    add('viewport', relative(file), count(code, resized));
    add('ctl-height', relative(file), count(code, /\?\s*(44\s*:\s*36|36\s*:\s*44)(?![\w.])/g));
  }
  return found;
}

/** The baseline must equal what was found, and no count may pass what `base` allowed. */
function errors(found, baseline, base, renames = {}) {
  const file = (key) => key.split('#')[0];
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
      // Only within one file, or along a rename git sees: never to another file's break.
      if (file(to) !== file(from) && renames[file(to)] !== file(from)) {
        problems.push(`${rule}: moved ${from} -> ${to}: not the same file or a git rename.`);
        continue;
      }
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
    const base = readBase(root, BASELINE, ref ?? 'origin/master', !!ref);
    const renames = renamed(root, ref ?? 'origin/master', !!ref);
    const problems = errors(found, JSON.parse(fs.readFileSync(file, 'utf8')), base, renames);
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
