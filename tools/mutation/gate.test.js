//   node --test tools/mutation/gate.test.js

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// Requiring the gate must not run a mode. If it did, the mode's process.exit would end this file
// with 0 before any test ran, and node --test would report the file green.
const realExit = process.exit;
process.exit = (code) => {
  throw new Error(`gate.js ran a mode when it was required (exit ${code})`);
};
const { splitShards, mutateSpecs, specGlob, strykerConfig, survivorLines } = require('./gate');
process.exit = realExit;

test('names each changed range as one StrykerJS file:first-last line range, a four-number span with columns', () => {
  assert.deepEqual(
    mutateSpecs({
      'src/a.ts': [
        [3, 9],
        [20, 20],
      ],
      'src/b.ts': [[1, 2]],
      'src/c.ts': [[4, 7, 4, 19]],
    }),
    ['src/a.ts:3-9', 'src/a.ts:20-20', 'src/b.ts:1-2', 'src/c.ts:4:7-4:19'],
  );
});

test('reruns the span of every mutant pass 1 left alive, and nothing it killed', () => {
  const at = (start, end, status, column = 1) => ({
    mutatorName: 'X',
    replacement: String(start) + status,
    location: { start: { line: start, column }, end: { line: end, column: column + 4 } },
    status,
  });
  const report = {
    files: {
      'src/a.ts': {
        source: '',
        mutants: [
          at(2, 4, 'Survived'),
          at(3, 3, 'NoCoverage'),
          at(7, 7, 'Killed'),
          // Shares line 9 with a survivor: the killed one is not rerun, the survivor is, by column.
          { ...at(9, 9, 'Killed', 3), replacement: 'killed neighbour' },
          at(9, 9, 'Survived', 20),
          at(12, 12, 'NoCoverage'),
          at(30, 30, 'Survived'),
        ],
      },
    },
  };
  // Report columns count from 1, a StrykerJS span's from 0.
  assert.deepEqual(survivorLines(report, { 'src/a.ts': [[1, 20]] }), {
    'src/a.ts': [
      [2, 0, 4, 4],
      [3, 0, 3, 4],
      [9, 19, 9, 23],
      [12, 0, 12, 4],
    ],
  });
});

test('names a mutant that two reports both left alive once', () => {
  const alive = {
    mutatorName: 'X',
    replacement: 'r',
    location: { start: { line: 2, column: 3 }, end: { line: 2, column: 8 } },
    status: 'Survived',
  };
  const report = { files: { 'src/a.ts': { source: '', mutants: [alive, { ...alive }] } } };
  assert.deepEqual(survivorLines(report, { 'src/a.ts': [[1, 20]] }), {
    'src/a.ts': [[2, 2, 2, 7]],
  });
});

test('reruns the line of a static mutant pass 1 skipped, but not of one a comment excused', () => {
  const ignored = (line, statusReason) => ({
    mutatorName: 'StringLiteral',
    replacement: '""',
    location: { start: { line, column: 1 }, end: { line, column: 9 } },
    status: 'Ignored',
    statusReason,
  });
  const report = {
    files: {
      'src/a.ts': {
        source: '',
        mutants: [
          // StrykerJS 10.1.1's own wording for a mutant ignoreStatic skipped.
          ignored(2, 'Static mutant (and "ignoreStatic" was enabled)'),
          ignored(5, 'the label text is not a decision'),
          ignored(8, undefined),
          // A reviewer's reason that only mentions the words is not StrykerJS's skip.
          ignored(11, 'not a Static mutant: the label is not a decision'),
          // Only a skip is rerun: a mutant some spec killed stays killed, whatever its reason.
          { ...ignored(14, 'Static mutant (and "ignoreStatic" was enabled)'), status: 'Killed' },
        ],
      },
    },
  };
  assert.deepEqual(survivorLines(report, { 'src/a.ts': [[1, 20]] }), {
    'src/a.ts': [[2, 0, 2, 8]],
  });
});

test('limits the specs to one glob over the changed folders, a nested folder inside its parent', () => {
  assert.equal(specGlob({ 'src/app/a/x.ts': [], 'src/app/a/y.ts': [] }), 'src/app/a/**/*.spec.ts');
  assert.equal(
    specGlob({ 'src/app/b/x.ts': [], 'src/app/a/deep/y.ts': [], 'src/app/a/z.ts': [] }),
    'src/app/{a,b}/**/*.spec.ts',
  );
  // A sibling whose name only starts like another folder is its own folder.
  assert.equal(
    specGlob({ 'src/app/deck/x.ts': [], 'src/app/deck-detail/y.ts': [] }),
    'src/app/{deck,deck-detail}/**/*.spec.ts',
  );
  // The common parent leads, however deep the folders below it differ.
  assert.equal(
    specGlob({ 'src/app/deck/deck-detail/x.ts': [], 'src/app/shared/y.ts': [] }),
    'src/app/{deck/deck-detail,shared}/**/*.spec.ts',
  );
  assert.equal(specGlob({ 'src/app/shared/y.ts': [], 'src/z.ts': [] }), 'src/**/*.spec.ts');
});

const BASE = {
  $schema: './schema.json',
  testRunner: 'karma',
  karma: { projectType: 'angular-cli', config: { browsers: ['Chrome'] } },
  ignorers: ['angular'],
  concurrency: 4,
};

test('pass 1 ignores static mutants, limits Karma to the one spec glob and writes a JSON report', () => {
  const config = strykerConfig({
    base: BASE,
    files: { 'src/a.ts': [[3, 9]] },
    coverageAnalysis: 'perTest',
    reportFile: 'out/pass1.json',
    specs: 'src/**/*.spec.ts',
  });
  assert.equal(config.ignoreStatic, true);
  assert.equal(config.karma.ngConfig.testArguments.include, 'src/**/*.spec.ts');
  assert.equal(config.karma.projectType, 'angular-cli');
  assert.deepEqual(config.karma.config.client, { jasmine: { timeoutInterval: 20_000 } });
  assert.deepEqual(config.mutate, ['src/a.ts:3-9']);
  assert.equal(config.coverageAnalysis, 'perTest');
  assert.ok(config.reporters.includes('json'));
  assert.deepEqual(config.jsonReporter, { fileName: 'out/pass1.json' });
  assert.equal(config.concurrency, 2);
  assert.equal(config.incremental, false);
  assert.deepEqual(config.ignorers, ['angular']);
  assert.equal('$schema' in config, false);
});

