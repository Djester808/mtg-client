#!/usr/bin/env node
//
// Lists every `data-may-truncate` and `data-may-be-small` under src/ and fails a missing reason.
// noSmallText's exception needs its own comment: `may-be-small: <reason>` (MtgEngine#771).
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
const MARK = /data-(may-truncate|may-be-small)\b/g;
/** Lines above a mark that its reason may sit on. */
const ABOVE = 3;
/** A reason shorter than this is a placeholder, not a reason. */
const MIN_REASON = 20;

/** Every mark in a set of { file, text }: { file, line, mark, reason } (reason '' when missing). */
function findMarks(sources) {
  const marks = [];
  for (const { file, text } of sources) {
    const code = stripComments(text);
    const comments = Array.from(
      text.matchAll(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|(?<!\S)\/\/[^\n]*/g),
    );
    for (const m of code.matchAll(MARK)) {
      const mark = m[1];
      const line = code.slice(0, m.index).split('\n').length;
      let reason = '';
      for (const comment of comments) {
        const start = comment[0].indexOf(mark + ':');
        if (start < 0) continue;
        const at = text.slice(0, comment.index + start).split('\n').length;
        if (at > line || at < line - ABOVE) continue;
        const found = comment[0]
          .slice(start + mark.length + 1)
          .replace(/(-->|\*\/)$/, '')
          .trim()
          .replace(/\s+/g, ' ');
        if (found.length >= MIN_REASON) reason = found;
      }
      marks.push({ file, line, mark, reason });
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
  console.log(`check-may-truncate: ${marks.length} layout mark(s) under src/`);
  for (const m of marks.filter((x) => x.reason))
    console.log(`  ${where(m)}  data-${m.mark}  ${m.reason}`);
  const bare = marks.filter((m) => !m.reason);
  if (bare.length) {
    for (const m of bare)
      console.error(`  ${where(m)}  data-${m.mark} needs "${m.mark}: <reason>"`);
    console.error(
      `Explain the exception in a comment on the mark's line or one of the ${ABOVE} above it (at least ${MIN_REASON} characters).\n`,
    );
    process.exit(1);
  }
}

if (require.main === module) main();

module.exports = { findMarks };
