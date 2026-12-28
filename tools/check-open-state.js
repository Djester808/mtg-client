#!/usr/bin/env node
// #776. Openers declare state on the button. Only ctl-open-states paints that state.
const fs = require('node:fs');
const path = require('node:path');
const { stripComments } = require('./strip-comments');

// Ascending and descending are both directions. Neither is off.
const exceptions = [['src/app/home/home.component.html', 'toggleSortDir()']];

// Match the same receiver or value on both sides, not a copy from another field.
function togglesValue(click) {
  return (
    /(?<![\w.])([\w.]+)\s*=\s*!\s*\1\b/.test(click) ||
    /(?<![\w.])([\w.]+)\.set\(\s*!\s*\1\(\s*\)\s*\)/.test(click) ||
    /\.update\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*!\s*\1\s*\)/.test(click) ||
    /(?<![\w.])([\w.]+)\s*=\s*\1\s*(?:===\s*([\w.]+|'[^']*'|"[^"]*")\s*\?\s*(?:null|undefined)\s*:\s*\2|\?\s*false\s*:\s*true)\s*(?:;|$)/.test(
      click,
    ) ||
    /(?<![\w.])([\w.]+)\.set\(\s*\1\(\s*\)\s*(?:===\s*([\w.]+|'[^']*'|"[^"]*")\s*\?\s*(?:null|undefined)\s*:\s*\2|\?\s*false\s*:\s*true)\s*\)/.test(
      click,
    )
  );
}

const states = new Set([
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
  'flipped',
  'is-flipped',
  'shown',
  'is-shown',
]);

