#!/usr/bin/env node
// Count copies within each file, independent of line numbers.
const fs = require('node:fs');
const path = require('node:path');
const { stripComments } = require('./strip-comments');

function scan(file, text) {
  const hits = [];
  const declarations = /(?<![\w-])(font(?:-size)?)\s*:\s*([^;{}"'\x60]+)/gi;
  const source = stripComments(text)
    .replace(/(?<=[;{}])\/\/[^\n]*/g, '')
    .replace(/\[style\.font-?size\]\s*=\s*["']\s*['"]([^'"]+)['"]\s*["']/gi, 'font-size:$1;')
    .replace(/\[style\.font-?size\.px\]\s*=\s*["'](\d*\.?\d+)["']/gi, 'font-size:$1px;');
  for (const m of source.matchAll(declarations)) {
    // In a shorthand the line height can be smaller than the size.
    const value = m[2].trim();
    if (/^(clamp|max)\(\s*var\(--type-min\)/i.test(value)) continue;
    const size = /(?<![\w.-])(\d*\.?\d+)(px|rem|em)\b/i.exec(value);
    if (
      !size ||
      /[+\/-]\s*$/.test(value.slice(0, size.index)) ||
      Number(size[1]) * (size[2].toLowerCase() === 'px' ? 1 : 16) >= 12
    )
      continue;
    hits.push({
      file,
      declaration: m[1] + ': ' + m[2].trim().replace(/\s+/g, ' '),
      index: m.index,
    });
  }
  return hits;
}

function errors(hits, baseline) {
  const counts = new Map();
  for (const { file, declaration } of hits) {
    const key = file + ' ' + declaration;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const problems = [];
  function compare(key, allowed) {
    const found = counts.get(key) ?? 0;
    if (found !== allowed) problems.push(key + ' (found ' + found + ', allowed ' + allowed + ')');
    counts.delete(key);
  }
  for (const [file, entries] of Object.entries(baseline)) {
    if (!Object.keys(entries).length) problems.push('Empty exception list: ' + file);
    for (const [declaration, { count, reason }] of Object.entries(entries)) {
      const key = file + ' ' + declaration;
      if (!Number.isInteger(count) || count < 1 || !reason?.trim())
        problems.push('Invalid exception: ' + key);
      compare(key, count);
    }
  }
  for (const key of counts.keys()) compare(key, 0);
  return problems;
}

function collect() {
  const root = path.resolve(__dirname, '..');
  return fs
    .readdirSync(path.join(root, 'src'), { recursive: true })
    .filter((f) => /\.(scss|css|html|ts)$/.test(f) && !f.endsWith('.spec.ts'))
    .sort()
    .flatMap((f) =>
      scan('src/' + f.replaceAll('\\', '/'), fs.readFileSync(path.join(root, 'src', f), 'utf8')),
    );
}
if (require.main === module) {
  const hits = collect();
  const problems = errors(hits, require('./baselines/small-text.json'));
  if (problems.length) {
    console.error(
      'Small text: use at least 12px or remove stale exceptions.\n' + problems.join('\n'),
    );
    process.exitCode = 1;
  } else console.log('check-small-text: ' + hits.length + ' existing exceptions');
}
module.exports = { scan, errors, collect };