test('pass 2 sets no ignoreStatic, which StrykerJS rejects outside perTest, and CI runs every spec', () => {
  const config = strykerConfig({
    base: BASE,
    files: { 'src/a.ts': [[3, 3]] },
    coverageAnalysis: 'all',
    reportFile: 'out/pass2.json',
  });
  assert.equal('ignoreStatic' in config, false);
  assert.equal(config.karma.ngConfig, undefined);
  assert.deepEqual(config.karma.config.browsers, ['ChromeHeadless']);
});

test('a base config with no karma section still gets the browser and the spec glob', () => {
  const config = strykerConfig({
    base: { testRunner: 'karma' },
    files: { 'src/a.ts': [[1, 1]] },
    coverageAnalysis: 'perTest',
    reportFile: 'r.json',
    specs: 'src/**/*.spec.ts',
  });
  assert.deepEqual(config.karma.config.browsers, ['ChromeHeadless']);
  assert.deepEqual(config.karma.ngConfig, { testArguments: { include: 'src/**/*.spec.ts' } });
});

// Stands in for StrykerJS, the boundary the gate does not own: it records the config it was
// given and writes a report in which pass 1 leaves line 3 without coverage, skips line 2 as a
// static mutant when ignoreStatic is on (as StrykerJS does), and pass 2 kills both.
const FAKE_STRYKER = `
const fs = require('node:fs');
if (process.argv[2] !== 'run') process.exit(1);
const config = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
fs.appendFileSync('stryker-calls.json', JSON.stringify(config) + '\\n');
if (process.env.FAKE_PASS2_FAILS && config.coverageAnalysis === 'all') process.exit(1);
// What StrykerJS does when no span selects a mutant: exit 0 with a report that holds no file.
if (process.env.FAKE_PASS2_EMPTY && config.coverageAnalysis === 'all') {
  fs.writeFileSync(config.jsonReporter.fileName, JSON.stringify({ schemaVersion: '1',
    thresholds: { high: 80, low: 60 }, files: {} }));
  process.exit(0);
}
if (config.coverageAnalysis === 'perTest' && config.mutate[0].includes(':121-')) {
  if (process.env.FAKE_STALL) setInterval(() => {}, 60000);
  if (process.env.FAKE_CRASH) process.exit(1);
}
const lines = config.mutate.flatMap((span) => {
  const [, from, to] = /^[^:]+:(\\d+(?::\\d+)?)-(\\d+(?::\\d+)?)$/.exec(span);
  const [first, last] = [from, to].map((n) => Number(n.split(':')[0]));
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
});
if (config.coverageAnalysis === 'all' && lines.includes(Number(process.env.FAKE_STALL_ON)))
  setInterval(() => {}, 60000);
const plugin = config.appendPlugins?.map(p => require(p).strykerPlugins[0])[0];
const source = fs.readFileSync('src/app/a/x.ts', 'utf8');
const text = source.split('\\n');
const ignored = line => {
  if (!plugin || !config.ignorers.includes(plugin.name)) return;
  const node = { loc: { start: { line } } };
  const hub = { file: { opts: { filename: 'src/app/a/x.ts' } } };
  return plugin.value.shouldIgnore({ hub, node });
};
const mutants = lines.filter(line => {
  const row = text[line - 1];
  if (row === ' a + b,' || row === '); a + b;') return true;
  return !ignored(line) && !row.startsWith('this.') && row !== ');';
}).map((line) => {
  if (text[line - 1].includes('a + b') && text[line - 1] !== 'a + b;') {
    const column = text[line - 1].indexOf('a + b') + 1;
    const statusReason = ignored(line);
    return { mutatorName: 'ArithmeticOperator', replacement: 'a - b',
      status: statusReason ? 'Ignored' : 'Killed', statusReason,
      location: { start: { line, column }, end: { line, column: column + 5 } } };
  }
  if (text[line - 1] === 'a + b;')
    return { mutatorName: 'ArithmeticOperator', replacement: 'a - b', status: 'Survived',
      location: { start: { line, column: 1 }, end: { line, column: 6 } } };
  const pass1 = config.coverageAnalysis === 'perTest';
  const skipped = pass1 && line === 2 && config.ignoreStatic === true;
  const status = pass1 && line <= Number(process.env.FAKE_RERUN_COUNT) ? 'NoCoverage' :
    process.env.FAKE_SURVIVE && line % 5 === 0 ? 'Survived' :
    pass1 && line === 3 ? 'NoCoverage' : skipped ? 'Ignored' : 'Killed';
  const statusReason = skipped ? 'Static mutant (and "ignoreStatic" was enabled)' : undefined;
  return { id: String(line), mutatorName: 'ArithmeticOperator', replacement: line + ' * 2',
    location: { start: { line, column: 1 }, end: { line: process.env.FAKE_CROSS_CUT && line % 40 === 0 && lines.includes(line + 1) ? line + 1 : line, column: 5 } }, status, statusReason };
});
fs.appendFileSync('tested.jsonl',JSON.stringify(mutants.map(m=>m.location.start.line))+'\\n');
// A live child suppresses the statement removal. At a cut the child is still
// in the raw report, but ignored, so Stryker keeps the removal too.
for (const line of lines) {
  if (ignored(line) || !text[line - 1].startsWith('this.')) continue;
  const nested = text[line - 1] === 'this.total.set(';
  const end = line + (nested ? 2 : 1);
  if (!lines.includes(end)) continue;
  const reason = ignored(line + 1);
  // Any other mutant across the cut is real: its ignored child must not hide it.
  if (nested) mutants.push({ mutatorName: 'BlockStatement', replacement: '{}',
    status: config.coverageAnalysis === 'perTest' ? 'Survived' : 'Killed',
    location: { start: { line, column: 1 }, end: { line: end, column: 3 } } });
  if (!nested || reason) mutants.push({ mutatorName: 'CallExpression', replacement: ';',
    status: config.coverageAnalysis === 'perTest' && line !== 80 ? 'Survived' : 'Killed',
    location: { start: { line, column: 1 }, end: { line: end, column: 3 } } });
}
fs.writeFileSync(config.jsonReporter.fileName, JSON.stringify({ schemaVersion: '1',
  thresholds: { high: 80, low: 60 }, files: { 'src/app/a/x.ts': { language: 'typescript', source, mutants } } }));
`;

