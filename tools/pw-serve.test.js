// node --test tools/pw-serve.test.js
// The server-ownership check behind `npm run serve:pw` and playwright.config.ts's reuse rule
// (MtgEngine#595). The probe that reads a PID's command line and the port's listener is faked;
// the PID files are real files in a temporary worktree root.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ownedServer, reuseServer, stop } = require('./pw-serve');

const PORT = 4926;
let root;
let other;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-serve-'));
  other = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-serve-other-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(other, { recursive: true, force: true });
});

const file = (port = PORT) => path.join(root, 'node_modules', '.cache', 'pw-serve', `${port}.json`);
function writeRecord(rec, port = PORT) {
  fs.mkdirSync(path.dirname(file(port)), { recursive: true });
  fs.writeFileSync(file(port), typeof rec === 'string' ? rec : JSON.stringify(rec));
}
const ngServe = (r = root, port = PORT) =>
  `"C:\\Program Files\\nodejs\\node.exe" ${path.join(r, 'node_modules', '@angular', 'cli', 'bin', 'ng.js')} serve --port ${port}`;
/** A machine where `pid` runs `cmd` and `listeners` hold the port. */
const probe = (cmds, listeners) => ({
  commandLine: (pid) => cmds[pid],
  listeningPids: () => listeners,
});
const ours = () => probe({ 100: ngServe() }, [100]);
const env = { PW_PORT: String(PORT) };

test('our live ng serve, listening on the port, is ours', () => {
  writeRecord({ pid: 100, port: PORT, root });
  assert.deepEqual(ownedServer(PORT, { root, probe: ours() }), { status: 'ok', pid: 100 });
  assert.equal(reuseServer(env, PORT, { root, probe: ours() }), true);
});

test('with no PID file nothing is reused, so Playwright starts its own server', () => {
  assert.deepEqual(ownedServer(PORT, { root, probe: ours() }), { status: 'none' });
  assert.equal(reuseServer(env, PORT, { root, probe: ours() }), false);
});

test('CI never reuses, even our own live server', () => {
  writeRecord({ pid: 100, port: PORT, root });
  assert.equal(reuseServer({ ...env, CI: '1' }, PORT, { root, probe: ours() }), false);
});

test('without PW_PORT nothing is reused', () => {
  writeRecord({ pid: 100, port: PORT, root });
  assert.equal(reuseServer({}, PORT, { root, probe: ours() }), false);
});

test('a PID reused by another process is refused, and the config throws with the reason', () => {
  writeRecord({ pid: 100, port: PORT, root });
  const reused = probe({ 100: 'C:\\Windows\\System32\\svchost.exe -k netsvcs' }, [100]);
  const owner = ownedServer(PORT, { root, probe: reused });
  assert.equal(owner.status, 'foreign');
  assert.match(owner.reason, /PID 100 is not this worktree's ng serve on 4926 .*svchost/);
  assert.throws(() => reuseServer(env, PORT, { root, probe: reused }), /not reusing.*svchost/);
});

test('a dead PID is refused', () => {
  writeRecord({ pid: 100, port: PORT, root });
  const owner = ownedServer(PORT, { root, probe: probe({}, []) });
  assert.equal(owner.status, 'foreign');
  assert.match(owner.reason, /PID 100 is not running/);
});

test("another worktree's ng serve under the same PID is refused", () => {
  writeRecord({ pid: 100, port: PORT, root });
  const theirs = probe({ 100: ngServe(other) }, [100]);
  assert.match(ownedServer(PORT, { root, probe: theirs }).reason, /not this worktree's ng serve/);
});

test('a PID file carried over from another worktree is refused before anything is probed', () => {
  writeRecord({ pid: 100, port: PORT, root: other });
  const owner = ownedServer(PORT, { root, probe: ours() });
  assert.equal(owner.status, 'foreign');
  assert.match(owner.reason, /written by another worktree/);
});

test('our ng serve on another port does not vouch for this one', () => {
  writeRecord({ pid: 100, port: PORT, root });
  const elsewhere = probe({ 100: ngServe(root, 49260) }, [100]);
  assert.equal(ownedServer(PORT, { root, probe: elsewhere }).status, 'foreign');
});

test('a foreign server holding the port is refused even when our PID is alive', () => {
  writeRecord({ pid: 100, port: PORT, root });
  const stranger = probe({ 100: ngServe() }, [200]);
  assert.match(
    ownedServer(PORT, { root, probe: stranger }).reason,
    /port 4926 is held by PID 200, not by PID 100/,
  );
  assert.equal(
    ownedServer(PORT, { root, probe: probe({ 100: ngServe() }, undefined) }).status,
    'foreign',
  );
});

test('an unreadable PID file is refused', () => {
  writeRecord('20440');
  assert.match(ownedServer(PORT, { root, probe: ours() }).reason, /is not readable/);
});

test('stop kills our server and removes its PID file', () => {
  writeRecord({ pid: 100, port: PORT, root });
  const killed = [];
  const out = stop(PORT, { root, probe: ours(), kill: (pid) => killed.push(pid) });
  assert.deepEqual(killed, [100]);
  assert.equal(out.code, 0);
  assert.equal(fs.existsSync(file()), false);
});

test('stop refuses to kill a PID that is not our ng serve, and clears the stale file', () => {
  writeRecord({ pid: 100, port: PORT, root });
  const killed = [];
  const reused = probe({ 100: 'C:\\Program Files\\Chrome\\chrome.exe' }, [100]);
  const out = stop(PORT, { root, probe: reused, kill: (pid) => killed.push(pid) });
  assert.deepEqual(killed, []);
  assert.equal(out.code, 1);
  assert.match(out.message, /refused to kill/);
  assert.equal(fs.existsSync(file()), false);
});

test('stop with no PID file kills nothing and fails', () => {
  const killed = [];
  const out = stop(PORT, { root, probe: ours(), kill: (pid) => killed.push(pid) });
  assert.deepEqual(killed, []);
  assert.equal(out.code, 1);
});
