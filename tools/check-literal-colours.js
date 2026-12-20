#!/usr/bin/env node
//
// Fails when a stylesheet that has been moved onto the colour tokens gets a literal colour back.
//
// `global.scss` owns every colour: surfaces (`--bg-*`), edges (`--border-*`, `--ctl-border`),
// text, the accent and its tints (`--accent-*`), scrims (`--scrim-*`) and the semantic inks
// (`--danger-text`, `--pill-ink`). A hex or `rgb()` written into a component drifts from them the
// first time one moves: the card scanner kept a gold of its own (`rgba(200, 160, 80, ...)`) long
// after the app's accent became purple (MtgEngine#538).
//
// The repo has far more literals than this check could clear in one change, so it ratchets by
// file: a stylesheet goes on `TOKENISED` once it is clean, and stays clean. Add the next one
// when you finish it. Colours drawn in TypeScript (a canvas overlay) are not stylesheets and are
// not scanned. Comments are ignored, so a comment can still name the colour it replaced.

const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');

/** Stylesheets (relative to `src/`) that carry no literal colour. */
const TOKENISED = ['app/components/card-scanner/card-scanner.component.scss'];

/** Comments become blanks of the same shape, so line numbers survive. */
function stripComments(text) {
  const blank = (c) => c.replace(/[^\n]/g, ' ');
  return text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(?<!\S)\/\/[^\n]*/g, blank);
}

// A hex colour (3, 4, 6 or 8 digits, not the `#{` of Sass interpolation) or a colour function.
const LITERAL =
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\s*\(/gi;

/** Every literal colour in a set of { file, text }: { file, line, text }. */
function findLiteralColours(sources) {
  const problems = [];
  for (const { file, text } of sources) {
    const code = stripComments(text);
    for (const m of code.matchAll(LITERAL)) {
      problems.push({ file, line: code.slice(0, m.index).split('\n').length, text: m[0] });
    }
  }
  return problems;
}

function main() {
  const sources = TOKENISED.map((file) => ({
    file,
    text: fs.readFileSync(path.join(SRC, file), 'utf8'),
  }));
  const problems = findLiteralColours(sources);
  if (problems.length) {
    console.error('A tokenised stylesheet has a literal colour again:\n');
    for (const p of problems) console.error(`  ${p.file}:${p.line}  ${p.text}`);
    console.error(
      '\nUse a token from global.scss (--bg-*, --border-*, --accent-*, --scrim-*, ...).\n',
    );
    process.exit(1);
  }
  console.log(`check-literal-colours: ${TOKENISED.length} stylesheet(s) use tokens only`);
}

if (require.main === module) main();

module.exports = { findLiteralColours, stripComments, TOKENISED };