/** A throwaway repository with the gate in it, one committed source file, then an edit to it. */
function fixtureRepo(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-plan-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...a) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: root });
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  for (const file of ['gate.js', 'changed-lines.js', 'mutation-report.js', 'batch-end.js'])
    write(`tools/mutation/${file}`, fs.readFileSync(path.join(__dirname, file), 'utf8'));
  write('stryker.config.json', JSON.stringify(BASE));
  write('src/app/a/x.ts', 'export const a = 1;\nexport const b = 2;\nexport const c = 3;\n');
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'base');
  write('src/app/a/x.ts', 'export const a = 1;\nexport const b = 20;\nexport const c = 30;\n');
  write('node_modules/@stryker-mutator/core/bin/stryker.js', FAKE_STRYKER);
  const gate = (args, env = {}) =>
    spawnSync(process.execPath, ['tools/mutation/gate.js', ...args], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '', ...env },
    });
  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  return { root, gate, git, read };
}

const mutant = (line, status) => ({
  id: String(line),
  mutatorName: 'ArithmeticOperator',
  replacement: `${line} * 2`,
  location: { start: { line, column: 1 }, end: { line, column: 5 } },
  status,
});
const report = (...mutants) => ({
  schemaVersion: '1',
  thresholds: { high: 80, low: 60 },
  files: { 'src/app/a/x.ts': { language: 'typescript', source: '', mutants } },
});

test('--plan prints the spans CI mutates and the command, and writes the pass 1 config', (t) => {
  const { root, gate, git, read } = fixtureRepo(t);
  const run = gate(['--plan', '--base', 'HEAD']);
  assert.equal(run.status, 0, run.stderr);
  const configFile = path.join(root, '.mutation-gate', 'pass1-per-test.config.json');
  assert.ok(run.stdout.includes(`\nConfig: ${configFile}\n`), run.stdout);
  const head = git('rev-parse', '--short=7', 'HEAD').toString().trim();
  assert.match(
    run.stdout,
    new RegExp(`^mutation plan: 2 changed source line\\(s\\) against ${head}$`, 'm'),
  );
  assert.match(run.stdout, /^Spans CI mutates:\n {2}src\/app\/a\/x\.ts:2-3$/m);
  assert.match(run.stdout, /^Specs: src\/app\/a\/\*\*\/\*\.spec\.ts$/m);
  assert.match(
    run.stdout,
    /^ {2}node node_modules\/@stryker-mutator\/core\/bin\/stryker\.js run \.mutation-gate\/pass1-per-test\.config\.json$/m,
  );
  assert.match(run.stdout, /^Then:\n {2}node tools\/mutation\/gate\.js --score$/m);
  assert.doesNotMatch(run.stdout, /CI refuses/);
  const config = read('.mutation-gate/pass1-per-test.config.json');
  assert.deepEqual(config.mutate, ['src/app/a/x.ts:2-3']);
  assert.equal(config.karma.ngConfig.testArguments.include, 'src/app/a/**/*.spec.ts');
  assert.equal(config.ignoreStatic, true);
});

test('--plan advises splitting only above the limit and still writes the config', (t) => {
  const { gate, read } = fixtureRepo(t);
  const run = gate(['--plan', '--base', 'HEAD'], { MUTATION_MAX_LINES: '1' });
  assert.match(run.stdout, /split the pull request/i);
  assert.doesNotMatch(run.stdout, /refuse/i);
  assert.deepEqual(read('.mutation-gate/pass1-per-test.config.json').mutate, [
    'src/app/a/x.ts:2-3',
  ]);
  assert.doesNotMatch(
    gate(['--plan', '--base', 'HEAD'], { MUTATION_MAX_LINES: '2' }).stdout,
    /split the pull request/i,
  );
});

test('--plan with no changed source writes no config and says so', (t) => {
  const { root, gate, git } = fixtureRepo(t);
  git('checkout', '--', 'src/app/a/x.ts');
  const run = gate(['--plan', '--base', 'HEAD']);
  assert.equal(run.status, 0);
  assert.match(run.stdout, /Nothing to mutate/);
  assert.equal(
    fs.existsSync(path.join(root, '.mutation-gate', 'pass1-per-test.config.json')),
    false,
  );
});

test('--plan names an --out folder outside the repository by its absolute path', (t) => {
  const { gate } = fixtureRepo(t);
  const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-out-'));
  t.after(() => fs.rmSync(elsewhere, { recursive: true, force: true }));
  const run = gate(['--plan', '--base', 'HEAD', '--out', elsewhere]);
  const slashed = elsewhere.split(path.sep).join('/');
  assert.ok(
    run.stdout.includes(`stryker.js run ${slashed}/pass1-per-test.config.json\n`),
    run.stdout,
  );
  assert.ok(run.stdout.includes(`gate.js --score --out ${elsewhere}\n`), run.stdout);
});

test('--plan takes a spec glob from --specs', (t) => {
  const { gate, read } = fixtureRepo(t);
  gate(['--plan', '--base', 'HEAD', '--specs', 'src/**/*.spec.ts']);
  const config = read('.mutation-gate/pass1-per-test.config.json');
  assert.equal(config.karma.ngConfig.testArguments.include, 'src/**/*.spec.ts');
});

