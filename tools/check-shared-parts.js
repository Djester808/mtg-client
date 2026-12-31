#!/usr/bin/env node
// #1164. Read the literal host declarations without executing test code (CI uses Node 20).
// It finds tags, class="..." and [class.x] in .html files and in inline `template` strings.
// Not covered: [ngClass] or [class]="..." expressions, a template literal with ${}, and
// markup built at run time.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function visit(file, text, callback) {
  const walk = (node) => {
    callback(node);
    ts.forEachChild(node, walk);
  };
  walk(ts.createSourceFile(file, text, ts.ScriptTarget.Latest));
}

const listFile = path.join(__dirname, '../playwright/support/shared-parts.ts');

function registry(text = fs.readFileSync(listFile, 'utf8')) {
  const rows = [];
  visit(listFile, text, (node) => {
    if (!ts.isCallExpression(node) || !['host', 'omit'].includes(node.expression.text)) return;
    // The third argument is host()'s first page, or omit()'s reason: a row needs one.
    const [component, template, pageOrReason] = node.arguments.map((a) => a.text);
    if (!component || !template || !pageOrReason)
      throw Error(
        'shared-parts.ts: ' +
          component +
          ' in ' +
          template +
          ' needs a page in host() or a reason in omit()',
      );
    rows.push([component, template]);
  });
  if (!rows.length) throw Error('No shared parts registered');
  return rows;
}

function check(rows, sources) {
  const problems = [];
  const components = new Set(rows.map(([name]) => name));
  for (const { file, text } of sources) {
    const templates = [];
    if (file.endsWith('.html')) templates.push(text);
    else if (text.includes('template'))
      visit(file, text, (node) => {
        if (
          ts.isPropertyAssignment(node) &&
          node.name.text === 'template' &&
          ts.isStringLiteralLike(node.initializer)
        )
          templates.push(node.initializer.text);
      });
    const markup = templates.join('\n').replace(/<!--[\s\S]*?-->/g, '');
    const used = new Set(Array.from(markup.matchAll(/<([\w-]+)(?=[\s/>])/g), (m) => m[1]));
    for (const match of markup.matchAll(/\sclass\s*=\s*["']([^"']*)["']/g))
      for (const name of match[1].split(/\s+/)) used.add('.' + name);
    for (const match of markup.matchAll(/\[class\.([\w-]+)\]/g)) used.add('.' + match[1]);
    const key = file.replace(/\.component\.(ts|html)$/, '');
    for (const name of used)
      if (components.has(name) && !rows.some(([tag, owner]) => tag === name && owner === key))
        problems.push(file + ' uses ' + name + ' but is missing from shared-parts.ts');
  }
  return problems;
}

if (require.main === module) {
  const root = path.join(__dirname, '../src/app');
  const sources = fs
    .readdirSync(root, { recursive: true })
    .filter(
      (file) => file.endsWith('.html') || (file.endsWith('.ts') && !file.endsWith('.spec.ts')),
    )
    .map((file) => ({
      file: file.replaceAll('\\', '/'),
      text: fs.readFileSync(path.join(root, file), 'utf8'),
    }));
  const problems = check(registry(), sources);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  } else console.log('check-shared-parts: every shared component host is listed');
}

module.exports = { check, registry };