function stateClasses(attrs) {
  const names = [];
  for (const [key, value] of attrs) {
    const single = key.match(/^\[class\.([^\]]+)\]$/);
    if (single) names.push(single[1]);
    if (key !== '[ngClass]' && key !== '[class]') continue;
    // Bare object keys, quoted keys (possibly several classes), and string-valued branches.
    for (const [, bare, quoted] of value.matchAll(
      /(?:^|[{,])\s*([\w-]+)\s*:|(?:^|[?:{,[])\s*['"]([^'"]+)['"]/g,
    )) {
      if (bare) names.push(bare);
      else names.push(...quoted.split(/\s+/));
    }
  }
  return names.filter((name) => states.has(name));
}

function declares(attrs, state) {
  const key = 'aria-' + state;
  return attrs.has(key) || attrs.has('[' + key + ']') || attrs.has('[attr.' + key + ']');
}

function checkOpenState(sources, allow = exceptions) {
  const stale = new Set(allow);
  const problems = [];
  for (const { file, text } of sources) {
    if (file.endsWith('.spec.ts')) continue;
    const code = stripComments(text);
    const report = (index, message) =>
      problems.push(file + ':' + code.slice(0, index).split('\n').length + ': ' + message);

    function template(html, offset) {
      // A comparison in a quoted Angular expression can contain '>'.
      for (const tag of html.matchAll(/<([\w-]+)\b(?:[^"'>]|"[^"]*"|'[^']*')*>/gi)) {
        const attrs = new Map();
        for (const [, key, , quoted, bare] of tag[0].matchAll(
          /\s+([^\s=]+)\s*=\s*(?:(["'])(.*?)\2|([^\s>]+))/gs,
        ))
          attrs.set(key, quoted ?? bare);
        const element = tag[1].toLowerCase();
        const role = attrs.get('role');
        if (element === 'a' && (attrs.has('routerLink') || attrs.has('[routerLink]'))) continue;
        if (role === 'radio' || role === 'tab' || role === 'option') {
          const required = role === 'radio' ? 'checked' : 'selected';
          if (!declares(attrs, required))
            report(offset + tag.index, element + ' needs aria-' + required);
          continue;
        }
        if (element !== 'button' && element !== 'a') continue;
        if (['pressed', 'checked', 'selected', 'current'].some((state) => declares(attrs, state)))
          continue;
        const classes = stateClasses(attrs);
        const expanded = attrs.get('[attr.aria-expanded]') ?? attrs.get('[aria-expanded]');
        // aria-expanded covers a class that says "open", or that mirrors its own expression.
        const covered = classes.every(
          (name) =>
            /^(?:is-)?(?:open|shown)$/.test(name) ||
            (expanded !== undefined && attrs.get('[class.' + name + ']') === expanded),
        );
        if (covered && declares(attrs, 'expanded')) continue;
        const click = attrs.get('(click)') ?? '';
        // A menu command can leave the menu for a panel without being its toggle.
        const opens =
          /\b(?:toggle\w*|open\w*(?:Drop|Menu))\s*\(/.test(click) ||
          (attrs.get('role') !== 'menuitem' && /\bopen\w*Panel\s*\(/.test(click));
        const explicit = togglesValue(click) || classes.length > 0;
        if (!explicit && !opens) continue;
        const entry = allow.find(
          ([name, handler]) =>
            file === name &&
            (typeof handler === 'string' ? handler === click : handler.test(click)),
        );
        // A name-only exception (toggleSortDir) stops applying once it shows a state.
        if (entry && !explicit) {
          stale.delete(entry);
          continue;
        }
        report(offset + tag.index, element + ' needs an ARIA state');
      }
    }

    function styles(css, offset) {
      // Track nesting through SCSS selectors, media queries and hover blocks.
      const stack = [];
      for (const part of css.matchAll(/([^{};]*)([{};]|$)/g)) {
        const [, body, end] = part;
        if (end === '{') {
          const selector = body.replace(/:not\([^)]*\)/g, '');
          stack.push(/\[aria-(?:expanded|pressed)\s*=\s*['"]?true['"]?\s*\]/i.test(selector));
          continue;
        }
        const prop = body.match(/^\s*(background(?:-color)?|border-color|color|box-shadow)\s*:/i);
        if (prop && stack.includes(true))
          report(
            offset + part.index + body.indexOf(prop[1]),
            'move ' + prop[1] + ' to ctl-open-states',
          );
        if (end === '}') stack.pop();
      }
    }

    if (file.endsWith('.html')) template(code, 0);
    if (file.endsWith('.ts')) {
      // Angular accepts a single literal or an array of inline styles.
      for (const field of code.matchAll(/\b(template|styles)\s*:\s*(\[)?/g)) {
        const scan = field[1] === 'template' ? template : styles;
        const literal = /\s*([`"'])((?:\\.|(?!\1).)*)\1\s*,?/gsy;
        literal.lastIndex = field.index + field[0].length;
        let match;
        while ((match = literal.exec(code))) {
          const start = match.index + match[0].indexOf(match[1]) + 1;
          scan(match[2].replace(/\\(["'])/g, '$1'), start);
          if (!field[2] || !match[0].endsWith(',')) break;
        }
      }
    }
    if (/\.s?css$/.test(file) && file !== 'src/styles/_controls.scss') styles(code, 0);
  }
  for (const [file, handler] of stale) problems.push(file + ': stale exception for ' + handler);
  return problems;
}

if (require.main === module) {
  const root = path.join(__dirname, '..');
  const sources = fs
    .readdirSync(path.join(root, 'src'), { recursive: true })
    .filter((name) => /\.(html|ts|s?css)$/.test(name) && !name.endsWith('.spec.ts'))
    .map((name) => ({
      file: 'src/' + name.split(path.sep).join('/'),
      text: fs.readFileSync(path.join(root, 'src', name), 'utf8'),
    }));
  const problems = checkOpenState(sources);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  } else
    console.log(
      'check-open-state: checked ARIA for button and non-router anchor state classes and toggle patterns, radio/tab/option roles, and local expanded/pressed paint overrides',
    );
}

module.exports = { checkOpenState };
