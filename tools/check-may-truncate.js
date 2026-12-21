#!/usr/bin/env node
//
// Lists every `data-may-truncate` under `src/` with its reason, and fails when one has none.
//
// The capture kit's `noCutText` passes an ellipsis only on a box marked `data-may-truncate`
// (MtgEngine#687). That makes the mark the one way to silence the check, so each use has to
// say why the design allows the ellipsis there and where the reader finds the whole text:
// a comment that reads `may-truncate: <reason>` on the same line or one of the three above it.
// The list is printed on every run, so a reviewer sees each mark and its reason in the CI log.
//
// A mark inside a comment is not a use. Spec files are skipped.

const fs = require('fs');
const path = require('path');

const { stripComments } = require('./strip-comments');

const SRC = path.join(__dirname, '..', 'src');
const MARK = /data-may-truncate\b/g;
/** A reason that runs to the end of its block or HTML comment, or else to the end of its line. */
const REASON = [/may-truncate:\s*([\s\S]*?)\s*(?:-->|\*\/)/, /may-truncate:\s*(.*)/];
/** Lines above a mark that its reason may sit on. */
const ABOVE = 3;
/** A reason shorter than this is a placeholder, not a reason. */
const MIN_REASON = 20;

/** Every mark in a set of { file, text }: { file, line, reason } (reason '' when missing). */
function findMarks(sources) {
  const marks = [];
  for (const { file, text } of sources) {
    const code = stripComments(text);
    const lines = text.split('\n');
    for (const m of code.matchAll(MARK)) {
      const line = code.slice(0, m.index).split('\n').length;
      let reason = '';
      for (let at = line; at >= Math.max(1, line - ABOVE) && !reason; at--) {
        if (!lines[at - 1].includes('may-truncate:')) continue;
        const rest = lines.slice(at - 1, line).join('\n');
        const found = (REASON[0].exec(rest) ?? REASON[1].exec(rest))[1].replace(/\s+/g, ' ');
        if (found.length >= MIN_REASON) reason = found;
      }
      marks.push({ file, line, reason });
    }
  }
  return marks;
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(html|ts)$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name)) out.push(full);
  }
  return out;
}

function main() {
  const sources = walk(SRC).map((file) => ({ file, text: fs.readFileSync(file, 'utf8') }));
  const marks = findMarks(sources);
  const where = (m) => `${path.relative(SRC, m.file).replace(/\\/g, '/')}:${m.line}`;
  console.log(`check-may-truncate: ${marks.length} data-may-truncate mark(s) under src/`);
  for (const m of marks.filter((x) => x.reason)) console.log(`  ${where(m)}  ${m.reason}`);
  const bare = marks.filter((m) => !m.reason);
  if (bare.length) {
    console.error(
      '\ndata-may-truncate with no reason (noCutText passes its ellipsis unmeasured):\n',
    );
    for (const m of bare) console.error(`  ${where(m)}`);
    console.error(
      `\nPut "may-truncate: <why the design allows the ellipsis, and where the whole text is read>"\n` +
        `in a comment on the mark's line or one of the ${ABOVE} above it (at least ${MIN_REASON} characters).\n`,
    );
    process.exit(1);
  }
}

if (require.main === module) main();

module.exports = { findMarks };
