#!/usr/bin/env node
// MtgEngine#888. A native <select>, a <datalist> or a text input without the shared field style
// (the ctl-field mixin) fails, unless tools/baselines/fields.json names it. The baseline only
// shrinks: an entry that is no longer needed fails too, and against the base a new one fails.
// A control that moved or was renamed is declared in "moved": { "<new id>": "<old id>" }, and a
// screen the browser check newly covers is listed in "screens".
// A field that is styled only where its caller asks (class="is-field" on app-search-input) is
// counted at each caller that does not ask: "input <tag> ...". One old entry of that component
// may be shared out between them in "split": { "<new id>": "<old id>" }.
// Static: it asks whether a rule that includes ctl-field can match the element in its own
// template, not how it is drawn (playwright/field-rules.spec.ts measures that). A rule that needs
// an ancestor from another template, or a state (:focus, ::placeholder), does not count.
// Textareas are not judged.
const fs = require('node:fs');
const path = require('node:path');
const { readBase } = require('./read-base');

const NOT_TEXT = /^(checkbox|radio|file|range|color|hidden|button|submit|reset|image)$/i;
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
const BASELINE = 'tools/baselines/fields.json';

/** Block and line comments of a stylesheet; `url(//cdn)` and `http://` stay. */
const stripScss = (text) =>
  text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(?<!\S)\/\/[^\n]*/g, '');
/** Only HTML comments: `accept="image/*"` in a template opens no comment. */
const stripHtml = (text) => text.replace(/<!--[\s\S]*?-->/g, ' ');

