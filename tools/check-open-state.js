#!/usr/bin/env node
// #776. Openers declare state on the button. Only ctl-open-states paints that state.
const fs = require('node:fs');
const path = require('node:path');
const { stripComments } = require('./strip-comments');

const home = 'src/app/home/home.component.html';
const deck = 'src/app/deck/deck-detail/deck-detail.component.html';
const forum = 'src/app/forum/forum-list/forum-list.component.html';
// Match the whole handler in its own template so a new opener beside it still fails.
const exceptions = [
  [home, /^setSortBy\('(name|cmc)'\)$/], // One sort key.
  [home, 'toggleSortDir()'], // Ascending or descending, neither is off.
  [deck, /^setStackDensity\('(full|half|name)'\)$/], // One stack density.
  [deck, /^setTextStyle\((true|false)\)$/], // Text or thumbnails.
  [deck, /^setViewMode\('(list|visual|free)', deck\)$/], // One deck view.
  [deck, /^groupDir = '(h|v)'$/], // Rows or columns.
  ['src/app/forum/forum-detail/forum-detail.component.html', 'setViewMode(v.value)'], // One post view.
  [forum, 'setSortBy(s.value)'], // One post sort key.
  [forum, /^setViewMode\('(grid|list)'\)$/], // One post layout.
];

// Match the same receiver or value on both sides, not a copy from another field.
function togglesValue(click) {
  return (
    /(?<![\w.])([\w.]+)\s*=\s*!\s*\1\b/.test(click) ||
    /(?<![\w.])([\w.]+)\.set\(\s*!\s*\1\(\s*\)\s*\)/.test(click) ||
    /\.update\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*!\s*\1\s*\)/.test(click) ||
    /(?<![\w.])([\w.]+)\s*=\s*\1\s*===\s*([\w.]+|'[^']*'|"[^"]*")\s*\?\s*null\s*:\s*\2\s*(?:;|$)/.test(
      click,
    )
  );
}

function hasOpenClass(attrs) {
  return (
    attrs.has('[class.open]') ||
    attrs.has('[class.is-open]') ||
    attrs.has('[class.is-flipped]') ||
    /(?:[{,]\s*|['"])(?:is-)?(?:open|active|flipped)(?=\s*:|['"])/.test(attrs.get('[ngClass]'))
  );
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
      for (const tag of html.matchAll(/<button\b(?:[^"'>]|"[^"]*"|'[^']*')*>/gi)) {
        const attrs = new Map();
        for (const [, key, , quoted, bare] of tag[0].matchAll(
          /\s+([^\s=]+)\s*=\s*(?:(["'])(.*?)\2|([^\s>]+))/gs,
        ))
          attrs.set(key, quoted ?? bare);
        if (
          [...attrs.keys()].some((k) =>
            /^(?:\[(?:attr\.)?)?aria-(expanded|pressed|checked|selected|current)\]?$/.test(k),
          )
        )
          continue;
        const click = attrs.get('(click)') ?? '';
        // A menu command can leave the menu for a panel without being its toggle.
        const opens =
          /\b(?:toggle\w*|open\w*(?:Drop|Menu))\s*\(/.test(click) ||
          (attrs.get('role') !== 'menuitem' && /\bopen\w*Panel\s*\(/.test(click));
        const explicit = togglesValue(click) || hasOpenClass(attrs);
        const active = ['active', 'is-active', 'selected', 'is-selected'].some((name) =>
          attrs.has('[class.' + name + ']'),
        );
        if (!explicit && !opens && !active) continue;
        const entry = allow.find(
          ([name, handler]) =>
            file === name &&
            (typeof handler === 'string' ? handler === click : handler.test(click)),
        );
        // A name-only exception (toggleSortDir) stops applying once it shows a state.
        if (entry && !explicit && !(opens && active)) {
          stale.delete(entry);
          continue;
        }
        report(offset + tag.index, 'button needs an ARIA state');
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
  } else console.log('check-open-state: all openers declare state and share its paint');
}

module.exports = { checkOpenState };
