#!/usr/bin/env node
//
// The mutation gate: StrykerJS on the lines this change adds or edits, and a verdict.
//
//   node tools/mutation/gate.js [--base origin/master] [--out .mutation-gate]
//
// CI runs it on every pull request (.github/workflows/mutation.yml). It writes <out>/summary.md
// (the PR comment) and exits 1 when the gate fails. Do not run it locally: it runs every spec,
// and that takes hours on this machine. Run the plan instead:
//
//   node tools/mutation/gate.js --plan [--base origin/master] [--specs "<one glob>"]
//
// --plan runs nothing. It prints the spans CI will mutate, writes CI's pass 1 config to
// <out>/pass1-per-test.config.json with the specs limited to one glob string (by default every
// spec in the changed files' folders), and prints the command that runs it. Then
//
//   node tools/mutation/gate.js --score [--out .mutation-gate]
//
// scores the plan's reports with CI's arithmetic. When pass 1 left a mutant alive and pass 2 has
// not run yet, it also writes CI's pass 2 config for those mutants and prints its command; run
// that, then --score again. A spec outside the glob can kill a mutant in CI, so a local score is
// never above CI's.
//
// Two passes, because per-test coverage under-counts here. With `coverageAnalysis: perTest`
// StrykerJS runs only the specs it saw cover a mutant, and it misses specs that reach the code
// through async work or a store subscription, so it reports Survived for mutants those specs
// kill. Pass 1 runs perTest over every changed line (fast). Pass 2 reruns only the mutants pass 1
// did not kill, each named by its own line and column span, with `coverageAnalysis: all`, so
// every spec sees each mutant. Naming whole lines would rerun the mutants pass 1 killed on a
// shared line against every spec, which is what outran the budget on a widely used directive
// (MtgEngine#655). A mutant either pass kills counts as killed. Pass 2 must run every mutant it
// was given: one it does not run was never measured with every spec, and the gate fails.
//
// Pass 1 sets `ignoreStatic`. A static mutant is one only module loading runs (a top-level
// constant, say): no spec covers it, so StrykerJS would reload Karma and rerun every spec for it
// in the middle of pass 1. With the option, pass 1 marks it Ignored and moves on, and pass 2
// reruns its span with every spec, as it does a survivor's. It is measured, never excused: a
// top-level constant a function reads is as killable as the function. StrykerJS accepts the
// option only with perTest coverage, so pass 2 (coverageAnalysis "all") runs without it.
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
const { changedLines } = require('./changed-lines');
const { evaluate, annotations, collectMutants } = require('./mutation-report');

const ROOT = path.join(__dirname, '..', '..');
const SOURCE = /^src\/.*\.ts$/;
// Specs test other things; declarations, environments and the bootstrap have nothing to kill.
const NOT_SOURCE = /\.spec\.ts$|\.d\.ts$|^src\/environments\/|^src\/main\.ts$|^src\/test\.ts$/;
// The package's exports map hides bin/, so name the file rather than resolve it.
const STRYKER_BIN = 'node_modules/@stryker-mutator/core/bin/stryker.js';
const PASS1 = 'pass1-per-test';
const PASS2 = 'pass2-all-tests';
// StrykerJS's reason for a static mutant it skipped because `ignoreStatic` was on.
const STATIC_SKIPPED = /^Static mutant\b/;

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

/**
 * `src/x.ts:3-9`, one per range. A range of two numbers is a line range. A range of four
 * (first line, first column, last line, last column) is one StrykerJS span, which pass 2 uses to
 * name a single mutant instead of every mutant on its lines. Its columns are StrykerJS's own:
 * see `survivorLines`.
 */
function mutateSpecs(files) {
  return Object.entries(files).flatMap(([file, ranges]) =>
    ranges.map((r) =>
      r.length === 4 ? `${file}:${r[0]}:${r[1]}-${r[2]}:${r[3]}` : `${file}:${r[0]}-${r[1]}`,
    ),
  );
}