test('--score writes pass 2 for the lines pass 1 left alive, then scores both passes as CI does', (t) => {
  const { root, gate, read } = fixtureRepo(t);
  const out = path.join(root, '.mutation-gate');
  gate(['--plan', '--base', 'HEAD']);
  fs.writeFileSync(
    path.join(out, 'pass1-per-test.json'),
    JSON.stringify(report(mutant(2, 'Killed'), mutant(3, 'NoCoverage'))),
  );

  const first = gate(['--score']);
  assert.equal(first.status, 1);
  assert.match(first.stdout, /^Pass 1 left mutants alive or skipped static ones\./m);
  assert.match(first.stdout, /stryker\.js run \.mutation-gate\/pass2-all-tests\.config\.json/);
  assert.match(first.stdout, /Mutation score: 50%/);
  const pass2 = read('.mutation-gate/pass2-all-tests.config.json');
  assert.deepEqual(pass2.mutate, ['src/app/a/x.ts:3:0-3:4']);
  assert.equal(pass2.coverageAnalysis, 'all');
  assert.equal(pass2.karma.ngConfig.testArguments.include, 'src/app/a/**/*.spec.ts');

  fs.writeFileSync(
    path.join(out, 'pass2-all-tests.json'),
    JSON.stringify(report(mutant(3, 'Killed'))),
  );
  const second = gate(['--score']);
  assert.equal(second.status, 0, second.stdout);
  assert.match(second.stdout, /Mutation score: 100%/);
  assert.doesNotMatch(second.stdout, /pass2-all-tests\.config\.json/);
});

test('--score measures a static mutant in pass 2, so one no spec kills fails the gate', (t) => {
  const { root, gate, read } = fixtureRepo(t);
  const out = path.join(root, '.mutation-gate');
  gate(['--plan', '--base', 'HEAD']);
  const skipped = {
    ...mutant(3, 'Ignored'),
    statusReason: 'Static mutant (and "ignoreStatic" was enabled)',
  };
  fs.writeFileSync(
    path.join(out, 'pass1-per-test.json'),
    JSON.stringify(report(mutant(2, 'Killed'), skipped)),
  );
  const first = gate(['--score']);
  // Pass 1 alone scores 100% (the static mutant is not scored yet), but that is not a verdict.
  assert.match(first.stdout, /Mutation score: 100%/);
  assert.equal(first.status, 1, first.stdout);
  assert.match(first.stdout, /not CI's verdict until pass 2 has run/);
  assert.match(first.stdout, /stryker\.js run \.mutation-gate\/pass2-all-tests\.config\.json/);
  assert.deepEqual(read('.mutation-gate/pass2-all-tests.config.json').mutate, [
    'src/app/a/x.ts:3:0-3:4',
  ]);

  fs.writeFileSync(
    path.join(out, 'pass2-all-tests.json'),
    JSON.stringify(report(mutant(3, 'Survived'))),
  );
  const second = gate(['--score']);
  assert.equal(second.status, 1, second.stdout);
  assert.match(second.stdout, /Mutation score: 50%/);
  assert.match(second.stdout, /0 excused/);
});

test('--score plans no pass 2 when pass 1 killed everything', (t) => {
  const { root, gate } = fixtureRepo(t);
  const out = path.join(root, '.mutation-gate');
  gate(['--plan', '--base', 'HEAD']);
  fs.writeFileSync(
    path.join(out, 'pass1-per-test.json'),
    JSON.stringify(report(mutant(2, 'Killed'), mutant(3, 'Killed'))),
  );
  const run = gate(['--score']);
  assert.equal(run.status, 0);
  assert.doesNotMatch(run.stdout, /Pass 1 left/);
  assert.equal(fs.existsSync(path.join(out, 'pass2-all-tests.config.json')), false);
});

test('--score without a plan, or with a plan but no pass 1 report, says to run the plan', (t) => {
  const { gate } = fixtureRepo(t);
  assert.match(gate(['--score']).stdout, /No plan report in .*\. Run --plan/);
  gate(['--plan', '--base', 'HEAD']);
  const run = gate(['--score']);
  assert.equal(run.status, 1);
  assert.match(run.stdout, /No plan report in .*\. Run --plan, then the command it prints\./);
});

test('the gate runs pass 1 with ignoreStatic, then pass 2 on the survivors and skipped statics', (t) => {
  const { root, gate } = fixtureRepo(t);
  const run = gate(['--base', 'HEAD']);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const calls = fs
    .readFileSync(path.join(root, 'stryker-calls.json'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].mutate, ['src/app/a/x.ts:2-3']);
  assert.equal(calls[0].coverageAnalysis, 'perTest');
  assert.equal(calls[0].ignoreStatic, true);
  assert.equal(calls[0].karma.ngConfig, undefined);
  // Each mutant by its own span: line 2 was skipped as static, line 3 had no coverage.
  assert.deepEqual(calls[1].mutate, ['src/app/a/x.ts:2:0-2:4', 'src/app/a/x.ts:3:0-3:4']);
  assert.equal(calls[1].coverageAnalysis, 'all');
  assert.equal('ignoreStatic' in calls[1], false);
  const summary = fs.readFileSync(path.join(root, '.mutation-gate', 'summary.md'), 'utf8');
  assert.match(summary, /Mutation score: 100%\*\* \(threshold 80%\)\. 2 killed/);
  assert.match(summary, /0 excused/);
});

test('the gate reports a pass 2 that leaves no report as a failed run', (t) => {
  const { root, gate } = fixtureRepo(t);
  const run = gate(['--base', 'HEAD'], { FAKE_PASS2_FAILS: '1' });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  const summary = fs.readFileSync(path.join(root, '.mutation-gate', 'summary.md'), 'utf8');
  assert.match(summary, /Stryker failed before it produced a report/);
});

test('the gate fails when pass 2 runs none of the mutants pass 1 left alive', (t) => {
  const { root, gate } = fixtureRepo(t);
  const run = gate(['--base', 'HEAD'], { FAKE_PASS2_EMPTY: '1' });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  const summary = fs.readFileSync(path.join(root, '.mutation-gate', 'summary.md'), 'utf8');
  // Pass 1 alone: line 2 skipped as static, line 3 no coverage, so 0 of 1 scored.
  assert.match(summary, /Mutation score: 0%/);
  assert.match(
    summary,
    /Pass 2 did not run 2 mutant\(s\) pass 1 left alive, first `src\/app\/a\/x\.ts:2:1`/,
  );
});

test('--score fails when the pass 2 report misses a mutant pass 1 left alive', (t) => {
  const { root, gate } = fixtureRepo(t);
  const out = path.join(root, '.mutation-gate');
  gate(['--plan', '--base', 'HEAD']);
  const at = (column, status) => ({
    ...mutant(3, status),
    location: { start: { line: 3, column }, end: { line: 3, column: column + 4 } },
  });
  fs.writeFileSync(
    path.join(out, 'pass1-per-test.json'),
    JSON.stringify(report(at(1, 'Survived'), at(10, 'Survived'))),
  );
  // Pass 2 ran the first survivor only: the second is still alive from pass 1, never rerun.
  fs.writeFileSync(path.join(out, 'pass2-all-tests.json'), JSON.stringify(report(at(1, 'Killed'))));
  const run = gate(['--score']);
  assert.equal(run.status, 1, run.stdout);
  assert.match(
    run.stdout,
    /Pass 2 did not run 1 mutant\(s\) pass 1 left alive, first `src\/app\/a\/x\.ts:3:10`/,
  );
});

test('--score counts a mutant pass 1 killed as killed when pass 2 reran only its line neighbour', (t) => {
  // The old line-based pass 2 reran both mutants of line 3; the span-based one reruns only the
  // survivor. Both must score the same: 2 of 2 killed.
  const { root, gate } = fixtureRepo(t);
  const out = path.join(root, '.mutation-gate');
  gate(['--plan', '--base', 'HEAD']);
  const at = (column, status) => ({
    ...mutant(3, status),
    replacement: `mutant at ${column}`,
    location: { start: { line: 3, column }, end: { line: 3, column: column + 4 } },
  });
  fs.writeFileSync(
    path.join(out, 'pass1-per-test.json'),
    JSON.stringify(report(at(1, 'Killed'), at(10, 'Survived'))),
  );
  const planned = gate(['--score']);
  assert.match(planned.stdout, /Mutation score: 50%/);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(out, 'pass2-all-tests.config.json'), 'utf8')).mutate,
    ['src/app/a/x.ts:3:9-3:13'],
  );
  const scoreWith = (pass2) => {
    fs.writeFileSync(path.join(out, 'pass2-all-tests.json'), JSON.stringify(report(...pass2)));
    return gate(['--score']);
  };
  const spans = scoreWith([at(10, 'Killed')]);
  assert.equal(spans.status, 0, spans.stdout);
  assert.match(spans.stdout, /Mutation score: 100%\*\* \(threshold 80%\)\. 2 killed/);
  // The old method's pass 2 on the same outcomes, even with the neighbour flaking to Survived.
  const lines = scoreWith([at(1, 'Survived'), at(10, 'Killed')]);
  assert.equal(lines.status, 0, lines.stdout);
  assert.match(lines.stdout, /Mutation score: 100%\*\* \(threshold 80%\)\. 2 killed/);
});

