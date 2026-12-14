#!/usr/bin/env node
//
// The mutation gate: StrykerJS on the lines this change adds or edits, and a verdict.
//
//   node tools/mutation/gate.js [--base origin/master] [--out .mutation-gate]
//
// CI runs it on every pull request (.github/workflows/mutation.yml); run the same command
// before you push. It writes <out>/summary.md (the PR comment) and exits 1 when the gate fails.
//
// Two passes, because per-test coverage under-counts here. With `coverageAnalysis: perTest`
// StrykerJS runs only the specs it saw cover a mutant, and it misses specs that reach the code
// through async work or a store subscription, so it reports Survived for mutants those specs
// kill. Pass 1 runs perTest over every changed line (fast). Pass 2 reruns only the lines with
// a mutant pass 1 did not kill, with `coverageAnalysis: all`, so every spec sees each mutant.
// A mutant either pass kills counts as killed.
//
// Settings (environment, so the workflow states them where a reviewer sees them):
//   MUTATION_THRESHOLD    lowest passing score of the changed code, in percent (80)
//   MUTATION_MAX_LINES    most changed source lines the gate will run on (400)
//   MUTATION_TIMEOUT_MIN  budget for both Stryker passes together, in minutes (15)
//   MUTATION_BROWSER      Karma launcher (ChromeHeadless; CI uses ChromeHeadlessNoSandbox)
//   MUTATION_CONCURRENCY  Stryker workers (2)

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { changedLines, mergeRanges } = require('./changed-lines');
const { evaluate, annotations, collectMutants } = require('./mutation-report');

const ROOT = path.join(__dirname, '..', '..');
const SOURCE = /^src\/.*\.ts$/;
// Specs test other things; declarations, environments and the bootstrap have nothing to kill.
const NOT_SOURCE = /\.spec\.ts$|\.d\.ts$|^src\/environments\/|^src\/main\.ts$|^src\/test\.ts$/;

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const env = (name, fallback) => Number(process.env[name] || fallback);

const threshold = env('MUTATION_THRESHOLD', 80);
const maxLines = env('MUTATION_MAX_LINES', 400);
const timeoutMinutes = env('MUTATION_TIMEOUT_MIN', 15);
const browser = process.env.MUTATION_BROWSER || 'ChromeHeadless';
const concurrency = env('MUTATION_CONCURRENCY', 2);
const out = path.resolve(ROOT, opt('out', '.mutation-gate'));
const deadline = Date.now() + timeoutMinutes * 60_000;

/** `src/x.ts:3-9,src/x.ts:20-20`: StrykerJS takes line ranges, one file per range. */
function mutateSpecs(files) {
  return Object.entries(files).flatMap(([file, ranges]) =>
    ranges.map(([a, b]) => `${file}:${a}-${b}`),
  );
}

/** One StrykerJS run over `files` ({ path: ranges }). Returns 'ok', 'timeout' or 'failed'. */
function runStryker(name, files, coverageAnalysis) {
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'stryker.config.json'), 'utf8'));
  delete base.$schema;
  const reportFile = path.join(out, `${name}.json`);
  const config = {
    ...base,
    mutate: mutateSpecs(files),
    coverageAnalysis,
    concurrency,
    karma: {
      ...base.karma,
      config: {
        ...base.karma?.config,
        browsers: [browser],
        // Instrumented code runs slower. An async spec (image encoding in prepareImage) passed
        // Jasmine's 5 s default in one CI run and missed it in the next, which failed Stryker's
        // initial run and so the gate. A real hang still fails, at 20 s.
        client: { jasmine: { timeoutInterval: 20_000 } },
      },
    },
    reporters: ['progress', 'json'],
    jsonReporter: { fileName: reportFile },
    incremental: false,
  };
  const configFile = path.join(out, `${name}.config.json`);
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2));

  const remaining = deadline - Date.now();
  if (remaining <= 0) return 'timeout';
  // The package's exports map hides bin/, so name the file rather than resolve it.
  const stryker = path.join(ROOT, 'node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js');
  const run = spawnSync(process.execPath, [stryker, 'run', configFile], {
    cwd: ROOT,
    stdio: 'inherit',
    timeout: remaining,
    killSignal: 'SIGKILL',
  });
  if (run.error?.code === 'ETIMEDOUT') return 'timeout';
  return run.status === 0 && fs.existsSync(reportFile) ? 'ok' : 'failed';
}

/** The lines of every mutant pass 1 left alive, as { path: ranges }. */
function survivorLines(report, changedFiles) {
  const alive = collectMutants([report], changedFiles).filter(
    (m) => m.status === 'Survived' || m.status === 'NoCoverage',
  );
  const files = {};
  for (const m of alive) (files[m.path] ||= []).push([m.line, m.endLine]);
  for (const file of Object.keys(files)) files[file] = mergeRanges(files[file]);
  return files;
}

function main() {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const changed = changedLines({
    base: opt('base', 'origin/master'),
    include: SOURCE,
    exclude: NOT_SOURCE,
    cwd: ROOT,
  });
  fs.writeFileSync(path.join(out, 'changed-lines.json'), JSON.stringify(changed, null, 2));

  const reports = [];
  let runner = 'ok';
  if (changed.lineCount === 0) runner = 'none';
  else if (changed.lineCount > maxLines) runner = 'too-large';
  else {
    runner = runStryker('pass1-per-test', changed.files, 'perTest');
    if (runner === 'ok') {
      reports.push(JSON.parse(fs.readFileSync(path.join(out, 'pass1-per-test.json'), 'utf8')));
      const again = survivorLines(reports[0], changed.files);
      if (Object.keys(again).length) {
        console.log(
          `\nmutation gate: pass 2 reruns ${Object.keys(again).length} file(s) with coverageAnalysis "all"\n`,
        );
        runner = runStryker('pass2-all-tests', again, 'all');
        if (runner === 'ok')
          reports.push(JSON.parse(fs.readFileSync(path.join(out, 'pass2-all-tests.json'), 'utf8')));
      }
    }
  }

  const readSource = (file) => {
    const full = path.join(ROOT, file);
    return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
  };
  const result = evaluate({
    changed,
    reports,
    threshold,
    maxLines,
    timeoutMinutes,
    runner,
    readSource,
  });
  fs.writeFileSync(path.join(out, 'summary.md'), result.markdown);
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, result.markdown);
  if (process.env.GITHUB_ACTIONS) annotations(result).forEach((a) => console.log(a));
  console.log('\n' + result.markdown);
  process.exit(result.pass ? 0 : 1);
}

if (require.main === module) main();
module.exports = { mutateSpecs, survivorLines };
