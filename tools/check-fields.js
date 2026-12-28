#!/usr/bin/env node
// MtgEngine#888. A native <select>, a <datalist> or a text input without the shared field style
// (the ctl-field mixin) fails, unless tools/baselines/fields.json names it. The baseline only
// shrinks: an entry that is no longer needed fails too, and with --base a new one fails.
// Static: it asks whether some rule includes ctl-field for the element, not how it is drawn
// (playwright/field-rules.spec.ts measures that). Textareas are not judged.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { stripComments } = require('./strip-comments');

const NOT_TEXT = /^(checkbox|radio|file|range|color|hidden|button|submit|reset|image)$/i;
const BASELINE = 'tools/baselines/fields.json';

/** Flattened selectors of every rule in `scss` that includes ctl-field. */
function fieldSelectors(scss) {
  const source = stripComments(scss)
    .replace(/(^|[;{}])\s*\/\/[^\n]*/g, '$1')
    .replace(/#\{[^}]*\}/g, 'x');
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

const classNames = (text) => [...text.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);

/** Does the selector's last compound name this element? */
function matches(selector, element) {
  const last = selector
    .split(/[\s>+~]+/)
    .filter(Boolean)
    .at(-1);
  if (!last) return false;
  const compound = last.replace(/::?[\w-]+(\([^()]*\))?/g, '').replace(/\[[^\]]*\]/g, '');
  const tag = /^[a-z][\w-]*/i.exec(compound)?.[0];
  const classes = classNames(compound);
  if (!tag && !classes.length) return false;
  if (tag && tag.toLowerCase() !== element.tag) return false;
  return classes.every((name) => element.classes.has(name));
}

/** The native selects, datalists and text inputs of one template. */
function controls(html) {
  const out = [];
  for (const tag of stripComments(html).matchAll(
    /<(select|datalist|input)\b((?:[^"'>]|"[^"]*"|'[^']*')*)>/gi,
  )) {
    const attrs = new Map();
    for (const [, key, , quoted, bare] of tag[2].matchAll(
      /\s+([^\s=/]+)(?:\s*=\s*(?:(["'])(.*?)\2|([^\s>]+)))?/gs,
    ))
      attrs.set(key.toLowerCase(), quoted ?? bare ?? '');
    const name = tag[1].toLowerCase();
    if (name === 'input' && NOT_TEXT.test(attrs.get('type') ?? '')) continue;
    const classes = new Set((attrs.get('class') ?? '').split(/\s+/).filter(Boolean));
    for (const key of attrs.keys()) if (key.startsWith('[class.')) classes.add(key.slice(7, -1));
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
    ].find((key) => attrs.get(key));
    out.push({
      tag: name,
      classes,
      key: label ? name + ' ' + label + '=' + attrs.get(label).replace(/\s+/g, ' ') : name,
    });
  }
  return out;
}

/**
 * `components`: { file, html, scss }, where `file` holds the template and `scss` is the
 * component's own styles. `global` is global.scss. Returns { file: { control: count } }.
 */
function scan(components, global) {
  const shared = fieldSelectors(global);
  const found = {};
  for (const { file, html, scss } of components) {
    const own = fieldSelectors(scss);
    const inTemplate = new Set(
      [...html.matchAll(/class(?:\.|\s*=\s*["'])([^"'=\]>]+)/g)].flatMap((m) => m[1].split(/\s+/)),
    );
    for (const element of controls(html)) {
      const styled =
        element.tag === 'input' &&
        (own.some((selector) => matches(selector, element)) ||
          // A global rule must have all its classes in this template, or `.bar input` would
          // style every input in the app.
          shared.some(
            (selector) =>
              matches(selector, element) && classNames(selector).every((c) => inTemplate.has(c)),
          ));
      if (styled) continue;
      found[file] ??= {};
      found[file][element.key] = (found[file][element.key] ?? 0) + 1;
    }
  }
  return found;
}

/** `baseline` must equal what was found; against `base` neither section may grow. */
function errors(found, baseline, base) {
  const problems = [];
  const files = new Set([...Object.keys(found), ...Object.keys(baseline.source)]);
  for (const file of files) {
    const keys = new Set([
      ...Object.keys(found[file] ?? {}),
      ...Object.keys(baseline.source[file] ?? {}),
    ]);
    if (!keys.size) problems.push('Empty baseline entry: ' + file);
    for (const key of keys) {
      const have = found[file]?.[key] ?? 0;
      const allowed = baseline.source[file]?.[key] ?? 0;
      if (have > allowed)
        problems.push(
          file + ': ' + key + ': use app-select-menu or ctl-field (MtgEngine#888, CLAUDE.md)',
        );
      if (have < allowed)
        problems.push(
          file + ': ' + key + ': stale baseline entry, lower it in ' + BASELINE + ' to ' + have,
        );
      if (base && allowed > (base.source[file]?.[key] ?? 0))
        problems.push(file + ': ' + key + ': the baseline may only shrink');
    }
  }
  if (base)
    for (const [project, screens] of Object.entries(baseline.browser))
      for (const [screen, entries] of Object.entries(screens))
        for (const entry of entries)
          if (!base.browser[project]?.[screen]?.includes(entry))
            problems.push(
              'browser ' + project + ' ' + screen + ': ' + entry + ': the baseline may only shrink',
            );
  return problems;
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
      return [{ file: relative(template), html, scss }];
    });
}

function readBase(root, ref) {
  try {
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8', cwd: root });
    if (!git('ls-tree', '--name-only', ref, '--', BASELINE).trim()) return;
    return JSON.parse(git('show', ref + ':' + BASELINE));
  } catch (error) {
    console.error('Cannot read base ' + ref + ': ' + error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  const global = fs.readFileSync(path.join(root, 'src/styles/global.scss'), 'utf8');
  const found = scan(collect(root), global);
  const index = process.argv.indexOf('--base');
  const base = index === -1 ? undefined : readBase(root, process.argv[index + 1]);
  if (process.argv.includes('--list')) console.log(JSON.stringify(found, null, 2));
  const problems = errors(found, require('./baselines/fields.json'), base);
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
module.exports = { fieldSelectors, controls, scan, errors, collect };