/**
 * One glob string for every spec in the changed files' folders and below. Karma's `include`
 * takes a single string (a list is rejected), so several folders become one brace set after
 * their common parent. The parent must lead: the Angular builder strips a leading `src/` and
 * globs from inside src/, so a pattern that opens with a brace matches no spec at all.
 */
function specGlob(files) {
  const dirs = [...new Set(Object.keys(files).map((file) => path.posix.dirname(file)))].sort();
  const kept = dirs.filter((dir) => !dirs.some((other) => dir.startsWith(other + '/')));
  if (kept.length === 1) return `${kept[0]}/**/*.spec.ts`;
  const split = kept.map((dir) => dir.split('/'));
  let common = 0;
  while (split.every((parts) => parts[common] === split[0][common])) common++;
  const parent = split[0].slice(0, common).join('/');
  const rest = split.map((parts) => parts.slice(common).join('/'));
  return `${parent}/{${rest.join(',')}}/**/*.spec.ts`;
}

/**
 * The StrykerJS config of one pass. The gate and the plan both build it here, so a local run
 * is CI's run. `specs` (one glob string) limits the Karma run; CI leaves it out and runs all.
 */
function strykerConfig({ base, files, coverageAnalysis, reportFile, specs }) {
  const { $schema, ...rest } = base;
  const karma = {
    ...rest.karma,
    config: {
      ...rest.karma?.config,
      browsers: [browser],
      // Instrumented code runs slower. An async spec (image encoding in prepareImage) passed
      // Jasmine's 5 s default in one CI run and missed it in the next, which failed Stryker's
      // initial run and so the gate. A real hang still fails, at 20 s.
      client: { jasmine: { timeoutInterval: 20_000 } },
    },
  };
  if (specs) {
    const ngConfig = rest.karma?.ngConfig ?? {};
    karma.ngConfig = {
      ...ngConfig,
      testArguments: { ...ngConfig.testArguments, include: specs },
    };
  }
  return {
    ...rest,
    mutate: mutateSpecs(files),
    coverageAnalysis,
    // StrykerJS rejects ignoreStatic with any other coverage analysis.
    ...(coverageAnalysis === 'perTest' ? { ignoreStatic: true } : {}),
    concurrency,
    karma,
    reporters: ['progress', 'json'],
    jsonReporter: { fileName: reportFile },
    incremental: false,
  };
}

/** Writes the config of pass `name` into `out`. Returns the config and report file paths. */
function writeConfig(name, files, coverageAnalysis, specs) {
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'stryker.config.json'), 'utf8'));
  const reportFile = path.join(out, `${name}.json`);
  const configFile = path.join(out, `${name}.config.json`);
  const config = strykerConfig({ base, files, coverageAnalysis, reportFile, specs });
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
  return { configFile, reportFile };
}

/** One StrykerJS run over `files` ({ path: ranges }). Returns 'ok', 'timeout' or 'failed'. */
function runStryker(name, files, coverageAnalysis) {
  const { configFile, reportFile } = writeConfig(name, files, coverageAnalysis);
  const remaining = deadline - Date.now();
  if (remaining <= 0) return 'timeout';
  const run = spawnSync(process.execPath, [path.join(ROOT, STRYKER_BIN), 'run', configFile], {
    cwd: ROOT,
    stdio: 'inherit',
    timeout: remaining,
    killSignal: 'SIGKILL',
  });
  if (run.error?.code === 'ETIMEDOUT') return 'timeout';
  return run.status === 0 && fs.existsSync(reportFile) ? 'ok' : 'failed';
}

