// Runs tools/check-new-coverage.js the way CI does: in a real git repository, against a
// real coverage summary, with a --base commit. Each test builds its own throwaway repo.
//
//   node --test tools/check-new-coverage.test.js

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = path.join(__dirname, 'check-new-coverage.js');

/** A repo with one committed source file, src/app/old.ts, and the script under test. */
function makeRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-new-coverage-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  const write = (file, text = 'export const x = 1;\n') => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const commit = (message) => {
    git('add', '-A');
    git('commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };

  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  git('config', 'core.autocrlf', 'false');
  write('tools/check-new-coverage.js', fs.readFileSync(SCRIPT, 'utf8'));
  write('src/app/old.ts');
  const base = commit('base');

  /** Istanbul keys are absolute paths; pct is statement coverage per file. */
  const coverage = (pctByFile) => {
    const summary = { total: { statements: { pct: 0 } } };
    for (const [file, pct] of Object.entries(pctByFile)) {
      summary[path.join(dir, file)] = { statements: { pct } };
    }
    write('coverage/mtg-client/coverage-summary.json', JSON.stringify(summary));
  };

  const run = (...args) => {
    const r = spawnSync(process.execPath, ['tools/check-new-coverage.js', ...args], {
      cwd: dir,
      encoding: 'utf8',
    });
    return { status: r.status, out: r.stdout + r.stderr };
  };

  return { base, write, commit, coverage, run };
}

// Every test builds its own repo, so they run side by side; git is slow to spawn on Windows.
describe('check-new-coverage', { concurrency: true }, () => {
  test('a committed new file below the floor fails against the base', (t) => {
    const repo = makeRepo(t);
    repo.write('src/app/added.ts');
    repo.commit('add a file');
    repo.coverage({ 'src/app/old.ts': 100, 'src/app/added.ts': 12.5 });

    const { status, out } = repo.run('--base', repo.base);

    assert.equal(status, 1);
    assert.match(out, /src\/app\/added\.ts {2}— new file at 12\.5% of statements, needs 60%/);
  });

  test('a new file exactly at the floor passes, and just under it fails', (t) => {
    const repo = makeRepo(t);
    repo.write('src/app/added.ts');
    repo.commit('add a file');

    repo.coverage({ 'src/app/added.ts': 60 });
    const atFloor = repo.run('--base', repo.base);
    assert.equal(atFloor.status, 0);
    assert.match(atFloor.out, /check-new-coverage: 1 changed file\(s\) at or above 60%/);

    repo.coverage({ 'src/app/added.ts': 59.99 });
    assert.equal(repo.run('--base', repo.base).status, 1);
  });

  test('a modified file only has to be exercised, not reach the floor', (t) => {
    const repo = makeRepo(t);
    repo.write('src/app/old.ts', 'export const x = 2;\n');
    repo.commit('change a file');

    repo.coverage({ 'src/app/old.ts': 12.5 });
    const exercised = repo.run('--base', repo.base);
    assert.equal(exercised.status, 0);
    assert.match(exercised.out, /1 changed file\(s\)/);

    repo.coverage({});
    const unexercised = repo.run('--base', repo.base);
    assert.equal(unexercised.status, 1);
    assert.match(unexercised.out, /src\/app\/old\.ts {2}— not exercised by any test/);
  });

  test('an untracked new file is held to the floor without a commit', (t) => {
    const repo = makeRepo(t);
    repo.write('src/app/draft.ts');
    repo.coverage({ 'src/app/draft.ts': 10 });

    const { status, out } = repo.run();

    assert.equal(status, 1);
    assert.match(out, /src\/app\/draft\.ts {2}— new file at 10% of statements/);
  });

  test('specs, models and non-TypeScript files are not checked', (t) => {
    const repo = makeRepo(t);
    repo.write('src/app/old.spec.ts');
    repo.write('src/app/models/card.ts');
    repo.write('src/app/view.html', '<p></p>\n');
    repo.commit('add exempt files');
    repo.coverage({});

    const { status, out } = repo.run('--base', repo.base);

    assert.equal(status, 0);
    assert.match(out, /no changed source files to check/);
  });

  test("Karma's entry file is not checked, a test.ts anywhere else is", (t) => {
    const repo = makeRepo(t);
    repo.write('src/test.ts');
    repo.write('src/app/test.ts');
    repo.commit('add both');
    repo.coverage({});

    const { status, out } = repo.run('--base', repo.base);

    assert.equal(status, 1);
    assert.match(out, /src\/app\/test\.ts {2}— not exercised by any test/);
    assert.doesNotMatch(out, /src\/test\.ts/);
  });

  test('a missing coverage summary fails with instructions', (t) => {
    const repo = makeRepo(t);

    const { status, out } = repo.run('--base', repo.base);

    assert.equal(status, 1);
    assert.match(out, /no coverage summary\. Run the suite with --code-coverage first\./);
  });
});
