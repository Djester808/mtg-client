#!/usr/bin/env node
// One `ng serve` per Playwright phase (Djester808/MtgEngine process audit P3).
//
//   PW_PORT=4903 node tools/pw-serve.js start   start once, wait until ready, print the PID
//   PW_PORT=4903 node tools/pw-serve.js stop    kill that PID (and only that PID's tree)
//   PW_PORT=4903 node tools/pw-serve.js status  print the PID and whether it still runs
//
// The PID is written to node_modules/.cache/pw-serve/<port>.pid. playwright.config.ts reuses a
// server only when PW_PORT is set and that file names a live process, so a server this script
// did not start is never reused by accident. A busy port with no PID file is an error here.
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PID_DIR = path.join(ROOT, 'node_modules', '.cache', 'pw-serve');
const READY_TIMEOUT_MS = 300_000;

function fail(message) {
  console.error(`pw-serve: ${message}`);
  process.exit(1);
}

function readPort() {
  const raw = process.env.PW_PORT;
  if (!raw)
    fail('set PW_PORT to the port you were assigned (the default 4280 is never used here).');
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail(`PW_PORT "${raw}" is not a port.`);
  return port;
}

const pidFile = (port) => path.join(PID_DIR, `${port}.pid`);

function readPid(port) {
  try {
    const pid = Number(fs.readFileSync(pidFile(port), 'utf8').trim());
    return Number.isInteger(pid) && pid > 0 ? pid : undefined;
  } catch {
    return undefined;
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

function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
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
    // /T takes the child node processes ng serve spawns; /PID names only ours.
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      process.kill(pid, 'SIGTERM');
    }
  }
}

async function start(port) {
  const existing = readPid(port);
  if (existing && isAlive(existing))
    fail(`already running for port ${port}: PID ${existing}. Stop it first.`);
  if (await portInUse(port))
    fail(`port ${port} is in use by a process this script did not start. Pick another PW_PORT.`);

  fs.mkdirSync(PID_DIR, { recursive: true });
  const log = path.join(PID_DIR, `${port}.log`);
  const out = fs.openSync(log, 'w');
  const ngCli = path.join(ROOT, 'node_modules', '@angular', 'cli', 'bin', 'ng.js');
  const child = spawn(process.execPath, [ngCli, 'serve', '--port', String(port)], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', out, out],
    windowsHide: true,
  });
  child.unref();
  fs.writeFileSync(pidFile(port), String(child.pid));

  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (!isAlive(child.pid)) {
      fs.rmSync(pidFile(port), { force: true });
      fail(`ng serve exited before it was ready. Log: ${log}`);
    }
    if (await responds(port)) {
      console.log(child.pid);
      console.error(`pw-serve: ready on http://localhost:${port}, PID ${child.pid}, log ${log}`);
      return;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  killTree(child.pid);
  fs.rmSync(pidFile(port), { force: true });
  fail(`not ready after ${READY_TIMEOUT_MS / 1000} s. Log: ${log}`);
}

function stop(port) {
  const pid = readPid(port);
  if (!pid) fail(`no PID file for port ${port}; nothing to stop.`);
  if (isAlive(pid)) killTree(pid);
  fs.rmSync(pidFile(port), { force: true });
  console.error(`pw-serve: stopped PID ${pid} (port ${port})`);
}

function status(port) {
  const pid = readPid(port);
  if (!pid) return console.log(`port ${port}: no PID file`);
  console.log(
    `port ${port}: PID ${pid} ${isAlive(pid) ? 'running' : 'not running (stale PID file)'}`,
  );
}

const command = process.argv[2];
const port = readPort();
if (command === 'start') start(port);
else if (command === 'stop') stop(port);
else if (command === 'status') status(port);
else fail('usage: PW_PORT=<port> node tools/pw-serve.js start|stop|status');