/**
 * The spans pass 2 reruns, as { path: spans }, one [line, column, endLine, endColumn] per mutant:
 * every mutant pass 1 left alive, and every static mutant pass 1 skipped under `ignoreStatic`.
 * A static mutant can still change what a spec sees (a top-level constant a function reads), so
 * it is measured, never excused. A mutant pass 1 killed is not rerun: pass 2 runs every spec
 * against each mutant it is given, and rerunning the killed ones on a shared line is what ran
 * the gate past its budget (#655). StrykerJS also takes in any mutant nested inside a span.
 *
 * The report counts columns from 1 (the mutation-testing-elements schema); a `mutate` span counts
 * them from 0, as Babel does. StrykerJS 10.1.1 subtracts 1 from a span's lines but passes its
 * columns through, and runs a mutant only when the span holds it whole (core
 * fs/project-reader.js, instrumenter toBabelLineNumber and locationIncluded). A span copied from
 * the report sits one column right of its own mutant and selects nothing, so 1 comes off both.
 */
function survivorLines(report, changedFiles) {
  const files = {};
  for (const m of aliveAfterPass1(report, changedFiles)) {
    const span = [m.line, m.column - 1, m.endLine, m.endColumn - 1];
    const spans = (files[m.path] ||= []);
    if (!spans.some((s) => s.join() === span.join())) spans.push(span);
  }
  return files;
}

/** Every mutant pass 1 left alive or skipped as static: the mutants pass 2 must run. */
function aliveAfterPass1(report, changedFiles) {
  return collectMutants([report], changedFiles).filter(
    (m) =>
      m.status === 'Survived' ||
      m.status === 'NoCoverage' ||
      (m.status === 'Ignored' && STATIC_SKIPPED.test(m.reason)),
  );
}

/**
 * The mutants pass 1 left for pass 2 that pass 2 did not run. StrykerJS exits 0 with an empty
 * report when no span selects a mutant, so a span that misses would otherwise pass silently and
 * leave pass 1's false survivors standing.
 */
function notRerun(pass1, pass2, changedFiles) {
  const key = (m) =>
    [m.path, m.mutator, m.replacement, m.line, m.column, m.endLine, m.endColumn].join('|');
  const ran = new Set(collectMutants([pass2], changedFiles).map(key));
  return aliveAfterPass1(pass1, changedFiles).filter((m) => !ran.has(key(m)));
}

/** The command that runs one config, from the repository root; an outside --out stays absolute. */
function strykerCommand(configFile) {
  const rel = path.relative(ROOT, configFile);
  const shown = (rel.startsWith('..') ? configFile : rel).split(path.sep).join('/');
  return `node ${STRYKER_BIN} run ${shown}`;
}

const readSource = (file) => {
  const full = path.join(ROOT, file);
  return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
};
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function freshOut() {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
}

function changedSource() {
  return changedLines({
    base: opt('base', 'origin/master'),
    include: SOURCE,
    exclude: NOT_SOURCE,
    cwd: ROOT,
  });
}

/** --plan: the spans CI mutates, CI's pass 1 config limited to one spec glob, and its command. */
function plan() {
  freshOut();
  const changed = changedSource();
  fs.writeFileSync(path.join(out, 'changed-lines.json'), JSON.stringify(changed, null, 2));
  console.log(
    `mutation plan: ${changed.lineCount} changed source line(s) against ${changed.base.slice(0, 7)}`,
  );
  if (changed.lineCount === 0) {
    console.log('Nothing to mutate. CI reports "No changed source lines to mutate."');
    return 0;
  }
  console.log('\nSpans CI mutates:');
  for (const span of mutateSpecs(changed.files)) console.log(`  ${span}`);
  if (changed.lineCount > maxLines)
    console.log(
      `\nCI refuses this change: ${changed.lineCount} lines is over MUTATION_MAX_LINES (${maxLines}). ` +
        'Split the pull request, or raise the cap in the workflow and say why.',
    );
  const specs = opt('specs', specGlob(changed.files));
  const { configFile } = writeConfig(PASS1, changed.files, 'perTest', specs);
  console.log(`\nSpecs: ${specs}`);
  console.log(`Config: ${configFile}`);
  console.log(`\nRun from ${ROOT}:\n  ${strykerCommand(configFile)}`);
  console.log(`Then:\n  node tools/mutation/gate.js --score${outArg()}`);
  return 0;
}

