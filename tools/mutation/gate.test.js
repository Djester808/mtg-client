//   node --test tools/mutation/gate.test.js

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { mutateSpecs, specGlob, strykerConfig, survivorLines } = require('./gate');

test('names each changed range as one StrykerJS file:first-last line range', () => {
  assert.deepEqual(
    mutateSpecs({
      'src/a.ts': [
        [3, 9],
        [20, 20],
      ],
      'src/b.ts': [[1, 2]],
    }),
    ['src/a.ts:3-9', 'src/a.ts:20-20', 'src/b.ts:1-2'],
  );
});

test('reruns the full lines of every mutant pass 1 left alive, and nothing it killed', () => {
  const at = (start, end, status) => ({
    mutatorName: 'X',
    replacement: String(start) + status,
    location: { start: { line: start, column: 1 }, end: { line: end, column: 2 } },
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
          at(9, 9, 'Survived'),
          at(12, 12, 'NoCoverage'),
          at(30, 30, 'Survived'),
        ],
      },
    },
  };
  assert.deepEqual(survivorLines(report, { 'src/a.ts': [[1, 20]] }), {
    'src/a.ts': [
      [2, 4],
      [9, 9],
      [12, 12],
    ],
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

/** A throwaway repository with the gate in it, one committed source file, then an edit to it. */
function fixtureRepo(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-plan-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...a) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: root });
  fs.mkdirSync(path.join(root, 'tools', 'mutation'), { recursive: true });
  for (const file of ['gate.js', 'changed-lines.js', 'mutation-report.js'])
    fs.copyFileSync(path.join(__dirname, file), path.join(root, 'tools', 'mutation', file));
  fs.writeFileSync(path.join(root, 'stryker.config.json'), JSON.stringify(BASE));
  fs.mkdirSync(path.join(root, 'src', 'app', 'a'), { recursive: true });
  const source = path.join(root, 'src', 'app', 'a', 'x.ts');
  fs.writeFileSync(source, 'export const a = 1;\nexport const b = 2;\nexport const c = 3;\n');
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'base');
  fs.writeFileSync(source, 'export const a = 1;\nexport const b = 20;\nexport const c = 30;\n');
  const gate = (...a) =>
    spawnSync(process.execPath, ['tools/mutation/gate.js', ...a], { cwd: root, encoding: 'utf8' });
  return { root, gate };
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
  const { root, gate } = fixtureRepo(t);
  const run = gate('--plan', '--base', 'HEAD');
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^ {2}src\/app\/a\/x\.ts:2-3$/m);
  assert.match(
    run.stdout,
    /^ {2}node node_modules\/@stryker-mutator\/core\/bin\/stryker\.js run \.mutation-gate\/pass1-per-test\.config\.json$/m,
  );
  const config = JSON.parse(
    fs.readFileSync(path.join(root, '.mutation-gate', 'pass1-per-test.config.json'), 'utf8'),
  );
  assert.deepEqual(config.mutate, ['src/app/a/x.ts:2-3']);
  assert.equal(config.karma.ngConfig.testArguments.include, 'src/app/a/**/*.spec.ts');
  assert.equal(config.ignoreStatic, true);
});

test('--plan names an --out folder outside the repository by its absolute path', (t) => {
  const { gate } = fixtureRepo(t);
  const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-out-'));
  t.after(() => fs.rmSync(elsewhere, { recursive: true, force: true }));
  const run = gate('--plan', '--base', 'HEAD', '--out', elsewhere);
  const slashed = elsewhere.split(path.sep).join('/');
  assert.ok(
    run.stdout.includes(`stryker.js run ${slashed}/pass1-per-test.config.json\n`),
    run.stdout,
  );
});

test('--plan takes a spec glob from --specs', (t) => {
  const { root, gate } = fixtureRepo(t);
  gate('--plan', '--base', 'HEAD', '--specs', 'src/**/*.spec.ts');
  const config = JSON.parse(
    fs.readFileSync(path.join(root, '.mutation-gate', 'pass1-per-test.config.json'), 'utf8'),
  );
  assert.equal(config.karma.ngConfig.testArguments.include, 'src/**/*.spec.ts');
});

test('--score writes pass 2 for the lines pass 1 left alive, then scores both passes as CI does', (t) => {
  const { root, gate } = fixtureRepo(t);
  const out = path.join(root, '.mutation-gate');
  gate('--plan', '--base', 'HEAD');
  fs.writeFileSync(
    path.join(out, 'pass1-per-test.json'),
    JSON.stringify(report(mutant(2, 'Killed'), mutant(3, 'NoCoverage'))),
  );

  const first = gate('--score');
  assert.equal(first.status, 1);
  assert.match(first.stdout, /stryker\.js run \.mutation-gate\/pass2-all-tests\.config\.json/);
  assert.match(first.stdout, /Mutation score: 50%/);
  const pass2 = JSON.parse(fs.readFileSync(path.join(out, 'pass2-all-tests.config.json'), 'utf8'));
  assert.deepEqual(pass2.mutate, ['src/app/a/x.ts:3-3']);
  assert.equal(pass2.coverageAnalysis, 'all');
  assert.equal(pass2.karma.ngConfig.testArguments.include, 'src/app/a/**/*.spec.ts');

  fs.writeFileSync(
    path.join(out, 'pass2-all-tests.json'),
    JSON.stringify(report(mutant(3, 'Killed'))),
  );
  const second = gate('--score');
  assert.equal(second.status, 0, second.stdout);
  assert.match(second.stdout, /Mutation score: 100%/);
  assert.doesNotMatch(second.stdout, /pass2-all-tests\.config\.json/);
});

test('--score without a plan report says to run the plan', (t) => {
  const { gate } = fixtureRepo(t);
  const run = gate('--score');
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Run --plan/);
});
