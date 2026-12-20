#!/usr/bin/env node
// One `ng serve` per Playwright phase (Djester808/MtgEngine process audit P3, #595).
//
//   PW_PORT=4903 node tools/pw-serve.js start   start once, wait until ready, print the PID
//   PW_PORT=4903 node tools/pw-serve.js stop    kill that PID's tree, only if it is still ours
//   PW_PORT=4903 node tools/pw-serve.js status  say whether the PID file names our live server
//
// The PID file is node_modules/.cache/pw-serve/<port>.json: { pid, port, root }. It is keyed by
// port, and it records the worktree root, because wt-new.sh hands node_modules (and this file
// with it) from one worktree to the next. A PID file proves nothing by itself: Windows reuses
// PIDs, and a file can outlive its server. So every use checks three things live, and treats
// the server as ours only when all three hold (ownedServer):
//   1. the file was written by THIS worktree (root matches);
//   2. the PID's command line is THIS worktree's `ng.js serve --port <port>`;
//   3. that PID is the process listening on the port.
// playwright.config.ts reuses a server only through reuseServer() below, and `stop` kills only a
// server that passes the same check.
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const READY_TIMEOUT_MS = 300_000;

const pidDir = (root) => path.join(root, 'node_modules', '.cache', 'pw-serve');
const pidFile = (root, port) => path.join(pidDir(root), `${port}.json`);
const ngCli = (root) => path.join(root, 'node_modules', '@angular', 'cli', 'bin', 'ng.js');

/** Lower-case, forward slashes, quotes dropped: how two spellings of one path compare equal. */
const norm = (text) => text.replace(/\\/g, '/').replace(/"/g, '').toLowerCase();

/** The live facts about a PID and a port. Swapped for a fake in tools/pw-serve.test.js. */
const systemProbe = {
  commandLine(pid) {
    if (process.platform === 'win32') {
      const r = spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`,
        ],
        { encoding: 'utf8', windowsHide: true },
      );
      return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : undefined;
    }
    const r = spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' });
    return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : undefined;
  },
  listeningPids(port) {
    if (process.platform === 'win32') {
      const r = spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Get-NetTCPConnection -State Listen -LocalPort ${Number(port)} -ErrorAction SilentlyContinue | ForEach-Object { $_.OwningProcess }`,
        ],
        { encoding: 'utf8', windowsHide: true },
      );
      return parsePids(r.stdout);
    }
    const r = spawnSync('lsof', ['-t', '-nP', `-iTCP:${Number(port)}`, '-sTCP:LISTEN'], {
      encoding: 'utf8',
    });
    return r.error ? undefined : parsePids(r.stdout);
  },
};

function parsePids(text) {
  return [
    ...new Set(
      String(text ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map(Number),
    ),
  ];
}

function readRecord(root, port) {
  let raw;
  try {
    raw = fs.readFileSync(pidFile(root, port), 'utf8');
  } catch {
    return undefined;
  }
  try {
    const rec = JSON.parse(raw);
    if (Number.isInteger(rec.pid) && rec.pid > 0 && typeof rec.root === 'string') return rec;
  } catch {
    // fall through: an unreadable file is reported, never trusted
  }
  return { invalid: true };
}

/**
 * Whether the server named by this worktree's PID file for `port` is ours and serving:
 * `{ status: 'none' }` with no PID file, `{ status: 'ok', pid }` when all three checks hold,
 * otherwise `{ status: 'foreign', pid?, reason }`.
 */
function ownedServer(port, { root = ROOT, probe = systemProbe } = {}) {
  const rec = readRecord(root, port);
  if (!rec) return { status: 'none' };
  if (rec.invalid) return { status: 'foreign', reason: `${pidFile(root, port)} is not readable` };
  if (norm(path.resolve(rec.root)) !== norm(root))
    return {
      status: 'foreign',
      pid: rec.pid,
      reason: `the PID file was written by another worktree (${rec.root})`,
    };
  const cmd = probe.commandLine(rec.pid);
  if (!cmd) return { status: 'foreign', pid: rec.pid, reason: `PID ${rec.pid} is not running` };
  const ours =
    norm(cmd).includes(norm(ngCli(root))) && new RegExp(`\\bserve --port ${port}(\\s|$)`).test(cmd);
  if (!ours)
    return {
      status: 'foreign',
      pid: rec.pid,
      reason: `PID ${rec.pid} is not this worktree's ng serve on ${port} (it runs: ${cmd.slice(0, 160)})`,
    };
  const listeners = probe.listeningPids(port);
  if (!listeners)
    return { status: 'foreign', pid: rec.pid, reason: `cannot tell who listens on ${port}` };
  if (!listeners.includes(rec.pid))
    return {
      status: 'foreign',
      pid: rec.pid,
      reason: `port ${port} is held by PID ${listeners.join(', ') || 'none'}, not by PID ${rec.pid}`,
    };
  return { status: 'ok', pid: rec.pid };
}

/**
 * playwright.config.ts's reuseExistingServer. True only when PW_PORT is set, CI is not, and the
 * PID file names this worktree's live ng serve on that port. With no PID file it is false:
 * Playwright starts its own server and fails with "already used" if anything else holds the
 * port. A PID file that fails a check throws, with the reason, so a stranger's server is
 * never photographed and a stale file is never silently ignored.
 */
function reuseServer(env, port, opts) {
  if (env['CI'] || !env['PW_PORT']) return false;
  const owner = ownedServer(port, opts);
  if (owner.status === 'ok') return true;
  if (owner.status === 'none') return false;
  throw new Error(
    `PW_PORT=${port}: not reusing that server: ${owner.reason}. ` +
      `Run \`PW_PORT=${port} npm run serve:pw:stop\` to clear the PID file, then \`npm run serve:pw\` again.`,
  );
}

function fail(message) {
  console.error(`pw-serve: ${message}`);
  process.exit(1);
}

function readPort(env) {
  const raw = env['PW_PORT'];
  if (!raw)
    fail('set PW_PORT to the port you were assigned (the default 4280 is never used here).');
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail(`PW_PORT "${raw}" is not a port.`);
  return port;
}

function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: 'localhost' });
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });
}

