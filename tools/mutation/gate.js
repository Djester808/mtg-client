#!/usr/bin/env node
//
// The mutation gate: StrykerJS on the lines this change adds or edits, and a verdict.
//
//   node tools/mutation/gate.js [--base origin/master] [--out .mutation-gate]
//
// CI uses --matrix to list shard numbers, --shard N to measure one, then --merge DIR
// to score the downloaded mutation-shard-N artifacts. The last job writes <out>/summary.md
// (the PR comment) and <out>/full.md (all rows), and exits 1 when the gate fails.
// A local run takes hours because it runs every spec. Run the plan instead:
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
// kill. Pass 1 runs perTest over the changed lines. Pass 2 reruns only the mutants pass 1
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
//   MUTATION_MAX_LINES    suggest splitting a larger change (400)
//   MUTATION_TIMEOUT_MIN  minutes per shard across all batches and both passes (30)
//   MUTATION_BROWSER      Karma launcher (ChromeHeadless; CI uses ChromeHeadlessNoSandbox)
//   MUTATION_CONCURRENCY  Stryker workers (2)

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { changedLines, countLines, mergeRanges, inRanges } = require('./changed-lines');
const { evaluate, matchChanged, annotations, collectMutants } = require('./mutation-report');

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
const timeoutMinutes = env('MUTATION_TIMEOUT_MIN', 30);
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
function writeConfig(name, files, coverageAnalysis, specs, cut) {
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'stryker.config.json'), 'utf8'));
  const reportFile = path.join(out, `${name}.json`);
  const configFile = path.join(out, `${name}.config.json`);
  const config = strykerConfig({ base, files, coverageAnalysis, reportFile, specs });
  if (cut) {
    config.appendPlugins = [path.join(__dirname, 'batch-end.js')];
    config.ignorers = [...(config.ignorers || []), 'batch-end'];
  }
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
  return { configFile, reportFile };
}

