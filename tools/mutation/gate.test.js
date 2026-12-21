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
const { mutateSpecs, specGlob, strykerConfig, survivorLines } = require('./gate');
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
const lines = config.mutate.flatMap((span) => {
  const [, from, to] = /^[^:]+:(\\d+(?::\\d+)?)-(\\d+(?::\\d+)?)$/.exec(span);
  const [first, last] = [from, to].map((n) => Number(n.split(':')[0]));
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
});
const mutants = lines.map((line) => {
  const pass1 = config.coverageAnalysis === 'perTest';
  const skipped = pass1 && line === 2 && config.ignoreStatic === true;
  const status = pass1 && line === 3 ? 'NoCoverage' : skipped ? 'Ignored' : 'Killed';
  const statusReason = skipped ? 'Static mutant (and "ignoreStatic" was enabled)' : undefined;
  return { id: String(line), mutatorName: 'ArithmeticOperator', replacement: line + ' * 2',
    location: { start: { line, column: 1 }, end: { line, column: 5 } }, status, statusReason };
});
fs.writeFileSync(config.jsonReporter.fileName, JSON.stringify({ schemaVersion: '1',
  thresholds: { high: 80, low: 60 }, files: { 'src/app/a/x.ts': { language: 'typescript', source: '', mutants } } }));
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
  for (const file of ['gate.js', 'changed-lines.js', 'mutation-report.js'])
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

test('--plan says when CI will refuse a change over MUTATION_MAX_LINES', (t) => {
  const { gate } = fixtureRepo(t);
  const run = gate(['--plan', '--base', 'HEAD'], { MUTATION_MAX_LINES: '1' });
  assert.match(
    run.stdout,
    /CI refuses this change: 2 lines is over MUTATION_MAX_LINES \(1\)\. Split the pull request, or raise the cap in the workflow and say why\./,
  );
  assert.doesNotMatch(
    gate(['--plan', '--base', 'HEAD'], { MUTATION_MAX_LINES: '2' }).stdout,
    /CI refuses/,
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

// The span format is StrykerJS's, so it is checked against StrykerJS itself: a real pass 1 report
// gives the columns, and a real pass 2 run shows which mutants each span selects. The command
// runner stands in for Karma; the spec only has to kill some mutants and spare others.
test(
  'real StrykerJS: each pass 2 span runs its own mutant, and not a killed one beside it',
  { timeout: 180_000 },
  (t) => {
    const stryker = path.join(
      __dirname,
      '..',
      '..',
      'node_modules',
      '@stryker-mutator',
      'core',
      'bin',
      'stryker.js',
    );
    assert.ok(fs.existsSync(stryker), 'StrykerJS is installed (npm ci)');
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
      const result = spawnSync(process.execPath, [stryker, 'run', `${name}.config.json`], {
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
