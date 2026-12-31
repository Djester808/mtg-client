#!/usr/bin/env node
// #1164. Read the literal host declarations without executing test code (CI uses Node 20).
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

function registry() {
  const file = path.join(__dirname, '../playwright/support/shared-parts.ts');
  const rows = [];
  visit(file, fs.readFileSync(file, 'utf8'), (node) => {
    if (!ts.isCallExpression(node) || !['host', 'omit'].includes(node.expression.text)) return;
    const [component, template, reason] = node.arguments.map((a) => a.text);
    if (!component || !template || (node.expression.text === 'omit' && !reason))
      throw Error('Expected a component, a template and a reason for any omission');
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

module.exports = { check };
