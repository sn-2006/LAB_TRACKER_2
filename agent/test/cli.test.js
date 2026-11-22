'use strict';
// CLI entry point: help, version, option errors, unreachable backend (exit codes; no prompt for a password).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');
const { EXIT, AGENT_VERSION } = require('../src/constants');

const BIN = path.join(__dirname, '..', 'bin', 'lab-agent.js');
const run = (args, opts = {}) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', input: '', timeout: 20000, ...opts });

test('--help and --version', () => {
  const h = run(['--help']);
  assert.equal(h.status, EXIT.OK);
  assert.match(h.stdout, /--backend <url>/);
  const v = run(['--version']);
  assert.equal(v.stdout.trim(), AGENT_VERSION);
});

test('invalid options -> exit 1 with usage', () => {
  for (const args of [['--shell', 'zsh'], ['--backend', 'ftp://x'], ['--nope', '1']]) {
    const r = run(args);
    assert.equal(r.status, EXIT.CONFIG, args.join(' '));
    assert.match(r.stdout, /Usage: lab-agent/);
  }
});

test('unreachable backend -> exit 2 before any credential prompt', () => {
  const r = run(['--backend', 'http://127.0.0.1:9']);
  assert.equal(r.status, EXIT.BACKEND_UNREACHABLE);
  assert.match(r.stdout, /Cannot reach the teacher laptop/);
  assert.doesNotMatch(r.stdout, /Password/);
});
