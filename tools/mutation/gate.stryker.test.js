//   node --test tools/mutation/gate.stryker.test.js
//
// The pass 2 span format is StrykerJS's, so it is checked against StrykerJS itself: a real
// pass 1 report gives the columns, and a real pass 2 run shows which mutants each span selects.
// The command runner stands in for Karma; the spec only has to kill some mutants and spare others.
//
// StrykerJS 10 refuses to start below Node 22 and CI's build-test runs Node 20, so this file is
// not in `npm run test:tools`. The mutation workflow runs it on Node 22, before the gate itself.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// Requiring the gate must not run a mode (see gate.test.js).
const realExit = process.exit;
process.exit = (code) => {
  throw new Error(`gate.js ran a mode when it was required (exit ${code})`);
};
const { mutateSpecs, survivorLines } = require('./gate');
process.exit = realExit;

const STRYKER = path.join(
  __dirname,
  '..',
  '..',
  'node_modules/@stryker-mutator/core/bin/stryker.js',
);

test(
  'each pass 2 span runs its own mutant, and not a killed one beside it',
  { timeout: 180_000 },
  (t) => {
    assert.ok(fs.existsSync(STRYKER), 'StrykerJS is installed (npm ci)');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-stryker-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.writeFileSync(
      path.join(dir, 'a.js'),
      'function f(k, n) {\n  return k !== 0 ? (k + 1) % n : n - 1;\n}\nmodule.exports = { f };\n',
    );
    // f(1, 5) === 2 kills `k - 1` and `(k + 1) * n`, and spares `true` (2:10) and `n + 1` (2:34).
    fs.writeFileSync(
      path.join(dir, 'test.js'),
      "if (require('./a').f(1, 5) !== 2) process.exit(1);\n",
    );
    const run = (name, mutate) => {
      const config = {
        mutate,
        testRunner: 'command',
        commandRunner: { command: 'node test.js' },
        coverageAnalysis: 'off',
        reporters: ['json'],
        jsonReporter: { fileName: `${name}.json` },
        plugins: [],
        concurrency: 2,
        tempDirName: '.stryker-tmp',
        incremental: false,
        logLevel: 'error',
      };
      fs.writeFileSync(path.join(dir, `${name}.config.json`), JSON.stringify(config));
      const result = spawnSync(process.execPath, [STRYKER, 'run', `${name}.config.json`], {
        cwd: dir,
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      return JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
    };
    const key = (m) => `${m.replacement}@${m.location.start.line}:${m.location.start.column}`;
    const pass1 = run('pass1', ['a.js']);
    const survived = pass1.files['a.js'].mutants.filter((m) => m.status === 'Survived').map(key);
    assert.deepEqual(survived.sort(), ['n + 1@2:34', 'true@2:10']);

    const pass2 = run('pass2', mutateSpecs(survivorLines(pass1, { 'a.js': [[1, 4]] })));
    // A span that misses selects nothing, and StrykerJS then reports no file at all.
    const ran = (pass2.files['a.js']?.mutants ?? []).map(key);
    for (const mutant of survived)
      assert.ok(ran.includes(mutant), `pass 2 did not run ${mutant}; it ran [${ran}]`);
    // Killed in pass 1 on the same line, at other columns: not run again.
    assert.equal(ran.includes('k - 1@2:21'), false, ran.join());
    assert.equal(ran.includes('(k + 1) * n@2:20'), false, ran.join());
  },
);
