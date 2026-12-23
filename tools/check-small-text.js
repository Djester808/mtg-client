#!/usr/bin/env node
// Count copies within each file, independent of line numbers.
// Static literals only. Assumes 16px per em/rem. Does not evaluate the cascade,
// imports, Sass interpolation, runtime Angular expressions, percentages, viewport
// units or computed arithmetic. Direct same-file variables use the nearest preceding
// definition in the same or an enclosing block. Other scopes, ambiguous bindings,
// variable chains and nested fallbacks are not resolved.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { stripComments } = require('./strip-comments');

function pixels(number, unit) {
  return Number(number) * { px: 1, pt: 4 / 3, em: 16, rem: 16 }[unit.toLowerCase()];
}

// Split only at the current depth so a var() fallback isn't a max() floor.
function parts(value, separator) {
  let depth = 0,
    start = 0;
  const result = [];
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '(') depth++;
    if (value[i] === ')') depth--;
    if (!depth && value[i] === separator) {
      result.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  result.push(value.slice(start).trim());
  return result;
}

function safeFloor(arg) {
  const size = /^(\d*\.?\d+)(px|rem|em|pt)$/i.exec(arg);
  return arg === 'var(--type-min)' || (size && pixels(size[1], size[2]) >= 12);
}

function small(value) {
  const fn = /^(clamp|max|min)\((.*)\)$/is.exec(value);
  if (fn) {
    const args = parts(fn[2], ',');
    if (fn[1].toLowerCase() === 'clamp' && safeFloor(args[0])) return false;
    if (fn[1].toLowerCase() === 'max' && args.some(safeFloor)) return false;
    return args.some(small);
  }
  if (/(?<![\w-])(?:xx-small|x-small|small|smaller)(?![\w-])/i.test(value)) return true;
  const size = /(?<![\w.-])(\d*\.?\d+)(px|rem|em|pt)\b/i.exec(value);
  return size && !/[+/-]\s*$/.test(value.slice(0, size.index)) && pixels(size[1], size[2]) < 12;
}

function scan(file, text) {
  const hits = [];
  const declarations =
    /[{}]|(\$[\w-]+|--[\w-]+)\s*:\s*([^;{}]+)|(?<![\w-])(font(?:-size)?)\s*:\s*([^;{}"'\x60]+)/gi;
  const source = stripComments(text)
    .replace(/(?<=[;{}])\/\/[^\n]*/g, '')
    .replace(/\[style\.font-?size\]\s*=\s*["']\s*['"]([^'"]+)['"]\s*["']/gi, 'font-size:$1;')
    .replace(
      /\[style\.font-?size\.(px|rem|em)\]\s*=\s*["']\s*(\d*\.?\d+)\s*["']/gi,
      'font-size:$2$1;',
    )
    .replace(/\[ngStyle\]\s*=\s*(["'])(.*?)\1/gis, (_, quote, styles) =>
      styles.replace(
        /['"]?\b(font-?size|font)(?:\.(px|rem|em))?['"]?\s*:\s*(?:['"]([^'"]+)['"]|(\d*\.?\d+))/gi,
        (_, key, unit, literal, num) =>
          (key === 'font' ? 'font' : 'font-size') + ':' + (literal ?? num) + (unit ?? '') + ';',
      ),
    );
  const scopes = [new Map()];
  for (const m of source.matchAll(declarations)) {
    const [token, name, definition, property, raw] = m;
    if (token === '{') scopes.push(new Map());
    else if (token === '}') {
      if (scopes.length > 1) scopes.pop();
    } else if (name) scopes.at(-1).set(name, definition.trim());
    if (!property) continue;
    // In a shorthand the line height can be smaller than the size.
    const value = raw
      .trim()
      .replace(/\$[\w-]+|var\(\s*(--[\w-]+)\s*(?:,[^()]*)?\)/g, (use, custom) => {
        const key = custom ?? use;
        return scopes.findLast((scope) => scope.has(key))?.get(key) ?? use;
      });
    const beforeLineHeight = parts(value.replace(/\s+/g, ' '), '/')[0];
    if (!parts(beforeLineHeight, ' ').some(small)) continue;
    hits.push({
      file,
      declaration: property + ': ' + raw.trim().replace(/\s+/g, ' '),
      index: m.index,
    });
  }
  return hits;
}

function errors(hits, baseline, base) {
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
      if (base && count > (base[file]?.[declaration]?.count ?? 0))
        problems.push('Increased exception: ' + key);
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
function readBase(ref) {
  try {
    const file = 'tools/baselines/small-text.json';
    const git = (...args) =>
      execFileSync('git', args, {
        encoding: 'utf8',
        cwd: path.resolve(__dirname, '..'),
        stdio: 'pipe',
      });
    if (!git('ls-tree', '--name-only', ref, '--', file).trim()) return;
    const base = JSON.parse(git('show', ref + ':' + file));
    const paths = git('diff', '-M', '--name-status', '-z', '--diff-filter=R', ref, '--').split(
      '\0',
    );
    for (let i = 0; i + 2 < paths.length; i += 3) {
      const from = paths[i + 1];
      const to = paths[i + 2];
      if (base[from]) {
        base[to] = base[from];
        delete base[from];
      }
    }
    return base;
  } catch (error) {
    console.error('Cannot read base ' + ref + ': ' + error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  const hits = collect();
  const index = process.argv.indexOf('--base');
  const base = index === -1 ? undefined : readBase(process.argv[index + 1]);
  const problems = errors(hits, require('./baselines/small-text.json'), base);
  if (problems.length) {
    console.error(
      'Small text: use at least 12px or remove stale exceptions.\n' + problems.join('\n'),
    );
    process.exitCode = 1;
  } else console.log('check-small-text: ' + hits.length + ' existing exceptions');
}
module.exports = { scan, errors, collect };