/**
 * --score: the gate's verdict over the plan's reports. When pass 1 left mutants alive and
 * pass 2 has not run, writes pass 2's config and prints its command first.
 */
function score() {
  const changedFile = path.join(out, 'changed-lines.json');
  const pass1 = path.join(out, `${PASS1}.json`);
  if (!fs.existsSync(changedFile) || !fs.existsSync(pass1)) {
    console.log(`No plan report in ${out}. Run --plan, then the command it prints.`);
    return 1;
  }
  const changed = readJson(changedFile);
  const reports = [readJson(pass1)];
  const pass2 = path.join(out, `${PASS2}.json`);
  let pending = false;
  let missed = [];
  if (fs.existsSync(pass2)) {
    reports.push(readJson(pass2));
    missed = notRerun(reports[0], reports[1], changed.files);
  } else {
    const again = survivorLines(reports[0], changed.files);
    pending = Object.keys(again).length > 0;
    if (pending) {
      const pass1Config = readJson(path.join(out, `${PASS1}.config.json`));
      const specs = pass1Config.karma.ngConfig.testArguments.include;
      const { configFile } = writeConfig(PASS2, again, 'all', specs);
      console.log(
        `Pass 1 left mutants alive or skipped static ones. CI reruns those mutants with coverageAnalysis "all". Run from ${ROOT}:\n` +
          `  ${strykerCommand(configFile)}\n` +
          `Then --score again. Pass 1 alone scores (not CI's verdict until pass 2 has run):\n`,
      );
    }
  }
  const result = evaluate({
    changed,
    reports,
    threshold,
    maxLines,
    timeoutMinutes,
    runner: 'ok',
    readSource,
    notRerun: missed,
  });
  console.log(result.markdown);
  // Until pass 2 has run, a pass here is not CI's: a skipped static mutant is still unmeasured.
  return result.pass && !pending ? 0 : 1;
}

const outArg = () => (opt('out') ? ` --out ${opt('out')}` : '');

function gate() {
  freshOut();
  const changed = changedSource();
  fs.writeFileSync(path.join(out, 'changed-lines.json'), JSON.stringify(changed, null, 2));

  const reports = [];
  let runner = 'ok';
  let missed = [];
  if (changed.lineCount === 0) runner = 'none';
  else if (changed.lineCount > maxLines) runner = 'too-large';
  else {
    runner = runStryker(PASS1, changed.files, 'perTest');
    if (runner === 'ok') {
      reports.push(readJson(path.join(out, `${PASS1}.json`)));
      const again = survivorLines(reports[0], changed.files);
      if (Object.keys(again).length) {
        console.log(
          `\nmutation gate: pass 2 reruns ${Object.keys(again).length} file(s) with coverageAnalysis "all"\n`,
        );
        runner = runStryker(PASS2, again, 'all');
        if (runner === 'ok') {
          reports.push(readJson(path.join(out, `${PASS2}.json`)));
          missed = notRerun(reports[0], reports[1], changed.files);
        }
      }
    }
  }

  const result = evaluate({
    changed,
    reports,
    threshold,
    maxLines,
    timeoutMinutes,
    runner,
    readSource,
    notRerun: missed,
  });
  fs.writeFileSync(path.join(out, 'summary.md'), result.markdown);
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, result.markdown);
  if (process.env.GITHUB_ACTIONS) annotations(result).forEach((a) => console.log(a));
  console.log('\n' + result.markdown);
  return result.pass ? 0 : 1;
}

if (require.main === module) {
  const mode = args.includes('--plan') ? plan : args.includes('--score') ? score : gate;
  process.exit(mode());
}
module.exports = { mutateSpecs, specGlob, strykerConfig, survivorLines };
