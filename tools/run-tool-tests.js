// `npm run test:tools`: every test file under tools/, found on disk. A typed list once lost a
// space, so two files did not run and `node --test` still ended with 0. Node 20 on CI takes no
// glob patterns, so the files are collected here.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const find = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return find(full);
    // The Stryker check needs Node 22; the mutation workflow runs it.
    return e.name.endsWith('.test.js') && !e.name.endsWith('.stryker.test.js') ? [full] : [];
  });

const files = find(__dirname);
if (!files.length) throw new Error('no test files under tools/');
const run = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(run.status ?? 1);
