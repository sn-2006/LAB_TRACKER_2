'use strict';
// Student launchers (scripts/start_lab.sh, .ps1, .cmd) and the agent's .env reader (TD-47, TD-56).
// The launchers are run for real; LAB_NODE points them at a fake "node" that reports a version and echoes
// the arguments it receives, so no agent is started.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { findBash } = require('../src/shell');
const { readDotenvValue } = require('../src/config');

const ROOT = path.resolve(__dirname, '..', '..');
const SH = path.join(ROOT, 'scripts', 'start_lab.sh');
const PS1 = path.join(ROOT, 'scripts', 'start_lab.ps1');
const CMD = path.join(ROOT, 'scripts', 'start_lab.cmd');
const AGENT = path.join(ROOT, 'agent', 'bin', 'lab-agent.js');
const isWin = process.platform === 'win32';
const bash = findBash();
const bashAvailable = spawnSync(bash, ['--version'], { encoding: 'utf8' }).status === 0;
const psAvailable = isWin && spawnSync('powershell.exe', ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.Major'], { encoding: 'utf8' }).status === 0;

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'lab-launcher-')); }
const toBashPath = (p) => (isWin ? p.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`).replace(/\\/g, '/') : p);

// Fake node for Bash: prints the major version for `-p`, otherwise one argument per line.
function fakeNodeSh(dir, major) {
  const f = path.join(dir, 'fake-node.sh');
  fs.writeFileSync(f, `#!/usr/bin/env bash\nif [ "$1" = "-p" ]; then echo ${major}; exit 0; fi\nif [ "$1" = "--version" ]; then echo v${major}.0.0; exit 0; fi\nfor a in "$@"; do echo "ARG:$a"; done\nexit 7\n`);
  fs.chmodSync(f, 0o755);
  return f;
}

// Fake node for PowerShell: a .cmd file with the same behaviour.
function fakeNodeCmd(dir, major) {
  const f = path.join(dir, 'fake-node.cmd');
  fs.writeFileSync(f, ['@echo off', `if "%~1"=="-p" (echo ${major}& exit /b 0)`, `if "%~1"=="--version" (echo v${major}.0.0& exit /b 0)`,
    ':loop', 'if "%~1"=="" exit /b 7', 'echo ARG:%~1', 'shift', 'goto loop', ''].join('\r\n'));
  return f;
}

const samePath = (a, b) => (isWin ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b));
const args = (out) => out.split(/\r?\n/).filter((l) => l.startsWith('ARG:')).map((l) => l.slice(4));

test('TD-47: readDotenvValue handles export, spaces, quotes, comments, BOM and CRLF', () => {
  const dir = tmp();
  const f = path.join(dir, '.env');
  const cases = [
    ['LAB_BACKEND_URL=http://10.0.0.5:3001', 'http://10.0.0.5:3001'],
    ['export LAB_BACKEND_URL=http://10.0.0.5:3001', 'http://10.0.0.5:3001'],
    ['LAB_BACKEND_URL = http://10.0.0.5:3001   # teacher laptop', 'http://10.0.0.5:3001'],
    ['LAB_BACKEND_URL="http://10.0.0.5:3001" # quoted', 'http://10.0.0.5:3001'],
    ["LAB_BACKEND_URL='http://10.0.0.5:3001'", 'http://10.0.0.5:3001'],
    ['﻿LAB_BACKEND_URL=http://10.0.0.5:3001\r\nOTHER=x', 'http://10.0.0.5:3001'],
    ['# LAB_BACKEND_URL=http://commented:1\nLAB_BACKEND_URL_OLD=http://wrong:1\nLAB_BACKEND_URL=http://right:2', 'http://right:2'],
    ['DB_PASSWORD=secret', undefined],
  ];
  for (const [content, expected] of cases) {
    fs.writeFileSync(f, content);
    assert.equal(readDotenvValue(f, 'LAB_BACKEND_URL'), expected, JSON.stringify(content));
  }
  assert.equal(readDotenvValue(path.join(dir, 'missing.env'), 'LAB_BACKEND_URL'), undefined);
});

