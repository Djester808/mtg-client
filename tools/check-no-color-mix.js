#!/usr/bin/env node
//
// Fails when any stylesheet, template or component under `src/` uses `color-mix(`.
//
// A packaged build runs in the phone's own WebKit, and iOS 15.0 to 16.1 (which Capacitor 8
// supports) does not know `color-mix()`: it drops the whole declaration, so a scrim, a chip
// fill or a hover wash simply vanishes on those phones (MtgEngine#531, after the forum header
// lost its scrim). Use an existing token or a fixed translucent one from `global.scss`
// (`--scrim-*`, `--accent-*`, `--text-dim-*`, ...), written as `rgb(r g b / n%)`.
//
// Comments are ignored, so a comment can still say why `color-mix()` is not used. Spec files
// are skipped: a test may name the function it asserts is absent.

const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');

/** Comments become blanks of the same shape, so line numbers survive. */
function stripComments(text) {
  const blank = (c) => c.replace(/[^\n]/g, ' ');
  return text
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/(?<!\S)\/\/[^\n]*/g, blank);
}

/** Every `color-mix(` use in a set of { file, text }: { file, line }. */
function findColorMix(sources) {
  const problems = [];
  for (const { file, text } of sources) {
    const code = stripComments(text);
    for (const m of code.matchAll(/color-mix\s*\(/gi)) {
      problems.push({ file, line: code.slice(0, m.index).split('\n').length });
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
  const problems = findColorMix(sources);
  if (problems.length) {
    console.error('color-mix() is used, and iOS 15.0 to 16.1 drops the whole declaration:\n');
    for (const p of problems) console.error(`  ${path.relative(SRC, p.file)}:${p.line}`);
    console.error(
      '\nUse an existing token, or add a fixed translucent one beside --scrim-* in global.scss\n' +
        '(rgb(r g b / n%) of the colour you meant).\n',
    );
    process.exit(1);
  }
  console.log('check-no-color-mix: no color-mix() under src/');
}

if (require.main === module) main();

module.exports = { findColorMix, stripComments };
