#!/usr/bin/env node
//
// Fails when `var(--x)` has no fallback and `--x` is defined nowhere.
//
// An undefined custom property makes the whole declaration invalid at computed-value time, so
// `color: var(--text)` silently inherits instead of colouring, and `padding: var(--gap)` drops
// to 0. Nothing in lint, the Sass compiler or the build can see it; the #147 review found
// three such rules by eye.
//
// "Defined" is deliberately broad, because a token is set in more places than `:root`:
//   - a declaration:            `--x: 1px;` in SCSS/CSS, in an inline `style="--x: 1px"`, or as
//                               a quoted key (`'--x': ...`) in TypeScript
//   - TypeScript:               `el.style.setProperty('--x', ...)`
//   - an Angular binding:       `[style.--x]="..."`
//   - a registered property:    `@property --x { ... }`
// A `var(--x, fallback)` is never reported: the author has said what happens when it is unset.
// A name built by interpolation (`var(--safe-#{$edge})`) cannot be resolved statically and is
// skipped.

const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');

/**
 * Comments become blanks of the same shape, so line numbers survive: block and HTML comments,
 * and `//` line comments that open a line or follow whitespace (so `url(//cdn)` and `http://`
 * stay). Without the line comments, `// Not --nav-top: …` counted as a definition and a
 * commented-out `var(--x)` as a use.
 */
function stripComments(text) {
  const blank = (c) => c.replace(/[^\n]/g, ' ');
  return text
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/(?<!\S)\/\/[^\n]*/g, blank);
}

/** Every custom property name the text defines. */
function findDefinitions(text) {
  const names = new Set();
  const patterns = [
    /(?<![\w-])--([\w-]+)['"]?\]?\s*:/g, // declaration, inline style, quoted or computed key
    /setProperty\(\s*['"`]--([\w-]+)['"`]/g, // style.setProperty('--x', ...)
    /style\.--([\w-]+)/g, // [style.--x]="..." in a template
    /@property\s+--([\w-]+)/g, // @property --x
  ];
  for (const re of patterns) {
    for (const m of text.matchAll(re)) names.add(m[1]);
  }
  return names;
}

/** Every `var(--x)` with no fallback: { name, line }. */
function findBareUses(text) {
  const uses = [];
  for (const m of text.matchAll(/var\(\s*--([\w-]+)\s*\)/g)) {
    const line = text.slice(0, m.index).split('\n').length;
    uses.push({ name: m[1], line });
  }
  return uses;
}

/** Undefined bare uses across a set of { file, text }. */
function findUndefined(sources) {
  const stripped = sources.map(({ file, text }) => ({ file, text: stripComments(text) }));
  const defined = new Set();
  for (const { text } of stripped) for (const n of findDefinitions(text)) defined.add(n);
  const problems = [];
  for (const { file, text } of stripped) {
    for (const use of findBareUses(text)) {
      if (!defined.has(use.name)) problems.push({ file, ...use });
    }
  }
  return problems;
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
  const sources = walk(SRC).map((file) => ({ file, text: fs.readFileSync(file, 'utf8') }));
  const problems = findUndefined(sources);
  if (problems.length) {
    console.error(
      'Undefined custom properties — var(--x) with no fallback, --x defined nowhere:\n',
    );
    for (const p of problems) {
      console.error(`  ${path.relative(SRC, p.file)}:${p.line}  var(--${p.name})`);
    }
    console.error(
      '\nThe declaration is invalid, so the property falls back to its inherited or initial value.\n' +
        'Use the token the design system defines, define the property, or give var() a fallback.\n',
    );
    process.exit(1);
  }
  console.log('check-undefined-tokens: every var(--x) without a fallback has a definition');
}

if (require.main === module) main();

module.exports = { findDefinitions, findBareUses, findUndefined, stripComments };