test('--score reads the source, so a Stryker disable with no reason on a changed line fails', (t) => {
  const { root, gate } = fixtureRepo(t);
  fs.writeFileSync(
    path.join(root, 'src/app/a/x.ts'),
    'export const a = 1;\nexport const b = 20; // Stryker disable next-line all\nexport const c = 30;\n',
  );
  gate(['--plan', '--base', 'HEAD']);
  fs.writeFileSync(
    path.join(root, '.mutation-gate', 'pass1-per-test.json'),
    JSON.stringify(report(mutant(2, 'Killed'), mutant(3, 'Killed'))),
  );
  const run = gate(['--score']);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /Mutation score: 100%/);
  assert.match(
    run.stdout,
    /x\.ts:2.* has a `Stryker disable` comment with no reason after a colon/,
  );
});

test('one line and twenty lines stay together, then another shard starts', () => {
  for (const [n, sizes] of [
    [1, [1]],
    [20, [20]],
    [21, [11, 10]],
    [60, [20, 20, 20]],
    [61, [21, 20, 20]],
    [5000, [1667, 1667, 1666]],
  ]) {
    const shards = splitShards({ 'src/a.ts': [[5, n + 4]] });
    let first = 5;
    assert.deepEqual(
      shards,
      sizes.map((size) => {
        const range = [first, first + size - 1];
        first += size;
        return { 'src/a.ts': [range] };
      }),
    );
  }
});

test('many files and disjoint hunks split in path order with no missing or repeated line', () => {
  const entries = Array.from({ length: 9 }, (_, i) => [
    'src/' + i + '.ts',
    [
      [1, 2],
      [5, 22],
    ],
  ]);
  const shards = splitShards(Object.fromEntries(entries));
  assert.equal(shards.length, 3);
  const lines = (files) =>
    Object.entries(files).flatMap(([file, ranges]) =>
      ranges.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => file + ':' + (a + i))),
    );
  assert.deepEqual(
    shards.map((s) => lines(s).length),
    Array(3).fill(60),
  );
  assert.deepEqual(shards.flatMap(lines), lines(Object.fromEntries(entries)));
  assert.deepEqual(splitShards(Object.fromEntries(entries.reverse())), shards);
});