test('launcher files exist with the required line endings (.sh LF, .ps1/.cmd CRLF in the repository)', () => {
  const eol = spawnSync('git', ['ls-files', '--eol', 'scripts/start_lab.sh', 'scripts/start_lab.ps1', 'scripts/start_lab.cmd'], { cwd: ROOT, encoding: 'utf8' });
  if (eol.status === 0 && eol.stdout.trim()) {
    for (const line of eol.stdout.trim().split('\n')) {
      if (line.includes('start_lab.sh')) assert.match(line, /attr\/text eol=lf/);
      else assert.match(line, /attr\/text eol=crlf/);
    }
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts', 'legacy', 'start_lab_legacy.sh')), 'legacy flow preserved');
  assert.ok(!fs.readFileSync(SH, 'utf8').includes('\r'), 'start_lab.sh must not contain CR characters');
});

test('start_lab.sh: passes --shell bash first and forwards every option unchanged', { skip: !bashAvailable && 'bash not available' }, () => {
  const dir = tmp();
  const r = spawnSync(bash, [toBashPath(SH), '--backend', 'http://10.1.2.3:3001', '--login-id', 'a b'], {
    encoding: 'utf8', env: { ...process.env, LAB_NODE: toBashPath(fakeNodeSh(dir, 22)) },
  });
  assert.equal(r.status, 7, r.stderr);
  const got = args(r.stdout);
  assert.equal(path.basename(got[0]), 'lab-agent.js');
  assert.ok(samePath(isWin ? got[0].replace(/^\/([a-z])\//, '$1:/') : got[0], AGENT), got[0]);
  assert.deepEqual(got.slice(1), ['--shell', 'bash', '--backend', 'http://10.1.2.3:3001', '--login-id', 'a b']);
});

test('start_lab.sh: rejects a missing or too old Node.js with exit code 2 and a clear message', { skip: !bashAvailable && 'bash not available' }, () => {
  const dir = tmp();
  const old = spawnSync(bash, [toBashPath(SH)], { encoding: 'utf8', env: { ...process.env, LAB_NODE: toBashPath(fakeNodeSh(dir, 18)) } });
  assert.equal(old.status, 2);
  assert.match(old.stderr, /Node\.js 20 or newer is required \(found v18\.0\.0\)/);
  const missing = spawnSync(bash, [toBashPath(SH)], { encoding: 'utf8', env: { ...process.env, LAB_NODE: 'no-such-node-binary' } });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /required but was not found/);
});

test('start_lab.sh with the real Node.js reaches the agent (--version)', { skip: !bashAvailable && 'bash not available' }, () => {
  const r = spawnSync(bash, [toBashPath(SH), '--version'], { encoding: 'utf8', env: { ...process.env, LAB_NODE: toBashPath(process.execPath) } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\d+\.\d+\.\d+/);
});

test('start_lab.ps1: passes --shell powershell first and forwards options', { skip: !psAvailable && 'Windows PowerShell not available' }, () => {
  const dir = tmp();
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PS1, '--backend', 'http://10.1.2.3:3001'], {
    encoding: 'utf8', env: { ...process.env, LAB_NODE: fakeNodeCmd(dir, 22) },
  });
  assert.equal(r.status, 7, r.stderr);
  const got = args(r.stdout);
  assert.ok(samePath(got[0], AGENT), got[0]);
  assert.deepEqual(got.slice(1), ['--shell', 'powershell', '--backend', 'http://10.1.2.3:3001']);
});

test('start_lab.ps1 / start_lab.cmd: too old or missing Node.js exits 2; real Node.js reaches the agent', { skip: !psAvailable && 'Windows PowerShell not available' }, () => {
  const dir = tmp();
  const ps = (extra, env) => spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PS1, ...extra], { encoding: 'utf8', env: { ...process.env, ...env } });
  const old = ps([], { LAB_NODE: fakeNodeCmd(dir, 18) });
  assert.equal(old.status, 2);
  assert.match(old.stderr, /Node\.js 20 or newer is required \(found v18\.0\.0\)/);
  const missing = ps([], { LAB_NODE: 'no-such-node-binary' });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /required but was not found/);
  const real = ps(['--version'], { LAB_NODE: process.execPath });
  assert.equal(real.status, 0, real.stderr);
  assert.match(real.stdout, /\d+\.\d+\.\d+/);
  const viaCmd = spawnSync('cmd.exe', ['/d', '/c', CMD, '--version'], { encoding: 'utf8', env: { ...process.env, LAB_NODE: process.execPath } });
  assert.equal(viaCmd.status, 0, viaCmd.stderr);
  assert.match(viaCmd.stdout, /\d+\.\d+\.\d+/);
});

test('CP-10: WSL workspace on a Windows drive gets a warning; other cases do not', () => {
  const { wslDriveMountWarning } = require('../src/paths');
  const wsl = { platform: 'linux', env: { WSL_DISTRO_NAME: 'Ubuntu' } };
  assert.match(wslDriveMountWarning('/mnt/c/Users/s/lab', wsl), /Windows drive inside WSL/);
  assert.match(wslDriveMountWarning('/mnt/d', wsl), /periodic scan/);
  assert.match(wslDriveMountWarning('/mnt/c/x', { platform: 'linux', env: {}, procVersion: 'Linux version 5.15.0-microsoft-standard-WSL2' }), /WSL/);
  assert.equal(wslDriveMountWarning('/home/s/lab', wsl), null, 'Linux file system');
  assert.equal(wslDriveMountWarning('/mnt/data/lab', wsl), null, 'not a drive letter mount');
  assert.equal(wslDriveMountWarning('/mnt/c/x', { platform: 'linux', env: {}, procVersion: 'Linux version 6.8.0-generic' }), null, 'native Linux');
  assert.equal(wslDriveMountWarning('C:\lab', { platform: 'win32', env: { WSL_DISTRO_NAME: 'x' } }), null, 'Windows');
});