/** One StrykerJS run over `files` ({ path: ranges }). Returns 'ok', 'timeout' or 'failed'. */
function runStryker(name, files, coverageAnalysis, cut) {
  const { configFile, reportFile } = writeConfig(name, files, coverageAnalysis, undefined, cut);
  const remaining = deadline - Date.now();
  if (remaining <= 0) return 'timeout';
  const run = spawnSync(process.execPath, [path.join(ROOT, STRYKER_BIN), 'run', configFile], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, MUTATION_BATCH_END: JSON.stringify(cut) },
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
function survivorLines(report, changedFiles, split) {
  const files = {};
  for (const m of aliveAfterPass1(report, changedFiles, split)) {
    const span = [m.line, m.column - 1, m.endLine, m.endColumn - 1];
    const spans = (files[m.path] ||= []);
    if (!spans.some((s) => s.join() === span.join())) spans.push(span);
  }
  return files;
}

/** Every mutant pass 1 left alive or skipped as static: the mutants pass 2 must run. */
function aliveAfterPass1(report, changedFiles, split = false) {
  // A comment can reach across a batch boundary. Apply it once, at merge, after all reruns.
  return collectMutants([report], changedFiles, !split).filter(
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
function notRerun(pass1, pass2, changedFiles, split) {
  const key = (m) =>
    [m.path, m.mutator, m.replacement, m.line, m.column, m.endLine, m.endColumn].join('|');
  const ran = new Set(
    collectMutants(pass2, changedFiles, false)
      .filter((m) => ['Survived', 'NoCoverage', 'Killed', 'Timeout'].includes(m.status))
      .map(key),
  );
  return aliveAfterPass1(pass1, changedFiles, split).filter((m) => !ran.has(key(m)));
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
      `\nOver ${maxLines} lines. Consider whether to split the pull request. CI still measures it.`,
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
    missed = notRerun(reports[0], reports.slice(1), changed.files);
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
  const outstanding = pending ? aliveAfterPass1(reports[0], changed.files) : missed;
  const result = evaluate({
    changed,
    reports,
    testedLines: changed.lineCount - pendingLines(outstanding),
    missing: outstanding.map(pendingSpan),
    threshold,
    maxLines,
    timeoutMinutes,
    runner: 'ok',
    readSource,
    notRerun: missed,
  });
  console.log(result.fullMarkdown);
  // Until pass 2 has run, a pass here is not CI's: a skipped static mutant is still unmeasured.
  return result.pass && !pending ? 0 : 1;
}

const outArg = () => (opt('out') ? ` --out ${opt('out')}` : '');

// Walk the sorted, disjoint hunks once. Spread the remainder over the first groups so
// the largest and smallest differ by at most one line, even with a single huge file.
function partition(files, groups) {
  if (!groups) return [];
  const total = countLines(files);
  const parts = Array.from({ length: groups }, () => ({}));
  const size = (i) => Math.floor(total / groups) + Number(i < total % groups);
  let index = 0;
  let left = size(index);
  for (const file of Object.keys(files).sort()) {
    for (const [first, last] of files[file]) {
      let start = first;
      while (start <= last) {
        const end = Math.min(last, start + left - 1);
        (parts[index][file] ||= []).push([start, end]);
        left -= end - start + 1;
        if (!left) left = size(++index);
        start = end + 1;
      }
    }
  }
  return parts;
}

function splitShards(files) {
  return partition(files, Math.max(1, Math.min(3, Math.ceil(countLines(files) / 20))));
}

function matrix() {
  const shards = JSON.stringify(splitShards(changedSource().files).map((_, i) => i + 1));
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `shards=${shards}\n`);
  console.log(shards);
  return 0;
}

// Each start costs about two minutes for the full suite. Cap pass 1 at three starts
// per shard, but keep checkpoints for timeouts whenever two batches of 40 lines fit.
function batches(files) {
  const lines = countLines(files);
  return partition(files, lines ? Math.max(1, Math.min(3, Math.floor(lines / 40))) : 0);
}

// Extend only the final range if it cuts a hunk. The batch-end plugin skips nodes
// starting beyond the cut, and the report is scoped to the owned lines as well.
function firstPass(files, changed) {
  const spans = structuredClone(files);
  const file = Object.keys(spans).at(-1);
  const range = spans[file].at(-1);
  const last = range[1];
  range[1] = changed.files[file].find(([a, b]) => a <= last && last <= b)[1];
  return { spans, cut: range[1] === last ? undefined : { file, last } };
}

// Keep each distinct span together. One extra start (~2 minutes) buys a
// checkpoint halfway through a long rerun without making small shards slower.
function rerunBatches(files) {
  const spans = Object.entries(files).flatMap(([file, ranges]) => ranges.map((r) => [file, r]));
  if (spans.length <= 20) return [files];
  const halves = [{}, {}];
  spans.forEach(([file, range], i) => {
    const half = halves[i < spans.length / 2 ? 0 : 1];
    (half[file] ||= []).push(range);
  });
  return halves;
}

function runShard(files, changed, id) {
  const part = { base: changed.base, files, runner: 'ok', passes: [] };
  const planned = batches(files);
  const split = changed.lineCount > countLines(files);
  const again = {};
  for (const [i, batch] of planned.entries()) {
    const { spans, cut } = firstPass(batch, changed);
    const name = `${id}-${i}-${PASS1}`;
    part.runner = runStryker(name, spans, 'perTest', cut);
    if (part.runner !== 'ok') return part;
    const first = scoped(readJson(path.join(out, name + '.json')), batch, cut);
    part.passes.push([first]);
    for (const [file, ranges] of Object.entries(survivorLines(first, batch, split)))
      (again[file] ||= []).push(...ranges);
  }

  // Only the shard boundary matters now. Keep each finished rerun even if the next times out.
  if (!Object.keys(again).length) return part;
  const { cut } = firstPass(files, changed);
  for (const [i, rerun] of rerunBatches(again).entries()) {
    const name = `${id}-${i}-${PASS2}`;
    part.runner = runStryker(name, rerun, 'all', cut);
    if (part.runner !== 'ok') return part;
    const second = readJson(path.join(out, name + '.json'));
    planned.forEach((batch, j) => part.passes[j].push(scoped(second, batch, cut)));
  }
  return part;
}

function shard() {
  freshOut();
  const changed = changedSource();
  const id = Number(opt('shard'));
  const part = runShard(splitShards(changed.files)[id - 1], changed, id);
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(part));
  return part.runner === 'ok' ? 0 : 1;
}

function readPart(folder, id) {
  const file = path.join(folder, 'mutation-shard-' + id, 'result.json');
  return fs.existsSync(file) ? readJson(file) : null;
}

// Stryker suppresses CallExpression when it has a live child. A cut hides
// that child from its filter. Check the raw rows before discarding them,
// including on reruns where a larger span can select the same call again.
function cutCall(m, mutants, last) {
  const { end } = m.location;
  if (m.mutatorName !== 'CallExpression' || end.line <= last) return false;
  return mutants.some(
    ({ location, statusReason }) =>
      location.start.line > last &&
      statusReason === 'Outside the batch (mutate filter)' &&
      (location.end.line < end.line ||
        (location.end.line === end.line && location.end.column <= end.column)),
  );
}

// A later shard must never fill in a missing shard's results, even if a nested
// mutant or an ignore from a neighbouring range appears in its Stryker report.
function scoped(report, batch, cut) {
  const files = {};
  for (const [name, file] of Object.entries(report.files)) {
    const source = matchChanged(name, Object.keys(batch));
    if (!source) continue;
    const mutants = file.mutants.filter(
      (m) =>
        inRanges(batch[source], m.location.start.line) &&
        (source !== cut?.file || !cutCall(m, file.mutants, cut.last)),
    );
    files[source] = { source: file.source, mutants };
  }
  return { files };
}

function pendingSpan(m) {
  return `Pass 2: ${m.path}:${m.line}:${m.column}-${m.endLine}:${m.endColumn}`;
}

function pendingLines(mutants) {
  return new Set(mutants.map((m) => m.path + ':' + m.line)).size;
}

function measure(part, files, changed, id) {
  const reports = [],
    missing = [],
    missed = [];
  const planned = batches(files);
  const split = changed.lineCount > countLines(files);
  let testedLines = 0;
  if (!part || part.base !== changed.base || JSON.stringify(files) !== JSON.stringify(part.files))
    return {
      reports,
      missed,
      testedLines,
      missing: [`Shard ${id} missing: ${mutateSpecs(files).join(', ')}`],
      runner: 'failed',
    };
  const remainder = {};
  for (const [i, batch] of planned.entries()) {
    const passes = part.passes[i];
    if (!passes?.length) {
      for (const [file, ranges] of Object.entries(batch)) (remainder[file] ||= []).push(...ranges);
      continue;
    }
    const [first, ...reruns] = passes;
    const pending = notRerun(first, reruns, batch, split);
    // An unfinished rerun leaves pending work, not evidence of a bad span.
    if (part.runner === 'ok') missed.push(...pending);
    missing.push(...pending.map(pendingSpan));
    testedLines += countLines(batch) - pendingLines(pending);
    // A skipped static mutant waiting for pass 2 is known, never an excuse.
    for (const file of Object.values(first.files))
      for (const m of file.mutants)
        if (m.status === 'Ignored' && STATIC_SKIPPED.test(m.statusReason)) m.status = 'Pending';
    reports.push(...passes);
  }
  for (const file of Object.keys(remainder)) remainder[file] = mergeRanges(remainder[file]);
  missing.push(...mutateSpecs(remainder));
  return { reports, missing, missed, testedLines, runner: part.runner };
}

function outcome(parts, changed) {
  if (parts.some((p) => p.runner !== 'ok' && p.runner !== 'timeout')) return 'failed';
  if (parts.some((p) => p.runner === 'timeout')) return 'timeout';
  if (process.env.SHARD_RESULT && process.env.SHARD_RESULT !== 'success') return 'failed';
  return changed.lineCount ? 'ok' : 'none';
}

function gate() {
  freshOut();
  const changed = changedSource();
  fs.writeFileSync(path.join(out, 'changed-lines.json'), JSON.stringify(changed, null, 2));
  const folder = opt('merge');
  const parts = splitShards(changed.files).map((files, index) => {
    const id = index + 1;
    try {
      const part = folder ? readPart(folder, id) : runShard(files, changed, id);
      return measure(part, files, changed, id);
    } catch (error) {
      console.error(error);
      return measure(null, files, changed, id);
    }
  });
  const runner = outcome(parts, changed);
  const result = evaluate({
    changed,
    reports: parts.flatMap((p) => p.reports),
    testedLines: parts.reduce((sum, p) => sum + p.testedLines, 0),
    missing: parts.flatMap((p) => p.missing),
    threshold,
    maxLines,
    timeoutMinutes,
    runner,
    readSource,
    notRerun: parts.flatMap((p) => p.missed),
  });
  fs.writeFileSync(path.join(out, 'summary.md'), result.markdown);
  fs.writeFileSync(path.join(out, 'full.md'), result.fullMarkdown);
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, result.markdown);
  if (process.env.GITHUB_ACTIONS) annotations(result).forEach((a) => console.log(a));
  console.log('\n' + result.markdown);
  return result.pass ? 0 : 1;
}

if (require.main === module) {
  const modes = { '--plan': plan, '--score': score, '--matrix': matrix, '--shard': shard };
  const mode = modes[args.find((arg) => Object.hasOwn(modes, arg))] || gate;
  process.exit(mode());
}
module.exports = { splitShards, mutateSpecs, specGlob, strykerConfig, survivorLines };
