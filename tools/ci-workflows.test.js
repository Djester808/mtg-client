const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const load = (file) =>
  require('js-yaml').load(
    fs.readFileSync(path.join(__dirname, '../.github/workflows', file), 'utf8'),
  );

const PUSH = { event: {} };
const DRAFT = { event: { pull_request: { draft: true } } };
const READY = { event: { pull_request: { draft: false } } };

// The workflow expressions used here are also JavaScript, once a missing property reads as
// empty (as it does in Actions) rather than throwing.
function evaluate(expression, github) {
  const source = String(expression)
    .replace(/^\$\{\{(.*)\}\}$/s, '$1')
    .replace(/github\.event\.pull_request\./g, 'github.event.pull_request?.')
    .replace(/needs\.[\w.-]+/g, "''");
  return new Function('github', 'cancelled', `return (${source});`)(github, () => false);
}

/** The ids of the jobs that start, as Actions decides it, when every job that starts passes. */
function started(jobs, github) {
  const ran = {};
  const runs = (id) => {
    if (!(id in ran)) {
      const job = jobs[id];
      const condition = String(job.if ?? 'true');
      // Without a status function, a job is skipped when a job it needs was skipped.
      const needed = /(always|cancelled|success|failure)\(\)/.test(condition)
        ? true
        : [job.needs ?? []].flat().every(runs);
      ran[id] =
        needed &&
        Boolean(
          evaluate(
            condition.replace(/github\.event\.pull_request\.head\S+ == \S+/, 'true'),
            github,
          ),
        );
    }
    return ran[id];
  };
  return Object.keys(jobs).filter(runs);
}

/** The check names a run reports, skipped jobs included: a skipped job still reports one. */
const checkNames = (jobs, github) =>
  Object.entries(jobs).map(([id, job]) => {
    const name = job.name ?? id;
    return name.startsWith('${{') && !name.includes('matrix.') ? evaluate(name, github) : name;
  });

const ci = load('ci.yml');
const mutation = load('mutation.yml');

test('a draft pull request starts build-test and nothing else', () => {
  assert.deepEqual(started(ci.jobs, DRAFT), ['build-test']);
  assert.deepEqual(started(mutation.jobs, DRAFT), []);
});

test('a draft reports no check called visual, so the required check stays unmet', () => {
  // A skipped job counts as passed, so not running it is not enough: its name must differ.
  assert.ok(!checkNames(ci.jobs, DRAFT).includes('visual'));
});

for (const [event, github] of [
  ['a push to master', PUSH],
  ['a ready pull request', READY],
]) {
  test(`${event} runs every job and reports the check visual`, () => {
    assert.deepEqual(started(ci.jobs, github), Object.keys(ci.jobs));
    assert.equal(checkNames(ci.jobs, github).filter((n) => n === 'visual').length, 1);
  });
}

test('a ready pull request runs every mutation job', () => {
  assert.deepEqual(started(mutation.jobs, READY), Object.keys(mutation.jobs));
});

test('marking a draft ready starts the workflows again, without dropping the default events', () => {
  for (const workflow of [ci, mutation]) {
    assert.deepEqual(workflow.on.pull_request.types, [
      'opened',
      'synchronize',
      'reopened',
      'ready_for_review',
    ]);
  }
});

test('the browser cache is keyed by the runner and the locked Playwright version', () => {
  const steps = ci.jobs['visual-shard'].steps;
  const version = steps.find((s) => s.id === 'playwright');
  assert.match(version.run, /packages\['node_modules\/@playwright\/test'\]\.version/);
  const cache = steps.find((s) => s.uses?.startsWith('actions/cache@'));
  assert.equal(cache.with.path, '~/.cache/ms-playwright');
  assert.equal(
    cache.with.key,
    'playwright-${{ runner.os }}-${{ steps.playwright.outputs.version }}',
  );
  // Always run, so a cache hit still gets the system libraries.
  const install = steps.find((s) => s.name === 'Install Chromium');
  assert.equal(install.if, undefined);
  assert.match(install.run, /playwright install --with-deps chromium/);
  assert.ok(steps.indexOf(cache) < steps.indexOf(install));
});
