const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const load = (file) =>
  require('js-yaml').load(
    fs.readFileSync(path.join(__dirname, '../.github/workflows', file), 'utf8'),
  );

const push = (sha) => ({ event_name: 'push', ref: 'refs/heads/master', sha, event: {} });
const pull = (number, draft = false) => ({
  event_name: 'pull_request',
  ref: `refs/pull/${number}/merge`,
  sha: `merge-of-${number}`,
  event: { pull_request: { number, draft } },
});
const PUSH = push('a1');
const DRAFT = pull(7, true);
const READY = pull(7);

// The workflow expressions used here are also JavaScript, once a missing property reads as
// empty (as it does in Actions) rather than throwing.
function evaluate(expression, github) {
  const source = String(expression)
    .replace(/^\$\{\{(.*)\}\}$/s, '$1')
    .replace(/github\.event\.pull_request\./g, 'github.event.pull_request?.')
    .replace(/needs\.[\w.-]+/g, "''");
  return new Function('github', 'cancelled', `return (${source});`)(github, () => false);
}

/** A workflow string with each `${{ }}` in it filled in. */
const render = (text, github) =>
  String(text).replace(/\$\{\{(.*?)\}\}/g, (_, expression) => evaluate(expression, github));

/**
 * The ids of the jobs that start, as Actions decides it, when the jobs in `failed` fail and
 * every other job that starts passes.
 */
function started(jobs, github, failed = []) {
  const ran = {};
  const runs = (id) => {
    if (!(id in ran)) {
      const job = jobs[id];
      const condition = String(job.if ?? 'true');
      // Without a status function, a job is skipped when a job it needs was skipped or failed.
      const needed = /(always|cancelled|success|failure)\(\)/.test(condition)
        ? true
        : [job.needs ?? []].flat().every((need) => runs(need) && !failed.includes(need));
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

for (const [event, github, jobs] of [
  ['a push to master', PUSH, ['build-test', 'visual-shard', 'master-cache', 'visual-result']],
  ['a ready pull request', READY, ['build-test', 'visual-shard', 'visual-result']],
]) {
  test(`${event} runs its jobs and reports the check visual`, () => {
    assert.deepEqual(started(ci.jobs, github), jobs);
    assert.equal(checkNames(ci.jobs, github).filter((n) => n === 'visual').length, 1);
  });
}

const concurrency = (github) => ({
  group: render(ci.concurrency.group, github),
  cancels: render(ci.concurrency['cancel-in-progress'], github),
});

test('a newer push to master joins the older run and cancels it', () => {
  assert.equal(concurrency(push('a1')).group, concurrency(push('b2')).group);
  assert.equal(concurrency(push('b2')).cancels, 'true');
});

test('a pull request run cancels only the runs of the same pull request', () => {
  assert.equal(concurrency(pull(7)).group, concurrency(pull(7, true)).group);
  assert.notEqual(concurrency(pull(7)).group, concurrency(pull(8)).group);
  assert.notEqual(concurrency(pull(7)).group, concurrency(PUSH).group);
  assert.equal(concurrency(pull(7)).cancels, 'true');
});

// A manual or scheduled run on master would share the master group, so it would cancel a
// push run or be cancelled by one. Give it its own group before you add such a trigger.
test('CI starts only from pushes to master and pull requests', () => {
  assert.deepEqual(Object.keys(ci.on), ['push', 'pull_request']);
  assert.deepEqual(ci.on.push, { branches: ['master'] });
});

test('a failed shard still starts the job that reports visual', () => {
  // Skipped would count as passed for a required check.
  assert.ok(started(ci.jobs, READY, ['visual-shard']).includes('visual-result'));
});

test('visual passes only when the shards it waits for succeeded', () => {
  const job = ci.jobs['visual-result'];
  assert.deepEqual([job.needs].flat(), ['visual-shard']);
  const step = job.steps.at(-1);
  assert.equal(step.env.SHARDS, '${{ needs.visual-shard.result }}');
  for (const result of ['success', 'failure', 'cancelled', 'skipped', '']) {
    const { status } = spawnSync('bash', ['-e', '-c', step.run], {
      env: { ...process.env, SHARDS: result },
    });
    assert.equal(status, result === 'success' ? 0 : 1, `shards "${result}"`);
  }
});

test('no job or step behind a required check may fail and still pass', () => {
  for (const id of ['build-test', 'visual-shard', 'visual-result']) {
    for (const part of [ci.jobs[id], ...ci.jobs[id].steps]) {
      assert.equal(part['continue-on-error'], undefined, `${id}: ${part.name ?? part.uses ?? id}`);
    }
  }
});

const step = (job, start) =>
  ci.jobs[job].steps.find((s) => (s.uses ?? s.id ?? s.name ?? '').startsWith(start));

// A cache is saved only by a job that succeeds, and a newer merge cancels the master run long
// before its shards end. This short job is what leaves the caches pull requests read.
test('a master job that waits for nothing fills the caches the shards read', () => {
  const fill = ci.jobs['master-cache'];
  assert.equal(fill.needs, undefined);
  assert.equal(fill['runs-on'], ci.jobs['visual-shard']['runs-on']);
  for (const same of ['actions/setup-node@', 'actions/cache@']) {
    assert.deepEqual(step('master-cache', same).with, step('visual-shard', same).with);
  }
  assert.equal(step('master-cache', 'playwright').run, step('visual-shard', 'playwright').run);
  const runs = fill.steps.filter((s) => s.run && !s.id);
  assert.deepEqual(
    runs.map((s) => [s.run, s.if]),
    [
      ['npm ci', undefined],
      ['npx playwright install chromium', undefined],
    ],
  );
  assert.ok(
    fill.steps.indexOf(step('master-cache', 'actions/cache@')) < fill.steps.indexOf(runs[1]),
  );
});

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

test('the browser cache is keyed by the runner image and the locked Playwright version', () => {
  const steps = ci.jobs['visual-shard'].steps;
  const version = steps.find((s) => s.id === 'playwright');
  assert.match(version.run, /packages\['node_modules\/@playwright\/test'\]\.version/);
  const cache = steps.find((s) => s.uses?.startsWith('actions/cache@'));
  assert.equal(cache.with.path, '~/.cache/ms-playwright');
  const image = ci.jobs['visual-shard']['runs-on'];
  assert.equal(cache.with.key, `playwright-${image}-` + '${{ steps.playwright.outputs.version }}');
  // Always run, so a cache hit still gets the system libraries.
  const install = steps.find((s) => s.name === 'Install Chromium');
  assert.equal(install.if, undefined);
  assert.match(install.run, /playwright install --with-deps chromium/);
  assert.ok(steps.indexOf(cache) < steps.indexOf(install));
});