function matrixFixture(t, size) {
  const { gate, root } = fixtureRepo(t);
  fs.writeFileSync(path.join(root, 'src/app/a/x.ts'), 'x();\n'.repeat(size));
  const run = (args, env) => gate(['--base', 'HEAD', ...args], env);
  return {
    root,
    matrix: () => run(['--matrix'], { GITHUB_OUTPUT: path.join(root, 'outputs') }),
    shard: (id, env) => run(['--shard', String(id), '--out', 'parts/mutation-shard-' + id], env),
    merge: (env) => run(['--merge', 'parts'], env),
  };
}

const readLog = (root, file) =>
  fs
    .readFileSync(path.join(root, file), 'utf8')
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s));

test('first pass balances at most three batches without leaving a batch under 40 lines', (t) => {
  for (const [size, expected] of [
    [39, [39]],
    [79, [79]],
    [80, [40, 40]],
    [119, [60, 59]],
    [120, [40, 40, 40]],
    [160, [54, 53, 53]],
  ]) {
    const { root, shard } = matrixFixture(t, 3 * size);
    const run = shard(3);
    assert.equal(run.status, 0, run.stderr);
    const tested = readLog(root, 'tested.jsonl');
    assert.deepEqual(
      tested.map((lines) => lines.length),
      expected,
    );
    assert.deepEqual(
      tested.flat(),
      Array.from({ length: size }, (_, i) => 2 * size + i + 1),
    );
  }
});

test('400 lines take three starts per shard and two balanced reruns for more than 20 survivors', (t) => {
  const { root, shard, merge } = matrixFixture(t, 400);
  for (const id of [1, 2, 3]) {
    const run = shard(id, { FAKE_SURVIVE: '1' });
    assert.equal(run.status, 0, run.stderr);
  }
  const calls = readLog(root, 'stryker-calls.json');
  const tested = readLog(root, 'tested.jsonl');
  for (const [i, first, sizes] of [
    [0, 1, [45, 45, 44]],
    [5, 135, [45, 44, 44]],
    [10, 268, [45, 44, 44]],
  ]) {
    assert.deepEqual(
      calls.slice(i, i + 5).map((c) => c.coverageAnalysis),
      ['perTest', 'perTest', 'perTest', 'all', 'all'],
    );
    assert.ok(Math.abs(tested[i + 3].length - tested[i + 4].length) <= 1);
    const batches = tested.slice(i, i + 3);
    assert.deepEqual(
      batches.map((lines) => lines.length),
      sizes,
    );
    const lines = Array.from({ length: sizes[0] + sizes[1] + sizes[2] }, (_, j) => first + j);
    assert.deepEqual(batches.flat(), lines);
    assert.deepEqual(
      tested[i + 3].concat(tested[i + 4]),
      lines.filter((n) => n === 2 || n === 3 || n % 5 === 0),
    );
  }
  assert.equal(calls.length, 15);
  const result = merge();
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /400 of 400 changed lines tested.*400 of 400 known mutants tested/);
  assert.match(result.stdout, /Mutation score: 80%/);
});

test('a shared rerun keeps whole spans across batch cuts and leaves the next shard alone', (t) => {
  const { root, shard } = matrixFixture(t, 240);
  const run = shard(1, { FAKE_SURVIVE: '1', FAKE_CROSS_CUT: '1' });
  assert.equal(run.status, 0, run.stderr);
  const calls = readLog(root, 'stryker-calls.json');
  const tested = readLog(root, 'tested.jsonl');
  assert.deepEqual(
    tested[0],
    Array.from({ length: 40 }, (_, i) => i + 1),
  );
  assert.deepEqual(
    tested[1],
    Array.from({ length: 40 }, (_, i) => i + 41),
  );
  assert.equal(calls.length, 3);
  assert.ok(calls[2].mutate.includes('src/app/a/x.ts:40:0-41:4'));
  assert.ok(calls[2].mutate.includes('src/app/a/x.ts:80:0-81:4'));
  assert.equal(tested[2].at(-1), 80);
});

test('a call removal caused by a cut is neither required in pass 2 nor scored at a shard border', (t) => {
  const { root, shard, merge } = matrixFixture(t, 240);
  const lines = Array(240).fill('x();');
  for (const line of [40, 80]) lines.splice(line - 1, 3, 'this.total.set(', ' a + b,', ');');
  // The addition starts after the closing column. This removal must still run.
  lines.splice(119, 2, 'this.reset(', '); a + b;');
  fs.writeFileSync(path.join(root, 'src/app/a/x.ts'), lines.join('\n') + '\n');
  for (const id of [1, 2, 3]) assert.equal(shard(id).status, 0);
  const result = merge();
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /240 of 240 changed lines tested, 238 of 238 known mutants tested/);
  assert.deepEqual(
    readLog(root, 'stryker-calls.json')
      .filter((c) => c.coverageAnalysis === 'all')
      .map((c) => c.mutate),
    [
      ['2:0-2:4', '3:0-3:4', '40:0-42:2', '80:0-82:2'].map((s) => 'src/app/a/x.ts:' + s),
      ['src/app/a/x.ts:120:0-121:2'],
    ],
  );
});

test('the matrix and merge agree above 400 lines, even with no artifacts', (t) => {
  const { matrix, merge, root } = matrixFixture(t, 401);
  const planned = matrix();
  assert.equal(planned.status, 0, planned.stderr);
  assert.equal(planned.stdout.trim(), '[1,2,3]');
  assert.equal(fs.readFileSync(path.join(root, 'outputs'), 'utf8').trim(), 'shards=[1,2,3]');
  const result = merge();
  assert.equal(result.status, 1);
  assert.match(result.stdout, /0 of 401 changed lines tested/);
  assert.match(result.stdout, /nothing was measured/i);
  assert.match(result.stdout, /x\.ts:269-401/);
});