/** Flattened selectors of every rule in `scss` that includes ctl-field. */
function fieldSelectors(scss) {
  const source = stripScss(scss).replace(/#\{[^}]*\}/g, 'x');
  const stack = [['']];
  const found = [];
  for (const [, body, end] of source.matchAll(/([^{};]*)([{};]|$)/g)) {
    const text = body.trim();
    if (end === '{') {
      const parents = stack.at(-1);
      if (text.startsWith('@')) stack.push(parents);
      else
        stack.push(
          splitList(text).flatMap((child) =>
            parents.map((parent) =>
              child.includes('&') ? child.replaceAll('&', parent) : (parent + ' ' + child).trim(),
            ),
          ),
        );
      continue;
    }
    if (/^@include\s+ctl-field\b/.test(text)) found.push(...stack.at(-1));
    if (end === '}' && stack.length > 1) stack.pop();
  }
  return found.flatMap(expandIs);
}

/** Split a selector list on the commas outside parentheses. */
function splitList(text) {
  const out = [''];
  let depth = 0;
  for (const c of text) {
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === ',' && !depth) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

function expandIs(selector) {
  const is = /:(?:is|where)\(([^()]*)\)/.exec(selector);
  if (!is) return [selector];
  return is[1]
    .split(',')
    .flatMap((option) =>
      expandIs(
        selector.slice(0, is.index) + option.trim() + selector.slice(is.index + is[0].length),
      ),
    );
}

/** The elements of a template as nodes that know their parent; comments are not elements. */
function parse(html, host) {
  const nodes = [];
  let parent = host;
  for (const [, closing, name, rest, selfClosed] of stripHtml(html).matchAll(
    /<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^"'>])*?)(\/?)>/g,
  )) {
    const tag = name.toLowerCase();
    if (closing) {
      let open = parent;
      while (open !== host && open.tag !== tag) open = open.parent;
      if (open !== host) parent = open.parent;
      continue;
    }
    const attrs = new Map();
    for (const [, key, , quoted, bare] of rest.matchAll(
      /\s+([^\s=/]+)(?:\s*=\s*(?:(["'])([\s\S]*?)\2|([^\s>]+)))?/g,
    ))
      attrs.set(key.toLowerCase(), quoted ?? bare ?? '');
    const classes = new Set((attrs.get('class') ?? '').split(/\s+/).filter(Boolean));
    for (const key of attrs.keys()) if (key.startsWith('[class.')) classes.add(key.slice(7, -1));
    const node = { tag, attrs, classes, parent };
    nodes.push(node);
    if (!selfClosed && !VOID.test(tag)) parent = node;
  }
  return nodes;
}

/** One compound selector against one node. False for anything that depends on a state. */
function fits(compound, node, host, scoped) {
  let rest = compound.replace(/::ng-deep/g, '');
  const isHost = rest.startsWith(':host');
  // A component's own styles reach its host only through :host.
  if (isHost ? node !== host : scoped && node === host) return false;
  if (isHost) rest = rest.replace(/^:host(?:\(([^()]*)\))?/, '$1');
  let possible = true;
  rest = rest.replace(/\[([\w-]+)(?:\s*[~|^$*]?=\s*["']?([^\]"']*)["']?)?\]/g, (_, key, value) => {
    // A bound attribute can hold anything, so it can match.
    const bound = node.attrs.has('[' + key + ']') || node.attrs.has('[attr.' + key + ']');
    const written = node.attrs.has(key) && (value === undefined || node.attrs.get(key) === value);
    possible &&= bound || written;
    return '';
  });
  if (!possible || rest.includes(':')) return false;
  const tag = /^[a-zA-Z][\w-]*/.exec(rest)?.[0];
  if (tag && tag.toLowerCase() !== node.tag) return false;
  const id = /#([\w-]+)/.exec(rest)?.[1];
  if (id && node.attrs.get('id') !== id) return false;
  return [...rest.matchAll(/\.([\w-]+)/g)].every(([, name]) => node.classes.has(name));
}

/** Can the whole selector match this node, using only its template and its host element? */
function matches(selector, node, host, scoped) {
  // Sibling combinators are not followed, so such a rule does not count.
  if (/[+~](?![^[]*\])/.test(selector)) return false;
  const parts = selector
    .replace(/\s*>\s*/g, ' >')
    .trim()
    .split(/\s+/);
  const match = (i, at) => {
    const child = parts[i].startsWith('>');
    if (!fits(parts[i].replace(/^>/, ''), at, host, scoped)) return false;
    if (i === 0) return true;
    for (let up = at.parent; up; up = up.parent) {
      // Neither draws an element of its own.
      if (/^ng-(container|template)$/.test(up.tag)) continue;
      if (match(i - 1, up)) return true;
      if (child) return false;
    }
    return false;
  };
  return match(parts.length - 1, node);
}

/** What the baseline calls a control. */
function key(node) {
  const label = [
    'name',
    '[name]',
    'id',
    '[id]',
    'formcontrolname',
    'aria-label',
    '[attr.aria-label]',
    'placeholder',
    '[placeholder]',
    'class',
    '[(ngmodel)]',
    '[ngmodel]',
    'type',
  ].find((attr) => node.attrs.get(attr));
  return label
    ? node.tag + ' ' + label + '=' + node.attrs.get(label).replace(/\s+/g, ' ')
    : node.tag;
}

/** Every place a template writes each tag: the classes there are on that component's host. */
function callersByTag(components) {
  const out = new Map();
  for (const { file, html } of components)
    for (const node of parse(html, { tag: '' })) {
      if (!out.has(node.tag)) out.set(node.tag, []);
      out.get(node.tag).push({ file, node });
    }
  return out;
}

/**
 * `components`: { file, html, scss, selector }, where `file` holds the template and `scss` is
 * the component's own styles. `global` is global.scss. Returns { file: { control: count } }.
 */
function scan(components, global) {
  const shared = fieldSelectors(global);
  const usage = callersByTag(components);
  const found = {};
  const add = (file, name) => {
    found[file] ??= {};
    found[file][name] = (found[file][name] ?? 0) + 1;
  };
  for (const { file, html, scss, selector } of components) {
    const own = fieldSelectors(scss);
    const host = { tag: selector ?? '', attrs: new Map(), classes: new Set() };
    const styled = (node, classes) => {
      host.classes = classes;
      return (
        own.some((rule) => matches(rule, node, host, true)) ||
        shared.some((rule) => matches(rule, node, host, false))
      );
    };
    const callers = usage.get(selector) ?? [];
    for (const node of parse(html, host)) {
      if (!/^(select|datalist|input)$/.test(node.tag)) continue;
      if (node.tag !== 'input') {
        add(file, key(node));
        continue;
      }
      if (NOT_TEXT.test(node.attrs.get('type') ?? '')) continue;
      const without = callers.filter((caller) => !styled(node, caller.node.classes));
      if (callers.length ? !without.length : styled(node, new Set())) continue;
      // Styled for some callers only: the old field is at the others.
      if (without.length < callers.length)
        for (const caller of without) add(caller.file, 'input ' + key(caller.node));
      else add(file, key(node));
    }
  }
  return found;
}

/** Every baseline entry as id -> count. */
function allowances(baseline) {
  const out = new Map();
  for (const [file, entries] of Object.entries(baseline.source))
    for (const [name, count] of Object.entries(entries))
      out.set(['source', file, name].join('|'), count);
  for (const [project, screens] of Object.entries(baseline.browser))
    for (const [screen, entries] of Object.entries(screens))
      for (const entry of entries) {
        const id = ['browser', project, screen, entry].join('|');
        out.set(id, (out.get(id) ?? 0) + 1);
      }
  return out;
}

/** The part of an id a move may not change: what kind of control it is, and the broken rule. */
function kind(id) {
  const [section, a, b, c] = id.split('|');
  if (section === 'source') return section + ' ' + b.split(' ')[0];
  const [control, rule] = c.split(/: (?=[^:]*$)/);
  return [section, a, control.split(' / ').at(-1).split(' ')[0], rule].join(' ');
}

/** What the current baseline holds beyond what the base allows. */
function growth(baseline, base) {
  const now = allowances(baseline);
  const before = allowances(base);
  const problems = [];
  for (const [to, from] of Object.entries(baseline.moved ?? {})) {
    if (kind(to) !== kind(from)) {
      problems.push('moved: ' + from + ' -> ' + to + ': not the same control and rule');
      continue;
    }
    // Only what left the old entry goes to the new one.
    const freed = Math.max(0, (before.get(from) ?? 0) - (now.get(from) ?? 0));
    before.set(from, (before.get(from) ?? 0) - freed);
    before.set(to, (before.get(to) ?? 0) + freed);
  }
  for (const [to, from] of Object.entries(baseline.split ?? {})) {
    const [, file, old] = from.split('|');
    const name = to.split('|')[2];
    // Only an entry that is gone, and only to the callers of the component that held it.
    const shared =
      before.has(from) &&
      !now.has(from) &&
      old.startsWith('input ') &&
      (name + ' ').startsWith('input app-' + path.posix.basename(file).split('.')[0] + ' ');
    if (shared) before.set(to, now.get(to) ?? 0);
  }
  const listed = baseline.screens ?? [];
  const known = (base.screens ?? []).concat(Object.values(base.browser).flatMap(Object.keys));
  // A screen is new only while every screen of the base is still listed: a rename is a move.
  const kept = known.every((screen) => listed.includes(screen));
  for (const [id, count] of now) {
    const [section, , screen] = id.split('|');
    const added = section === 'browser' && kept && !known.includes(screen);
    if (!added && count > (before.get(id) ?? 0))
      problems.push(id.replaceAll('|', ' ') + ': the baseline may only shrink (id "' + id + '")');
  }
  if (problems.length)
    problems.push(
      'Moved or renamed a control? Add "moved": { "<new id>": "<old id>" } to ' +
        BASELINE +
        ' and drop the old entry. A screen the browser check newly covers goes in "screens". ' +
        'A new control is not moved: give it app-select-menu or ctl-field.',
    );
  return problems;
}

/** `baseline.source` must equal what was found, and nothing may grow beyond `base`. */
function errors(found, baseline, base) {
  const problems = [];
  const files = new Set([...Object.keys(found), ...Object.keys(baseline.source)]);
  for (const file of files) {
    const names = new Set([
      ...Object.keys(found[file] ?? {}),
      ...Object.keys(baseline.source[file] ?? {}),
    ]);
    if (!names.size) problems.push('Empty baseline entry: ' + file);
    for (const name of names) {
      const have = found[file]?.[name] ?? 0;
      const allowed = baseline.source[file]?.[name] ?? 0;
      if (have > allowed)
        problems.push(
          file + ': ' + name + ': use app-select-menu or ctl-field (MtgEngine#888, CLAUDE.md)',
        );
      if (have < allowed)
        problems.push(
          file + ': ' + name + ': stale baseline entry, lower it in ' + BASELINE + ' to ' + have,
        );
    }
  }
  return base ? problems.concat(growth(baseline, base)) : problems;
}

/**
 * OWNER 2027-01-01: one window, the bulk editor, may draw fields and dropdowns past the 260 and
 * 240 px limits (MtgEngine#1207). `sheets` are { file, scss }; every other user of the opt-out
 * is a problem, and so is the window no longer using it, so the name here cannot outlive it.
 */
const FULL_WIDTH_WINDOW =
  'src/app/components/collection-bulk-tools/collection-bulk-tools.component.scss';
const FULL_WIDTH_HOME = 'src/styles/_form-controls.scss';
function fullWidthErrors(sheets) {
  const uses = sheets
    .filter(({ file }) => file !== FULL_WIDTH_HOME)
    .filter(({ scss }) =>
      /@include\s+(?:[\w-]+\.)?owner-full-width\b|--owner-full-width\s*:/.test(stripScss(scss)),
    )
    .map(({ file }) => file);
  const others = uses
    .filter((file) => file !== FULL_WIDTH_WINDOW)
    .map((file) => file + ': owner-full-width is for the bulk edit window alone (MtgEngine#1207)');
  const present = sheets.some(({ file }) => file === FULL_WIDTH_WINDOW);
  if (present && !uses.includes(FULL_WIDTH_WINDOW))
    others.push(FULL_WIDTH_WINDOW + ': no longer uses owner-full-width; remove the exception');
  return others;
}

/** Every stylesheet under src, and each component file that writes its styles inline. */
/**
 * The same window's tag list is as wide as its field (`fitField`), past the list's own rule, so
 * it is named here the same way. `templates` are { file, html }.
 */
const FIT_FIELD_WINDOW = FULL_WIDTH_WINDOW.replace(/scss$/, 'html');
const SUGGEST_FIELD = /<app-suggest-field\b(?:"[^"]*"|'[^']*'|[^"'>])*>/g;
function fitFieldErrors(templates) {
  const uses = templates
    .filter(({ html }) =>
      (html.match(SUGGEST_FIELD) ?? []).some((tag) =>
        /\s\[?fitField\b/.test(tag.replace(/="[^"]*"|='[^']*'/g, '')),
      ),
    )
    .map(({ file }) => file);
  const others = uses
    .filter((file) => file !== FIT_FIELD_WINDOW)
    .map((file) => file + ': fitField is for the bulk edit window alone (MtgEngine#1207)');
  const present = templates.some(({ file }) => file === FIT_FIELD_WINDOW);
  if (present && !uses.includes(FIT_FIELD_WINDOW))
    others.push(FIT_FIELD_WINDOW + ': no longer uses fitField; remove the exception');
  return others;
}

function styleSheets(root) {
  const src = path.join(root, 'src');
  return fs
    .readdirSync(src, { recursive: true })
    .filter((name) => /\.(scss|ts)$/.test(name) && !name.endsWith('.spec.ts'))
    .map((name) => {
      const file = path.join(src, name);
      return {
        file: path.relative(root, file).split(path.sep).join('/'),
        scss: fs.readFileSync(file, 'utf8'),
      };
    });
}

function collect(root) {
  const read = (file) => fs.readFileSync(file, 'utf8');
  const app = path.join(root, 'src', 'app');
  const relative = (file) => path.relative(root, file).split(path.sep).join('/');
  // A component's partials (not the shared ones in src/styles) are part of its styles.
  const styles = (file) =>
    read(file) +
    [...read(file).matchAll(/@(?:use|import)\s+['"](\.[^'"]+)['"]/g)]
      .map(([, use]) => {
        const target = path.resolve(path.dirname(file), use);
        const partial = path.join(path.dirname(target), '_' + path.basename(target) + '.scss');
        const local = !relative(partial).startsWith('src/styles/') && fs.existsSync(partial);
        return local ? read(partial) : '';
      })
      .join('\n');
  return fs
    .readdirSync(app, { recursive: true })
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.spec.ts'))
    .sort()
    .flatMap((name) => {
      const file = path.join(app, name);
      const code = read(file);
      const url = /templateUrl:\s*['"]([^'"]+)['"]/.exec(code)?.[1];
      const template = url ? path.resolve(path.dirname(file), url) : file;
      const html = url ? read(template) : /\btemplate:\s*`((?:\\.|[^`\\])*)`/.exec(code)?.[1];
      if (html === undefined) return [];
      const urls = /styleUrls?:\s*(\[[^\]]*\]|['"][^'"]*['"])/.exec(code)?.[1] ?? '';
      const scss = [...urls.matchAll(/['"]([^'"]+)['"]/g)]
        .map((m) => styles(path.resolve(path.dirname(file), m[1])))
        .concat([...code.matchAll(/\bstyles:\s*\[?\s*`((?:\\.|[^`\\])*)`/g)].map((m) => m[1]))
        .join('\n');
      const selector = /\bselector:\s*['"]([\w-]+)['"]/.exec(code)?.[1];
      return [{ file: relative(template), html, scss, selector }];
    });
}

if (require.main === module) {
  const option = (name) => {
    const index = process.argv.indexOf(name);
    return index === -1 ? undefined : process.argv[index + 1];
  };
  const root = path.resolve(option('--root') ?? path.join(__dirname, '..'));
  const global = fs.readFileSync(path.join(root, 'src/styles/global.scss'), 'utf8');
  const templates = collect(root);
  const found = scan(templates, global);
  const ref = option('--base');
  const base = readBase(root, BASELINE, ref ?? 'origin/master', !!ref);
  if (process.argv.includes('--list')) console.log(JSON.stringify(found, null, 2));
  const baseline = JSON.parse(fs.readFileSync(path.join(root, BASELINE), 'utf8'));
  const problems = errors(found, baseline, base).concat(
    fullWidthErrors(styleSheets(root)),
    fitFieldErrors(templates),
  );
  if (problems.length) {
    console.error('check-fields:\n' + problems.join('\n'));
    process.exitCode = 1;
  } else {
    const count = Object.values(found)
      .flatMap((entries) => Object.values(entries))
      .reduce((sum, n) => sum + n, 0);
    console.log('check-fields: ' + count + ' old controls left in the baseline');
  }
}
module.exports = { fieldSelectors, scan, errors, collect, fullWidthErrors, fitFieldErrors };