function responds(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: 'localhost', port, path: '/', timeout: 2000 }, (res) => {
      res.resume();
      resolve(res.statusCode !== undefined && res.statusCode < 500);
    });
    req.once('error', () => resolve(false));
    req.once('timeout', () => (req.destroy(), resolve(false)));
  });
}

function killTree(pid) {
  if (process.platform === 'win32') {
    // /T takes the child processes ng serve spawns; /PID names only ours.
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
  } else {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      process.kill(pid, 'SIGTERM');
    }
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

async function start(port) {
  const owner = ownedServer(port);
  if (owner.status === 'ok')
    fail(`already running for port ${port}: PID ${owner.pid}. Use it, or stop it first.`);
  if (owner.status === 'foreign') {
    // A stale file names nothing we may use or kill: drop it, and judge the port on its own.
    fs.rmSync(pidFile(ROOT, port), { force: true });
    console.error(`pw-serve: removed a stale PID file (${owner.reason})`);
  }
  if (await portInUse(port))
    fail(`port ${port} is in use by a process this script did not start. Pick another PW_PORT.`);

  fs.mkdirSync(pidDir(ROOT), { recursive: true });
  const log = path.join(pidDir(ROOT), `${port}.log`);
  const out = fs.openSync(log, 'w');
  const child = spawn(process.execPath, [ngCli(ROOT), 'serve', '--port', String(port)], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', out, out],
    windowsHide: true,
  });
  child.unref();
  fs.writeFileSync(pidFile(ROOT, port), JSON.stringify({ pid: child.pid, port, root: ROOT }));

  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (!isAlive(child.pid)) {
      fs.rmSync(pidFile(ROOT, port), { force: true });
      fail(`ng serve exited before it was ready. Log: ${log}`);
    }
    if (await responds(port)) {
      const ready = ownedServer(port);
      if (ready.status !== 'ok') {
        killTree(child.pid);
        fs.rmSync(pidFile(ROOT, port), { force: true });
        fail(`something answers on ${port}, but not our ng serve: ${ready.reason}`);
      }
      console.log(child.pid);
      console.error(`pw-serve: ready on http://localhost:${port}, PID ${child.pid}, log ${log}`);
      return;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  killTree(child.pid);
  fs.rmSync(pidFile(ROOT, port), { force: true });
  fail(`not ready after ${READY_TIMEOUT_MS / 1000} s. Log: ${log}`);
}

/**
 * Kills the server only when ownedServer() says it is ours. A PID file that fails the check
 * is removed (it names nothing we may use) and the command exits 1 without killing anything.
 */
function stop(port, { root = ROOT, probe = systemProbe, kill = killTree } = {}) {
  const owner = ownedServer(port, { root, probe });
  if (owner.status === 'none')
    return { code: 1, message: `no PID file for port ${port}; nothing to stop.` };
  fs.rmSync(pidFile(root, port), { force: true });
  if (owner.status !== 'ok')
    return {
      code: 1,
      message: `refused to kill: ${owner.reason}. Removed the stale PID file; nothing was stopped.`,
    };
  kill(owner.pid);
  return { code: 0, message: `stopped PID ${owner.pid} (port ${port})` };
}

function status(port) {
  const owner = ownedServer(port);
  if (owner.status === 'none') return console.log(`port ${port}: no PID file`);
  if (owner.status === 'ok') return console.log(`port ${port}: PID ${owner.pid} running, ours`);
  console.log(`port ${port}: PID file not usable: ${owner.reason}`);
}

module.exports = { ownedServer, reuseServer, stop };

if (require.main === module) {
  const command = process.argv[2];
  const port = readPort(process.env);
  if (command === 'start') start(port);
  else if (command === 'stop') {
    const { code, message } = stop(port);
    console.error(`pw-serve: ${message}`);
    process.exit(code);
  } else if (command === 'status') status(port);
  else fail('usage: PW_PORT=<port> node tools/pw-serve.js start|stop|status');
}