test('merge keeps all 1000 survivors in the artifact and only whole rows in the PR', (t) => {
  const { shard, merge, root } = matrixFixture(t, 1);
  assert.equal(shard(1).status, 0);
  const file = path.join(root, 'parts/mutation-shard-1/result.json');
  const part = JSON.parse(fs.readFileSync(file, 'utf8'));
  const survivors = Array.from({ length: 1000 }, (_, i) => ({
    ...mutant(1, 'Survived'),
    replacement: 'replacement ' + i,
  }));
  const pass = report(...survivors);
  pass.files['src/app/a/x.ts'].source = 'x'.repeat(5000);
  part.passes = [[pass, pass]];
  fs.writeFileSync(file, JSON.stringify(part));
  assert.equal(merge().status, 1);
  const read = (name) => fs.readFileSync(path.join(root, '.mutation-gate', name), 'utf8');
  const summary = read('summary.md');
  assert.ok(summary.length <= 60000, String(summary.length));
  const full = read('full.md');
  const rows = (text) => text.split('\n').filter((line) => line.startsWith('| `'));
  const shown = rows(summary);
  assert.equal(rows(full).length, 1000);
  assert.match(full, /replacement 999/);
  assert.match(summary, /## Mutation gate: FAIL[\s\S]*1000 of 1000 known mutants tested/);
  assert.ok(shown.length > 0 && shown.length < 1000);
  assert.deepEqual(shown, rows(full).slice(0, shown.length));
  assert.ok(summary.includes(1000 - shown.length + ' rows omitted'));
  assert.match(summary, /`mutation-report`/);
});

test('a complete merge scores mutants together, passes at 80% and fails just above it', (t) => {
  const { shard, merge, root } = matrixFixture(t, 25);
  for (const id of [2, 1]) {
    const run = shard(id, { FAKE_SURVIVE: '1', MUTATION_MAX_LINES: '24' });
    assert.equal(run.status, 0, run.stderr);
    assert.doesNotMatch(run.stdout, /Mutation gate:/);
  }
  const result = merge({ MUTATION_MAX_LINES: '24' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /split the pull request/i);
  assert.match(result.stdout, /25 of 25 changed lines tested.*25 of 25 known mutants tested/);
  assert.match(result.stdout, /Mutation score: 80%/);
  assert.match(result.stdout, /Surviving mutants \(5\)/);
  for (const line of [5, 10, 15, 20, 25]) assert.ok(result.stdout.includes('x.ts:' + line + '`'));
  const calls = readLog(root, 'stryker-calls.json');
  assert.deepEqual(
    calls.filter((c) => c.coverageAnalysis === 'all').map((c) => c.mutate),
    [
      ['src/app/a/x.ts:15:0-15:4', 'src/app/a/x.ts:20:0-20:4', 'src/app/a/x.ts:25:0-25:4'],
      [
        'src/app/a/x.ts:2:0-2:4',
        'src/app/a/x.ts:3:0-3:4',
        'src/app/a/x.ts:5:0-5:4',
        'src/app/a/x.ts:10:0-10:4',
      ],
    ],
  );
  const tested = readLog(root, 'tested.jsonl');
  assert.deepEqual(tested[2], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  assert.deepEqual(tested[3], [2, 3, 5, 10]);
  const failed = merge({ MUTATION_THRESHOLD: '80.01' });
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /below the 80.01% threshold/);
});

test('merge rejects an artifact from a different base or line plan', (t) => {
  const { root, shard, merge } = matrixFixture(t, 30);
  for (const id of [1, 2]) assert.equal(shard(id).status, 0);
  const file = path.join(root, 'parts/mutation-shard-1/result.json');
  const part = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const mismatch of [{ base: 'stale' }, { files: { 'src/app/a/x.ts': [[1, 14]] } }]) {
    fs.writeFileSync(file, JSON.stringify({ ...part, ...mismatch }));
    const result = merge();
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /15 of 30 changed lines tested, 15 of 15 known mutants tested/);
    assert.match(result.stdout, /Shard 1 missing: src\/app\/a\/x\.ts:1-15/);
  }
});

test('merge fails on a failed matrix even when every artifact reports success', (t) => {
  const { shard, merge } = matrixFixture(t, 30);
  for (const id of [1, 2]) assert.equal(shard(id).status, 0);
  assert.equal(merge({ SHARD_RESULT: 'success' }).status, 0);
  const result = merge({ SHARD_RESULT: 'failure' });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /30 of 30 changed lines tested, 30 of 30 known mutants tested/);
  assert.match(result.stdout, /Stryker failed before it produced a report/);
});

test('merge applies a last-line equivalent once after rerunning both matches in the next shard', (t) => {
  const { root, shard, merge } = matrixFixture(t, 25);
  const source =
    'x();\n'.repeat(12) +
    '// mutation-gate equivalent `a - b`: b is zero\n' +
    'a + b;\na + b;\n' +
    'x();\n'.repeat(10);
  fs.writeFileSync(path.join(root, 'src/app/a/x.ts'), source);
  for (const id of [1, 2]) assert.equal(shard(id).status, 0);
  const result = merge();
  assert.equal(result.status, 0, result.stdout);
  assert.deepEqual(readLog(root, 'tested.jsonl').at(-1), [14, 15]);
  assert.match(result.stdout, /25 of 25 changed lines tested, 24 of 25 known mutants tested/);
  assert.match(result.stdout, /23 killed, 0 timed out, 1 survived, 0 no coverage; 1 excused/);
  assert.match(result.stdout, /x\.ts:14`.*equivalent: b is zero/);
  assert.match(result.stdout, /x\.ts:15`.*Survived/);

  // A comment must never hide a missed rerun, even if the score would pass.
  const file = path.join(root, 'parts/mutation-shard-2/result.json');
  const part = JSON.parse(fs.readFileSync(file, 'utf8'));
  part.passes[0][1].files['src/app/a/x.ts'].mutants.shift();
  fs.writeFileSync(file, JSON.stringify(part));
  const missed = merge();
  assert.equal(missed.status, 1, missed.stdout);
  assert.match(missed.stdout, /Pass 2 did not run 1 mutant.*x\.ts:14:1/);
});

