#!/usr/bin/env node
//
// Fails when a stylesheet, template or component under `src/` sets a literal z-index.
//
// Every layer has a name in `src/styles/_layers.scss` (MtgEngine#706). Each overlay used to pick
// its own number, so raising one silently put what opens from inside it underneath: the card
// modal and toasts went under Suggestions' Show more (MtgEngine#700), and the desktop card
// modal (300) and the deck's layout dialogs (200) sat under the navbar (1000). A name says which
// layer a surface is on; a number only says it was bigger than whatever its author looked at.
//
// Allowed: a value that reads a layer (`layers.$z-dialog`, `$z-navbar - 1`), an order inside one
// component (`layers.local(2)`), and the keywords `auto`, `inherit`, `initial`, `unset`,
// `revert` and `revert-layer`. Reported:
// - a `z-index:` declaration with any other value, in a stylesheet, an inline `style`, a
//   component's `styles` or a TypeScript string (`'z-index: 1250'`);
// - `el.style.zIndex = '9999'` and `zIndex: 9999` with a number;
// - `[style.z-index]="5"` / `[style.zIndex]="5"` with a number, in a template or a `host`
//   object (`[style.z-index]="i + 1"` is an order, and passes);
// - a quoted `'z-index'` with a number: `[ngStyle]="{'z-index': 5}"`,
//   `setProperty('z-index', '5')`, `@HostBinding('style.z-index') z = 5`;
// - a Tailwind z class in a template (`z-[1000]`, `z-50`): it writes a literal too.
// `_layers.scss` is where the numbers live, so it is not scanned. Comments are ignored, and spec
// files are skipped: a test measures the numbers this check keeps out of the source.

const fs = require('fs');
const path = require('path');
const { stripComments } = require('./strip-comments');

const SRC = path.join(__dirname, '..', 'src');
/** The one file that may write a z-index number, relative to `src/`. */
const SCALE = 'styles/_layers.scss';

const KEYWORD = /^(?:auto|inherit|initial|unset|revert|revert-layer)$/i;
/** A layer name, `layers.$z-…` or `$z-…`, or the local-order function. */
const NAMED = /\$z-[\w-]+|(?<![\w-])local\s*\(/;

/** Whether a `z-index` value is allowed: it names a layer, or is a keyword. */
function isNamed(value) {
  const v = value.replace(/!important/i, '').trim();
  return KEYWORD.test(v) || NAMED.test(v);
}

const RULES = [
  // A declaration, wherever it is written: SCSS, CSS, a style attribute, a TS string.
  { kind: 'z-index', re: /(?<![\w-])z-index\s*:\s*([^;{}"'`\n]*)/gi, bad: (v) => !isNamed(v) },
  // A DOM write or a style object with a number.
  {
    kind: 'zIndex',
    re: /\bzIndex\s*(?:=(?!=)|:)\s*([^;,}\n]*)/g,
    bad: (v) => /^['"`]?-?\d+['"`]?$/.test(v.trim()),
  },
  // An Angular style binding with a number, in a template (`[style.z-index]="5"`,
  // `[style.zIndex]="5"`) or a `host` object (`'[style.z-index]': '5'`).
  {
    kind: '[style.z-index]',
    re: /\[style\.(?:z-index|zIndex)\]['"]?\s*[=:]\s*("[^"]*"|'[^']*')/g,
    bad: (v) => /^'?-?\d+'?$/.test(v.slice(1, -1).trim()),
  },
  // A quoted `'z-index'` key or property name with a number: `[ngStyle]="{'z-index': 5}"`,
  // `style.setProperty('z-index', '5')`, `@HostBinding('style.z-index') z = 5`.
  {
    kind: "'z-index'",
    re: /['"](?:style\.)?z-index['"]\s*(?:[:,]|\)\s*[\w$]+\s*=)\s*([^;,)}\n]*)/g,
    bad: (v) => /^['"`]?-?\d+['"`]?$/.test(v.trim()),
  },
  // A Tailwind z class: `z-10`, `-z-10`, `z-[1000]`, with any variant prefix (`md:z-10`).
  { kind: 'tailwind', re: /(?<=[\s"':])-?z-(\[[^\]\s]+\]|\d+)(?=[\s"'])/g, bad: () => true },
];

/** Every literal z-index in a set of { file, text }: { file, line, text }. */
function findLiteralZIndex(sources) {
  const problems = [];
  for (const { file, text } of sources) {
    if (file.replace(/\\/g, '/').endsWith(SCALE)) continue;
    const code = stripComments(text);
    const isTemplate = /\.(html|ts)$/.test(file);
    for (const { kind, re, bad } of RULES) {
      if (kind === 'tailwind' && !isTemplate) continue;
      for (const m of code.matchAll(re)) {
        if (!bad(m[1])) continue;
        problems.push({ file, line: code.slice(0, m.index).split('\n').length, text: m[0].trim() });
      }
    }
  }
  return problems.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(scss|css|ts|html)$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function main() {
  const sources = walk(SRC).map((full) => ({
    file: path.relative(SRC, full).replace(/\\/g, '/'),
    text: fs.readFileSync(full, 'utf8'),
  }));
  const problems = findLiteralZIndex(sources);
  if (problems.length) {
    console.error('A z-index is a number instead of a layer from src/styles/_layers.scss:\n');
    for (const p of problems) console.error(`  src/${p.file}:${p.line}  ${p.text}`);
    console.error(
      '\nUse a layer (`layers.$z-dialog`, `layers.$z-navbar - 1`) or an order inside the\n' +
        'component (`layers.local(2)`). A new layer goes in _layers.scss, in order.\n',
    );
    process.exit(1);
  }
  console.log('check-z-index: every z-index under src/ reads a layer');
}

if (require.main === module) main();

module.exports = { findLiteralZIndex, isNamed, walk, SCALE };