test('a missing shard leaves the other shard scored and names the full gap', (t) => {
  const { shard, merge } = matrixFixture(t, 30);
  assert.equal(shard(2).status, 0);
  const result = merge();
  assert.equal(result.status, 1);
  assert.match(result.stdout, /15 of 30 changed lines tested.*15 of 15 known mutants tested/);
  assert.match(result.stdout, /partly measured/i);
  assert.match(result.stdout, /missing/i);
  assert.match(result.stdout, /x\.ts:1-15/);
  assert.match(result.stdout, /Mutation score: 100%/);
});

for (const [flag, reason] of [
  ['FAKE_STALL', /timeout/i],
  ['FAKE_CRASH', /failed/i],
]) {
  test(flag + ' in batch two keeps batch one and the other shard, even at a passing score', (t) => {
    const { shard, merge } = matrixFixture(t, 240);
    const partial = shard(2, { [flag]: '1', MUTATION_TIMEOUT_MIN: '0.2' });
    assert.equal(partial.status, 1);
    assert.equal(shard(1).status, 0);
    assert.equal(shard(3).status, 0);
    const result = merge();
    assert.equal(result.status, 1);
    assert.match(result.stdout, /200 of 240 changed lines tested.*200 of 200 known mutants tested/);
    assert.match(result.stdout, /Mutation score: 100%/);
    assert.match(result.stdout, /partly measured/i);
    assert.match(result.stdout, reason);
    assert.match(result.stdout, /x\.ts:121-160/);
    assert.doesNotMatch(result.stdout, /nothing was measured/i);
  });
}

test('20 reruns share one start and a timeout at 21 keeps the finished half', (t) => {
  const { root, shard, merge } = matrixFixture(t, 63);
  assert.equal(shard(1, { FAKE_RERUN_COUNT: '20' }).status, 0);
  assert.deepEqual(
    readLog(root, 'tested.jsonl').map((lines) => lines.length),
    [21, 20],
  );
  const partial = shard(1, {
    FAKE_RERUN_COUNT: '21',
    FAKE_STALL_ON: '21',
    MUTATION_TIMEOUT_MIN: '0.2',
  });
  assert.equal(partial.status, 1);
  for (const id of [2, 3]) assert.equal(shard(id).status, 0);
  const result = merge();
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /Stryker timeout/);
  assert.match(result.stdout, /53 of 63 changed lines tested, 63 of 63 known mutants tested/);
  assert.match(result.stdout, /53 killed, 0 timed out, 0 survived, 10 no coverage/);
  assert.deepEqual(
    [...result.stdout.matchAll(/Pass 2: src\/app\/a\/x\.ts:(\d+):1-/g)].map((m) => Number(m[1])),
    [12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
  );
  assert.doesNotMatch(result.stdout, /fault in tools/);
});

test('a failed combined rerun names pending spans from both completed batches', (t) => {
  const { shard, merge } = matrixFixture(t, 240);
  assert.equal(shard(1, { FAKE_SURVIVE: '1', FAKE_PASS2_FAILS: '1' }).status, 1);
  assert.equal(shard(2).status, 0);
  assert.equal(shard(3).status, 0);
  const result = merge();
  assert.equal(result.status, 1);
  assert.match(result.stdout, /222 of 240 changed lines tested.*239 of 240 known mutants tested/);
  assert.match(result.stdout, /Pass 2: src\/app\/a\/x\.ts:2:1-2:5/);
  assert.match(result.stdout, /Pass 2: src\/app\/a\/x\.ts:80:1-80:5/);
  assert.match(result.stdout, /Surviving mutants \(17\)/);
});

test('a failed rerun keeps pass 1 survivors and names pending static and survivor spans', (t) => {
  const { shard, merge } = matrixFixture(t, 10);
  assert.equal(shard(1, { FAKE_PASS2_FAILS: '1' }).status, 1);
  const result = merge();
  assert.equal(result.status, 1);
  assert.match(result.stdout, /8 of 10 changed lines tested.*9 of 10 known mutants tested/);
  assert.match(result.stdout, /Mutation score: 88.88%/);
  assert.match(result.stdout, /0 excused/);
  assert.match(result.stdout, /x\.ts:2:1-2:5/);
  assert.match(result.stdout, /x\.ts:3:1-3:5/);
  assert.match(result.stdout, /Surviving mutants \(1\)/);
});

test('workflow wires the numeric matrix, shard artifacts and single writable comment job', () => {
  const { jobs, permissions } = require('js-yaml').load(
    fs.readFileSync(path.join(__dirname, '../../.github/workflows/mutation.yml'), 'utf8'),
  );
  assert.deepEqual(permissions, { contents: 'read' });
  assert.deepEqual(Object.keys(jobs), ['plan', 'shard', 'mutation', 'comment']);
  assert.deepEqual(jobs.shard.needs, 'plan');
  assert.deepEqual(jobs.mutation.needs, ['plan', 'shard']);
  assert.equal(jobs.comment.needs, 'mutation');
  assert.deepEqual(
    Object.keys(jobs).filter((k) => jobs[k].permissions),
    ['comment'],
  );
  assert.deepEqual(jobs.comment.permissions, { 'pull-requests': 'write' });
  assert.equal(jobs.plan.outputs.shards, '${{ steps.matrix.outputs.shards }}');
  assert.match(jobs.plan.steps.find((s) => s.id === 'matrix').run, /--matrix/);
  assert.equal(jobs.shard.strategy.matrix.shard, '${{ fromJSON(needs.plan.outputs.shards) }}');
  assert.equal(jobs.shard.strategy['fail-fast'], false);
  assert.match(jobs.mutation.if, /!cancelled\(\)/);
  const artifact = (job, action) =>
    jobs[job].steps.find((s) => s.uses?.startsWith('actions/' + action + '-artifact@')).with;
  assert.equal(artifact('shard', 'upload').name, 'mutation-shard-${{ matrix.shard }}');
  assert.equal(artifact('mutation', 'download').pattern, 'mutation-shard-*');
  assert.equal(artifact('mutation', 'upload').name, 'mutation-report');
  assert.equal(artifact('comment', 'download').name, 'mutation-report');
});
